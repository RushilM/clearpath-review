import { and, eq } from 'drizzle-orm';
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
  Severity,
  SeveritySchema,
} from '@/lib/domain/enums';
import { isNonWaivableRule } from '@/lib/domain/state-machine';
import { safeJsonParse } from '@/lib/utils';
import { mapRuleRowToDTO, WRITE_ROLES } from '../../_shared';

export const runtime = 'nodejs';

const PatchRuleSchema = z.object({
  isActive: z.boolean().optional(),
  severity: SeveritySchema.optional(),
  description: z.string().trim().min(1).max(500).optional(),
  suggestedFixTemplate: z.string().trim().max(500).nullable().optional(),
  actorName: z.string().trim().min(1).optional(),
  actorRole: ActorRoleSchema.optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { workspaceId, applyCookie } =
      await resolveWorkspaceForRequest(request);
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => null);
    const parsed = PatchRuleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return applyCookie(
        NextResponse.json(
          {
            error: 'Invalid rule update payload.',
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
              'Forbidden: only Compliance Reviewer or Legal Approver personas may modify policy rules.',
          },
          { status: 403 },
        ),
      );
    }

    const [existing] = await db
      .select()
      .from(rules)
      .where(and(eq(rules.workspaceId, workspaceId), eq(rules.id, id)))
      .limit(1);

    if (!existing) {
      return applyCookie(
        NextResponse.json(
          { error: `Rule "${id}" not found.` },
          { status: 404 },
        ),
      );
    }

    if (
      isNonWaivableRule(id) &&
      (data.isActive === false ||
        (data.severity !== undefined && data.severity !== Severity.CRITICAL))
    ) {
      return applyCookie(
        NextResponse.json(
          {
            error: `Forbidden: ${id} is a non-waivable statutory/security hard-stop and cannot be disabled or downgraded below CRITICAL.`,
            code: 'NON_WAIVABLE_RULE_LOCKED',
          },
          { status: 403 },
        ),
      );
    }

    const nowIso = new Date().toISOString();
    const existingConfig = safeJsonParse<Record<string, unknown>>(
      existing.detectorConfigJson,
      {},
    );
    const prevVersion =
      typeof existingConfig.version === 'number' ? existingConfig.version : 1;
    const nextVersion = prevVersion + 1;

    const nextConfig: Record<string, unknown> = {
      ...existingConfig,
      version: nextVersion,
    };

    const nextIsActive =
      data.isActive !== undefined ? data.isActive : Boolean(existing.isActive);
    const nextSeverity =
      data.severity !== undefined
        ? data.severity
        : (existing.severity as Severity);
    const nextDescription =
      data.description !== undefined ? data.description : existing.description;
    const nextSuggestedFix =
      data.suggestedFixTemplate !== undefined
        ? data.suggestedFixTemplate
        : existing.suggestedFixTemplate;

    const updatedRow: RuleRow = {
      ...existing,
      isActive: nextIsActive,
      severity: nextSeverity,
      description: nextDescription,
      suggestedFixTemplate: nextSuggestedFix,
      detectorConfigJson: JSON.stringify(nextConfig),
      updatedAt: nowIso,
    };

    const changeParts: string[] = [];
    if (nextIsActive !== Boolean(existing.isActive)) {
      changeParts.push(nextIsActive ? 'enabled' : 'disabled');
    }
    if (nextSeverity !== existing.severity) {
      changeParts.push(`severity ${existing.severity} -> ${nextSeverity}`);
    }
    if (nextDescription !== existing.description) {
      changeParts.push('description updated');
    }

    await db.transaction(async (tx) => {
      await tx
        .update(rules)
        .set({
          isActive: nextIsActive,
          severity: nextSeverity,
          description: nextDescription,
          suggestedFixTemplate: nextSuggestedFix,
          detectorConfigJson: updatedRow.detectorConfigJson,
          updatedAt: nowIso,
        })
        .where(and(eq(rules.workspaceId, workspaceId), eq(rules.id, id)));

      await appendAuditEvent(tx, workspaceId, {
        eventType: AuditEventType.RULE_UPDATED,
        actorName,
        actorRole,
        entityType: 'RULE',
        entityId: id,
        summary: `Updated policy rule ${id} to v${nextVersion}${changeParts.length > 0 ? ` (${changeParts.join(', ')})` : ''}`,
        payload: {
          ruleId: id,
          previousVersion: prevVersion,
          newVersion: nextVersion,
          previous: {
            isActive: Boolean(existing.isActive),
            severity: existing.severity,
          },
          next: {
            isActive: nextIsActive,
            severity: nextSeverity,
          },
        },
        createdAt: nowIso,
      });
    });

    return applyCookie(
      NextResponse.json({
        rule: mapRuleRowToDTO(updatedRow),
        version: nextVersion,
      }),
    );
  } catch (err) {
    console.error('[PATCH /api/policy/rules/[id]] error:', err);
    return NextResponse.json(
      { error: 'Failed to update compliance rule.' },
      { status: 500 },
    );
  }
}
