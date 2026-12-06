import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { appOrigin, encryptionKey, publicConfig } from './config';
import { openToken } from '@/lib/tokens';
import { shareSlugPattern } from '@/lib/invitation-links';

export async function eventShareLinks(
  db: SupabaseClient,
  eventId: string,
): Promise<Record<string, string>> {
  const { data, error } = await db.rpc('yingira_guest_share_links', {
    p_event_id: eventId,
  });
  if (error) throw Error('Guest URLs are unavailable. Please try again.');
  return Object.fromEntries(
    Object.entries(data as Record<string, string>).map(([id, slug]) => [
      id,
      `${appOrigin()}/${slug}`,
    ]),
  );
}
export async function staleShareLinks(
  db: SupabaseClient,
  eventId: string,
): Promise<string[]> {
  const { data, error } = await db.rpc('yingira_stale_share_links', {
    p_event_id: eventId,
  });
  if (error) throw Error('Unable to check guest URLs. Please try again.');
  return data as string[];
}
export async function regenerateShareLinks(
  db: SupabaseClient,
  eventId: string,
  guestIds: string[],
): Promise<Record<string, string>> {
  const { data, error } = await db.rpc('yingira_regenerate_share_links', {
    p_event_id: eventId,
    p_guest_ids: guestIds,
  });
  if (error)
    throw Error(
      error.code === '42501' || error.code === 'P0001'
        ? error.message
        : 'Unable to regenerate guest URLs. Please try again.',
    );
  return Object.fromEntries(
    Object.entries(data as Record<string, string>).map(([id, slug]) => [
      id,
      `${appOrigin()}/${slug}`,
    ]),
  );
}
async function resolve(
  input: { p_token: string } | { p_slug: string },
): Promise<{ slug: string; ciphertext: string } | null> {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw Error('Invitation links are not configured');
  const db = createClient(publicConfig().url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc('yingira_resolve_share_link', input);
  if (error) throw Error('Invitation link service unavailable');
  return data;
}
export async function shareUrlForToken(token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const result = await resolve({ p_token: token });
  return result ? `${appOrigin()}/${result.slug}` : null;
}
// Returns the token plus the alias's current form: a renamed guest's old URL
// resolves to the same token and reports the new slug so callers can redirect.
export async function resolveShareSlug(
  slug: string,
): Promise<{ token: string; slug: string } | null> {
  if (!shareSlugPattern.test(slug)) return null;
  const result = await resolve({ p_slug: slug });
  if (!result) return null;
  for (const key of [
    encryptionKey(),
    process.env.INVITATION_PREVIOUS_ENCRYPTION_KEY,
  ].filter((key): key is string => !!key)) {
    try {
      return { token: openToken(result.ciphertext, key), slug: result.slug };
    } catch {
      /* Try retained key. */
    }
  }
  return null;
}
