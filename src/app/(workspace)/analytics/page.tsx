'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  BarChart3,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  AnalyticsDTO,
  AuditChainVerification,
  AuditEventDTO,
} from '@/lib/domain/types';
import {
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';
import { ThroughputScorecard } from '@/components/analytics/ThroughputScorecard';
import { AuditLogTab } from '@/components/analytics/AuditLogTab';

interface AuditApiResponse {
  events: AuditEventDTO[];
  verification: AuditChainVerification;
}

type AnalyticsTab = 'scorecard' | 'audit';

function resolveTab(param: string | null): AnalyticsTab {
  return param === 'audit' ? 'audit' : 'scorecard';
}

function AnalyticsPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { workspaceRevision } = useWorkspace();

  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = React.useState<AnalyticsTab>(() =>
    resolveTab(tabParam),
  );

  const [analytics, setAnalytics] = React.useState<AnalyticsDTO | null>(null);
  const [auditEvents, setAuditEvents] = React.useState<AuditEventDTO[]>([]);
  const [verification, setVerification] =
    React.useState<AuditChainVerification | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setActiveTab(resolveTab(tabParam));
  }, [tabParam]);

  const loadData = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const [anRes, audRes] = await Promise.all([
        fetch('/api/analytics', { cache: 'no-store', signal }),
        fetch('/api/audit', { cache: 'no-store', signal }),
      ]);

      if (!anRes.ok || !audRes.ok) {
        throw new Error('Failed to load Throughput & Audit data.');
      }

      const [anData, audData] = await Promise.all([
        anRes.json() as Promise<AnalyticsDTO>,
        audRes.json() as Promise<AuditApiResponse>,
      ]);

      setAnalytics(anData);
      setAuditEvents(audData.events ?? []);
      setVerification(audData.verification ?? null);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load analytics and audit trail.',
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData, workspaceRevision]);

  const handleTabChange = (next: string) => {
    const resolved = resolveTab(next);
    setActiveTab(resolved);
    router.replace(
      resolved === 'scorecard' ? '/analytics' : `/analytics?tab=${resolved}`,
      { scroll: false },
    );
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            Throughput Scorecard &amp; Immutable Audit Log
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Live-computed operational velocity vs. ClearPath&apos;s legacy Excel
            baseline, paired with a tamper-evident SHA-256 examiner ledger.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadData()}
          loading={loading}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Metrics
        </Button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="xs" onClick={() => void loadData()}>
            Retry
          </Button>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={handleTabChange} variant="underline">
        <TabsList>
          <TabsTrigger value="scorecard">
            <BarChart3 className="h-3.5 w-3.5" />
            Throughput Scorecard
          </TabsTrigger>
          <TabsTrigger value="audit" badge={auditEvents.length}>
            <ShieldCheck className="h-3.5 w-3.5" />
            Immutable Audit Log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="scorecard" className="pt-4">
          <ThroughputScorecard analytics={analytics} loading={loading} />
        </TabsContent>

        <TabsContent value="audit" className="pt-4">
          <AuditLogTab
            events={auditEvents}
            verification={verification}
            loading={loading}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-8 text-xs text-[#64748B]">
          Loading Throughput &amp; Audit dashboard...
        </div>
      }
    >
      <AnalyticsPageInner />
    </React.Suspense>
  );
}
