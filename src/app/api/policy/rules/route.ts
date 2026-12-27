import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAuditEvent } from '@/lib/db/audit';
import { db } from '@/lib/db/client';
import { rules, type RuleRow } from '@/lib/db/schema';
import { resolveWorkspaceForRequest } from '@/lib/db/workspace';
import {
  ActorRole,
  ActorRoleSchema,
  AuditEventType,
  ChannelSchema,
  DetectionType,
  ProductSchema,
  RuleDomain,
  RuleDomainSchema,
  Severity,
  SeveritySchema,
} from '@/lib/domain/enums';
import { CustomRulePatternSchema } from '@/lib/domain/types';
import { isSafeRegexPattern } from '@/lib/engine/rules';
import { mapRuleRowToDTO, WRITE_ROLES } from '../_shared';

export const runtime = 'nodejs';

const CreateCustomRuleSchema = z.object({
  name: z.string().trim().min(2, 'Rule name is required').max(140),
  domain: RuleDomainSchema.default(RuleDomain.CUSTOM),
  products: z
    .array(z.union([ProductSchema, z.literal('ALL')]))
    .min(1)
    .default(['ALL']),
  channels: z
    .array(z.union([ChannelSchema, z.literal('ALL')]))
    .min(1)
    .default(['ALL']),
  severity: SeveritySchema.default(Severity.HIGH),
  statutoryCitation: z
    .string()
    .trim()
    .min(2, 'Statutory or policy citation is required')
    .max(200),
  description: z.string().trim().max(500).optional(),
  matchPattern: z.string().trim().optional(),
  pattern: z.string().trim().optional(),
  phrase: z.string().trim().optional(),
  isRegex: z.boolean().optional(),
  detectorConfig: z.record(z.unknown()).optional(),
  suggestedFixTemplate: z.string().trim().max(500).nullable().optional(),
  recommendedDisclosureId: z.string().trim().nullable().optional(),
  actorName: z.string().trim().min(1).optional(),
  actorRole: ActorRoleSchema.optional(),
});

export async function GET(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const rows = await db
      .select()
      .from(rules)
      .where(eq(rules.workspaceId, workspaceId));

    const mapped = rows
      .map(mapRuleRowToDTO)
      .sort(
        (a, b) =>
          a.domain.localeCompare(b.domain) || a.id.localeCompare(b.id),
      );

    return applyCookie(
      NextResponse.json(
        { rules: mapped },
        { headers: { 'Cache-Control': 'no-store' } },
      ),
    );
  } catch (err) {
    console.error('[GET /api/policy/rules] error:', err);
    return NextResponse.json(
      { error: 'Failed to load compliance rulebook.' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);

    const rawBody = await request.json().catch(() => null);
    const parsed = CreateCustomRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid custom rule payload.',
            details: parsed.error.flatten(),
          },
          { status: 400 },
        ),
      );
    }

    const data = parsed.data;
    const actorName = data.actorName ?? 'Maya Patel';
    const actorRole = data.actorRole ?? ActorRole.COMPLIANCE_REVIEWER;

    if (!WRITE_ROLES.has(actorRole)) {
      return applyCookie(
        NextResponse.json(
          {
            error:
              'Forbidden: only Compliance Reviewer or Legal Approver personas may create policy rules.',
          },
          { status: 403 },
        ),
      );
    }

    const cfgPattern =
      typeof data.detectorConfig?.pattern === 'string'
        ? data.detectorConfig.pattern.trim()
        : typeof data.detectorConfig?.matchPattern === 'string'
          ? data.detectorConfig.matchPattern.trim()
          : typeof data.detectorConfig?.phrase === 'string'
            ? data.detectorConfig.phrase.trim()
            : '';

    const resolvedPattern =
      data.matchPattern || data.pattern || data.phrase || cfgPattern;

    const patternValidation = CustomRulePatternSchema.safeParse(resolvedPattern);
    if (!patternValidation.success) {
      return applyCookie(
        NextResponse.json(
          {
            error:
              patternValidation.error.issues[0]?.message ??
              'A valid non-empty matchPattern / phrase (<= 200 chars) is required.',
            code: 'UNSAFE_REGEX_PATTERN',
          },
          { status: 400 },
        ),
      );
    }

    const validatedPattern = patternValidation.data;

    const resolvedIsRegex =
      data.isRegex ??
      (typeof data.detectorConfig?.isRegex === 'boolean'
        ? data.detectorConfig.isRegex
        : false);

    if (resolvedIsRegex) {
      if (!isSafeRegexPattern(validatedPattern)) {
        return applyCookie(
          NextResponse.json(
            {
              error:
                'Unsafe regular expression rejected (nested quantifiers, backreferences, or excessive complexity are blocked to prevent ReDoS).',
              code: 'UNSAFE_REGEX_PATTERN',
            },
            { status: 400 },
          ),
        );
      }

      try {
        new RegExp(validatedPattern, 'i');
      } catch {
        return applyCookie(
          NextResponse.json(
            {
              error: `Invalid regular expression syntax: "${validatedPattern}"`,
              code: 'UNSAFE_REGEX_PATTERN',
            },
            { status: 400 },
          ),
        );
      }
    }

    const nowIso = new Date().toISOString();
    const ruleId = `CUSTOM-${crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`;

    const normalizedDetectorConfig: Record<string, unknown> = {
      ...(data.detectorConfig ?? {}),
      pattern: validatedPattern,
      matchPattern: validatedPattern,
      phrase: validatedPattern,
      isRegex: resolvedIsRegex,
      caseSensitive: false,
      version: 1,
    };

    const description =
      data.description && data.description.length > 0
        ? data.description
        : `Flags marketing copy matching "${validatedPattern}".`;

    const newRow: RuleRow = {
      workspaceId,
      id: ruleId,
      name: data.name,
      domain: data.domain,
      productsJson: JSON.stringify(data.products),
      channelsJson: JSON.stringify(data.channels),
      severity: data.severity,
      statutoryCitation: data.statutoryCitation,
      description,
      detectionType: DetectionType.CUSTOM_PATTERN,
      detectorConfigJson: JSON.stringify(normalizedDetectorConfig),
      suggestedFixTemplate: data.suggestedFixTemplate ?? null,
      recommendedDisclosureId: data.recommendedDisclosureId ?? null,
      isSystem: false,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await db.transaction(async (tx) => {
      await tx.insert(rules).values(newRow);

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.RULE_CREATED,
        actorName,
        actorRole,
        entityType: 'RULE',
        entityId: ruleId,
        summary: `Created custom compliance rule ${ruleId} ("${data.name}") [${data.severity}]`,
        payload: {
          ruleId,
          name: data.name,
          severity: data.severity,
          products: data.products,
          channels: data.channels,
          pattern: validatedPattern,
          isRegex: resolvedIsRegex,
          statutoryCitation: data.statutoryCitation,
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json({ rule: mapRuleRowToDTO(newRow) }, { status: 201 }),
    );
  } catch (err) {
    console.error('[POST /api/policy/rules] error:', err);
    return NextResponse.json(
      { error: 'Failed to create custom compliance rule.' },
      { status: 500 },
    );
  }
}
