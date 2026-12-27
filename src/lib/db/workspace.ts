import crypto from 'node:crypto';
import type { Client } from '@libsql/client';
import { and, eq, lt, ne } from 'drizzle-orm';
import type { NextResponse } from 'next/server';
import {
  parseCookieHeader,
  shouldUseSecureCookie,
  type CookieReadableRequest,
} from '@/lib/security/cookies';
import {
  db as defaultDb,
  ensureDbSchema,
  libsqlClient as defaultClient,
  type AppDb,
  type DbOrTx,
} from './client';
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
import { seedWorkspace as defaultSeedWorkspace } from './seed';

// ============================================================================
// ClearPath Review — Multi-Evaluator Workspace Isolation (`cp_ws_id`)
// Every browser session gets an isolated workspace_id seeded atomically inside
// a single DB transaction, with transactional 24-hour stale workspace cleanup.
// ============================================================================

export { shouldUseSecureCookie, type CookieReadableRequest };

export const WORKSPACE_COOKIE_NAME = 'cp_ws_id';
export const DEFAULT_WORKSPACE_ID = 'default';
export const WORKSPACE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const WORKSPACE_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days
const LAST_SEEN_THROTTLE_MS = 60 * 1000; // 60s
const PRUNE_THROTTLE_MS = 30 * 60 * 1000; // 30m

const VALID_WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

export type WorkspaceSeederFn = (
  dbInstance: AppDb,
  workspaceId: string,
) => Promise<void>;

let registeredSeeder: WorkspaceSeederFn | null = null;

/**
 * Registers a custom workspace seeder (useful in tests or modular initialization).
 */
export function registerWorkspaceSeeder(seeder: WorkspaceSeederFn | null): void {
  registeredSeeder = seeder;
}

export function isValidWorkspaceId(value: string | null | undefined): value is string {
  return typeof value === 'string' && VALID_WORKSPACE_ID_REGEX.test(value);
}

/**
 * Extracts `cp_ws_id` from a NextRequest/Request or Next.js `cookies()`,
 * or generates a fresh UUID workspace ID if absent/invalid.
 */
export async function getOrCreateWorkspaceId(
  request?: CookieReadableRequest,
): Promise<{ workspaceId: string; isNew: boolean }> {
  let rawCookie: string | null | undefined;

  if (request) {
    if ('cookies' in request && request.cookies && typeof request.cookies.get === 'function') {
      rawCookie = request.cookies.get(WORKSPACE_COOKIE_NAME)?.value;
    } else if ('headers' in request && request.headers && typeof request.headers.get === 'function') {
      rawCookie = parseCookieHeader(
        request.headers.get('cookie'),
        WORKSPACE_COOKIE_NAME,
      );
    }
  } else {
    try {
      const { cookies } = await import('next/headers');
      const store = await cookies();
      rawCookie = store.get(WORKSPACE_COOKIE_NAME)?.value;
    } catch {
      rawCookie = null;
    }
  }

  if (isValidWorkspaceId(rawCookie)) {
    return { workspaceId: rawCookie, isNew: false };
  }

  return {
    workspaceId: `ws_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`,
    isNew: true,
  };
}

/**
 * Attaches the `cp_ws_id` isolation cookie to a NextResponse.
 */
export function setWorkspaceCookie<T extends NextResponse>(
  response: T,
  workspaceId: string,
  request?: CookieReadableRequest,
): T {
  response.cookies.set(WORKSPACE_COOKIE_NAME, workspaceId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: WORKSPACE_COOKIE_MAX_AGE_SEC,
    secure: shouldUseSecureCookie(request),
  });
  return response;
}

/**
 * Deletes all 11 domain tables' rows for a single workspace_id.
 * Used by both stale workspace pruning and atomic workspace reset.
 */
export async function deleteWorkspaceData(
  dbOrTx: DbOrTx,
  workspaceId: string,
): Promise<void> {
  await dbOrTx.delete(auditEvents).where(eq(auditEvents.workspaceId, workspaceId));
  await dbOrTx.delete(driftEvents).where(eq(driftEvents.workspaceId, workspaceId));
  await dbOrTx.delete(comments).where(eq(comments.workspaceId, workspaceId));
  await dbOrTx.delete(findings).where(eq(findings.workspaceId, workspaceId));
  await dbOrTx.delete(assetVersions).where(eq(assetVersions.workspaceId, workspaceId));
  await dbOrTx.delete(assets).where(eq(assets.workspaceId, workspaceId));
  await dbOrTx.delete(rules).where(eq(rules.workspaceId, workspaceId));
  await dbOrTx.delete(reviewers).where(eq(reviewers.workspaceId, workspaceId));
  await dbOrTx
    .delete(affiliatePartners)
    .where(eq(affiliatePartners.workspaceId, workspaceId));
  await dbOrTx
    .delete(disclosureSnippets)
    .where(eq(disclosureSnippets.workspaceId, workspaceId));
  await dbOrTx
    .delete(rateCardEntries)
    .where(eq(rateCardEntries.workspaceId, workspaceId));
}

/**
 * Atomically deletes stale workspaces (and all scoped domain rows) older than
 * ttlMs (default 24h) inside per-workspace transactions. Never prunes 'default'.
 */
export async function pruneStaleWorkspaces(
  dbInstance: AppDb = defaultDb,
  ttlMs: number = WORKSPACE_TTL_MS,
): Promise<number> {
  const cutoffIso = new Date(Date.now() - ttlMs).toISOString();
  const staleRows = await dbInstance
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(
      and(
        ne(workspaces.id, DEFAULT_WORKSPACE_ID),
        lt(workspaces.lastSeenAt, cutoffIso),
      ),
    );

  let pruned = 0;
  for (const row of staleRows) {
    await dbInstance.transaction(async (tx) => {
      await deleteWorkspaceData(tx, row.id);
      await tx.delete(workspaces).where(eq(workspaces.id, row.id));
    });
    pruned += 1;
  }

  return pruned;
}

