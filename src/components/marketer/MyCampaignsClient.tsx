'use client';

import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import type { AssetDetailDTO, AssetSummaryDTO } from '@/lib/domain/types';
import { PageHeaderActions, useWorkspace } from '@/components/shell';
import { StatusDot } from '@/components/ui';
import {
  extractReviewerNoteForMarketer,
  formatExpiryLabel,
  formatMonthDay,
  formatProductChannel,
  getMarketerReviewStatusLabel,
  isMarketerInReviewStatus,
  isMarketerLiveStatus,
  isMarketerRevisionStatus,
  isOwnedMarketingAsset,
} from '@/components/marketer/marketer-helpers';

export function MyCampaignsClient() {
  const { workspaceRevision } = useWorkspace();

  const [assets, setAssets] = React.useState<AssetSummaryDTO[]>([]);
  const [revisionDetails, setRevisionDetails] = React.useState<
    Record<string, AssetDetailDTO>
  >({});
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showAllInReview, setShowAllInReview] = React.useState(false);

  React.useEffect(() => {
    const controller = new AbortController();

    async function loadCampaigns() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/assets', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Could not load campaigns (HTTP ${res.status})`);
        }
        const data = (await res.json()) as { assets?: AssetSummaryDTO[] };
        const owned = (data.assets ?? []).filter(isOwnedMarketingAsset);
        setAssets(owned);

        const revisionAssets = owned.filter((a) =>
          isMarketerRevisionStatus(a.status),
        );
        if (revisionAssets.length > 0) {
          const detailEntries = await Promise.all(
            revisionAssets.map(async (item) => {
              try {
                const detailRes = await fetch(
                  `/api/assets/${encodeURIComponent(item.id)}`,
                  { cache: 'no-store', signal: controller.signal },
                );
                if (!detailRes.ok) return null;
                const detail = (await detailRes.json()) as AssetDetailDTO;
                return [item.id, detail] as const;
              } catch {
                return null;
              }
            }),
          );
          const nextMap: Record<string, AssetDetailDTO> = {};
          for (const entry of detailEntries) {
            if (entry) {
              nextMap[entry[0]] = entry[1];
            }
          }
          setRevisionDetails(nextMap);
        } else {
          setRevisionDetails({});
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setError(
          err instanceof Error ? err.message : 'Unable to load your campaigns.',
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadCampaigns();
    return () => controller.abort();
  }, [workspaceRevision]);

  const needsRevision = React.useMemo(
    () =>
      assets
        .filter((a) => isMarketerRevisionStatus(a.status))
        .sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        ),
    [assets],
  );

  const inReview = React.useMemo(
    () =>
      assets
        .filter((a) => isMarketerInReviewStatus(a.status))
        .sort(
          (a, b) =>
            new Date(b.submittedAt).getTime() -
            new Date(a.submittedAt).getTime(),
        ),
    [assets],
  );

  const liveAndExpiring = React.useMemo(
    () =>
      assets
        .filter((a) => isMarketerLiveStatus(a.status))
        .sort((a, b) => {
          if (a.status === 'EXPIRING_SOON' && b.status !== 'EXPIRING_SOON') {
            return -1;
          }
          if (a.status !== 'EXPIRING_SOON' && b.status === 'EXPIRING_SOON') {
            return 1;
          }
          const aTime = new Date(a.approvedAt ?? a.updatedAt).getTime();
          const bTime = new Date(b.approvedAt ?? b.updatedAt).getTime();
          return bTime - aTime;
        }),
    [assets],
  );

  const visibleInReview = showAllInReview ? inReview : inReview.slice(0, 6);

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
              <div className="h-5 w-44 rounded bg-surface-subtle" />
              <div className="h-24 rounded-lg border border-line bg-canvas" />
            </div>
            <div className="space-y-3">
              <div className="h-5 w-32 rounded bg-surface-subtle" />
              <div className="h-48 rounded-lg border border-line bg-canvas" />
            </div>
            <div className="space-y-3">
              <div className="h-5 w-44 rounded bg-surface-subtle" />
              <div className="h-28 rounded-lg border border-line bg-canvas" />
            </div>
          </div>
        ) : (
          <>
            {/* Section 1: Needs your revision */}
            <section aria-labelledby="heading-revision" className="space-y-3">
              <div className="flex items-center gap-2">
                <StatusDot
                  tone={needsRevision.length > 0 ? 'warning' : 'success'}
                />
                <h2
                  id="heading-revision"
                  className="text-[15px] font-semibold tracking-[-0.01em] text-ink tabular-nums"
                >
                  Needs your revision ({needsRevision.length})
                </h2>
              </div>

              {needsRevision.length === 0 ? (
                <div className="rounded-lg border border-line bg-canvas px-5 py-4 text-[13.5px] text-ink-secondary">
                  All caught up — no campaigns are waiting on your edits right
                  now.
                </div>
              ) : (
                <div className="space-y-3">
                  {needsRevision.map((asset) => {
                    const note = extractReviewerNoteForMarketer(
                      asset,
                      revisionDetails[asset.id],
                    );

                    return (
                      <article
                        key={asset.id}
                        className="rounded-lg border border-line bg-surface p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-5"
                      >
                        <div className="space-y-2 min-w-0 max-w-prose">
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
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
                          </div>

                          <p className="text-[13.5px] text-ink-secondary leading-relaxed">
                            {note.authorName && (
                              <span className="font-medium text-ink mr-1.5">
                                {note.authorName}:
                              </span>
                            )}
                            <span>&ldquo;{note.body}&rdquo;</span>
                          </p>
                        </div>

                        <Link
                          href={`/submit?revise=${encodeURIComponent(asset.id)}`}
                          className="inline-flex items-center justify-center h-8 px-3.5 rounded-md bg-primary text-surface hover:bg-primary-hover text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors duration-100"
                        >
                          Edit &amp; Resubmit
                        </Link>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 2: In review */}
            <section aria-labelledby="heading-in-review" className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2
                  id="heading-in-review"
                  className="text-[15px] font-semibold tracking-[-0.01em] text-ink tabular-nums"
                >
                  In review ({inReview.length})
                </h2>

                {inReview.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllInReview((prev) => !prev)}
                    className="text-xs font-medium text-ink-secondary hover:text-ink transition-colors duration-100 cursor-pointer"
                  >
                    {showAllInReview
                      ? 'Show fewer'
                      : `View all ${inReview.length}`}
                  </button>
                )}
              </div>

              {inReview.length === 0 ? (
                <div className="rounded-lg border border-line bg-canvas px-5 py-4 text-[13.5px] text-ink-secondary">
                  No campaigns currently in review. Start a new draft anytime.
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-surface divide-y divide-line-subtle overflow-hidden">
                  {visibleInReview.map((asset) => {
                    const statusLabel = getMarketerReviewStatusLabel(asset);

                    return (
                      <Link
                        key={asset.id}
                        href={`/assets/${encodeURIComponent(asset.id)}`}
                        className="px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-canvas transition-colors duration-100"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[14px] font-semibold text-ink truncate">
                            {asset.title}
                          </div>
                          <div className="text-xs text-ink-tertiary truncate">
                            {formatProductChannel(asset.product, asset.channel)}
                          </div>
                        </div>

                        <div className="flex items-center gap-6 shrink-0">
                          <span className="hidden sm:inline text-xs text-ink-tertiary tabular-nums whitespace-nowrap">
                            Submitted {formatMonthDay(asset.submittedAt)}
                          </span>
                          <span className="text-xs font-medium text-ink-secondary text-right whitespace-nowrap">
                            {statusLabel}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 3: Live & expiring soon */}
            <section aria-labelledby="heading-live" className="space-y-3">
              <h2
                id="heading-live"
                className="text-[15px] font-semibold tracking-[-0.01em] text-ink tabular-nums"
              >
                Live &amp; expiring soon ({liveAndExpiring.length})
              </h2>

              {liveAndExpiring.length === 0 ? (
                <div className="rounded-lg border border-line bg-canvas px-5 py-4 text-[13.5px] text-ink-secondary">
                  Approved campaigns will appear here once they go live.
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-surface divide-y divide-line-subtle overflow-hidden">
                  {liveAndExpiring.map((asset) => {
                    const isExpiring = asset.status === 'EXPIRING_SOON';

                    return (
                      <div
                        key={asset.id}
                        className="px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-canvas transition-colors duration-100"
                      >
                        <Link
                          href={`/assets/${encodeURIComponent(asset.id)}`}
                          className="min-w-0 flex-1 space-y-0.5"
                        >
                          <div className="text-[14px] font-semibold text-ink truncate">
                            {asset.title}
                          </div>
                          <div className="text-xs text-ink-tertiary truncate">
                            {formatProductChannel(asset.product, asset.channel)}
                          </div>
                        </Link>

                        {isExpiring ? (
                          <div className="flex items-center gap-4 shrink-0">
                            <StatusDot
                              tone="warning"
                              emphasis="semantic"
                              label={formatExpiryLabel(asset.expiresAt)}
                              className="tabular-nums"
                            />
                            <Link
                              href={`/submit?revise=${encodeURIComponent(asset.id)}`}
                              className="text-xs font-medium text-ink hover:underline whitespace-nowrap"
                            >
                              Renew copy
                            </Link>
                          </div>
                        ) : (
                          <StatusDot
                            tone="success"
                            label={`Live · Approved ${formatMonthDay(asset.approvedAt ?? asset.updatedAt)}`}
                            className="tabular-nums shrink-0"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
