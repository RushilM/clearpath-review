import { z } from 'zod';

// ============================================================================
// ClearPath Review — Canonical Domain Enums (UPPER_SNAKE_CASE)
// Single source of truth for DB storage, engine rules, API DTOs, and UI labels.
// ============================================================================

export const PRODUCT_VALUES = [
  'PERSONAL_LOAN',
  'CREDIT_CARD',
  'MORTGAGE_PREQUAL',
] as const;
export const Product = {
  PERSONAL_LOAN: 'PERSONAL_LOAN',
  CREDIT_CARD: 'CREDIT_CARD',
  MORTGAGE_PREQUAL: 'MORTGAGE_PREQUAL',
} as const;
export type Product = (typeof PRODUCT_VALUES)[number];
export const ProductSchema = z.enum(PRODUCT_VALUES);
export const PRODUCT_LABELS: Record<Product, string> = {
  PERSONAL_LOAN: 'Personal Loans',
  CREDIT_CARD: 'Credit Cards',
  MORTGAGE_PREQUAL: 'Mortgage Prequal',
};

export const CHANNEL_VALUES = [
  'OWNED_WEB',
  'PAID_SEARCH',
  'PAID_SOCIAL',
  'EMAIL',
  'SMS',
  'AFFILIATE_PAGE',
] as const;
export const Channel = {
  OWNED_WEB: 'OWNED_WEB',
  PAID_SEARCH: 'PAID_SEARCH',
  PAID_SOCIAL: 'PAID_SOCIAL',
  EMAIL: 'EMAIL',
  SMS: 'SMS',
  AFFILIATE_PAGE: 'AFFILIATE_PAGE',
} as const;
export type Channel = (typeof CHANNEL_VALUES)[number];
export const ChannelSchema = z.enum(CHANNEL_VALUES);
export const CHANNEL_LABELS: Record<Channel, string> = {
  OWNED_WEB: 'Owned Web',
  PAID_SEARCH: 'Paid Search',
  PAID_SOCIAL: 'Paid Social',
  EMAIL: 'Email',
  SMS: 'SMS',
  AFFILIATE_PAGE: 'Affiliate Page',
};

export const CONTENT_FORMAT_VALUES = [
  'PLAIN_TEXT',
  'HTML',
  'STRUCTURED_AD',
] as const;
export const ContentFormat = {
  PLAIN_TEXT: 'PLAIN_TEXT',
  HTML: 'HTML',
  STRUCTURED_AD: 'STRUCTURED_AD',
} as const;
export type ContentFormat = (typeof CONTENT_FORMAT_VALUES)[number];
export const ContentFormatSchema = z.enum(CONTENT_FORMAT_VALUES);
export const CONTENT_FORMAT_LABELS: Record<ContentFormat, string> = {
  PLAIN_TEXT: 'Plain Text',
  HTML: 'HTML Markup',
  STRUCTURED_AD: 'Structured Ad',
};

export const ENGINE_MODE_VALUES = [
  'HYBRID_OAUTH',
  'HYBRID_SERVER',
  'DETERMINISTIC_ONLY',
  'DETERMINISTIC_FALLBACK',
] as const;
export const EngineMode = {
  HYBRID_OAUTH: 'HYBRID_OAUTH',
  HYBRID_SERVER: 'HYBRID_SERVER',
  DETERMINISTIC_ONLY: 'DETERMINISTIC_ONLY',
  DETERMINISTIC_FALLBACK: 'DETERMINISTIC_FALLBACK',
} as const;
export type EngineMode = (typeof ENGINE_MODE_VALUES)[number];
export const EngineModeSchema = z.enum(ENGINE_MODE_VALUES);
export const ENGINE_MODE_LABELS: Record<EngineMode, string> = {
  HYBRID_OAUTH: 'Hybrid AI · OpenRouter OAuth',
  HYBRID_SERVER: 'Hybrid AI · Demo',
  DETERMINISTIC_ONLY: 'Deterministic <50ms',
  DETERMINISTIC_FALLBACK: 'Deterministic Lockdown',
};

