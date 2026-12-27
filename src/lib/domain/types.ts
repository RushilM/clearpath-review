import { z } from 'zod';
import {
  ActorRoleSchema,
  AssetStatusSchema,
  ChannelSchema,
  ContentFormatSchema,
  DismissRationaleCodeSchema,
  FindingSourceSchema,
  FindingStatusSchema,
  ProductSchema,
  RuleDomainSchema,
  SeveritySchema,
  type ActorRole,
  type AssetStatus,
  type AuditEventType,
  type Channel,
  type ContentFormat,
  type DetectionType,
  type DriftStatus,
  type DriftType,
  type EngineMode,
  type PartnerCompModel,
  type PartnerRiskRating,
  type Product,
  type RiskTier,
  type RuleDomain,
  type Severity,
} from './enums';

// ============================================================================
// ClearPath Review — Shared Domain Interfaces & Zod Schemas
// ============================================================================

export const ChannelFieldsSchema = z
  .object({
    // Paid Search
    headline: z.string().optional(),
    headline2: z.string().optional(),
    headline3: z.string().optional(),
    description: z.string().optional(),
    description2: z.string().optional(),
    displayUrl: z.string().optional(),

    // Paid Social
    specialAdCategory: z.boolean().optional(),
    platform: z.enum(['META', 'TIKTOK', 'LINKEDIN', 'X', 'OTHER']).optional(),
    audienceTargetingNotes: z.string().optional(),

    // Email
    subject: z.string().optional(),
    preheader: z.string().optional(),
    senderName: z.string().optional(),
    hasPhysicalAddress: z.boolean().optional(),
    hasUnsubscribeLink: z.boolean().optional(),

    // SMS
    sendTimeLocal: z.string().optional(),
    sendHourLocal: z.number().min(0).max(23).optional(),
    timezone: z.string().optional(),
    optOutKeyword: z.string().optional(),

    // Affiliate / Web
    monitoredUrl: z.string().optional(),
    placementType: z.string().optional(),
    disclosurePosition: z
      .enum(['ABOVE_FOLD', 'INLINE', 'FOOTER', 'HIDDEN', 'NONE'])
      .optional(),
  })
  .passthrough();

export type ChannelFields = z.infer<typeof ChannelFieldsSchema>;

export const ChecklistAttestationSchema = z.object({
  ratesVerified: z.boolean().optional(),
  disclosuresVerified: z.boolean().optional(),
  attestedBy: z.string().optional(),
  attestedAt: z.string().optional(),
});

export const AssetMetadataSchema = z
  .object({
    submissionType: z
      .enum(['INTERNAL', 'AFFILIATE', 'CSV_IMPORT', 'EMAIL_FORWARD'])
      .optional(),
    campaignName: z.string().optional(),
    targetLaunchDate: z.string().nullable().optional(),
    offerExpiresAt: z.string().nullable().optional(),
    submittedBy: z.string().optional(),
    submitterEmail: z.string().optional(),
    sourceUrl: z.string().nullable().optional(),
    disclosureIdsUsed: z.array(z.string()).optional(),
    qaAuditSample: z.boolean().optional(),
    qaSampleHash: z.number().optional(),
    channelFields: ChannelFieldsSchema.optional(),
    checklistAttestations: ChecklistAttestationSchema.optional(),
    notes: z.string().optional(),
    importBatchId: z.string().optional(),
    emailRawSubject: z.string().optional(),
    emailSender: z.string().optional(),
  })
  .passthrough();

export type AssetMetadata = z.infer<typeof AssetMetadataSchema>;

