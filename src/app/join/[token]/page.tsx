import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, CalendarDays, ShieldCheck } from 'lucide-react';
import { acceptInvite } from '../actions';
import { isConfigured } from '@/server/config';
import { previewInvite, validInviteToken } from '@/server/invites';
import { roleHelp, roleLabels } from '@/lib/people';
export const metadata = {
  title: 'Join your team · Yingira',
  robots: { index: false, follow: false },
};
export default async function Join({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  if (!isConfigured()) redirect('/setup');
  const { token } = await params;
  const { error } = await searchParams;
  const preview = validInviteToken(token)
    ? await previewInvite(token)
    : ({
        ok: false,
        message: 'This invite link is not valid. Ask your admin for a new one.',
      } as const);
  return (
    <div className="auth-page">
      <section className="auth-story">
        <Link className="brand" href="/">
          <span className="brand-mark">y</span> yingira.
        </Link>
        <div>
          <span className="eyebrow">YOU’RE INVITED</span>
          <h1>
            Your team
            <br />
            is waiting
            <br />
            <em>for you.</em>
          </h1>
          <p>
            Set your password once. Your role and events are already
            <br />
            set up by your admin.
          </p>
        </div>
        <span>Built for the moments that bring us together.</span>
      </section>
      <main className="auth-form">
        <Link href="/" className="mobile-brand brand">
          yingira.
        </Link>
        {!preview.ok ? (
          <>
            <span className="eyebrow">INVITE LINK</span>
            <h2>We couldn’t open this invite.</h2>
            <div className="notice error" role="alert">
              {preview.message}
            </div>
            <p className="auth-switch">
              Already have an account? <Link href="/login">Sign in</Link>
            </p>
          </>
        ) : (
          <>
            <span className="eyebrow">
              JOIN {preview.data.organization.toUpperCase()}
            </span>
            <h2>
              {preview.data.account === 'confirmed'
                ? 'Sign in to accept.'
                : 'Activate your account.'}
            </h2>
            <div className="invite-summary">
              <p>
                <ShieldCheck size={16} />
                <strong>{roleLabels[preview.data.role]}</strong> ·{' '}
                {roleHelp[preview.data.role]}
              </p>
              {preview.data.events.length > 0 && (
                <p>
                  <CalendarDays size={16} />
                  {preview.data.events.join(', ')}
                </p>
              )}
            </div>
            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}
            <form action={acceptInvite}>
              <input type="hidden" name="token" value={token} />
              <label>
                Email address
                <input
                  type="email"
                  value={preview.data.email}
                  readOnly
                  autoComplete="username"
                />
              </label>
              {preview.data.account !== 'confirmed' && (
                <label>
                  Full name
                  <input
                    name="name"
                    autoComplete="name"
                    defaultValue={preview.data.name ?? ''}
                    required
                    minLength={2}
                    maxLength={120}
                  />
                </label>
              )}
              <label>
                {preview.data.account === 'confirmed'
                  ? 'Your password'
                  : 'Choose a password'}
                <input
                  type="password"
                  name="password"
                  autoComplete={
                    preview.data.account === 'confirmed'
                      ? 'current-password'
                      : 'new-password'
                  }
                  required
                  minLength={preview.data.account === 'confirmed' ? 1 : 12}
                  maxLength={128}
                />
              </label>
              {preview.data.account !== 'confirmed' && (
                <small>
                  At least 12 characters. No confirmation email needed.
                </small>
              )}
              <button className="button">
                {preview.data.account === 'confirmed'
                  ? 'Sign in and join'
                  : 'Activate and continue'}
                <ArrowRight size={17} />
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
