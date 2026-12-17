import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authStatus, SESSION_COOKIE, SESSION_SECONDS } from '@/lib/auth';
import { proxy } from '@/proxy';
import { POST as login } from './login/route';
import { POST as logout } from './logout/route';

vi.mock('server-only', () => ({}));

const origin = 'https://cv.example';
const password = 'test-password+with symbols';

function submission(action: 'login' | 'logout', body: URLSearchParams = new URLSearchParams({ password }), from = origin) {
  return new NextRequest(`${origin}/api/auth/${action}`, { method: 'POST', headers: { origin: from }, body });
}

function home(token?: string) {
  return new NextRequest(origin, { headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {} });
}

async function signedIn() {
  const response = await login(submission('login'));
  const session = response.cookies.get(SESSION_COOKIE);
  if (!session) throw new Error('Expected session cookie');
  return { response, session };
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('APP_PASSWORD', password);
  vi.stubEnv('SESSION_SECRET', 'a1'.repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('shared app password', () => {
  it('redirects signed-out page requests and allows signed-in requests with a secure cookie', async () => {
    const denied = await proxy(home());
    expect(denied.status).toBe(307);
    expect(denied.headers.get('location')).toBe(`${origin}/login`);
    expect(denied.headers.get('cache-control')).toContain('no-store');

    const { response, session } = await signedIn();
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/');
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SESSION_SECONDS });
    expect(session.domain).toBeUndefined();
    const approved = await proxy(home(session.value));
    expect(approved.headers.get('x-middleware-next')).toBe('1');
    expect(approved.headers.get('cache-control')).toBe('private, no-store');
  });

  it('accepts the browser origin when Vercel forwards an internal URL', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    const response = await login(
      new NextRequest('http://internal/api/auth/login', {
        method: 'POST',
        headers: { host: 'cv.example', origin },
        body: new URLSearchParams({ password }),
      }),
    );
    expect(response.headers.get('location')).toBe('/');
    expect(response.cookies.get(SESSION_COOKIE)?.secure).toBe(true);
  });

  it('rejects incorrect passwords and oversized bodies without setting a cookie', async () => {
    for (const value of ['incorrect', 'x'.repeat(4000)]) {
      const request = submission('login', new URLSearchParams({ password: value }));
      expect(request.headers.has('content-length')).toBe(false);
      const response = await login(request);
      expect(response.headers.get('location')).toBe('/login?error=1');
      expect(response.cookies.get(SESSION_COOKIE)).toBeUndefined();
    }
  });

  it('rejects cross-origin login and logout and clears the cookie on same-origin logout', async () => {
    const body = new URLSearchParams({ password });
    expect((await login(submission('login', body, 'https://other.example'))).status).toBe(403);
    expect(logout(submission('logout', body, 'null')).status).toBe(403);
    expect(logout(new NextRequest(`${origin}/api/auth/logout`, { method: 'POST' })).status).toBe(403);
    const response = logout(submission('logout'));
    expect(response.headers.get('location')).toBe('/login');
    expect(response.cookies.get(SESSION_COOKIE)).toMatchObject({ value: '', maxAge: 0, path: '/' });
  });

  it('rejects tampered and expired sessions', async () => {
    vi.useFakeTimers();
    const { session } = await signedIn();
    expect(await authStatus(home(`${session.value}x`))).toBe('unauthorized');
    vi.setSystemTime(Date.now() + SESSION_SECONDS * 1000);
    expect(await authStatus(home(session.value))).toBe('unauthorized');
  });

  it.each([
    ['APP_PASSWORD', 'new-test-password'],
    ['SESSION_SECRET', 'b2'.repeat(32)],
  ])('invalidates sessions when %s changes', async (variable, replacement) => {
    const { session } = await signedIn();
    vi.stubEnv(variable, replacement);
    expect(await authStatus(home(session.value))).toBe('unauthorized');
  });

  it('fails closed with an invalid session secret in production and Vercel preview', async () => {
    vi.stubEnv('SESSION_SECRET', 'short-secret');
    expect((await proxy(home())).status).toBe(503);
    expect((await login(submission('login'))).status).toBe(503);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await proxy(home())).status).toBe(503);
  });

  it('leaves ordinary local development open', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    for (const variable of ['VERCEL', 'VERCEL_ENV', 'VERCEL_TARGET_ENV']) vi.stubEnv(variable, undefined);
    expect(await authStatus(home())).toBe('allowed');
  });
});
