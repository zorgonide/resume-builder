import type { NextRequest } from 'next/server';
import { isSameOrigin } from '@/lib/auth';
import { authError, authRedirect } from '../responses';

export function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return authError('Request not allowed.', 403);
  return authRedirect(request, '/login', { token: '', seconds: 0 });
}
