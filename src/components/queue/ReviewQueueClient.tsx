'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CheckSquare,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  ASSET_STATUS_LABELS,
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  type AssetStatus,
  type Channel,
  type Product,
} from '@/lib/domain/enums';
import type {
  AnalyticsDTO,
  AssetSummaryDTO,
  ReviewerDTO,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from '@/components/shell/WorkspaceProvider';
import { ThroughputStrip } from './ThroughputStrip';
import { TeamCapacityBar } from './TeamCapacityBar';
import {
  QueueTierGroup,
  type QueueBandConfig,
  type QueueBandKey,
} from './QueueTierGroup';

const ACTIVE_QUEUE_STATUSES = new Set<AssetStatus>([
  'DRAFT',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'ESCALATED_LEGAL',
  'STALE_RATE_DRIFT',
  'EXPIRING_SOON',
]);

const QUEUE_BANDS: Record<QueueBandKey, QueueBandConfig> = {
  TIER_2: {
    key: 'TIER_2',
    title: 'Tier 2 — Legal Escalation & Drift Blockers',
    subtitle: 'Critical findings, cloaked HTML, RESPA/ECOA, or live rate drift',
    accentBorderClass: 'border-l-[#DC2626]',
    accentDotClass: 'bg-[#DC2626]',
    headerBgClass: 'bg-[#FEF2F2]/65 hover:bg-[#FEF2F2]',
    countBadgeTone: 'rose',
  },
  TIER_1: {
    key: 'TIER_1',
    title: 'Tier 1 — Analyst Review',
    subtitle: 'High/Medium disclosures, UDAAP claims, or v2 delta resubmissions',
    accentBorderClass: 'border-l-[#D97706]',
    accentDotClass: 'bg-[#D97706]',
    headerBgClass: 'bg-[#FFFBEB]/65 hover:bg-[#FFFBEB]',
    countBadgeTone: 'amber',
  },
  TIER_0: {
    key: 'TIER_0',
    title: 'Tier 0 — Fast-Track Ready',
    subtitle: 'Clean owned copy verified against Live Rate Card — batch eligible',
    accentBorderClass: 'border-l-[#059669]',
    accentDotClass: 'bg-[#059669]',
    headerBgClass: 'bg-[#ECFDF5]/65 hover:bg-[#ECFDF5]',
    countBadgeTone: 'emerald',
  },
};

function classifyBand(asset: AssetSummaryDTO): QueueBandKey {
  if (
    asset.riskTier === 'TIER_2_LEGAL' ||
    asset.status === 'ESCALATED_LEGAL' ||
    asset.status === 'STALE_RATE_DRIFT'
  ) {
    return 'TIER_2';
  }
  if (asset.riskTier === 'TIER_0_FAST_TRACK') {
    return 'TIER_0';
  }
  return 'TIER_1';
}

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

export function ReviewQueueClient() {
  const router = useRouter();
  const { toast } = useToast();
  const {
    persona,
    personaProfile,
    actorName,
    actorRole,
    setPersona,
    workspaceRevision,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
    markStepDone,
    shortcutsOpen,
  } = useWorkspace();

  const [assets, setAssets] = React.useState<AssetSummaryDTO[]>([]);
  const [analytics, setAnalytics] = React.useState<AnalyticsDTO | null>(null);
  const [reviewers, setReviewers] = React.useState<ReviewerDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Filters
  const [productFilter, setProductFilter] = React.useState<Product | 'ALL'>('ALL');
  const [channelFilter, setChannelFilter] = React.useState<Channel | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = React.useState<'ACTIVE' | 'ALL' | AssetStatus>('ACTIVE');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [showAllPersonaOverride, setShowAllPersonaOverride] = React.useState(false);

  // Collapsible bands
  const [collapsedBands, setCollapsedBands] = React.useState<Record<QueueBandKey, boolean>>({
    TIER_2: false,
    TIER_1: false,
    TIER_0: false,
  });

  // Selection & keyboard focus
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [focusedAssetId, setFocusedAssetId] = React.useState<string | null>(null);
  const [batchApproving, setBatchApproving] = React.useState(false);
  const [quickApprovingId, setQuickApprovingId] = React.useState<string | null>(null);

  const rowRefs = React.useRef<Map<string, HTMLDivElement>>(new Map());

  // Reset persona show-all override & tune default collapses when persona changes
  React.useEffect(() => {
    setShowAllPersonaOverride(false);
    if (persona === 'LEGAL_APPROVER') {
      setCollapsedBands({ TIER_2: false, TIER_1: false, TIER_0: true });
    } else {
      setCollapsedBands({ TIER_2: false, TIER_1: false, TIER_0: false });
    }
  }, [persona]);

  const fetchAllData = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const [assetsRes, analyticsRes, reviewersRes] = await Promise.all([
        fetch('/api/assets', { cache: 'no-store', signal }),
        fetch('/api/analytics', { cache: 'no-store', signal }),
        fetch('/api/reviewers', { cache: 'no-store', signal }),
      ]);

      if (signal?.aborted) return;

      if (!assetsRes.ok) {
        throw new Error(`Failed to load review queue (HTTP ${assetsRes.status})`);
      }

      const assetsJson = (await assetsRes.json()) as
        | { assets?: AssetSummaryDTO[] }
        | AssetSummaryDTO[];
      if (signal?.aborted) return;
      const parsedAssets = Array.isArray(assetsJson)
        ? assetsJson
        : Array.isArray(assetsJson.assets)
          ? assetsJson.assets
          : [];
      setAssets(parsedAssets);

      if (analyticsRes.ok) {
        const analyticsJson = (await analyticsRes.json()) as AnalyticsDTO;
        if (!signal?.aborted) setAnalytics(analyticsJson);
      }

      if (reviewersRes.ok) {
        const reviewersJson = (await reviewersRes.json()) as
          | { reviewers?: ReviewerDTO[] }
          | ReviewerDTO[];
        const parsedReviewers = Array.isArray(reviewersJson)
          ? reviewersJson
          : Array.isArray(reviewersJson.reviewers)
            ? reviewersJson.reviewers
            : [];
        if (!signal?.aborted) setReviewers(parsedReviewers);
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load ClearPath Review Queue.',
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void fetchAllData(controller.signal);
    return () => controller.abort();
  }, [fetchAllData, workspaceRevision]);

  const canApprove =
    persona === 'COMPLIANCE_REVIEWER' || persona === 'LEGAL_APPROVER';

  // Apply Filters + Persona Scope
  const filteredAssets = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return assets.filter((asset) => {
      // Status filter
      if (statusFilter === 'ACTIVE') {
        if (!ACTIVE_QUEUE_STATUSES.has(asset.status)) return false;
      } else if (statusFilter !== 'ALL') {
        if (asset.status !== statusFilter) return false;
      }

      // Persona lens (unless user toggled "Show All")
      if (!showAllPersonaOverride) {
        if (persona === 'MARKETER') {
          const isOwnedOrChanges =
            asset.affiliatePartnerId === null ||
            asset.status === 'CHANGES_REQUESTED' ||
            asset.status === 'DRAFT';
          if (!isOwnedOrChanges) return false;
        } else if (persona === 'AFFILIATE_OPS') {
          const isAffiliateOrDrift =
            asset.affiliatePartnerId !== null ||
            asset.channel === 'AFFILIATE_PAGE' ||
            asset.status === 'STALE_RATE_DRIFT';
          if (!isAffiliateOrDrift) return false;
        }
      }

      if (productFilter !== 'ALL' && asset.product !== productFilter) {
        return false;
      }
      if (channelFilter !== 'ALL' && asset.channel !== channelFilter) {
        return false;
      }

      if (query) {
        const haystack = [
          asset.assetCode,
          asset.title,
          asset.topRuleId ?? '',
          asset.topRuleTitle ?? '',
          asset.affiliatePartnerName ?? '',
          asset.assignedReviewerName ?? '',
          asset.cleanPassBadge ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [
    assets,
    statusFilter,
    showAllPersonaOverride,
    persona,
    productFilter,
    channelFilter,
    searchQuery,
  ]);

  // Group into the 3 risk bands & sort within each band (breached SLA / highest risk first)
  const groupedAssets = React.useMemo(() => {
    const groups: Record<QueueBandKey, AssetSummaryDTO[]> = {
      TIER_2: [],
      TIER_1: [],
      TIER_0: [],
    };

    for (const asset of filteredAssets) {
      groups[classifyBand(asset)].push(asset);
    }

    const sortRows = (list: AssetSummaryDTO[]) =>
      list.sort((a, b) => {
        // Put CHANGES_REQUESTED first for Marketer persona
        if (persona === 'MARKETER') {
          const aChanges = a.status === 'CHANGES_REQUESTED' ? 1 : 0;
          const bChanges = b.status === 'CHANGES_REQUESTED' ? 1 : 0;
          if (aChanges !== bChanges) return bChanges - aChanges;
        }
        // Put STALE_RATE_DRIFT first for Affiliate Ops & Tier 2
        const aDrift = a.status === 'STALE_RATE_DRIFT' ? 1 : 0;
        const bDrift = b.status === 'STALE_RATE_DRIFT' ? 1 : 0;
        if (aDrift !== bDrift) return bDrift - aDrift;

        // Higher risk score first, then earliest SLA due
        if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
        const aDue = a.slaDueAt ? new Date(a.slaDueAt).getTime() : Number.MAX_SAFE_INTEGER;
        const bDue = b.slaDueAt ? new Date(b.slaDueAt).getTime() : Number.MAX_SAFE_INTEGER;
        return aDue - bDue;
      });

    sortRows(groups.TIER_2);
    sortRows(groups.TIER_1);
    sortRows(groups.TIER_0);
    return groups;
  }, [filteredAssets, persona]);

  const bandOrder: QueueBandKey[] = ['TIER_2', 'TIER_1', 'TIER_0'];

  // Flat list of currently visible rows (respecting collapsed bands) for j/k navigation
  const visibleFlatAssets = React.useMemo(() => {
    const out: AssetSummaryDTO[] = [];
    for (const key of bandOrder) {
      if (!collapsedBands[key]) {
        out.push(...groupedAssets[key]);
      }
    }
    return out;
  }, [groupedAssets, collapsedBands]);

  // Eligible Tier-0 fast-track items in current view
  const eligibleTier0Assets = React.useMemo(
    () =>
      filteredAssets.filter(
        (a) =>
          a.riskTier === 'TIER_0_FAST_TRACK' &&
          a.status === 'IN_REVIEW' &&
          a.openFindingsCount === 0,
      ),
    [filteredAssets],
  );

  const selectedEligibleTier0Ids = React.useMemo(() => {
    const eligibleSet = new Set(eligibleTier0Assets.map((a) => a.id));
    return Array.from(selectedIds).filter((id) => eligibleSet.has(id));
  }, [selectedIds, eligibleTier0Assets]);

  const allTier0Selected =
    eligibleTier0Assets.length > 0 &&
    selectedEligibleTier0Ids.length === eligibleTier0Assets.length;

  const handleSelectAllTier0 = React.useCallback(() => {
    if (eligibleTier0Assets.length === 0) return;
    setCollapsedBands((prev) => ({ ...prev, TIER_0: false }));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allTier0Selected) {
        eligibleTier0Assets.forEach((a) => next.delete(a.id));
      } else {
        eligibleTier0Assets.forEach((a) => next.add(a.id));
      }
      return next;
    });
  }, [eligibleTier0Assets, allTier0Selected]);

  const handleToggleSelect = React.useCallback((assetId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
      } else {
        next.add(assetId);
      }
      return next;
    });
  }, []);

  const executeBatchApprove = React.useCallback(
    async (targetIds: string[], singleAsset?: AssetSummaryDTO) => {
      if (targetIds.length === 0) {
        toast({
          title: 'No Tier-0 Fast-Track assets selected',
          description:
            'Click "Select Tier 0" or press x on Tier-0 rows, then press a to batch-approve.',
          variant: 'info',
        });
        return;
      }

      if (!canApprove) {
        toast({
          title: 'Compliance or Legal role required',
          description: `You are currently acting as ${personaProfile.shortLabel}. Switch to Compliance to batch-approve Tier-0 items.`,
          variant: 'warning',
          action: {
            label: 'Switch to Compliance',
            onClick: () => setPersona('COMPLIANCE_REVIEWER'),
          },
        });
        return;
      }

      if (singleAsset) {
        setQuickApprovingId(singleAsset.id);
      } else {
        setBatchApproving(true);
      }

      try {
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
          approvedIds?: string[];
        };

        if (!res.ok) {
          toast({
            title: 'Batch approval failed',
            description: data.error || `Server returned HTTP ${res.status}`,
            variant: 'error',
          });
          return;
        }

        const approvedCount = data.approvedCount ?? targetIds.length;
        markStepDone('batch-approve-tier0');
        setSelectedIds((prev) => {
          const next = new Set(prev);
          targetIds.forEach((id) => next.delete(id));
          return next;
        });

        // Fire confirmation toast immediately so feedback is instant before background refetches settle
        toast({
          title:
            approvedCount === 1 && singleAsset
              ? `Fast-Track approved ${singleAsset.assetCode}`
              : `Batch-approved ${approvedCount} Tier-0 submission${approvedCount === 1 ? '' : 's'}`,
          description:
            'Version locked, live throughput KPIs updated, and SHA-256 audit event appended.',
          variant: 'success',
          durationMs: 5000,
        });

        await Promise.all([fetchAllData(), refreshWorkspaceCounts()]);
        bumpWorkspaceRevision();
      } catch (err) {
        toast({
          title: 'Batch approval error',
          description:
            err instanceof Error ? err.message : 'Unable to complete batch approve.',
          variant: 'error',
        });
      } finally {
        setBatchApproving(false);
        setQuickApprovingId(null);
      }
    },
    [
      canApprove,
      personaProfile.shortLabel,
      setPersona,
      actorName,
      actorRole,
      markStepDone,
      fetchAllData,
      refreshWorkspaceCounts,
      bumpWorkspaceRevision,
      toast,
    ],
  );

  // Keyboard-First Navigation: j/k move, Enter open, x select, a batch-approve
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (shortcutsOpen) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;

      const key = event.key;

      if (key === 'j' || key === 'ArrowDown') {
        if (visibleFlatAssets.length === 0) return;
        event.preventDefault();
        const currentIdx = focusedAssetId
          ? visibleFlatAssets.findIndex((a) => a.id === focusedAssetId)
          : -1;
        const nextIdx =
          currentIdx < visibleFlatAssets.length - 1 ? currentIdx + 1 : 0;
        const nextAsset = visibleFlatAssets[nextIdx];
        if (nextAsset) {
          setFocusedAssetId(nextAsset.id);
          rowRefs.current
            .get(nextAsset.id)
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        return;
      }

      if (key === 'k' || key === 'ArrowUp') {
        if (visibleFlatAssets.length === 0) return;
        event.preventDefault();
        const currentIdx = focusedAssetId
          ? visibleFlatAssets.findIndex((a) => a.id === focusedAssetId)
          : visibleFlatAssets.length;
        const prevIdx =
          currentIdx > 0 ? currentIdx - 1 : visibleFlatAssets.length - 1;
        const prevAsset = visibleFlatAssets[prevIdx];
        if (prevAsset) {
          setFocusedAssetId(prevAsset.id);
          rowRefs.current
            .get(prevAsset.id)
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        return;
      }

      if (key === 'Enter' && focusedAssetId) {
        const exists = visibleFlatAssets.some((a) => a.id === focusedAssetId);
        if (exists) {
          event.preventDefault();
          router.push(`/assets/${encodeURIComponent(focusedAssetId)}`);
        }
        return;
      }

      if (key === 'x' && focusedAssetId) {
        event.preventDefault();
        handleToggleSelect(focusedAssetId);
        return;
      }

      if (key === 'a') {
        if (selectedEligibleTier0Ids.length > 0 && !batchApproving) {
          event.preventDefault();
          void executeBatchApprove(selectedEligibleTier0Ids);
        } else if (eligibleTier0Assets.length > 0) {
          event.preventDefault();
          toast({
            title: 'Select Tier-0 rows first',
            description: `Press x on Tier-0 rows or click "Select Tier 0 (${eligibleTier0Assets.length})", then press a to batch-approve.`,
            variant: 'info',
            durationMs: 3000,
          });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    shortcutsOpen,
    visibleFlatAssets,
    focusedAssetId,
    router,
    handleToggleSelect,
    selectedEligibleTier0Ids,
    batchApproving,
    executeBatchApprove,
    eligibleTier0Assets.length,
    toast,
  ]);

  const activeTotalCount = React.useMemo(
    () => assets.filter((a) => ACTIVE_QUEUE_STATUSES.has(a.status)).length,
    [assets],
  );

  const personaBannerText = React.useMemo(() => {
    if (persona === 'LEGAL_APPROVER') {
      return {
        label: 'Legal Counsel View',
        detail:
          'Tier 2 Legal Escalations & Critical overrides prioritized at top; Tier 0 collapsed by default.',
        canToggleAll: false,
      };
    }
    if (persona === 'MARKETER') {
      return {
        label: 'Marketer View',
        detail: showAllPersonaOverride
          ? 'Showing all workspace assets (Marketer filter bypassed).'
          : 'Filtered to owned campaigns & Changes Requested items ready for v(n+1) resubmission.',
        canToggleAll: true,
      };
    }
    if (persona === 'AFFILIATE_OPS') {
      return {
        label: 'Affiliate Ops View',
        detail: showAllPersonaOverride
          ? 'Showing all workspace assets (Affiliate Ops filter bypassed).'
          : 'Filtered to third-party partner placements & live Stale Rate Drift alerts.',
        canToggleAll: true,
      };
    }
    return null;
  }, [persona, showAllPersonaOverride]);

  return (
    <div className="flex flex-col min-h-[calc(100vh-52px)] bg-[#F8FAFC]/50">
      {/* 1. Top Compact Throughput Strip (64px) */}
      <ThroughputStrip analytics={analytics} loading={loading} />

      {/* 2. Compact Team Capacity & OOO Bar */}
      <TeamCapacityBar
        reviewers={reviewers}
        loading={loading}
        onMutated={fetchAllData}
      />

      {/* 3. Filter & Bulk Action Toolbar */}
      <div className="px-4 py-2.5 border-b border-[#E2E8F0] bg-white space-y-2.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Product Filter Pills */}
          <div
            role="group"
            aria-label="Filter by product"
            className="inline-flex items-center bg-[#F1F5F9] p-0.5 rounded-md border border-[#E2E8F0] overflow-x-auto max-w-full shrink-0"
          >
            <button
              type="button"
              onClick={() => setProductFilter('ALL')}
              className={cn(
                'px-2 py-1 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                productFilter === 'ALL'
                  ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                  : 'text-[#64748B] hover:text-[#0F172A]',
              )}
            >
              All
            </button>
            {PRODUCT_VALUES.map((prod) => (
              <button
                key={prod}
                type="button"
                onClick={() => setProductFilter(prod)}
                className={cn(
                  'px-2 py-1 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                  productFilter === prod
                    ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                    : 'text-[#64748B] hover:text-[#0F172A]',
                )}
              >
                {prod === 'MORTGAGE_PREQUAL' ? 'Mortgage' : PRODUCT_LABELS[prod]}
              </button>
            ))}
          </div>

          {/* Right: Channel, Status, Search, Import CSV */}
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-0">
            <div className="w-[136px] shrink-0">
              <Select
                aria-label="Filter by channel"
                value={channelFilter}
                onChange={(e) =>
                  setChannelFilter(e.target.value as Channel | 'ALL')
                }
                className="h-8 text-xs"
              >
                <option value="ALL">All Channels</option>
                {CHANNEL_VALUES.map((ch) => (
                  <option key={ch} value={ch}>
                    {CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </Select>
            </div>

            <div className="w-[154px] shrink-0">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'ACTIVE' | 'ALL' | AssetStatus,
                  )
                }
                className="h-8 text-xs"
              >
                <option value="ACTIVE">
                  Active Queue ({activeTotalCount})
                </option>
                <option value="ALL">All Statuses ({assets.length})</option>
                <option value="IN_REVIEW">{ASSET_STATUS_LABELS.IN_REVIEW}</option>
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
                <option value="APPROVED">{ASSET_STATUS_LABELS.APPROVED}</option>
                <option value="EXPIRED">{ASSET_STATUS_LABELS.EXPIRED}</option>
                <option value="REJECTED">{ASSET_STATUS_LABELS.REJECTED}</option>
              </Select>
            </div>

            <div className="relative w-full sm:w-[190px] shrink-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#94A3B8]"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search code, rule, partner..."
                aria-label="Search review queue"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <Link
              href="/submit?tab=csv"
              className="h-8 px-2.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] hover:border-[#CBD5E1] text-xs font-medium text-[#0F172A] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet
                className="h-3.5 w-3.5 text-[#059669]"
                aria-hidden="true"
              />
              Import Legacy CSV
            </Link>
          </div>
        </div>

        {/* Contextual Batch Bar & Persona Adaptation Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9]">
          <div className="flex flex-wrap items-center gap-2">
            {eligibleTier0Assets.length > 0 ? (
              <>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={handleSelectAllTier0}
                >
                  <CheckSquare className="h-3.5 w-3.5 text-[#059669]" />
                  {allTier0Selected
                    ? `Deselect Tier 0 (${eligibleTier0Assets.length})`
                    : `Select Tier 0 (${eligibleTier0Assets.length})`}
                </Button>

                <Button
                  variant={
                    selectedEligibleTier0Ids.length > 0 ? 'success' : 'outline'
                  }
                  size="xs"
                  loading={batchApproving}
                  disabled={selectedEligibleTier0Ids.length === 0}
                  onClick={() =>
                    void executeBatchApprove(selectedEligibleTier0Ids)
                  }
                >
                  <Zap className="h-3.5 w-3.5" />
                  Batch Approve Low-Risk
                  {selectedEligibleTier0Ids.length > 0 &&
                    ` (${selectedEligibleTier0Ids.length})`}
                  <kbd
                    className={cn(
                      'ml-0.5 px-1 py-0 rounded font-mono text-[10px]',
                      selectedEligibleTier0Ids.length > 0
                        ? 'bg-white/20 text-white'
                        : 'bg-[#F1F5F9] text-[#64748B] border border-[#E2E8F0]',
                    )}
                  >
                    a
                  </kbd>
                </Button>

                {selectedIds.size > selectedEligibleTier0Ids.length && (
                  <span className="text-[11px] text-[#64748B]">
                    ({selectedIds.size - selectedEligibleTier0Ids.length}{' '}
                    non-Tier-0 selected — requires individual workbench review)
                  </span>
                )}
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" />
                All Tier-0 fast-track submissions cleared.
              </span>
            )}
          </div>

          {/* Persona Lens Indicator */}
          {personaBannerText && (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[11.5px] text-[#334155]">
              <Filter className="h-3 w-3 text-[#2563EB] shrink-0" />
              <span className="font-semibold text-[#0F172A]">
                {personaBannerText.label}:
              </span>
              <span className="hidden sm:inline text-[#64748B]">
                {personaBannerText.detail}
              </span>
              {personaBannerText.canToggleAll && (
                <button
                  type="button"
                  onClick={() => setShowAllPersonaOverride((v) => !v)}
                  className="text-[#2563EB] hover:text-[#1D4ED8] font-medium hover:underline cursor-pointer whitespace-nowrap"
                >
                  {showAllPersonaOverride ? 'Restore Persona Filter' : 'Show All'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 4. Main Risk-Grouped Queue Body */}
      <div className="flex-1 px-4 py-4 space-y-4">
        {error ? (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#991B1B]">
                Could not load ClearPath Review Queue
              </p>
              <p className="text-xs text-[#B91C1C] mt-0.5">{error}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchAllData()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        ) : loading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="border border-[#E2E8F0] rounded-lg bg-white overflow-hidden"
              >
                <div className="h-10 bg-[#F8FAFC] border-b border-[#E2E8F0] px-4 flex items-center">
                  <div className="h-3.5 w-56 rounded bg-[#E2E8F0] animate-pulse" />
                </div>
                <div className="divide-y divide-[#F1F5F9]">
                  {Array.from({ length: 2 }).map((__, rIdx) => (
                    <div
                      key={rIdx}
                      className="h-12 px-4 flex items-center justify-between gap-4"
                    >
                      <div className="h-3.5 w-80 rounded bg-[#F1F5F9] animate-pulse" />
                      <div className="h-3.5 w-28 rounded bg-[#F1F5F9] animate-pulse" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="border border-[#E2E8F0] rounded-lg bg-white p-10 text-center space-y-2">
            <Sparkles className="h-6 w-6 text-[#059669] mx-auto" />
            <h3 className="text-sm font-semibold text-[#0F172A]">
              No matching marketing assets in queue
            </h3>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Adjust your product, channel, or status filters—or submit new
              copy through Shift-Left Pre-Flight.
            </p>
            <div className="pt-2 flex items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setProductFilter('ALL');
                  setChannelFilter('ALL');
                  setStatusFilter('ALL');
                  setSearchQuery('');
                  setShowAllPersonaOverride(true);
                }}
              >
                Show All Assets
              </Button>
              <Link
                href="/submit"
                className="h-8 px-3 rounded-md bg-[#0F172A] text-white text-xs font-medium inline-flex items-center hover:bg-[#1E293B]"
              >
                + New Pre-Flight Submission
              </Link>
            </div>
          </div>
        ) : (
          bandOrder.map((bandKey) => (
            <QueueTierGroup
              key={bandKey}
              config={QUEUE_BANDS[bandKey]}
              assets={groupedAssets[bandKey]}
              collapsed={collapsedBands[bandKey]}
              onToggleCollapse={() =>
                setCollapsedBands((prev) => ({
                  ...prev,
                  [bandKey]: !prev[bandKey],
                }))
              }
              focusedAssetId={focusedAssetId}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelect}
              onFocusRow={setFocusedAssetId}
              canQuickApprove={canApprove}
              quickApprovingId={quickApprovingId}
              onQuickApprove={(asset) => void executeBatchApprove([asset.id], asset)}
              rowRefs={rowRefs}
            />
          ))
        )}

        {/* Keyboard Navigation Footer Legend */}
        <footer className="pt-1 pb-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] font-mono text-[10px] text-[#0F172A]">
                j
              </kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] font-mono text-[10px] text-[#0F172A]">
                k
              </kbd>
              Navigate rows
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] font-mono text-[10px] text-[#0F172A]">
                Enter
              </kbd>
              Open Workbench
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] font-mono text-[10px] text-[#0F172A]">
                x
              </kbd>
              Toggle select
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#CBD5E1] font-mono text-[10px] text-[#0F172A]">
                a
              </kbd>
              Batch Approve Tier 0
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="outline" size="xs" mono>
              {filteredAssets.length} shown · {assets.length} total
            </Badge>
          </div>
        </footer>
      </div>
    </div>
  );
}
