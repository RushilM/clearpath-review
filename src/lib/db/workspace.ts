import crypto from 'node:crypto';
import type { Client } from '@libsql/client';
import { and, eq, lt, ne } from 'drizzle-orm';
import type { NextResponse } from 'next/server';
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
// Every browser session gets an isolated workspace_id with automatic seeding
// and opportunistic 24-hour stale workspace cleanup.
// ============================================================================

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

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const rawVal = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export type CookieReadableRequest =
  | Request
  | {
      url?: string;
      cookies?: { get(name: string): { value: string } | undefined };
      headers?: { get(name: string): string | null };
    };

/**
 * Determines whether cookies should set the `Secure` attribute based on the
 * actual request transport (so local HTTP `next start` works while HTTPS/Vercel stays Secure).
 */
export function shouldUseSecureCookie(request?: CookieReadableRequest): boolean {
  if (request) {
    if ('headers' in request && request.headers && typeof request.headers.get === 'function') {
      const forwardedProto = request.headers.get('x-forwarded-proto');
      if (forwardedProto) {
        const primary = forwardedProto.split(',')[0]?.trim().toLowerCase();
        if (primary === 'https') return true;
        if (primary === 'http') return false;
      }
    }

    if ('url' in request && typeof request.url === 'string') {
      if (request.url.startsWith('https://')) return true;
      if (request.url.startsWith('http://')) return false;
    }
  }

  return (
    Boolean(process.env.VERCEL) ||
    process.env.APP_ORIGIN?.startsWith('https://') === true
  );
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
 * Deletes stale workspaces (and all scoped domain rows) older than ttlMs (default 24h).
 * Never prunes the 'default' workspace.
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

  for (const row of staleRows) {
    await deleteWorkspaceData(dbInstance, row.id);
    await dbInstance.delete(workspaces).where(eq(workspaces.id, row.id));
  }

  return staleRows.length;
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
 * Ensures DB schema exists, creates + seeds the workspace if new (deduplicating
 * concurrent first-load requests), updates last_seen_at, and triggers throttled
 * 24-hour stale workspace cleanup.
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
      await dbInstance
        .insert(workspaces)
        .values({
          id: workspaceId,
          createdAt: nowIso,
          lastSeenAt: nowIso,
        })
        .onConflictDoNothing();

      if (!options?.skipSeed) {
        const seederFn =
          options?.seeder ??
          registeredSeeder ??
          ((d: AppDb, wsId: string) => defaultSeedWorkspace(d, wsId));
        await seederFn(dbInstance, workspaceId);
        seeded = true;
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
      // Opportunistic cleanup; never block or fail the active user request
      void pruneStaleWorkspaces(dbInstance).catch(() => {});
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
