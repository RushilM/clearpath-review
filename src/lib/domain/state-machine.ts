import {
  ActorRole,
  AssetStatus,
  DismissRationaleCode,
  Product,
  RiskTier,
  Severity,
} from './enums';

// ============================================================================
// ClearPath Review — Workflow State Machine, SLA Lookup & Override Friction Gate
// ============================================================================

export const NON_WAIVABLE_RULE_IDS = ['SEC-CLOAK-01', 'ECOA-FHA-01'] as const;
export type NonWaivableRuleId = (typeof NON_WAIVABLE_RULE_IDS)[number];

export function isNonWaivableRule(ruleId: string): boolean {
  return (NON_WAIVABLE_RULE_IDS as readonly string[]).includes(ruleId);
}

// ----------------------------------------------------------------------------
// 1. Role-Based Asset Transition Matrix
// ----------------------------------------------------------------------------

export type TransitionMatrix = Record<
  AssetStatus,
  Partial<Record<AssetStatus, readonly ActorRole[]>>
>;

export const ALLOWED_TRANSITIONS: TransitionMatrix = {
  DRAFT: {
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
      ActorRole.SYSTEM,
    ],
  },
  IN_REVIEW: {
    APPROVED: [
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.SYSTEM,
    ],
    CHANGES_REQUESTED: [
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    ESCALATED_LEGAL: [
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
      ActorRole.SYSTEM,
    ],
    REJECTED: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
  },
  CHANGES_REQUESTED: {
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
      ActorRole.SYSTEM,
    ],
    ESCALATED_LEGAL: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
    REJECTED: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
    ],
  },
  ESCALATED_LEGAL: {
    APPROVED: [ActorRole.LEGAL_APPROVER],
    CHANGES_REQUESTED: [
      ActorRole.LEGAL_APPROVER,
      ActorRole.COMPLIANCE_REVIEWER,
    ],
    REJECTED: [ActorRole.LEGAL_APPROVER],
  },
  APPROVED: {
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
      ActorRole.SYSTEM,
    ],
    EXPIRING_SOON: [
      ActorRole.SYSTEM,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    STALE_RATE_DRIFT: [
      ActorRole.SYSTEM,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    EXPIRED: [
      ActorRole.SYSTEM,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
    ],
  },
  EXPIRING_SOON: {
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    APPROVED: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
    STALE_RATE_DRIFT: [
      ActorRole.SYSTEM,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    EXPIRED: [
      ActorRole.SYSTEM,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
    ],
  },
  STALE_RATE_DRIFT: {
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
      ActorRole.SYSTEM,
    ],
    CHANGES_REQUESTED: [
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    ESCALATED_LEGAL: [
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    APPROVED: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
    REJECTED: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
  },
  EXPIRED: {
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
      ActorRole.AFFILIATE_OPS,
    ],
    REJECTED: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
  },
  REJECTED: {
    DRAFT: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
    ],
    IN_REVIEW: [
      ActorRole.MARKETER,
      ActorRole.COMPLIANCE_REVIEWER,
      ActorRole.LEGAL_APPROVER,
    ],
  },
};

export interface TransitionValidationInput {
  fromStatus: AssetStatus;
  toStatus: AssetStatus;
  actorRole: ActorRole;
  riskTier: RiskTier;
  openCriticalCount: number;
  hasCriticalOverride?: boolean;
  isBatchApprove?: boolean;
}

export interface TransitionValidationResult {
  allowed: boolean;
  code?: string;
  reason?: string;
  shouldPauseSla: boolean;
  shouldResumeSla: boolean;
  shouldResetSlaToDrift: boolean;
}

