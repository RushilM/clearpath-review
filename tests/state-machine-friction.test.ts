import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { appendAuditEvent, verifyAuditChain } from '@/lib/db/audit';
import { createDbConnection, ensureDbSchema } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  assetVersions,
  disclosureSnippets,
  driftEvents,
  rateCardEntries,
  reviewers,
  rules,
} from '@/lib/db/schema';
import { resetWorkspace, seedWorkspace } from '@/lib/db/seed';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  DismissRationaleCode,
  Product,
  RiskTier,
  Severity,
} from '@/lib/domain/enums';
import {
  getAvailableTransitions,
  getOverrideFrictionPolicy,
  getSlaTargetHours,
  isNonWaivableRule,
  validateAssetTransition,
  validateFindingDismissal,
} from '@/lib/domain/state-machine';

describe('Workflow State Machine & Role Guards', () => {
  it('enforces role permissions and open-CRITICAL blocks on IN_REVIEW -> APPROVED', () => {
    // Marketer cannot approve
    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.IN_REVIEW,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.MARKETER,
        riskTier: RiskTier.TIER_0_FAST_TRACK,
        openCriticalCount: 0,
      }),
    ).toMatchObject({ allowed: false, code: 'ROLE_FORBIDDEN' });

    // Open CRITICAL findings block even Legal Approver
    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.IN_REVIEW,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.LEGAL_APPROVER,
        riskTier: RiskTier.TIER_2_LEGAL,
        openCriticalCount: 1,
      }),
    ).toMatchObject({ allowed: false, code: 'OPEN_CRITICAL_FINDINGS' });

    // Tier-2 Legal or Critical-overridden asset requires LEGAL_APPROVER
    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.IN_REVIEW,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        riskTier: RiskTier.TIER_2_LEGAL,
        openCriticalCount: 0,
      }),
    ).toMatchObject({ allowed: false, code: 'LEGAL_APPROVAL_REQUIRED' });

    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.IN_REVIEW,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        riskTier: RiskTier.TIER_1_ANALYST,
        openCriticalCount: 0,
        hasCriticalOverride: true,
      }),
    ).toMatchObject({ allowed: false, code: 'LEGAL_APPROVAL_REQUIRED' });

    // Legal Approver succeeds once criticals are resolved/overridden
    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.ESCALATED_LEGAL,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.LEGAL_APPROVER,
        riskTier: RiskTier.TIER_2_LEGAL,
        openCriticalCount: 0,
        hasCriticalOverride: true,
      }),
    ).toMatchObject({ allowed: true });

    // Compliance Reviewer cannot approve ESCALATED_LEGAL
    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.ESCALATED_LEGAL,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        riskTier: RiskTier.TIER_2_LEGAL,
        openCriticalCount: 0,
      }),
    ).toMatchObject({ allowed: false, code: 'ROLE_FORBIDDEN' });
  });

  it('restricts Tier-0 batch approval exclusively to TIER_0_FAST_TRACK', () => {
    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.IN_REVIEW,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        riskTier: RiskTier.TIER_0_FAST_TRACK,
        openCriticalCount: 0,
        isBatchApprove: true,
      }),
    ).toMatchObject({ allowed: true });

    expect(
      validateAssetTransition({
        fromStatus: AssetStatus.IN_REVIEW,
        toStatus: AssetStatus.APPROVED,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        riskTier: RiskTier.TIER_1_ANALYST,
        openCriticalCount: 0,
        isBatchApprove: true,
      }),
    ).toMatchObject({ allowed: false, code: 'BATCH_APPROVE_TIER0_ONLY' });
  });

  it('tracks SLA pause/resume/drift clock signals and product/tier targets accurately', () => {
    const pauseResult = validateAssetTransition({
      fromStatus: AssetStatus.IN_REVIEW,
      toStatus: AssetStatus.CHANGES_REQUESTED,
      actorRole: ActorRole.COMPLIANCE_REVIEWER,
      riskTier: RiskTier.TIER_1_ANALYST,
      openCriticalCount: 0,
    });
    expect(pauseResult.allowed).toBe(true);
    expect(pauseResult.shouldPauseSla).toBe(true);

    const resumeResult = validateAssetTransition({
      fromStatus: AssetStatus.CHANGES_REQUESTED,
      toStatus: AssetStatus.IN_REVIEW,
      actorRole: ActorRole.MARKETER,
      riskTier: RiskTier.TIER_1_ANALYST,
      openCriticalCount: 0,
    });
    expect(resumeResult.allowed).toBe(true);
    expect(resumeResult.shouldResumeSla).toBe(true);

    const driftResult = validateAssetTransition({
      fromStatus: AssetStatus.APPROVED,
      toStatus: AssetStatus.STALE_RATE_DRIFT,
      actorRole: ActorRole.SYSTEM,
      riskTier: RiskTier.TIER_2_LEGAL,
      openCriticalCount: 1,
    });
    expect(driftResult.allowed).toBe(true);
    expect(driftResult.shouldResetSlaToDrift).toBe(true);

    expect(
      getSlaTargetHours({
        riskTier: RiskTier.TIER_0_FAST_TRACK,
        product: Product.PERSONAL_LOAN,
      }),
    ).toBe(4);
    expect(
      getSlaTargetHours({
        riskTier: RiskTier.TIER_0_FAST_TRACK,
        product: Product.MORTGAGE_PREQUAL,
      }),
    ).toBe(8);
    expect(
      getSlaTargetHours({
        riskTier: RiskTier.TIER_1_ANALYST,
        product: Product.CREDIT_CARD,
      }),
    ).toBe(24);
    expect(
      getSlaTargetHours({
        riskTier: RiskTier.TIER_2_LEGAL,
        product: Product.PERSONAL_LOAN,
      }),
    ).toBe(48);
    expect(
      getSlaTargetHours({
        riskTier: RiskTier.TIER_2_LEGAL,
        status: AssetStatus.STALE_RATE_DRIFT,
      }),
    ).toBe(4);

    // Available transitions exclude APPROVED when open criticals exist
    const legalOpts = getAvailableTransitions(
      AssetStatus.ESCALATED_LEGAL,
      ActorRole.LEGAL_APPROVER,
      { riskTier: RiskTier.TIER_2_LEGAL, openCriticalCount: 2 },
    );
    expect(legalOpts).not.toContain(AssetStatus.APPROVED);
    expect(legalOpts).toContain(AssetStatus.CHANGES_REQUESTED);
  });
});

