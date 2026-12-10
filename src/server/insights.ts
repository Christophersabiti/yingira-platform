import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EventDetail } from '@/lib/contracts';
import type { OperationsState } from '@/lib/operations';
import {
  computeInsights,
  type EventInsights,
  type InsightsRaw,
} from '@/lib/insights';

/**
 * Loads everything the scorecards and insights dashboard need. Each source is
 * optional: a failing or not-yet-deployed RPC leaves its figures out instead of
 * breaking the event workspace.
 */
export async function eventInsights(
  db: SupabaseClient,
  event: EventDetail,
): Promise<EventInsights> {
  const [operations, raw] = await Promise.all([
    db
      .rpc('yingira_operations', {
        p_action: 'state',
        p_data: { eventId: event.id },
      })
      .then((r) => (r.error ? null : (r.data as OperationsState))),
    db
      .rpc('yingira_event_insights', { p_event_id: event.id })
      .then((r) => (r.error ? null : (r.data as InsightsRaw))),
  ]);
  return computeInsights(event, operations, raw);
}
