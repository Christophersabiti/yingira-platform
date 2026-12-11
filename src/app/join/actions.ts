'use server';
import { z } from 'zod';
import { redirect } from 'next/navigation';
import { supabase } from '@/server/supabase';
import {
  acceptInviteFor,
  previewInvite,
  serviceClient,
  validInviteToken,
} from '@/server/invites';
const input = z.object({
  token: z.string(),
  name: z.string().trim().max(120).optional().default(''),
  password: z.string().min(1).max(128),
});
// One step from invite link to signed-in: the link proves the admin invited
// this email, so the account is created already confirmed (no second email).
export async function acceptInvite(form: FormData) {
  const value = input.safeParse(Object.fromEntries(form));
  const token = String(form.get('token') ?? '');
  const back = (message: string) =>
    redirect(`/join/${token}?error=${encodeURIComponent(message)}`);
  if (!value.success || !validInviteToken(value.data.token))
    return back('Check your details and try again.');
  const { name, password } = value.data;
  const preview = await previewInvite(token);
  if (!preview.ok) return back(preview.message);
  const invite = preview.data;
  const db = await supabase();
  if (invite.account === 'confirmed') {
    const { data, error } = await db.auth.signInWithPassword({
      email: invite.email,
      password,
    });
    if (error || !data.user)
      return back(
        'That password does not match your existing Yingira account. Check it and try again.',
      );
    const accepted = await acceptInviteFor(token, data.user.id, name);
    if (!accepted.ok) return back(accepted.message);
    redirect('/dashboard');
  }
  if (name.length < 2) return back('Enter your full name.');
  if (password.length < 12)
    return back('Use a password of at least 12 characters.');
  const admin = serviceClient().auth.admin;
  const attributes = {
    password,
    email_confirm: true,
    user_metadata: { full_name: name },
  };
  const created =
    invite.account === 'unconfirmed' && invite.userId
      ? await admin.updateUserById(invite.userId, attributes)
      : await admin.createUser({ email: invite.email, ...attributes });
  if (created.error || !created.data.user)
    return back(
      created.error?.code === 'weak_password'
        ? 'Choose a stronger password.'
        : 'Your account could not be created. Try again.',
    );
  const accepted = await acceptInviteFor(token, created.data.user.id, name);
  if (!accepted.ok) return back(accepted.message);
  const { error } = await db.auth.signInWithPassword({
    email: invite.email,
    password,
  });
  if (error)
    redirect(
      '/login?message=Your+account+is+ready.+Sign+in+with+your+new+password.',
    );
  redirect('/dashboard');
}
