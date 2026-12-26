import { EngineMode } from '@/lib/domain/enums';
import type { LlmModelOptionDTO, LlmStatusDTO } from '@/lib/domain/types';
import {
  randomBase64Url,
  sealCookie,
  sha256Base64Url,
  timingSafeEqualStr,
  unsealCookie,
} from '@/lib/security/crypto';

// ============================================================================
// ClearPath Review — OpenRouter OAuth PKCE & Encrypted Session Key Manager
// Supports Tier B (OpenRouter OAuth PKCE + optional direct session API keys),
// Tier A (Server demo OPENROUTER_API_KEY w/ soft 30/hr cap), and Tier C fallback.
// Raw keys live ONLY in HttpOnly AES-256-GCM cookies — NEVER persisted in DB.
// ============================================================================

export const PKCE_COOKIE_NAME = 'cp_or_pkce';
export const PKCE_COOKIE_MAX_AGE_SEC = 600; // 10 minutes

export const LLM_SESSION_COOKIE_NAME = 'cp_llm_session';
export const LLM_SESSION_COOKIE_MAX_AGE_SEC = 86_400; // 24 hours

export const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth';
export const OPENROUTER_EXCHANGE_URL = 'https://openrouter.ai/api/v1/auth/keys';
export const OPENROUTER_KEY_HEALTH_URL = 'https://openrouter.ai/api/v1/key';
export const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_REVOKE_URL = 'https://openrouter.ai/settings/keys';

export const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.5-flash';
export const SERVER_DEMO_HOURLY_CAP = 30;

export const OPENROUTER_MODEL_CATALOG: readonly LlmModelOptionDTO[] = [
  {
    id: 'google/gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Default)',
    tier: 'FAST',
    description: 'Fast, low-cost structured compliance reasoning with strict JSON schema.',
  },
  {
    id: 'openrouter/free',
    label: 'OpenRouter Free Router ($0)',
    tier: 'FREE',
    description: 'Zero-cost community model router with automatic json_object fallback.',
  },
  {
    id: 'openai/gpt-4.1-mini',
    label: 'GPT-4.1 Mini',
    tier: 'FAST',
    description: 'High-precision UDAAP & Reg Z semantic analysis with deterministic JSON.',
  },
  {
    id: 'anthropic/claude-haiku-4.5',
    label: 'Claude Haiku 4.5',
    tier: 'FAST',
    description: 'Low-latency nuanced marketing review with strong quote fidelity.',
  },
  {
    id: 'anthropic/claude-sonnet-4',
    label: 'Claude Sonnet 4',
    tier: 'FRONTIER',
    description: 'Frontier legal/regulatory reasoning for complex mortgage & affiliate pages.',
  },
] as const;

export const DIRECT_PROVIDER_DEFAULT_MODELS: Record<
  'openrouter_key' | 'openai_key' | 'anthropic_key',
  string
> = {
  openrouter_key: DEFAULT_OPENROUTER_MODEL,
  openai_key: 'gpt-4.1-mini',
  anthropic_key: 'claude-haiku-4-5',
};

export type LlmSessionProvider =
  | 'openrouter_oauth'
  | 'openrouter_key'
  | 'openai_key'
  | 'anthropic_key';

export interface PkceCookiePayload {
  codeVerifier: string;
  state: string;
  returnTo: string;
  createdAt: number;
}

export interface LlmSessionCookiePayload {
  provider: LlmSessionProvider;
  apiKey: string;
  model: string;
  userId?: string | null;
  keyLabel?: string | null;
  isFreeTier?: boolean;
  creditLimitRemaining?: number | null;
  connectedAt: string;
}

export interface OpenRouterAuthStartResult {
  authUrl: string;
  callbackUrl: string;
  state: string;
  codeVerifier: string;
  codeChallenge: string;
  returnTo: string;
  pkceCookieValue: string;
}

export interface OpenRouterCodeExchangeResult {
  key: string;
  userId: string | null;
}

export interface OpenRouterKeyHealthResult {
  label: string | null;
  isFreeTier: boolean;
  limitRemaining: number | null;
  usage: number | null;
  limit: number | null;
}

export interface EffectiveLlmCredentials {
  mode: EngineMode;
  provider: LlmSessionProvider | 'openrouter_server' | 'none';
  apiKey: string | null;
  model: string;
  session: LlmSessionCookiePayload | null;
  serverDemoRemainingThisHour: number | null;
  degradedReason: string | null;
}

export type CookieInput =
  | string
  | null
  | undefined
  | Headers
  | Request
  | { get(name: string): { value: string } | undefined };

