'use client';

import * as React from 'react';
import { Globe, ShieldAlert, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  CHANNEL_VALUES,
  Channel,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  Product,
} from '@/lib/domain/enums';
import { formatDisplayPartnerUrl } from '@/lib/domain/rewrite-guard';
import type { AnalyzeResultDTO } from '@/lib/domain/types';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldLabel,
  Input,
  Select,
} from '@/components/ui';
import { MARKETER_CHANNEL_LABELS } from '@/components/marketer/marketer-helpers';

interface PartnerUrlPreset {
  id: string;
  label: string;
  subtitle: string;
  sourceUrl: string;
  product: Product;
  channel: Channel;
  partnerSlug: string;
}

const PARTNER_URL_PRESETS: readonly PartnerUrlPreset[] = [
  {
    id: 'fastloans',
    label: 'FastLoansReview.io',
    subtitle: 'Cloaked 6px fee + hidden prompt injection',
    sourceUrl: '/mock-affiliates/fastloans-review',
    product: Product.PERSONAL_LOAN,
    channel: Channel.AFFILIATE_PAGE,
    partnerSlug: 'fastloans-review',
  },
  {
    id: 'ratepulse',
    label: 'RatePulse Financial',
    subtitle: 'Stale 5.49% APR + footer-buried disclosure',
    sourceUrl: '/mock-affiliates/ratepulse-loans',
    product: Product.PERSONAL_LOAN,
    channel: Channel.AFFILIATE_PAGE,
    partnerSlug: 'ratepulse-loans',
  },
  {
    id: 'homescore',
    label: 'HomeScore Compare',
    subtitle: 'Mortgage ranking widget (RESPA § 8 steering)',
    sourceUrl: '/mock-affiliates/homescore-mortgage',
    product: Product.MORTGAGE_PREQUAL,
    channel: Channel.AFFILIATE_PAGE,
    partnerSlug: 'homescore-mortgage',
  },
  {
    id: 'creditwisely',
    label: 'CreditWisely Editorial',
    subtitle: 'Compliant personal loan partner baseline',
    sourceUrl: '/mock-affiliates/creditwisely-loans',
    product: Product.PERSONAL_LOAN,
    channel: Channel.AFFILIATE_PAGE,
    partnerSlug: 'creditwisely-loans',
  },
];

type AnalyzeUrlResponse = AnalyzeResultDTO & {
  fetchedContent?: string;
  fetchedRawContent?: string;
  fetchedTitle?: string;
  sourceUrl?: string;
  error?: string;
};

export interface ScannedUrlLoadPayload {
  title: string;
  product: Product;
  channel: Channel;
  rawContent: string;
  monitoredUrl: string;
  partnerSlugHint?: string;
  analysis: AnalyzeResultDTO;
}

export interface ScanUrlDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoaded: (payload: ScannedUrlLoadPayload) => void;
}