export const ASSET_STATUS_VALUES = [
  'DRAFT',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'ESCALATED_LEGAL',
  'APPROVED',
  'EXPIRING_SOON',
  'STALE_RATE_DRIFT',
  'EXPIRED',
  'REJECTED',
] as const;
export const AssetStatus = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  CHANGES_REQUESTED: 'CHANGES_REQUESTED',
  ESCALATED_LEGAL: 'ESCALATED_LEGAL',
  APPROVED: 'APPROVED',
  EXPIRING_SOON: 'EXPIRING_SOON',
  STALE_RATE_DRIFT: 'STALE_RATE_DRIFT',
  EXPIRED: 'EXPIRED',
  REJECTED: 'REJECTED',
} as const;
export type AssetStatus = (typeof ASSET_STATUS_VALUES)[number];
export const AssetStatusSchema = z.enum(ASSET_STATUS_VALUES);
export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In Review',
  CHANGES_REQUESTED: 'Changes Requested',
  ESCALATED_LEGAL: 'Escalated to Legal',
  APPROVED: 'Approved',
  EXPIRING_SOON: 'Expiring Soon',
  STALE_RATE_DRIFT: 'Stale Rate Drift',
  EXPIRED: 'Expired',
  REJECTED: 'Rejected',
};

export const RISK_TIER_VALUES = [
  'TIER_0_FAST_TRACK',
  'TIER_1_ANALYST',
  'TIER_2_LEGAL',
] as const;
export const RiskTier = {
  TIER_0_FAST_TRACK: 'TIER_0_FAST_TRACK',
  TIER_1_ANALYST: 'TIER_1_ANALYST',
  TIER_2_LEGAL: 'TIER_2_LEGAL',
} as const;
export type RiskTier = (typeof RISK_TIER_VALUES)[number];
export const RiskTierSchema = z.enum(RISK_TIER_VALUES);
export const RISK_TIER_LABELS: Record<RiskTier, string> = {
  TIER_0_FAST_TRACK: 'Tier 0 · Fast-Track Ready',
  TIER_1_ANALYST: 'Tier 1 · Analyst Review',
  TIER_2_LEGAL: 'Tier 2 · Legal Escalation',
};

export const SEVERITY_VALUES = [
  'CRITICAL',
  'HIGH',
  'MEDIUM',
  'ADVISORY',
] as const;
export const Severity = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  ADVISORY: 'ADVISORY',
} as const;
export type Severity = (typeof SEVERITY_VALUES)[number];
export const SeveritySchema = z.enum(SEVERITY_VALUES);
export const SEVERITY_LABELS: Record<Severity, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  ADVISORY: 'Advisory',
};
export const SEVERITY_RANK: Record<Severity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  ADVISORY: 1,
};

export const ACTOR_ROLE_VALUES = [
  'MARKETER',
  'COMPLIANCE_REVIEWER',
  'LEGAL_APPROVER',
  'AFFILIATE_OPS',
  'SYSTEM',
] as const;
export const ActorRole = {
  MARKETER: 'MARKETER',
  COMPLIANCE_REVIEWER: 'COMPLIANCE_REVIEWER',
  LEGAL_APPROVER: 'LEGAL_APPROVER',
  AFFILIATE_OPS: 'AFFILIATE_OPS',
  SYSTEM: 'SYSTEM',
} as const;
export type ActorRole = (typeof ACTOR_ROLE_VALUES)[number];
export const ActorRoleSchema = z.enum(ACTOR_ROLE_VALUES);
export const ACTOR_ROLE_LABELS: Record<ActorRole, string> = {
  MARKETER: 'Marketer',
  COMPLIANCE_REVIEWER: 'Compliance',
  LEGAL_APPROVER: 'Legal',
  AFFILIATE_OPS: 'Affiliate Ops',
  SYSTEM: 'System',
};

