import * as React from 'react';
import {
  ASSET_STATUS_LABELS,
  CHANNEL_LABELS,
  PRODUCT_LABELS,
  RISK_TIER_LABELS,
  SEVERITY_LABELS,
  type AssetStatus,
  type Channel,
  type Product,
  type RiskTier,
  type Severity,
} from '@/lib/domain/enums';
import { cn } from '@/lib/utils';

export type BadgeTone =
  | 'neutral'
  | 'slate'
  | 'rose'
  | 'amber'
  | 'emerald'
  | 'blue'
  | 'outline';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: 'xs' | 'sm' | 'md';
  mono?: boolean;
  dot?: boolean;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0]',
  slate: 'bg-[#F1F5F9] text-[#0F172A] border-[#CBD5E1]',
  rose: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  amber: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  emerald: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
  blue: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
  outline: 'bg-white text-[#475569] border-[#E2E8F0]',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[#64748B]',
  slate: 'bg-[#0F172A]',
  rose: 'bg-[#DC2626]',
  amber: 'bg-[#D97706]',
  emerald: 'bg-[#059669]',
  blue: 'bg-[#2563EB]',
  outline: 'bg-[#94A3B8]',
};

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md', string> = {
  xs: 'h-[18px] px-1.5 text-[10.5px] leading-none gap-1',
  sm: 'h-[22px] px-2 text-[11px] leading-none gap-1.5',
  md: 'h-6 px-2.5 text-xs leading-none gap-1.5',
};

export function Badge({
  className,
  tone = 'neutral',
  size = 'sm',
  mono = false,
  dot = false,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center font-medium border rounded-full whitespace-nowrap tabular-nums',
        TONE_CLASSES[tone],
        SIZE_CLASSES[size],
        mono && 'font-mono tracking-tight',
        className,
      )}
      {...props}
    >
      {dot && (
        <span
          className={cn('h-1.5 w-1.5 rounded-full shrink-0', DOT_CLASSES[tone])}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}

// ============================================================================
// Domain-Specific Semantic Badges
// ============================================================================

export function getSeverityTone(severity: Severity): BadgeTone {
  switch (severity) {
    case 'CRITICAL':
      return 'rose';
    case 'HIGH':
      return 'amber';
    case 'MEDIUM':
      return 'blue';
    case 'ADVISORY':
      return 'neutral';
  }
}

export function SeverityBadge({
  severity,
  size = 'sm',
  className,
}: {
  severity: Severity;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  return (
    <Badge
      tone={getSeverityTone(severity)}
      size={size}
      dot
      className={cn('uppercase tracking-wider font-semibold', className)}
    >
      {SEVERITY_LABELS[severity]}
    </Badge>
  );
}

export function getAssetStatusTone(status: AssetStatus): BadgeTone {
  switch (status) {
    case 'APPROVED':
      return 'emerald';
    case 'STALE_RATE_DRIFT':
    case 'EXPIRED':
    case 'REJECTED':
    case 'ESCALATED_LEGAL':
      return 'rose';
    case 'CHANGES_REQUESTED':
    case 'EXPIRING_SOON':
      return 'amber';
    case 'IN_REVIEW':
      return 'blue';
    case 'DRAFT':
    default:
      return 'neutral';
  }
}

export function StatusBadge({
  status,
  size = 'sm',
  className,
}: {
  status: AssetStatus;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  return (
    <Badge
      tone={getAssetStatusTone(status)}
      size={size}
      dot
      className={className}
    >
      {ASSET_STATUS_LABELS[status]}
    </Badge>
  );
}

export function getRiskTierTone(tier: RiskTier): BadgeTone {
  switch (tier) {
    case 'TIER_2_LEGAL':
      return 'rose';
    case 'TIER_1_ANALYST':
      return 'amber';
    case 'TIER_0_FAST_TRACK':
      return 'emerald';
  }
}

export function RiskTierBadge({
  tier,
  compact = false,
  size = 'sm',
  className,
}: {
  tier: RiskTier;
  compact?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  const compactLabel: Record<RiskTier, string> = {
    TIER_0_FAST_TRACK: 'Tier 0',
    TIER_1_ANALYST: 'Tier 1',
    TIER_2_LEGAL: 'Tier 2 · Legal',
  };

  return (
    <Badge
      tone={getRiskTierTone(tier)}
      size={size}
      dot
      className={className}
    >
      {compact ? compactLabel[tier] : RISK_TIER_LABELS[tier]}
    </Badge>
  );
}

export function ProductBadge({
  product,
  size = 'xs',
  className,
}: {
  product: Product | 'ALL';
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  return (
    <Badge tone="outline" size={size} className={className}>
      {product === 'ALL' ? 'All Products' : PRODUCT_LABELS[product]}
    </Badge>
  );
}

export function ChannelBadge({
  channel,
  size = 'xs',
  className,
}: {
  channel: Channel | 'ALL';
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  return (
    <Badge tone="neutral" size={size} className={className}>
      {channel === 'ALL' ? 'All Channels' : CHANNEL_LABELS[channel]}
    </Badge>
  );
}