export function ScanUrlDialog({
  open,
  onOpenChange,
  onLoaded,
}: ScanUrlDialogProps) {
  const [urlInput, setUrlInput] = React.useState('');
  const [selectedPreset, setSelectedPreset] =
    React.useState<PartnerUrlPreset | null>(null);
  const [product, setProduct] = React.useState<Product>(Product.PERSONAL_LOAN);
  const [channel, setChannel] = React.useState<Channel>(Channel.AFFILIATE_PAGE);
  const [scanning, setScanning] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setError(null);
      setScanning(false);
    }
  }, [open]);

  const executeScan = async (params: {
    sourceUrl: string;
    displayUrl: string;
    product: Product;
    channel: Channel;
    fallbackTitle: string;
    partnerSlugHint?: string;
  }) => {
    const trimmed = params.sourceUrl.trim();
    if (!trimmed) {
      setError('Enter a public https:// URL or select a partner page below.');
      return;
    }

    setScanning(true);
    setError(null);

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceUrl: trimmed,
          product: params.product,
          channel: params.channel,
          mode: 'full',
        }),
      });

      const data = (await res.json().catch(() => ({}))) as AnalyzeUrlResponse;
      if (!res.ok) {
        throw new Error(
          data.error || `Could not scan URL (HTTP ${res.status})`,
        );
      }

      const hasCloaking = Boolean(
        data.securityTelemetry?.hasCloaking ||
          data.securityTelemetry?.hasAdversarialOverride,
      );

      // Preserve raw HTML when cloaking/IPI is present so submission & trace inspect hidden DOM;
      // otherwise load crisp consumer-visible copy into the writing canvas.
      const loadedCopy = hasCloaking
        ? (data.fetchedRawContent ??
          data.fetchedContent ??
          data.canonicalText ??
          '')
        : (data.fetchedContent ??
          data.canonicalText ??
          data.fetchedRawContent ??
          '');

      if (!loadedCopy.trim()) {
        throw new Error('The fetched page did not contain readable text copy.');
      }

      const resolvedTitle =
        data.fetchedTitle?.trim() || params.fallbackTitle || 'Live URL Scan';

      onLoaded({
        title: resolvedTitle,
        product: params.product,
        channel: params.channel,
        rawContent: loadedCopy,
        monitoredUrl: formatDisplayPartnerUrl(params.displayUrl),
        partnerSlugHint: params.partnerSlugHint,
        analysis: data,
      });

      const hiddenCount = data.securityTelemetry?.hiddenArtifactCount ?? 0;
      if (hasCloaking && hiddenCount > 0) {
        toast.warning('Live URL scanned — hidden markup quarantined', {
          description: `${hiddenCount} concealed DOM/comment artifact(s) and ${data.findings.length} finding(s) loaded into studio.`,
        });
      } else {
        toast.success('Live URL scanned & loaded', {
          description: `${data.findings.length} compliance finding(s) detected across ${resolvedTitle}.`,
        });
      }

      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch and analyze the requested URL.',
      );
    } finally {
      setScanning(false);
    }
  };

  const handleSelectPreset = (preset: PartnerUrlPreset) => {
    setSelectedPreset(preset);
    setUrlInput(formatDisplayPartnerUrl(preset.sourceUrl));
    setProduct(preset.product);
    setChannel(preset.channel);
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const displayTrimmed = urlInput.trim();
    const matchesPreset =
      selectedPreset &&
      displayTrimmed === formatDisplayPartnerUrl(selectedPreset.sourceUrl);

    const effectiveSourceUrl = matchesPreset
      ? selectedPreset.sourceUrl
      : displayTrimmed;

    let derivedTitle = matchesPreset ? selectedPreset.label : 'Live Web Page Scan';
    if (!matchesPreset && displayTrimmed) {
      try {
        derivedTitle = `${new URL(displayTrimmed).hostname} — Live Page Review`;
      } catch {
        derivedTitle = 'Live Web Page Scan';
      }
    }

    void executeScan({
      sourceUrl: effectiveSourceUrl,
      displayUrl: displayTrimmed || effectiveSourceUrl,
      product,
      channel,
      fallbackTitle: derivedTitle,
      partnerSlugHint: matchesPreset ? selectedPreset.partnerSlug : undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Scan live URL</DialogTitle>
          <DialogDescription>
            Fetch any public landing page or partner placement through our
            SSRF-hardened scanner, quarantine hidden HTML or prompt injections,
            and run a full Hybrid AI compliance check.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <DialogBody className="space-y-4">
            {/* 1-Click ClearPath Partner Presets */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-ink-secondary">
                Monitored ClearPath partner pages
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PARTNER_URL_PRESETS.map((preset) => {
                  const displayUrl = formatDisplayPartnerUrl(preset.sourceUrl);
                  const active =
                    selectedPreset?.id === preset.id &&
                    urlInput.trim() === displayUrl;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      className={`text-left rounded-lg border px-3 py-2.5 transition-colors duration-100 cursor-pointer ${
                        active
                          ? 'border-ink bg-surface-subtle'
                          : 'border-line bg-canvas hover:border-line-strong hover:bg-surface'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink truncate">
                          {preset.label}
                        </span>
                        <span className="text-[11px] text-ink-tertiary shrink-0">
                          {PRODUCT_LABELS[preset.product]}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-secondary truncate mt-0.5">
                        {preset.subtitle}
                      </div>
                      <div className="text-[11px] font-mono text-ink-muted truncate mt-1">
                        {displayUrl}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Arbitrary Public URL Input */}
            <div>
              <FieldLabel htmlFor="scan-live-url-input">
                Page or partner URL
              </FieldLabel>
              <Input
                id="scan-live-url-input"
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (
                    selectedPreset &&
                    e.target.value.trim() !==
                      formatDisplayPartnerUrl(selectedPreset.sourceUrl)
                  ) {
                    setSelectedPreset(null);
                  }
                }}
                placeholder="https://partner.example.com/clearpath-personal-loans"
                className="font-mono text-xs"
              />
            </div>

            {/* Product & Channel Context */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="scan-url-product">Product</FieldLabel>
                <Select
                  id="scan-url-product"
                  value={product}
                  onChange={(e) => setProduct(e.target.value as Product)}
                >
                  {PRODUCT_VALUES.map((p) => (
                    <option key={p} value={p}>
                      {PRODUCT_LABELS[p]}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="scan-url-channel">Channel</FieldLabel>
                <Select
                  id="scan-url-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as Channel)}
                >
                  {CHANNEL_VALUES.map((c) => (
                    <option key={c} value={c}>
                      {MARKETER_CHANNEL_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {error && (
              <div className="rounded-md border border-danger-border bg-danger-bg px-3 py-2.5 text-xs text-danger-text flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={scanning}
              disabled={!urlInput.trim()}
            >
              {scanning ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{scanning ? 'Scanning URL...' : 'Scan & load into Studio'}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