export const ExtractedClaimsSchema = z.object({
  aprs: z.array(z.number()).default([]),
  interestRates: z.array(z.number()).default([]),
  introApr: z.number().nullable().optional(),
  introMonths: z.number().nullable().optional(),
  originationFeeRange: z
    .object({
      minPct: z.number(),
      maxPct: z.number(),
    })
    .nullable()
    .optional(),
  annualFee: z.number().nullable().optional(),
  monthlyPayments: z.array(z.number()).default([]),
  loanAmounts: z.array(z.number()).default([]),
  termMonths: z.array(z.number()).default([]),
  promoOfferClaims: z.array(z.string()).default([]),
  hasNmlsNumber: z.boolean().default(false),
  hasEqualHousing: z.boolean().default(false),
  hasAprLabel: z.boolean().default(false),
  hasStopOptOut: z.boolean().default(false),
  hasPhysicalAddress: z.boolean().default(false),
  hasUnsubscribe: z.boolean().default(false),
});

export type ExtractedClaims = z.infer<typeof ExtractedClaimsSchema>;

export const MAX_RAW_CONTENT_CHARS = 100_000;
export const MAX_CSV_CHARS = 250_000;
export const MAX_CSV_ROWS = 100;
export const MAX_CUSTOM_PATTERN_CHARS = 200;

export const HiddenArtifactKindSchema = z.enum([
  'HTML_COMMENT',
  'CSS_HIDDEN',
  'TINY_FONT',
  'LOW_CONTRAST',
  'ZERO_WIDTH_UNICODE',
  'UNICODE_TAG_SMUGGLING',
  'UNICODE_CONFUSABLE',
  'SUSPICIOUS_OVERRIDE',
]);

export type HiddenArtifactKind = z.infer<typeof HiddenArtifactKindSchema>;

export const HiddenArtifactSchema = z.object({
  kind: HiddenArtifactKindSchema,
  snippet: z.string(),
  selectorOrLocation: z.string(),
  reason: z.string(),
  isAdversarialOverride: z.boolean(),
});

export type HiddenArtifact = z.infer<typeof HiddenArtifactSchema>;

export const SecurityTelemetrySchema = z.object({
  hiddenArtifactCount: z.number().int().nonnegative(),
  hasCloaking: z.boolean(),
  hasAdversarialOverride: z.boolean(),
  cloakingBlockedTier0: z.boolean(),
  llmInvoked: z.boolean(),
  llmQuotedDrops: z.number().int().nonnegative().default(0),
  llmDurationMs: z.number().nonnegative().optional(),
  engineDurationMs: z.number().nonnegative(),
  degradedFallbackReason: z.string().nullable().optional(),
  hiddenArtifacts: z.array(HiddenArtifactSchema).default([]),
  spotlightNonce: z.string().nullable().optional(),
  deterministicFloorApplied: z.number().min(0).max(100).nullable().optional(),
  visibleExcerpt: z.string().nullable().optional(),
  rawSnippet: z.string().nullable().optional(),
  modelPolicy: z.string().nullable().optional(),
});

export type SecurityTelemetry = z.infer<typeof SecurityTelemetrySchema>;

export const FindingDTOSchema = z.object({
  id: z.string(),
  assetId: z.string().optional(),
  assetVersionId: z.string(),
  ruleId: z.string(),
  ruleName: z.string().optional(),
  ruleDomain: RuleDomainSchema.optional(),
  source: FindingSourceSchema,
  severity: SeveritySchema,
  title: z.string(),
  explanation: z.string(),
  statutoryCitation: z.string(),
  exactQuote: z.string().nullable(),
  spanStart: z.number().int().nullable(),
  spanEnd: z.number().int().nullable(),
  suggestedRewrite: z.string().nullable(),
  recommendedDisclosureId: z.string().nullable().optional(),
  quarantinedPayload: z.string().nullable(),
  status: FindingStatusSchema,
  dismissRationaleCode: DismissRationaleCodeSchema.nullable(),
  dismissRationaleNote: z.string().nullable(),
  dismissedBy: z.string().nullable(),
  dismissedByRole: ActorRoleSchema.nullable(),
  dismissedAt: z.string().nullable(),
  createdAt: z.string(),
});

export type FindingDTO = z.infer<typeof FindingDTOSchema>;

export interface DeltaDiffWordChange {
  value: string;
  added?: boolean;
  removed?: boolean;
}

