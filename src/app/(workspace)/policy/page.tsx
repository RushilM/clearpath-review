'use client';

import * as React from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  FileCode2,
  Lock,
  Percent,
  RefreshCw,
} from 'lucide-react';
import type {
  DisclosureSnippetDTO,
  RateCardEntryDTO,
  RuleDTO,
} from '@/lib/domain/types';
import {
  Badge,
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';
import { RateCardTab } from '@/components/policy/RateCardTab';
import { RulebookTable } from '@/components/policy/RulebookTable';
import { DisclosureLibrary } from '@/components/policy/DisclosureLibrary';

export default function PolicyPage() {
  const { persona, setPersona, workspaceRevision } = useWorkspace();

  const canEdit =
    persona === 'COMPLIANCE_REVIEWER' || persona === 'LEGAL_APPROVER';

  const [activeTab, setActiveTab] = React.useState<
    'rate-card' | 'rules' | 'disclosures'
  >('rate-card');

  const [rateCards, setRateCards] = React.useState<RateCardEntryDTO[]>([]);
  const [rules, setRules] = React.useState<RuleDTO[]>([]);
  const [disclosures, setDisclosures] = React.useState<DisclosureSnippetDTO[]>(
    [],
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadPolicyHub = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const [rcRes, rulesRes, discRes] = await Promise.all([
        fetch('/api/policy/rate-card', { cache: 'no-store', signal }),
        fetch('/api/policy/rules', { cache: 'no-store', signal }),
        fetch('/api/policy/disclosures', { cache: 'no-store', signal }),
      ]);

      if (!rcRes.ok || !rulesRes.ok || !discRes.ok) {
        throw new Error('One or more Policy & Truth endpoints returned an error.');
      }

      const [rcData, rulesData, discData] = await Promise.all([
        rcRes.json() as Promise<
          RateCardEntryDTO[] | { rateCards?: RateCardEntryDTO[] }
        >,
        rulesRes.json() as Promise<RuleDTO[] | { rules?: RuleDTO[] }>,
        discRes.json() as Promise<
          DisclosureSnippetDTO[] | { disclosures?: DisclosureSnippetDTO[] }
        >,
      ]);

      setRateCards(
        Array.isArray(rcData) ? rcData : rcData.rateCards ?? [],
      );
      setRules(Array.isArray(rulesData) ? rulesData : rulesData.rules ?? []);
      setDisclosures(
        Array.isArray(discData) ? discData : discData.disclosures ?? [],
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load Policy & Truth data.',
      );
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadPolicyHub(controller.signal);
    return () => controller.abort();
  }, [loadPolicyHub, workspaceRevision]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            Policy &amp; Truth Hub
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            ClearPath&apos;s single source of truth for live APRs, fees,
            executable compliance rules, and locked statutory disclosures.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!canEdit && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E]">
              <Lock className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
              <span>
                Read-only Source of Truth — switch to Compliance to edit rates
                or rules.
              </span>
              <button
                type="button"
                onClick={() => setPersona('COMPLIANCE_REVIEWER')}
                className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer whitespace-nowrap"
              >
                Switch to Compliance
              </button>
            </div>
          )}

          {canEdit && (
            <Badge tone="emerald" size="sm" dot>
              Write Access Enabled
            </Badge>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadPolicyHub()}
            loading={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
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
            onClick={() => void loadPolicyHub()}
          >
            Retry
          </Button>
        </div>
      )}

      {/* 3 Clean Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(v) =>
          setActiveTab(
            v === 'rules'
              ? 'rules'
              : v === 'disclosures'
                ? 'disclosures'
                : 'rate-card',
          )
        }
        variant="underline"
      >
        <TabsList>
          <TabsTrigger value="rate-card" badge={rateCards.length}>
            <Percent className="h-3.5 w-3.5" />
            Live Rate Card
          </TabsTrigger>
          <TabsTrigger value="rules" badge={rules.length}>
            <FileCode2 className="h-3.5 w-3.5" />
            Rulebook ({rules.length || '20+'} Rules)
          </TabsTrigger>
          <TabsTrigger value="disclosures" badge={disclosures.length}>
            <BookOpenCheck className="h-3.5 w-3.5" />
            Approved Disclosures
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rate-card" className="pt-4">
          <RateCardTab
            rateCards={rateCards}
            loading={loading}
            canEdit={canEdit}
            onRateCardUpdated={loadPolicyHub}
          />
        </TabsContent>

        <TabsContent value="rules" className="pt-4">
          <RulebookTable
            rules={rules}
            loading={loading}
            canEdit={canEdit}
            onRulesChanged={loadPolicyHub}
          />
        </TabsContent>

        <TabsContent value="disclosures" className="pt-4">
          <DisclosureLibrary disclosures={disclosures} loading={loading} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
