GRANT CREATE ON SCHEMA yingira, public TO yingira_executor;

-- Company-level user management: one directory of admins, supervisors and ushers,
-- personal single-use invite links, role changes and event assignment.
-- Event isolation is unchanged: non-admins only reach events with an active team row.

ALTER TABLE yingira.profiles ADD COLUMN IF NOT EXISTS full_name text
  CHECK (full_name IS NULL OR length(trim(full_name)) BETWEEN 1 AND 120);

CREATE TABLE yingira.organization_staff (
  organization_id     uuid        NOT NULL REFERENCES yingira.organizations(id),
  user_id             uuid        NOT NULL REFERENCES auth.users(id),
  role                text        NOT NULL CHECK (role IN ('supervisor','usher')),
  active              boolean     NOT NULL DEFAULT true,
  suspended_event_ids uuid[]      NOT NULL DEFAULT '{}',
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE yingira.member_invites (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid        NOT NULL REFERENCES yingira.organizations(id),
  email           text        NOT NULL CHECK (email = lower(trim(email)) AND length(email) <= 254 AND position('@' in email) > 1),
  full_name       text        CHECK (full_name IS NULL OR length(trim(full_name)) BETWEEN 1 AND 120),
  role            text        NOT NULL CHECK (role IN ('admin','supervisor','usher')),
  event_ids       uuid[]      NOT NULL DEFAULT '{}',
  token_digest    text        NOT NULL UNIQUE CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  invited_by      uuid        NOT NULL REFERENCES auth.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  accepted_by     uuid        REFERENCES auth.users(id),
  accepted_at     timestamptz,
  revoked_at      timestamptz
);
CREATE INDEX member_invites_pending ON yingira.member_invites(organization_id, email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

ALTER TABLE yingira.organization_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE yingira.organization_staff FORCE ROW LEVEL SECURITY;
REVOKE ALL ON yingira.organization_staff FROM PUBLIC, anon, authenticated;
CREATE POLICY command_owner ON yingira.organization_staff TO yingira_executor USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON yingira.organization_staff TO yingira_executor;

ALTER TABLE yingira.member_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE yingira.member_invites FORCE ROW LEVEL SECURITY;
REVOKE ALL ON yingira.member_invites FROM PUBLIC, anon, authenticated;
CREATE POLICY command_owner ON yingira.member_invites TO yingira_executor USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON yingira.member_invites TO yingira_executor;

-- Backfill the roster from existing event teams (non-admins only).
INSERT INTO yingira.organization_staff(organization_id, user_id, role, active)
SELECT t.organization_id, t.user_id,
       CASE WHEN bool_or(t.role = 'supervisor') THEN 'supervisor' ELSE 'usher' END,
       bool_or(t.active)
FROM yingira.team t
WHERE NOT EXISTS (SELECT 1 FROM yingira.organization_members m
                  WHERE m.organization_id = t.organization_id AND m.user_id = t.user_id AND m.active)
GROUP BY t.organization_id, t.user_id
ON CONFLICT DO NOTHING;

-- Anyone added to an event team (including through the per-event Team tab)
-- appears in the company directory; an active assignment reactivates them.
CREATE FUNCTION yingira.sync_organization_staff() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.active THEN
    INSERT INTO yingira.organization_staff(organization_id, user_id, role, active)
    VALUES (NEW.organization_id, NEW.user_id, NEW.role, true)
    ON CONFLICT (organization_id, user_id) DO UPDATE
      SET active = true, suspended_event_ids = '{}'
      WHERE yingira.organization_staff.active = false;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION yingira.sync_organization_staff() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION yingira.sync_organization_staff() TO yingira_executor;
CREATE TRIGGER sync_organization_staff AFTER INSERT OR UPDATE OF active ON yingira.team
  FOR EACH ROW EXECUTE FUNCTION yingira.sync_organization_staff();

-- Account state by email, for the invite acceptance page (service role path only).
CREATE FUNCTION yingira.auth_user_state(p_email text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', id, 'confirmed', email_confirmed_at IS NOT NULL)
  FROM auth.users WHERE lower(email) = lower(p_email) LIMIT 1
$$;
REVOKE ALL ON FUNCTION yingira.auth_user_state(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION yingira.auth_user_state(text) TO yingira_executor;

CREATE FUNCTION yingira.default_gate(p_event uuid) RETURNS uuid
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT id FROM yingira.gates WHERE event_id = p_event ORDER BY (name = 'Main gate') DESC, name, id LIMIT 1
$$;
REVOKE ALL ON FUNCTION yingira.default_gate(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION yingira.default_gate(uuid) TO yingira_executor;

-- Additive grant: company role plus access to the listed events of that company.
CREATE FUNCTION yingira.grant_access(p_org uuid, p_user uuid, p_role text, p_events uuid[]) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE ev uuid; g uuid;
BEGIN
  IF p_role = 'admin' THEN
    INSERT INTO yingira.organization_members(organization_id, user_id, active) VALUES (p_org, p_user, true)
      ON CONFLICT (organization_id, user_id) DO UPDATE SET active = true;
    RETURN;
  END IF;
  IF p_role NOT IN ('supervisor','usher') THEN RAISE EXCEPTION 'Invalid role'; END IF;
  INSERT INTO yingira.organization_staff(organization_id, user_id, role, active) VALUES (p_org, p_user, p_role, true)
    ON CONFLICT (organization_id, user_id) DO UPDATE SET role = excluded.role, active = true, suspended_event_ids = '{}';
  FOR ev IN SELECT id FROM yingira.events WHERE organization_id = p_org AND id = ANY(coalesce(p_events, '{}')) LOOP
    g := coalesce((SELECT gate_id FROM yingira.team WHERE event_id = ev AND user_id = p_user), yingira.default_gate(ev));
    CONTINUE WHEN g IS NULL;
    INSERT INTO yingira.team(organization_id, event_id, user_id, gate_id, role) VALUES (p_org, ev, p_user, g, p_role)
      ON CONFLICT (event_id, user_id) DO UPDATE SET active = true, role = excluded.role;
  END LOOP;
  UPDATE yingira.team SET role = p_role WHERE organization_id = p_org AND user_id = p_user AND role <> p_role;
END $$;
REVOKE ALL ON FUNCTION yingira.grant_access(uuid, uuid, text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION yingira.grant_access(uuid, uuid, text, uuid[]) TO yingira_executor;

-- Admin directory commands.
CREATE FUNCTION public.yingira_people(p_action text, p_data jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  u uuid := yingira.actor_id();
  org uuid := (p_data->>'organizationId')::uuid;
  target uuid; role_name text; evs uuid[]; mail text; existing uuid; iid uuid;
  target_admin boolean; staff yingira.organization_staff%rowtype; n integer;
BEGIN
  INSERT INTO yingira.profiles(id) VALUES (u) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM yingira.profiles WHERE id = u AND NOT disabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  IF NOT yingira.check_rate('people:' || u, 120) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED', 'message', 'Too many requests. Wait a minute and try again.');
  END IF;
  PERFORM 1 FROM yingira.organizations WHERE id = org AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM yingira.organization_members WHERE organization_id = org AND user_id = u AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;

  IF p_action = 'list' THEN
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
      'organization', (SELECT jsonb_build_object('id', o.id, 'name', o.name) FROM yingira.organizations o WHERE o.id = org),
      'me', u,
      'events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'starts_at', e.starts_at, 'status', e.status) ORDER BY e.starts_at DESC)
                          FROM yingira.events e WHERE e.organization_id = org), '[]'::jsonb),
      'people', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'user_id', p.user_id, 'email', yingira.member_email(p.user_id), 'name', pr.full_name, 'role', p.role, 'active', p.active,
          'on_shift', EXISTS (SELECT 1 FROM yingira.staff_shifts s WHERE s.user_id = p.user_id AND s.organization_id = org AND s.expires_at > clock_timestamp()),
          'events', CASE WHEN p.role = 'admin' THEN '[]'::jsonb ELSE coalesce((
              SELECT jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title) ORDER BY e.starts_at DESC)
              FROM yingira.events e
              WHERE e.organization_id = org AND (
                (p.active AND EXISTS (SELECT 1 FROM yingira.team t WHERE t.event_id = e.id AND t.user_id = p.user_id AND t.active))
                OR (NOT p.active AND e.id = ANY(p.suspended)))), '[]'::jsonb) END)
          ORDER BY CASE p.role WHEN 'admin' THEN 0 WHEN 'supervisor' THEN 1 ELSE 2 END, yingira.member_email(p.user_id))
        FROM (
          SELECT m.user_id, 'admin'::text AS role, m.active, '{}'::uuid[] AS suspended FROM yingira.organization_members m
          WHERE m.organization_id = org AND (m.active OR NOT EXISTS (SELECT 1 FROM yingira.organization_staff s WHERE s.organization_id = org AND s.user_id = m.user_id))
          UNION ALL
          SELECT s.user_id, s.role, s.active, s.suspended_event_ids FROM yingira.organization_staff s
          WHERE s.organization_id = org AND NOT EXISTS (SELECT 1 FROM yingira.organization_members m WHERE m.organization_id = org AND m.user_id = s.user_id AND m.active)
        ) p LEFT JOIN yingira.profiles pr ON pr.id = p.user_id), '[]'::jsonb),
      'invites', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id', i.id, 'email', i.email, 'name', i.full_name, 'role', i.role, 'created_at', i.created_at, 'expires_at', i.expires_at,
          'expired', i.expires_at <= clock_timestamp(),
          'events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title)) FROM yingira.events e WHERE e.organization_id = org AND e.id = ANY(i.event_ids)), '[]'::jsonb))
          ORDER BY i.created_at DESC)
        FROM yingira.member_invites i WHERE i.organization_id = org AND i.accepted_at IS NULL AND i.revoked_at IS NULL), '[]'::jsonb)));
  END IF;

  IF p_action = 'invite' THEN
    mail := lower(trim(p_data->>'email'));
    role_name := p_data->>'role';
    IF role_name NOT IN ('admin','supervisor','usher') THEN RAISE EXCEPTION 'Invalid role'; END IF;
    SELECT coalesce(array_agg(e.id), '{}') INTO evs FROM yingira.events e
      WHERE e.organization_id = org AND e.id IN (SELECT jsonb_array_elements_text(coalesce(p_data->'eventIds', '[]'::jsonb))::uuid);
    existing := yingira.confirmed_user(mail);
    IF existing IS NOT NULL AND (
        EXISTS (SELECT 1 FROM yingira.organization_members WHERE organization_id = org AND user_id = existing AND active)
        OR EXISTS (SELECT 1 FROM yingira.organization_staff WHERE organization_id = org AND user_id = existing)) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_MEMBER', 'message', 'This person is already in your company. Change their role or events in the list below.');
    END IF;
    UPDATE yingira.member_invites SET revoked_at = clock_timestamp()
      WHERE organization_id = org AND email = mail AND accepted_at IS NULL AND revoked_at IS NULL;
    IF existing IS NOT NULL THEN
      -- Already has a verified Yingira account: grant access straight away.
      PERFORM yingira.grant_access(org, existing, role_name, evs);
      INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id, metadata)
        VALUES (org, u, 'ADD_MEMBER', existing, jsonb_build_object('role', role_name, 'events', to_jsonb(evs)));
      RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('added', true, 'userId', existing));
    END IF;
    INSERT INTO yingira.member_invites(organization_id, email, full_name, role, event_ids, token_digest, invited_by, expires_at)
      VALUES (org, mail, nullif(trim(coalesce(p_data->>'name', '')), ''), role_name, evs, p_data->>'tokenHash', u, clock_timestamp() + interval '7 days')
      RETURNING id INTO iid;
    INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id, metadata)
      VALUES (org, u, 'INVITE_MEMBER', iid, jsonb_build_object('role', role_name, 'events', to_jsonb(evs)));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('added', false, 'inviteId', iid));
  END IF;

  IF p_action IN ('resend_invite', 'revoke_invite') THEN
    iid := (p_data->>'inviteId')::uuid;
    IF p_action = 'resend_invite' THEN
      UPDATE yingira.member_invites SET token_digest = p_data->>'tokenHash', expires_at = clock_timestamp() + interval '7 days'
        WHERE id = iid AND organization_id = org AND accepted_at IS NULL AND revoked_at IS NULL;
    ELSE
      UPDATE yingira.member_invites SET revoked_at = clock_timestamp()
        WHERE id = iid AND organization_id = org AND accepted_at IS NULL AND revoked_at IS NULL;
    END IF;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'This invite was already used or cancelled. Refresh the list.');
    END IF;
    INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id) VALUES (org, u, upper(p_action), iid);
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('inviteId', iid));
  END IF;

  -- Remaining actions act on an existing person in this company.
  target := (p_data->>'userId')::uuid;
  target_admin := EXISTS (SELECT 1 FROM yingira.organization_members WHERE organization_id = org AND user_id = target AND active);
  SELECT * INTO staff FROM yingira.organization_staff WHERE organization_id = org AND user_id = target FOR UPDATE;
  IF NOT target_admin AND staff.user_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM yingira.organization_members WHERE organization_id = org AND user_id = target) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  -- Serialize admin-count checks so two admins cannot demote each other at once.
  PERFORM 1 FROM yingira.organizations WHERE id = org FOR UPDATE;
  SELECT count(*) INTO n FROM yingira.organization_members WHERE organization_id = org AND active;

  IF p_action = 'set_role' THEN
    role_name := p_data->>'role';
    IF role_name NOT IN ('admin','supervisor','usher') THEN RAISE EXCEPTION 'Invalid role'; END IF;
    IF role_name = 'admin' THEN
      IF NOT target_admin THEN
        PERFORM yingira.grant_access(org, target, 'admin', '{}');
        DELETE FROM yingira.staff_shifts WHERE user_id = target AND organization_id = org;
      END IF;
    ELSE
      IF target_admin THEN
        IF target = u THEN
          RETURN jsonb_build_object('ok', false, 'code', 'SELF', 'message', 'You cannot remove your own admin role. Ask another admin.');
        END IF;
        IF n <= 1 THEN
          RETURN jsonb_build_object('ok', false, 'code', 'LAST_ADMIN', 'message', 'Your company needs at least one admin.');
        END IF;
        UPDATE yingira.organization_members SET active = false WHERE organization_id = org AND user_id = target;
        INSERT INTO yingira.organization_staff(organization_id, user_id, role, active) VALUES (org, target, role_name, true)
          ON CONFLICT (organization_id, user_id) DO UPDATE SET role = excluded.role, active = true;
      ELSE
        -- Keeps a deactivated person deactivated; only the role changes.
        INSERT INTO yingira.organization_staff(organization_id, user_id, role, active) VALUES (org, target, role_name, false)
          ON CONFLICT (organization_id, user_id) DO UPDATE SET role = excluded.role;
      END IF;
      UPDATE yingira.team SET role = role_name WHERE organization_id = org AND user_id = target;
      -- End any open shift so the new role applies on the next action.
      DELETE FROM yingira.staff_shifts WHERE user_id = target AND organization_id = org AND role <> role_name;
    END IF;
    INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id, metadata)
      VALUES (org, u, 'SET_MEMBER_ROLE', target, jsonb_build_object('role', role_name, 'wasAdmin', target_admin, 'before', staff.role));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('userId', target));
  END IF;

  IF p_action = 'set_events' THEN
    IF target_admin THEN
      RETURN jsonb_build_object('ok', false, 'code', 'ADMIN', 'message', 'Admins already have access to every event.');
    END IF;
    SELECT coalesce(array_agg(e.id), '{}') INTO evs FROM yingira.events e
      WHERE e.organization_id = org AND e.id IN (SELECT jsonb_array_elements_text(coalesce(p_data->'eventIds', '[]'::jsonb))::uuid);
    IF NOT staff.active THEN
      UPDATE yingira.organization_staff SET suspended_event_ids = evs WHERE organization_id = org AND user_id = target;
    ELSE
      UPDATE yingira.team SET active = false
        WHERE organization_id = org AND user_id = target AND active AND NOT (event_id = ANY(evs));
      DELETE FROM yingira.staff_shifts WHERE user_id = target AND organization_id = org AND NOT (event_id = ANY(evs));
      PERFORM yingira.grant_access(org, target, staff.role, evs);
    END IF;
    INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id, metadata)
      VALUES (org, u, 'SET_MEMBER_EVENTS', target, jsonb_build_object('events', to_jsonb(evs)));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('userId', target));
  END IF;

  IF p_action = 'set_active' THEN
    IF target = u THEN
      RETURN jsonb_build_object('ok', false, 'code', 'SELF', 'message', 'You cannot deactivate your own account.');
    END IF;
    IF (p_data->>'active')::boolean THEN
      IF staff.user_id IS NOT NULL AND NOT target_admin THEN
        UPDATE yingira.organization_staff SET active = true WHERE organization_id = org AND user_id = target;
        PERFORM yingira.grant_access(org, target, staff.role, staff.suspended_event_ids);
      ELSE
        UPDATE yingira.organization_members SET active = true WHERE organization_id = org AND user_id = target;
      END IF;
    ELSE
      IF target_admin THEN
        IF n <= 1 THEN
          RETURN jsonb_build_object('ok', false, 'code', 'LAST_ADMIN', 'message', 'Your company needs at least one admin.');
        END IF;
        UPDATE yingira.organization_members SET active = false WHERE organization_id = org AND user_id = target;
      ELSE
        UPDATE yingira.organization_staff
          SET active = false,
              suspended_event_ids = coalesce((SELECT array_agg(event_id) FROM yingira.team WHERE organization_id = org AND user_id = target AND active), '{}')
          WHERE organization_id = org AND user_id = target;
        UPDATE yingira.team SET active = false WHERE organization_id = org AND user_id = target AND active;
      END IF;
      DELETE FROM yingira.staff_shifts WHERE user_id = target AND organization_id = org;
    END IF;
    INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id, metadata)
      VALUES (org, u, 'SET_MEMBER_ACTIVE', target, jsonb_build_object('active', (p_data->>'active')::boolean));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('userId', target));
  END IF;

  RAISE EXCEPTION 'Unknown command';