export function validateAssetTransition(
  input: TransitionValidationInput,
): TransitionValidationResult {
  const {
    fromStatus,
    toStatus,
    actorRole,
    riskTier,
    openCriticalCount,
    hasCriticalOverride = false,
    isBatchApprove = false,
  } = input;

  const baseClock = {
    shouldPauseSla: toStatus === AssetStatus.CHANGES_REQUESTED,
    shouldResumeSla:
      fromStatus === AssetStatus.CHANGES_REQUESTED &&
      toStatus === AssetStatus.IN_REVIEW,
    shouldResetSlaToDrift: toStatus === AssetStatus.STALE_RATE_DRIFT,
  };

  if (fromStatus === toStatus) {
    return {
      allowed: false,
      code: 'SAME_STATUS',
      reason: `Asset is already in status ${fromStatus}.`,
      ...baseClock,
    };
  }

  const allowedRoles = ALLOWED_TRANSITIONS[fromStatus]?.[toStatus];
  if (!allowedRoles) {
    return {
      allowed: false,
      code: 'INVALID_TRANSITION',
      reason: `Transition from ${fromStatus} to ${toStatus} is not permitted.`,
      ...baseClock,
    };
  }

  if (!allowedRoles.includes(actorRole)) {
    return {
      allowed: false,
      code: 'ROLE_FORBIDDEN',
      reason: `Role ${actorRole} is not permitted to transition asset from ${fromStatus} to ${toStatus}.`,
      ...baseClock,
    };
  }

  if (toStatus === AssetStatus.APPROVED) {
    if (isBatchApprove && riskTier !== RiskTier.TIER_0_FAST_TRACK) {
      return {
        allowed: false,
        code: 'BATCH_APPROVE_TIER0_ONLY',
        reason: 'Batch Fast-Track approval is restricted exclusively to Tier-0 assets.',
        ...baseClock,
      };
    }

    if (openCriticalCount > 0) {
      return {
        allowed: false,
        code: 'OPEN_CRITICAL_FINDINGS',
        reason: `Cannot approve while ${openCriticalCount} CRITICAL finding(s) remain open. Remediate copy or complete Legal Override first.`,
        ...baseClock,
      };
    }

    const requiresLegalApprover =
      fromStatus === AssetStatus.ESCALATED_LEGAL ||
      riskTier === RiskTier.TIER_2_LEGAL ||
      hasCriticalOverride;

    if (requiresLegalApprover && actorRole !== ActorRole.LEGAL_APPROVER) {
      return {
        allowed: false,
        code: 'LEGAL_APPROVAL_REQUIRED',
        reason:
          'Tier-2 Legal Escalation assets and assets with Critical overrides can only be approved by a Legal Approver.',
        ...baseClock,
      };
    }
  }

  return {
    allowed: true,
    ...baseClock,
  };
}

export function getAvailableTransitions(
  fromStatus: AssetStatus,
  actorRole: ActorRole,
  context: {
    riskTier: RiskTier;
    openCriticalCount: number;
    hasCriticalOverride?: boolean;
  },
): AssetStatus[] {
  const candidates = Object.keys(
    ALLOWED_TRANSITIONS[fromStatus] ?? {},
  ) as AssetStatus[];

  return candidates.filter(
    (toStatus) =>
      validateAssetTransition({
        fromStatus,
        toStatus,
        actorRole,
        riskTier: context.riskTier,
        openCriticalCount: context.openCriticalCount,
        hasCriticalOverride: context.hasCriticalOverride,
      }).allowed,
  );
}

// ----------------------------------------------------------------------------
// 2. SLA Target Lookup
// ----------------------------------------------------------------------------

export const SLA_TARGET_HOURS = {
  TIER_0_DEFAULT: 4,
  TIER_0_MORTGAGE: 8,
  TIER_1_ANALYST: 24,
  TIER_2_LEGAL: 48,
  STALE_RATE_DRIFT: 4,
} as const;

export function getSlaTargetHours(params: {
  riskTier: RiskTier;
  product?: Product;
  status?: AssetStatus;
}): number {
  if (params.status === AssetStatus.STALE_RATE_DRIFT) {
    return SLA_TARGET_HOURS.STALE_RATE_DRIFT;
  }

  switch (params.riskTier) {
    case RiskTier.TIER_0_FAST_TRACK:
      return params.product === Product.MORTGAGE_PREQUAL
        ? SLA_TARGET_HOURS.TIER_0_MORTGAGE
        : SLA_TARGET_HOURS.TIER_0_DEFAULT;
    case RiskTier.TIER_1_ANALYST:
      return SLA_TARGET_HOURS.TIER_1_ANALYST;
    case RiskTier.TIER_2_LEGAL:
      return SLA_TARGET_HOURS.TIER_2_LEGAL;
  }
}

export function computeSlaDueAt(
  params: {
    riskTier: RiskTier;
    product?: Product;
    status?: AssetStatus;
  },
  fromDate: Date = new Date(),
): Date {
  const hours = getSlaTargetHours(params);
  return new Date(fromDate.getTime() + hours * 60 * 60 * 1000);
}

// ----------------------------------------------------------------------------
// 3. Override Friction Gate Validator
// ----------------------------------------------------------------------------

export interface OverrideFrictionPolicy {
  nonWaivable: boolean;
  requiredRoles: readonly ActorRole[];
  minNoteLength: number;
  forbiddenRationaleCodes: readonly DismissRationaleCode[];
  allowedRationaleCodes: readonly DismissRationaleCode[];
  summary: string;
}

const ALL_DISMISS_CODES: readonly DismissRationaleCode[] = [
  DismissRationaleCode.FALSE_POSITIVE_CONTEXT,
  DismissRationaleCode.DISCLOSURE_PROVIDED_ADJACENT,
  DismissRationaleCode.PRODUCT_FEATURE_EXEMPT,
  DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
  DismissRationaleCode.SUPERSEDED_BY_NEW_VERSION,
];

