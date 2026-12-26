import { NextResponse } from 'next/server';
import {
  createOpenRouterAuthStart,
  getPkceCookieOptions,
  PKCE_COOKIE_NAME,
  resolveTrustedOrigin,
  sanitizeReturnTo,
} from '@/lib/oauth/openrouter';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const safeReturnTo = sanitizeReturnTo(searchParams.get('returnTo'));
    const trustedOrigin = resolveTrustedOrigin(request);

    const authStart = createOpenRouterAuthStart(trustedOrigin, safeReturnTo);

    const response = NextResponse.redirect(authStart.authUrl, 302);
    response.cookies.set(
      PKCE_COOKIE_NAME,
      authStart.pkceCookieValue,
      getPkceCookieOptions(request),
    );
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (err) {
    console.error(
      '[GET /api/oauth/openrouter/start] error:',
      err instanceof Error ? err.message : 'Unexpected error',
    );
    const fallbackOrigin = resolveTrustedOrigin(request);
    const fallbackUrl = new URL('/queue', fallbackOrigin);
    fallbackUrl.searchParams.set('oauth', 'error');
    fallbackUrl.searchParams.set(
      'reason',
      'Unable to initialize OpenRouter OAuth PKCE flow.',
    );
    return NextResponse.redirect(fallbackUrl, 302);
  }
}
