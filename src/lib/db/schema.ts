import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// ============================================================================
// ClearPath Review — 12 Drizzle SQLite / Turso (libSQL) Tables
// Every domain table is tenant-scoped via workspace_id with composite PK
// (workspace_id, id) so simultaneous evaluators never collide.
// ============================================================================

// 1. workspaces
export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
});

// 2. rate_card_entries
export const rateCardEntries = sqliteTable(
  'rate_card_entries',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    product: text('product').notNull(),
    productName: text('product_name').notNull(),
    minApr: real('min_apr'),
    maxApr: real('max_apr'),
    baseRate: real('base_rate'),
    introApr: real('intro_apr'),
    introMonths: integer('intro_months'),
    originationFeeMinPct: real('origination_fee_min_pct'),
    originationFeeMaxPct: real('origination_fee_max_pct'),
    annualFee: real('annual_fee'),
    repLoanAmount: real('rep_loan_amount'),
    repTermMonths: integer('rep_term_months'),
    repMonthlyPayment: real('rep_monthly_payment'),
    repExampleText: text('rep_example_text').notNull(),
    promoExpiresAt: text('promo_expires_at'),
    effectiveAt: text('effective_at').notNull(),
    version: integer('version').notNull().default(1),
    updatedBy: text('updated_by').notNull().default('Compliance Team'),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('idx_rate_card_ws_product').on(t.workspaceId, t.product),
  ],
);

// 3. disclosure_snippets
export const disclosureSnippets = sqliteTable(
  'disclosure_snippets',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    title: text('title').notNull(),
    product: text('product').notNull(),
    channel: text('channel').notNull(),
    statutoryBasis: text('statutory_basis').notNull(),
    body: text('body').notNull(),
    requiredTokensJson: text('required_tokens_json').notNull().default('[]'),
    isLocked: integer('is_locked', { mode: 'boolean' }).notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('idx_disclosures_ws_product').on(t.workspaceId, t.product),
  ],
);

// 4. affiliate_partners
export const affiliatePartners = sqliteTable(
  'affiliate_partners',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    domain: text('domain').notNull(),
    partnerType: text('partner_type').notNull(),
    compModel: text('comp_model').notNull(),
    monitoredUrl: text('monitored_url').notNull(),
    portalToken: text('portal_token').notNull(),
    contactEmail: text('contact_email').notNull(),
    riskRating: text('risk_rating').notNull(),
    complianceScore: integer('compliance_score').notNull().default(100),
    activeDriftCount: integer('active_drift_count').notNull().default(0),
    hasCloakingFlag: integer('has_cloaking_flag', { mode: 'boolean' })
      .notNull()
      .default(false),
    lastScannedAt: text('last_scanned_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    uniqueIndex('uq_affiliate_ws_portal_token').on(t.workspaceId, t.portalToken),
    index('idx_affiliate_ws_slug').on(t.workspaceId, t.slug),
  ],
);

// 5. reviewers
export const reviewers = sqliteTable(
  'reviewers',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    name: text('name').notNull(),
    title: text('title').notNull(),
    role: text('role').notNull(),
    email: text('email').notNull(),
    isOoo: integer('is_ooo', { mode: 'boolean' }).notNull().default(false),
    maxCapacity: integer('max_capacity').notNull().default(6),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.id] })],
);

// 6. rules
export const rules = sqliteTable(
  'rules',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    name: text('name').notNull(),
    domain: text('domain').notNull(),
    productsJson: text('products_json').notNull().default('["ALL"]'),
    channelsJson: text('channels_json').notNull().default('["ALL"]'),
    severity: text('severity').notNull(),
    statutoryCitation: text('statutory_citation').notNull(),
    description: text('description').notNull(),
    detectionType: text('detection_type').notNull(),
    detectorConfigJson: text('detector_config_json').notNull().default('{}'),
    suggestedFixTemplate: text('suggested_fix_template'),
    recommendedDisclosureId: text('recommended_disclosure_id'),
    isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(true),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('idx_rules_ws_active').on(t.workspaceId, t.isActive),
  ],
);

