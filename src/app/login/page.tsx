import { AuthPage } from '@/components/auth-page';
import { isConfigured } from '@/server/config';
import { redirect } from 'next/navigation';
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string; resend?: string }>;
}) {
  if (!isConfigured()) redirect('/setup');
  const { resend, ...params } = await searchParams;
  return <AuthPage {...params} resend={resend === '1'} />;
}
