import { NextResponse } from 'next/server';
import {
  createSessionCookiePayload,
  exchangeOpenRouterCode,
  extractCookieValue,
  fetchOpenRouterKeyHealth,
  getClearedCookieOptions,
  getLlmSessionCookieOptions,
  LLM_SESSION_COOKIE_NAME,
  PKCE_COOKIE_NAME,
  resolveTrustedOrigin,
  sanitizeReturnTo,
  sealLlmSession,
  unsealPkcePayload,
  verifyPkceCallbackState,
} from '@/lib/oauth/openrouter';

export const runtime = 'nodejs';

function buildReturnRedirectUrl(
  origin: string,
  returnTo: string,
  params: Record<string, string | undefined>,
): URL {
  const safePath = sanitizeReturnTo(returnTo);
  const url = new URL(safePath, origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, value);
    }
  }
  return url;
}

export async function GET(request: Request) {
  const origin = resolveTrustedOrigin(request);
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code')?.trim() || null;
  const state = searchParams.get('state')?.trim() || null;
  const oauthError = searchParams.get('error')?.trim() || null;
  const oauthErrorDescription =
    searchParams.get('error_description')?.trim() || null;

  const rawPkceCookie = extractCookieValue(request, PKCE_COOKIE_NAME);
  const fallbackReturnTo = sanitizeReturnTo(
    unsealPkcePayload(rawPkceCookie)?.returnTo,
  );

  // 1. User cancelled or provider returned an OAuth error
  if (oauthError) {
    const isCancelled =
      oauthError === 'access_denied' || oauthError === 'cancelled';
    const redirectUrl = buildReturnRedirectUrl(origin, fallbackReturnTo, {
      oauth: isCancelled ? 'cancelled' : 'error',
      reason:
        oauthErrorDescription ||
        (isCancelled
          ? 'OpenRouter authorization was cancelled.'
          : `OpenRouter returned error: ${oauthError}`),
    });
    const res = NextResponse.redirect(redirectUrl, 302);
    res.cookies.set(PKCE_COOKIE_NAME, '', getClearedCookieOptions(request));
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  // 2. Verify sealed PKCE cookie & timing-safe CSRF state
  const verified = verifyPkceCallbackState(rawPkceCookie, state);
  if (!verified.valid) {
    const redirectUrl = buildReturnRedirectUrl(origin, fallbackReturnTo, {
      oauth: 'error',
      reason: verified.reason,
    });
    const res = NextResponse.redirect(redirectUrl, 302);
    res.cookies.set(PKCE_COOKIE_NAME, '', getClearedCookieOptions(request));
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  const returnTo = verified.payload.returnTo;

  // 3. Require authorization code
  if (!code) {
    const redirectUrl = buildReturnRedirectUrl(origin, returnTo, {
      oauth: 'error',
      reason: 'OpenRouter callback did not include an authorization code.',
    });
    const res = NextResponse.redirect(redirectUrl, 302);
    res.cookies.set(PKCE_COOKIE_NAME, '', getClearedCookieOptions(request));
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  // 4. Server-side PKCE code exchange -> encrypted HttpOnly cp_llm_session cookie
  try {
    const exchanged = await exchangeOpenRouterCode(
      code,
      verified.payload.codeVerifier,
    );
    const health = await fetchOpenRouterKeyHealth(exchanged.key);

    const sessionPayload = createSessionCookiePayload({
      provider: 'openrouter_oauth',
      apiKey: exchanged.key,
      userId: exchanged.userId,
      keyLabel: health?.label ?? 'OpenRouter OAuth Session',
      isFreeTier: health?.isFreeTier ?? false,
      creditLimitRemaining: health?.limitRemaining ?? null,
    });

    const sealedSession = sealLlmSession(sessionPayload);
    const redirectUrl = buildReturnRedirectUrl(origin, returnTo, {
      oauth: 'connected',
    });

    const res = NextResponse.redirect(redirectUrl, 302);
    res.cookies.set(PKCE_COOKIE_NAME, '', getClearedCookieOptions(request));
    res.cookies.set(
      LLM_SESSION_COOKIE_NAME,
      sealedSession,
      getLlmSessionCookieOptions(request),
    );
    res.headers.set('Cache-Control', 'no-store');
    return res;
  } catch (err) {
    const reason =
      err instanceof Error
        ? err.message
        : 'OpenRouter authorization code exchange failed.';
    console.error('[GET /api/oauth/openrouter/callback] exchange error:', reason);
    const redirectUrl = buildReturnRedirectUrl(origin, returnTo, {
      oauth: 'error',
      reason,
    });
    const res = NextResponse.redirect(redirectUrl, 302);
    res.cookies.set(PKCE_COOKIE_NAME, '', getClearedCookieOptions(request));
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
}
