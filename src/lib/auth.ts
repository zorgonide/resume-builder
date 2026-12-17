import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest } from 'next/server';

export const SESSION_COOKIE = 'cv-tailor-session';
export const SESSION_SECONDS = 8 * 60 * 60;
export const MAX_PASSWORD_BYTES = 1024;

function hostedOnVercel() {
  return process.env.VERCEL === '1' || !!process.env.VERCEL_ENV || !!process.env.VERCEL_TARGET_ENV;
}

export function isHttps(request: NextRequest) {
  return hostedOnVercel() || request.nextUrl.protocol === 'https:';
}

export function isSameOrigin(request: NextRequest) {
  const host = request.headers.get('host');
  const origin = host ? `${isHttps(request) ? 'https' : 'http'}://${host}` : request.nextUrl.origin;
  return request.headers.get('origin') === origin;
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export function authConfig() {
  if (process.env.NODE_ENV !== 'production' && !hostedOnVercel()) return { mode: 'off' } as const;

  const password = process.env.APP_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!password?.trim() || Buffer.byteLength(password) > MAX_PASSWORD_BYTES ||
      !secret || !/^[a-f0-9]{64}$/i.test(secret)) return { mode: 'unconfigured' } as const;

  const passwordHash = digest(password);
  const key = createHmac('sha256', Buffer.from(secret, 'hex')).update('cv-tailor-session:').update(passwordHash).digest();
  return { mode: 'required', passwordHash, key } as const;
}

export function passwordMatches(password: string, passwordHash: Buffer) {
  return Buffer.byteLength(password) <= MAX_PASSWORD_BYTES && timingSafeEqual(digest(password), passwordHash);
}

export function issueSession(key: Uint8Array) {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setIssuedAt()
    .setIssuer('cv-tailor').setExpirationTime(`${SESSION_SECONDS}s`).sign(key);
}

export async function authStatus(request: NextRequest) {
  const config = authConfig();
  if (config.mode === 'off') return 'allowed';
  if (config.mode === 'unconfigured') return 'unconfigured';

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 1024) return 'unauthorized';
  try {
    await jwtVerify(token, config.key, { algorithms: ['HS256'], issuer: 'cv-tailor', requiredClaims: ['exp'] });
    return 'allowed';
  } catch {
    return 'unauthorized';
  }
}