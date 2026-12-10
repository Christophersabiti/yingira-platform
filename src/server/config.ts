import 'server-only';
export function isConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}
export function publicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Supabase is not configured');
  return { url, key };
}
export function encryptionKey() {
  const key = process.env.INVITATION_ENCRYPTION_KEY;
  if (!key) throw new Error('Invitation encryption is not configured');
  return key;
}
// Links already shared with guests use the custom domain. In production a
// missing or *.vercel.app APP_ORIGIN must not silently switch new links to the
// vercel.app alias, so fall back to the project's production custom domain.
export function appOrigin() {
  const configured = process.env.APP_ORIGIN;
  const production =
    process.env.VERCEL_ENV === 'production'
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : undefined;
  if (
    production &&
    (!configured || new URL(configured).hostname.endsWith('.vercel.app'))
  )
    return new URL(`https://${production}`).origin;
  return new URL(configured ?? 'http://localhost:3000').origin;
}
// Printed cards may carry QR codes from the vercel.app alias; the gate still
// admits them because the alias redirects to the same deployment.
const legacyQrOrigins = ['https://yingira-platform.vercel.app'];
export function qrOrigins() {
  const configured = process.env.APP_ORIGIN;
  return [
    ...new Set([
      appOrigin(),
      ...(configured ? [new URL(configured).origin] : []),
      ...legacyQrOrigins,
    ]),
  ];
}
export function isAllowedOrigin(request: Request) {
  // Fetch Metadata is browser-controlled: page scripts cannot forge Sec-* headers.
  // This supports same-origin requests on deployment aliases without trusting Host
  // or forwarded headers. Older clients must still match the configured origin.
  return (
    request.headers.get('sec-fetch-site') === 'same-origin' ||
    request.headers.get('origin') === appOrigin()
  );
}
