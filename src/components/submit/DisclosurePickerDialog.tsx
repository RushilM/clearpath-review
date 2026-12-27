'use client';

import * as React from 'react';
import { Search } from 'lucide-react';
import {
  PRODUCT_LABELS,
  type Channel,
  type Product,
} from '@/lib/domain/enums';
import type { DisclosureSnippetDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/components/ui';
import { formatProductChannel } from '@/components/marketer/marketer-helpers';

export interface DisclosurePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disclosures: DisclosureSnippetDTO[];
  product: Product;
  channel: Channel;
  onInsert: (snippet: DisclosureSnippetDTO) => void;
}

export function DisclosurePickerDialog({
  open,
  onOpenChange,
  disclosures,
  product,
  channel,
  onInsert,
}: DisclosurePickerDialogProps) {
  const [filter, setFilter] = React.useState<'MATCHING' | 'ALL'>('MATCHING');
  const [query, setQuery] = React.useState('');

  React.useEffect(() => {
    if (open) {
      setQuery('');
    }
  }, [open]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return disclosures.filter((d) => {
      if (filter === 'MATCHING') {
        const matchesProduct = d.product === 'ALL' || d.product === product;
        const matchesChannel = d.channel === 'ALL' || d.channel === channel;
        if (!matchesProduct || !matchesChannel) return false;
      }
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) || d.body.toLowerCase().includes(q)
      );
    });
  }, [disclosures, filter, product, channel, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Insert approved disclosure</DialogTitle>
          <DialogDescription>
            Pre-approved disclosures kept synced with ClearPath&apos;s current
            live rates. Select one to append it directly to your draft.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="inline-flex items-center rounded-md border border-line bg-canvas p-0.5 self-start">
              <button
                type="button"
                onClick={() => setFilter('MATCHING')}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-[5px] transition-colors duration-100 cursor-pointer',
                  filter === 'MATCHING'
                    ? 'bg-surface text-ink'
                    : 'text-ink-tertiary hover:text-ink',
                )}
              >
                For {PRODUCT_LABELS[product]}
              </button>
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-[5px] transition-colors duration-100 cursor-pointer',
                  filter === 'ALL'
                    ? 'bg-surface text-ink'
                    : 'text-ink-tertiary hover:text-ink',
                )}
              >
                All ({disclosures.length})
              </button>
            </div>

            <div className="relative w-full sm:w-56">
              <Search
                className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search wording..."
                aria-label="Search disclosures"
                className="pl-8 h-8"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong bg-canvas px-4 py-8 text-center text-xs text-ink-tertiary">
              No matching disclosures found. Try switching to &ldquo;All&rdquo;
              or clearing your search.
            </div>
          ) : (
            <div className="rounded-lg border border-line bg-surface divide-y divide-line-subtle overflow-hidden">
              {filtered.map((snippet) => (
                <div key={snippet.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13.5px] font-semibold text-ink">
                        {snippet.title}
                      </div>
                      <div className="text-xs text-ink-tertiary">
                        {formatProductChannel(snippet.product, snippet.channel)}
                      </div>
                    </div>

                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => onInsert(snippet)}
                      className="shrink-0"
                    >
                      Insert
                    </Button>
                  </div>

                  <p className="rounded-md border border-line-subtle bg-canvas p-3 text-xs text-ink-secondary leading-relaxed tabular-nums">
                    {snippet.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
