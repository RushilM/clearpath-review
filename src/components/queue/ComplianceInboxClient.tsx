'use client';

import * as React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ASSET_STATUS_LABELS,
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  PRODUCT_VALUES,
  type AssetStatus,
  type Channel,
  type Product,
} from '@/lib/domain/enums';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Button,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  StatusDot,
  type StatusDotTone,
} from '@/components/ui';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { WorkbenchClient } from '@/components/workbench/WorkbenchClient';
import { TeamCoverageDrawer } from './TeamCoverageDrawer';

const SHORT_PRODUCT_LABELS: Record<Product, string> = {
  PERSONAL_LOAN: 'Personal Loan',
  CREDIT_CARD: 'Credit Card',
  MORTGAGE_PREQUAL: 'Mortgage',
};

function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    el.isContentEditable
  );
}

function getRowDotTone(asset: AssetSummaryDTO): StatusDotTone {
  if (
    asset.slaBreached ||
    asset.status === 'STALE_RATE_DRIFT' ||
    asset.status === 'EXPIRED' ||
    asset.status === 'REJECTED' ||
    asset.criticalFindingsCount > 0
  ) {
    return 'danger';
  }
  if (
    asset.status === 'EXPIRING_SOON' ||
    asset.status === 'CHANGES_REQUESTED' ||
    asset.status === 'ESCALATED_LEGAL' ||
    asset.highFindingsCount > 0
  ) {
    return 'warning';
  }
  if (
    asset.status === 'APPROVED' ||
    (asset.riskTier === 'TIER_0_FAST_TRACK' && asset.openFindingsCount === 0)
  ) {
    return 'success';
  }
  return 'neutral';
}

function formatCompactSla(asset: AssetSummaryDTO): {
  label: string;
  urgent: boolean;
} {
  if (asset.status === 'APPROVED') return { label: 'Approved', urgent: false };
  if (asset.status === 'REJECTED') return { label: 'Rejected', urgent: false };
  if (asset.status === 'EXPIRED') return { label: 'Expired', urgent: true };
  if (asset.slaPausedAt) return { label: 'Paused', urgent: false };

  const nowMs = Date.now();
  if (asset.slaDueAt) {
    const dueMs = new Date(asset.slaDueAt).getTime();
    if (!Number.isNaN(dueMs)) {
      const diffHours = (dueMs - nowMs) / 3_600_000;
      if (diffHours < 0) {
        return { label: 'Overdue', urgent: true };
      }
      if (diffHours < 1) {
        return {
          label: `${Math.max(1, Math.round(diffHours * 60))}m left`,
          urgent: true,
        };
      }
      if (diffHours < 24) {
        const hrs = Math.max(1, Math.round(diffHours));
        return { label: `${hrs}h left`, urgent: diffHours <= 3 };
      }
      const days = Math.max(1, Math.round(diffHours / 24));
      return { label: `${days}d left`, urgent: false };
    }
  }

  if (asset.status === 'EXPIRING_SOON' && asset.expiresAt) {
    const expMs = new Date(asset.expiresAt).getTime();
    if (!Number.isNaN(expMs)) {
      const days = Math.max(1, Math.round((expMs - nowMs) / 86_400_000));
      return { label: `${days}d exp`, urgent: days <= 3 };
    }
  }

  return { label: '—', urgent: false };
}