export const DISMISS_RATIONALE_CODE_VALUES = [
  'FALSE_POSITIVE_CONTEXT',
  'DISCLOSURE_PROVIDED_ADJACENT',
  'PRODUCT_FEATURE_EXEMPT',
  'RISK_ACCEPTED_LEGAL_COUNSEL',
  'SUPERSEDED_BY_NEW_VERSION',
] as const;
export const DismissRationaleCode = {
  FALSE_POSITIVE_CONTEXT: 'FALSE_POSITIVE_CONTEXT',
  DISCLOSURE_PROVIDED_ADJACENT: 'DISCLOSURE_PROVIDED_ADJACENT',
  PRODUCT_FEATURE_EXEMPT: 'PRODUCT_FEATURE_EXEMPT',
  RISK_ACCEPTED_LEGAL_COUNSEL: 'RISK_ACCEPTED_LEGAL_COUNSEL',
  SUPERSEDED_BY_NEW_VERSION: 'SUPERSEDED_BY_NEW_VERSION',
} as const;
export type DismissRationaleCode = (typeof DISMISS_RATIONALE_CODE_VALUES)[number];
export const DismissRationaleCodeSchema = z.enum(DISMISS_RATIONALE_CODE_VALUES);
export const DISMISS_RATIONALE_LABELS: Record<DismissRationaleCode, string> = {
  FALSE_POSITIVE_CONTEXT: 'False Positive (Verified Context)',
  DISCLOSURE_PROVIDED_ADJACENT: 'Disclosure Provided Directly Adjacent',
  PRODUCT_FEATURE_EXEMPT: 'Product / Regulatory Exemption Applies',
  RISK_ACCEPTED_LEGAL_COUNSEL: 'Risk Accepted by Legal Counsel',
  SUPERSEDED_BY_NEW_VERSION: 'Superseded by Remediated Copy',
};

export const DRIFT_TYPE_VALUES = [
  'RATE_CARD_CHANGE',
  'LIVE_URL_MUTATION',
  'DISCLOSURE_REMOVED',
  'PROMO_EXPIRED',
  'CLOAKED_MARKUP',
] as const;
export const DriftType = {
  RATE_CARD_CHANGE: 'RATE_CARD_CHANGE',
  LIVE_URL_MUTATION: 'LIVE_URL_MUTATION',
  DISCLOSURE_REMOVED: 'DISCLOSURE_REMOVED',
  PROMO_EXPIRED: 'PROMO_EXPIRED',
  CLOAKED_MARKUP: 'CLOAKED_MARKUP',
} as const;
export type DriftType = (typeof DRIFT_TYPE_VALUES)[number];
export const DriftTypeSchema = z.enum(DRIFT_TYPE_VALUES);
export const DRIFT_TYPE_LABELS: Record<DriftType, string> = {
  RATE_CARD_CHANGE: 'Stale Rate Card Drift',
  LIVE_URL_MUTATION: 'Live Page Mutation',
  DISCLOSURE_REMOVED: 'Disclosure Removed',
  PROMO_EXPIRED: 'Promotional Offer Expired',
  CLOAKED_MARKUP: 'Cloaked / Adversarial Markup',
};

export const DRIFT_STATUS_VALUES = [
  'OPEN',
  'REMEDIATION_SENT',
  'RESOLVED',
  'DISMISSED',
] as const;
export const DriftStatus = {
  OPEN: 'OPEN',
  REMEDIATION_SENT: 'REMEDIATION_SENT',
  RESOLVED: 'RESOLVED',
  DISMISSED: 'DISMISSED',
} as const;
export type DriftStatus = (typeof DRIFT_STATUS_VALUES)[number];
export const DriftStatusSchema = z.enum(DRIFT_STATUS_VALUES);
export const DRIFT_STATUS_LABELS: Record<DriftStatus, string> = {
  OPEN: 'Open Drift',
  REMEDIATION_SENT: 'Remediation Sent',
  RESOLVED: 'Resolved',
  DISMISSED: 'Dismissed',
};

