import crypto from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import {
  RETENTION_MONTHS_DEFAULT,
  RETENTION_REGIME_DEFAULT,
  type ActorRole,
  type AuditEventType,
} from '@/lib/domain/enums';
import type { AuditChainVerification, AuditEventDTO } from '@/lib/domain/types';
import { canonicalJson, sha256Hex } from '@/lib/security/crypto';
import type { DbOrTx } from './client';
import { auditEvents, type AuditEventRow } from './schema';

// ============================================================================
// ClearPath Review — Append-Only SHA-256 Hash-Chained Audit Ledger
// Anchored to 25-month retention floor (12 CFR §§ 1014.5, 1026.25, 1002.12).
// ============================================================================

export const AUDIT_GENESIS_HASH = '0'.repeat(64);
export const AUDIT_RETENTION_REGIME = RETENTION_REGIME_DEFAULT;

export interface AppendAuditEventInput {
  id?: string;
  eventType: AuditEventType;
  actorName: string;
  actorRole: ActorRole;
  entityType: string;
  entityId: string;
  assetId?: string | null;
  summary: string;
  payload?: Record<string, unknown>;
  retentionRegime?: string;
  createdAt?: string;
}

/**
 * Adds exact calendar months in UTC (clamping month-end days cleanly).
 * Default: 25 months to satisfy Reg N (24m), Reg Z (2yr), and Reg B (25m).
 */
export function computeRetainUntil(
  createdAtIso: string,
  months: number = RETENTION_MONTHS_DEFAULT,
): string {
  const date = new Date(createdAtIso);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();

  const totalMonths = month + months;
  const targetYear = year + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  ).toISOString();
}

export interface AuditHashFields {
  workspaceId: string;
  seqNo: number;
  eventType: string;
  actorName: string;
  actorRole: string;
  entityType: string;
  entityId: string;
  assetId: string | null;
  summary: string;
  payloadJson: string;
  retentionRegime: string;
  retainUntil: string;
  createdAt: string;
  prevHash: string;
}

export function computeAuditEventHash(fields: AuditHashFields): string {
  return sha256Hex(
    canonicalJson({
      workspaceId: fields.workspaceId,
      seqNo: fields.seqNo,
      eventType: fields.eventType,
      actorName: fields.actorName,
      actorRole: fields.actorRole,
      entityType: fields.entityType,
      entityId: fields.entityId,
      assetId: fields.assetId ?? null,
      summary: fields.summary,
      payloadJson: fields.payloadJson,
      retentionRegime: fields.retentionRegime,
      retainUntil: fields.retainUntil,
      createdAt: fields.createdAt,
      prevHash: fields.prevHash,
    }),
  );
}

function isSeqConflictError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('UNIQUE constraint failed') &&
    msg.includes('audit_events')
  );
}

/**
 * Pure helper that precomputes a complete monotonic SHA-256 hash-chained batch
 * of audit_events rows in memory (seq_no = 1..N) for single-INSERT seeding.
 */
