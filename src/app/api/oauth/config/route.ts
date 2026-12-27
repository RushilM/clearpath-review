import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createSessionCookiePayload,
  extractCookieValue,
  fetchOpenRouterKeyHealth,
  getClearedCookieOptions,
  getLlmSessionCookieOptions,
  getLlmStatusDTO,
  LLM_SESSION_COOKIE_NAME,
  OPENROUTER_REVOKE_URL,
  sealLlmSession,
  unsealLlmSession,
  updateSessionModel,
} from '@/lib/oauth/openrouter';

export const runtime = 'nodejs';

const DirectKeyConfigSchema = z.object({
  provider: z
    .enum(['openrouter_key', 'openai_key', 'anthropic_key'])
    .optional()
    .default('openrouter_key'),
  apiKey: z.string().trim().min(4, 'API key is too short').max(512),
  model: z.string().trim().min(1).max(128).optional(),
});

const ModelOnlyConfigSchema = z.object({
  model: z.string().trim().min(1, 'Model ID is required').max(128),
});

async function handleUpsertConfig(request: Request) {
  try {
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json(
        { error: 'Invalid JSON body.' },
        { status: 400 },
      );
    }

    // Mode 1: Save optional BYOK session key (OpenRouter default, or OpenAI/Anthropic)
    if ('apiKey' in rawBody && rawBody.apiKey !== undefined && rawBody.apiKey !== '') {
      const parsed = DirectKeyConfigSchema.safeParse(rawBody);
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: 'Invalid BYOK session key configuration.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        );
      }

      const { provider, apiKey, model } = parsed.data;

      // Best-effort health lookup for OpenRouter keys (non-fatal)
      const health =
        provider === 'openrouter_key'
          ? await fetchOpenRouterKeyHealth(apiKey)
          : null;

      const payload = createSessionCookiePayload({
        provider,
        apiKey,
        model,
        keyLabel: health?.label ?? undefined,
        isFreeTier: health?.isFreeTier ?? false,
        creditLimitRemaining: health?.limitRemaining ?? null,
      });

      const sealed = sealLlmSession(payload);
      const updatedStatus = getLlmStatusDTO(
        `${LLM_SESSION_COOKIE_NAME}=${encodeURIComponent(sealed)}`,
      );

      const response = NextResponse.json(updatedStatus, {
        headers: { 'Cache-Control': 'no-store' },
      });
      response.cookies.set(
        LLM_SESSION_COOKIE_NAME,
        sealed,
        getLlmSessionCookieOptions(request),
      );
      return response;
    }

    // Mode 2: Update model on existing encrypted cp_llm_session cookie
    const parsedModel = ModelOnlyConfigSchema.safeParse(rawBody);
    if (!parsedModel.success) {
      return NextResponse.json(
        {
          error: 'Provide either { model } or { apiKey, provider?, model? }.',
          details: parsedModel.error.flatten(),
        },
        { status: 400 },
      );
    }

    const existingRaw = extractCookieValue(request, LLM_SESSION_COOKIE_NAME);
    const existingSession = unsealLlmSession(existingRaw);

    if (!existingSession) {
      return NextResponse.json(
        {
          error:
            'No active BYOK session cookie found. Save a BYOK API key first to customize the model.',
        },
        { status: 400 },
      );
    }

    const updatedPayload = updateSessionModel(
      existingSession,
      parsedModel.data.model,
    );
    const sealed = sealLlmSession(updatedPayload);
    const updatedStatus = getLlmStatusDTO(
      `${LLM_SESSION_COOKIE_NAME}=${encodeURIComponent(sealed)}`,
    );

    const response = NextResponse.json(updatedStatus, {
      headers: { 'Cache-Control': 'no-store' },
    });
    response.cookies.set(
      LLM_SESSION_COOKIE_NAME,
      sealed,
      getLlmSessionCookieOptions(request),
    );
    return response;
  } catch (err) {
    console.error(
      '[POST/PATCH /api/oauth/config] error:',
      err instanceof Error ? err.message : 'Unexpected error',
    );
    return NextResponse.json(
      { error: 'Failed to update LLM session configuration.' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return handleUpsertConfig(request);
}

export async function PATCH(request: Request) {
  return handleUpsertConfig(request);
}

export async function DELETE(request: Request) {
  const status = getLlmStatusDTO(null);
  const response = NextResponse.json(
    {
      ...status,
      ok: true,
      revokeUrl: OPENROUTER_REVOKE_URL,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );

  response.cookies.set(
    LLM_SESSION_COOKIE_NAME,
    '',
    getClearedCookieOptions(request),
  );
  return response;
}
