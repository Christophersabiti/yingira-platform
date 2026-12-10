import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { appOrigin, qrOrigins } from '@/server/config';
import { parseQr } from '@/lib/contracts';

const custom = 'yingiraevents.sabtechonline.com';
afterEach(() => vi.unstubAllEnvs());

describe('appOrigin', () => {
  it('keeps the custom domain in production when APP_ORIGIN is a vercel.app alias', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', custom);
    vi.stubEnv('APP_ORIGIN', 'https://yingira-platform.vercel.app');
    expect(appOrigin()).toBe(`https://${custom}`);
  });
  it('uses the custom domain in production when APP_ORIGIN is unset', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', custom);
    vi.stubEnv('APP_ORIGIN', undefined);
    expect(appOrigin()).toBe(`https://${custom}`);
  });
  it('respects an explicit custom APP_ORIGIN', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', custom);
    vi.stubEnv('APP_ORIGIN', 'https://events.example.com/');
    expect(appOrigin()).toBe('https://events.example.com');
  });
  it('uses APP_ORIGIN outside production', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', custom);
    vi.stubEnv('APP_ORIGIN', 'http://localhost:3000');
    expect(appOrigin()).toBe('http://localhost:3000');
  });
});

describe('gate QR origins', () => {
  it('admits QR codes printed on the custom domain or the vercel.app alias', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', custom);
    vi.stubEnv('APP_ORIGIN', 'https://yingira-platform.vercel.app');
    const t = 'a'.repeat(43);
    const origins = qrOrigins();
    expect(origins[0]).toBe(`https://${custom}`);
    expect(parseQr(`https://${custom}/i/${t}`, origins)).toBe(t);
    expect(parseQr(`https://yingira-platform.vercel.app/i/${t}`, origins)).toBe(
      t,
    );
    expect(parseQr(`https://evil.test/i/${t}`, origins)).toBeNull();
  });
});
