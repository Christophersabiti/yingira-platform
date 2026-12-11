import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { publicConfig } from './config';
import { tokenDigest } from '@/lib/tokens';
import type { InvitePreview } from '@/lib/people';
type Reply<T> =
  { ok: true; data: T } | { ok: false; code: string; message: string };
export function serviceClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw Error('Service unavailable');
  return createClient(publicConfig().url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export const validInviteToken = (token: string) =>
  /^[A-Za-z0-9_-]{43}$/.test(token);
async function call<T>(action: string, data: Record<string, unknown>) {
  const result = await serviceClient().rpc('yingira_invite', {
    p_action: action,
    p_data: data,
  });
  if (result.error) throw Error('Invite service unavailable');
  return result.data as Reply<T>;
}
export function previewInvite(token: string) {
  return call<InvitePreview>('preview', { tokenHash: tokenDigest(token) });
}
export function acceptInviteFor(token: string, userId: string, name: string) {
  return call<{ role: string; events: number }>('accept', {
    tokenHash: tokenDigest(token),
    userId,
    name,
  });
}
