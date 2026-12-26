import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/client';
import { affiliatePartners } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import { runComplianceAnalysis } from '@/lib/engine/analyzer';
import { parseForwardedComplianceEmail } from '@/lib/engine/email-parser';
import {
  jsonError,
  mapAffiliatePartnerRowToDTO,
  matchAffiliatePartner,
  parseJsonBody,
} from '@/app/api/assets/_helpers';

export const runtime = 'nodejs';

const ParseEmailRequestSchema = z.object({
  rawEmail: z.string().trim().min(1, 'Raw email text is required.'),
});

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } = await resolveWorkspaceForRequest(request);

    const parsedBody = await parseJsonBody(request);
    if (!parsedBody.ok) {
      return applyCookie(parsedBody.response);
    }

    const validation = ParseEmailRequestSchema.safeParse(parsedBody.data);
    if (!validation.success) {
      return applyCookie(
        jsonError(
          400,
          'Invalid email intake request.',
          validation.error.flatten(),
        ),
      );
    }

    const parsed = parseForwardedComplianceEmail(validation.data.rawEmail);

    const partnerRows = await db
      .select()
      .from(affiliatePartners)
      .where(eq(affiliatePartners.workspaceId, workspaceId));

    const matchedPartnerRow = matchAffiliatePartner(partnerRows, {
      slugHint: parsed.affiliatePartnerSlugHint,
      partnerName: parsed.affiliatePartnerName,
      emailOrDomain: parsed.emailFrom ?? parsed.submitterEmail,
    });

    const analysis = await runComplianceAnalysis({
      mode: 'preflight',
      product: parsed.product,
      channel: parsed.channel,
      contentFormat: parsed.contentFormat,
      rawContent: parsed.rawContent,
      metadata: parsed.metadata,
      channelFields: parsed.channelFields,
      affiliatePartner: matchedPartnerRow,
      affiliatePartnerId: matchedPartnerRow?.id ?? null,
      db,
      workspaceId,
    });

    return applyCookie(
      NextResponse.json(
        {
          parsed,
          analysis: {
            engineMode: analysis.engineMode,
            canonicalText: analysis.canonicalText,
            contentSha256: analysis.contentSha256,
            extractedClaims: analysis.extractedClaims,
            findings: analysis.findings,
            riskScore: analysis.riskScore,
            riskTier: analysis.riskTier,
            cleanPassBadge: analysis.cleanPassBadge,
            slaTargetHours: analysis.slaTargetHours,
            securityTelemetry: analysis.securityTelemetry,
            rateCardUsed: analysis.rateCardUsed,
          },
          matchedPartner: matchedPartnerRow
            ? mapAffiliatePartnerRowToDTO(matchedPartnerRow)
            : null,
        },
        { status: 200 },
      ),
    );
  } catch (err) {
    console.error('[POST /api/assets/parse-email] unexpected error:', err);
    return jsonError(
      500,
      'Failed to parse forwarded compliance email.',
      err instanceof Error ? err.message : undefined,
    );
  }
}
