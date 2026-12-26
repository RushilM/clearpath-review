import { NextResponse } from 'next/server';
import { AnalyzeRequestSchema, type AnalyzeResultDTO } from '@/lib/domain/types';
import { db } from '@/lib/db/client';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import { getEffectiveLlmCredentials } from '@/lib/oauth/openrouter';
import { jsonError, parseJsonBody } from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = AnalyzeRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid compliance analysis request payload.',
          validation.error.flatten(),
        ),
      );
    }

    const input = validation.data;
    const cookieHeader = request.headers.get('cookie');
    // Resolve effective credentials from HttpOnly session cookie / server demo fallback
    getEffectiveLlmCredentials(cookieHeader);

    const result = await runComplianceAnalysis({
      mode: input.mode,
      product: input.product,
      channel: input.channel,
      contentFormat: input.contentFormat,
      rawContent: input.rawContent,
      metadata: input.metadata ?? null,
      channelFields: input.metadata?.channelFields ?? null,
      affiliatePartnerId: input.affiliatePartnerId ?? null,
      db,
      workspaceId,
      cookieInput: cookieHeader,
    });

    const dto: AnalyzeResultDTO = {
      engineMode: result.engineMode,
      canonicalText: result.canonicalText,
      contentSha256: result.contentSha256,
      extractedClaims: result.extractedClaims,
      findings: result.findings,
      riskScore: result.riskScore,
      riskTier: result.riskTier,
      cleanPassBadge: result.cleanPassBadge,
      slaTargetHours: result.slaTargetHours,
      securityTelemetry: result.securityTelemetry,
      rateCardUsed: result.rateCardUsed,
    };

    return applyCookie(NextResponse.json(dto, { status: 200 }));
  } catch (err) {
    console.error('[POST /api/analyze] unexpected error:', err);
    return jsonError(
      500,
      'Failed to run compliance analysis.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