export const AUDIT_EVENT_TYPE_VALUES = [
  'ASSET_CREATED',
  'ASSET_VERSION_SUBMITTED',
  'ASSET_ANALYZED',
  'ASSET_TRANSITIONED',
  'ASSET_APPROVED',
  'ASSET_BATCH_APPROVED',
  'ASSET_CHANGES_REQUESTED',
  'ASSET_ESCALATED_LEGAL',
  'ASSET_REJECTED',
  'ASSET_EXPIRED',
  'ASSET_MARKED_STALE',
  'FINDING_DISMISSED',
  'COMMENT_ADDED',
  'COMMENT_RESOLVED',
  'RATE_CARD_UPDATED',
  'RATE_CARD_CASCADE_TRIGGERED',
  'RULE_CREATED',
  'RULE_UPDATED',
  'AFFILIATE_RESCANNED',
  'DRIFT_DETECTED',
  'REMEDIATION_NOTICE_SENT',
  'PARTNER_PORTAL_SUBMISSION',
  'REVIEWER_OOO_TOGGLED',
  'REVIEWER_OOO_REROUTED',
  'QUEUE_AUTO_BALANCED',
  'CSV_IMPORT_COMPLETED',
  'EMAIL_INTAKE_PARSED',
  'EXAMINER_PACKET_EXPORTED',
  'DEMO_WORKSPACE_RESET',
  'SYSTEM_SEEDED',
] as const;
export const AuditEventType = {
  ASSET_CREATED: 'ASSET_CREATED',
  ASSET_VERSION_SUBMITTED: 'ASSET_VERSION_SUBMITTED',
  ASSET_ANALYZED: 'ASSET_ANALYZED',
  ASSET_TRANSITIONED: 'ASSET_TRANSITIONED',
  ASSET_APPROVED: 'ASSET_APPROVED',
  ASSET_BATCH_APPROVED: 'ASSET_BATCH_APPROVED',
  ASSET_CHANGES_REQUESTED: 'ASSET_CHANGES_REQUESTED',
  ASSET_ESCALATED_LEGAL: 'ASSET_ESCALATED_LEGAL',
  ASSET_REJECTED: 'ASSET_REJECTED',
  ASSET_EXPIRED: 'ASSET_EXPIRED',
  ASSET_MARKED_STALE: 'ASSET_MARKED_STALE',
  FINDING_DISMISSED: 'FINDING_DISMISSED',
  COMMENT_ADDED: 'COMMENT_ADDED',
  COMMENT_RESOLVED: 'COMMENT_RESOLVED',
  RATE_CARD_UPDATED: 'RATE_CARD_UPDATED',
  RATE_CARD_CASCADE_TRIGGERED: 'RATE_CARD_CASCADE_TRIGGERED',
  RULE_CREATED: 'RULE_CREATED',
  RULE_UPDATED: 'RULE_UPDATED',
  AFFILIATE_RESCANNED: 'AFFILIATE_RESCANNED',
  DRIFT_DETECTED: 'DRIFT_DETECTED',
  REMEDIATION_NOTICE_SENT: 'REMEDIATION_NOTICE_SENT',
  PARTNER_PORTAL_SUBMISSION: 'PARTNER_PORTAL_SUBMISSION',
  REVIEWER_OOO_TOGGLED: 'REVIEWER_OOO_TOGGLED',
  REVIEWER_OOO_REROUTED: 'REVIEWER_OOO_REROUTED',
  QUEUE_AUTO_BALANCED: 'QUEUE_AUTO_BALANCED',
  CSV_IMPORT_COMPLETED: 'CSV_IMPORT_COMPLETED',
  EMAIL_INTAKE_PARSED: 'EMAIL_INTAKE_PARSED',
  EXAMINER_PACKET_EXPORTED: 'EXAMINER_PACKET_EXPORTED',
  DEMO_WORKSPACE_RESET: 'DEMO_WORKSPACE_RESET',
  SYSTEM_SEEDED: 'SYSTEM_SEEDED',
} as const;
export type AuditEventType = (typeof AUDIT_EVENT_TYPE_VALUES)[number];
export const AuditEventTypeSchema = z.enum(AUDIT_EVENT_TYPE_VALUES);
export const AUDIT_EVENT_TYPE_LABELS: Record<AuditEventType, string> = {
  ASSET_CREATED: 'Asset Created',
  ASSET_VERSION_SUBMITTED: 'New Version Submitted',
  ASSET_ANALYZED: 'Compliance Scan Executed',
  ASSET_TRANSITIONED: 'Status Transitioned',
  ASSET_APPROVED: 'Asset Approved',
  ASSET_BATCH_APPROVED: 'Tier-0 Batch Approved',
  ASSET_CHANGES_REQUESTED: 'Changes Requested',
  ASSET_ESCALATED_LEGAL: 'Escalated to Legal',
  ASSET_REJECTED: 'Asset Rejected',
  ASSET_EXPIRED: 'Approval Expired',
  ASSET_MARKED_STALE: 'Flagged Stale Rate Drift',
  FINDING_DISMISSED: 'Finding Dismissed / Overridden',
  COMMENT_ADDED: 'Comment Added',
  COMMENT_RESOLVED: 'Comment Resolved',
  RATE_CARD_UPDATED: 'Rate Card Updated',
  RATE_CARD_CASCADE_TRIGGERED: 'Rate-Card Cascade Executed',
  RULE_CREATED: 'Custom Rule Created',
  RULE_UPDATED: 'Rule Updated',
  AFFILIATE_RESCANNED: 'Affiliate URL Re-Scanned',
  DRIFT_DETECTED: 'Post-Approval Drift Detected',
  REMEDIATION_NOTICE_SENT: 'Partner Remediation Notice Sent',
  PARTNER_PORTAL_SUBMISSION: 'Partner Portal Fix Submitted',
  REVIEWER_OOO_TOGGLED: 'Reviewer OOO Updated',
  REVIEWER_OOO_REROUTED: 'Reviewer OOO Auto-Rerouted',
  QUEUE_AUTO_BALANCED: 'Queue Auto-Balanced',
  CSV_IMPORT_COMPLETED: 'Legacy CSV Tracker Imported',
  EMAIL_INTAKE_PARSED: 'Forwarded Email Parsed',
  EXAMINER_PACKET_EXPORTED: 'Examiner Packet Exported',
  DEMO_WORKSPACE_RESET: 'Demo Workspace Reset',
  SYSTEM_SEEDED: 'Workspace Seeded',
};

