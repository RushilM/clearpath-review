'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, FileText, Lock, Send, Zap } from 'lucide-react';
import {
  CHANNEL_LABELS,
  CHANNEL_VALUES,
  Channel,
  ContentFormat,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  Product,
  RISK_TIER_LABELS,
} from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AnalyzeResultDTO,
  AssetMetadata,
  DisclosureSnippetDTO,
} from '@/lib/domain/types';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FieldLabel,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';
import {
  buildChannelFieldsPayload,
  INITIAL_CHANNEL_DRAFT,
  SAMPLE_PRESETS,
  type ChannelDraftState,
  type SamplePreset,
} from '@/components/submit/presets';
import { PreFlightChannelFields } from '@/components/submit/PreFlightChannelFields';
import {
  PreFlightInspector,
  type PreFlightFinding,
} from '@/components/submit/PreFlightInspector';
import { DisclosurePickerDialog } from '@/components/submit/DisclosurePickerDialog';

function inferContentFormat(channel: Channel, text: string): ContentFormat {
  if (channel === Channel.PAID_SEARCH) return ContentFormat.STRUCTURED_AD;
  if (/<\/?(?:div|span|p|html|body|section|footer|table)\b/i.test(text)) {
    return ContentFormat.HTML;
  }
  return ContentFormat.PLAIN_TEXT;
}

function replaceCaseInsensitive(
  source: string,
  target: string,
  replacement: string,
): string | null {
  const idx = source.toLowerCase().indexOf(target.toLowerCase());
  if (idx === -1) return null;
  return source.slice(0, idx) + replacement + source.slice(idx + target.length);
}

