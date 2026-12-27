'use client';

import * as React from 'react';
import { toast } from 'sonner';
import { Check, Copy, Search } from 'lucide-react';
import {
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  type Channel,
  type Product,
} from '@/lib/domain/enums';
import type { DisclosureSnippetDTO } from '@/lib/domain/types';
import { Button, Input, Select } from '@/components/ui';

type SyncedDisclosureDTO = DisclosureSnippetDTO & {
  rateCardVersion?: number;
};

interface DisclosureLibraryProps {
  disclosures: SyncedDisclosureDTO[];
  loading: boolean;
}

export function DisclosureLibrary({
  disclosures,
  loading,
}: DisclosureLibraryProps) {
  const [search, setSearch] = React.useState('');
  const [productFilter, setProductFilter] = React.useState<Product | 'ALL'>(
    'ALL',
  );
  const [channelFilter, setChannelFilter] = React.useState<Channel | 'ALL'>(
    'ALL',
  );
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return disclosures.filter((d) => {
      if (
        productFilter !== 'ALL' &&
        d.product !== 'ALL' &&
        d.product !== productFilter
      ) {
        return false;
      }
      if (
        channelFilter !== 'ALL' &&
        d.channel !== 'ALL' &&
        d.channel !== channelFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        d.id.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.body.toLowerCase().includes(q) ||
        d.statutoryBasis.toLowerCase().includes(q)
      );
    });
  }, [disclosures, search, productFilter, channelFilter]);

  const handleCopy = async (snippet: SyncedDisclosureDTO) => {
    try {
      await navigator.clipboard.writeText(snippet.body);
      setCopiedId(snippet.id);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedId((curr) => (curr === snippet.id ? null : curr));
        copyTimerRef.current = null;
      }, 2000);
      toast.success(`Copied ${snippet.title}`, {
        description: 'Live-synced verbatim disclosure copied to clipboard.',
      });
    } catch {
      toast.warning('Clipboard unavailable', {
        description: 'Select and copy the disclosure text manually.',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Quiet Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-xs">
          <Search
            className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search disclosures or statutes..."
            className="pl-8"
            aria-label="Search approved disclosures"
          />
        </div>

        <div className="w-44">
          <Select
            aria-label="Filter by product"
            value={productFilter}
            onChange={(e) =>
              setProductFilter(e.target.value as Product | 'ALL')
            }
          >
            <option value="ALL">All products</option>
            {PRODUCT_VALUES.map((p) => (
              <option key={p} value={p}>
                {PRODUCT_LABELS[p]}
              </option>
            ))}
          </Select>
        </div>

        <div className="w-44">
          <Select
            aria-label="Filter by channel"
            value={channelFilter}
            onChange={(e) =>
              setChannelFilter(e.target.value as Channel | 'ALL')
            }
          >
            <option value="ALL">All channels</option>
            {CHANNEL_VALUES.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABELS[c]}
              </option>
            ))}
          </Select>
        </div>

        <span className="ml-auto text-xs text-ink-tertiary tabular-nums">
          {filtered.length} disclosure{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((k) => (
            <div
              key={k}
              className="h-32 rounded-lg border border-line bg-canvas animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface py-12 text-center text-xs text-ink-tertiary">
          No approved disclosures match your filters.
        </div>
      ) : (
        <div className="divide-y divide-line border border-line rounded-lg bg-surface overflow-hidden">
          {filtered.map((snippet) => {
            const productLabel =
              snippet.product === 'ALL'
                ? 'All products'
                : PRODUCT_LABELS[snippet.product];
            const channelLabel =
              snippet.channel === 'ALL'
                ? 'All channels'
                : CHANNEL_LABELS[snippet.channel];

            return (
              <article key={snippet.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <h3 className="text-[14px] font-semibold text-ink">
                        {snippet.title}
                      </h3>
                      <span className="text-xs text-ink-tertiary tabular-nums">
                        {snippet.id}
                      </span>
                    </div>
                    <p className="text-xs text-ink-tertiary">
                      {snippet.statutoryBasis} · {productLabel} · {channelLabel}
                      {snippet.rateCardVersion
                        ? ` · Synced with Rate Card v${snippet.rateCardVersion}`
                        : ''}
                    </p>
                  </div>

                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => void handleCopy(snippet)}
                    className="shrink-0"
                  >
                    {copiedId === snippet.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-success" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-ink-tertiary" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>

                <p className="text-[13px] text-ink bg-canvas border border-line-subtle rounded-md p-3.5 leading-relaxed">
                  {snippet.body}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-tertiary tabular-nums">
                  <span>
                    Used in {snippet.usageCount ?? 0} active placement
                    {(snippet.usageCount ?? 0) === 1 ? '' : 's'}
                  </span>
                  <span>
                    {snippet.isLocked ? `Locked v${snippet.version}` : `v${snippet.version}`}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
