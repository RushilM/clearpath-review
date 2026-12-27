import { EngineMode } from '@/lib/domain/enums';
import type { LlmModelOptionDTO, LlmStatusDTO } from '@/lib/domain/types';
import {
  parseCookieHeader,
  resolveTrustedOrigin,
  shouldUseSecureCookie,
} from '@/lib/security/cookies';
import { sealCookie, unsealCookie } from '@/lib/security/crypto';

// ============================================================================
// ClearPath Review — Slim Server Demo + Encrypted BYOK Session Key Manager
// Supports:
//   - Tier A: Server demo OPENROUTER_API_KEY env var (soft-capped at 30/hr)
//   - Tier B: Optional 1-field BYOK session key sealed in AES-256-GCM HttpOnly cookie
//   - Tier C: Deterministic-only (<50ms local engine, zero API keys required)
// Raw keys live ONLY in encrypted HttpOnly cookies — NEVER persisted in DB.
// ============================================================================

export { resolveTrustedOrigin, shouldUseSecureCookie };

export const LLM_SESSION_COOKIE_NAME = 'cp_llm_session';
export const LLM_SESSION_COOKIE_MAX_AGE_SEC = 86_400; // 24 hours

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
  | 'openrouter_key'
  | 'openai_key'
  | 'anthropic_key';

export interface LlmSessionCookiePayload {
  provider: LlmSessionProvider;
  apiKey: string;
  model: string;
  keyLabel?: string | null;
  isFreeTier?: boolean;
  creditLimitRemaining?: number | null;
  connectedAt: string;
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

export type ActiveLlmTier = 'BYOK' | 'SERVER_DEMO' | 'DETERMINISTIC';

export interface SlimLlmStatusDTO extends LlmStatusDTO {
  activeTier: ActiveLlmTier;
  model: string;
  maskedKey: string | null;
  hasServerKey: boolean;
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
// 2. OpenRouter Key Health Lookup (Optional Best-Effort)
// ----------------------------------------------------------------------------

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
// 3. Sealed BYOK Session Cookie Helpers & Model Normalization
// ----------------------------------------------------------------------------

export function isCuratedOpenRouterModel(modelId: string): boolean {
  return OPENROUTER_MODEL_CATALOG.some((m) => m.id === modelId);
}

export function normalizeModelForProvider(
  provider: LlmSessionProvider | 'openrouter_server',
  requestedModel?: string | null,
): string {
  const trimmed = requestedModel?.trim() ?? '';

  if (provider === 'openrouter_key' || provider === 'openrouter_server') {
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
  provider?: LlmSessionProvider;
  apiKey: string;
  model?: string | null;
  keyLabel?: string | null;
  isFreeTier?: boolean;
  creditLimitRemaining?: number | null;
}): LlmSessionCookiePayload {
  const provider: LlmSessionProvider = params.provider ?? 'openrouter_key';
  const defaultLabels: Record<LlmSessionProvider, string> = {
    openrouter_key: 'OpenRouter BYOK Key',
    openai_key: 'OpenAI BYOK Key',
    anthropic_key: 'Anthropic BYOK Key',
  };

  return {
    provider,
    apiKey: params.apiKey.trim(),
    model: normalizeModelForProvider(provider, params.model),
    keyLabel: params.keyLabel ?? defaultLabels[provider],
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

function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length < 10) {
    return '••••';
  }
  return `••••${trimmed.slice(-4)}`;
}

// ----------------------------------------------------------------------------
// 4. Server Demo Soft Hourly Quota (30 AI scans/hr for Tier A)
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
// 5. Effective Credentials & Safe Public Status DTO (Zero Key Leakage)
// ----------------------------------------------------------------------------

/**
 * Resolves effective LLM credentials in strict precedence:
 *   1. Tier B: User's encrypted cp_llm_session BYOK cookie
 *   2. Tier A: Server OPENROUTER_API_KEY env var (soft-capped at 30 AI scans/hr)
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
          'Server demo hourly AI quota reached (30/hr). Add an optional BYOK API key in AI Settings for unlimited scans.',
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
 * Builds the client-safe SlimLlmStatusDTO for GET /api/oauth/status.
 * Strictly strips raw API keys so secrets never cross into browser JS.
 */
export function getLlmStatusDTO(
  cookieHeaderOrStore?: CookieInput,
): SlimLlmStatusDTO {
  const creds = getEffectiveLlmCredentials(cookieHeaderOrStore);
  const hasServerKey = Boolean(process.env.OPENROUTER_API_KEY?.trim());

  if (creds.session) {
    return {
      mode: EngineMode.HYBRID_OAUTH,
      connected: true,
      provider: 'OPENROUTER_SESSION_KEY',
      activeTier: 'BYOK',
      activeModel: creds.model,
      model: creds.model,
      availableModels: [...OPENROUTER_MODEL_CATALOG],
      keyLabel: creds.session.keyLabel ?? 'BYOK Session Key',
      maskedKey: maskApiKey(creds.session.apiKey),
      hasServerKey,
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
      activeTier:
        creds.mode === EngineMode.HYBRID_SERVER
          ? 'SERVER_DEMO'
          : 'DETERMINISTIC',
      activeModel: creds.model,
      model: creds.model,
      availableModels: [...OPENROUTER_MODEL_CATALOG],
      keyLabel: 'ClearPath Demo OpenRouter Key',
      maskedKey: null,
      hasServerKey: true,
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
    activeTier: 'DETERMINISTIC',
    activeModel: DEFAULT_OPENROUTER_MODEL,
    model: DEFAULT_OPENROUTER_MODEL,
    availableModels: [...OPENROUTER_MODEL_CATALOG],
    keyLabel: null,
    maskedKey: null,
    hasServerKey,
    isFreeTier: false,
    creditLimitRemaining: null,
    serverDemoRemainingThisHour: null,
    degradedReason: null,
    revokeUrl: OPENROUTER_REVOKE_URL,
  };
}
