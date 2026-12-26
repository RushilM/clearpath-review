import { eq } from 'drizzle-orm';
import { appendAuditEvent } from './audit';
import type { AppDb } from './client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  comments,
  disclosureSnippets,
  driftEvents,
  findings,
  rateCardEntries,
  reviewers,
  rules,
  workspaces,
} from './schema';
import { buildClearPathSeed } from './seed-data';
import { deleteWorkspaceData } from './workspace';

// ============================================================================
// ClearPath Review — Atomic Multi-Workspace Seeder & Resetter
// Preserves exact exported signatures for Wave 1 `workspace.ts` and API routes.
// ============================================================================

export interface SeedWorkspaceOptions {
  reset?: boolean;
  now?: Date;
}

/**
 * Atomically seeds a single workspace_id with the full ClearPath Financial
 * demo dataset (3 Rate Cards, 8 Disclosures, 4 Affiliates, 3 Reviewers,
 * 20 Rules, 14 Assets, 16 Immutable Versions, Findings, Comments, Drift Events,
 * and SHA-256 hash-chained Audit Events).
 *
 * When `options.reset` is true, existing rows for this workspace are deleted
 * inside the same transaction before re-seeding.
 */
export async function seedWorkspace(
  db: AppDb,
  workspaceId: string,
  options?: SeedWorkspaceOptions,
): Promise<void> {
  const now = options?.now ?? new Date();
  const seed = buildClearPathSeed(now);
  const reset = options?.reset ?? false;

  await db.transaction(async (tx) => {
    // Ensure workspace record exists & refresh timestamps
    const [existingWs] = await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    if (!existingWs) {
      await tx
        .insert(workspaces)
        .values({
          id: workspaceId,
          createdAt: seed.nowIso,
          lastSeenAt: seed.nowIso,
        })
        .onConflictDoNothing();
    } else {
      await tx
        .update(workspaces)
        .set({ lastSeenAt: seed.nowIso })
        .where(eq(workspaces.id, workspaceId));
    }

    if (reset) {
      await deleteWorkspaceData(tx, workspaceId);
    } else {
      // Idempotency guard: if workspace already has rate cards, skip duplicate seed
      const [existingRc] = await tx
        .select({ id: rateCardEntries.id })
        .from(rateCardEntries)
        .where(eq(rateCardEntries.workspaceId, workspaceId))
        .limit(1);
      if (existingRc) {
        return;
      }
    }

    // 1. Rate Cards
    if (seed.rateCards.length > 0) {
      await tx
        .insert(rateCardEntries)
        .values(seed.rateCards.map((row) => ({ workspaceId, ...row })));
    }

    // 2. Disclosure Snippets
    if (seed.disclosures.length > 0) {
      await tx
        .insert(disclosureSnippets)
        .values(seed.disclosures.map((row) => ({ workspaceId, ...row })));
    }

    // 3. Affiliate Partners
    if (seed.affiliatePartners.length > 0) {
      await tx
        .insert(affiliatePartners)
        .values(seed.affiliatePartners.map((row) => ({ workspaceId, ...row })));
    }

    // 4. Reviewers
    if (seed.reviewers.length > 0) {
      await tx
        .insert(reviewers)
        .values(seed.reviewers.map((row) => ({ workspaceId, ...row })));
    }

    // 5. Compliance Rules (20 system rules)
    if (seed.rules.length > 0) {
      await tx
        .insert(rules)
        .values(seed.rules.map((row) => ({ workspaceId, ...row })));
    }

    // 6. Assets (14 canonical ClearPath assets)
    if (seed.assets.length > 0) {
      await tx
        .insert(assets)
        .values(seed.assets.map((row) => ({ workspaceId, ...row })));
    }

    // 7. Immutable Asset Versions
    if (seed.assetVersions.length > 0) {
      await tx
        .insert(assetVersions)
        .values(seed.assetVersions.map((row) => ({ workspaceId, ...row })));
    }

    // 8. Findings
    if (seed.findings.length > 0) {
      await tx
        .insert(findings)
        .values(seed.findings.map((row) => ({ workspaceId, ...row })));
    }

    // 9. Comments
    if (seed.comments.length > 0) {
      await tx
        .insert(comments)
        .values(seed.comments.map((row) => ({ workspaceId, ...row })));
    }

    // 10. Drift Events
    if (seed.driftEvents.length > 0) {
      await tx
        .insert(driftEvents)
        .values(seed.driftEvents.map((row) => ({ workspaceId, ...row })));
    }

    // 11. Append-Only SHA-256 Hash-Chained Audit Ledger
    for (const evt of seed.auditEvents) {
      await appendAuditEvent(tx, workspaceId, evt);
    }
  });
}

/**
 * Atomically deletes and re-seeds the specified workspace with fresh relative timestamps.
 */
export async function resetWorkspace(
  db: AppDb,
  workspaceId: string,
  now?: Date,
): Promise<void> {
  await seedWorkspace(db, workspaceId, { reset: true, now });
}
