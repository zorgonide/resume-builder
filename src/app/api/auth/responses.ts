import { NextResponse, type NextRequest } from 'next/server';
import { isHttps, SESSION_COOKIE } from '@/lib/auth';

const headers = { 'Cache-Control': 'private, no-store' };

export function authError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

export function authRedirect(request: NextRequest, path: string, session?: { token: string; seconds: number }) {
  const response = new NextResponse(null, { status: 303, headers: { ...headers, Location: path } });
  if (session) {
    response.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      secure: isHttps(request),
      sameSite: 'lax',
      path: '/',
      maxAge: session.seconds,
    });
  }
  return response;
}
