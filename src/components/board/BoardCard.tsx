'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, MoreHorizontal } from 'lucide-react';
import {
  CHANNEL_LABELS,
  PRODUCT_LABELS,
  type AssetStatus,
} from '@/lib/domain/enums';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SimpleTooltip,
  StatusDot,
  type StatusDotTone,
} from '@/components/ui';

export interface BoardMoveOption {
  columnId: string;
  label: string;
  targetStatus: AssetStatus;
  allowed: boolean;
  reason?: string;
}

interface BoardCardProps {
  asset: AssetSummaryDTO;
  dragging: boolean;
  transitioning: boolean;
  moveOptions: BoardMoveOption[];
  onDragStart: (e: React.DragEvent<HTMLDivElement>, asset: AssetSummaryDTO) => void;
  onDragEnd: () => void;
  onOpen: (assetId: string) => void;
  onMove: (asset: AssetSummaryDTO, targetStatus: AssetStatus, label: string) => void;
}

function getReviewerInitials(name: string | null): string {
  if (!name) return '—';
  const cleaned = name
    .replace(/,?\s*Esq\.?/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return '—';
  if (cleaned.length === 1) return cleaned[0].slice(0, 2).toUpperCase();
  return `${cleaned[0][0]}${cleaned[cleaned.length - 1][0]}`.toUpperCase();
}

function getCardDotTone(asset: AssetSummaryDTO): StatusDotTone {
  if (asset.status === 'APPROVED') return 'success';
  if (asset.status === 'REJECTED') return 'neutral';
  if (
    asset.criticalFindingsCount > 0 ||
    asset.status === 'ESCALATED_LEGAL' ||
    asset.status === 'EXPIRED'
  ) {
    return 'danger';
  }
  if (
    asset.status === 'STALE_RATE_DRIFT' ||
    asset.status === 'CHANGES_REQUESTED' ||
    asset.status === 'EXPIRING_SOON' ||
    asset.openFindingsCount > 0
  ) {
    return 'warning';
  }
  if (asset.riskTier === 'TIER_0_FAST_TRACK') return 'success';
  return 'info';
}

function formatCardTiming(asset: AssetSummaryDTO): {
  text: string;
  tone: 'danger' | 'warning' | 'muted';
} {
  if (asset.status === 'APPROVED') {
    if (asset.expiresAt) {
      const days = Math.ceil(
        (new Date(asset.expiresAt).getTime() - Date.now()) / 86_400_000,
      );
      if (days <= 14 && days > 0) {
        return { text: `Exp ${days}d`, tone: 'warning' };
      }
    }
    return { text: 'Live', tone: 'muted' };
  }

  if (asset.status === 'EXPIRING_SOON' || asset.status === 'EXPIRED') {
    if (asset.expiresAt) {
      const days = Math.ceil(
        (new Date(asset.expiresAt).getTime() - Date.now()) / 86_400_000,
      );
      if (days <= 0) return { text: 'Expired', tone: 'danger' };
      return { text: `Exp ${days}d`, tone: 'warning' };
    }
    return { text: 'Expiring', tone: 'warning' };
  }

  if (asset.status === 'CHANGES_REQUESTED') {
    return { text: 'Paused', tone: 'muted' };
  }

  if (asset.slaBreached) {
    return { text: 'Overdue', tone: 'danger' };
  }

  if (asset.slaDueAt) {
    const diffMs = new Date(asset.slaDueAt).getTime() - Date.now();
    if (diffMs <= 0) return { text: 'Overdue', tone: 'danger' };
    const hours = Math.ceil(diffMs / 3_600_000);
    if (hours < 24) {
      return { text: `${hours}h left`, tone: hours <= 4 ? 'warning' : 'muted' };
    }
    const days = Math.ceil(hours / 24);
    return { text: `${days}d left`, tone: 'muted' };
  }

  return { text: asset.assetCode, tone: 'muted' };
}

export function BoardCard({
  asset,
  dragging,
  transitioning,
  moveOptions,
  onDragStart,
  onDragEnd,
  onOpen,
  onMove,
}: BoardCardProps) {
  const dotTone = getCardDotTone(asset);
  const timing = formatCardTiming(asset);
  const initials = getReviewerInitials(asset.assignedReviewerName);
  const subtitle = asset.affiliatePartnerName
    ? `${asset.affiliatePartnerName} · ${PRODUCT_LABELS[asset.product]}`
    : `${PRODUCT_LABELS[asset.product]} · ${CHANNEL_LABELS[asset.channel]}`;

  const isTier0Clean =
    asset.status === 'IN_REVIEW' &&
    asset.riskTier === 'TIER_0_FAST_TRACK' &&
    asset.openFindingsCount === 0;

  return (
    <div
      draggable={!transitioning}
      onDragStart={(e) => onDragStart(e, asset)}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(asset.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(asset.id);
        }
      }}
      className={cn(
        'group rounded-lg border border-line bg-surface p-3 text-left transition-colors duration-100 select-none',
        'hover:border-line-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-focus/30',
        transitioning ? 'opacity-60 pointer-events-none' : 'cursor-grab active:cursor-grabbing',
        dragging && 'opacity-40 border-dashed border-focus',
      )}
    >
      {/* Row 1: Dot + Title + Subtle Overflow Menu */}
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <StatusDot tone={dotTone} className="mt-1.5 shrink-0" />
          <div className="text-[13px] font-medium text-ink leading-snug line-clamp-2 min-w-0 flex-1">
            {asset.title}
          </div>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${asset.title}`}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              className="h-6 w-6 -mr-1 -mt-0.5 rounded-md inline-flex items-center justify-center text-ink-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-ink hover:bg-surface-hover transition-all duration-100 shrink-0 cursor-pointer"
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onClick={(e) => e.stopPropagation()}
            className="w-52"
          >
            <DropdownMenuItem onSelect={() => onOpen(asset.id)}>
              <span>Inspect in drawer</span>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                href={`/assets/${encodeURIComponent(asset.id)}`}
                className="flex items-center justify-between w-full"
              >
                <span>Open full review</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-ink-tertiary" />
              </Link>
            </DropdownMenuItem>

            {moveOptions.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Move to stage</DropdownMenuLabel>
                {moveOptions.map((opt) => (
                  <DropdownMenuItem
                    key={opt.columnId}
                    onSelect={() => onMove(asset, opt.targetStatus, opt.label)}
                  >
                    <span
                      className={cn(
                        'truncate',
                        !opt.allowed && 'text-ink-muted',
                      )}
                    >
                      {opt.label}
                    </span>
                    {!opt.allowed && (
                      <span className="ml-auto text-[10.5px] text-ink-muted">
                        Guarded
                      </span>
                    )}
                  </DropdownMenuItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Row 2: Product · Channel / Partner */}
      <p className="pl-3.5 mt-1 text-[11.5px] text-ink-tertiary truncate">
        {subtitle}
      </p>

      {/* Row 3: Assignee + Version / Tier-0 + Right SLA */}
      <div className="pl-3.5 mt-2.5 pt-2 border-t border-line-subtle flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <SimpleTooltip
            content={
              asset.assignedReviewerName
                ? `Assigned to ${asset.assignedReviewerName}`
                : 'Unassigned'
            }
          >
            <span className="h-5 w-5 rounded-full bg-surface-active text-ink-secondary text-[10px] font-medium inline-flex items-center justify-center shrink-0">
              {initials}
            </span>
          </SimpleTooltip>

          {asset.currentVersionNumber > 1 && (
            <span className="text-[11px] text-ink-tertiary tabular-nums">
              v{asset.currentVersionNumber}
            </span>
          )}

          {isTier0Clean && (
            <span className="text-[11px] text-success-text truncate">
              Fast-track
            </span>
          )}

          {!isTier0Clean && asset.criticalFindingsCount > 0 && (
            <span className="text-[11px] text-danger-text tabular-nums truncate">
              {asset.criticalFindingsCount} critical
            </span>
          )}
        </div>

        <span
          className={cn(
            'text-[11.5px] tabular-nums whitespace-nowrap shrink-0',
            timing.tone === 'danger' && 'text-danger-text font-medium',
            timing.tone === 'warning' && 'text-warning-text',
            timing.tone === 'muted' && 'text-ink-tertiary',
          )}
        >
          {timing.text}
        </span>
      </div>
    </div>
  );
}
