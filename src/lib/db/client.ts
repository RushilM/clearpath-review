import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

// ============================================================================
// ClearPath Review — Singleton @libsql/client + Drizzle ORM + Auto-DDL Bootstrap
// Works identically with local file:./data/clearpath.db (zero setup) and Turso.
// ============================================================================

export const DEFAULT_DATABASE_URL = 'file:./data/clearpath.db';

export type AppDb = LibSQLDatabase<typeof schema>;
export type AppTx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
export type DbOrTx = AppDb | AppTx;

function ensureLocalDirForUrl(url: string): void {
  if (!url.startsWith('file:')) {
    return;
  }
  // Never attempt to create local directories on Vercel's read-only serverless FS.
  if (Boolean(process.env.VERCEL)) {
    return;
  }
  const filePath = url.slice('file:'.length).split('?')[0];
  if (!filePath || filePath === ':memory:') {
    return;
  }
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(process.cwd(), filePath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function createDbConnection(options?: {
  url?: string;
  authToken?: string;
}): { client: Client; db: AppDb; url: string } {
  const envUrl =
    process.env.DATABASE_URL?.trim() ||
    process.env.TURSO_DATABASE_URL?.trim();
  const url =
    options?.url ?? (envUrl && envUrl.length > 0 ? envUrl : DEFAULT_DATABASE_URL);
  const envToken =
    process.env.DATABASE_AUTH_TOKEN?.trim() ||
    process.env.TURSO_AUTH_TOKEN?.trim();
  const authToken = options?.authToken ?? (envToken && envToken.length > 0 ? envToken : undefined);

  ensureLocalDirForUrl(url);

  const client = createClient({
    url,
    authToken: authToken && authToken.trim().length > 0 ? authToken : undefined,
  });

  const db = drizzle(client, { schema });
  return { client, db, url };
}

interface GlobalDbCache {
  client: Client;
  db: AppDb;
  url: string;
}

const globalForDb = globalThis as unknown as {
  __clearpathDb?: GlobalDbCache;
};

function getSingleton(): GlobalDbCache {
  if (!globalForDb.__clearpathDb) {
    globalForDb.__clearpathDb = createDbConnection();
  }
  return globalForDb.__clearpathDb;
}

export const libsqlClient: Client = getSingleton().client;
export const db: AppDb = getSingleton().db;
export const databaseUrl: string = getSingleton().url;

// ----------------------------------------------------------------------------
// Idempotent DDL Bootstrap (All 12 Tables + Indexes)
// ----------------------------------------------------------------------------

const SCHEMA_DDL_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS rate_card_entries (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    product TEXT NOT NULL,
    product_name TEXT NOT NULL,
    min_apr REAL,
    max_apr REAL,
    base_rate REAL,
    intro_apr REAL,
    intro_months INTEGER,
    origination_fee_min_pct REAL,
    origination_fee_max_pct REAL,
    annual_fee REAL,
    rep_loan_amount REAL,
    rep_term_months INTEGER,
    rep_monthly_payment REAL,
    rep_example_text TEXT NOT NULL,
    promo_expires_at TEXT,
    effective_at TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT NOT NULL DEFAULT 'Compliance Team',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rate_card_ws_product ON rate_card_entries (workspace_id, product)`,

  `CREATE TABLE IF NOT EXISTS disclosure_snippets (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    product TEXT NOT NULL,
    channel TEXT NOT NULL,
    statutory_basis TEXT NOT NULL,
    body TEXT NOT NULL,
    required_tokens_json TEXT NOT NULL DEFAULT '[]',
    is_locked INTEGER NOT NULL DEFAULT 1,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_disclosures_ws_product ON disclosure_snippets (workspace_id, product)`,

  `CREATE TABLE IF NOT EXISTS affiliate_partners (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    domain TEXT NOT NULL,
    partner_type TEXT NOT NULL,
    comp_model TEXT NOT NULL,
    monitored_url TEXT NOT NULL,
    portal_token TEXT NOT NULL,
    contact_email TEXT NOT NULL,
    risk_rating TEXT NOT NULL,
    compliance_score INTEGER NOT NULL DEFAULT 100,
    active_drift_count INTEGER NOT NULL DEFAULT 0,
    has_cloaking_flag INTEGER NOT NULL DEFAULT 0,
    last_scanned_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_affiliate_ws_portal_token ON affiliate_partners (workspace_id, portal_token)`,
  `CREATE INDEX IF NOT EXISTS idx_affiliate_ws_slug ON affiliate_partners (workspace_id, slug)`,

  `CREATE TABLE IF NOT EXISTS reviewers (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    title TEXT NOT NULL,
    role TEXT NOT NULL,
    email TEXT NOT NULL,
    is_ooo INTEGER NOT NULL DEFAULT 0,
    max_capacity INTEGER NOT NULL DEFAULT 6,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,

  `CREATE TABLE IF NOT EXISTS rules (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    domain TEXT NOT NULL,
    products_json TEXT NOT NULL DEFAULT '["ALL"]',
    channels_json TEXT NOT NULL DEFAULT '["ALL"]',
    severity TEXT NOT NULL,
    statutory_citation TEXT NOT NULL,
    description TEXT NOT NULL,
    detection_type TEXT NOT NULL,
    detector_config_json TEXT NOT NULL DEFAULT '{}',
    suggested_fix_template TEXT,
    recommended_disclosure_id TEXT,
    is_system INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rules_ws_active ON rules (workspace_id, is_active)`,

  `CREATE TABLE IF NOT EXISTS assets (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    asset_code TEXT NOT NULL,
    title TEXT NOT NULL,
    product TEXT NOT NULL,
    channel TEXT NOT NULL,
    content_format TEXT NOT NULL DEFAULT 'PLAIN_TEXT',
    status TEXT NOT NULL DEFAULT 'IN_REVIEW',
    risk_score INTEGER NOT NULL DEFAULT 0,
    risk_tier TEXT NOT NULL DEFAULT 'TIER_1_ANALYST',
    affiliate_partner_id TEXT,
    assigned_to TEXT,
    current_version_id TEXT,
    approved_version_id TEXT,
    clean_pass_badge TEXT,
    sla_due_at TEXT,
    sla_paused_at TEXT,
    expires_at TEXT,
    submitted_at TEXT NOT NULL,
    approved_at TEXT,
    approved_by TEXT,
    first_pass_approved INTEGER NOT NULL DEFAULT 0,
    revision_count INTEGER NOT NULL DEFAULT 0,
    qa_audit_sample INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assets_ws_status ON assets (workspace_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_ws_tier ON assets (workspace_id, risk_tier)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_ws_product ON assets (workspace_id, product)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_ws_partner ON assets (workspace_id, affiliate_partner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_assets_ws_assigned ON assets (workspace_id, assigned_to)`,

  `CREATE TABLE IF NOT EXISTS asset_versions (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    raw_content TEXT NOT NULL,
    canonical_text TEXT NOT NULL,
    content_format TEXT NOT NULL DEFAULT 'PLAIN_TEXT',
    content_sha256 TEXT NOT NULL,
    extracted_claims_json TEXT NOT NULL DEFAULT '{}',
    engine_mode TEXT NOT NULL DEFAULT 'DETERMINISTIC_ONLY',
    risk_score INTEGER NOT NULL DEFAULT 0,
    risk_tier TEXT NOT NULL DEFAULT 'TIER_1_ANALYST',
    rate_card_snapshot_json TEXT,
    delta_summary_json TEXT,
    security_telemetry_json TEXT,
    submitted_by TEXT NOT NULL DEFAULT 'Marketing Team',
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_asset_versions_ws_asset_ver ON asset_versions (workspace_id, asset_id, version_number)`,
  `CREATE INDEX IF NOT EXISTS idx_asset_versions_ws_asset ON asset_versions (workspace_id, asset_id)`,

  `CREATE TABLE IF NOT EXISTS findings (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    asset_version_id TEXT NOT NULL,
    rule_id TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'DETERMINISTIC',
    severity TEXT NOT NULL,
    title TEXT NOT NULL,
    explanation TEXT NOT NULL,
    statutory_citation TEXT NOT NULL,
    exact_quote TEXT,
    span_start INTEGER,
    span_end INTEGER,
    suggested_rewrite TEXT,
    recommended_disclosure_id TEXT,
    quarantined_payload TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN',
    dismiss_rationale_code TEXT,
    dismiss_rationale_note TEXT,
    dismissed_by TEXT,
    dismissed_by_role TEXT,
    dismissed_at TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_findings_ws_ver_rule ON findings (workspace_id, asset_version_id, rule_id)`,
  `CREATE INDEX IF NOT EXISTS idx_findings_ws_asset ON findings (workspace_id, asset_id)`,
  `CREATE INDEX IF NOT EXISTS idx_findings_ws_version ON findings (workspace_id, asset_version_id)`,
  `CREATE INDEX IF NOT EXISTS idx_findings_ws_rule ON findings (workspace_id, rule_id)`,

  `CREATE TABLE IF NOT EXISTS comments (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    asset_version_id TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL,
    body TEXT NOT NULL,
    span_start INTEGER,
    span_end INTEGER,
    quoted_text TEXT,
    is_resolved INTEGER NOT NULL DEFAULT 0,
    resolved_by TEXT,
    resolved_at TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_comments_ws_asset ON comments (workspace_id, asset_id)`,

  `CREATE TABLE IF NOT EXISTS drift_events (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    asset_id TEXT NOT NULL,
    affiliate_partner_id TEXT,
    drift_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'CRITICAL',
    status TEXT NOT NULL DEFAULT 'OPEN',
    summary TEXT NOT NULL,
    baseline_snapshot TEXT NOT NULL,
    observed_snapshot TEXT NOT NULL,
    diff_details_json TEXT NOT NULL DEFAULT '{}',
    cloaking_payload TEXT,
    remediation_notice_body TEXT,
    remediation_sent_at TEXT,
    remediation_sent_by TEXT,
    detected_at TEXT NOT NULL,
    resolved_at TEXT,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_drift_ws_asset ON drift_events (workspace_id, asset_id)`,
  `CREATE INDEX IF NOT EXISTS idx_drift_ws_partner ON drift_events (workspace_id, affiliate_partner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_drift_ws_status ON drift_events (workspace_id, status)`,

  `CREATE TABLE IF NOT EXISTS audit_events (
    workspace_id TEXT NOT NULL DEFAULT 'default',
    id TEXT NOT NULL,
    seq_no INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    asset_id TEXT,
    summary TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    retention_regime TEXT NOT NULL DEFAULT 'REG_N_24M_REG_Z_2Y_REG_B_25M',
    retain_until TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    event_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, id)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_ws_seq ON audit_events (workspace_id, seq_no)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_ws_asset ON audit_events (workspace_id, asset_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_ws_event_type ON audit_events (workspace_id, event_type)`,
];

const initializedClients = new WeakMap<Client, Promise<void>>();

/**
 * Idempotently bootstraps all 12 tables and indexes on local SQLite or remote Turso.
 * Safe to invoke concurrently; runs once per @libsql/client instance.
 */
export async function ensureDbSchema(
  clientOverride?: Client,
  urlOverride?: string,
): Promise<void> {
  const client = clientOverride ?? libsqlClient;
  const effectiveUrl = urlOverride ?? databaseUrl;

  const existing = initializedClients.get(client);
  if (existing) {
    return existing;
  }

  const initPromise = (async () => {
    if (Boolean(process.env.VERCEL) && effectiveUrl.startsWith('file:')) {
      throw new Error(
        'Production database misconfiguration: DATABASE_URL is using local SQLite (file:) on Vercel\'s read-only filesystem. Configure Turso DATABASE_URL / TURSO_DATABASE_URL (libsql://...) and DATABASE_AUTH_TOKEN / TURSO_AUTH_TOKEN in Vercel environment variables.',
      );
    }

    if (effectiveUrl.startsWith('file:') && !effectiveUrl.includes(':memory:')) {
      try {
        await client.execute('PRAGMA journal_mode = WAL');
        await client.execute('PRAGMA busy_timeout = 5000');
      } catch {
        // Non-fatal on environments that disallow WAL PRAGMA
      }
    }

    await client.batch(
      SCHEMA_DDL_STATEMENTS.map((sql) => ({ sql, args: [] })),
      'write',
    );
  })();

  initializedClients.set(client, initPromise);

  try {
    await initPromise;
  } catch (err) {
    initializedClients.delete(client);
    throw err;
  }
}

export { schema };