END $$;
ALTER FUNCTION public.yingira_people(text, jsonb) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION public.yingira_people(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.yingira_people(text, jsonb) TO authenticated;

-- Invite link preview and acceptance. Service role only: the /join page
-- creates the account (already confirmed) and then accepts on its behalf.
CREATE FUNCTION public.yingira_invite(p_action text, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv yingira.member_invites%rowtype; acct jsonb; target uuid;
BEGIN
  SELECT * INTO inv FROM yingira.member_invites WHERE token_digest = p_data->>'tokenHash'
    FOR UPDATE;
  IF NOT FOUND OR inv.revoked_at IS NOT NULL
     OR NOT EXISTS (SELECT 1 FROM yingira.organizations WHERE id = inv.organization_id AND active) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID', 'message', 'This invite link is not valid. Ask your admin for a new one.');
  END IF;
  IF inv.accepted_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'USED', 'message', 'This invite has already been used. Sign in with your email and password.');
  END IF;
  IF inv.expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXPIRED', 'message', 'This invite link has expired. Ask your admin to send a new link.');
  END IF;
  acct := yingira.auth_user_state(inv.email);

  IF p_action = 'preview' THEN
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object(
      'email', inv.email, 'name', inv.full_name, 'role', inv.role,
      'organization', (SELECT name FROM yingira.organizations WHERE id = inv.organization_id),
      'events', coalesce((SELECT jsonb_agg(e.title ORDER BY e.starts_at) FROM yingira.events e
                          WHERE e.organization_id = inv.organization_id AND e.id = ANY(inv.event_ids)), '[]'::jsonb),
      'account', CASE WHEN acct IS NULL THEN 'none' WHEN (acct->>'confirmed')::boolean THEN 'confirmed' ELSE 'unconfirmed' END,
      'userId', acct->>'id'));
  END IF;

  IF p_action = 'accept' THEN
    target := (p_data->>'userId')::uuid;
    IF target IS NULL OR lower(coalesce(yingira.member_email(target), '')) <> inv.email THEN
      RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    INSERT INTO yingira.profiles(id, full_name) VALUES (target, nullif(trim(coalesce(p_data->>'name', '')), ''))
      ON CONFLICT (id) DO UPDATE SET full_name = coalesce(excluded.full_name, yingira.profiles.full_name);
    PERFORM yingira.grant_access(inv.organization_id, target, inv.role, inv.event_ids);
    UPDATE yingira.member_invites SET accepted_by = target, accepted_at = clock_timestamp() WHERE id = inv.id;
    INSERT INTO yingira.audit(organization_id, actor_id, action, entity_id, metadata)
      VALUES (inv.organization_id, target, 'ACCEPT_MEMBER_INVITE', inv.id, jsonb_build_object('role', inv.role));
    RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('role', inv.role, 'events', coalesce(array_length(inv.event_ids, 1), 0)));
  END IF;
  RAISE EXCEPTION 'Unknown command';
END $$;
ALTER FUNCTION public.yingira_invite(text, jsonb) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION public.yingira_invite(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.yingira_invite(text, jsonb) TO service_role;

REVOKE CREATE ON SCHEMA yingira, public FROM yingira_executor;
