'use client';

import * as React from 'react';
import type { AssetSummaryDTO } from '@/lib/domain/types';
import { type Product } from '@/lib/domain/enums';
import { cn } from '@/lib/utils';
import { Button, StatusDot, type StatusDotTone } from '@/components/ui';
import { useWorkspace } from '@/components/shell';
import { WorkbenchClient } from '@/components/workbench/WorkbenchClient';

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

function isLegalQueueItem(asset: AssetSummaryDTO): boolean {
  if (asset.status === 'ESCALATED_LEGAL') return true;
  if (
    asset.status === 'APPROVED' ||
    asset.status === 'REJECTED' ||
    asset.status === 'CHANGES_REQUESTED'
  ) {
    return false;
  }
  return (
    asset.riskTier === 'TIER_2_LEGAL' ||
    asset.status === 'STALE_RATE_DRIFT' ||
    asset.criticalFindingsCount > 0
  );
}

function getLegalSubtitle(asset: AssetSummaryDTO): string {
  const prefix =
    asset.channel === 'AFFILIATE_PAGE' && asset.topRuleId === 'SEC-CLOAK-01'
      ? 'Affiliate'
      : SHORT_PRODUCT_LABELS[asset.product];

  if (asset.topRuleId === 'SEC-CLOAK-01') {
    return `${prefix} · Security & UDAAP`;
  }
  if (asset.status === 'STALE_RATE_DRIFT' || asset.topRuleId === 'RATE-DRIFT-01') {
    return `${prefix} · Rate Drift`;
  }
  if (asset.topRuleId === 'FTC-RESPA-01') {
    return `${prefix} · RESPA § 8`;
  }
  if (asset.topRuleId === 'REGN-MTG-01' || asset.topRuleId === 'REGN-MTG-02') {
    return `${prefix} · Reg N / MAP`;
  }
  if (asset.topRuleId === 'REGZ-MTG-01') {
    return `${prefix} · Reg Z Mortgage`;
  }
  if (asset.topRuleId === 'REGZ-CC-01' || asset.topRuleId === 'REGZ-CC-02') {
    return `${prefix} · Reg Z § 1026.16`;
  }
  if (asset.topRuleId === 'ECOA-FHA-01') {
    return `${prefix} · ECOA / Fair Housing`;
  }
  return `${prefix} · Legal Review`;
}

function getLegalDotTone(asset: AssetSummaryDTO): StatusDotTone {
  if (
    asset.topRuleId === 'SEC-CLOAK-01' ||
    asset.slaBreached ||
    asset.criticalFindingsCount >= 2
  ) {
    return 'danger';
  }
  if (
    asset.criticalFindingsCount > 0 ||
    asset.status === 'STALE_RATE_DRIFT' ||
    asset.highFindingsCount > 0
  ) {
    return 'warning';
  }
  return 'neutral';
}

export function LegalEscalationsClient() {
  const {
    workspaceRevision,
    commandPaletteOpen,
    aiSettingsOpen,
    helpGuideOpen,
    teamDrawerOpen,
  } = useWorkspace();

  const [assets, setAssets] = React.useState<AssetSummaryDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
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
        throw new Error(`Failed to load escalations (HTTP ${res.status})`);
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
      setError(
        err instanceof Error ? err.message : 'Unable to load escalations.',
      );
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

  const escalatedAssets = React.useMemo(() => {
    return assets.filter(isLegalQueueItem).sort((a, b) => {
      // Cloaked / adversarial security escalations first
      const aCloak = a.topRuleId === 'SEC-CLOAK-01' ? 1 : 0;
      const bCloak = b.topRuleId === 'SEC-CLOAK-01' ? 1 : 0;
      if (aCloak !== bCloak) return bCloak - aCloak;

      const aEsc = a.status === 'ESCALATED_LEGAL' ? 1 : 0;
      const bEsc = b.status === 'ESCALATED_LEGAL' ? 1 : 0;
      if (aEsc !== bEsc) return bEsc - aEsc;

      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
      return a.assetCode.localeCompare(b.assetCode);
    });
  }, [assets]);

  // Select first escalated item by default or when current selection leaves queue
  React.useEffect(() => {
    if (escalatedAssets.length === 0) {
      setSelectedAssetId(null);
      return;
    }
    const stillVisible =
      selectedAssetId &&
      escalatedAssets.some((a) => a.id === selectedAssetId);
    if (!stillVisible) {
      setSelectedAssetId(escalatedAssets[0].id);
    }
  }, [escalatedAssets, selectedAssetId]);

  // Keyboard navigation: j / k moves cleanly across escalations list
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
      if (escalatedAssets.length === 0) return;

      if (event.key === 'j') {
        event.preventDefault();
        const idx = selectedAssetId
          ? escalatedAssets.findIndex((a) => a.id === selectedAssetId)
          : -1;
        const nextIdx = idx < escalatedAssets.length - 1 ? idx + 1 : 0;
        const next = escalatedAssets[nextIdx];
        if (next) {
          setSelectedAssetId(next.id);
          rowRefs.current
            .get(next.id)
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      } else if (event.key === 'k') {
        event.preventDefault();
        const idx = selectedAssetId
          ? escalatedAssets.findIndex((a) => a.id === selectedAssetId)
          : escalatedAssets.length;
        const prevIdx = idx > 0 ? idx - 1 : escalatedAssets.length - 1;
        const prev = escalatedAssets[prevIdx];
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
    escalatedAssets,
    selectedAssetId,
  ]);

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-48px)] min-w-0 overflow-hidden bg-surface">
      {/* Left Legal Escalations List (340px) */}
      <section
        aria-label="Legal escalations queue"
        className="w-full lg:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-line bg-canvas flex flex-col min-h-0 max-h-[40vh] lg:max-h-none"
      >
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
          ) : escalatedAssets.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-1">
              <div className="text-[13px] font-medium text-ink">
                No active escalations
              </div>
              <p className="text-xs text-ink-tertiary">
                All Legal-gated items and critical escalations are resolved.
              </p>
            </div>
          ) : (
            escalatedAssets.map((asset) => {
              const selected = selectedAssetId === asset.id;
              return (
                <button
                  key={asset.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(asset.id, el);
                    else rowRefs.current.delete(asset.id);
                  }}
                  type="button"
                  aria-selected={selected}
                  onClick={() => setSelectedAssetId(asset.id)}
                  className={cn(
                    'w-full min-h-[56px] text-left px-4 py-3 flex items-start gap-2.5 border-l-2 transition-colors duration-100 cursor-pointer',
                    selected
                      ? 'bg-surface border-l-primary'
                      : 'bg-transparent border-l-transparent hover:bg-surface/75',
                  )}
                >
                  <StatusDot
                    tone={getLegalDotTone(asset)}
                    className="mt-1.5 shrink-0"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[13.5px] font-medium text-ink leading-snug line-clamp-2">
                      {asset.title}
                    </div>
                    <div className="text-[12px] text-ink-tertiary truncate">
                      {getLegalSubtitle(asset)}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Executive Legal Canvas */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface">
        {selectedAssetId ? (
          <WorkbenchClient
            assetId={selectedAssetId}
            embedded
            variant="legal"
            onAssetMutated={fetchAssets}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-center">
            <div className="space-y-1">
              <div className="text-[14px] font-medium text-ink">
                No escalations awaiting Legal review
              </div>
              <p className="text-xs text-ink-tertiary">
                High-risk escalations and affiliate security flags appear here.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
