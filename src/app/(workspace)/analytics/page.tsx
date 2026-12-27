'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { AlertTriangle, Download, ShieldCheck } from 'lucide-react';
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
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { ThroughputScorecard } from '@/components/analytics/ThroughputScorecard';
import { AuditLogTab } from '@/components/analytics/AuditLogTab';

interface AuditApiResponse {
  events: AuditEventDTO[];
  verification: AuditChainVerification;
}

type ReportsTab = 'overview' | 'audit';

function resolveTab(param: string | null): ReportsTab {
  return param === 'audit' ? 'audit' : 'overview';
}

function AnalyticsPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { actorName, actorRole, workspaceRevision } = useWorkspace();

  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = React.useState<ReportsTab>(() =>
    resolveTab(tabParam),
  );

  const [analytics, setAnalytics] = React.useState<AnalyticsDTO | null>(null);
  const [auditEvents, setAuditEvents] = React.useState<AuditEventDTO[]>([]);
  const [verification, setVerification] =
    React.useState<AuditChainVerification | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [exporting, setExporting] = React.useState(false);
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
        throw new Error('Failed to load reports and audit log.');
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
          : 'Unable to load reports and audit trail.',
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
      resolved === 'overview' ? '/analytics' : `/analytics?tab=${resolved}`,
      { scroll: false },
    );
  };

  const handleVerifyChain = React.useCallback(async () => {
    const res = await fetch('/api/audit', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Chain verification failed (HTTP ${res.status})`);
    }
    const audData = (await res.json()) as AuditApiResponse;
    setAuditEvents(audData.events ?? []);
    setVerification(audData.verification ?? null);
    return audData.verification ?? null;
  }, []);

  const handleExportJson = React.useCallback(async () => {
    setExporting(true);
    try {
      const query = new URLSearchParams({
        download: '1',
        actorName,
        actorRole,
      });
      const res = await fetch(`/api/audit/export?${query.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status})`);
      }
      const packet: unknown = await res.json();
      const blob = new Blob([JSON.stringify(packet, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `clearpath-examiner-packet-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast.success('Examiner JSON exported', {
        description:
          'Downloaded JSON packet with SHA-256 chain verification and active rate snapshot.',
      });
    } catch (err) {
      toast.error('Failed to export Examiner JSON', {
        description:
          err instanceof Error ? err.message : 'Unable to reach export route.',
      });
    } finally {
      setExporting(false);
    }
  }, [actorName, actorRole]);

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-8 py-6 space-y-5">
      <PageHeaderActions>
        {activeTab !== 'audit' && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleTabChange('audit')}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-ink-tertiary" />
            Audit Log
          </Button>
        )}
        <Button
          variant="primary"
          size="sm"
          loading={exporting}
          onClick={() => void handleExportJson()}
        >
          <Download className="h-3.5 w-3.5" />
          Download Examiner JSON
        </Button>
      </PageHeaderActions>

      {error && (
        <div className="p-3.5 rounded-lg bg-danger-bg border border-danger-border text-xs text-danger-text flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="xs" onClick={() => void loadData()}>
            Retry
          </Button>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        variant="underline"
      >
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="audit" badge={auditEvents.length || undefined}>
            Audit Log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="pt-5">
          <ThroughputScorecard analytics={analytics} loading={loading} />
        </TabsContent>

        <TabsContent value="audit" className="pt-5">
          <AuditLogTab
            events={auditEvents}
            verification={verification}
            loading={loading}
            exporting={exporting}
            onVerifyChain={handleVerifyChain}
            onDownloadExaminerJson={handleExportJson}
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
        <div className="max-w-6xl mx-auto px-6 lg:px-8 py-8 text-xs text-ink-tertiary">
          Loading reports and audit trail...
        </div>
      }
    >
      <AnalyticsPageInner />
    </React.Suspense>
  );
}
