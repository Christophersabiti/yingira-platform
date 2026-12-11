import { redirect } from 'next/navigation';
import { Shell } from '@/components/shell';
import { TeamManager } from '@/components/team-manager';
import { authenticated, query } from '@/server/data';
import type { Dashboard } from '@/lib/contracts';
import type { Directory } from '@/lib/people';
export const metadata = { title: 'Team · Yingira' };
export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ org?: string }>;
}) {
  const { db, user } = await authenticated();
  const dashboard = await query<Dashboard>('dashboard');
  if (dashboard.organizations.length === 0) redirect('/dashboard');
  const { org } = await searchParams;
  const organization =
    dashboard.organizations.find((o) => o.id === org) ??
    dashboard.organizations[0];
  const result = await db.rpc('yingira_people', {
    p_action: 'list',
    p_data: { organizationId: organization.id },
  });
  if (result.error || !result.data?.ok)
    throw new Error('Could not load your team. Refresh and try again.');
  return (
    <Shell email={user.email ?? ''} admin active="team">
      <TeamManager
        directory={result.data.data as Directory}
        organizations={dashboard.organizations}
      />
    </Shell>
  );
}
