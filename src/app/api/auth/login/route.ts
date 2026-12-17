import type { NextRequest } from 'next/server';
import { authConfig, isSameOrigin, issueSession, MAX_PASSWORD_BYTES, passwordMatches, SESSION_SECONDS } from '@/lib/auth';
import { authError, authRedirect } from '../responses';

const MAX_FORM_BYTES = MAX_PASSWORD_BYTES * 3 + 32;

async function readPassword(request: NextRequest) {
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim();
  if (type !== 'application/x-www-form-urlencoded' ||
      Number(request.headers.get('content-length')) > MAX_FORM_BYTES) return null;

  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FORM_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    return form.size === 1 ? form.get('password') : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return authError('Request not allowed.', 403);
  const config = authConfig();
  if (config.mode === 'off') return authRedirect(request, '/');
  if (config.mode === 'unconfigured') return authError('App access is not configured.', 503);

  const password = await readPassword(request);
  if (password === null || !passwordMatches(password, config.passwordHash)) {
    return authRedirect(request, '/login?error=1');
  }

  return authRedirect(request, '/', { token: await issueSession(config.key), seconds: SESSION_SECONDS });
}