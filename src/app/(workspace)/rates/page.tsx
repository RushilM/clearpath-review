'use client';

import * as React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { RateCardEntryDTO } from '@/lib/domain/types';
import { Button } from '@/components/ui';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { RateCardTab } from '@/components/policy/RateCardTab';

interface RateCardsApiResponse {
  rateCards?: RateCardEntryDTO[];
}

export default function LiveRatesPage() {
  const { persona, workspaceRevision } = useWorkspace();
  const canEdit =
    persona === 'COMPLIANCE_REVIEWER' || persona === 'LEGAL_APPROVER';

  const [rateCards, setRateCards] = React.useState<RateCardEntryDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadRateCards = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const res = await fetch('/api/policy/rate-card', {
        cache: 'no-store',
        signal,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          body.error || `Failed to load live rates (HTTP ${res.status})`,
        );
      }
      const data = (await res.json()) as
        | RateCardEntryDTO[]
        | RateCardsApiResponse;
      setRateCards(Array.isArray(data) ? data : (data.rateCards ?? []));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(
        err instanceof Error ? err.message : 'Unable to load live rate cards.',
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadRateCards(controller.signal);
    return () => controller.abort();
  }, [loadRateCards, workspaceRevision]);

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-8 py-8 space-y-6">
      <PageHeaderActions>
        <Button
          variant="outline"
          size="sm"
          loading={loading}
          onClick={() => void loadRateCards()}
        >
          <RefreshCw className="h-3.5 w-3.5 text-ink-tertiary" />
          Refresh
        </Button>
      </PageHeaderActions>

      <div className="space-y-1">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">
          Authoritative product rates
        </h2>
        <p className="text-[13px] text-ink-secondary">
          Single source of truth for advertised APRs, fees, and Reg Z
          representative payments across owned campaigns and partner pages.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-danger-bg border border-danger-border text-xs text-danger-text flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </span>
          <Button
            variant="outline"
            size="xs"
            onClick={() => void loadRateCards()}
          >
            Retry
          </Button>
        </div>
      )}

      <RateCardTab
        rateCards={rateCards}
        loading={loading}
        canEdit={canEdit}
        onRateCardUpdated={loadRateCards}
      />
    </div>
  );
}