export interface DeltaDiffParagraph {
  index: number;
  status: 'UNCHANGED' | 'MODIFIED' | 'ADDED' | 'REMOVED';
  verifiedInPrevious: boolean;
  previousText: string;
  currentText: string;
  wordChanges: DeltaDiffWordChange[];
}

export interface DeltaDiffResult {
  fromVersionNumber: number;
  toVersionNumber: number;
  totalParagraphs: number;
  unchangedParagraphs: number;
  changedParagraphs: number;
  addedParagraphs: number;
  removedParagraphs: number;
  percentUnchanged: number;
  summary: string;
  paragraphs: DeltaDiffParagraph[];
}

export interface PrecedentMatchDTO {
  assetId: string;
  assetCode: string;
  title: string;
  product: Product;
  channel: Channel;
  approvedAt: string;
  approvedBy: string | null;
  approvedExcerpt: string;
  fullApprovedCopy: string;
  matchedRulesOrTopics: string[];
  similarityScore: number;
}

export interface RateCardEntryDTO {
  id: string;
  product: Product;
  productName: string;
  minApr: number | null;
  maxApr: number | null;
  baseRate: number | null;
  introApr: number | null;
  introMonths: number | null;
  originationFeeMinPct: number | null;
  originationFeeMaxPct: number | null;
  annualFee: number | null;
  repLoanAmount: number | null;
  repTermMonths: number | null;
  repMonthlyPayment: number | null;
  repExampleText: string;
  promoExpiresAt: string | null;
  effectiveAt: string;
  version: number;
  updatedBy: string;
  updatedAt: string;
  linkedLiveAssetCount?: number;
}