// 7. assets
export const assets = sqliteTable(
  'assets',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    assetCode: text('asset_code').notNull(),
    title: text('title').notNull(),
    product: text('product').notNull(),
    channel: text('channel').notNull(),
    contentFormat: text('content_format').notNull().default('PLAIN_TEXT'),
    status: text('status').notNull().default('IN_REVIEW'),
    riskScore: integer('risk_score').notNull().default(0),
    riskTier: text('risk_tier').notNull().default('TIER_1_ANALYST'),
    affiliatePartnerId: text('affiliate_partner_id'),
    assignedTo: text('assigned_to'),
    currentVersionId: text('current_version_id'),
    approvedVersionId: text('approved_version_id'),
    cleanPassBadge: text('clean_pass_badge'),
    slaDueAt: text('sla_due_at'),
    slaPausedAt: text('sla_paused_at'),
    expiresAt: text('expires_at'),
    submittedAt: text('submitted_at').notNull(),
    approvedAt: text('approved_at'),
    approvedBy: text('approved_by'),
    firstPassApproved: integer('first_pass_approved', { mode: 'boolean' })
      .notNull()
      .default(false),
    revisionCount: integer('revision_count').notNull().default(0),
    qaAuditSample: integer('qa_audit_sample', { mode: 'boolean' })
      .notNull()
      .default(false),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('idx_assets_ws_status').on(t.workspaceId, t.status),
    index('idx_assets_ws_tier').on(t.workspaceId, t.riskTier),
    index('idx_assets_ws_product').on(t.workspaceId, t.product),
    index('idx_assets_ws_partner').on(t.workspaceId, t.affiliatePartnerId),
    index('idx_assets_ws_assigned').on(t.workspaceId, t.assignedTo),
  ],
);

// 8. asset_versions (strictly immutable once written)
export const assetVersions = sqliteTable(
  'asset_versions',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    assetId: text('asset_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    rawContent: text('raw_content').notNull(),
    canonicalText: text('canonical_text').notNull(),
    contentFormat: text('content_format').notNull().default('PLAIN_TEXT'),
    contentSha256: text('content_sha256').notNull(),
    extractedClaimsJson: text('extracted_claims_json').notNull().default('{}'),
    engineMode: text('engine_mode').notNull().default('DETERMINISTIC_ONLY'),
    riskScore: integer('risk_score').notNull().default(0),
    riskTier: text('risk_tier').notNull().default('TIER_1_ANALYST'),
    rateCardSnapshotJson: text('rate_card_snapshot_json'),
    deltaSummaryJson: text('delta_summary_json'),
    securityTelemetryJson: text('security_telemetry_json'),
    submittedBy: text('submitted_by').notNull().default('Marketing Team'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    uniqueIndex('uq_asset_versions_ws_asset_ver').on(
      t.workspaceId,
      t.assetId,
      t.versionNumber,
    ),
    index('idx_asset_versions_ws_asset').on(t.workspaceId, t.assetId),
  ],
);

// 9. findings (max 1 deduplicated finding per (workspace_id, asset_version_id, rule_id))
export const findings = sqliteTable(
  'findings',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    assetId: text('asset_id').notNull(),
    assetVersionId: text('asset_version_id').notNull(),
    ruleId: text('rule_id').notNull(),
    source: text('source').notNull().default('DETERMINISTIC'),
    severity: text('severity').notNull(),
    title: text('title').notNull(),
    explanation: text('explanation').notNull(),
    statutoryCitation: text('statutory_citation').notNull(),
    exactQuote: text('exact_quote'),
    spanStart: integer('span_start'),
    spanEnd: integer('span_end'),
    suggestedRewrite: text('suggested_rewrite'),
    recommendedDisclosureId: text('recommended_disclosure_id'),
    quarantinedPayload: text('quarantined_payload'),
    status: text('status').notNull().default('OPEN'),
    dismissRationaleCode: text('dismiss_rationale_code'),
    dismissRationaleNote: text('dismiss_rationale_note'),
    dismissedBy: text('dismissed_by'),
    dismissedByRole: text('dismissed_by_role'),
    dismissedAt: text('dismissed_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    uniqueIndex('uq_findings_ws_ver_rule').on(
      t.workspaceId,
      t.assetVersionId,
      t.ruleId,
    ),
    index('idx_findings_ws_asset').on(t.workspaceId, t.assetId),
    index('idx_findings_ws_version').on(t.workspaceId, t.assetVersionId),
    index('idx_findings_ws_rule').on(t.workspaceId, t.ruleId),
  ],
);

