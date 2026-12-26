import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { verifyAuditChain } from '@/lib/db/audit';
import { createDbConnection, ensureDbSchema } from '@/lib/db/client';
import {
  affiliatePartners,
  assets,
  auditEvents,
  driftEvents,
  findings,
  rateCardEntries,
} from '@/lib/db/schema';
import { seedWorkspace } from '@/lib/db/seed';
import {
  ActorRole,
  AssetStatus,
  AuditEventType,
  Channel,
  ContentFormat,
  DriftType,
  FindingStatus,
  Product,
  RiskTier,
} from '@/lib/domain/enums';
import { renderMockAffiliateHtml } from '@/lib/engine/mock-affiliates';
import {
  executeRateCardCascade,
  previewRateCardCascade,
} from '@/lib/engine/rate-card';
import { runDeterministicRules } from '@/lib/engine/rules';

describe('Live Rate-Card Blast Radius Cascade (PL 7.49% -> 7.99%)', () => {
  it('previews dry-run cleanly, executes atomic cascade flipping CP-2026-012 & CP-2026-013, and preserves SHA-256 chain', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearpath-cascade-'));
    const dbUrl = `file:${path.join(tmpDir, 'test.db')}`;
    const { client, db } = createDbConnection({ url: dbUrl });

    const seedNow = new Date('2026-12-26T18:00:00.000Z');
    const cascadeNow = new Date('2026-12-26T19:00:00.000Z');
    const wsId = 'ws_cascade_test';

    try {
      await ensureDbSchema(client, dbUrl);
      await seedWorkspace(db, wsId, { now: seedNow });

      const initialChain = await verifyAuditChain(db, wsId);
      expect(initialChain.valid).toBe(true);

      // Verify starting state of Blast Radius targets
      const [plOwnedBefore] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.workspaceId, wsId), eq(assets.id, 'CP-2026-012')));
      const [plAffBefore] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.workspaceId, wsId), eq(assets.id, 'CP-2026-013')));
      const [creditWiselyBefore] = await db
        .select()
        .from(affiliatePartners)
        .where(
          and(
            eq(affiliatePartners.workspaceId, wsId),
            eq(affiliatePartners.id, 'AFF-CREDITWISELY'),
          ),
        );

      expect(plOwnedBefore.status).toBe(AssetStatus.APPROVED);
      expect(plAffBefore.status).toBe(AssetStatus.APPROVED);
      expect(creditWiselyBefore.complianceScore).toBe(100);
      expect(creditWiselyBefore.activeDriftCount).toBe(0);

      // 1. Dry-run Preview Cascade (7.49 -> 7.99)
      const preview = await previewRateCardCascade(
        db,
        wsId,
        'RC-PL-FIXED',
        { minApr: 7.99 },
        cascadeNow,
      );

      expect(preview.rateCardId).toBe('RC-PL-FIXED');
      expect(preview.currentVersion).toBe(4);
      expect(preview.nextVersion).toBe(5);
      expect(preview.affectedAssets.map((a) => a.assetId)).toEqual(
        expect.arrayContaining(['CP-2026-012', 'CP-2026-013']),
      );
      expect(preview.ownedAffectedCount).toBeGreaterThanOrEqual(1);
      expect(preview.affiliateAffectedCount).toBeGreaterThanOrEqual(1);

      const affPreview = preview.affectedAssets.find(
        (a) => a.assetId === 'CP-2026-013',
      );
      expect(affPreview?.affiliatePartnerId).toBe('AFF-CREDITWISELY');
      expect(affPreview?.draftRemediationNotice).toBeTruthy();

      // Confirm dry-run did NOT mutate DB
      const [rcAfterPreview] = await db
        .select()
        .from(rateCardEntries)
        .where(
          and(
            eq(rateCardEntries.workspaceId, wsId),
            eq(rateCardEntries.id, 'RC-PL-FIXED'),
          ),
        );
      expect(rcAfterPreview.minApr).toBe(7.49);
      expect(rcAfterPreview.version).toBe(4);

      // 2. Execute Atomic Blast Radius Cascade
      const result = await executeRateCardCascade(
        db,
        wsId,
        'RC-PL-FIXED',
        { minApr: 7.99 },
        { name: 'Elena Vance, Esq.', role: ActorRole.LEGAL_APPROVER },
        cascadeNow,
      );

      expect(result.updatedRateCard.minApr).toBe(7.99);
      expect(result.updatedRateCard.version).toBe(5);
      expect(result.flaggedAssetIds).toEqual(
        expect.arrayContaining(['CP-2026-012', 'CP-2026-013']),
      );
      expect(result.createdDriftEventIds.length).toBeGreaterThanOrEqual(2);

      // Verify both live assets flipped to STALE_RATE_DRIFT with Tier-2 Legal & Risk Floor >= 75
      const [plOwnedAfter] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.workspaceId, wsId), eq(assets.id, 'CP-2026-012')));
      const [plAffAfter] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.workspaceId, wsId), eq(assets.id, 'CP-2026-013')));

      for (const flipped of [plOwnedAfter, plAffAfter]) {
        expect(flipped.status).toBe(AssetStatus.STALE_RATE_DRIFT);
        expect(flipped.riskTier).toBe(RiskTier.TIER_2_LEGAL);
        expect(flipped.riskScore).toBeGreaterThanOrEqual(75);
        expect(flipped.slaDueAt).toBe(
          new Date(cascadeNow.getTime() + 4 * 60 * 60 * 1000).toISOString(),
        );

        // Verify OPEN RATE-DRIFT-01 finding attached
        const assetFindings = await db
          .select()
          .from(findings)
          .where(
            and(
              eq(findings.workspaceId, wsId),
              eq(findings.assetId, flipped.id),
              eq(findings.ruleId, 'RATE-DRIFT-01'),
              eq(findings.status, FindingStatus.OPEN),
            ),
          );
        expect(assetFindings).toHaveLength(1);
      }

      // Verify drift_events created for CP-2026-012 & CP-2026-013
      const workspaceDrifts = await db
        .select()
        .from(driftEvents)
        .where(eq(driftEvents.workspaceId, wsId));
      const ownedDrift = workspaceDrifts.find(
        (d) => d.assetId === 'CP-2026-012' && d.driftType === DriftType.RATE_CARD_CHANGE,
      );
      const affDrift = workspaceDrifts.find(
        (d) => d.assetId === 'CP-2026-013' && d.driftType === DriftType.RATE_CARD_CHANGE,
      );
      expect(ownedDrift).toBeDefined();
      expect(affDrift).toBeDefined();
      expect(affDrift?.affiliatePartnerId).toBe('AFF-CREDITWISELY');
      expect(affDrift?.remediationNoticeBody).toContain('7.99%');

      // Verify CreditWisely partner scorecard updated dynamically
      const [creditWiselyAfter] = await db
        .select()
        .from(affiliatePartners)
        .where(
          and(
            eq(affiliatePartners.workspaceId, wsId),
            eq(affiliatePartners.id, 'AFF-CREDITWISELY'),
          ),
        );
      expect(creditWiselyAfter.activeDriftCount).toBe(1);
      expect(creditWiselyAfter.complianceScore).toBeLessThan(100);

      // Verify DRIFT_DETECTED & RATE_CARD_CASCADE_TRIGGERED audit events + intact SHA-256 chain
      const allAudit = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.workspaceId, wsId));
      const newAuditTypes = allAudit
        .slice(initialChain.totalEvents)
        .map((e) => e.eventType);
      expect(newAuditTypes).toContain(AuditEventType.RATE_CARD_UPDATED);
      expect(newAuditTypes).toContain(AuditEventType.DRIFT_DETECTED);
      expect(newAuditTypes).toContain(AuditEventType.RATE_CARD_CASCADE_TRIGGERED);

      const chainAfter = await verifyAuditChain(db, wsId);
      expect(chainAfter.valid).toBe(true);
      expect(chainAfter.totalEvents).toBeGreaterThan(initialChain.totalEvents);

      // 3. Re-scanning CreditWisely's mock affiliate page against the updated 7.99% rate card now flags RATE-DRIFT-01
      const rescanOut = runDeterministicRules({
        product: Product.PERSONAL_LOAN,
        channel: Channel.AFFILIATE_PAGE,
        rawContent: renderMockAffiliateHtml('creditwisely-loans'),
        format: ContentFormat.HTML,
        rateCard: result.updatedRateCard,
        now: cascadeNow,
      });
      expect(rescanOut.findings.map((f) => f.ruleId)).toContain('RATE-DRIFT-01');
    } finally {
      client.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
