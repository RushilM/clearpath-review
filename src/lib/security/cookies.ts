// ============================================================================
// ClearPath Review — Edge-Safe Cookie & Trusted Origin Helpers
// Strictly zero Node.js built-ins (safe for Next.js Edge Middleware & Node API).
// ============================================================================

export type CookieReadableRequest =
  | Request
  | {
      url?: string;
      nextUrl?: { protocol?: string; origin?: string };
      cookies?: { get(name: string): { value: string } | undefined };
      headers?: { get(name: string): string | null };
    };

/**
 * Determines whether cookies should set the `Secure` attribute based on the
 * actual request transport (so local HTTP `next start` works while HTTPS/Vercel stays Secure).
 */
export function shouldUseSecureCookie(request?: CookieReadableRequest): boolean {
  if (request) {
    if (
      'headers' in request &&
      request.headers &&
      typeof request.headers.get === 'function'
    ) {
      const forwardedProto = request.headers.get('x-forwarded-proto');
      if (forwardedProto) {
        const primary = forwardedProto.split(',')[0]?.trim().toLowerCase();
        if (primary === 'https') return true;
        if (primary === 'http') return false;
      }
    }

    if (
      'nextUrl' in request &&
      request.nextUrl &&
      typeof request.nextUrl.protocol === 'string'
    ) {
      if (request.nextUrl.protocol === 'https:') return true;
      if (request.nextUrl.protocol === 'http:') return false;
    }

    if ('url' in request && typeof request.url === 'string') {
      if (request.url.startsWith('https://')) return true;
      if (request.url.startsWith('http://')) return false;
    }
  }

  return (
    Boolean(process.env.VERCEL) ||
    process.env.APP_ORIGIN?.trim().startsWith('https://') === true
  );
}

/**
 * Parses a named cookie from a raw HTTP Cookie header string.
 */
export function parseCookieHeader(
  cookieHeader: string | null | undefined,
  targetName: string,
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === targetName) {
      const rawVal = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

/**
 * Resolves the trusted application origin for first-party URL checks.
 * Priority:
 *   1. Explicit APP_ORIGIN env var
 *   2. Allowlisted request origin (localhost / 127.0.0.1 / *.vercel.app)
 *   3. VERCEL_PROJECT_PRODUCTION_URL (production alias, not deployment hash)
 *   4. VERCEL_URL fallback
 *   5. http://localhost:3000
 */
export function resolveTrustedOrigin(req?: Request): string {
  const appOrigin = process.env.APP_ORIGIN?.trim();
  if (appOrigin) {
    try {
      const parsed = new URL(appOrigin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to next trusted source
    }
  }

  if (req) {
    try {
      const parsed = new URL(req.url);
      const host = parsed.hostname.toLowerCase();
      const isAllowedLocal = host === 'localhost' || host === '127.0.0.1';
      const isAllowedVercel =
        parsed.protocol === 'https:' && host.endsWith('.vercel.app');
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (isAllowedLocal || isAllowedVercel)
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall through
    }
  }

  const prodVercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodVercelUrl) {
    const withProtocol = /^https?:\/\//i.test(prodVercelUrl)
      ? prodVercelUrl
      : `https://${prodVercelUrl}`;
    try {
      const parsed = new URL(withProtocol);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through
    }
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    const withProtocol = /^https?:\/\//i.test(vercelUrl)
      ? vercelUrl
      : `https://${vercelUrl}`;
    try {
      const parsed = new URL(withProtocol);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through
    }
  }

  return 'http://localhost:3000';
}