export function PreFlightStudio() {
  const router = useRouter();
  const { toast } = useToast();
  const {
    actorName,
    actorRole,
    llmStatus,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [title, setTitle] = React.useState(
    'Q2 Personal Loan Digital Acquisition Draft',
  );
  const [product, setProduct] = React.useState<Product>(Product.PERSONAL_LOAN);
  const [channel, setChannel] = React.useState<Channel>(Channel.OWNED_WEB);
  const [sourceType, setSourceType] = React.useState<'INTERNAL' | 'AFFILIATE'>(
    'INTERNAL',
  );
  const [affiliatePartnerId, setAffiliatePartnerId] = React.useState('');
  const [targetLaunchDate, setTargetLaunchDate] = React.useState(() =>
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  );
  const [offerExpiresAt, setOfferExpiresAt] = React.useState(() =>
    new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10),
  );
  const [channelDraft, setChannelDraft] = React.useState<ChannelDraftState>(
    INITIAL_CHANNEL_DRAFT,
  );
  const [rawContent, setRawContent] = React.useState(
    'Consolidate high-interest debt with ClearPath Personal Loans. Fixed rates from 7.49%–24.99% APR with no hidden fees and instant funding upon approval. Check your rate in 2 minutes with zero credit impact.',
  );
  const [disclosureIdsUsed, setDisclosureIdsUsed] = React.useState<string[]>(
    [],
  );

  const [partners, setPartners] = React.useState<AffiliatePartnerDTO[]>([]);
  const [disclosures, setDisclosures] = React.useState<DisclosureSnippetDTO[]>(
    [],
  );
  const [disclosureDrawerOpen, setDisclosureDrawerOpen] = React.useState(false);

  const [analysis, setAnalysis] = React.useState<AnalyzeResultDTO | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [runningDeepAi, setRunningDeepAi] = React.useState(false);
  const [analyzeError, setAnalyzeError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const patchChannelDraft = React.useCallback(
    (patch: Partial<ChannelDraftState>) => {
      setChannelDraft((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const effectiveRawContent = React.useMemo(
    () =>
      channel === Channel.PAID_SEARCH
        ? `${channelDraft.headline.trim()} | ${channelDraft.description.trim()}`
        : rawContent,
    [channel, channelDraft.headline, channelDraft.description, rawContent],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    async function loadRefs() {
      try {
        const [affRes, discRes] = await Promise.all([
          fetch('/api/affiliates', {
            cache: 'no-store',
            signal: controller.signal,
          }),
          fetch('/api/policy/disclosures', {
            cache: 'no-store',
            signal: controller.signal,
          }),
        ]);
        if (affRes.ok) {
          const data = (await affRes.json()) as {
            partners?: AffiliatePartnerDTO[];
          };
          if (Array.isArray(data.partners)) setPartners(data.partners);
        }
        if (discRes.ok) {
          const data = (await discRes.json()) as
            | DisclosureSnippetDTO[]
            | { disclosures?: DisclosureSnippetDTO[] };
          setDisclosures(Array.isArray(data) ? data : data.disclosures ?? []);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    void loadRefs();
    return () => controller.abort();
  }, []);

  const buildMetadata = React.useCallback((): AssetMetadata => {
    return {
      submissionType: sourceType === 'AFFILIATE' ? 'AFFILIATE' : 'INTERNAL',
      targetLaunchDate: targetLaunchDate || null,
      offerExpiresAt: offerExpiresAt || null,
      submittedBy: actorName,
      disclosureIdsUsed,
      sourceUrl:
        channel === Channel.AFFILIATE_PAGE && channelDraft.monitoredUrl
          ? channelDraft.monitoredUrl
          : null,
      channelFields: buildChannelFieldsPayload(channel, channelDraft),
    };
  }, [
    sourceType,
    targetLaunchDate,
    offerExpiresAt,
    actorName,
    disclosureIdsUsed,
    channel,
    channelDraft,
  ]);

  const runAnalysis = React.useCallback(
    async (mode: 'preflight' | 'full', signal?: AbortSignal) => {
      const contentToScan = effectiveRawContent.trim();
      if (!contentToScan) {
        setAnalysis(null);
        setAnalyzeError(null);
        return;
      }

      if (mode === 'full') setRunningDeepAi(true);
      else setAnalyzing(true);
      setAnalyzeError(null);

      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            mode,
            product,
            channel,
            contentFormat: inferContentFormat(channel, contentToScan),
            rawContent: contentToScan,
            title,
            affiliatePartnerId:
              sourceType === 'AFFILIATE' || channel === Channel.AFFILIATE_PAGE
                ? affiliatePartnerId || null
                : null,
            metadata: buildMetadata(),
          }),
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errBody.error || `Pre-flight check failed (HTTP ${res.status})`,
          );
        }

        const result = (await res.json()) as AnalyzeResultDTO;
        setAnalysis(result);
        if (mode === 'full') {
          toast({
            title:
              result.engineMode === 'HYBRID_OAUTH' ||
              result.engineMode === 'HYBRID_SERVER'
                ? 'Deep Hybrid AI check complete'
                : 'Deterministic check complete',
            description:
              result.engineMode === 'DETERMINISTIC_FALLBACK'
                ? 'LLM unavailable; fell back cleanly to deterministic policy rules.'
                : `Evaluated in ${result.securityTelemetry?.engineDurationMs ?? 0}ms (${result.findings.length} finding${result.findings.length === 1 ? '' : 's'}).`,
            variant:
              result.engineMode === 'DETERMINISTIC_FALLBACK'
                ? 'warning'
                : 'info',
          });
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setAnalyzeError(
          err instanceof Error ? err.message : 'Unable to run pre-flight check.',
        );
      } finally {
        if (mode === 'full') setRunningDeepAi(false);
        else setAnalyzing(false);
      }
    },
    [
      effectiveRawContent,
      channel,
      product,
      title,
      sourceType,
      affiliatePartnerId,
      buildMetadata,
      toast,
    ],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runAnalysis('preflight', controller.signal);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [runAnalysis]);

  const applyPreset = (preset: SamplePreset) => {
    setTitle(preset.title);
    setProduct(preset.product);
    setChannel(preset.channel);
    setSourceType(preset.sourceType);
    if (preset.channel === Channel.PAID_SEARCH) {
      patchChannelDraft({
        headline: preset.channelFields.headline ?? '',
        description: preset.channelFields.description ?? '',
        displayUrl: preset.channelFields.displayUrl ?? 'clearpathfinancial.com',
      });
    } else {
      setRawContent(preset.rawContent);
    }
    if (preset.channel === Channel.EMAIL) {
      patchChannelDraft({
        emailSubject: preset.channelFields.subject ?? '',
        hasPhysicalAddress: Boolean(preset.channelFields.hasPhysicalAddress),
        hasUnsubscribeLink: Boolean(preset.channelFields.hasUnsubscribeLink),
      });
    }
    toast({
      title: `Loaded preset: ${preset.label}`,
      description: 'Live <50ms deterministic pre-flight updated automatically.',
      variant: 'info',
      durationMs: 2400,
    });
  };

  const handleApplyFix = (finding: PreFlightFinding) => {
    const rewrite = finding.suggestedRewrite;
    if (!rewrite) return;
    const target = finding.exactQuote;

    if (channel === Channel.PAID_SEARCH) {
      const nextHeadline = target
        ? replaceCaseInsensitive(channelDraft.headline, target, rewrite)
        : null;
      const nextDescription = target
        ? replaceCaseInsensitive(channelDraft.description, target, rewrite)
        : null;
      if (nextHeadline !== null) patchChannelDraft({ headline: nextHeadline });
      else if (nextDescription !== null)
        patchChannelDraft({ description: nextDescription });
      else patchChannelDraft({ description: rewrite });
    } else {
      const replaced = target
        ? replaceCaseInsensitive(rawContent, target, rewrite)
        : null;
      if (replaced !== null) {
        setRawContent(replaced);
      } else if (
        !rawContent.toLowerCase().includes(rewrite.toLowerCase().slice(0, 32))
      ) {
        setRawContent((prev) =>
          prev.trim() ? `${prev.trim()}\n\n${rewrite}` : rewrite,
        );
      }
    }

    toast({
      title: `Applied fix for ${finding.ruleId}`,
      description: 'Copy updated and re-scanning in <50ms.',
      variant: 'success',
      durationMs: 2400,
    });
  };

  const handleInsertDisclosure = (snippet: DisclosureSnippetDTO) => {
    if (channel === Channel.PAID_SEARCH) {
      patchChannelDraft({
        description: channelDraft.description.trim()
          ? `${channelDraft.description.trim()} ${snippet.body}`
          : snippet.body,
      });
    } else {
      setRawContent((prev) =>
        prev.trim() ? `${prev.trim()}\n\n${snippet.body}` : snippet.body,
      );
    }
    setDisclosureIdsUsed((prev) =>
      prev.includes(snippet.id) ? prev : [...prev, snippet.id],
    );
    setDisclosureDrawerOpen(false);
    toast({
      title: `Inserted ${snippet.id}`,
      description: `Locked disclosure "${snippet.title}" added to draft.`,
      variant: 'success',
      durationMs: 2600,
    });
  };

  const handleSubmitToQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !effectiveRawContent.trim()) {
      toast({
        title: 'Title and copy are required',
        description:
          'Enter both an asset title and marketing copy before submitting.',
        variant: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          product,
          channel,
          contentFormat: inferContentFormat(channel, effectiveRawContent),
          rawContent: effectiveRawContent.trim(),
          affiliatePartnerId:
            sourceType === 'AFFILIATE' || channel === Channel.AFFILIATE_PAGE
              ? affiliatePartnerId || null
              : null,
          expiresAt: offerExpiresAt
            ? new Date(`${offerExpiresAt}T23:59:59Z`).toISOString()
            : null,
          actorName,
          actorRole,
          metadata: buildMetadata(),
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Failed to submit asset (HTTP ${res.status})`,
        );
      }

      const created = (await res.json()) as {
        id?: string;
        assetCode?: string;
        asset?: { id?: string; assetCode?: string };
      };
      const newId = created.asset?.id ?? created.id;
      const newCode = created.asset?.assetCode ?? created.assetCode ?? newId;

      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast({
        title: `Submitted ${newCode ?? 'asset'} to Review Queue`,
        description: analysis
          ? `Pre-triaged as ${RISK_TIER_LABELS[analysis.riskTier]} (Risk ${analysis.riskScore}/100).`
          : 'Immutable v1 snapshot created and hashed into the audit log.',
        variant: 'success',
      });

      router.push(newId ? `/assets/${encodeURIComponent(newId)}` : '/queue');
    } catch (err) {
      toast({
        title: 'Submission failed',
        description:
          err instanceof Error ? err.message : 'Unable to create asset.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const smsSegments = Math.max(1, Math.ceil(rawContent.length / 160));

  return (
    <form
      onSubmit={handleSubmitToQueue}
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
    >
      <div className="xl:col-span-7 space-y-4">
        <Card>
          <CardContent className="py-3 px-4 flex flex-wrap items-center justify-between gap-2.5 bg-[#F8FAFC] rounded-lg">
            <div className="flex items-center gap-2">
              <Zap className="h-3.5 w-3.5 text-[#2563EB] shrink-0" />
              <span className="text-xs font-semibold text-[#0F172A]">
                Quick Sample Presets
              </span>
              <span className="text-xs text-[#64748B] hidden sm:inline">
                Test instant shift-left deflection:
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SAMPLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-white border border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] transition-colors cursor-pointer"
                >
                  <span>{preset.label}</span>
                  <Badge tone={preset.badgeTone} size="xs">
                    {preset.badge}
                  </Badge>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="py-2.5">
            <div>
              <CardTitle>Structured Intake Metadata</CardTitle>
              <p className="text-[11.5px] text-[#64748B] mt-0.5">
                Captures product, channel, launch dates, and regulatory
                guardrail flags upfront.
              </p>
            </div>
            <Badge tone="neutral" size="xs" mono>
              Shift-Left v1
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3.5">
            <div>
              <FieldLabel htmlFor="preflight-title" required>
                Asset / Campaign Title
              </FieldLabel>
              <Input
                id="preflight-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Q2 Personal Loan Fixed APR Landing Page"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <FieldLabel htmlFor="preflight-product" required>
                  Product Line
                </FieldLabel>
                <Select
                  id="preflight-product"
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
                <FieldLabel htmlFor="preflight-channel" required>
                  Distribution Channel
                </FieldLabel>
                <Select
                  id="preflight-channel"
                  value={channel}
                  onChange={(e) => {
                    const nextChannel = e.target.value as Channel;
                    setChannel(nextChannel);
                    if (nextChannel === Channel.AFFILIATE_PAGE) {
                      setSourceType('AFFILIATE');
                    }
                  }}
                >
                  {CHANNEL_VALUES.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <FieldLabel htmlFor="preflight-source" required>
                  Source Type
                </FieldLabel>
                <Select
                  id="preflight-source"
                  value={sourceType}
                  onChange={(e) =>
                    setSourceType(e.target.value as 'INTERNAL' | 'AFFILIATE')
                  }
                >
                  <option value="INTERNAL">Internal (Owned)</option>
                  <option value="AFFILIATE">Third-Party Affiliate</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(sourceType === 'AFFILIATE' ||
                channel === Channel.AFFILIATE_PAGE) && (
                <div>
                  <FieldLabel htmlFor="preflight-partner" required>
                    Affiliate Partner
                  </FieldLabel>
                  <Select
                    id="preflight-partner"
                    value={affiliatePartnerId}
                    onChange={(e) => setAffiliatePartnerId(e.target.value)}
                  >
                    <option value="">Select partner...</option>
                    {partners.map((partner) => (
                      <option key={partner.id} value={partner.id}>
                        {partner.name} ({partner.domain})
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div>
                <FieldLabel htmlFor="preflight-launch">
                  Target Launch Date
                </FieldLabel>
                <Input
                  id="preflight-launch"
                  type="date"
                  value={targetLaunchDate}
                  onChange={(e) => setTargetLaunchDate(e.target.value)}
                  className="font-mono text-xs tabular-nums"
                />
              </div>

              <div>
                <FieldLabel htmlFor="preflight-expiry">
                  Offer / Approval Expiry
                </FieldLabel>
                <Input
                  id="preflight-expiry"
                  type="date"
                  value={offerExpiresAt}
                  onChange={(e) => setOfferExpiresAt(e.target.value)}
                  className="font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <PreFlightChannelFields
              channel={channel}
              draft={channelDraft}
              onPatch={patchChannelDraft}
            />
          </CardContent>
        </Card>

        {channel !== Channel.PAID_SEARCH ? (
          <Card>
            <CardHeader className="py-2.5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#475569]" />
                <CardTitle>Marketing Copy Draft</CardTitle>
                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                  {rawContent.length} chars
                  {channel === Channel.SMS
                    ? ` · ${smsSegments} SMS seg${smsSegments > 1 ? 's' : ''}`
                    : ''}
                </span>
              </div>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => setDisclosureDrawerOpen(true)}
              >
                <BookOpen className="h-3.5 w-3.5" />+ Insert Approved Disclosure
              </Button>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <Textarea
                aria-label="Marketing copy draft"
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                rows={8}
                placeholder="Paste ad copy, landing page copy, email text, SMS copy, or raw affiliate HTML..."
                className="min-h-[180px] font-sans text-[13.5px] leading-relaxed"
              />
              {disclosureIdsUsed.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-[#64748B]">
                    Locked disclosures inserted:
                  </span>
                  {disclosureIdsUsed.map((id) => (
                    <Badge key={id} tone="emerald" size="xs" mono>
                      <Lock className="h-2.5 w-2.5" />
                      {id}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
            <span className="text-xs text-[#475569]">
              Need verified APR or NMLS language for your Search ad?
            </span>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setDisclosureDrawerOpen(true)}
            >
              <BookOpen className="h-3.5 w-3.5" />+ Insert Approved Disclosure
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
          <div className="text-xs text-[#64748B]">
            Submitting creates immutable{' '}
            <span className="font-mono text-[#0F172A]">v1</span> (SHA-256
            hashed) as{' '}
            <span className="font-medium text-[#0F172A]">{actorName}</span> and
            routes directly to the matching SLA tier.
          </div>
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={submitting}
            disabled={!effectiveRawContent.trim() || !title.trim()}
          >
            <Send className="h-3.5 w-3.5" />
            Submit to Queue
          </Button>
        </div>
      </div>

      <PreFlightInspector
        analysis={analysis}
        analyzing={analyzing}
        runningDeepAi={runningDeepAi}
        analyzeError={analyzeError}
        canRunDeepAi={Boolean(effectiveRawContent.trim())}
        llmTooltip={
          llmStatus.connected
            ? `Run grounded semantic audit with ${llmStatus.activeModel}`
            : 'Runs Hybrid AI if server/OAuth key is active, otherwise deterministic fallback'
        }
        onRunDeepAi={() => void runAnalysis('full')}
        onApplyFix={handleApplyFix}
        product={product}
        channel={channel}
        rawContent={rawContent}
        channelDraft={channelDraft}
      />

      <DisclosurePickerDialog
        open={disclosureDrawerOpen}
        onOpenChange={setDisclosureDrawerOpen}
        disclosures={disclosures}
        product={product}
        channel={channel}
        onInsert={handleInsertDisclosure}
      />
    </form>
  );
}
