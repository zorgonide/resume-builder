import { NextResponse, type NextRequest } from 'next/server';
import { authStatus } from '@/lib/auth';

export async function proxy(request: NextRequest) {
  const access = await authStatus(request);
  const headers = { 'Cache-Control': 'private, no-store' };
  if (access === 'allowed') return NextResponse.next({ headers });
  if (access === 'unconfigured') return new NextResponse('App access is not configured.', { status: 503, headers });
  return NextResponse.redirect(new URL('/login', request.url), { status: 307, headers });
}

export const config = { matcher: '/' };