export const PARTNER_COMP_MODEL_VALUES = [
  'CPA_FLAT',
  'CPC_STANDARD',
  'REV_SHARE',
  'TIERED_PLACEMENT',
  'EDITORIAL_NON_COMP',
] as const;
export const PartnerCompModel = {
  CPA_FLAT: 'CPA_FLAT',
  CPC_STANDARD: 'CPC_STANDARD',
  REV_SHARE: 'REV_SHARE',
  TIERED_PLACEMENT: 'TIERED_PLACEMENT',
  EDITORIAL_NON_COMP: 'EDITORIAL_NON_COMP',
} as const;
export type PartnerCompModel = (typeof PARTNER_COMP_MODEL_VALUES)[number];
export const PartnerCompModelSchema = z.enum(PARTNER_COMP_MODEL_VALUES);
export const PARTNER_COMP_MODEL_LABELS: Record<PartnerCompModel, string> = {
  CPA_FLAT: 'Flat CPA',
  CPC_STANDARD: 'Standard CPC',
  REV_SHARE: 'Revenue Share',
  TIERED_PLACEMENT: 'Tiered Placement (Pay-to-Rank)',
  EDITORIAL_NON_COMP: 'Editorial (Non-Compensated)',
};

export const PARTNER_RISK_RATING_VALUES = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
] as const;
export const PartnerRiskRating = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type PartnerRiskRating = (typeof PARTNER_RISK_RATING_VALUES)[number];
export const PartnerRiskRatingSchema = z.enum(PARTNER_RISK_RATING_VALUES);
export const PARTNER_RISK_RATING_LABELS: Record<PartnerRiskRating, string> = {
  LOW: 'Low Risk',
  MEDIUM: 'Medium Risk',
  HIGH: 'High Risk',
  CRITICAL: 'Critical Risk',
};

