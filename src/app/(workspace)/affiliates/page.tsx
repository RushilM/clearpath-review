'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, Globe, RefreshCw } from 'lucide-react';
import { Product, PRODUCT_LABELS } from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AssetSummaryDTO,
  DriftEventDTO,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  Input,
  Select,
} from '@/components/ui';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import {
  PartnerScorecardTable,
  type PartnerWatchlistRow,
} from '@/components/affiliates/PartnerScorecardTable';
import { DriftInspectorPane } from '@/components/affiliates/DriftInspectorPane';
import { ExpiringApprovalsTab } from '@/components/affiliates/ExpiringApprovalsTab';

interface AffiliatesApiResponse {
  partners: AffiliatePartnerDTO[];
  driftEvents: DriftEventDTO[];
  expiringAssets: AssetSummaryDTO[];
}

interface RateCardsApiResponse {
  rateCards?: RateCardEntryDTO[];
}

function inferPartnerProduct(
  partner: AffiliatePartnerDTO,
  linkedAssets: AssetSummaryDTO[],
): Product {
  const firstAsset = linkedAssets[0];
  if (firstAsset) return firstAsset.product;
  const slug = partner.slug.toLowerCase();
  if (slug.includes('mortgage') || slug.includes('home')) {
    return Product.MORTGAGE_PREQUAL;
  }
  if (slug.includes('card')) {
    return Product.CREDIT_CARD;
  }
  return Product.PERSONAL_LOAN;
}

