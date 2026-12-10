GRANT CREATE ON SCHEMA public TO yingira_executor;
-- Read-only figures for the event workspace scorecards and insights dashboard.
-- Takes no row locks, so it never waits on (or delays) gate admissions.
-- attendance: every gate movement, oldest first, for the admissions timeline
--   and per-gate entries/exits.
-- email / whatsapp: the latest message status per invitation, counted.
-- reached: active invitations confirmed delivered on email or WhatsApp.
-- Nothing else changes; the app works without this function and shows the
-- affected charts as unavailable until it is applied.

CREATE FUNCTION public.yingira_event_insights(p_event_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM yingira.require_share_admin(p_event_id);
  RETURN jsonb_build_object(
    'attendance', coalesce((SELECT jsonb_agg(jsonb_build_object('t',a.accepted_at,'k',a.kind,'q',a.quantity,'g',g.name) ORDER BY a.accepted_at)
      FROM yingira.attendance a JOIN yingira.gates g ON g.id=a.gate_id WHERE a.event_id=p_event_id),'[]'::jsonb),
    'email', coalesce((SELECT jsonb_object_agg(status,n) FROM (
      SELECT status,count(*) AS n FROM (
        SELECT DISTINCT ON (m.invitation_id) m.status FROM yingira.mail_messages m
        JOIN yingira.mail_campaigns c ON c.id=m.campaign_id
        WHERE c.event_id=p_event_id ORDER BY m.invitation_id,c.created_at DESC,m.updated_at DESC) latest
      GROUP BY status) s),'{}'::jsonb),
    'whatsapp', coalesce((SELECT jsonb_object_agg(status,n) FROM (
      SELECT status,count(*) AS n FROM (
        SELECT DISTINCT ON (m.invitation_id) m.status FROM yingira.whatsapp_messages m
        JOIN yingira.whatsapp_campaigns c ON c.id=m.campaign_id
        WHERE c.event_id=p_event_id ORDER BY m.invitation_id,c.created_at DESC,m.updated_at DESC) latest
      GROUP BY status) s),'{}'::jsonb),
    -- Active invitations with at least one confirmed delivery on either channel.
    'reached', (SELECT count(*) FROM yingira.invitations i WHERE i.event_id=p_event_id
      AND EXISTS(SELECT 1 FROM yingira.tokens k WHERE k.invitation_id=i.id AND k.revoked_at IS NULL)
      AND (EXISTS(SELECT 1 FROM yingira.mail_messages m WHERE m.invitation_id=i.id AND m.status='delivered')
        OR EXISTS(SELECT 1 FROM yingira.whatsapp_messages w WHERE w.invitation_id=i.id AND w.status IN('delivered','read')))));
END $$;
ALTER FUNCTION public.yingira_event_insights(uuid) OWNER TO yingira_executor;
REVOKE ALL ON FUNCTION public.yingira_event_insights(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.yingira_event_insights(uuid) TO authenticated;

REVOKE CREATE ON SCHEMA public FROM yingira_executor;
