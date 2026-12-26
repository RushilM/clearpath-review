import { z } from 'zod';
import type { RuleRow } from '@/lib/db/schema';
import {
  ActorRole,
  Channel,
  DetectionType,
  Product,
  RuleDomain,
  Severity,
} from '@/lib/domain/enums';
import type { RuleDTO } from '@/lib/domain/types';
import { safeJsonParse } from '@/lib/utils';

export const WRITE_ROLES = new Set<ActorRole>([
  ActorRole.COMPLIANCE_REVIEWER,
  ActorRole.LEGAL_APPROVER,
  ActorRole.SYSTEM,
]);

export const RateCardPatchSchema = z.object({
  minApr: z.number().min(0).max(99.99).nullable().optional(),
  maxApr: z.number().min(0).max(99.99).nullable().optional(),
  baseRate: z.number().min(0).max(99.99).nullable().optional(),
  introApr: z.number().min(0).max(99.99).nullable().optional(),
  introMonths: z.number().int().min(0).max(120).nullable().optional(),
  originationFeeMinPct: z.number().min(0).max(50).nullable().optional(),
  originationFeeMaxPct: z.number().min(0).max(50).nullable().optional(),
  annualFee: z.number().min(0).max(10000).nullable().optional(),
  repLoanAmount: z.number().min(100).max(10000000).nullable().optional(),
  repTermMonths: z.number().int().min(1).max(480).nullable().optional(),
  repMonthlyPayment: z.number().min(0).max(1000000).nullable().optional(),
  repExampleText: z.string().trim().min(1).optional(),
  promoExpiresAt: z.string().nullable().optional(),
});

export function mapRuleRowToDTO(row: RuleRow): RuleDTO {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain as RuleDomain,
    products: safeJsonParse<Array<Product | 'ALL'>>(row.productsJson, ['ALL']),
    channels: safeJsonParse<Array<Channel | 'ALL'>>(row.channelsJson, ['ALL']),
    severity: row.severity as Severity,
    statutoryCitation: row.statutoryCitation,
    description: row.description,
    detectionType: row.detectionType as DetectionType,
    detectorConfig: safeJsonParse<Record<string, unknown>>(
      row.detectorConfigJson,
      {},
    ),
    suggestedFixTemplate: row.suggestedFixTemplate ?? null,
    recommendedDisclosureId: row.recommendedDisclosureId ?? null,
    isSystem: Boolean(row.isSystem),
    isActive: Boolean(row.isActive),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
