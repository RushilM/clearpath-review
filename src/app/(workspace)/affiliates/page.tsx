'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Globe,
  Radar,
  RefreshCw,
  Users,
} from 'lucide-react';
import type {
  AffiliatePartnerDTO,
  AssetSummaryDTO,
  DriftEventDTO,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Button,
  Card,
  CardContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';
import { PartnerScorecardTable } from '@/components/affiliates/PartnerScorecardTable';
import { DriftInspectorPane } from '@/components/affiliates/DriftInspectorPane';
import { ExpiringApprovalsTab } from '@/components/affiliates/ExpiringApprovalsTab';

interface AffiliatesApiResponse {
  partners: AffiliatePartnerDTO[];
  driftEvents: DriftEventDTO[];
  expiringAssets: AssetSummaryDTO[];
}

export default function AffiliatesPage() {
  const { toast } = useToast();
  const {
    actorName,
    actorRole,
    workspaceRevision,
    markStepDone,
    refreshWorkspaceCounts,
  } = useWorkspace();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [partners, setPartners] = React.useState<AffiliatePartnerDTO[]>([]);
  const [driftEvents, setDriftEvents] = React.useState<DriftEventDTO[]>([]);
  const [expiringAssets, setExpiringAssets] = React.useState<AssetSummaryDTO[]>(
    [],
  );

  const [activeTab, setActiveTab] = React.useState<'scorecard' | 'expiring'>(
    'scorecard',
  );
  const [selectedDriftId, setSelectedDriftId] = React.useState<string | null>(
    null,
  );
  const [selectedPartnerId, setSelectedPartnerId] = React.useState<
    string | null
  >(null);

  const [rescanningPartnerId, setRescanningPartnerId] = React.useState<
    string | null
  >(null);
  const [customUrlScanning, setCustomUrlScanning] = React.useState(false);
  const [remediatingId, setRemediatingId] = React.useState<string | null>(null);

  const loadAffiliates = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const res = await fetch('/api/affiliates', {
        cache: 'no-store',
        signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Failed to load affiliates (HTTP ${res.status})`,
        );
      }
      const data = (await res.json()) as AffiliatesApiResponse;
      const nextPartners = data.partners ?? [];
      const nextDrifts = data.driftEvents ?? [];
      const nextExpiring = data.expiringAssets ?? [];

      setPartners(nextPartners);
      setDriftEvents(nextDrifts);
      setExpiringAssets(nextExpiring);

      setSelectedDriftId((prev) => {
        if (prev && nextDrifts.some((d) => d.id === prev)) return prev;
        const cloakingFirst = nextDrifts.find(
          (d) =>
            d.driftType === 'CLOAKED_MARKUP' && d.status !== 'RESOLVED',
        );
        const openFirst = nextDrifts.find((d) => d.status === 'OPEN');
        return (cloakingFirst ?? openFirst ?? nextDrifts[0])?.id ?? null;
      });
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

  const partnersById = React.useMemo(() => {
    const map = new Map<string, AffiliatePartnerDTO>();
    for (const p of partners) map.set(p.id, p);
    return map;
  }, [partners]);

  const openDriftCount = React.useMemo(
    () =>
      driftEvents.filter(
        (d) => d.status === 'OPEN' || d.status === 'REMEDIATION_SENT',
      ).length,
    [driftEvents],
  );

  const expiringWithin14dCount = React.useMemo(() => {
    const now = Date.now();
    return expiringAssets.filter((a) => {
      if (a.status === 'EXPIRED' || a.status === 'EXPIRING_SOON') return true;
      if (!a.expiresAt) return false;
      const days = (new Date(a.expiresAt).getTime() - now) / 86_400_000;
      return days <= 14;
    }).length;
  }, [expiringAssets]);

  const handleSelectPartnerDrift = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    const matchingDrift = driftEvents.find(
      (d) => d.affiliatePartnerId === partnerId,
    );
    if (matchingDrift) {
      setSelectedDriftId(matchingDrift.id);
    }
  };

  const executeRescan = async (params: {
    partnerId?: string;
    url: string;
    partnerName?: string;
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

    await loadAffiliates();
    await refreshWorkspaceCounts();

    if (result.driftEvent?.id) {
      setSelectedDriftId(result.driftEvent.id);
    }
    if (result.cloakingDetected) {
      markStepDone('affiliate-cloak-scan');
    }

    toast({
      title: `Re-scanned ${params.partnerName || params.url}`,
      description:
        result.summary ||
        (result.cloakingDetected
          ? 'Detected Cloaked / Adversarial Markup (SEC-CLOAK-01) — quarantined safely in Live Drift Inspector.'
          : `Completed live crawl (${result.findingsCount ?? 0} compliance finding(s)).`),
      variant: result.cloakingDetected ? 'warning' : 'success',
    });
  };

  const handleRescanPartner = async (partner: AffiliatePartnerDTO) => {
    setRescanningPartnerId(partner.id);
    try {
      await executeRescan({
        partnerId: partner.id,
        url: partner.monitoredUrl,
        partnerName: partner.name,
      });
      setSelectedPartnerId(partner.id);
    } catch (err) {
      toast({
        title: `Re-scan failed for ${partner.name}`,
        description:
          err instanceof Error ? err.message : 'Unable to scan monitored URL.',
        variant: 'error',
      });
    } finally {
      setRescanningPartnerId(null);
    }
  };

  const handleScanCustomUrl = async (url: string, partnerId?: string) => {
    setCustomUrlScanning(true);
    try {
      await executeRescan({
        partnerId,
        url,
      });
    } catch (err) {
      toast({
        title: 'Custom URL scan blocked or failed',
        description:
          err instanceof Error ? err.message : 'Unable to scan external URL.',
        variant: 'error',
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
          body.error || `Failed to log remediation notice (HTTP ${res.status})`,
        );
      }

      markStepDone('affiliate-cloak-scan');
      await loadAffiliates();
      await refreshWorkspaceCounts();

      toast({
        title: 'Remediation notice issued & audit-logged',
        description: `Partner notice recorded for ${drift.affiliatePartnerName || drift.assetCode} with 4-hour remediation SLA.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Remediation notice failed',
        description:
          err instanceof Error ? err.message : 'Unable to send notice.',
        variant: 'error',
      });
    } finally {
      setRemediatingId(null);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            Affiliates &amp; Post-Approval Drift Monitor
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Continuous third-party marketing oversight: live URL drift diffs,
            FTC cloaking quarantine, scoped partner remediation portals, and
            promotional approval expirations.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadAffiliates()}
          loading={loading}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </Button>
      </div>

      {/* Top 4-Card Status Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card>
          <CardContent className="py-3 px-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                Active Partners
              </div>
              <div className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {partners.length}
              </div>
            </div>
            <div className="h-9 w-9 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#475569]">
              <Users className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="py-3 px-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                Monitored Live URLs
              </div>
              <div className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {partners.filter((p) => Boolean(p.monitoredUrl)).length}
              </div>
            </div>
            <div className="h-9 w-9 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#475569]">
              <Globe className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={cn(
            openDriftCount > 0 && 'border-[#FECACA] bg-[#FEF2F2]/40',
          )}
        >
          <CardContent className="py-3 px-4 flex items-center justify-between">
            <div>
              <div
                className={cn(
                  'text-[11px] font-medium uppercase tracking-wider',
                  openDriftCount > 0 ? 'text-[#B91C1C]' : 'text-[#64748B]',
                )}
              >
                Open Drift Alerts
              </div>
              <div
                className={cn(
                  'font-mono text-2xl font-semibold tabular-nums mt-0.5',
                  openDriftCount > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]',
                )}
              >
                {openDriftCount}
              </div>
            </div>
            <div
              className={cn(
                'h-9 w-9 rounded-md border flex items-center justify-center',
                openDriftCount > 0
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                  : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]',
              )}
            >
              <Radar className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card
          className={cn(
            expiringWithin14dCount > 0 && 'border-[#FDE68A] bg-[#FFFBEB]/40',
          )}
        >
          <CardContent className="py-3 px-4 flex items-center justify-between">
            <div>
              <div
                className={cn(
                  'text-[11px] font-medium uppercase tracking-wider',
                  expiringWithin14dCount > 0
                    ? 'text-[#B45309]'
                    : 'text-[#64748B]',
                )}
              >
                Expiring &lt; 14d
              </div>
              <div
                className={cn(
                  'font-mono text-2xl font-semibold tabular-nums mt-0.5',
                  expiringWithin14dCount > 0
                    ? 'text-[#D97706]'
                    : 'text-[#0F172A]',
                )}
              >
                {expiringWithin14dCount}
              </div>
            </div>
            <div
              className={cn(
                'h-9 w-9 rounded-md border flex items-center justify-center',
                expiringWithin14dCount > 0
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#D97706]'
                  : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569]',
              )}
            >
              <CalendarClock className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-center justify-between gap-3">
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
        <div className="space-y-3">
          <div className="h-44 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse" />
          <div className="h-64 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse" />
        </div>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(v) =>
            setActiveTab(v === 'expiring' ? 'expiring' : 'scorecard')
          }
          variant="underline"
        >
          <TabsList>
            <TabsTrigger value="scorecard" badge={openDriftCount}>
              Partner Scorecard &amp; Live Drift
            </TabsTrigger>
            <TabsTrigger value="expiring" badge={expiringAssets.length}>
              Expiring Approvals
            </TabsTrigger>
          </TabsList>

          <TabsContent value="scorecard" className="pt-4 space-y-5">
            <PartnerScorecardTable
              partners={partners}
              driftEvents={driftEvents}
              rescanningPartnerId={rescanningPartnerId}
              customUrlScanning={customUrlScanning}
              onRescanPartner={handleRescanPartner}
              onScanCustomUrl={handleScanCustomUrl}
              onSelectPartnerDrift={handleSelectPartnerDrift}
              selectedPartnerId={selectedPartnerId}
            />

            <DriftInspectorPane
              driftEvents={driftEvents}
              partnersById={partnersById}
              selectedDriftId={selectedDriftId}
              onSelectDrift={setSelectedDriftId}
              onSendRemediation={handleSendRemediation}
              remediatingId={remediatingId}
            />
          </TabsContent>

          <TabsContent value="expiring" className="pt-4">
            <ExpiringApprovalsTab expiringAssets={expiringAssets} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
