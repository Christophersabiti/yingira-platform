import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { Shell } from '@/components/shell';
import { InsightsDashboard } from '@/components/insights-dashboard';
import { authenticated, query } from '@/server/data';
import { eventInsights } from '@/server/insights';
import type { EventDetail } from '@/lib/contracts';
export default async function InsightsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { db, user } = await authenticated();
  const event = await query<EventDetail>('event', { eventId: id });
  if (!event.isAdmin) redirect(`/work/${id}`);
  const insights = await eventInsights(db, event);
  return (
    <Shell email={user.email || ''} admin>
      <InsightsDashboard
        event={{
          id: event.id,
          title: event.title,
          timezone: event.timezone,
        }}
        insights={insights}
      />
    </Shell>
  );
}
