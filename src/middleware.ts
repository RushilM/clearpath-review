import { NextResponse, type NextRequest } from 'next/server';

// ============================================================================
// ClearPath Review — Edge-Safe Workspace Cookie Bootstrap Middleware
// Issues `cp_ws_id` on initial page navigation so parallel client API requests
// share a single isolated workspace instead of racing to seed multiple workspaces.
// ============================================================================

const WORKSPACE_COOKIE_NAME = 'cp_ws_id';
const WORKSPACE_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days
const VALID_WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    const primary = forwardedProto.split(',')[0]?.trim().toLowerCase();
    if (primary === 'https') return true;
    if (primary === 'http') return false;
  }

  if (request.nextUrl.protocol === 'https:') return true;
  if (request.nextUrl.protocol === 'http:') return false;

  return (
    Boolean(process.env.VERCEL) ||
    process.env.APP_ORIGIN?.startsWith('https://') === true
  );
}

export function middleware(request: NextRequest): NextResponse {
  const existing = request.cookies.get(WORKSPACE_COOKIE_NAME)?.value;
  if (existing && VALID_WORKSPACE_ID_REGEX.test(existing)) {
    return NextResponse.next();
  }

  const workspaceId = `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const response = NextResponse.next();

  response.cookies.set(WORKSPACE_COOKIE_NAME, workspaceId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: WORKSPACE_COOKIE_MAX_AGE_SEC,
    secure: isHttpsRequest(request),
  });

  return response;
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|mock-affiliates).*)'],
};
