GRANT CREATE ON SCHEMA yingira, public TO yingira_executor;
-- Organizers can refresh a guest's readable URL after renaming them. The QR
-- token is untouched; the previous alias keeps working and redirects.

CREATE FUNCTION yingira.share_slug_prefix(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT coalesce(nullif(trim(both '-' from left(regexp_replace(lower(coalesce(p_name,'')), '[^a-z0-9]+', '-', 'g'), 24)),''),'guest')
$$;
ALTER FUNCTION yingira.share_slug_prefix(text) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION yingira.share_slug_prefix(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION yingira.assign_share_slug() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.share_slug IS NULL THEN
    NEW.share_slug := yingira.share_slug_prefix(
        (SELECT i.guest_name FROM yingira.invitations i WHERE i.id=NEW.invitation_id)) || '-' ||
      translate(encode(extensions.gen_random_bytes(12),'base64'), '+/', '-_');
  END IF;
  RETURN NEW;
END $$;

CREATE TABLE yingira.retired_share_slugs(
  slug text PRIMARY KEY CHECK(slug ~ '^[a-z0-9][a-z0-9-]{0,23}-[A-Za-z0-9_-]{16}$'),
  token_id uuid NOT NULL REFERENCES yingira.tokens(id) ON DELETE CASCADE,
  retired_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX retired_share_slugs_token ON yingira.retired_share_slugs(token_id);
ALTER TABLE yingira.retired_share_slugs ENABLE ROW LEVEL SECURITY;
ALTER TABLE yingira.retired_share_slugs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON yingira.retired_share_slugs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON yingira.retired_share_slugs TO yingira_executor;
CREATE POLICY command_owner ON yingira.retired_share_slugs TO yingira_executor USING(true) WITH CHECK(true);

CREATE FUNCTION yingira.require_share_admin(p_event_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE u uuid:=yingira.actor_id();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM yingira.events e
    JOIN yingira.organizations o ON o.id=e.organization_id AND o.active
    JOIN yingira.organization_members m ON m.organization_id=o.id AND m.active AND m.user_id=u
    WHERE e.id=p_event_id)
    OR EXISTS(SELECT 1 FROM yingira.profiles WHERE id=u AND disabled)
  THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
END $$;
ALTER FUNCTION yingira.require_share_admin(uuid) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION yingira.require_share_admin(uuid) FROM PUBLIC,anon,authenticated;

-- Guests whose URL still carries a name they no longer have.
CREATE FUNCTION public.yingira_stale_share_links(p_event_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=yingira.actor_id(); result jsonb;
BEGIN
  PERFORM yingira.require_share_admin(p_event_id);
  IF NOT yingira.check_rate('share-links:'||u,240) THEN RAISE EXCEPTION 'Too many requests'; END IF;
  SELECT coalesce(jsonb_agg(t.invitation_id::text),'[]'::jsonb) INTO result
    FROM yingira.tokens t JOIN yingira.invitations i ON i.id=t.invitation_id
    JOIN yingira.events e ON e.id=t.event_id
    WHERE t.event_id=p_event_id AND t.revoked_at IS NULL AND e.status<>'closed'
      AND left(t.share_slug,length(t.share_slug)-17)<>yingira.share_slug_prefix(i.guest_name);
  RETURN result;
END $$;
ALTER FUNCTION public.yingira_stale_share_links(uuid) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION public.yingira_stale_share_links(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.yingira_stale_share_links(uuid) TO authenticated;

CREATE FUNCTION public.yingira_regenerate_share_links(p_event_id uuid,p_guest_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=yingira.actor_id(); result jsonb;
BEGIN
  PERFORM yingira.require_share_admin(p_event_id);
  IF coalesce(cardinality(p_guest_ids),0) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Choose 1 to 5000 guests'; END IF;
  IF NOT yingira.check_rate('share-regenerate:'||u,60) THEN RAISE EXCEPTION 'Too many requests. Try again shortly.'; END IF;
  IF EXISTS(SELECT 1 FROM yingira.events WHERE id=p_event_id AND status='closed') THEN
    RAISE EXCEPTION 'This event is closed. Links cannot be changed.'; END IF;
  INSERT INTO yingira.retired_share_slugs(slug,token_id)
    SELECT t.share_slug,t.id FROM yingira.tokens t
    WHERE t.event_id=p_event_id AND t.invitation_id=ANY(p_guest_ids) AND t.revoked_at IS NULL
    ON CONFLICT DO NOTHING;
  UPDATE yingira.tokens t SET share_slug=NULL
    WHERE t.event_id=p_event_id AND t.invitation_id=ANY(p_guest_ids) AND t.revoked_at IS NULL;
  SELECT coalesce(jsonb_object_agg(t.invitation_id::text,t.share_slug),'{}'::jsonb) INTO result
    FROM yingira.tokens t
    WHERE t.event_id=p_event_id AND t.invitation_id=ANY(p_guest_ids) AND t.revoked_at IS NULL;
  RETURN result;
END $$;
ALTER FUNCTION public.yingira_regenerate_share_links(uuid,uuid[]) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION public.yingira_regenerate_share_links(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.yingira_regenerate_share_links(uuid,uuid[]) TO authenticated;

-- Resolve current or retired aliases; always report the current alias so the
-- server can redirect an old URL to the new one.
CREATE OR REPLACE FUNCTION public.yingira_resolve_share_link(p_token text DEFAULT NULL,p_slug text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF (p_token IS NULL) = (p_slug IS NULL) THEN RETURN NULL; END IF;
  IF p_token IS NOT NULL AND p_token !~ '^[A-Za-z0-9_-]{43}$' THEN RETURN NULL; END IF;
  IF p_slug IS NOT NULL AND p_slug !~ '^[a-z0-9][a-z0-9-]{0,23}-[A-Za-z0-9_-]{16}$' THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('slug',t.share_slug,'ciphertext',t.ciphertext) INTO result
    FROM yingira.tokens t JOIN yingira.events e ON e.id=t.event_id
    JOIN yingira.organizations o ON o.id=e.organization_id
    WHERE ((p_token IS NOT NULL AND t.digest=encode(extensions.digest(p_token,'sha256'),'hex'))
      OR (p_slug IS NOT NULL AND (t.share_slug=p_slug OR t.id=(SELECT r.token_id FROM yingira.retired_share_slugs r WHERE r.slug=p_slug))))
      AND t.revoked_at IS NULL AND e.status<>'closed' AND o.active
    ORDER BY (t.share_slug=p_slug) DESC NULLS LAST LIMIT 1;
  RETURN result;
END $$;

REVOKE CREATE ON SCHEMA yingira, public FROM yingira_executor;
