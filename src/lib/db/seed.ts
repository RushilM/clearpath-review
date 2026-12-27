import { eq } from 'drizzle-orm';
import { buildSeededAuditRows } from './audit';
import type { AppDb } from './client';
import {
  affiliatePartners,
  assetVersions,
  assets,
  auditEvents,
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
// Inserts `workspaces` + all 11 domain tables + precomputed SHA-256 audit chain
// in a single atomic transaction so concurrent cold-start lambdas never observe
// a half-seeded or empty workspace.
// ============================================================================

export interface SeedWorkspaceOptions {
  reset?: boolean;
  now?: Date;
}

function isRetryableSeedConflict(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('SQLITE_BUSY') ||
    msg.includes('database is locked') ||
    msg.includes('UNIQUE constraint failed')
  );
}

const inProcessSeedLocks = new Map<string, Promise<void>>();

/**
 * Atomically seeds a single workspace_id with the full ClearPath Financial
 * demo dataset (Rate Cards, Disclosures, Affiliates, Reviewers, Rules,
 * Assets, Immutable Versions, Findings, Comments, Drift Events, and a single
 * bulk-inserted SHA-256 hash-chained Audit Ledger).
 *
 * When `options.reset` is true, existing rows for this workspace are deleted
 * inside the same transaction before re-seeding.
 */
export async function seedWorkspace(
  db: AppDb,
  workspaceId: string,
  options?: SeedWorkspaceOptions,
): Promise<void> {
  // Serialize concurrent same-workspace seeds within a single Node process so
  // local @libsql/client synchronous busy_timeout never starves the JS event loop.
  const prior = inProcessSeedLocks.get(workspaceId);
  let releaseLock!: () => void;
  const currentLock = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const chained = (prior ?? Promise.resolve()).then(() => currentLock);
  inProcessSeedLocks.set(workspaceId, chained);

  if (prior) {
    await prior.catch(() => {});
  }

  try {
    await seedWorkspaceInternal(db, workspaceId, options);
  } finally {
    releaseLock();
    if (inProcessSeedLocks.get(workspaceId) === chained) {
      inProcessSeedLocks.delete(workspaceId);
    }
  }
}

async function seedWorkspaceInternal(
  db: AppDb,
  workspaceId: string,
  options?: SeedWorkspaceOptions,
): Promise<void> {
  const now = options?.now ?? new Date();
  const seed = buildClearPathSeed(now);
  const reset = options?.reset ?? false;

  const runSeedTx = async (): Promise<void> => {
    await db.transaction(async (tx) => {
      // Acquire SQLite/Turso write lock FIRST (still uncommitted until tx returns!)
      // to prevent DEFERRED -> RESERVED SQLITE_BUSY_SNAPSHOT deadlocks across lambdas.
      await tx
        .insert(workspaces)
        .values({
          id: workspaceId,
          createdAt: seed.nowIso,
          lastSeenAt: seed.nowIso,
        })
        .onConflictDoUpdate({
          target: workspaces.id,
          set: { lastSeenAt: seed.nowIso },
        });

      if (!reset) {
        // Idempotency guard: if another instance already committed this workspace, exit cleanly.
        const [existingRc] = await tx
          .select({ id: rateCardEntries.id })
          .from(rateCardEntries)
          .where(eq(rateCardEntries.workspaceId, workspaceId))
          .limit(1);

        if (existingRc) {
          return;
        }
      } else {
        await deleteWorkspaceData(tx, workspaceId);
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

      // 6. Assets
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

      // 11. Bulk-insert precomputed SHA-256 Hash-Chained Audit Ledger (1 round-trip)
      if (seed.auditEvents.length > 0) {
        const auditRows = buildSeededAuditRows(workspaceId, seed.auditEvents);
        await tx.insert(auditEvents).values(auditRows);
      }
    });
  };

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await runSeedTx();
      return;
    } catch (err) {
      if (!isRetryableSeedConflict(err) || attempt === maxAttempts) {
        throw err;
      }

      // If a concurrent lambda won the first-load seed race, verify & return cleanly
      if (!reset) {
        const [alreadySeeded] = await db
          .select({ id: rateCardEntries.id })
          .from(rateCardEntries)
          .where(eq(rateCardEntries.workspaceId, workspaceId))
          .limit(1);
        if (alreadySeeded) {
          return;
        }
      }

      // Jittered backoff breaks SQLITE_BUSY_SNAPSHOT upgrade deadlocks cleanly
      const delayMs = 25 * attempt + Math.floor(Math.random() * 45);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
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