export const RULE_DOMAIN_VALUES = [
  'REG_Z_OPEN_END',
  'REG_Z_CLOSED_END',
  'REG_Z_MORTGAGE',
  'REG_N_MAP',
  'UDAAP',
  'FCRA',
  'ECOA_FAIR_HOUSING',
  'FTC_AFFILIATE_RESPA',
  'MESSAGING_TCPA_CANSPAM',
  'CHANNEL_CONSTRAINTS',
  'RATE_INTEGRITY',
  'SECURITY_CLOAKING',
  'CUSTOM',
] as const;
export const RuleDomain = {
  REG_Z_OPEN_END: 'REG_Z_OPEN_END',
  REG_Z_CLOSED_END: 'REG_Z_CLOSED_END',
  REG_Z_MORTGAGE: 'REG_Z_MORTGAGE',
  REG_N_MAP: 'REG_N_MAP',
  UDAAP: 'UDAAP',
  FCRA: 'FCRA',
  ECOA_FAIR_HOUSING: 'ECOA_FAIR_HOUSING',
  FTC_AFFILIATE_RESPA: 'FTC_AFFILIATE_RESPA',
  MESSAGING_TCPA_CANSPAM: 'MESSAGING_TCPA_CANSPAM',
  CHANNEL_CONSTRAINTS: 'CHANNEL_CONSTRAINTS',
  RATE_INTEGRITY: 'RATE_INTEGRITY',
  SECURITY_CLOAKING: 'SECURITY_CLOAKING',
  CUSTOM: 'CUSTOM',
} as const;
export type RuleDomain = (typeof RULE_DOMAIN_VALUES)[number];
export const RuleDomainSchema = z.enum(RULE_DOMAIN_VALUES);
export const RULE_DOMAIN_LABELS: Record<RuleDomain, string> = {
  REG_Z_OPEN_END: 'Reg Z · Open-End Credit',
  REG_Z_CLOSED_END: 'Reg Z · Closed-End Loans',
  REG_Z_MORTGAGE: 'Reg Z · Mortgage',
  REG_N_MAP: 'Reg N / MAP & SAFE Act',
  UDAAP: 'UDAAP / FTC Act § 5',
  FCRA: 'FCRA Prescreened Offers',
  ECOA_FAIR_HOUSING: 'ECOA / Fair Housing',
  FTC_AFFILIATE_RESPA: 'FTC Endorsement & RESPA § 8',
  MESSAGING_TCPA_CANSPAM: 'TCPA (FCC 26-67) & CAN-SPAM',
  CHANNEL_CONSTRAINTS: 'Channel Truncation & Placement',
  RATE_INTEGRITY: 'Live Rate-Card Integrity',
  SECURITY_CLOAKING: 'Cloaked & Adversarial Markup',
  CUSTOM: 'Custom ClearPath Policy',
};

