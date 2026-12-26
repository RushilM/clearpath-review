'use client';

import * as React from 'react';
import { Lock } from 'lucide-react';
import {
  PRODUCT_LABELS,
  type Channel,
  type Product,
} from '@/lib/domain/enums';
import type { DisclosureSnippetDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Badge,
  Button,
  ChannelBadge,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  ProductBadge,
} from '@/components/ui';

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

  const filtered = React.useMemo(() => {
    if (filter === 'ALL') return disclosures;
    return disclosures.filter(
      (d) =>
        (d.product === 'ALL' || d.product === product) &&
        (d.channel === 'ALL' || d.channel === channel),
    );
  }, [disclosures, filter, product, channel]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Insert Approved ClearPath Disclosure</DialogTitle>
          <DialogDescription>
            Locked legal clauses pre-vetted against ClearPath&apos;s active
            rulebook (NMLS #194820). Inserting appends verbatim compliance
            language and logs snippet provenance.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="inline-flex items-center bg-[#F1F5F9] p-0.5 rounded-md border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setFilter('MATCHING')}
              className={cn(
                'px-2.5 py-1 text-xs font-medium rounded-[5px] cursor-pointer',
                filter === 'MATCHING'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#64748B]',
              )}
            >
              Matching ({PRODUCT_LABELS[product]})
            </button>
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={cn(
                'px-2.5 py-1 text-xs font-medium rounded-[5px] cursor-pointer',
                filter === 'ALL'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#64748B]',
              )}
            >
              All Disclosures ({disclosures.length})
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-md">
              No disclosures match the current filter. Switch to &ldquo;All
              Disclosures&rdquo; to browse the full library.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((snippet) => (
                <div
                  key={snippet.id}
                  className="p-3 rounded-lg border border-[#E2E8F0] hover:border-[#CBD5E1] bg-white space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge tone="slate" size="xs" mono>
                          {snippet.id}
                        </Badge>
                        <ProductBadge product={snippet.product} />
                        <ChannelBadge channel={snippet.channel} />
                        {snippet.isLocked && (
                          <Badge tone="emerald" size="xs">
                            <Lock className="h-2.5 w-2.5" />
                            Locked
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-[#0F172A]">
                        {snippet.title}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#64748B]">
                        {snippet.statutoryBasis}
                      </div>
                    </div>
                    <Button
                      variant="primary"
                      size="xs"
                      onClick={() => onInsert(snippet)}
                    >
                      Insert
                    </Button>
                  </div>
                  <p className="text-xs text-[#334155] bg-[#F8FAFC] border border-[#E2E8F0] rounded p-2.5 leading-relaxed">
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
