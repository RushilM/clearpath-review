'use client';

import * as React from 'react';
import { Check, Copy, Lock, Search } from 'lucide-react';
import {
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  type Channel,
  type Product,
} from '@/lib/domain/enums';
import type { DisclosureSnippetDTO } from '@/lib/domain/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  ChannelBadge,
  Input,
  ProductBadge,
  Select,
  useToast,
} from '@/components/ui';

interface DisclosureLibraryProps {
  disclosures: DisclosureSnippetDTO[];
  loading: boolean;
}

export function DisclosureLibrary({
  disclosures,
  loading,
}: DisclosureLibraryProps) {
  const { toast } = useToast();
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

  const handleCopy = async (snippet: DisclosureSnippetDTO) => {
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
      toast({
        title: `Copied ${snippet.id}`,
        description: `Verbatim disclosure "${snippet.title}" copied to clipboard.`,
        variant: 'success',
        durationMs: 2200,
      });
    } catch {
      toast({
        title: 'Clipboard unavailable',
        description: 'Select and copy the disclosure text manually.',
        variant: 'warning',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <Card>
        <CardContent className="py-3 px-4 flex flex-wrap items-center gap-2.5 bg-[#F8FAFC] rounded-lg">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search disclosure ID, clause, or statute..."
              className="pl-8 h-8 text-xs"
            />
          </div>

          <div className="w-44">
            <Select
              aria-label="Filter by product"
              value={productFilter}
              onChange={(e) =>
                setProductFilter(e.target.value as Product | 'ALL')
              }
              className="h-8 text-xs"
            >
              <option value="ALL">All Products</option>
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
              className="h-8 text-xs"
            >
              <option value="ALL">All Channels</option>
              {CHANNEL_VALUES.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABELS[c]}
                </option>
              ))}
            </Select>
          </div>

          <span className="ml-auto font-mono text-[11px] text-[#64748B] tabular-nums">
            {filtered.length} approved snippet
            {filtered.length === 1 ? '' : 's'}
          </span>
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div
              key={k}
              className="h-44 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-xs text-[#64748B]">
            No approved disclosure snippets match your filters.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((snippet) => (
            <Card key={snippet.id} className="flex flex-col">
              <CardHeader className="py-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge tone="slate" size="xs" mono>
                      {snippet.id}
                    </Badge>
                    <ProductBadge product={snippet.product} />
                    <ChannelBadge channel={snippet.channel} />
                    {snippet.isLocked && (
                      <Badge tone="emerald" size="xs">
                        <Lock className="h-2.5 w-2.5" />
                        Locked v{snippet.version}
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="truncate">{snippet.title}</CardTitle>
                  <div className="font-mono text-[10.5px] text-[#64748B]">
                    {snippet.statutoryBasis}
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => void handleCopy(snippet)}
                  className="shrink-0"
                >
                  {copiedId === snippet.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#059669]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </Button>
              </CardHeader>

              <CardContent className="flex-1 space-y-2.5">
                <p className="text-xs text-[#1E293B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-3 leading-relaxed">
                  {snippet.body}
                </p>

                {snippet.requiredTokens.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10.5px] text-[#64748B] mr-1">
                      Verified tokens:
                    </span>
                    {snippet.requiredTokens.map((tok) => (
                      <span
                        key={tok}
                        className="px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] font-mono text-[10px] text-[#334155]"
                      >
                        {tok}
                      </span>
                    ))}
                  </div>
                )}
              </CardContent>

              <CardFooter className="py-2 px-4 text-[11px] text-[#64748B]">
                <span className="font-mono tabular-nums">
                  Used in {snippet.usageCount ?? 0} active asset
                  {(snippet.usageCount ?? 0) === 1 ? '' : 's'}
                </span>
                <span>Available in Pre-Flight &amp; Workbench</span>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