// ----------------------------------------------------------------------------
// 1. Cookie Attribute Builders & Extraction
// ----------------------------------------------------------------------------

export function shouldUseSecureCookie(request?: Request): boolean {
  if (request) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto === 'https') {
      return true;
    }
    if (forwardedProto === 'http') {
      return false;
    }
    try {
      const protocol = new URL(request.url).protocol;
      if (protocol === 'https:') return true;
      if (protocol === 'http:') return false;
    } catch {
      // Fall through to environment fallback
    }
  }

  return (
    Boolean(process.env.VERCEL) ||
    process.env.APP_ORIGIN?.trim().startsWith('https://') === true
  );
}

export function getPkceCookieOptions(request?: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: PKCE_COOKIE_MAX_AGE_SEC,
  };
}

export function getLlmSessionCookieOptions(request?: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: LLM_SESSION_COOKIE_MAX_AGE_SEC,
  };
}

export function getClearedCookieOptions(request?: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(request),
    path: '/',
    maxAge: 0,
  };
}

function parseCookieHeader(header: string, targetName: string): string | null {
  const parts = header.split(';');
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

export function extractCookieValue(
  cookieHeaderOrStore: CookieInput,
  cookieName: string,
): string | null {
  if (!cookieHeaderOrStore) {
    return null;
  }

  if (typeof cookieHeaderOrStore === 'string') {
    return parseCookieHeader(cookieHeaderOrStore, cookieName);
  }

  if (cookieHeaderOrStore instanceof Request) {
    const header = cookieHeaderOrStore.headers.get('cookie');
    return header ? parseCookieHeader(header, cookieName) : null;
  }

  if (cookieHeaderOrStore instanceof Headers) {
    const header = cookieHeaderOrStore.get('cookie');
    return header ? parseCookieHeader(header, cookieName) : null;
  }

  if (typeof cookieHeaderOrStore === 'object' && 'get' in cookieHeaderOrStore) {
    const entry = cookieHeaderOrStore.get(cookieName);
    if (!entry) return null;
    return typeof entry === 'string' ? entry : entry.value;
  }

  return null;
}

// ----------------------------------------------------------------------------
// 2. Open Redirect Guard & Trusted Origin Resolver
// ----------------------------------------------------------------------------

const SAFE_RETURN_TO_RE = /^\/(?!\/)/;

/**
 * Strictly validates post-OAuth return paths against open redirects.
 * Only relative single-slash paths (`^/(?!/)`) without backslashes or control
 * characters are permitted; everything else falls back to `/queue`.
 */
export function sanitizeReturnTo(raw?: string | null): string {
  if (typeof raw !== 'string') {
    return '/queue';
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512) {
    return '/queue';
  }
  if (/[\\\r\n\0]/.test(trimmed)) {
    return '/queue';
  }
  if (!SAFE_RETURN_TO_RE.test(trimmed)) {
    return '/queue';
  }
  // Ensure parsing against a dummy origin stays on that exact origin
  try {
    const parsed = new URL(trimmed, 'https://clearpath.internal');
    if (parsed.origin !== 'https://clearpath.internal') {
      return '/queue';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '/queue';
  }
}

/**
 * Resolves the trusted application origin for OAuth callbacks.
 * Priority: APP_ORIGIN env -> VERCEL_URL env -> allowlisted localhost/vercel req.url.
 * Never blindly trusts X-Forwarded-Host or arbitrary Host headers.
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

  return 'http://localhost:3000';
}

// ----------------------------------------------------------------------------
// 3. PKCE S256 Start, Verification, Code Exchange & Key Health
// ----------------------------------------------------------------------------

export function sealPkcePayload(payload: PkceCookiePayload): string {
  return sealCookie(payload);
}

export function unsealPkcePayload(
  rawCookieValue: string | null | undefined,
): PkceCookiePayload | null {
  const payload = unsealCookie<PkceCookiePayload>(rawCookieValue);
  if (
    !payload ||
    typeof payload.codeVerifier !== 'string' ||
    typeof payload.state !== 'string' ||
    typeof payload.returnTo !== 'string' ||
    typeof payload.createdAt !== 'number'
  ) {
    return null;
  }
  return payload;
}

export function verifyPkceCallbackState(
  rawCookieValue: string | null | undefined,
  receivedState: string | null | undefined,
  nowMs: number = Date.now(),
): { valid: true; payload: PkceCookiePayload } | { valid: false; reason: string } {
  const payload = unsealPkcePayload(rawCookieValue);
  if (!payload) {
    return { valid: false, reason: 'Missing or tampered PKCE cookie.' };
  }

  if (nowMs - payload.createdAt > PKCE_COOKIE_MAX_AGE_SEC * 1000) {
    return { valid: false, reason: 'OAuth PKCE session expired (10m TTL).' };
  }

  if (!receivedState || !timingSafeEqualStr(payload.state, receivedState)) {
    return { valid: false, reason: 'CSRF state mismatch on OAuth callback.' };
  }

  return {
    valid: true,
    payload: {
      ...payload,
      returnTo: sanitizeReturnTo(payload.returnTo),
    },
  };
}

/**
 * Creates an OpenRouter OAuth PKCE (S256) authorization redirect URL and sealed
 * 10-minute HttpOnly PKCE state cookie value.
 */
export function createOpenRouterAuthStart(
  origin: string,
  returnTo?: string | null,
): OpenRouterAuthStartResult {
  const codeVerifier = randomBase64Url(32);
  const codeChallenge = sha256Base64Url(codeVerifier);
  const state = randomBase64Url(24);
  const safeReturnTo = sanitizeReturnTo(returnTo);

  const callbackUrlObj = new URL('/api/oauth/openrouter/callback', origin);
  callbackUrlObj.searchParams.set('state', state);
  const callbackUrl = callbackUrlObj.toString();

  const authUrlObj = new URL(OPENROUTER_AUTH_URL);
  authUrlObj.searchParams.set('callback_url', callbackUrl);
  authUrlObj.searchParams.set('code_challenge', codeChallenge);
  authUrlObj.searchParams.set('code_challenge_method', 'S256');
  authUrlObj.searchParams.set('state', state);

  const pkceCookieValue = sealPkcePayload({
    codeVerifier,
    state,
    returnTo: safeReturnTo,
    createdAt: Date.now(),
  });

  return {
    authUrl: authUrlObj.toString(),
    callbackUrl,
    state,
    codeVerifier,
    codeChallenge,
    returnTo: safeReturnTo,
    pkceCookieValue,
  };
}

/**
 * Exchanges the OAuth authorization code + PKCE verifier server-side at
 * POST https://openrouter.ai/api/v1/auth/keys -> { key, userId }.
 */
export async function exchangeOpenRouterCode(
  code: string,
  codeVerifier: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<OpenRouterCodeExchangeResult> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 10_000;

  const res = await fetchFn(OPENROUTER_EXCHANGE_URL, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      code,
      code_verifier: codeVerifier,
      code_challenge_method: 'S256',
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `OpenRouter token exchange failed (HTTP ${res.status}): ${errText.slice(0, 200)}`,
    );
  }

  const data = (await res.json()) as {
    key?: unknown;
    user_id?: unknown;
    userId?: unknown;
  };

  if (typeof data.key !== 'string' || data.key.trim().length === 0) {
    throw new Error('OpenRouter token exchange returned no API key.');
  }

  const userIdRaw = data.user_id ?? data.userId;
  return {
    key: data.key.trim(),
    userId: typeof userIdRaw === 'string' ? userIdRaw : null,
  };
}

/**
 * Queries GET https://openrouter.ai/api/v1/key to inspect credit balance and
 * free-tier metadata without exposing the raw key.
 */
export async function fetchOpenRouterKeyHealth(
  apiKey: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<OpenRouterKeyHealthResult | null> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6_000;

  try {
    const res = await fetchFn(OPENROUTER_KEY_HEALTH_URL, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as {
      data?: {
        label?: unknown;
        is_free_tier?: unknown;
        limit_remaining?: unknown;
        limit?: unknown;
        usage?: unknown;
      };
    };

    const info = json.data ?? {};
    return {
      label: typeof info.label === 'string' ? info.label : null,
      isFreeTier: Boolean(info.is_free_tier),
      limitRemaining:
        typeof info.limit_remaining === 'number' ? info.limit_remaining : null,
      limit: typeof info.limit === 'number' ? info.limit : null,
      usage: typeof info.usage === 'number' ? info.usage : null,
    };
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// 4. Sealed LLM Session Cookie Helpers & Model Normalization
// ----------------------------------------------------------------------------

export function isCuratedOpenRouterModel(modelId: string): boolean {
  return OPENROUTER_MODEL_CATALOG.some((m) => m.id === modelId);
}

export function normalizeModelForProvider(
  provider: LlmSessionProvider | 'openrouter_server',
  requestedModel?: string | null,
): string {
  const trimmed = requestedModel?.trim() ?? '';

  if (
    provider === 'openrouter_oauth' ||
    provider === 'openrouter_key' ||
    provider === 'openrouter_server'
  ) {
    if (trimmed && isCuratedOpenRouterModel(trimmed)) {
      return trimmed;
    }
    return DEFAULT_OPENROUTER_MODEL;
  }

  if (provider === 'openai_key') {
    if (!trimmed) return DIRECT_PROVIDER_DEFAULT_MODELS.openai_key;
    return trimmed.startsWith('openai/') ? trimmed.slice('openai/'.length) : trimmed;
  }

  if (provider === 'anthropic_key') {
    if (!trimmed) return DIRECT_PROVIDER_DEFAULT_MODELS.anthropic_key;
    if (trimmed === 'anthropic/claude-haiku-4.5') return 'claude-haiku-4-5';
    if (trimmed === 'anthropic/claude-sonnet-4') return 'claude-sonnet-4-20250514';
    return trimmed.startsWith('anthropic/')
      ? trimmed.slice('anthropic/'.length)
      : trimmed;
  }

  return DEFAULT_OPENROUTER_MODEL;
}

export function sealLlmSession(payload: LlmSessionCookiePayload): string {
  return sealCookie(payload);
}

export function unsealLlmSession(
  rawCookieValue: string | null | undefined,
): LlmSessionCookiePayload | null {
  const payload = unsealCookie<LlmSessionCookiePayload>(rawCookieValue);
  if (
    !payload ||
    typeof payload.apiKey !== 'string' ||
    payload.apiKey.trim().length === 0 ||
    typeof payload.model !== 'string'
  ) {
    return null;
  }

  const validProviders: readonly LlmSessionProvider[] = [
    'openrouter_oauth',
    'openrouter_key',
    'openai_key',
    'anthropic_key',
  ];
  if (!validProviders.includes(payload.provider)) {
    return null;
  }

  return payload;
}

export function createSessionCookiePayload(params: {
  provider: LlmSessionProvider;
  apiKey: string;
  model?: string | null;
  userId?: string | null;
  keyLabel?: string | null;
  isFreeTier?: boolean;
  creditLimitRemaining?: number | null;
}): LlmSessionCookiePayload {
  const defaultLabels: Record<LlmSessionProvider, string> = {
    openrouter_oauth: 'OpenRouter OAuth Session',
    openrouter_key: 'OpenRouter Session Key',
    openai_key: 'OpenAI Session Key',
    anthropic_key: 'Anthropic Session Key',
  };

  return {
    provider: params.provider,
    apiKey: params.apiKey.trim(),
    model: normalizeModelForProvider(params.provider, params.model),
    userId: params.userId ?? null,
    keyLabel: params.keyLabel ?? defaultLabels[params.provider],
    isFreeTier: params.isFreeTier ?? false,
    creditLimitRemaining: params.creditLimitRemaining ?? null,
    connectedAt: new Date().toISOString(),
  };
}

export function updateSessionModel(
  existing: LlmSessionCookiePayload,
  nextModel: string,
): LlmSessionCookiePayload {
  return {
    ...existing,
    model: normalizeModelForProvider(existing.provider, nextModel),
  };
}

// ----------------------------------------------------------------------------
// 5. Server Demo Soft Hourly Quota (30 AI scans/hr for Tier A)
// ----------------------------------------------------------------------------

const ONE_HOUR_MS = 60 * 60 * 1000;

const globalForQuota = globalThis as unknown as {
  __clearpathServerDemoTimestamps?: number[];
};

function getServerDemoTimestamps(): number[] {
  if (!globalForQuota.__clearpathServerDemoTimestamps) {
    globalForQuota.__clearpathServerDemoTimestamps = [];
  }
  const cutoff = Date.now() - ONE_HOUR_MS;
  globalForQuota.__clearpathServerDemoTimestamps =
    globalForQuota.__clearpathServerDemoTimestamps.filter((ts) => ts >= cutoff);
  return globalForQuota.__clearpathServerDemoTimestamps;
}

export function getServerDemoRemainingThisHour(): number {
  const active = getServerDemoTimestamps();
  return Math.max(0, SERVER_DEMO_HOURLY_CAP - active.length);
}

export function consumeServerDemoQuota(): boolean {
  const active = getServerDemoTimestamps();
  if (active.length >= SERVER_DEMO_HOURLY_CAP) {
    return false;
  }
  active.push(Date.now());
  return true;
}

export function resetServerDemoQuota(): void {
  globalForQuota.__clearpathServerDemoTimestamps = [];
}

// ----------------------------------------------------------------------------
// 6. Effective Credentials & Safe Public Status DTO (Zero Key Leakage)
// ----------------------------------------------------------------------------

/**
 * Resolves effective LLM credentials in strict precedence:
 *   1. Tier B: User's encrypted cp_llm_session cookie (OpenRouter OAuth or direct session key)
 *   2. Tier A: Server OPENROUTER_API_KEY env var (capped at 30 AI scans/hr)
 *   3. Tier C: Deterministic-only (<50ms engine, zero LLM calls)
 */
export function getEffectiveLlmCredentials(
  cookieHeaderOrStore?: CookieInput,
): EffectiveLlmCredentials {
  const rawSessionCookie = extractCookieValue(
    cookieHeaderOrStore,
    LLM_SESSION_COOKIE_NAME,
  );
  const session = unsealLlmSession(rawSessionCookie);

  if (session) {
    return {
      mode: EngineMode.HYBRID_OAUTH,
      provider: session.provider,
      apiKey: session.apiKey,
      model: normalizeModelForProvider(session.provider, session.model),
      session,
      serverDemoRemainingThisHour: null,
      degradedReason: null,
    };
  }

  const serverKey = process.env.OPENROUTER_API_KEY?.trim();
  if (serverKey && serverKey.length > 0) {
    const remaining = getServerDemoRemainingThisHour();
    if (remaining <= 0) {
      return {
        mode: EngineMode.DETERMINISTIC_FALLBACK,
        provider: 'openrouter_server',
        apiKey: null,
        model: DEFAULT_OPENROUTER_MODEL,
        session: null,
        serverDemoRemainingThisHour: 0,
        degradedReason:
          'Server demo hourly AI quota reached (30/hr). Connect your own model via OpenRouter OAuth for unlimited scans.',
      };
    }

    return {
      mode: EngineMode.HYBRID_SERVER,
      provider: 'openrouter_server',
      apiKey: serverKey,
      model: DEFAULT_OPENROUTER_MODEL,
      session: null,
      serverDemoRemainingThisHour: remaining,
      degradedReason: null,
    };
  }

  return {
    mode: EngineMode.DETERMINISTIC_ONLY,
    provider: 'none',
    apiKey: null,
    model: DEFAULT_OPENROUTER_MODEL,
    session: null,
    serverDemoRemainingThisHour: null,
    degradedReason: null,
  };
}

/**
 * Builds the client-safe LlmStatusDTO for GET /api/oauth/status.
 * Strictly strips raw API keys so secrets never cross into browser JS.
 */
export function getLlmStatusDTO(
  cookieHeaderOrStore?: CookieInput,
): LlmStatusDTO {
  const creds = getEffectiveLlmCredentials(cookieHeaderOrStore);

  if (creds.session) {
    const dtoProvider: LlmStatusDTO['provider'] =
      creds.session.provider === 'openrouter_oauth'
        ? 'OPENROUTER_OAUTH'
        : 'OPENROUTER_SESSION_KEY';

    return {
      mode: EngineMode.HYBRID_OAUTH,
      connected: true,
      provider: dtoProvider,
      activeModel: creds.model,
      availableModels: [...OPENROUTER_MODEL_CATALOG],
      keyLabel: creds.session.keyLabel ?? null,
      isFreeTier: creds.session.isFreeTier ?? false,
      creditLimitRemaining: creds.session.creditLimitRemaining ?? null,
      serverDemoRemainingThisHour: null,
      degradedReason: null,
      revokeUrl: OPENROUTER_REVOKE_URL,
    };
  }

  if (creds.provider === 'openrouter_server') {
    return {
      mode: creds.mode,
      connected: creds.mode === EngineMode.HYBRID_SERVER,
      provider: 'SERVER_DEMO',
      activeModel: creds.model,
      availableModels: [...OPENROUTER_MODEL_CATALOG],
      keyLabel: 'ClearPath Demo OpenRouter Key',
      isFreeTier: false,
      creditLimitRemaining: null,
      serverDemoRemainingThisHour: creds.serverDemoRemainingThisHour,
      degradedReason: creds.degradedReason,
      revokeUrl: OPENROUTER_REVOKE_URL,
    };
  }

  return {
    mode: EngineMode.DETERMINISTIC_ONLY,
    connected: false,
    provider: 'NONE',
    activeModel: DEFAULT_OPENROUTER_MODEL,
    availableModels: [...OPENROUTER_MODEL_CATALOG],
    keyLabel: null,
    isFreeTier: false,
    creditLimitRemaining: null,
    serverDemoRemainingThisHour: null,
    degradedReason: null,
    revokeUrl: OPENROUTER_REVOKE_URL,
  };
}
