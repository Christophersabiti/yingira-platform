GRANT CREATE ON SCHEMA yingira, public TO yingira_executor;
-- Organizers may permanently delete a guest who never reached a gate. Guests
-- with any admission or gate exception keep their history: revoke them instead.
GRANT DELETE ON yingira.invitations, yingira.tokens, yingira.retired_share_slugs TO yingira_executor;

CREATE FUNCTION public.yingira_delete_guest(p_event_id uuid,p_guest_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=yingira.actor_id(); g yingira.invitations%rowtype;
BEGIN
  PERFORM yingira.require_share_admin(p_event_id);
  IF NOT yingira.check_rate('delete-guest:'||u,120) THEN RAISE EXCEPTION 'Too many requests. Try again shortly.'; END IF;
  IF EXISTS(SELECT 1 FROM yingira.events WHERE id=p_event_id AND status='closed') THEN
    RAISE EXCEPTION 'This event is closed. Guests cannot be deleted.'; END IF;
  SELECT * INTO g FROM yingira.invitations WHERE id=p_guest_id AND event_id=p_event_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Guest not found. Refresh the guest list.'; END IF;
  IF g.initial_count>0
    OR EXISTS(SELECT 1 FROM yingira.attendance WHERE invitation_id=g.id)
    OR EXISTS(SELECT 1 FROM yingira.exceptions WHERE invitation_id=g.id)
  THEN RAISE EXCEPTION 'This guest has gate activity and cannot be deleted. Revoke the invitation instead.'; END IF;
  IF EXISTS(SELECT 1 FROM yingira.mail_messages WHERE invitation_id=g.id AND status IN('queued','sending'))
    OR EXISTS(SELECT 1 FROM yingira.whatsapp_messages WHERE invitation_id=g.id AND status IN('queued','sending'))
  THEN RAISE EXCEPTION 'A message to this guest is still sending. Try again in a few minutes.'; END IF;

  DELETE FROM yingira.mail_messages WHERE invitation_id=g.id;
  DELETE FROM yingira.whatsapp_messages WHERE invitation_id=g.id;
  DELETE FROM yingira.whatsapp_consents WHERE invitation_id=g.id;
  DELETE FROM yingira.response_history WHERE invitation_id=g.id;
  DELETE FROM yingira.responses WHERE invitation_id=g.id;
  UPDATE yingira.import_rows SET invitation_id=NULL WHERE invitation_id=g.id;
  DELETE FROM yingira.tokens WHERE invitation_id=g.id;
  DELETE FROM yingira.invitations WHERE id=g.id;
  INSERT INTO yingira.audit(organization_id,event_id,actor_id,action,entity_id,metadata)
    VALUES(g.organization_id,p_event_id,u,'delete_guest',g.id,jsonb_build_object('name',g.guest_name));
  RETURN jsonb_build_object('ok',true,'id',g.id);
END $$;
ALTER FUNCTION public.yingira_delete_guest(uuid,uuid) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION public.yingira_delete_guest(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.yingira_delete_guest(uuid,uuid) TO authenticated;

REVOKE CREATE ON SCHEMA yingira, public FROM yingira_executor;
