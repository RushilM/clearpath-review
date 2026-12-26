'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  Globe,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { cn, formatSlaCountdown } from '@/lib/utils';
import {
  Badge,
  ChannelBadge,
  ProductBadge,
  StatusBadge,
} from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export type QueueBandKey = 'TIER_2' | 'TIER_1' | 'TIER_0';

export interface QueueBandConfig {
  key: QueueBandKey;
  title: string;
  subtitle: string;
  accentBorderClass: string;
  accentDotClass: string;
  headerBgClass: string;
  countBadgeTone: 'rose' | 'amber' | 'emerald';
}

interface QueueTierGroupProps {
  config: QueueBandConfig;
  assets: AssetSummaryDTO[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  focusedAssetId: string | null;
  selectedIds: Set<string>;
  onToggleSelect: (assetId: string) => void;
  onFocusRow: (assetId: string) => void;
  canQuickApprove: boolean;
  quickApprovingId: string | null;
  onQuickApprove: (asset: AssetSummaryDTO) => void;
  rowRefs: React.MutableRefObject<Map<string, HTMLDivElement>>;
}

function getRiskScoreToneClass(score: number): string {
  if (score >= 60) {
    return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
  }
  if (score >= 10) {
    return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  }
  return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
}

function compactCleanPassLabel(badgeText: string): string {
  if (badgeText.includes('1026.24(d)(1)')) {
    return 'No § 1026.24(d)(1) trigger';
  }
  return badgeText.length > 44 ? `${badgeText.slice(0, 42)}…` : badgeText;
}

export function QueueTierGroup({
  config,
  assets,
  collapsed,
  onToggleCollapse,
  focusedAssetId,
  selectedIds,
  onToggleSelect,
  onFocusRow,
  canQuickApprove,
  quickApprovingId,
  onQuickApprove,
  rowRefs,
}: QueueTierGroupProps) {
  const breachedCount = assets.filter((a) => {
    const sla = formatSlaCountdown(a.slaDueAt, { pausedAt: a.slaPausedAt });
    return sla.isBreached && a.status !== 'APPROVED' && a.status !== 'REJECTED';
  }).length;

  return (
    <section
      aria-label={config.title}
      className="border border-[#E2E8F0] rounded-lg overflow-hidden bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)]"
    >
      {/* Collapsible Band Header */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        className={cn(
          'w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left border-l-[3px] transition-colors cursor-pointer',
          config.accentBorderClass,
          config.headerBgClass,
          !collapsed && assets.length > 0 && 'border-b border-b-[#E2E8F0]',
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          {collapsed ? (
            <ChevronRight className="h-4 w-4 text-[#64748B] shrink-0" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#64748B] shrink-0" />
          )}
          <span
            className={cn('h-2 w-2 rounded-full shrink-0', config.accentDotClass)}
            aria-hidden="true"
          />
          <h2 className="text-[13px] font-semibold tracking-tight text-[#0F172A] truncate">
            {config.title}
          </h2>
          <Badge tone={config.countBadgeTone} size="xs" mono>
            {assets.length}
          </Badge>
          {breachedCount > 0 && (
            <Badge tone="rose" size="xs" mono>
              {breachedCount} SLA BREACHED
            </Badge>
          )}
        </div>
        <span className="hidden md:inline text-[11.5px] text-[#64748B] truncate">
          {config.subtitle}
        </span>
      </button>

      {/* Band Rows */}
      {!collapsed && (
        <div>
          {assets.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-[#64748B] bg-white">
              No items in {config.title.toLowerCase()} matching current filters.
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {assets.map((asset) => {
                const isFocused = focusedAssetId === asset.id;
                const isSelected = selectedIds.has(asset.id);
                const sla = formatSlaCountdown(asset.slaDueAt, {
                  pausedAt: asset.slaPausedAt,
                });
                const isTier0FastTrackEligible =
                  asset.riskTier === 'TIER_0_FAST_TRACK' &&
                  asset.status === 'IN_REVIEW' &&
                  asset.openFindingsCount === 0;
                const isDelta =
                  asset.currentVersionNumber > 1 || asset.hasDeltaFromPrevious;

                return (
                  <div
                    key={asset.id}
                    ref={(el) => {
                      if (el) {
                        rowRefs.current.set(asset.id, el);
                      } else {
                        rowRefs.current.delete(asset.id);
                      }
                    }}
                    onClick={() => onFocusRow(asset.id)}
                    role="row"
                    aria-selected={isSelected}
                    className={cn(
                      'group min-h-[48px] px-3 py-2 flex flex-wrap lg:flex-nowrap items-center gap-2.5 lg:gap-3 transition-colors',
                      isFocused
                        ? 'bg-[#EFF6FF]/60 ring-1 ring-inset ring-[#2563EB]/40'
                        : isSelected
                          ? 'bg-[#F8FAFC]'
                          : 'bg-white hover:bg-[#F8FAFC]',
                    )}
                  >
                    {/* Checkbox (x) */}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label={`Select ${asset.assetCode} ${asset.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onFocusRow(asset.id);
                        onToggleSelect(asset.id);
                      }}
                      className={cn(
                        'h-4 w-4 rounded-[4px] border inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                        isSelected
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-white border-[#CBD5E1] hover:border-[#64748B]',
                      )}
                    >
                      {isSelected && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </button>

                    {/* Primary Column: Code, Title, Version Delta, Clean Pass, Product/Channel */}
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] font-medium text-[#64748B] tabular-nums shrink-0">
                          {asset.assetCode}
                        </span>
                        <Link
                          href={`/assets/${encodeURIComponent(asset.id)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-[13px] font-medium text-[#0F172A] hover:text-[#2563EB] transition-colors truncate"
                        >
                          {asset.title}
                        </Link>

                        {isDelta && (
                          <Badge
                            tone="blue"
                            size="xs"
                            mono
                            title={`Version ${asset.currentVersionNumber} resubmission — Delta Diff ready`}
                          >
                            <GitCompareArrows
                              className="h-2.5 w-2.5"
                              aria-hidden="true"
                            />
                            v{asset.currentVersionNumber} Δ
                          </Badge>
                        )}

                        {asset.cleanPassBadge && (
                          <Badge
                            tone="emerald"
                            size="xs"
                            title={asset.cleanPassBadge}
                            className="font-medium"
                          >
                            <CheckCircle2
                              className="h-2.5 w-2.5"
                              aria-hidden="true"
                            />
                            {compactCleanPassLabel(asset.cleanPassBadge)}
                          </Badge>
                        )}

                        {asset.status !== 'IN_REVIEW' && (
                          <StatusBadge status={asset.status} size="xs" />
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
                        <ProductBadge product={asset.product} size="xs" />
                        <ChannelBadge channel={asset.channel} size="xs" />
                        {asset.affiliatePartnerName ? (
                          <span className="inline-flex items-center gap-1 text-[#475569] font-medium">
                            <Globe
                              className="h-3 w-3 text-[#D97706]"
                              aria-hidden="true"
                            />
                            {asset.affiliatePartnerName}
                          </span>
                        ) : (
                          <span>Owned</span>
                        )}
                        {asset.assignedReviewerName && (
                          <>
                            <span className="text-[#CBD5E1]">·</span>
                            <span className="truncate">
                              {asset.assignedReviewerName}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Risk Score & Top Rule Pill */}
                    <div className="flex items-center gap-1.5 shrink-0 lg:w-[215px] justify-start lg:justify-end">
                      {asset.topRuleId ? (
                        <Badge
                          tone={
                            asset.criticalFindingsCount > 0
                              ? 'rose'
                              : asset.highFindingsCount > 0
                                ? 'amber'
                                : 'blue'
                          }
                          size="xs"
                          mono
                          title={asset.topRuleTitle ?? asset.topRuleId}
                        >
                          {asset.topRuleId === 'SEC-CLOAK-01' && (
                            <ShieldAlert
                              className="h-2.5 w-2.5"
                              aria-hidden="true"
                            />
                          )}
                          {asset.topRuleId}
                          {asset.openFindingsCount > 1 &&
                            ` +${asset.openFindingsCount - 1}`}
                        </Badge>
                      ) : (
                        <Badge tone="emerald" size="xs" mono>
                          <Sparkles
                            className="h-2.5 w-2.5"
                            aria-hidden="true"
                          />
                          0 flags
                        </Badge>
                      )}

                      <span
                        title={`Deterministic Risk Score: ${asset.riskScore}/100`}
                        className={cn(
                          'inline-flex items-center justify-center min-w-[34px] h-[20px] px-1.5 rounded border font-mono text-[11px] font-semibold tabular-nums',
                          getRiskScoreToneClass(asset.riskScore),
                        )}
                      >
                        {asset.riskScore}
                      </span>
                    </div>

                    {/* Monospace SLA Countdown */}
                    <div className="shrink-0 w-[112px] text-right">
                      {asset.status === 'APPROVED' ? (
                        <span className="font-mono text-[11px] text-[#047857] tabular-nums">
                          Approved
                        </span>
                      ) : asset.status === 'REJECTED' ? (
                        <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          Closed
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'font-mono text-[11px] tabular-nums whitespace-nowrap',
                            sla.isBreached
                              ? 'text-[#DC2626] font-semibold'
                              : sla.isPaused
                                ? 'text-[#64748B]'
                                : sla.isUrgent
                                  ? 'text-[#D97706] font-medium'
                                  : 'text-[#475569]',
                          )}
                        >
                          {sla.label}
                        </span>
                      )}
                    </div>

                    {/* Quick Actions */}
                    <div className="flex items-center justify-end gap-1.5 shrink-0 w-[148px]">
                      {isTier0FastTrackEligible && canQuickApprove && (
                        <Button
                          variant="success"
                          size="xs"
                          loading={quickApprovingId === asset.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickApprove(asset);
                          }}
                          title="Fast-Track Approve Tier-0 asset"
                        >
                          Approve
                        </Button>
                      )}
                      <Link
                        href={`/assets/${encodeURIComponent(asset.id)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="h-7 px-2 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] hover:border-[#CBD5E1] text-xs font-medium text-[#0F172A] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        Review
                        <ArrowRight
                          className="h-3 w-3 text-[#64748B]"
                          aria-hidden="true"
                        />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