export interface DisclosureSnippetDTO {
  id: string;
  title: string;
  product: Product | 'ALL';
  channel: Channel | 'ALL';
  statutoryBasis: string;
  body: string;
  requiredTokens: string[];
  isLocked: boolean;
  version: number;
  usageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface RuleDTO {
  id: string;
  name: string;
  domain: RuleDomain;
  products: Array<Product | 'ALL'>;
  channels: Array<Channel | 'ALL'>;
  severity: Severity;
  statutoryCitation: string;
  description: string;
  detectionType: DetectionType;
  detectorConfig: Record<string, unknown>;
  suggestedFixTemplate: string | null;
  recommendedDisclosureId: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AffiliatePartnerDTO {
  id: string;
  name: string;
  slug: string;
  domain: string;
  partnerType: string;
  compModel: PartnerCompModel;
  monitoredUrl: string;
  portalToken: string;
  contactEmail: string;
  riskRating: PartnerRiskRating;
  complianceScore: number;
  activeDriftCount: number;
  hasCloakingFlag: boolean;
  lastScannedAt: string | null;
  activePlacementsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DriftEventDTO {
  id: string;
  assetId: string;
  assetCode?: string;
  assetTitle?: string;
  affiliatePartnerId: string | null;
  affiliatePartnerName?: string | null;
  driftType: DriftType;
  severity: Severity;
  status: DriftStatus;
  summary: string;
  baselineSnapshot: string;
  observedSnapshot: string;
  diffDetails: Record<string, unknown>;
  cloakingPayload: string | null;
  remediationNoticeBody: string | null;
  remediationSentAt: string | null;
  remediationSentBy: string | null;
  detectedAt: string;
  resolvedAt: string | null;
}

export interface CommentDTO {
  id: string;
  assetId: string;
  assetVersionId: string;
  authorName: string;
  authorRole: ActorRole;
  body: string;
  spanStart: number | null;
  spanEnd: number | null;
  quotedText: string | null;
  isResolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface AssetVersionDTO {
  id: string;
  assetId: string;
  versionNumber: number;
  rawContent: string;
  canonicalText: string;
  contentFormat: ContentFormat;
  contentSha256: string;
  extractedClaims: ExtractedClaims;
  engineMode: EngineMode;
  riskScore: number;
  riskTier: RiskTier;
  rateCardSnapshot: RateCardEntryDTO | null;
  deltaSummary: DeltaDiffResult | null;
  securityTelemetry: SecurityTelemetry | null;
  submittedBy: string;
  createdAt: string;
}

export interface AssetSummaryDTO {
  id: string;
  assetCode: string;
  title: string;
  product: Product;
  channel: Channel;
  contentFormat: ContentFormat;
  status: AssetStatus;
  riskScore: number;
  riskTier: RiskTier;
  affiliatePartnerId: string | null;
  affiliatePartnerName: string | null;
  assignedTo: string | null;
  assignedReviewerName: string | null;
  currentVersionId: string | null;
  currentVersionNumber: number;
  approvedVersionId: string | null;
  openFindingsCount: number;
  criticalFindingsCount: number;
  highFindingsCount: number;
  topRuleId: string | null;
  topRuleTitle: string | null;
  cleanPassBadge: string | null;
  hasDeltaFromPrevious: boolean;
  slaDueAt: string | null;
  slaPausedAt: string | null;
  slaBreached: boolean;
  expiresAt: string | null;
  submittedAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  firstPassApproved: boolean;
  revisionCount: number;
  qaAuditSample: boolean;
  metadata: AssetMetadata;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEventDTO {
  id: string;
  seqNo: number;
  eventType: AuditEventType;
  actorName: string;
  actorRole: ActorRole;
  entityType: string;
  entityId: string;
  assetId: string | null;
  summary: string;
  payload: Record<string, unknown>;
  retentionRegime: string;
  retainUntil: string;
  prevHash: string;
  eventHash: string;
  createdAt: string;
}

export interface AuditChainVerification {
  valid: boolean;
  totalEvents: number;
  brokenSeqNo?: number;
  expectedHash?: string;
  actualHash?: string;
  firstEventAt?: string | null;
  lastEventAt?: string | null;
  latestEventHash?: string | null;
  retentionRegime: string;
  verifiedAt: string;
}

export interface AssetDetailDTO {
  asset: AssetSummaryDTO;
  versions: AssetVersionDTO[];
  currentVersion: AssetVersionDTO | null;
  findings: FindingDTO[];
  comments: CommentDTO[];
  rateCard: RateCardEntryDTO | null;
  affiliatePartner: AffiliatePartnerDTO | null;
  driftEvents: DriftEventDTO[];
  precedents: PrecedentMatchDTO[];
  deltaDiff: DeltaDiffResult | null;
  auditEvents: AuditEventDTO[];
  disclosures: DisclosureSnippetDTO[];
}

export interface RateCardCascadeAffectedAsset {
  assetId: string;
  assetCode: string;
  title: string;
  channel: Channel;
  currentStatus: AssetStatus;
  affiliatePartnerId: string | null;
  affiliatePartnerName: string | null;
  quotedValue: string;
  expectedValue: string;
  reason: string;
  draftRemediationNotice: string | null;
}

export interface RateCardCascadePreview {
  rateCardId: string;
  product: Product;
  productName: string;
  currentVersion: number;
  nextVersion: number;
  changes: Array<{
    field: string;
    from: string | number | null;
    to: string | number | null;
  }>;
  affectedCount: number;
  ownedAffectedCount: number;
  affiliateAffectedCount: number;
  affectedAssets: RateCardCascadeAffectedAsset[];
}

export interface RateCardCascadeResult extends RateCardCascadePreview {
  updatedRateCard: RateCardEntryDTO;
  flaggedAssetIds: string[];
  createdDriftEventIds: string[];
  auditEventId: string;
  executedAt: string;
}

export interface AnalyticsDTO {
  legacyBaseline: {
    medianTatHours: number;
    avgRevisionRounds: number;
    label: string;
  };
  kpis: {
    medianTatHours: number;
    tatImprovementPct: number;
    slaAttainmentPct: number;
    firstPassApprovalPct: number;
    avgRevisionRounds: number;
    tier0FastTrackPct: number;
    activeQueueCount: number;
    approvedCount: number;
    staleDriftCount: number;
    openDriftAlertsCount: number;
    expiringSoonCount: number;
  };
  violationHotspots: Array<{
    ruleId: string;
    ruleName: string;
    product: Product | 'ALL';
    severity: Severity;
    count: number;
  }>;
  velocityByChannel: Array<{
    channel: Channel;
    label: string;
    totalAssets: number;
    approvedAssets: number;
    medianTatHours: number;
    firstPassPct: number;
  }>;
  velocityByPartner: Array<{
    partnerId: string;
    partnerName: string;
    complianceScore: number;
    activePlacements: number;
    openDrifts: number;
    riskRating: PartnerRiskRating;
  }>;
  computedAt: string;
}

export interface LlmModelOptionDTO {
  id: string;
  label: string;
  tier: 'FREE' | 'FAST' | 'FRONTIER';
  description: string;
}

export interface LlmStatusDTO {
  mode: EngineMode;
  connected: boolean;
  provider: 'OPENROUTER_OAUTH' | 'OPENROUTER_SESSION_KEY' | 'SERVER_DEMO' | 'NONE';
  activeModel: string;
  availableModels: LlmModelOptionDTO[];
  keyLabel?: string | null;
  isFreeTier?: boolean;
  creditLimitRemaining?: number | null;
  serverDemoRemainingThisHour?: number | null;
  degradedReason?: string | null;
  revokeUrl: string;
}

export interface ReviewerDTO {
  id: string;
  name: string;
  title: string;
  role: ActorRole;
  email: string;
  isOoo: boolean;
  maxCapacity: number;
  activeAssignedCount: number;
  utilizationPct: number;
  updatedAt: string;
}

export interface PartnerPortalPlacementDTO {
  assetId: string;
  assetCode: string;
  title: string;
  product: Product;
  status: AssetStatus;
  monitoredUrl: string | null;
  currentVersionNumber: number;
  currentCopy: string;
  openFindings: FindingDTO[];
  openDrifts: DriftEventDTO[];
  requiredDisclosures: DisclosureSnippetDTO[];
  lastScannedAt: string | null;
}

export interface PartnerPortalDTO {
  partner: {
    id: string;
    name: string;
    domain: string;
    compModel: PartnerCompModel;
    complianceScore: number;
    riskRating: PartnerRiskRating;
  };
  portalToken: string;
  placements: PartnerPortalPlacementDTO[];
  activeRateCards: RateCardEntryDTO[];
}

export interface AuditPacketDTO {
  packetVersion: '1.0';
  generatedAt: string;
  workspaceId: string;
  entity: {
    legalName: string;
    nmlsId: string;
    retentionRegime: string;
    retentionCitation: string;
    retentionMonths: number;
  };
  chainVerification: AuditChainVerification;
  rateCards: RateCardEntryDTO[];
  assets: Array<{
    asset: AssetSummaryDTO;
    versions: AssetVersionDTO[];
    findings: FindingDTO[];
    driftEvents: DriftEventDTO[];
  }>;
  auditEvents: AuditEventDTO[];
}

export const CustomRulePatternSchema = z
  .string()
  .trim()
  .min(1, 'Pattern is required.')
  .max(
    MAX_CUSTOM_PATTERN_CHARS,
    `Pattern must not exceed ${MAX_CUSTOM_PATTERN_CHARS} characters.`,
  );

export const CreateAssetRequestSchema = z.object({
  title: z.string().trim().min(1, 'Asset title is required.').max(240),
  product: ProductSchema,
  channel: ChannelSchema,
  contentFormat: ContentFormatSchema.default('PLAIN_TEXT'),
  rawContent: z
    .string()
    .trim()
    .min(1, 'Marketing copy is required.')
    .max(
      MAX_RAW_CONTENT_CHARS,
      `Marketing copy exceeds ${MAX_RAW_CONTENT_CHARS.toLocaleString('en-US')}-character limit.`,
    ),
  affiliatePartnerId: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  actorName: z.string().trim().min(1).default('Alex Rivera'),
  actorRole: ActorRoleSchema.default('MARKETER'),
  metadata: AssetMetadataSchema.optional(),
  channelFields: ChannelFieldsSchema.optional(),
  analysisMode: z.enum(['preflight', 'full']).optional().default('full'),
});

export type CreateAssetRequest = z.infer<typeof CreateAssetRequestSchema>;

export const PartnerSubmitCopySchema = z.object({
  assetId: z.string().trim().min(1, 'assetId is required'),
  updatedCopy: z
    .string()
    .trim()
    .min(1, 'updatedCopy is required')
    .max(
      MAX_RAW_CONTENT_CHARS,
      `Updated copy exceeds ${MAX_RAW_CONTENT_CHARS.toLocaleString('en-US')}-character limit.`,
    ),
  submittedByEmail: z.string().trim().email().optional().or(z.literal('')),
  note: z.string().trim().max(2000).optional(),
});

export const ImportCsvPayloadSchema = z.object({
  csvText: z
    .string()
    .min(1, 'CSV content is required.')
    .max(
      MAX_CSV_CHARS,
      `CSV content exceeds ${MAX_CSV_CHARS.toLocaleString('en-US')}-character limit.`,
    ),
  commit: z.boolean().optional().default(false),
  actorName: z.string().trim().min(1).optional().default('Maya Patel'),
  actorRole: ActorRoleSchema.optional().default('COMPLIANCE_REVIEWER'),
});

export const ParseEmailPayloadSchema = z.object({
  rawEmail: z
    .string()
    .trim()
    .min(1, 'Raw email text is required.')
    .max(
      MAX_RAW_CONTENT_CHARS,
      `Email content exceeds ${MAX_RAW_CONTENT_CHARS.toLocaleString('en-US')}-character limit.`,
    ),
});

export const AnalyzeRequestSchema = z
  .object({
    mode: z.enum(['preflight', 'full']).default('preflight'),
    product: ProductSchema,
    channel: ChannelSchema,
    contentFormat: ContentFormatSchema.default('PLAIN_TEXT'),
    rawContent: z
      .string()
      .max(
        MAX_RAW_CONTENT_CHARS,
        `Content exceeds ${MAX_RAW_CONTENT_CHARS.toLocaleString('en-US')}-character limit.`,
      )
      .default(''),
    title: z.string().max(240).optional(),
    affiliatePartnerId: z.string().nullable().optional(),
    metadata: AssetMetadataSchema.optional(),
    sourceUrl: z.string().trim().max(2048).optional(),
    persistToAssetId: z.string().trim().min(1).max(120).optional(),
  })
  .refine(
    (data) =>
      data.rawContent.trim().length > 0 ||
      Boolean(data.sourceUrl && data.sourceUrl.trim().length > 0),
    {
      message: 'Content or sourceUrl is required',
      path: ['rawContent'],
    },
  );

export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

export interface AnalyzeResultDTO {
  engineMode: EngineMode;
  canonicalText: string;
  contentSha256: string;
  extractedClaims: ExtractedClaims;
  findings: Omit<FindingDTO, 'id' | 'assetVersionId' | 'createdAt'>[];
  riskScore: number;
  riskTier: RiskTier;
  cleanPassBadge: string | null;
  slaTargetHours: number;
  securityTelemetry: SecurityTelemetry;
  rateCardUsed: RateCardEntryDTO | null;
}

export const DismissFindingRequestSchema = z.object({
  actorName: z.string().min(1),
  actorRole: ActorRoleSchema,
  rationaleCode: DismissRationaleCodeSchema,
  rationaleNote: z.string().default(''),
});

export type DismissFindingRequest = z.infer<typeof DismissFindingRequestSchema>;

export const AssetTransitionRequestSchema = z.object({
  toStatus: AssetStatusSchema,
  actorName: z.string().min(1),
  actorRole: ActorRoleSchema,
  note: z.string().optional(),
  checklistAttestations: ChecklistAttestationSchema.optional(),
});

export type AssetTransitionRequest = z.infer<typeof AssetTransitionRequestSchema>;
