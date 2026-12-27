'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Search, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  AssetStatus,
  Channel,
  PRODUCT_LABELS,
  Product,
} from '@/lib/domain/enums';
import { validateAssetTransition } from '@/lib/domain/state-machine';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  StatusDot,
  type StatusDotTone,
} from '@/components/ui';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { TeamCoverageDrawer } from '@/components/queue/TeamCoverageDrawer';
import { WorkbenchClient } from '@/components/workbench/WorkbenchClient';
import { BoardCard, type BoardMoveOption } from './BoardCard';

interface BoardColumnDef {
  id: string;
  title: string;
  dotTone: StatusDotTone;
  statuses: readonly AssetStatus[];
  dropTargetStatus: AssetStatus;
  emptyLabel: string;
}

const BOARD_COLUMNS: readonly BoardColumnDef[] = [
  {
    id: 'IN_REVIEW',
    title: 'In Review',
    dotTone: 'info',
    statuses: [AssetStatus.IN_REVIEW, AssetStatus.DRAFT],
    dropTargetStatus: AssetStatus.IN_REVIEW,
    emptyLabel: 'No items in review',
  },
  {
    id: 'CHANGES_REQUESTED',
    title: 'Needs Revision',
    dotTone: 'warning',
    statuses: [AssetStatus.CHANGES_REQUESTED],
    dropTargetStatus: AssetStatus.CHANGES_REQUESTED,
    emptyLabel: 'Nothing waiting on marketing',
  },
  {
    id: 'ESCALATED_LEGAL',
    title: 'With Legal',
    dotTone: 'danger',
    statuses: [AssetStatus.ESCALATED_LEGAL],
    dropTargetStatus: AssetStatus.ESCALATED_LEGAL,
    emptyLabel: 'No legal escalations',
  },
  {
    id: 'DRIFT_EXPIRING',
    title: 'Drift & Expiring',
    dotTone: 'warning',
    statuses: [
      AssetStatus.STALE_RATE_DRIFT,
      AssetStatus.EXPIRING_SOON,
      AssetStatus.EXPIRED,
    ],
    dropTargetStatus: AssetStatus.STALE_RATE_DRIFT,
    emptyLabel: 'No drift or expiring items',
  },
  {
    id: 'APPROVED',
    title: 'Approved & Live',
    dotTone: 'success',
    statuses: [AssetStatus.APPROVED],
    dropTargetStatus: AssetStatus.APPROVED,
    emptyLabel: 'No approved campaigns',
  },
];

type SourceFilter = 'ALL' | 'OWNED' | 'AFFILIATE';

function getColumnIdForStatus(status: AssetStatus): string | null {
  for (const col of BOARD_COLUMNS) {
    if (col.statuses.includes(status)) return col.id;
  }
  return null;
}

function sortBoardCards(a: AssetSummaryDTO, b: AssetSummaryDTO): number {
  if (a.slaBreached !== b.slaBreached) return a.slaBreached ? -1 : 1;
  if (a.criticalFindingsCount !== b.criticalFindingsCount) {
    return b.criticalFindingsCount - a.criticalFindingsCount;
  }
  const aSla = a.slaDueAt ? new Date(a.slaDueAt).getTime() : Infinity;
  const bSla = b.slaDueAt ? new Date(b.slaDueAt).getTime() : Infinity;
  if (aSla !== bSla) return aSla - bSla;
  return a.assetCode.localeCompare(b.assetCode);
}

