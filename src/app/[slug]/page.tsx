import { notFound, redirect } from 'next/navigation';
import InvitationPage from '../i/[token]/page';
import { resolveShareSlug } from '@/server/invitation-links';
import { invitationMetadata } from '@/server/share-metadata';
import { appOrigin } from '@/server/config';
import type { Metadata } from 'next';
export const dynamic = 'force-dynamic';
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const result = await resolveShareSlug(slug).catch(() => null);
  if (!result) return {};
  return invitationMetadata(result.token, `${appOrigin()}/${result.slug}`);
}
export default async function GuestSharePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const result = await resolveShareSlug(slug);
  if (!result) notFound();
  // A link sent before the guest was renamed still works and moves to the
  // current readable address.
  if (result.slug !== slug) redirect(`/${result.slug}`);
  // Render the same invitation in place, retaining its readable address. The QR
  // and RSVP continue using the canonical token and all existing access checks.
  return InvitationPage({ params: Promise.resolve({ token: result.token }) });
}