describe('Override Friction Gate & Non-Waivable Statutory Bans', () => {
  it('enforces Legal-only CRITICAL dismissal with >= 25 char rationale', () => {
    // Compliance analyst blocked on CRITICAL
    expect(
      validateFindingDismissal({
        ruleId: 'REGZ-CC-01',
        severity: Severity.CRITICAL,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        rationaleCode: DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
        rationaleNote: 'Legal reviewed and accepted contextual disclosure adjacent to CTA.',
      }),
    ).toMatchObject({ valid: false, code: 'ROLE_FORBIDDEN' });

    // Legal Approver blocked when note < 25 trimmed chars
    expect(
      validateFindingDismissal({
        ruleId: 'REGZ-CC-01',
        severity: Severity.CRITICAL,
        actorRole: ActorRole.LEGAL_APPROVER,
        rationaleCode: DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
        rationaleNote: '   Too short note.   ',
      }),
    ).toMatchObject({ valid: false, code: 'RATIONALE_NOTE_TOO_SHORT' });

    // Legal Approver succeeds with >= 25 trimmed chars
    expect(
      validateFindingDismissal({
        ruleId: 'REGZ-CC-01',
        severity: Severity.CRITICAL,
        actorRole: ActorRole.LEGAL_APPROVER,
        rationaleCode: DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
        rationaleNote:
          'Reviewed adjacent Schumer Box link directly below CTA; risk accepted by counsel.',
      }),
    ).toMatchObject({ valid: true });
  });

  it('enforces non-waivable bans on SEC-CLOAK-01 and ECOA-FHA-01', () => {
    expect(isNonWaivableRule('SEC-CLOAK-01')).toBe(true);
    expect(isNonWaivableRule('ECOA-FHA-01')).toBe(true);
    expect(isNonWaivableRule('REGZ-CC-01')).toBe(false);

    for (const ruleId of ['SEC-CLOAK-01', 'ECOA-FHA-01'] as const) {
      const policy = getOverrideFrictionPolicy(ruleId, Severity.CRITICAL);
      expect(policy.nonWaivable).toBe(true);
      expect(policy.minNoteLength).toBe(40);
      expect(policy.forbiddenRationaleCodes).toContain(
        DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
      );

      // RISK_ACCEPTED_LEGAL_COUNSEL strictly forbidden even for Legal Approver
      expect(
        validateFindingDismissal({
          ruleId,
          severity: Severity.CRITICAL,
          actorRole: ActorRole.LEGAL_APPROVER,
          rationaleCode: DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
          rationaleNote:
            'Attempted legal risk acceptance over 40 characters long should still be hard-blocked.',
        }),
      ).toMatchObject({
        valid: false,
        code: 'NON_WAIVABLE_RISK_ACCEPTANCE_FORBIDDEN',
      });

      // Other non-false-positive codes forbidden
      expect(
        validateFindingDismissal({
          ruleId,
          severity: Severity.CRITICAL,
          actorRole: ActorRole.LEGAL_APPROVER,
          rationaleCode: DismissRationaleCode.DISCLOSURE_PROVIDED_ADJACENT,
          rationaleNote:
            'Adjacent disclosure cannot waive a non-waivable cloaking or fair-lending rule.',
        }),
      ).toMatchObject({
        valid: false,
        code: 'RATIONALE_CODE_NOT_ALLOWED',
      });

      // FALSE_POSITIVE_CONTEXT with 39 chars rejected
      expect(
        validateFindingDismissal({
          ruleId,
          severity: Severity.CRITICAL,
          actorRole: ActorRole.LEGAL_APPROVER,
          rationaleCode: DismissRationaleCode.FALSE_POSITIVE_CONTEXT,
          rationaleNote: '123456789012345678901234567890123456789',
        }),
      ).toMatchObject({
        valid: false,
        code: 'RATIONALE_NOTE_TOO_SHORT',
      });

      // FALSE_POSITIVE_CONTEXT with >= 40 chars by Legal Approver succeeds
      expect(
        validateFindingDismissal({
          ruleId,
          severity: Severity.CRITICAL,
          actorRole: ActorRole.LEGAL_APPROVER,
          rationaleCode: DismissRationaleCode.FALSE_POSITIVE_CONTEXT,
          rationaleNote:
            'Verified full DOM source and campaign metadata: false positive triggered by benign accessibility aria-hidden icon.',
        }),
      ).toMatchObject({ valid: true });
    }
  });

  it('enforces HIGH (>= 15 chars) and MEDIUM/ADVISORY dismissal thresholds', () => {
    expect(
      validateFindingDismissal({
        ruleId: 'UDAAP-03',
        severity: Severity.HIGH,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        rationaleCode: DismissRationaleCode.FALSE_POSITIVE_CONTEXT,
        rationaleNote: 'Short note',
      }),
    ).toMatchObject({ valid: false, code: 'RATIONALE_NOTE_TOO_SHORT' });

    expect(
      validateFindingDismissal({
        ruleId: 'UDAAP-03',
        severity: Severity.HIGH,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        rationaleCode: DismissRationaleCode.FALSE_POSITIVE_CONTEXT,
        rationaleNote: 'Verified phrase appears in non-promotional FAQ disclaimer.',
      }),
    ).toMatchObject({ valid: true });

    expect(
      validateFindingDismissal({
        ruleId: 'CHAN-TRUNC-01',
        severity: Severity.MEDIUM,
        actorRole: ActorRole.COMPLIANCE_REVIEWER,
        rationaleCode: DismissRationaleCode.PRODUCT_FEATURE_EXEMPT,
        rationaleNote: '',
      }),
    ).toMatchObject({ valid: true });
  });
});