// 10. comments
export const comments = sqliteTable(
  'comments',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    assetId: text('asset_id').notNull(),
    assetVersionId: text('asset_version_id').notNull(),
    authorName: text('author_name').notNull(),
    authorRole: text('author_role').notNull(),
    body: text('body').notNull(),
    spanStart: integer('span_start'),
    spanEnd: integer('span_end'),
    quotedText: text('quoted_text'),
    isResolved: integer('is_resolved', { mode: 'boolean' })
      .notNull()
      .default(false),
    resolvedBy: text('resolved_by'),
    resolvedAt: text('resolved_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('idx_comments_ws_asset').on(t.workspaceId, t.assetId),
  ],
);

// 11. drift_events
export const driftEvents = sqliteTable(
  'drift_events',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    assetId: text('asset_id').notNull(),
    affiliatePartnerId: text('affiliate_partner_id'),
    driftType: text('drift_type').notNull(),
    severity: text('severity').notNull().default('CRITICAL'),
    status: text('status').notNull().default('OPEN'),
    summary: text('summary').notNull(),
    baselineSnapshot: text('baseline_snapshot').notNull(),
    observedSnapshot: text('observed_snapshot').notNull(),
    diffDetailsJson: text('diff_details_json').notNull().default('{}'),
    cloakingPayload: text('cloaking_payload'),
    remediationNoticeBody: text('remediation_notice_body'),
    remediationSentAt: text('remediation_sent_at'),
    remediationSentBy: text('remediation_sent_by'),
    detectedAt: text('detected_at').notNull(),
    resolvedAt: text('resolved_at'),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('idx_drift_ws_asset').on(t.workspaceId, t.assetId),
    index('idx_drift_ws_partner').on(t.workspaceId, t.affiliatePartnerId),
    index('idx_drift_ws_status').on(t.workspaceId, t.status),
  ],
);

// 12. audit_events (append-only SHA-256 hash-chained ledger; 25-mo retention floor)
export const auditEvents = sqliteTable(
  'audit_events',
  {
    workspaceId: text('workspace_id').notNull().default('default'),
    id: text('id').notNull(),
    seqNo: integer('seq_no').notNull(),
    eventType: text('event_type').notNull(),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    assetId: text('asset_id'),
    summary: text('summary').notNull(),
    payloadJson: text('payload_json').notNull().default('{}'),
    retentionRegime: text('retention_regime')
      .notNull()
      .default('REG_N_24M_REG_Z_2Y_REG_B_25M'),
    retainUntil: text('retain_until').notNull(),
    prevHash: text('prev_hash').notNull(),
    eventHash: text('event_hash').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    uniqueIndex('uq_audit_ws_seq').on(t.workspaceId, t.seqNo),
    index('idx_audit_ws_asset').on(t.workspaceId, t.assetId),
    index('idx_audit_ws_event_type').on(t.workspaceId, t.eventType),
  ],
);

// Inferred Row & Insert Types
export type WorkspaceRow = typeof workspaces.$inferSelect;
export type NewWorkspaceRow = typeof workspaces.$inferInsert;

export type RateCardEntryRow = typeof rateCardEntries.$inferSelect;
export type NewRateCardEntryRow = typeof rateCardEntries.$inferInsert;

export type DisclosureSnippetRow = typeof disclosureSnippets.$inferSelect;
export type NewDisclosureSnippetRow = typeof disclosureSnippets.$inferInsert;

export type AffiliatePartnerRow = typeof affiliatePartners.$inferSelect;
export type NewAffiliatePartnerRow = typeof affiliatePartners.$inferInsert;

export type ReviewerRow = typeof reviewers.$inferSelect;
export type NewReviewerRow = typeof reviewers.$inferInsert;

export type RuleRow = typeof rules.$inferSelect;
export type NewRuleRow = typeof rules.$inferInsert;

export type AssetRow = typeof assets.$inferSelect;
export type NewAssetRow = typeof assets.$inferInsert;

export type AssetVersionRow = typeof assetVersions.$inferSelect;
export type NewAssetVersionRow = typeof assetVersions.$inferInsert;

export type FindingRow = typeof findings.$inferSelect;
export type NewFindingRow = typeof findings.$inferInsert;

export type CommentRow = typeof comments.$inferSelect;
export type NewCommentRow = typeof comments.$inferInsert;

export type DriftEventRow = typeof driftEvents.$inferSelect;
export type NewDriftEventRow = typeof driftEvents.$inferInsert;

export type AuditEventRow = typeof auditEvents.$inferSelect;
export type NewAuditEventRow = typeof auditEvents.$inferInsert;
