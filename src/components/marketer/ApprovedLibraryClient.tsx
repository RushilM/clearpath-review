'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, Copy, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  type Product,
} from '@/lib/domain/enums';
import type {
  AssetDetailDTO,
  AssetSummaryDTO,
  DisclosureSnippetDTO,
  RateCardEntryDTO,
} from '@/lib/domain/types';
import { cn, formatDateShort } from '@/lib/utils';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { Button, Input, StatusDot } from '@/components/ui';
import {
  formatExpiryLabel,
  formatMonthDay,
  formatProductChannel,
  formatRateCardAprSummary,
  isMarketerLiveStatus,
  isOwnedMarketingAsset,
} from '@/components/marketer/marketer-helpers';

export function ApprovedLibraryClient() {
  const { workspaceRevision } = useWorkspace();

  const [approvedAssets, setApprovedAssets] = React.useState<AssetSummaryDTO[]>(
    [],
  );
  const [copyByAssetId, setCopyByAssetId] = React.useState<
    Record<string, string>
  >({});
  const [disclosures, setDisclosures] = React.useState<DisclosureSnippetDTO[]>(
    [],
  );
  const [rateCards, setRateCards] = React.useState<RateCardEntryDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [disclosureQuery, setDisclosureQuery] = React.useState('');
  const [productFilter, setProductFilter] = React.useState<'ALL' | Product>(
    'ALL',
  );
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();

    async function loadLibrary() {
      setLoading(true);
      setError(null);
      try {
        const [assetsRes, discRes, rateRes] = await Promise.all([
          fetch('/api/assets', {
            cache: 'no-store',
            signal: controller.signal,
          }),
          fetch('/api/policy/disclosures', {
            cache: 'no-store',
            signal: controller.signal,
          }),
          fetch('/api/policy/rate-card', {
            cache: 'no-store',
            signal: controller.signal,
          }),
        ]);

        if (!assetsRes.ok || !discRes.ok || !rateRes.ok) {
          throw new Error('Could not load approved copy reference.');
        }

        const assetsJson = (await assetsRes.json()) as {
          assets?: AssetSummaryDTO[];
        };
        const discJson = (await discRes.json()) as {
          disclosures?: DisclosureSnippetDTO[];
        };
        const rateJson = (await rateRes.json()) as {
          rateCards?: RateCardEntryDTO[];
        };

        const ownedApproved = (assetsJson.assets ?? [])
          .filter(
            (a) => isOwnedMarketingAsset(a) && isMarketerLiveStatus(a.status),
          )
          .sort((a, b) => {
            const aTime = new Date(a.approvedAt ?? a.updatedAt).getTime();
            const bTime = new Date(b.approvedAt ?? b.updatedAt).getTime();
            return bTime - aTime;
          });

        setApprovedAssets(ownedApproved);
        setDisclosures(discJson.disclosures ?? []);
        setRateCards(rateJson.rateCards ?? []);

        if (ownedApproved.length > 0) {
          const snippets = await Promise.all(
            ownedApproved.map(async (item) => {
              try {
                const detailRes = await fetch(
                  `/api/assets/${encodeURIComponent(item.id)}`,
                  { cache: 'no-store', signal: controller.signal },
                );
                if (!detailRes.ok) return null;
                const detail = (await detailRes.json()) as AssetDetailDTO;
                const preview =
                  detail.currentVersion?.canonicalText ||
                  detail.currentVersion?.rawContent ||
                  '';
                return [item.id, preview] as const;
              } catch {
                return null;
              }
            }),
          );
          const nextCopyMap: Record<string, string> = {};
          for (const entry of snippets) {
            if (entry) {
              nextCopyMap[entry[0]] = entry[1];
            }
          }
          setCopyByAssetId(nextCopyMap);
        } else {
          setCopyByAssetId({});
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load approved copy library.',
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadLibrary();
    return () => controller.abort();
  }, [workspaceRevision]);

  const filteredDisclosures = React.useMemo(() => {
    const q = disclosureQuery.trim().toLowerCase();
    return disclosures.filter((snippet) => {
      if (
        productFilter !== 'ALL' &&
        snippet.product !== 'ALL' &&
        snippet.product !== productFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        snippet.title.toLowerCase().includes(q) ||
        snippet.body.toLowerCase().includes(q)
      );
    });
  }, [disclosures, disclosureQuery, productFilter]);

  const handleCopyDisclosure = async (snippet: DisclosureSnippetDTO) => {
    try {
      await navigator.clipboard.writeText(snippet.body);
      setCopiedId(snippet.id);
      toast.success('Copied approved disclosure', {
        description: snippet.title,
      });
      window.setTimeout(() => {
        setCopiedId((current) => (current === snippet.id ? null : current));
      }, 1800);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  return (
    <>
      <PageHeaderActions>
        <Link
          href="/submit"
          className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-md bg-primary text-surface hover:bg-primary-hover text-[13px] font-medium whitespace-nowrap transition-colors duration-100"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>New Campaign</span>
        </Link>
      </PageHeaderActions>

      <div className="max-w-4xl mx-auto px-6 sm:px-8 py-8 space-y-8">
        {error && (
          <div className="rounded-lg border border-danger-border bg-danger-bg px-4 py-3 text-[13px] text-danger-text">
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-8">
            <div className="space-y-3">
              <div className="h-5 w-40 rounded bg-surface-subtle" />
              <div className="h-36 rounded-lg border border-line bg-canvas" />
            </div>
            <div className="space-y-3">
              <div className="h-5 w-44 rounded bg-surface-subtle" />
              <div className="h-52 rounded-lg border border-line bg-canvas" />
            </div>
            <div className="space-y-3">
              <div className="h-5 w-36 rounded bg-surface-subtle" />
              <div className="h-32 rounded-lg border border-line bg-canvas" />
            </div>
          </div>
        ) : (
          <>
            {/* Section 1: Approved Campaigns */}
            <section
              aria-labelledby="heading-approved-campaigns"
              className="space-y-3"
            >
              <div className="flex items-baseline justify-between gap-4">
                <h2
                  id="heading-approved-campaigns"
                  className="text-[15px] font-semibold tracking-[-0.01em] text-ink tabular-nums"
                >
                  Approved campaigns ({approvedAssets.length})
                </h2>
                <span className="text-xs text-ink-tertiary">
                  Reuse live copy to draft faster
                </span>
              </div>

              {approvedAssets.length === 0 ? (
                <div className="rounded-lg border border-line bg-canvas px-5 py-4 text-[13.5px] text-ink-secondary">
                  No approved campaigns available yet.
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-surface divide-y divide-line-subtle overflow-hidden">
                  {approvedAssets.map((asset) => {
                    const snippet = copyByAssetId[asset.id] ?? '';
                    const isExpiring = asset.status === 'EXPIRING_SOON';

                    return (
                      <article
                        key={asset.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-canvas transition-colors duration-100"
                      >
                        <div className="min-w-0 space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <Link
                              href={`/assets/${encodeURIComponent(asset.id)}`}
                              className="text-[14px] font-semibold text-ink hover:underline"
                            >
                              {asset.title}
                            </Link>
                            <span className="text-xs text-ink-tertiary whitespace-nowrap">
                              {formatProductChannel(
                                asset.product,
                                asset.channel,
                              )}
                            </span>
                            {isExpiring ? (
                              <StatusDot
                                tone="warning"
                                emphasis="semantic"
                                label={formatExpiryLabel(asset.expiresAt)}
                                className="tabular-nums"
                              />
                            ) : (
                              <StatusDot
                                tone="success"
                                label={`Approved ${formatMonthDay(asset.approvedAt ?? asset.updatedAt)}`}
                                className="tabular-nums"
                              />
                            )}
                          </div>

                          {snippet && (
                            <p className="text-[13px] text-ink-secondary leading-relaxed line-clamp-2">
                              {snippet}
                            </p>
                          )}
                        </div>

                        <Link
                          href={`/submit?template=${encodeURIComponent(asset.id)}`}
                          className="inline-flex items-center justify-center h-8 px-3 rounded-md border border-line bg-surface text-ink hover:bg-surface-hover hover:border-line-strong text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-100"
                        >
                          Use as template
                        </Link>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 2: Approved Disclosures */}
            <section
              aria-labelledby="heading-approved-disclosures"
              className="space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2
                    id="heading-approved-disclosures"
                    className="text-[15px] font-semibold tracking-[-0.01em] text-ink tabular-nums"
                  >
                    Approved disclosures ({filteredDisclosures.length})
                  </h2>
                  <p className="text-xs text-ink-tertiary mt-0.5">
                    Pre-approved wording kept automatically synced with live
                    rates.
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search
                    className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <Input
                    value={disclosureQuery}
                    onChange={(e) => setDisclosureQuery(e.target.value)}
                    placeholder="Search disclosures..."
                    aria-label="Search approved disclosures"
                    className="pl-8 h-8"
                  />
                </div>
              </div>

              {/* Quiet product filter pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', ...PRODUCT_VALUES] as const).map((item) => {
                  const active = productFilter === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setProductFilter(item)}
                      className={cn(
                        'h-7 px-2.5 rounded-md text-xs font-medium transition-colors duration-100 cursor-pointer',
                        active
                          ? 'bg-surface-active text-ink'
                          : 'text-ink-secondary hover:bg-surface-hover hover:text-ink',
                      )}
                    >
                      {item === 'ALL' ? 'All products' : PRODUCT_LABELS[item]}
                    </button>
                  );
                })}
              </div>

              {filteredDisclosures.length === 0 ? (
                <div className="rounded-lg border border-line bg-canvas px-5 py-6 text-center text-[13px] text-ink-tertiary">
                  No disclosures match your search.
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-surface divide-y divide-line-subtle overflow-hidden">
                  {filteredDisclosures.map((snippet) => {
                    const isCopied = copiedId === snippet.id;

                    return (
                      <div
                        key={snippet.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <h3 className="text-[13.5px] font-semibold text-ink">
                              {snippet.title}
                            </h3>
                            <span className="text-xs text-ink-tertiary whitespace-nowrap">
                              {formatProductChannel(
                                snippet.product,
                                snippet.channel,
                              )}
                            </span>
                          </div>
                          <p className="text-[13px] text-ink-secondary leading-relaxed tabular-nums">
                            {snippet.body}
                          </p>
                        </div>

                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => void handleCopyDisclosure(snippet)}
                          className="shrink-0 self-start"
                        >
                          {isCopied ? (
                            <>
                              <Check
                                className="h-3.5 w-3.5 text-success"
                                aria-hidden="true"
                              />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy
                                className="h-3.5 w-3.5 text-ink-tertiary"
                                aria-hidden="true"
                              />
                              <span>Copy</span>
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 3: Current Live Rates */}
            <section aria-labelledby="heading-live-rates" className="space-y-3">
              <div>
                <h2
                  id="heading-live-rates"
                  className="text-[15px] font-semibold tracking-[-0.01em] text-ink"
                >
                  Current live rates
                </h2>
                <p className="text-xs text-ink-tertiary mt-0.5">
                  Use these exact figures whenever quoting rates or monthly
                  payments.
                </p>
              </div>

              <div className="rounded-lg border border-line bg-surface overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-line bg-canvas text-xs font-medium text-ink-tertiary">
                        <th className="py-2.5 px-4 font-medium whitespace-nowrap">
                          Product
                        </th>
                        <th className="py-2.5 px-4 font-medium whitespace-nowrap">
                          APR range
                        </th>
                        <th className="py-2.5 px-4 font-medium">
                          Representative terms
                        </th>
                        <th className="py-2.5 px-4 font-medium text-right whitespace-nowrap">
                          Updated
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle text-[13px]">
                      {rateCards.map((rc) => (
                        <tr key={rc.id}>
                          <td className="py-3 px-4 font-medium text-ink whitespace-nowrap align-top">
                            {rc.productName}
                          </td>
                          <td className="py-3 px-4 text-ink tabular-nums whitespace-nowrap align-top">
                            {formatRateCardAprSummary(rc)}
                          </td>
                          <td className="py-3 px-4 text-ink-secondary tabular-nums leading-relaxed align-top">
                            {rc.repExampleText}
                          </td>
                          <td className="py-3 px-4 text-right text-ink-tertiary tabular-nums whitespace-nowrap align-top">
                            {formatDateShort(rc.updatedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}
