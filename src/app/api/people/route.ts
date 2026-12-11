import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { peopleSchema } from '@/lib/people';
import { tokenDigest } from '@/lib/tokens';
import { appOrigin, isAllowedOrigin } from '@/server/config';
import { supabase } from '@/server/supabase';
const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ ok: false, code, message }, { status });
export async function POST(request: NextRequest) {
  if (!isAllowedOrigin(request))
    return fail(403, 'FORBIDDEN', 'This request is not allowed.');
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 16384) throw new Error();
    body = JSON.parse(text);
  } catch {
    return fail(400, 'INVALID_INPUT', 'Invalid request.');
  }
  const parsed = peopleSchema.safeParse(body);
  if (!parsed.success)
    return fail(
      422,
      'INVALID_INPUT',
      parsed.error.issues[0]?.message ?? 'Check your fields.',
    );
  const db = await supabase();
  const { data: auth, error: authError } = await db.auth.getUser();
  if (authError || !auth.user)
    return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  const { action, ...payload } = parsed.data;
  // The link token is shown once to the admin; only its digest is stored.
  const token =
    action === 'invite' || action === 'resend_invite'
      ? randomBytes(32).toString('base64url')
      : undefined;
  const result = await db.rpc('yingira_people', {
    p_action: action,
    p_data: token ? { ...payload, tokenHash: tokenDigest(token) } : payload,
  });
  if (result.error) {
    const forbidden = result.error.code === '42501';
    return fail(
      forbidden ? 403 : 400,
      forbidden ? 'FORBIDDEN' : 'REQUEST_FAILED',
      forbidden
        ? 'Only company admins can manage users.'
        : 'The change could not be saved. Refresh and try again.',
    );
  }
  const reply = result.data as {
    ok: boolean;
    data?: Record<string, unknown>;
  };
  if (reply.ok && token && reply.data?.added !== true)
    reply.data = { ...reply.data, link: `${appOrigin()}/join/${token}` };
  return NextResponse.json(reply);
}
