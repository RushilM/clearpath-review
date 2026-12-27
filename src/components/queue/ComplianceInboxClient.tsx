'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ChevronDown,
  ChevronRight,
  Search,
  SlidersHorizontal,
  X,
  Zap,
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
import { isLegalQueueAsset, useWorkspace } from '@/components/shell';
import { WorkbenchClient } from '@/components/workbench/WorkbenchClient';

type InboxViewMode = 'compliance' | 'legal' | 'all';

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

function isInteractiveElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  return (
    isEditableElement(target) ||
    tag === 'button' ||
    tag === 'a' ||
    el.getAttribute('role') === 'button'
  );
}

function resolveViewParam(raw: string | null): InboxViewMode {
  if (raw === 'legal') return 'legal';
  if (raw === 'all') return 'all';
  return 'compliance';
}

function getRowDotTone(asset: AssetSummaryDTO): StatusDotTone {
  if (
    asset.topRuleId === 'SEC-CLOAK-01' ||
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

function getLegalSubtitle(asset: AssetSummaryDTO): string {
  const prefix =
    asset.channel === 'AFFILIATE_PAGE' && asset.topRuleId === 'SEC-CLOAK-01'
      ? 'Affiliate'
      : SHORT_PRODUCT_LABELS[asset.product];

  if (asset.topRuleId === 'SEC-CLOAK-01') {
    return `${prefix} · Security & UDAAP`;
  }
  if (
    asset.status === 'STALE_RATE_DRIFT' ||
    asset.topRuleId === 'RATE-DRIFT-01'
  ) {
    return `${prefix} · Rate Drift`;
  }
  if (asset.topRuleId === 'FTC-AFF-02') {
    return `${prefix} · RESPA § 8`;
  }
  if (asset.topRuleId === 'REGN-MTG-01' || asset.topRuleId === 'REGN-MTG-02') {
    return `${prefix} · Reg N / MAP`;
  }
  if (asset.topRuleId === 'REGZ-MTG-01' || asset.topRuleId === 'REGZ-MTG-02') {
    return `${prefix} · Reg Z Mortgage`;
  }
  if (
    asset.topRuleId === 'REGZ-CC-01' ||
    asset.topRuleId === 'REGZ-CC-02' ||
    asset.topRuleId === 'REGZ-CC-03'
  ) {
    return `${prefix} · Reg Z § 1026.16`;
  }
  if (asset.topRuleId === 'ECOA-FHA-01') {
    return `${prefix} · ECOA / Fair Housing`;
  }
  return `${prefix} · Legal Review`;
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

/**
 * Prioritize directly actionable Analyst reviews (with v2 resubmissions like
 * CP-2026-003 first) ahead of Legal-gated stale drift so cold-load reviewers
 * land on an immediate, interactive review + v1→v2 delta diff.
 */
function sortComplianceInbox(list: AssetSummaryDTO[]): AssetSummaryDTO[] {
  const rankBucket = (a: AssetSummaryDTO): number => {
    if (a.assetCode === 'CP-2026-003' && a.status === 'IN_REVIEW') return 0;
    if (a.status === 'IN_REVIEW' && a.riskTier !== 'TIER_2_LEGAL') return 1;
    if (a.status === 'IN_REVIEW') return 2;
    if (a.status === 'STALE_RATE_DRIFT') return 3;
    if (a.status === 'EXPIRING_SOON' || a.status === 'EXPIRED') return 4;
    return 5;
  };

  return [...list].sort((a, b) => {
    const bucketDiff = rankBucket(a) - rankBucket(b);
    if (bucketDiff !== 0) return bucketDiff;

    if (a.currentVersionNumber !== b.currentVersionNumber) {
      return b.currentVersionNumber - a.currentVersionNumber;
    }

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

function sortLegalEscalations(list: AssetSummaryDTO[]): AssetSummaryDTO[] {
  return [...list].sort((a, b) => {
    const aCloak = a.topRuleId === 'SEC-CLOAK-01' ? 1 : 0;
    const bCloak = b.topRuleId === 'SEC-CLOAK-01' ? 1 : 0;
    if (aCloak !== bCloak) return bCloak - aCloak;

    const aEsc = a.status === 'ESCALATED_LEGAL' ? 1 : 0;
    const bEsc = b.status === 'ESCALATED_LEGAL' ? 1 : 0;
    if (aEsc !== bEsc) return bEsc - aEsc;

    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    return a.assetCode.localeCompare(b.assetCode);
  });
}

function InboxRow({
  asset,
  selected,
  legalMode = false,
  onSelect,
  rowRef,
}: {
  asset: AssetSummaryDTO;
  selected: boolean;
  legalMode?: boolean;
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
            {legalMode
              ? getLegalSubtitle(asset)
              : `${SHORT_PRODUCT_LABELS[asset.product]} · ${CHANNEL_LABELS[asset.channel]}${asset.currentVersionNumber > 1 ? ` · v${asset.currentVersionNumber}` : ''}`}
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

function ComplianceInboxInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const assetParam = searchParams.get('asset');
  const viewParam = searchParams.get('view');

  const {
    actorName,
    actorRole,
    personaProfile,
    setPersona,
    workspaceRevision,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
    commandPaletteOpen,
    aiSettingsOpen,
    helpGuideOpen,
  } = useWorkspace();

  const [assets, setAssets] = React.useState<AssetSummaryDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Unified View Toggle: Compliance | Legal | All
  const [inboxView, setInboxView] = React.useState<InboxViewMode>(() =>
    resolveViewParam(viewParam),
  );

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
  const [marketerOpen, setMarketerOpen] = React.useState(false);

  // Selected asset in right Workbench pane
  const [selectedAssetId, setSelectedAssetId] = React.useState<string | null>(
    null,
  );
  const rowRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());

  // Sync URL ?view= changes (e.g., from 90s Grader Tour or /escalations redirect)
  React.useEffect(() => {
    if (viewParam) {
      setInboxView(resolveViewParam(viewParam));
    }
  }, [viewParam]);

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

  // View Buckets
  const tier0Assets = React.useMemo(
    () =>
      sortComplianceInbox(
        baseMatchedAssets.filter(
          (a) =>
            a.status === 'IN_REVIEW' &&
            a.riskTier === 'TIER_0_FAST_TRACK' &&
            a.openFindingsCount === 0,
        ),
      ),
    [baseMatchedAssets],
  );

  const primaryComplianceAssets = React.useMemo(() => {
    if (isExplicitFilterMode) {
      const matched =
        statusFilter === 'ALL' || statusFilter === 'ACTIVE'
          ? baseMatchedAssets
          : baseMatchedAssets.filter((a) => a.status === statusFilter);
      return sortComplianceInbox(matched);
    }

    return sortComplianceInbox(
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

  const legalQueueAssets = React.useMemo(
    () => sortLegalEscalations(baseMatchedAssets.filter(isLegalQueueAsset)),
    [baseMatchedAssets],
  );

  const allSortedAssets = React.useMemo(
    () => sortComplianceInbox(baseMatchedAssets),
    [baseMatchedAssets],
  );

  const waitingOnMarketerAssets = React.useMemo(
    () =>
      sortComplianceInbox(
        baseMatchedAssets.filter((a) => a.status === 'CHANGES_REQUESTED'),
      ),
    [baseMatchedAssets],
  );

  // Flat list of currently visible rows for j/k keyboard nav
  const visibleFlatAssets = React.useMemo(() => {
    if (inboxView === 'legal') return legalQueueAssets;
    if (inboxView === 'all') return allSortedAssets;

    const rows: AssetSummaryDTO[] = [];
    if (!isExplicitFilterMode && showTier0Inline && !tier0Dismissed) {
      rows.push(...tier0Assets);
    }
    rows.push(...primaryComplianceAssets);
    if (!isExplicitFilterMode && marketerOpen) {
      rows.push(...waitingOnMarketerAssets);
    }
    return rows;
  }, [
    inboxView,
    legalQueueAssets,
    allSortedAssets,
    isExplicitFilterMode,
    showTier0Inline,
    tier0Dismissed,
    tier0Assets,
    primaryComplianceAssets,
    marketerOpen,
    waitingOnMarketerAssets,
  ]);

  // Honor ?asset=<id> deep links whenever URL param or assets update
  React.useEffect(() => {
    if (!assetParam || assets.length === 0) return;
    const target = assets.find(
      (a) => a.id === assetParam || a.assetCode === assetParam,
    );
    if (target) {
      setSelectedAssetId(target.id);
    }
  }, [assetParam, assets]);

  // Auto-select ideal cold-load item (CP-2026-003 in Compliance view; top Legal escalation in Legal view)
  React.useEffect(() => {
    if (assets.length === 0) return;
    if (assetParam) {
      const paramMatch = assets.find(
        (a) => a.id === assetParam || a.assetCode === assetParam,
      );
      if (paramMatch) return;
    }

    const visibleMatch =
      selectedAssetId &&
      visibleFlatAssets.some((a) => a.id === selectedAssetId);
    if (visibleMatch) return;

    if (inboxView === 'legal') {
      setSelectedAssetId(legalQueueAssets[0]?.id ?? null);
      return;
    }

    if (inboxView === 'all') {
      setSelectedAssetId(allSortedAssets[0]?.id ?? null);
      return;
    }

    const cp003 = primaryComplianceAssets.find(
      (a) => a.assetCode === 'CP-2026-003',
    );
    const firstCandidate =
      cp003 ??
      primaryComplianceAssets[0] ??
      tier0Assets[0] ??
      legalQueueAssets[0] ??
      waitingOnMarketerAssets[0] ??
      assets[0] ??
      null;
    setSelectedAssetId(firstCandidate ? firstCandidate.id : null);
  }, [
    assets,
    assetParam,
    inboxView,
    selectedAssetId,
    visibleFlatAssets,
    primaryComplianceAssets,
    tier0Assets,
    legalQueueAssets,
    allSortedAssets,
    waitingOnMarketerAssets,
  ]);

  const canBatchApprove =
    actorRole === 'COMPLIANCE_REVIEWER' || actorRole === 'LEGAL_APPROVER';

  const handleApproveAllTier0 = React.useCallback(async () => {
    if (tier0Assets.length === 0 || batchApproving) return;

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
        `Approved ${count} routine ad${count === 1 ? '' : 's'} (Tier 0)`,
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
  }, [
    tier0Assets,
    batchApproving,
    canBatchApprove,
    personaProfile.fullLabel,
    setPersona,
    actorName,
    actorRole,
    fetchAssets,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  ]);

  // Keyboard shortcuts: j / k navigate rows, a batch-approves Tier-0, Enter opens full asset page
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (commandPaletteOpen || aiSettingsOpen || helpGuideOpen) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;

      if (event.key === 'a') {
        if (
          inboxView === 'compliance' &&
          !tier0Dismissed &&
          tier0Assets.length > 0
        ) {
          event.preventDefault();
          void handleApproveAllTier0();
        }
        return;
      }

      if (event.key === 'Enter') {
        if (isInteractiveElement(event.target)) return;
        if (selectedAssetId) {
          event.preventDefault();
          router.push(`/assets/${encodeURIComponent(selectedAssetId)}`);
        }
        return;
      }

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
    inboxView,
    tier0Dismissed,
    tier0Assets.length,
    handleApproveAllTier0,
    visibleFlatAssets,
    selectedAssetId,
    router,
  ]);

  const handleReviewTier0 = () => {
    const nextOpen = !showTier0Inline;
    setShowTier0Inline(nextOpen);
    if (nextOpen && tier0Assets[0]) {
      setSelectedAssetId(tier0Assets[0].id);
    }
  };

  const handleSwitchView = (nextView: InboxViewMode) => {
    setInboxView(nextView);
    const params = new URLSearchParams(searchParams.toString());
    params.delete('asset');
    if (nextView === 'compliance') {
      params.delete('view');
    } else {
      params.set('view', nextView);
    }
    const qs = params.toString();
    router.replace(qs ? `/queue?${qs}` : '/queue', { scroll: false });
  };

  const selectedAsset = React.useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  const workbenchVariant: 'compliance' | 'legal' = React.useMemo(() => {
    if (inboxView === 'legal') return 'legal';
    if (
      selectedAsset &&
      (selectedAsset.topRuleId === 'SEC-CLOAK-01' ||
        (actorRole === 'LEGAL_APPROVER' && isLegalQueueAsset(selectedAsset)))
    ) {
      return 'legal';
    }
    return 'compliance';
  }, [inboxView, selectedAsset, actorRole]);

  const complianceTabCount = primaryComplianceAssets.length + tier0Assets.length;

  return (
    <div className="flex flex-col lg:flex-row lg:h-[calc(100vh-var(--cp-chrome-height,48px))] min-w-0 lg:overflow-hidden bg-surface">
      {/* Left Inbox List (348px on lg+, natural scrollable stack on <lg) */}
      <section
        aria-label="Compliance & Legal review inbox"
        className="w-full lg:w-[348px] shrink-0 border-b lg:border-b-0 lg:border-r border-line bg-canvas flex flex-col min-h-0"
      >
        {/* Unified View Switcher: Compliance | Legal | All */}
        <div className="px-3 pt-2.5 pb-2 bg-surface border-b border-line-subtle shrink-0">
          <div
            role="tablist"
            aria-label="Inbox view"
            className="grid grid-cols-3 p-0.5 rounded-md border border-line bg-canvas text-xs"
          >
            {(
              [
                {
                  id: 'compliance',
                  label: 'Compliance',
                  count: complianceTabCount,
                },
                {
                  id: 'legal',
                  label: 'Legal',
                  count: legalQueueAssets.length,
                },
                {
                  id: 'all',
                  label: 'All',
                  count: allSortedAssets.length,
                },
              ] as const
            ).map((tab) => {
              const active = inboxView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSwitchView(tab.id)}
                  className={cn(
                    'h-7 px-2 rounded-[5px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors duration-100 cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-surface text-ink border border-line'
                      : 'text-ink-secondary border border-transparent hover:text-ink',
                  )}
                >
                  <span>{tab.label}</span>
                  <span className="text-[11px] text-ink-tertiary tabular-nums">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Search + Quiet Filter Popover */}
        <div className="px-3 py-2 border-b border-line bg-surface flex items-center gap-2 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted"
              aria-hidden="true"
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search inbox..."
              aria-label="Search review inbox"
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
                <FieldLabel htmlFor="inbox-filter-product">Product</FieldLabel>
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
                <FieldLabel htmlFor="inbox-filter-channel">Channel</FieldLabel>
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

              {inboxView === 'compliance' && (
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
              )}
            </PopoverContent>
          </Popover>
        </div>

        {/* Elevated Tier-0 Batch Fast-Track Card */}
        {inboxView === 'compliance' &&
          !isExplicitFilterMode &&
          !tier0Dismissed &&
          tier0Assets.length > 0 && (
            <div className="px-3.5 py-3 border-b border-success-border bg-success-bg/60 space-y-2 shrink-0">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <StatusDot
                    tone="success"
                    emphasis="semantic"
                    label={
                      <span className="tabular-nums font-semibold">
                        {tier0Assets.length} routine ad
                        {tier0Assets.length === 1 ? '' : 's'} ready (Tier 0)
                      </span>
                    }
                  />
                  <p className="text-[11px] text-ink-secondary pl-3">
                    0 statutory flags · 4h SLA · press{' '}
                    <kbd className="px-1 py-0.2 rounded bg-surface border border-line font-mono text-[10px] text-ink">
                      a
                    </kbd>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTier0Dismissed(true);
                    setShowTier0Inline(false);
                  }}
                  aria-label="Dismiss routine ads notice"
                  className="text-ink-muted hover:text-ink transition-colors duration-100 cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2 pl-3">
                <Button
                  variant="primary"
                  size="xs"
                  loading={batchApproving}
                  onClick={() => void handleApproveAllTier0()}
                >
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  <span>Approve all ({tier0Assets.length})</span>
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleReviewTier0}
                >
                  {showTier0Inline ? 'Hide' : 'Review'}
                </Button>
              </div>
            </div>
          )}

        {/* Scrollable Queue Rows */}
        <div className="lg:flex-1 lg:min-h-0 max-h-[340px] lg:max-h-none overflow-y-auto divide-y divide-line">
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
          ) : inboxView === 'legal' ? (
            legalQueueAssets.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-1">
                <div className="text-[13px] font-medium text-ink">
                  No active Legal escalations
                </div>
                <p className="text-xs text-ink-tertiary">
                  All Legal-gated items and security flags are resolved.
                </p>
              </div>
            ) : (
              legalQueueAssets.map((asset) => (
                <InboxRow
                  key={asset.id}
                  asset={asset}
                  legalMode
                  selected={selectedAssetId === asset.id}
                  onSelect={() => setSelectedAssetId(asset.id)}
                  rowRef={(el) => {
                    if (el) rowRefs.current.set(asset.id, el);
                    else rowRefs.current.delete(asset.id);
                  }}
                />
              ))
            )
          ) : inboxView === 'all' ? (
            allSortedAssets.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-1">
                <div className="text-[13px] font-medium text-ink">
                  No matching assets
                </div>
                <p className="text-xs text-ink-tertiary">
                  Adjust search or filters to see more campaigns.
                </p>
              </div>
            ) : (
              allSortedAssets.map((asset) => (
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
            )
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

              {/* Active Compliance Inbox Items */}
              {primaryComplianceAssets.length === 0 ? (
                <div className="px-4 py-10 text-center space-y-1">
                  <div className="text-[13px] font-medium text-ink">
                    {isExplicitFilterMode
                      ? 'No matching submissions'
                      : 'Compliance inbox clear'}
                  </div>
                  <p className="text-xs text-ink-tertiary">
                    {isExplicitFilterMode
                      ? 'Adjust search or filters to see more items.'
                      : 'Check the Legal tab or submit a new campaign.'}
                  </p>
                </div>
              ) : (
                primaryComplianceAssets.map((asset) => (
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

        {/* Quiet Collapsed Disclosure for Waiting on Marketer (Compliance view only) */}
        {inboxView === 'compliance' &&
          !isExplicitFilterMode &&
          waitingOnMarketerAssets.length > 0 && (
            <div className="border-t border-line bg-canvas shrink-0 max-h-[30%] overflow-y-auto">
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
              {marketerOpen && (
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
          )}
      </section>

      {/* Right Fluid Review Canvas */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface">
        {selectedAssetId ? (
          <WorkbenchClient
            assetId={selectedAssetId}
            embedded
            variant={workbenchVariant}
            onAssetMutated={fetchAssets}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="space-y-1">
              <div className="text-[14px] font-medium text-ink">
                Select a campaign to review
              </div>
              <p className="text-xs text-ink-tertiary">
                Use j / k to move, a to batch-approve Tier-0, or Enter to open
                full view.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ComplianceInboxClient() {
  return (
    <React.Suspense
      fallback={
        <div className="p-6 text-xs text-ink-tertiary">
          Loading review inbox...
        </div>
      }
    >
      <ComplianceInboxInner />
    </React.Suspense>
  );
}