export function PipelineBoardClient() {
  const {
    persona,
    actorName,
    actorRole,
    reviewers,
    setPersona,
    setTeamDrawerOpen,
    refreshWorkspaceCounts,
    refreshReviewers,
    workspaceRevision,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [assets, setAssets] = React.useState<AssetSummaryDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Supervisor filters
  const [searchQuery, setSearchQuery] = React.useState('');
  const [sourceFilter, setSourceFilter] = React.useState<SourceFilter>('ALL');
  const [assigneeFilter, setAssigneeFilter] = React.useState<string>('ALL');
  const [productFilter, setProductFilter] = React.useState<string>('ALL');
  const [overdueOnly, setOverdueOnly] = React.useState(false);

  // Drag & drop state
  const [draggedAssetId, setDraggedAssetId] = React.useState<string | null>(null);
  const [hoverColumnId, setHoverColumnId] = React.useState<string | null>(null);
  const [transitioningId, setTransitioningId] = React.useState<string | null>(
    null,
  );

  // Slide-over inspection drawer
  const [selectedAssetId, setSelectedAssetId] = React.useState<string | null>(
    null,
  );

  const fetchAssets = React.useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/assets', { cache: 'no-store', signal });
      if (!res.ok) {
        throw new Error(`Unable to load pipeline requests (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { assets?: AssetSummaryDTO[] };
      setAssets(data.assets ?? []);
      setError(null);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(
        err instanceof Error ? err.message : 'Unable to load pipeline board.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void fetchAssets(controller.signal);
    return () => controller.abort();
  }, [fetchAssets, workspaceRevision]);

  const handleDataMutated = React.useCallback(async () => {
    await Promise.all([
      fetchAssets(),
      refreshWorkspaceCounts(),
      refreshReviewers(),
    ]);
  }, [fetchAssets, refreshWorkspaceCounts, refreshReviewers]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    sourceFilter !== 'ALL' ||
    assigneeFilter !== 'ALL' ||
    productFilter !== 'ALL' ||
    overdueOnly;

  const resetFilters = () => {
    setSearchQuery('');
    setSourceFilter('ALL');
    setAssigneeFilter('ALL');
    setProductFilter('ALL');
    setOverdueOnly(false);
  };

  const filteredAssets = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (
        sourceFilter === 'OWNED' &&
        asset.channel === Channel.AFFILIATE_PAGE
      ) {
        return false;
      }
      if (
        sourceFilter === 'AFFILIATE' &&
        asset.channel !== Channel.AFFILIATE_PAGE
      ) {
        return false;
      }
      if (assigneeFilter === 'UNASSIGNED' && asset.assignedTo !== null) {
        return false;
      }
      if (
        assigneeFilter !== 'ALL' &&
        assigneeFilter !== 'UNASSIGNED' &&
        asset.assignedTo !== assigneeFilter
      ) {
        return false;
      }
      if (productFilter !== 'ALL' && asset.product !== productFilter) {
        return false;
      }
      if (overdueOnly && !asset.slaBreached) {
        return false;
      }
      if (q) {
        const haystack = [
          asset.title,
          asset.assetCode,
          PRODUCT_LABELS[asset.product],
          asset.affiliatePartnerName ?? '',
          asset.assignedReviewerName ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    assets,
    searchQuery,
    sourceFilter,
    assigneeFilter,
    productFilter,
    overdueOnly,
  ]);

  const overdueTotal = React.useMemo(
    () => assets.filter((a) => a.slaBreached && a.status !== 'APPROVED').length,
    [assets],
  );

  const rejectedAssets = React.useMemo(
    () => filteredAssets.filter((a) => a.status === AssetStatus.REJECTED),
    [filteredAssets],
  );

  const columnCards = React.useMemo(() => {
    const map = new Map<string, AssetSummaryDTO[]>();
    for (const col of BOARD_COLUMNS) {
      map.set(col.id, []);
    }
    for (const asset of filteredAssets) {
      const colId = getColumnIdForStatus(asset.status);
      if (colId) {
        map.get(colId)?.push(asset);
      }
    }
    for (const col of BOARD_COLUMNS) {
      map.get(col.id)?.sort(sortBoardCards);
    }
    return map;
  }, [filteredAssets]);

  const draggedAsset = React.useMemo(
    () => assets.find((a) => a.id === draggedAssetId) ?? null,
    [assets, draggedAssetId],
  );

  const evaluateDrop = React.useCallback(
    (asset: AssetSummaryDTO, targetStatus: AssetStatus) => {
      return validateAssetTransition({
        fromStatus: asset.status,
        toStatus: targetStatus,
        actorRole,
        riskTier: asset.riskTier,
        openCriticalCount: asset.criticalFindingsCount,
      });
    },
    [actorRole],
  );

  const executeTransition = React.useCallback(
    async (
      asset: AssetSummaryDTO,
      targetStatus: AssetStatus,
      columnTitle: string,
    ) => {
      if (getColumnIdForStatus(asset.status) === getColumnIdForStatus(targetStatus)) {
        return;
      }

      const check = evaluateDrop(asset, targetStatus);
      if (!check.allowed) {
        const needsLegalRole =
          check.code === 'LEGAL_APPROVAL_REQUIRED' ||
          (check.code === 'ROLE_FORBIDDEN' &&
            asset.status === AssetStatus.ESCALATED_LEGAL &&
            targetStatus === AssetStatus.APPROVED);

        if (needsLegalRole) {
          toast.error('Legal Counsel sign-off required', {
            description:
              asset.criticalFindingsCount > 0
                ? `${asset.assetCode} has ${asset.criticalFindingsCount} open critical finding(s) and requires Legal Counsel review before approval.`
                : `${asset.assetCode} is escalated to Legal and can only be approved by Legal Counsel.`,
            action: {
              label: 'Switch to Legal',
              onClick: () =>
                setPersona('LEGAL_APPROVER', { stayOnCurrentPage: true }),
            },
          });
        } else if (check.code === 'OPEN_CRITICAL_FINDINGS') {
          toast.error('Blocked by open critical findings', {
            description: `Resolve or complete a Legal override for ${asset.criticalFindingsCount} open critical finding(s) on ${asset.assetCode} before approving.`,
            action: {
              label: 'Inspect',
              onClick: () => setSelectedAssetId(asset.id),
            },
          });
        } else {
          toast.error('Move blocked by compliance guardrail', {
            description: `${asset.assetCode} cannot move directly to ${columnTitle} from its current stage.`,
            action: {
              label: 'Inspect',
              onClick: () => setSelectedAssetId(asset.id),
            },
          });
        }
        return;
      }

      setTransitioningId(asset.id);
      try {
        const res = await fetch(
          `/api/assets/${encodeURIComponent(asset.id)}/transition`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              toStatus: targetStatus,
              actorName,
              actorRole,
              note: `Moved to ${columnTitle} via Supervisor Pipeline Board.`,
            }),
          },
        );

        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          asset?: AssetSummaryDTO;
        };

        if (!res.ok) {
          toast.error('Compliance guardrail blocked move', {
            description:
              body.error ||
              `Cannot transition ${asset.assetCode} to ${columnTitle}.`,
            action: {
              label: 'Inspect',
              onClick: () => setSelectedAssetId(asset.id),
            },
          });
          return;
        }

        if (body.asset) {
          const updated = body.asset;
          setAssets((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item)),
          );
        } else {
          await fetchAssets();
        }

        await Promise.all([refreshWorkspaceCounts(), refreshReviewers()]);
        bumpWorkspaceRevision();

        toast.success(`Moved to ${columnTitle}`, {
          description: `${asset.title} · logged in audit trail.`,
        });
      } catch (err) {
        toast.error('Unable to move request', {
          description:
            err instanceof Error ? err.message : 'Network error occurred.',
        });
      } finally {
        setTransitioningId(null);
      }
    },
    [
      actorName,
      actorRole,
      bumpWorkspaceRevision,
      evaluateDrop,
      fetchAssets,
      refreshReviewers,
      refreshWorkspaceCounts,
      setPersona,
    ],
  );

  const handleDragStart = React.useCallback(
    (e: React.DragEvent<HTMLDivElement>, asset: AssetSummaryDTO) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', asset.id);
      setDraggedAssetId(asset.id);
    },
    [],
  );

  const handleDragEnd = React.useCallback(() => {
    setDraggedAssetId(null);
    setHoverColumnId(null);
  }, []);

  const handleColumnDragOver = React.useCallback(
    (e: React.DragEvent<HTMLElement>, colId: string) => {
      e.preventDefault();
      if (hoverColumnId !== colId) {
        setHoverColumnId(colId);
      }
    },
    [hoverColumnId],
  );

  const handleColumnDrop = React.useCallback(
    (e: React.DragEvent<HTMLElement>, col: BoardColumnDef) => {
      e.preventDefault();
      const droppedId =
        e.dataTransfer.getData('text/plain') || draggedAssetId;
      setDraggedAssetId(null);
      setHoverColumnId(null);
      if (!droppedId) return;
      const asset = assets.find((a) => a.id === droppedId);
      if (!asset) return;
      void executeTransition(asset, col.dropTargetStatus, col.title);
    },
    [assets, draggedAssetId, executeTransition],
  );

  const selectedAsset = React.useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  return (
    <div className="h-[calc(100vh-48px)] flex flex-col overflow-hidden bg-surface">
      <PageHeaderActions>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setTeamDrawerOpen(true)}
          className="text-ink-secondary hover:text-ink"
        >
          <Users className="h-3.5 w-3.5 text-ink-tertiary" aria-hidden="true" />
          <span>Team</span>
        </Button>
      </PageHeaderActions>

      {/* Slim 44px Supervisor Filter Toolbar */}
      <div className="min-h-11 px-4 lg:px-6 py-2 border-b border-line-subtle bg-surface flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Compact Search */}
          <div className="relative w-[200px]">
            <Search
              className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter requests..."
              aria-label="Filter board requests"
              className="w-full h-7 pl-8 pr-2.5 rounded-md border border-line bg-canvas text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:border-focus focus:bg-surface transition-colors duration-100"
            />
          </div>

          {/* Source Segmented Filter */}
          <div
            role="group"
            aria-label="Filter by source"
            className="inline-flex items-center h-7 p-0.5 rounded-md border border-line bg-canvas text-xs"
          >
            {(
              [
                ['ALL', 'All'],
                ['OWNED', 'Owned'],
                ['AFFILIATE', 'Affiliates'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setSourceFilter(value)}
                className={cn(
                  'h-6 px-2 rounded-[4px] font-medium transition-colors duration-100 cursor-pointer',
                  sourceFilter === value
                    ? 'bg-surface text-ink border border-line-subtle'
                    : 'text-ink-secondary hover:text-ink',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Assignee Filter */}
          <Select
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="h-7 py-0 px-2.5 text-xs w-[144px] bg-canvas"
          >
            <option value="ALL">All reviewers</option>
            {reviewers.map((rev) => (
              <option key={rev.id} value={rev.id}>
                {rev.name}
              </option>
            ))}
            <option value="UNASSIGNED">Unassigned</option>
          </Select>

          {/* Product Filter */}
          <Select
            aria-label="Filter by product"
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="h-7 py-0 px-2.5 text-xs w-[148px] bg-canvas"
          >
            <option value="ALL">All products</option>
            <option value={Product.PERSONAL_LOAN}>Personal Loans</option>
            <option value={Product.CREDIT_CARD}>Credit Cards</option>
            <option value={Product.MORTGAGE_PREQUAL}>Mortgage Pre-Qual</option>
          </Select>

          {/* Overdue Only Toggle */}
          <button
            type="button"
            onClick={() => setOverdueOnly((v) => !v)}
            aria-pressed={overdueOnly}
            className={cn(
              'h-7 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors duration-100 cursor-pointer tabular-nums',
              overdueOnly
                ? 'bg-danger-bg border-danger-border text-danger-text'
                : 'bg-canvas border-line text-ink-secondary hover:text-ink hover:border-line-strong',
            )}
          >
            <StatusDot tone={overdueTotal > 0 ? 'danger' : 'neutral'} />
            <span>Overdue ({overdueTotal})</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="h-7 px-2 rounded-md text-xs text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>

        {/* Right Summary & Optional Rejected Popover */}
        <div className="flex items-center gap-3 shrink-0">
          {rejectedAssets.length > 0 && (
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="h-7 px-2.5 rounded-md border border-line bg-canvas text-xs text-ink-secondary hover:text-ink hover:border-line-strong transition-colors duration-100 tabular-nums cursor-pointer"
                >
                  Rejected ({rejectedAssets.length})
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-2 space-y-1">
                <div className="px-2 py-1 text-xs font-medium text-ink-tertiary">
                  Rejected requests
                </div>
                {rejectedAssets.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedAssetId(item.id)}
                    className="w-full px-2 py-1.5 rounded-md text-left hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
                  >
                    <div className="text-xs font-medium text-ink truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-ink-tertiary tabular-nums">
                      {item.assetCode}
                    </div>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          )}

          <span className="text-xs text-ink-tertiary tabular-nums whitespace-nowrap">
            {filteredAssets.length}{' '}
            {filteredAssets.length === 1 ? 'request' : 'requests'}
          </span>
        </div>
      </div>

      {/* Board Columns Area */}
      {error ? (
        <div className="p-8 max-w-lg mx-auto text-center space-y-3">
          <p className="text-sm font-medium text-ink">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void fetchAssets()}>
            Retry
          </Button>
        </div>
      ) : loading ? (
        <div className="flex-1 overflow-x-auto bg-canvas px-4 lg:px-6 py-4">
          <div className="grid grid-cols-5 min-w-[1140px] gap-3.5 h-full">
            {BOARD_COLUMNS.map((col) => (
              <div
                key={col.id}
                className="rounded-lg border border-line-subtle bg-surface-subtle/60 p-3 space-y-2.5"
              >
                <div className="h-4 w-24 rounded bg-surface-active" />
                <div className="h-24 rounded-lg bg-surface border border-line-subtle" />
                <div className="h-24 rounded-lg bg-surface border border-line-subtle" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-x-auto overflow-y-hidden bg-canvas px-4 lg:px-6 py-4">
          <div className="grid grid-cols-5 min-w-[1140px] gap-3.5 h-full">
            {BOARD_COLUMNS.map((col) => {
              const cards = columnCards.get(col.id) ?? [];
              const isHover = hoverColumnId === col.id;
              const draggedFromSameCol =
                draggedAsset !== null &&
                getColumnIdForStatus(draggedAsset.status) === col.id;

              const dropEvaluation =
                draggedAsset && !draggedFromSameCol
                  ? evaluateDrop(draggedAsset, col.dropTargetStatus)
                  : null;

              const showValidDrop =
                isHover && dropEvaluation !== null && dropEvaluation.allowed;
              const showBlockedDrop =
                isHover && dropEvaluation !== null && !dropEvaluation.allowed;

              return (
                <section
                  key={col.id}
                  aria-label={`${col.title} column`}
                  onDragOver={(e) => handleColumnDragOver(e, col.id)}
                  onDragLeave={() => {
                    if (hoverColumnId === col.id) setHoverColumnId(null);
                  }}
                  onDrop={(e) => handleColumnDrop(e, col)}
                  className={cn(
                    'flex flex-col h-full min-h-0 rounded-lg border transition-colors duration-100',
                    showValidDrop &&
                      'border-focus bg-focus-soft/40 ring-1 ring-focus/30',
                    showBlockedDrop &&
                      'border-danger-border bg-danger-bg/40 ring-1 ring-danger-border',
                    !showValidDrop &&
                      !showBlockedDrop &&
                      'border-line-subtle bg-surface-subtle/60',
                  )}
                >
                  {/* Column Header */}
                  <div className="px-3 py-2.5 border-b border-line-subtle flex items-center justify-between gap-2 shrink-0">
                    <StatusDot
                      tone={col.dotTone}
                      label={col.title}
                      className="text-[13px] font-medium text-ink"
                    />
                    <span className="text-xs text-ink-tertiary tabular-nums">
                      {cards.length}
                    </span>
                  </div>

                  {/* Card Stack */}
                  <div className="flex-1 overflow-y-auto p-2 space-y-2">
                    {cards.length === 0 ? (
                      <div className="h-24 rounded-md border border-dashed border-line flex items-center justify-center px-3 text-center text-xs text-ink-muted">
                        {col.emptyLabel}
                      </div>
                    ) : (
                      cards.map((asset) => {
                        const moveOptions: BoardMoveOption[] = BOARD_COLUMNS
                          .filter((targetCol) => targetCol.id !== col.id)
                          .map((targetCol) => {
                            const res = evaluateDrop(
                              asset,
                              targetCol.dropTargetStatus,
                            );
                            return {
                              columnId: targetCol.id,
                              label: targetCol.title,
                              targetStatus: targetCol.dropTargetStatus,
                              allowed: res.allowed,
                              reason: res.reason,
                            };
                          });

                        return (
                          <BoardCard
                            key={asset.id}
                            asset={asset}
                            dragging={draggedAssetId === asset.id}
                            transitioning={transitioningId === asset.id}
                            moveOptions={moveOptions}
                            onDragStart={handleDragStart}
                            onDragEnd={handleDragEnd}
                            onOpen={setSelectedAssetId}
                            onMove={(a, status, label) => {
                              void executeTransition(a, status, label);
                            }}
                          />
                        );
                      })
                    )}
                  </div>

                  {/* Subtle Drag Hint Footer */}
                  {(showValidDrop || showBlockedDrop) && (
                    <div
                      className={cn(
                        'px-3 py-2 border-t text-[11px] font-medium shrink-0',
                        showValidDrop
                          ? 'border-focus/20 text-focus bg-focus-soft/60'
                          : 'border-danger-border text-danger-text bg-danger-bg',
                      )}
                    >
                      {showValidDrop
                        ? `Drop to move to ${col.title}`
                        : 'Blocked by compliance guardrail'}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Slide-Over Inspection Sheet (Full Embedded Workbench) */}
      <Sheet
        open={selectedAssetId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedAssetId(null);
        }}
      >
        <SheetContent
          width="xl"
          showCloseButton={false}
          className="p-0 flex flex-col"
        >
          <SheetTitle className="sr-only">
            {selectedAsset?.title ?? 'Inspect request'}
          </SheetTitle>
          <SheetDescription className="sr-only">
            Inspect compliance copy, findings, version changes, and record decisions.
          </SheetDescription>

          {/* Compact 44px Drawer Strip */}
          <div className="h-11 px-4 border-b border-line bg-canvas flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-medium text-ink-tertiary tabular-nums">
                {selectedAsset?.assetCode ?? 'Request'}
              </span>
              {selectedAsset?.assignedReviewerName && (
                <>
                  <span className="text-ink-muted">·</span>
                  <span className="text-xs text-ink-tertiary truncate">
                    {selectedAsset.assignedReviewerName}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {selectedAssetId && (
                <Link
                  href={`/assets/${encodeURIComponent(selectedAssetId)}`}
                  className="h-7 px-2 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-hover inline-flex items-center gap-1 transition-colors duration-100"
                >
                  <span>Full page</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              )}
              <button
                type="button"
                onClick={() => setSelectedAssetId(null)}
                aria-label="Close inspection panel"
                className="h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {selectedAssetId && (
              <WorkbenchClient
                assetId={selectedAssetId}
                embedded
                variant={
                  persona === 'LEGAL_APPROVER' ? 'legal' : 'compliance'
                }
                onAssetMutated={handleDataMutated}
              />
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Reused Team Coverage OOO Slide-Over */}
      <TeamCoverageDrawer onMutated={handleDataMutated} />
    </div>
  );
}
