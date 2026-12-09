import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { supabase } from '@/server/supabase';
import { appOrigin } from '@/server/config';
const emailOtpType = z.enum([
  'signup',
  'email',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
]);
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get('token_hash');
  const type = emailOtpType.safeParse(params.get('type'));
  const code = params.get('code');
  const db = await supabase();
  // Token-hash links (from the email template) work in any browser or device.
  if (tokenHash && type.success) {
    const { error } = await db.auth.verifyOtp({
      type: type.data,
      token_hash: tokenHash,
    });
    if (!error) return NextResponse.redirect(`${appOrigin()}/dashboard`);
  } else if (code) {
    // PKCE codes only work in the browser that started sign-up.
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${appOrigin()}/dashboard`);
  }
  return NextResponse.redirect(
    `${appOrigin()}/login?resend=1&error=This+confirmation+link+has+expired+or+was+already+used.+Request+a+new+one+below.`,
  );
}