export function buildSeededAuditRows(
  workspaceId: string,
  events: readonly AppendAuditEventInput[],
): AuditEventRow[] {
  const rows: AuditEventRow[] = [];
  let prevHash = AUDIT_GENESIS_HASH;

  for (let i = 0; i < events.length; i += 1) {
    const input = events[i];
    const seqNo = i + 1;
    const createdAt = input.createdAt ?? new Date().toISOString();
    const retentionRegime = input.retentionRegime ?? AUDIT_RETENTION_REGIME;
    const retainUntil = computeRetainUntil(createdAt, RETENTION_MONTHS_DEFAULT);
    const payloadJson = canonicalJson(input.payload ?? {});
    const assetId = input.assetId ?? null;

    const eventHash = computeAuditEventHash({
      workspaceId,
      seqNo,
      eventType: input.eventType,
      actorName: input.actorName,
      actorRole: input.actorRole,
      entityType: input.entityType,
      entityId: input.entityId,
      assetId,
      summary: input.summary,
      payloadJson,
      retentionRegime,
      retainUntil,
      createdAt,
      prevHash,
    });

    const row: AuditEventRow = {
      workspaceId,
      id: input.id ?? `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      seqNo,
      eventType: input.eventType,
      actorName: input.actorName,
      actorRole: input.actorRole,
      entityType: input.entityType,
      entityId: input.entityId,
      assetId,
      summary: input.summary,
      payloadJson,
      retentionRegime,
      retainUntil,
      prevHash,
      eventHash,
      createdAt,
    };

    rows.push(row);
    prevHash = eventHash;
  }

  return rows;
}

/**
 * Appends a tamper-evident audit event with monotonic seq_no, SHA-256 chain link
 * from the workspace's previous event_hash, and 25-month retention timestamp.
 */
export async function appendAuditEvent(
  txOrDb: DbOrTx,
  workspaceId: string,
  input: AppendAuditEventInput,
): Promise<AuditEventRow> {
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const [latest] = await txOrDb
      .select({
        seqNo: auditEvents.seqNo,
        eventHash: auditEvents.eventHash,
      })
      .from(auditEvents)
      .where(eq(auditEvents.workspaceId, workspaceId))
      .orderBy(desc(auditEvents.seqNo))
      .limit(1);

    const seqNo = (latest?.seqNo ?? 0) + 1;
    const prevHash = latest?.eventHash ?? AUDIT_GENESIS_HASH;
    const createdAt = input.createdAt ?? new Date().toISOString();
    const retentionRegime = input.retentionRegime ?? AUDIT_RETENTION_REGIME;
    const retainUntil = computeRetainUntil(createdAt, RETENTION_MONTHS_DEFAULT);
    const payloadJson = canonicalJson(input.payload ?? {});
    const assetId = input.assetId ?? null;

    const eventHash = computeAuditEventHash({
      workspaceId,
      seqNo,
      eventType: input.eventType,
      actorName: input.actorName,
      actorRole: input.actorRole,
      entityType: input.entityType,
      entityId: input.entityId,
      assetId,
      summary: input.summary,
      payloadJson,
      retentionRegime,
      retainUntil,
      createdAt,
      prevHash,
    });

    const row: AuditEventRow = {
      workspaceId,
      id: input.id ?? `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      seqNo,
      eventType: input.eventType,
      actorName: input.actorName,
      actorRole: input.actorRole,
      entityType: input.entityType,
      entityId: input.entityId,
      assetId,
      summary: input.summary,
      payloadJson,
      retentionRegime,
      retainUntil,
      prevHash,
      eventHash,
      createdAt,
    };

    try {
      await txOrDb.insert(auditEvents).values(row);
      return row;
    } catch (err) {
      if (attempt < maxAttempts && isSeqConflictError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw new Error('Failed to append audit event after maximum sequence retries.');
}

/**
 * Verifies the entire workspace SHA-256 hash chain from seq_no = 1 to HEAD.
 * Detects deleted rows, reordered sequences, or tampered payloads/hashes.
 */
export async function verifyAuditChain(
  dbOrTx: DbOrTx,
  workspaceId: string,
): Promise<AuditChainVerification> {
  const rows = await dbOrTx
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.workspaceId, workspaceId))
    .orderBy(asc(auditEvents.seqNo));

  const verifiedAt = new Date().toISOString();
  const firstEventAt = rows[0]?.createdAt ?? null;
  const lastEventAt = rows[rows.length - 1]?.createdAt ?? null;
  const latestEventHash = rows[rows.length - 1]?.eventHash ?? null;

  let expectedPrevHash = AUDIT_GENESIS_HASH;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const expectedSeqNo = i + 1;

    const expectedHash = computeAuditEventHash({
      workspaceId: row.workspaceId,
      seqNo: row.seqNo,
      eventType: row.eventType,
      actorName: row.actorName,
      actorRole: row.actorRole,
      entityType: row.entityType,
      entityId: row.entityId,
      assetId: row.assetId,
      summary: row.summary,
      payloadJson: row.payloadJson,
      retentionRegime: row.retentionRegime,
      retainUntil: row.retainUntil,
      createdAt: row.createdAt,
      prevHash: row.prevHash,
    });

    if (
      row.seqNo !== expectedSeqNo ||
      row.prevHash !== expectedPrevHash ||
      row.eventHash !== expectedHash
    ) {
      return {
        valid: false,
        totalEvents: rows.length,
        brokenSeqNo: row.seqNo,
        expectedHash,
        actualHash: row.eventHash,
        firstEventAt,
        lastEventAt,
        latestEventHash,
        retentionRegime: AUDIT_RETENTION_REGIME,
        verifiedAt,
      };
    }

    expectedPrevHash = row.eventHash;
  }

  return {
    valid: true,
    totalEvents: rows.length,
    firstEventAt,
    lastEventAt,
    latestEventHash,
    retentionRegime: AUDIT_RETENTION_REGIME,
    verifiedAt,
  };
}

/**
 * Converts a raw audit_events DB row into the canonical AuditEventDTO.
 */
export function mapAuditEventRowToDTO(row: AuditEventRow): AuditEventDTO {
  let payload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.payloadJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }

  return {
    id: row.id,
    seqNo: row.seqNo,
    eventType: row.eventType as AuditEventType,
    actorName: row.actorName,
    actorRole: row.actorRole as ActorRole,
    entityType: row.entityType,
    entityId: row.entityId,
    assetId: row.assetId,
    summary: row.summary,
    payload,
    retentionRegime: row.retentionRegime,
    retainUntil: row.retainUntil,
    prevHash: row.prevHash,
    eventHash: row.eventHash,
    createdAt: row.createdAt,
  };
}