/**
 * Schedules transactional stale-workspace cleanup via Next.js 15 `after()` so
 * Vercel Fluid Compute awaits completion after sending the response. Falls back
 * safely outside a Next.js request scope (e.g., Vitest / scripts).
 */
async function scheduleOpportunisticPrune(dbInstance: AppDb): Promise<void> {
  const task = () => pruneStaleWorkspaces(dbInstance).catch(() => {});
  try {
    const nextServer = await import('next/server');
    if (typeof nextServer.after === 'function') {
      nextServer.after(() => task());
      return;
    }
  } catch {
    // Outside Next.js request scope — fall back to detached non-blocking cleanup
  }
  void task();
}

function isTransientRaceError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('SQLITE_BUSY') ||
    msg.includes('database is locked') ||
    msg.includes('UNIQUE constraint failed')
  );
}

const inflightEnsure = new Map<string, Promise<{ workspaceId: string; seeded: boolean }>>();
const lastSeenCache = new Map<string, number>();
let lastPruneEpochMs = 0;

export interface EnsureWorkspaceOptions {
  db?: AppDb;
  client?: Client;
  seeder?: WorkspaceSeederFn;
  skipSeed?: boolean;
  skipPrune?: boolean;
}

/**
 * Ensures DB schema exists, atomically creates + seeds the workspace if new
 * (without prematurely committing an empty `workspaces` marker), updates
 * last_seen_at, and triggers throttled transactional 24-hour stale cleanup.
 */
export async function ensureWorkspace(
  workspaceId: string,
  options?: EnsureWorkspaceOptions,
): Promise<{ workspaceId: string; seeded: boolean }> {
  const dbInstance = options?.db ?? defaultDb;
  const clientInstance = options?.client ?? defaultClient;

  await ensureDbSchema(clientInstance);

  const isDefaultInstance = dbInstance === defaultDb;
  if (isDefaultInstance) {
    const existingFlight = inflightEnsure.get(workspaceId);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const run = (async (): Promise<{ workspaceId: string; seeded: boolean }> => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const [existing] = await dbInstance
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    let seeded = false;

    if (!existing) {
      if (options?.skipSeed) {
        await dbInstance
          .insert(workspaces)
          .values({
            id: workspaceId,
            createdAt: nowIso,
            lastSeenAt: nowIso,
          })
          .onConflictDoNothing();
      } else {
        const customSeeder = options?.seeder ?? registeredSeeder;
        const seederFn: WorkspaceSeederFn =
          customSeeder ??
          ((d: AppDb, wsId: string) => defaultSeedWorkspace(d, wsId));

        const invokeSeed = async (): Promise<boolean> => {
          await seederFn(dbInstance, workspaceId);
          // If a test supplied a custom seeder that didn't write `workspaces`,
          // ensure the marker row exists after seeding completes.
          if (customSeeder) {
            await dbInstance
              .insert(workspaces)
              .values({
                id: workspaceId,
                createdAt: nowIso,
                lastSeenAt: nowIso,
              })
              .onConflictDoNothing();
          }
          return true;
        };

        try {
          seeded = await invokeSeed();
        } catch (err) {
          if (!isTransientRaceError(err)) {
            throw err;
          }

          // Check whether a peer serverless instance just completed the atomic seed
          const [peerRow] = await dbInstance
            .select({ id: workspaces.id })
            .from(workspaces)
            .where(eq(workspaces.id, workspaceId))
            .limit(1);

          if (peerRow) {
            seeded = false;
          } else {
            await new Promise((resolve) => setTimeout(resolve, 60));
            seeded = await invokeSeed();
          }
        }
      }

      lastSeenCache.set(workspaceId, nowMs);
    } else {
      const prevTouch = lastSeenCache.get(workspaceId) ?? 0;
      if (nowMs - prevTouch >= LAST_SEEN_THROTTLE_MS) {
        await dbInstance
          .update(workspaces)
          .set({ lastSeenAt: nowIso })
          .where(eq(workspaces.id, workspaceId));
        lastSeenCache.set(workspaceId, nowMs);
      }
    }

    if (!options?.skipPrune && nowMs - lastPruneEpochMs >= PRUNE_THROTTLE_MS) {
      lastPruneEpochMs = nowMs;
      await scheduleOpportunisticPrune(dbInstance);
    }

    return { workspaceId, seeded };
  })();

  if (isDefaultInstance) {
    inflightEnsure.set(workspaceId, run);
  }

  try {
    return await run;
  } finally {
    if (isDefaultInstance) {
      inflightEnsure.delete(workspaceId);
    }
  }
}

/**
 * Convenience helper for API Route Handlers: extracts or creates workspaceId,
 * ensures schema + seed, and returns an applyCookie helper for the NextResponse.
 */
export async function resolveWorkspaceForRequest(
  request: CookieReadableRequest,
  options?: EnsureWorkspaceOptions,
): Promise<{
  workspaceId: string;
  isNew: boolean;
  seeded: boolean;
  applyCookie: <T extends NextResponse>(res: T) => T;
}> {
  const { workspaceId, isNew } = await getOrCreateWorkspaceId(request);
  const { seeded } = await ensureWorkspace(workspaceId, options);

  return {
    workspaceId,
    isNew,
    seeded,
    applyCookie: <T extends NextResponse>(res: T): T =>
      isNew ? setWorkspaceCookie(res, workspaceId, request) : res,
  };
}
