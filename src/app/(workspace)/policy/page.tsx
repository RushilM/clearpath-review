'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type {
  DisclosureSnippetDTO,
  RateCardEntryDTO,
  RuleDTO,
} from '@/lib/domain/types';
import {
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { RateCardTab } from '@/components/policy/RateCardTab';
import { RulebookTable } from '@/components/policy/RulebookTable';
import { DisclosureLibrary } from '@/components/policy/DisclosureLibrary';

type PolicyTab = 'rules' | 'disclosures' | 'rates';

function resolveTab(param: string | null): PolicyTab {
  if (param === 'disclosures') return 'disclosures';
  if (param === 'rates' || param === 'rate-card') return 'rates';
  return 'rules';
}

function PolicyPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { persona, workspaceRevision } = useWorkspace();

  const canEdit =
    persona === 'COMPLIANCE_REVIEWER' || persona === 'LEGAL_APPROVER';

  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = React.useState<PolicyTab>(() =>
    resolveTab(tabParam),
  );

  const [rateCards, setRateCards] = React.useState<RateCardEntryDTO[]>([]);
  const [rules, setRules] = React.useState<RuleDTO[]>([]);
  const [disclosures, setDisclosures] = React.useState<
    Array<DisclosureSnippetDTO & { rateCardVersion?: number }>
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setActiveTab(resolveTab(tabParam));
  }, [tabParam]);

  const loadPolicyHub = React.useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const [rcRes, rulesRes, discRes] = await Promise.all([
        fetch('/api/policy/rate-card', { cache: 'no-store', signal }),
        fetch('/api/policy/rules', { cache: 'no-store', signal }),
        fetch('/api/policy/disclosures', { cache: 'no-store', signal }),
      ]);

      if (!rcRes.ok || !rulesRes.ok || !discRes.ok) {
        throw new Error('One or more policy endpoints returned an error.');
      }

      const [rcData, rulesData, discData] = await Promise.all([
        rcRes.json() as Promise<
          RateCardEntryDTO[] | { rateCards?: RateCardEntryDTO[] }
        >,
        rulesRes.json() as Promise<RuleDTO[] | { rules?: RuleDTO[] }>,
        discRes.json() as Promise<
          | Array<DisclosureSnippetDTO & { rateCardVersion?: number }>
          | {
              disclosures?: Array<
                DisclosureSnippetDTO & { rateCardVersion?: number }
              >;
            }
        >,
      ]);

      setRateCards(
        Array.isArray(rcData) ? rcData : (rcData.rateCards ?? []),
      );
      setRules(Array.isArray(rulesData) ? rulesData : (rulesData.rules ?? []));
      setDisclosures(
        Array.isArray(discData) ? discData : (discData.disclosures ?? []),
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(
        err instanceof Error ? err.message : 'Unable to load policy data.',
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

  const handleTabChange = (next: string) => {
    const resolved = resolveTab(next);
    setActiveTab(resolved);
    router.replace(
      resolved === 'rules' ? '/policy' : `/policy?tab=${resolved}`,
      { scroll: false },
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-8 py-6 space-y-5">
      <PageHeaderActions>
        <Button
          variant="outline"
          size="sm"
          loading={loading}
          onClick={() => void loadPolicyHub()}
        >
          <RefreshCw className="h-3.5 w-3.5 text-ink-tertiary" />
          Refresh
        </Button>
      </PageHeaderActions>

      {error && (
        <div className="p-3.5 rounded-lg bg-danger-bg border border-danger-border text-xs text-danger-text flex items-center justify-between gap-3">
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

      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        variant="underline"
      >
        <TabsList>
          <TabsTrigger value="rules" badge={rules.length || undefined}>
            Rulebook
          </TabsTrigger>
          <TabsTrigger
            value="disclosures"
            badge={disclosures.length || undefined}
          >
            Disclosures
          </TabsTrigger>
          <TabsTrigger value="rates" badge={rateCards.length || undefined}>
            Live Rates
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="pt-5">
          <RulebookTable
            rules={rules}
            loading={loading}
            canEdit={canEdit}
            onRulesChanged={loadPolicyHub}
          />
        </TabsContent>

        <TabsContent value="disclosures" className="pt-5">
          <DisclosureLibrary disclosures={disclosures} loading={loading} />
        </TabsContent>

        <TabsContent value="rates" className="pt-5">
          <RateCardTab
            rateCards={rateCards}
            loading={loading}
            canEdit={canEdit}
            onRateCardUpdated={loadPolicyHub}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function PolicyPage() {
  return (
    <React.Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-6 lg:px-8 py-8 text-xs text-ink-tertiary">
          Loading policy workspace...
        </div>
      }
    >
      <PolicyPageInner />
    </React.Suspense>
  );
}