export function getOverrideFrictionPolicy(
  ruleId: string,
  severity: Severity,
): OverrideFrictionPolicy {
  if (isNonWaivableRule(ruleId)) {
    return {
      nonWaivable: true,
      requiredRoles: [ActorRole.LEGAL_APPROVER],
      minNoteLength: 40,
      forbiddenRationaleCodes: [
        DismissRationaleCode.RISK_ACCEPTED_LEGAL_COUNSEL,
      ],
      allowedRationaleCodes: [DismissRationaleCode.FALSE_POSITIVE_CONTEXT],
      summary: `${ruleId} is a non-waivable statutory/security hard-stop. Legal Approver role required, RISK_ACCEPTED_LEGAL_COUNSEL is forbidden, and dismissal requires FALSE_POSITIVE_CONTEXT with a minimum 40-character justification.`,
    };
  }

  if (severity === Severity.CRITICAL) {
    return {
      nonWaivable: false,
      requiredRoles: [ActorRole.LEGAL_APPROVER],
      minNoteLength: 25,
      forbiddenRationaleCodes: [],
      allowedRationaleCodes: ALL_DISMISS_CODES,
      summary:
        'CRITICAL findings require Legal Approver role, a rationale code, and a minimum 25-character written justification.',
    };
  }

  if (severity === Severity.HIGH) {
    return {
      nonWaivable: false,
      requiredRoles: [
        ActorRole.COMPLIANCE_REVIEWER,
        ActorRole.LEGAL_APPROVER,
      ],
      minNoteLength: 15,
      forbiddenRationaleCodes: [],
      allowedRationaleCodes: ALL_DISMISS_CODES,
      summary:
        'HIGH findings require Compliance or Legal role, a rationale code, and a minimum 15-character justification.',
    };
  }

  return {
    nonWaivable: false,
    requiredRoles: [ActorRole.COMPLIANCE_REVIEWER, ActorRole.LEGAL_APPROVER],
    minNoteLength: 0,
    forbiddenRationaleCodes: [],
    allowedRationaleCodes: ALL_DISMISS_CODES,
    summary:
      'MEDIUM and ADVISORY findings can be dismissed by Compliance or Legal with a rationale code.',
  };
}

export interface FindingDismissalInput {
  ruleId: string;
  severity: Severity;
  actorRole: ActorRole;
  rationaleCode: DismissRationaleCode;
  rationaleNote: string;
}

export interface FindingDismissalValidationResult {
  valid: boolean;
  code?:
    | 'ROLE_FORBIDDEN'
    | 'NON_WAIVABLE_RISK_ACCEPTANCE_FORBIDDEN'
    | 'RATIONALE_CODE_NOT_ALLOWED'
    | 'RATIONALE_NOTE_TOO_SHORT';
  reason?: string;
  policy: OverrideFrictionPolicy;
}

export function validateFindingDismissal(
  input: FindingDismissalInput,
): FindingDismissalValidationResult {
  const policy = getOverrideFrictionPolicy(input.ruleId, input.severity);
  const trimmedNote = input.rationaleNote.trim();

  if (!policy.requiredRoles.includes(input.actorRole)) {
    return {
      valid: false,
      code: 'ROLE_FORBIDDEN',
      reason:
        policy.requiredRoles.length === 1 &&
        policy.requiredRoles[0] === ActorRole.LEGAL_APPROVER
          ? `Dismissing ${input.ruleId} (${input.severity}) requires the LEGAL_APPROVER role.`
          : `Role ${input.actorRole} is not permitted to dismiss compliance findings.`,
      policy,
    };
  }

  if (policy.forbiddenRationaleCodes.includes(input.rationaleCode)) {
    return {
      valid: false,
      code: 'NON_WAIVABLE_RISK_ACCEPTANCE_FORBIDDEN',
      reason: `Rule ${input.ruleId} forbids ${input.rationaleCode}. Only FALSE_POSITIVE_CONTEXT (with >= ${policy.minNoteLength} chars) or copy remediation is permitted.`,
      policy,
    };
  }

  if (!policy.allowedRationaleCodes.includes(input.rationaleCode)) {
    return {
      valid: false,
      code: 'RATIONALE_CODE_NOT_ALLOWED',
      reason: `Rule ${input.ruleId} requires rationale code ${policy.allowedRationaleCodes.join(' or ')}.`,
      policy,
    };
  }

  if (trimmedNote.length < policy.minNoteLength) {
    return {
      valid: false,
      code: 'RATIONALE_NOTE_TOO_SHORT',
      reason: `Written justification must be at least ${policy.minNoteLength} characters for ${input.ruleId} (${input.severity}); received ${trimmedNote.length}.`,
      policy,
    };
  }

  return {
    valid: true,
    policy,
  };
}