function sortByComplianceUrgency(list: AssetSummaryDTO[]): AssetSummaryDTO[] {
  return [...list].sort((a, b) => {
    const aOverdue = a.slaBreached || a.status === 'STALE_RATE_DRIFT' ? 1 : 0;
    const bOverdue = b.slaBreached || b.status === 'STALE_RATE_DRIFT' ? 1 : 0;
    if (aOverdue !== bOverdue) return bOverdue - aOverdue;

    const aDue = a.slaDueAt
      ? new Date(a.slaDueAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    const bDue = b.slaDueAt
      ? new Date(b.slaDueAt).getTime()
      : Number.MAX_SAFE_INTEGER;
    if (aDue !== bDue) return aDue - bDue;

    return b.riskScore - a.riskScore;
  });
}

function InboxRow({
  asset,
  selected,
  onSelect,
  rowRef,
}: {
  asset: AssetSummaryDTO;
  selected: boolean;
  onSelect: () => void;
  rowRef: (el: HTMLButtonElement | null) => void;
}) {
  const sla = formatCompactSla(asset);
  const dotTone = getRowDotTone(asset);

  return (
    <button
      ref={rowRef}
      type="button"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        'w-full min-h-[56px] text-left px-4 py-2.5 flex items-start justify-between gap-3 border-l-2 transition-colors duration-100 cursor-pointer',
        selected
          ? 'bg-surface border-l-primary'
          : 'bg-transparent border-l-transparent hover:bg-surface/75',
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <StatusDot tone={dotTone} className="mt-1.5 shrink-0" />
        <div className="min-w-0 space-y-0.5">
          <div className="text-[13.5px] font-medium text-ink leading-snug line-clamp-1">
            {asset.title}
          </div>
          <div className="text-[12px] text-ink-tertiary truncate">
            {SHORT_PRODUCT_LABELS[asset.product]} ·{' '}
            {CHANNEL_LABELS[asset.channel]}
          </div>
        </div>
      </div>
      <span
        className={cn(
          'text-xs font-medium tabular-nums shrink-0 mt-0.5',
          sla.urgent ? 'text-danger-text' : 'text-ink-tertiary',
        )}
      >
        {sla.label}
      </span>
    </button>
  );
}

export function ComplianceInboxClient() {
  const {
    actorName,
    actorRole,
    personaProfile,
    setPersona,
    reviewers,
    workspaceRevision,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
    setTeamDrawerOpen,
    commandPaletteOpen,
    aiSettingsOpen,
    helpGuideOpen,
    teamDrawerOpen,
  } = useWorkspace();

  const [assets, setAssets] = React.useState<AssetSummaryDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Filters & search
  const [searchQuery, setSearchQuery] = React.useState('');
  const [productFilter, setProductFilter] = React.useState<Product | 'ALL'>(
    'ALL',
  );
  const [channelFilter, setChannelFilter] = React.useState<Channel | 'ALL'>(
    'ALL',
  );
  const [statusFilter, setStatusFilter] = React.useState<
    'ACTIVE' | 'ALL' | AssetStatus
  >('ACTIVE');

  // Tier-0 strip & disclosures
  const [tier0Dismissed, setTier0Dismissed] = React.useState(false);
  const [showTier0Inline, setShowTier0Inline] = React.useState(false);
  const [batchApproving, setBatchApproving] = React.useState(false);
  const [legalOpen, setLegalOpen] = React.useState(false);
  const [marketerOpen, setMarketerOpen] = React.useState(false);

  // Selected asset in right Workbench pane
  const [selectedAssetId, setSelectedAssetId] = React.useState<string | null>(
    null,
  );
  const rowRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());

  const fetchAssets = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const res = await fetch('/api/assets', { cache: 'no-store', signal });
      if (signal?.aborted) return;
      if (!res.ok) {
        throw new Error(`Failed to load inbox (HTTP ${res.status})`);
      }
      const json = (await res.json()) as
        | { assets?: AssetSummaryDTO[] }
        | AssetSummaryDTO[];
      if (signal?.aborted) return;
      const parsed = Array.isArray(json)
        ? json
        : Array.isArray(json.assets)
          ? json.assets
          : [];
      setAssets(parsed);
    } catch (err) {
      if (
        signal?.aborted ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load inbox.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void fetchAssets(controller.signal);
    return () => controller.abort();
  }, [fetchAssets, workspaceRevision]);

  // Re-show Tier-0 strip if workspace resets
  React.useEffect(() => {
    setTier0Dismissed(false);
  }, [workspaceRevision]);

  // Base filtered set (Product, Channel, Search)
  const baseMatchedAssets = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (productFilter !== 'ALL' && asset.product !== productFilter) {
        return false;
      }
      if (channelFilter !== 'ALL' && asset.channel !== channelFilter) {
        return false;
      }
      if (q) {
        const hay = [
          asset.title,
          asset.assetCode,
          SHORT_PRODUCT_LABELS[asset.product],
          CHANNEL_LABELS[asset.channel],
          asset.affiliatePartnerName ?? '',
          asset.topRuleId ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, productFilter, channelFilter, searchQuery]);

  const isExplicitFilterMode =
    searchQuery.trim().length > 0 || statusFilter !== 'ACTIVE';

  const activeFilterCount =
    (productFilter !== 'ALL' ? 1 : 0) +
    (channelFilter !== 'ALL' ? 1 : 0) +
    (statusFilter !== 'ACTIVE' ? 1 : 0);

  // Buckets for default Active Inbox mode
  const tier0Assets = React.useMemo(
    () =>
      sortByComplianceUrgency(
        baseMatchedAssets.filter(
          (a) =>
            a.status === 'IN_REVIEW' &&
            a.riskTier === 'TIER_0_FAST_TRACK' &&
            a.openFindingsCount === 0,
        ),
      ),
    [baseMatchedAssets],
  );

  const primaryActiveAssets = React.useMemo(() => {
    if (isExplicitFilterMode) {
      const matched =
        statusFilter === 'ALL' || statusFilter === 'ACTIVE'
          ? baseMatchedAssets
          : baseMatchedAssets.filter((a) => a.status === statusFilter);
      return sortByComplianceUrgency(matched);
    }

    return sortByComplianceUrgency(
      baseMatchedAssets.filter(
        (a) =>
          (a.status === 'IN_REVIEW' &&
            !(
              a.riskTier === 'TIER_0_FAST_TRACK' && a.openFindingsCount === 0
            )) ||
          a.status === 'STALE_RATE_DRIFT' ||
          a.status === 'EXPIRING_SOON' ||
          a.status === 'EXPIRED' ||
          a.status === 'DRAFT',
      ),
    );
  }, [baseMatchedAssets, isExplicitFilterMode, statusFilter]);

  const withLegalAssets = React.useMemo(
    () =>
      sortByComplianceUrgency(
        baseMatchedAssets.filter((a) => a.status === 'ESCALATED_LEGAL'),
      ),
    [baseMatchedAssets],
  );

  const waitingOnMarketerAssets = React.useMemo(
    () =>
      sortByComplianceUrgency(
        baseMatchedAssets.filter((a) => a.status === 'CHANGES_REQUESTED'),
      ),
    [baseMatchedAssets],
  );

  // Flat list of currently visible rows for j/k keyboard nav
  const visibleFlatAssets = React.useMemo(() => {
    const rows: AssetSummaryDTO[] = [];
    if (!isExplicitFilterMode && showTier0Inline && !tier0Dismissed) {
      rows.push(...tier0Assets);
    }
    rows.push(...primaryActiveAssets);
    if (!isExplicitFilterMode) {
      if (legalOpen) rows.push(...withLegalAssets);
      if (marketerOpen) rows.push(...waitingOnMarketerAssets);
    }
    return rows;
  }, [
    isExplicitFilterMode,
    showTier0Inline,
    tier0Dismissed,
    tier0Assets,
    primaryActiveAssets,
    legalOpen,
    withLegalAssets,
    marketerOpen,
    waitingOnMarketerAssets,
  ]);

  // Auto-select first available item on load or if current selection disappears
  React.useEffect(() => {
    if (assets.length === 0) return;
    const stillExists =
      selectedAssetId && assets.some((a) => a.id === selectedAssetId);
    if (stillExists) return;

    const firstCandidate =
      primaryActiveAssets[0] ??
      tier0Assets[0] ??
      withLegalAssets[0] ??
      waitingOnMarketerAssets[0] ??
      assets[0] ??
      null;
    setSelectedAssetId(firstCandidate ? firstCandidate.id : null);
  }, [
    assets,
    selectedAssetId,
    primaryActiveAssets,
    tier0Assets,
    withLegalAssets,
    waitingOnMarketerAssets,
  ]);

  // Keyboard navigation: j / k moves cleanly across visible inbox rows
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        commandPaletteOpen ||
        aiSettingsOpen ||
        helpGuideOpen ||
        teamDrawerOpen
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;
      if (visibleFlatAssets.length === 0) return;

      if (event.key === 'j') {
        event.preventDefault();
        const idx = selectedAssetId
          ? visibleFlatAssets.findIndex((a) => a.id === selectedAssetId)
          : -1;
        const nextIdx = idx < visibleFlatAssets.length - 1 ? idx + 1 : 0;
        const next = visibleFlatAssets[nextIdx];
        if (next) {
          setSelectedAssetId(next.id);
          rowRefs.current
            .get(next.id)
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      } else if (event.key === 'k') {
        event.preventDefault();
        const idx = selectedAssetId
          ? visibleFlatAssets.findIndex((a) => a.id === selectedAssetId)
          : visibleFlatAssets.length;
        const prevIdx = idx > 0 ? idx - 1 : visibleFlatAssets.length - 1;
        const prev = visibleFlatAssets[prevIdx];
        if (prev) {
          setSelectedAssetId(prev.id);
          rowRefs.current
            .get(prev.id)
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    commandPaletteOpen,
    aiSettingsOpen,
    helpGuideOpen,
    teamDrawerOpen,
    visibleFlatAssets,
    selectedAssetId,
  ]);

  const canBatchApprove =
    actorRole === 'COMPLIANCE_REVIEWER' || actorRole === 'LEGAL_APPROVER';

  const handleApproveAllTier0 = async () => {
    if (tier0Assets.length === 0) return;

    if (!canBatchApprove) {
      toast.warning('Compliance or Legal role required', {
        description: `Currently acting as ${personaProfile.fullLabel}. Switch to Compliance to approve routine ads.`,
        action: {
          label: 'Switch to Compliance',
          onClick: () =>
            setPersona('COMPLIANCE_REVIEWER', { stayOnCurrentPage: true }),
        },
      });
      return;
    }

    setBatchApproving(true);
    try {
      const targetIds = tier0Assets.map((a) => a.id);
      const res = await fetch('/api/assets/batch-approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assetIds: targetIds,
          actorName,
          actorRole,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        approvedCount?: number;
      };

      if (!res.ok) {
        toast.error('Batch approval failed', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      const count = data.approvedCount ?? targetIds.length;
      setShowTier0Inline(false);
      toast.success(
        `Approved ${count} routine ad${count === 1 ? '' : 's'}`,
        {
          description:
            'Versions locked and recorded in the immutable audit trail.',
        },
      );

      await Promise.all([fetchAssets(), refreshWorkspaceCounts()]);
      bumpWorkspaceRevision();
    } catch (err) {
      toast.error('Batch approval error', {
        description:
          err instanceof Error
            ? err.message
            : 'Unable to approve routine ads.',
      });
    } finally {
      setBatchApproving(false);
    }
  };

  const handleReviewTier0 = () => {
    const nextOpen = !showTier0Inline;
    setShowTier0Inline(nextOpen);
    if (nextOpen && tier0Assets[0]) {
      setSelectedAssetId(tier0Assets[0].id);
    }
  };

  const anyReviewerOoo = reviewers.some((r) => r.isOoo);

  return (
    <>
      {/* Quiet Top-Bar Action: Team Coverage Slide-Over */}
      <PageHeaderActions>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setTeamDrawerOpen(true)}
          className="text-ink-secondary hover:text-ink"
        >
          <Users className="h-3.5 w-3.5 text-ink-tertiary" aria-hidden="true" />
          <span>Team</span>
          {anyReviewerOoo && (
            <StatusDot tone="warning" aria-label="Reviewer out of office" />
          )}
        </Button>
      </PageHeaderActions>

      {/* Master-Detail Split Pane */}
      <div className="flex flex-col lg:flex-row h-[calc(100vh-48px)] min-w-0 overflow-hidden bg-surface">
        {/* Left Inbox List (340px) */}
        <section
          aria-label="Compliance review queue"
          className="w-full lg:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-line bg-canvas flex flex-col min-h-0 max-h-[42vh] lg:max-h-none"
        >
          {/* Compact Search + Quiet Filter Popover */}
          <div className="px-3 py-2.5 border-b border-line bg-surface flex items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search inbox..."
                aria-label="Search compliance inbox"
                className="h-8 pl-8 pr-7 text-xs bg-canvas"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 px-2.5 shrink-0"
                >
                  <SlidersHorizontal
                    className="h-3.5 w-3.5 text-ink-tertiary"
                    aria-hidden="true"
                  />
                  <span>Filter</span>
                  {activeFilterCount > 0 && (
                    <span className="text-ink-tertiary tabular-nums">
                      ({activeFilterCount})
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">
                    Filter inbox
                  </span>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductFilter('ALL');
                        setChannelFilter('ALL');
                        setStatusFilter('ACTIVE');
                      }}
                      className="text-xs text-ink-tertiary hover:text-ink cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div>
                  <FieldLabel htmlFor="inbox-filter-product">
                    Product
                  </FieldLabel>
                  <Select
                    id="inbox-filter-product"
                    value={productFilter}
                    onChange={(e) =>
                      setProductFilter(e.target.value as Product | 'ALL')
                    }
                    className="text-xs"
                  >
                    <option value="ALL">All products</option>
                    {PRODUCT_VALUES.map((prod) => (
                      <option key={prod} value={prod}>
                        {SHORT_PRODUCT_LABELS[prod]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="inbox-filter-channel">
                    Channel
                  </FieldLabel>
                  <Select
                    id="inbox-filter-channel"
                    value={channelFilter}
                    onChange={(e) =>
                      setChannelFilter(e.target.value as Channel | 'ALL')
                    }
                    className="text-xs"
                  >
                    <option value="ALL">All channels</option>
                    {CHANNEL_VALUES.map((ch) => (
                      <option key={ch} value={ch}>
                        {CHANNEL_LABELS[ch]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <FieldLabel htmlFor="inbox-filter-status">Status</FieldLabel>
                  <Select
                    id="inbox-filter-status"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(
                        e.target.value as 'ACTIVE' | 'ALL' | AssetStatus,
                      )
                    }
                    className="text-xs"
                  >
                    <option value="ACTIVE">Active inbox</option>
                    <option value="ALL">All statuses</option>
                    <option value="IN_REVIEW">
                      {ASSET_STATUS_LABELS.IN_REVIEW}
                    </option>
                    <option value="ESCALATED_LEGAL">
                      {ASSET_STATUS_LABELS.ESCALATED_LEGAL}
                    </option>
                    <option value="CHANGES_REQUESTED">
                      {ASSET_STATUS_LABELS.CHANGES_REQUESTED}
                    </option>
                    <option value="STALE_RATE_DRIFT">
                      {ASSET_STATUS_LABELS.STALE_RATE_DRIFT}
                    </option>
                    <option value="EXPIRING_SOON">
                      {ASSET_STATUS_LABELS.EXPIRING_SOON}
                    </option>
                    <option value="APPROVED">
                      {ASSET_STATUS_LABELS.APPROVED}
                    </option>
                    <option value="EXPIRED">
                      {ASSET_STATUS_LABELS.EXPIRED}
                    </option>
                    <option value="REJECTED">
                      {ASSET_STATUS_LABELS.REJECTED}
                    </option>
                  </Select>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Quiet Dismissible Tier-0 Strip */}
          {!isExplicitFilterMode && !tier0Dismissed && tier0Assets.length > 0 && (
            <div className="px-4 py-2.5 border-b border-line bg-surface flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs text-ink-secondary tabular-nums whitespace-nowrap">
                {tier0Assets.length} routine ad
                {tier0Assets.length === 1 ? '' : 's'} ready
              </span>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleReviewTier0}
                  className="text-xs font-medium text-ink-secondary hover:text-ink transition-colors duration-100 cursor-pointer"
                >
                  {showTier0Inline ? 'Hide' : 'Review'}
                </button>
                <button
                  type="button"
                  disabled={batchApproving}
                  onClick={() => void handleApproveAllTier0()}
                  className="text-xs font-medium text-ink hover:underline disabled:opacity-50 transition-colors duration-100 cursor-pointer"
                >
                  {batchApproving ? 'Approving…' : 'Approve all'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTier0Dismissed(true);
                    setShowTier0Inline(false);
                  }}
                  aria-label="Dismiss routine ads notice"
                  className="text-ink-muted hover:text-ink transition-colors duration-100 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Scrollable Queue Rows */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-line">
            {loading && assets.length === 0 ? (
              <div className="p-3 space-y-2">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 rounded-md bg-surface animate-pulse"
                  />
                ))}
              </div>
            ) : error ? (
              <div className="p-5 text-xs text-danger-text space-y-2">
                <p>{error}</p>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void fetchAssets()}
                >
                  Retry
                </Button>
              </div>
            ) : (
              <>
                {/* Inline Expanded Tier-0 Routine Ads (when user clicks Review) */}
                {!isExplicitFilterMode &&
                  showTier0Inline &&
                  !tier0Dismissed &&
                  tier0Assets.map((asset) => (
                    <InboxRow
                      key={asset.id}
                      asset={asset}
                      selected={selectedAssetId === asset.id}
                      onSelect={() => setSelectedAssetId(asset.id)}
                      rowRef={(el) => {
                        if (el) rowRefs.current.set(asset.id, el);
                        else rowRefs.current.delete(asset.id);
                      }}
                    />
                  ))}

                {/* Active Inbox Items */}
                {primaryActiveAssets.length === 0 ? (
                  <div className="px-4 py-10 text-center space-y-1">
                    <div className="text-[13px] font-medium text-ink">
                      {isExplicitFilterMode
                        ? 'No matching submissions'
                        : 'Inbox clear'}
                    </div>
                    <p className="text-xs text-ink-tertiary">
                      {isExplicitFilterMode
                        ? 'Adjust search or filters to see more items.'
                        : 'No active compliance items need review right now.'}
                    </p>
                  </div>
                ) : (
                  primaryActiveAssets.map((asset) => (
                    <InboxRow
                      key={asset.id}
                      asset={asset}
                      selected={selectedAssetId === asset.id}
                      onSelect={() => setSelectedAssetId(asset.id)}
                      rowRef={(el) => {
                        if (el) rowRefs.current.set(asset.id, el);
                        else rowRefs.current.delete(asset.id);
                      }}
                    />
                  ))
                )}
              </>
            )}
          </div>

          {/* Quiet Collapsed Disclosure Toggles at Bottom of Left List */}
          {!isExplicitFilterMode && (
            <div className="border-t border-line divide-y divide-line bg-canvas shrink-0 max-h-[38%] overflow-y-auto">
              {/* With Legal (N) */}
              <div>
                <button
                  type="button"
                  aria-expanded={legalOpen}
                  onClick={() => setLegalOpen((prev) => !prev)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface/60 transition-colors duration-100 cursor-pointer"
                >
                  <span className="tabular-nums">
                    With Legal ({withLegalAssets.length})
                  </span>
                  {legalOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-ink-tertiary" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-ink-tertiary" />
                  )}
                </button>
                {legalOpen && withLegalAssets.length > 0 && (
                  <div className="border-t border-line-subtle divide-y divide-line-subtle">
                    {withLegalAssets.map((asset) => (
                      <InboxRow
                        key={asset.id}
                        asset={asset}
                        selected={selectedAssetId === asset.id}
                        onSelect={() => setSelectedAssetId(asset.id)}
                        rowRef={(el) => {
                          if (el) rowRefs.current.set(asset.id, el);
                          else rowRefs.current.delete(asset.id);
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Waiting on Marketer (N) */}
              <div>
                <button
                  type="button"
                  aria-expanded={marketerOpen}
                  onClick={() => setMarketerOpen((prev) => !prev)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface/60 transition-colors duration-100 cursor-pointer"
                >
                  <span className="tabular-nums">
                    Waiting on Marketer ({waitingOnMarketerAssets.length})
                  </span>
                  {marketerOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-ink-tertiary" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-ink-tertiary" />
                  )}
                </button>
                {marketerOpen && waitingOnMarketerAssets.length > 0 && (
                  <div className="border-t border-line-subtle divide-y divide-line-subtle">
                    {waitingOnMarketerAssets.map((asset) => (
                      <InboxRow
                        key={asset.id}
                        asset={asset}
                        selected={selectedAssetId === asset.id}
                        onSelect={() => setSelectedAssetId(asset.id)}
                        rowRef={(el) => {
                          if (el) rowRefs.current.set(asset.id, el);
                          else rowRefs.current.delete(asset.id);
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Right Fluid Review Canvas */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface">
          {selectedAssetId ? (
            <WorkbenchClient
              assetId={selectedAssetId}
              embedded
              variant="compliance"
              onAssetMutated={fetchAssets}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center p-8 text-center">
              <div className="space-y-1">
                <div className="text-[14px] font-medium text-ink">
                  Select a campaign to review
                </div>
                <p className="text-xs text-ink-tertiary">
                  Use j and k to move through your compliance inbox.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Team Coverage & OOO Slide-Over Sheet */}
      <TeamCoverageDrawer onMutated={fetchAssets} />
    </>
  );
}