describe('Workspace Seed Isolation, Regulatory Citations & OOO Reviewer Rerouting', () => {
  it('seeds two isolated workspaces cleanly, verifies SHA-256 chain, and handles OOO rerouting', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearpath-sm-'));
    const dbUrl = `file:${path.join(tmpDir, 'test.db')}`;
    const { client, db } = createDbConnection({ url: dbUrl });
    try {
      await ensureDbSchema(client, dbUrl);

      const fixedNow = new Date('2026-12-26T18:00:00.000Z');
      await seedWorkspace(db, 'ws_alpha', { now: fixedNow });
      await seedWorkspace(db, 'ws_beta', { now: fixedNow });

      const [
        alphaRateCards,
        alphaDisclosures,
        alphaPartners,
        alphaReviewers,
        alphaRules,
        alphaAssets,
        alphaVersions,
        alphaDrifts,
      ] = await Promise.all([
        db.select().from(rateCardEntries).where(eq(rateCardEntries.workspaceId, 'ws_alpha')),
        db.select().from(disclosureSnippets).where(eq(disclosureSnippets.workspaceId, 'ws_alpha')),
        db.select().from(affiliatePartners).where(eq(affiliatePartners.workspaceId, 'ws_alpha')),
        db.select().from(reviewers).where(eq(reviewers.workspaceId, 'ws_alpha')),
        db.select().from(rules).where(eq(rules.workspaceId, 'ws_alpha')),
        db.select().from(assets).where(eq(assets.workspaceId, 'ws_alpha')),
        db.select().from(assetVersions).where(eq(assetVersions.workspaceId, 'ws_alpha')),
        db.select().from(driftEvents).where(eq(driftEvents.workspaceId, 'ws_alpha')),
      ]);

      expect(alphaRateCards).toHaveLength(3);
      expect(alphaDisclosures).toHaveLength(8);
      expect(alphaPartners).toHaveLength(4);
      expect(alphaReviewers).toHaveLength(3);
      expect(alphaRules).toHaveLength(20);
      expect(alphaAssets).toHaveLength(14);
      expect(alphaVersions).toHaveLength(16);
      expect(alphaDrifts).toHaveLength(3);

      // Non-bank late-2026 regulatory sanity check: ZERO SEC 17a-4(f), Reg G 1007, or FDIC Part 338
      for (const rule of alphaRules) {
        expect(rule.statutoryCitation).not.toMatch(/17a-4/i);
        expect(rule.statutoryCitation).not.toMatch(/1007\.105/i);
        expect(rule.statutoryCitation).not.toMatch(/Part\s*338/i);
      }

      // Verify canonical affiliate slugs & portal tokens
      expect(alphaPartners.map((p) => p.slug).sort()).toEqual([
        'creditwisely-loans',
        'fastloans-review',
        'homescore-mortgage',
        'ratepulse-loans',
      ]);
      expect(alphaPartners.every((p) => p.portalToken.startsWith('tok_'))).toBe(true);

      // Fresh SHA-256 hash chain must verify valid
      const chainAlpha = await verifyAuditChain(db, 'ws_alpha');
      expect(chainAlpha.valid).toBe(true);
      expect(chainAlpha.totalEvents).toBeGreaterThanOrEqual(10);

      // OOO Reviewer Rerouting semantics: marking REV-MAYA OOO reroutes her active IN_REVIEW items to REV-JORDAN
      const activeStatuses = [
        AssetStatus.IN_REVIEW,
        AssetStatus.ESCALATED_LEGAL,
        AssetStatus.STALE_RATE_DRIFT,
      ];
      const mayaOpenBefore = await db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, 'ws_alpha'),
            eq(assets.assignedTo, 'REV-MAYA'),
            inArray(assets.status, activeStatuses),
          ),
        );
      expect(mayaOpenBefore.length).toBeGreaterThanOrEqual(3);

      await db.transaction(async (tx) => {
        await tx
          .update(reviewers)
          .set({ isOoo: true, updatedAt: fixedNow.toISOString() })
          .where(and(eq(reviewers.workspaceId, 'ws_alpha'), eq(reviewers.id, 'REV-MAYA')));

        const [availablePeer] = await tx
          .select()
          .from(reviewers)
          .where(
            and(
              eq(reviewers.workspaceId, 'ws_alpha'),
              eq(reviewers.role, ActorRole.COMPLIANCE_REVIEWER),
              eq(reviewers.isOoo, false),
            ),
          );
        expect(availablePeer?.id).toBe('REV-JORDAN');

        for (const item of mayaOpenBefore) {
          await tx
            .update(assets)
            .set({ assignedTo: availablePeer.id, updatedAt: fixedNow.toISOString() })
            .where(and(eq(assets.workspaceId, 'ws_alpha'), eq(assets.id, item.id)));
        }

        await appendAuditEvent(tx, 'ws_alpha', {
          eventType: AuditEventType.REVIEWER_OOO_REROUTED,
          actorName: 'Maya Patel',
          actorRole: ActorRole.COMPLIANCE_REVIEWER,
          entityType: 'REVIEWER',
          entityId: 'REV-MAYA',
          summary: `Rerouted ${mayaOpenBefore.length} active item(s) from Maya Patel (OOO) to Jordan Kim.`,
          payload: {
            fromReviewerId: 'REV-MAYA',
            toReviewerId: 'REV-JORDAN',
            reroutedAssetIds: mayaOpenBefore.map((a) => a.id),
          },
          createdAt: new Date(fixedNow.getTime() + 1000).toISOString(),
        });
      });

      const mayaOpenAfter = await db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, 'ws_alpha'),
            eq(assets.assignedTo, 'REV-MAYA'),
            inArray(assets.status, activeStatuses),
          ),
        );
      expect(mayaOpenAfter).toHaveLength(0);

      // ws_beta must remain completely unaffected!
      const betaMayaOpen = await db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, 'ws_beta'),
            eq(assets.assignedTo, 'REV-MAYA'),
            inArray(assets.status, activeStatuses),
          ),
        );
      expect(betaMayaOpen.length).toBe(mayaOpenBefore.length);

      // Hash chain remains valid after OOO reroute
      const chainAfterOoo = await verifyAuditChain(db, 'ws_alpha');
      expect(chainAfterOoo.valid).toBe(true);
      expect(chainAfterOoo.totalEvents).toBe(chainAlpha.totalEvents + 1);

      // Atomic workspace reset restores ws_alpha cleanly without disturbing ws_beta
      await resetWorkspace(db, 'ws_alpha', new Date(fixedNow.getTime() + 60_000));
      const [mayaReset] = await db
        .select()
        .from(reviewers)
        .where(and(eq(reviewers.workspaceId, 'ws_alpha'), eq(reviewers.id, 'REV-MAYA')));
      expect(mayaReset.isOoo).toBe(false);
      expect((await verifyAuditChain(db, 'ws_alpha')).valid).toBe(true);
    } finally {
      client.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
