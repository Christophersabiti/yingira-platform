import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Shell } from '@/components/shell';
import { EventOperations } from '@/components/event-operations';
import { authenticated, query } from '@/server/data';
import type { EventDetail } from '@/lib/contracts';
import { emailReady } from '@/server/mail';
const tabs = ['responses', 'seating', 'communication'] as const;
const filters = ['all', 'pending', 'yes', 'no'] as const;
export default async function OperationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; filter?: string }>;
}) {
  const { id } = await params;
  const q = await searchParams;
  const tab = tabs.find((t) => t === q.tab) ?? 'responses';
  const filter = filters.find((f) => f === q.filter) ?? 'all';
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { db, user } = await authenticated();
  const event = await query<EventDetail>('event', { eventId: id });
  if (!event.isAdmin) notFound();
  const r = await db.rpc('yingira_operations', {
    p_action: 'state',
    p_data: { eventId: id },
  });
  if (r.error) throw Error('Event operations are unavailable.');
  return (
    <Shell email={user.email || ''} admin>
      <EventOperations
        key={`${tab}:${filter}`}
        initialTab={tab}
        initialFilter={filter}
        eventId={id}
        title={event.title}
        initial={r.data}
        emailConfigured={emailReady()}
      />
    </Shell>
  );
}