function AffiliatesPageInner() {
  const searchParams = useSearchParams();
  const activeView =
    searchParams.get('tab') === 'expiring' ? 'expiring' : 'partners';

  const {
    actorName,
    actorRole,
    workspaceRevision,
    workspaceAssets,
    refreshWorkspaceCounts,
  } = useWorkspace();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [partners, setPartners] = React.useState<AffiliatePartnerDTO[]>([]);
  const [driftEvents, setDriftEvents] = React.useState<DriftEventDTO[]>([]);
  const [expiringAssets, setExpiringAssets] = React.useState<AssetSummaryDTO[]>(
    [],
  );
  const [rateCards, setRateCards] = React.useState<RateCardEntryDTO[]>([]);

  const [selectedPartnerId, setSelectedPartnerId] = React.useState<
    string | null
  >(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const [scanDialogOpen, setScanDialogOpen] = React.useState(false);
  const [customUrl, setCustomUrl] = React.useState(
    '/mock-affiliates/fastloans-review',
  );
  const [customPartnerId, setCustomPartnerId] = React.useState('');
  const [customUrlScanning, setCustomUrlScanning] = React.useState(false);

  const [rescanningAll, setRescanningAll] = React.useState(false);
  const [rescanningPartnerId, setRescanningPartnerId] = React.useState<
    string | null
  >(null);
  const [remediatingId, setRemediatingId] = React.useState<string | null>(null);

  const loadAffiliates = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const [affRes, rcRes] = await Promise.all([
        fetch('/api/affiliates', { cache: 'no-store', signal }),
        fetch('/api/policy/rate-card', { cache: 'no-store', signal }),
      ]);

      if (!affRes.ok) {
        const body = (await affRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          body.error || `Failed to load affiliates (HTTP ${affRes.status})`,
        );
      }

      const affData = (await affRes.json()) as AffiliatesApiResponse;
      setPartners(affData.partners ?? []);
      setDriftEvents(affData.driftEvents ?? []);
      setExpiringAssets(affData.expiringAssets ?? []);

      if (rcRes.ok) {
        const rcData = (await rcRes.json()) as
          | RateCardEntryDTO[]
          | RateCardsApiResponse;
        setRateCards(
          Array.isArray(rcData) ? rcData : (rcData.rateCards ?? []),
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch affiliate monitoring data.',
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadAffiliates(controller.signal);
    return () => controller.abort();
  }, [loadAffiliates, workspaceRevision]);

  const rateCardsByProduct = React.useMemo(() => {
    const map = new Map<Product, RateCardEntryDTO>();
    for (const rc of rateCards) {
      map.set(rc.product, rc);
    }
    return map;
  }, [rateCards]);

  const rows: PartnerWatchlistRow[] = React.useMemo(() => {
    return partners.map((partner) => {
      const linkedAssets = workspaceAssets.filter(
        (a) => a.affiliatePartnerId === partner.id,
      );
      const partnerDrifts = driftEvents.filter(
        (d) => d.affiliatePartnerId === partner.id,
      );
      const product = inferPartnerProduct(partner, linkedAssets);
      return {
        partner,
        product,
        productLabel: PRODUCT_LABELS[product],
        drifts: partnerDrifts,
        linkedAssets,
        rateCard: rateCardsByProduct.get(product) ?? null,
      };
    });
  }, [partners, workspaceAssets, driftEvents, rateCardsByProduct]);

  const selectedRow = React.useMemo(
    () => rows.find((r) => r.partner.id === selectedPartnerId) ?? null,
    [rows, selectedPartnerId],
  );

  const handleSelectPartner = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    setDrawerOpen(true);
  };

  const executeRescan = async (params: {
    partnerId?: string;
    url: string;
    partnerName?: string;
    silent?: boolean;
  }) => {
    const res = await fetch('/api/affiliates/rescan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partnerId: params.partnerId,
        url: params.url,
        actorName,
        actorRole,
      }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        body.error || `Live URL scan failed (HTTP ${res.status})`,
      );
    }

    const result = (await res.json()) as {
      driftEvent?: DriftEventDTO | null;
      cloakingDetected?: boolean;
      findingsCount?: number;
      summary?: string;
    };

    if (!params.silent) {
      await loadAffiliates();
      await refreshWorkspaceCounts();

      const targetPartnerId =
        result.driftEvent?.affiliatePartnerId ?? params.partnerId ?? null;
      if (targetPartnerId) {
        setSelectedPartnerId(targetPartnerId);
        setDrawerOpen(true);
      }

      if (result.cloakingDetected) {
        toast.warning(`Cloaking detected on ${params.partnerName || params.url}`, {
          description:
            result.summary ||
            'Quarantined hidden markup safely in the partner inspector.',
        });
      } else {
        toast.success(`Scanned ${params.partnerName || params.url}`, {
          description:
            result.summary ||
            `Completed live crawl (${result.findingsCount ?? 0} finding(s)).`,
        });
      }
    }

    return result;
  };

  const handleRescanPartner = async (partner: AffiliatePartnerDTO) => {
    setRescanningPartnerId(partner.id);
    try {
      await executeRescan({
        partnerId: partner.id,
        url: partner.monitoredUrl,
        partnerName: partner.name,
      });
    } catch (err) {
      toast.error(`Re-scan failed for ${partner.name}`, {
        description:
          err instanceof Error ? err.message : 'Unable to scan monitored URL.',
      });
    } finally {
      setRescanningPartnerId(null);
    }
  };

  const handleRescanAll = async () => {
    if (partners.length === 0) return;
    setRescanningAll(true);
    let flaggedCount = 0;
    let failedCount = 0;

    try {
      for (const partner of partners) {
        try {
          const result = await executeRescan({
            partnerId: partner.id,
            url: partner.monitoredUrl,
            partnerName: partner.name,
            silent: true,
          });
          if (result.cloakingDetected || (result.findingsCount ?? 0) > 0) {
            flaggedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
      }

      await loadAffiliates();
      await refreshWorkspaceCounts();

      if (failedCount > 0) {
        toast.warning(`Re-scanned ${partners.length - failedCount} partners`, {
          description: `${failedCount} scan(s) failed; ${flaggedCount} partner(s) have active findings.`,
        });
      } else if (flaggedCount > 0) {
        toast.warning(`Re-scanned all ${partners.length} partners`, {
          description: `${flaggedCount} partner(s) flagged with drift or compliance findings.`,
        });
      } else {
        toast.success(`Re-scanned all ${partners.length} partners`, {
          description: 'All monitored partner placements verified clean.',
        });
      }
    } finally {
      setRescanningAll(false);
    }
  };

  const handleCustomScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customUrl.trim();
    if (!trimmed) return;
    setCustomUrlScanning(true);
    try {
      await executeRescan({
        partnerId: customPartnerId || undefined,
        url: trimmed,
      });
      setScanDialogOpen(false);
    } catch (err) {
      toast.error('URL scan blocked or failed', {
        description:
          err instanceof Error ? err.message : 'Unable to scan URL.',
      });
    } finally {
      setCustomUrlScanning(false);
    }
  };

  const handleSendRemediation = async (
    drift: DriftEventDTO,
    noticeBody: string,
  ) => {
    setRemediatingId(drift.id);
    try {
      const res = await fetch(
        `/api/drift/${encodeURIComponent(drift.id)}/remediate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actorName,
            actorRole,
            noticeBody,
          }),
        },
      );

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Failed to send notice (HTTP ${res.status})`,
        );
      }

      await loadAffiliates();
      await refreshWorkspaceCounts();

      toast.success('Takedown notice sent', {
        description: `Logged in audit trail for ${drift.affiliatePartnerName || drift.assetCode} with a 4-hour SLA.`,
      });
    } catch (err) {
      toast.error('Could not send takedown notice', {
        description:
          err instanceof Error ? err.message : 'Unable to send notice.',
      });
    } finally {
      setRemediatingId(null);
    }
  };

  return (
    <div className="min-h-full bg-surface">
      {/* Quiet Top-Bar Actions */}
      <PageHeaderActions>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setScanDialogOpen(true)}
        >
          <Globe className="h-3.5 w-3.5 text-ink-tertiary" />
          Scan URL
        </Button>
        <Button
          variant="secondary"
          size="sm"
          loading={rescanningAll}
          disabled={loading || partners.length === 0}
          onClick={() => void handleRescanAll()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Re-Scan All
        </Button>
      </PageHeaderActions>

      {error && (
        <div className="mx-6 mt-4 p-3.5 rounded-lg bg-danger-bg border border-danger-border text-xs text-danger-text flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <Button
            variant="outline"
            size="xs"
            onClick={() => void loadAffiliates()}
          >
            Retry
          </Button>
        </div>
      )}

      {loading ? (
        <div className="p-6 space-y-2.5">
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-12 rounded-md border border-line-subtle bg-canvas animate-pulse"
            />
          ))}
        </div>
      ) : activeView === 'expiring' ? (
        <ExpiringApprovalsTab expiringAssets={expiringAssets} />
      ) : (
        <PartnerScorecardTable
          rows={rows}
          selectedPartnerId={drawerOpen ? selectedPartnerId : null}
          onSelectPartner={handleSelectPartner}
        />
      )}

      {/* 560px Partner Detail Slide-Over Sheet */}
      <DriftInspectorPane
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        partner={selectedRow?.partner ?? null}
        product={selectedRow?.product ?? null}
        drifts={selectedRow?.drifts ?? []}
        linkedAssets={selectedRow?.linkedAssets ?? []}
        rateCard={selectedRow?.rateCard ?? null}
        remediatingId={remediatingId}
        rescanning={
          Boolean(selectedRow) &&
          rescanningPartnerId === selectedRow?.partner.id
        }
        onSendRemediation={handleSendRemediation}
        onRescanPartner={handleRescanPartner}
      />

      {/* Scan Custom URL Radix Dialog */}
      <Dialog open={scanDialogOpen} onOpenChange={setScanDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Scan partner URL</DialogTitle>
            <DialogDescription>
              Crawl a live affiliate page to check displayed APRs, FTC
              disclosures, and hidden or cloaked HTML markup.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCustomScanSubmit}>
            <DialogBody className="space-y-4">
              <div>
                <FieldLabel htmlFor="custom-scan-url" required>
                  Page URL
                </FieldLabel>
                <Input
                  id="custom-scan-url"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="/mock-affiliates/fastloans-review or https://example.com/rates"
                  className="font-mono text-xs"
                />
                <p className="text-[11.5px] text-ink-tertiary mt-1.5 leading-relaxed">
                  Protected by SSRF validation (blocks private and metadata
                  ranges). Self-hosted{' '}
                  <span className="font-mono text-ink-secondary">
                    /mock-affiliates/*
                  </span>{' '}
                  pages scan deterministically.
                </p>
              </div>

              <div>
                <FieldLabel htmlFor="custom-scan-partner">
                  Associate with partner (optional)
                </FieldLabel>
                <Select
                  id="custom-scan-partner"
                  value={customPartnerId}
                  onChange={(e) => setCustomPartnerId(e.target.value)}
                >
                  <option value="">Auto-match by domain or slug</option>
                  {partners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </div>
            </DialogBody>

            <DialogFooter>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setScanDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={customUrlScanning}
                disabled={!customUrl.trim()}
              >
                Run scan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AffiliatesPage() {
  return (
    <React.Suspense
      fallback={
        <div className="p-6 text-xs text-ink-tertiary">
          Loading affiliate partners...
        </div>
      }
    >
      <AffiliatesPageInner />
    </React.Suspense>
  );
}
