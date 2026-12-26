import { NextResponse } from 'next/server';
import {
  getClearedCookieOptions,
  LLM_SESSION_COOKIE_NAME,
  OPENROUTER_REVOKE_URL,
  PKCE_COOKIE_NAME,
} from '@/lib/oauth/openrouter';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const response = NextResponse.json(
    {
      ok: true,
      revokeUrl: OPENROUTER_REVOKE_URL,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );

  const clearedOptions = getClearedCookieOptions(request);
  response.cookies.set(LLM_SESSION_COOKIE_NAME, '', clearedOptions);
  response.cookies.set(PKCE_COOKIE_NAME, '', clearedOptions);
  return response;
}