export const DETECTION_TYPE_VALUES = [
  'REGEX_HEURISTIC',
  'RATE_CARD_DIFF',
  'CHANNEL_LIMIT',
  'DOM_SANITIZER',
  'METADATA_GUARD',
  'CUSTOM_PATTERN',
  'HYBRID_LLM',
] as const;
export const DetectionType = {
  REGEX_HEURISTIC: 'REGEX_HEURISTIC',
  RATE_CARD_DIFF: 'RATE_CARD_DIFF',
  CHANNEL_LIMIT: 'CHANNEL_LIMIT',
  DOM_SANITIZER: 'DOM_SANITIZER',
  METADATA_GUARD: 'METADATA_GUARD',
  CUSTOM_PATTERN: 'CUSTOM_PATTERN',
  HYBRID_LLM: 'HYBRID_LLM',
} as const;
export type DetectionType = (typeof DETECTION_TYPE_VALUES)[number];
export const DetectionTypeSchema = z.enum(DETECTION_TYPE_VALUES);
export const DETECTION_TYPE_LABELS: Record<DetectionType, string> = {
  REGEX_HEURISTIC: 'Deterministic Policy Rule',
  RATE_CARD_DIFF: 'Live Rate-Card Verification',
  CHANNEL_LIMIT: 'Channel Constraint Check',
  DOM_SANITIZER: 'Dual-Channel HTML Sanitizer',
  METADATA_GUARD: 'Metadata Guardrail',
  CUSTOM_PATTERN: 'Custom Rule Pattern',
  HYBRID_LLM: 'Grounded Hybrid AI',
};

export const FINDING_SOURCE_VALUES = [
  'DETERMINISTIC',
  'HYBRID_LLM',
  'DOM_SANITIZER',
  'RATE_CARD_ENGINE',
  'CUSTOM_RULE',
] as const;
export const FindingSource = {
  DETERMINISTIC: 'DETERMINISTIC',
  HYBRID_LLM: 'HYBRID_LLM',
  DOM_SANITIZER: 'DOM_SANITIZER',
  RATE_CARD_ENGINE: 'RATE_CARD_ENGINE',
  CUSTOM_RULE: 'CUSTOM_RULE',
} as const;
export type FindingSource = (typeof FINDING_SOURCE_VALUES)[number];
export const FindingSourceSchema = z.enum(FINDING_SOURCE_VALUES);
export const FINDING_SOURCE_LABELS: Record<FindingSource, string> = {
  DETERMINISTIC: 'Deterministic',
  HYBRID_LLM: 'Hybrid AI',
  DOM_SANITIZER: 'HTML Sanitizer',
  RATE_CARD_ENGINE: 'Live Rate Card',
  CUSTOM_RULE: 'Custom Rule',
};

export const FINDING_STATUS_VALUES = [
  'OPEN',
  'RESOLVED',
  'DISMISSED',
] as const;
export const FindingStatus = {
  OPEN: 'OPEN',
  RESOLVED: 'RESOLVED',
  DISMISSED: 'DISMISSED',
} as const;
export type FindingStatus = (typeof FINDING_STATUS_VALUES)[number];
export const FindingStatusSchema = z.enum(FINDING_STATUS_VALUES);
export const FINDING_STATUS_LABELS: Record<FindingStatus, string> = {
  OPEN: 'Open',
  RESOLVED: 'Resolved',
  DISMISSED: 'Dismissed',
};

export const RETENTION_REGIME_DEFAULT = 'REG_N_24M_REG_Z_2Y_REG_B_25M' as const;
export const RETENTION_MONTHS_DEFAULT = 25 as const;

export const CLEARPATH_ENTITY = {
  legalName: 'ClearPath Financial, LLC',
  nmlsId: '194820',
  nmlsLabel: 'NMLS #194820',
  nmlsUrl: 'https://www.nmlsconsumeraccess.org',
  retentionCitation:
    '12 CFR § 1014.5 (24-mo Reg N) · 12 CFR § 1026.25 (2-yr Reg Z) · 12 CFR § 1002.12 (25-mo Reg B)',
} as const;
