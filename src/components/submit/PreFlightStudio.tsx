'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  Calendar,
  ChevronDown,
  FileSpreadsheet,
  Globe,
  Mail,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CHANNEL_VALUES,
  Channel,
  ContentFormat,
  PRODUCT_LABELS,
  PRODUCT_VALUES,
  Product,
} from '@/lib/domain/enums';
import type {
  AffiliatePartnerDTO,
  AnalyzeResultDTO,
  AssetDetailDTO,
  AssetMetadata,
  DisclosureSnippetDTO,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  PageHeaderActions,
  PageHeaderTitle,
  useWorkspace,
} from '@/components/shell';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FieldLabel,
  Input,
  Select,
  StatusDot,
  Textarea,
} from '@/components/ui';
import {
  MARKETER_CHANNEL_LABELS,
  extractReviewerNoteForMarketer,
  isOwnedMarketingAsset,
  type MarketerRevisionNote,
} from '@/components/marketer/marketer-helpers';
import {
  INITIAL_CHANNEL_DRAFT,
  SAMPLE_PRESETS,
  buildChannelFieldsPayload,
  hydrateChannelDraftFromAsset,
  type ChannelDraftState,
  type SamplePreset,
} from '@/components/submit/presets';
import { PreFlightChannelFields } from '@/components/submit/PreFlightChannelFields';
import {
  PreFlightInspector,
  type PreFlightFinding,
} from '@/components/submit/PreFlightInspector';
import { DisclosurePickerDialog } from '@/components/submit/DisclosurePickerDialog';
import { CsvImportDialog } from '@/components/submit/CsvImportPanel';
import { ForwardedEmailDialog } from '@/components/submit/ForwardedEmailPanel';
import {
  ScanUrlDialog,
  type ScannedUrlLoadPayload,
} from '@/components/submit/ScanUrlDialog';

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

function toYmdOrDefault(iso: string | null | undefined, fallbackDays: number): string {
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return new Date(Date.now() + fallbackDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export interface PreFlightStudioProps {
  reviseId?: string | null;
  templateId?: string | null;
  initialImportModal?: 'csv' | 'email' | 'url' | null;
}

export function PreFlightStudio({
  reviseId = null,
  templateId = null,
  initialImportModal = null,
}: PreFlightStudioProps) {
  const router = useRouter();
  const {
    actorName,
    actorRole,
    workspaceAssets,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [title, setTitle] = React.useState('');
  const [product, setProduct] = React.useState<Product>(Product.PERSONAL_LOAN);
  const [channel, setChannel] = React.useState<Channel>(Channel.OWNED_WEB);
  const [affiliatePartnerId, setAffiliatePartnerId] = React.useState('');
  const [targetLaunchDate, setTargetLaunchDate] = React.useState(() =>
    toYmdOrDefault(null, 7),
  );
  const [offerExpiresAt, setOfferExpiresAt] = React.useState(() =>
    toYmdOrDefault(null, 90),
  );
  const [showDates, setShowDates] = React.useState(false);

  const [channelDraft, setChannelDraft] = React.useState<ChannelDraftState>(
    INITIAL_CHANNEL_DRAFT,
  );
  const [rawContent, setRawContent] = React.useState('');
  const [disclosureIdsUsed, setDisclosureIdsUsed] = React.useState<string[]>(
    [],
  );
  const [editorMode, setEditorMode] = React.useState<'write' | 'preview'>(
    'write',
  );

  // Revision / Template Context
  const [loadingSourceAsset, setLoadingSourceAsset] = React.useState(false);
  const [reviseContext, setReviseContext] = React.useState<{
    assetId: string;
    title: string;
    nextVersionNumber: number;
    reviewerNote: MarketerRevisionNote;
  } | null>(null);
  const [templateNoticeTitle, setTemplateNoticeTitle] = React.useState<
    string | null
  >(null);

  // Reference Data
  const [partners, setPartners] = React.useState<AffiliatePartnerDTO[]>([]);
  const [disclosures, setDisclosures] = React.useState<DisclosureSnippetDTO[]>(
    [],
  );

  // Dialogs
  const [disclosureDialogOpen, setDisclosureDialogOpen] = React.useState(false);
  const [csvDialogOpen, setCsvDialogOpen] = React.useState(
    initialImportModal === 'csv',
  );
  const [emailDialogOpen, setEmailDialogOpen] = React.useState(
    initialImportModal === 'email',
  );
  const [urlDialogOpen, setUrlDialogOpen] = React.useState(
    initialImportModal === 'url',
  );

  // Live Analysis State
  const [analysis, setAnalysis] = React.useState<AnalyzeResultDTO | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [analyzeError, setAnalyzeError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const skipPreflightForContentRef = React.useRef<string | null>(null);

  // Sync URL ?import=csv|email|url changes into dialog state
  React.useEffect(() => {
    if (initialImportModal === 'csv') {
      setCsvDialogOpen(true);
      setEmailDialogOpen(false);
      setUrlDialogOpen(false);
    } else if (initialImportModal === 'email') {
      setEmailDialogOpen(true);
      setCsvDialogOpen(false);
      setUrlDialogOpen(false);
    } else if (initialImportModal === 'url') {
      setUrlDialogOpen(true);
      setCsvDialogOpen(false);
      setEmailDialogOpen(false);
    }
  }, [initialImportModal]);

  const handleCsvDialogChange = (nextOpen: boolean) => {
    setCsvDialogOpen(nextOpen);
    if (!nextOpen && initialImportModal === 'csv') {
      router.replace('/submit', { scroll: false });
    }
  };

  const handleEmailDialogChange = (nextOpen: boolean) => {
    setEmailDialogOpen(nextOpen);
    if (!nextOpen && initialImportModal === 'email') {
      router.replace('/submit', { scroll: false });
    }
  };

  const handleUrlDialogChange = (nextOpen: boolean) => {
    setUrlDialogOpen(nextOpen);
    if (!nextOpen && initialImportModal === 'url') {
      router.replace('/submit', { scroll: false });
    }
  };

  const patchChannelDraft = React.useCallback(
    (patch: Partial<ChannelDraftState>) => {
      setChannelDraft((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const effectiveRawContent = React.useMemo(() => {
    if (channel === Channel.PAID_SEARCH) {
      const h = channelDraft.headline.trim();
      const d = channelDraft.description.trim();
      if (!h && !d) return '';
      return `${h} | ${d}`;
    }
    return rawContent;
  }, [channel, channelDraft.headline, channelDraft.description, rawContent]);

  // Load approved disclosures & partners
  React.useEffect(() => {
    const controller = new AbortController();
    async function loadRefs() {
      try {
        const [discRes, affRes] = await Promise.all([
          fetch('/api/policy/disclosures', {
            cache: 'no-store',
            signal: controller.signal,
          }),
          fetch('/api/affiliates', {
            cache: 'no-store',
            signal: controller.signal,
          }),
        ]);
        if (discRes.ok) {
          const data = (await discRes.json()) as
            | DisclosureSnippetDTO[]
            | { disclosures?: DisclosureSnippetDTO[] };
          setDisclosures(Array.isArray(data) ? data : (data.disclosures ?? []));
        }
        if (affRes.ok) {
          const data = (await affRes.json()) as {
            partners?: AffiliatePartnerDTO[];
          };
          if (Array.isArray(data.partners)) setPartners(data.partners);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    void loadRefs();
    return () => controller.abort();
  }, []);

  // Load ?revise=<id> or ?template=<id>
  React.useEffect(() => {
    const sourceId = reviseId || templateId;
    if (!sourceId) {
      setReviseContext(null);
      setTemplateNoticeTitle(null);
      return;
    }

    const controller = new AbortController();
    const targetAssetId = sourceId;
    async function loadSource() {
      setLoadingSourceAsset(true);
      try {
        const res = await fetch(
          `/api/assets/${encodeURIComponent(targetAssetId)}`,
          { cache: 'no-store', signal: controller.signal },
        );
        if (!res.ok) {
          throw new Error('Could not load campaign details.');
        }
        const detail = (await res.json()) as AssetDetailDTO;
        const asset = detail.asset;
        const copy =
          detail.currentVersion?.rawContent ??
          detail.currentVersion?.canonicalText ??
          '';

        setProduct(asset.product);
        setChannel(asset.channel);
        setAffiliatePartnerId(asset.affiliatePartnerId ?? '');
        setRawContent(copy);
        setChannelDraft(
          hydrateChannelDraftFromAsset(asset.channel, copy, asset.metadata),
        );
        setDisclosureIdsUsed(asset.metadata?.disclosureIdsUsed ?? []);
        setTargetLaunchDate(
          toYmdOrDefault(asset.metadata?.targetLaunchDate, 7),
        );
        setOfferExpiresAt(toYmdOrDefault(asset.expiresAt, 90));

        if (reviseId) {
          setTitle(asset.title);
          setTemplateNoticeTitle(null);
          setReviseContext({
            assetId: asset.id,
            title: asset.title,
            nextVersionNumber: asset.currentVersionNumber + 1,
            reviewerNote: extractReviewerNoteForMarketer(asset, detail),
          });
        } else {
          setTitle(`${asset.title} (Copy)`);
          setReviseContext(null);
          setTemplateNoticeTitle(asset.title);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        toast.error('Could not load campaign', {
          description:
            err instanceof Error ? err.message : 'Please try again.',
        });
      } finally {
        if (!controller.signal.aborted) {
          setLoadingSourceAsset(false);
        }
      }
    }

    void loadSource();
    return () => controller.abort();
  }, [reviseId, templateId]);

  const buildMetadata = React.useCallback((): AssetMetadata => {
    const isAffiliate = channel === Channel.AFFILIATE_PAGE;
    return {
      submissionType: isAffiliate ? 'AFFILIATE' : 'INTERNAL',
      targetLaunchDate: targetLaunchDate || null,
      offerExpiresAt: offerExpiresAt || null,
      submittedBy: actorName,
      disclosureIdsUsed,
      sourceUrl:
        isAffiliate && channelDraft.monitoredUrl
          ? channelDraft.monitoredUrl
          : null,
      channelFields: buildChannelFieldsPayload(channel, channelDraft),
    };
  }, [
    channel,
    targetLaunchDate,
    offerExpiresAt,
    actorName,
    disclosureIdsUsed,
    channelDraft,
  ]);

  // Debounced live pre-flight checks (~450ms) with AbortController cleanup
  React.useEffect(() => {
    const contentToScan = effectiveRawContent.trim();
    if (!contentToScan) {
      setAnalysis(null);
      setAnalyzeError(null);
      setAnalyzing(false);
      return;
    }

    // Preserve full Hybrid AI scan results just loaded from Scan Live URL until copy is edited
    if (skipPreflightForContentRef.current === contentToScan) {
      skipPreflightForContentRef.current = null;
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setAnalyzing(true);
      setAnalyzeError(null);
      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            mode: 'preflight',
            product,
            channel,
            contentFormat: inferContentFormat(channel, contentToScan),
            rawContent: contentToScan,
            title: title || undefined,
            affiliatePartnerId:
              channel === Channel.AFFILIATE_PAGE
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
            errBody.error || `Could not run pre-flight check (HTTP ${res.status})`,
          );
        }

        const result = (await res.json()) as AnalyzeResultDTO;
        setAnalysis(result);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setAnalyzeError(
          err instanceof Error
            ? err.message
            : 'Unable to run pre-flight checks right now.',
        );
      } finally {
        if (!controller.signal.aborted) {
          setAnalyzing(false);
        }
      }
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    effectiveRawContent,
    product,
    channel,
    title,
    affiliatePartnerId,
    buildMetadata,
  ]);

  const applyPreset = (preset: SamplePreset) => {
    if (reviseContext) {
      router.replace('/submit', { scroll: false });
      setReviseContext(null);
    }
    setTemplateNoticeTitle(null);
    setTitle(preset.title);
    setProduct(preset.product);
    setChannel(preset.channel);
    setDisclosureIdsUsed([]);
    setEditorMode('write');

    if (preset.channel === Channel.PAID_SEARCH) {
      setRawContent('');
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

    toast.info(`Loaded sample draft: ${preset.label}`);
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

    toast.success('Updated copy with suggested fix');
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
    setDisclosureDialogOpen(false);
    toast.success('Inserted approved disclosure', {
      description: snippet.title,
    });
  };

  const canSubmit = Boolean(title.trim() && effectiveRawContent.trim());

  const handleSubmit = async () => {
    if (!title.trim() || !effectiveRawContent.trim()) {
      toast.warning('Add a title and campaign copy before submitting');
      return;
    }

    setSubmitting(true);
    try {
      if (reviseContext) {
        const res = await fetch(
          `/api/assets/${encodeURIComponent(reviseContext.assetId)}/versions`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rawContent: effectiveRawContent.trim(),
              contentFormat: inferContentFormat(channel, effectiveRawContent),
              submittedBy: actorName,
              actorRole,
              channelFields: buildChannelFieldsPayload(channel, channelDraft),
              metadata: buildMetadata(),
            }),
          },
        );

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            errBody.error || `Could not submit revision (HTTP ${res.status})`,
          );
        }

        await refreshWorkspaceCounts();
        bumpWorkspaceRevision();

        toast.success('Revision submitted for review', {
          description: `${reviseContext.title} (version ${reviseContext.nextVersionNumber})`,
        });

        router.push(
          `/queue?asset=${encodeURIComponent(reviseContext.assetId)}`,
        );
        return;
      }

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
            channel === Channel.AFFILIATE_PAGE
              ? affiliatePartnerId || null
              : null,
          expiresAt: offerExpiresAt
            ? new Date(`${offerExpiresAt}T23:59:59Z`).toISOString()
            : null,
          actorName,
          actorRole,
          analysisMode: 'full',
          metadata: buildMetadata(),
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errBody.error || `Could not submit campaign (HTTP ${res.status})`,
        );
      }

      const created = (await res.json()) as {
        id?: string;
        asset?: { id?: string };
      };
      const newId = created.asset?.id ?? created.id;

      await refreshWorkspaceCounts();
      bumpWorkspaceRevision();

      toast.success('Submitted for full AI & policy review', {
        description: title.trim(),
      });

      router.push(newId ? `/queue?asset=${encodeURIComponent(newId)}` : '/queue');
    } catch (err) {
      toast.error('Submission failed', {
        description:
          err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUrlScanLoaded = React.useCallback(
    (payload: ScannedUrlLoadPayload) => {
      if (reviseContext) {
        router.replace('/submit', { scroll: false });
        setReviseContext(null);
      }
      setTemplateNoticeTitle(null);
      setTitle(payload.title);
      setProduct(payload.product);
      setChannel(payload.channel);
      setRawContent(payload.rawContent);
      setDisclosureIdsUsed([]);
      setEditorMode('write');

      if (payload.channel === Channel.AFFILIATE_PAGE) {
        patchChannelDraft({ monitoredUrl: payload.monitoredUrl });
        if (payload.partnerSlugHint) {
          const matched = partners.find(
            (p) => p.slug === payload.partnerSlugHint,
          );
          if (matched) {
            setAffiliatePartnerId(matched.id);
          }
        }
      }

      skipPreflightForContentRef.current = payload.rawContent.trim();
      setAnalysis(payload.analysis);
      setAnalyzeError(null);
    },
    [reviseContext, router, patchChannelDraft, partners],
  );

  const revisionsNeeded = React.useMemo(
    () =>
      workspaceAssets
        .filter(
          (a) =>
            isOwnedMarketingAsset(a) &&
            (a.status === 'CHANGES_REQUESTED' ||
              a.status === 'STALE_RATE_DRIFT') &&
            a.id !== reviseContext?.assetId,
        )
        .sort((a, b) => a.assetCode.localeCompare(b.assetCode)),
    [workspaceAssets, reviseContext?.assetId],
  );

  const insertedDisclosures = React.useMemo(() => {
    if (disclosureIdsUsed.length === 0) return [];
    const byId = new Map(disclosures.map((d) => [d.id, d]));
    return disclosureIdsUsed
      .map((id) => byId.get(id))
      .filter((d): d is DisclosureSnippetDTO => Boolean(d));
  }, [disclosureIdsUsed, disclosures]);

  const smsSegments = Math.max(1, Math.ceil(rawContent.length / 160));
  const isRevising = Boolean(reviseContext);

  return (
    <>
      <PageHeaderTitle title={isRevising ? 'Revise Campaign' : 'New Campaign'} />

      <PageHeaderActions>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <span>Import</span>
              <ChevronDown
                className="h-3.5 w-3.5 text-ink-tertiary"
                aria-hidden="true"
              />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => setUrlDialogOpen(true)}>
              <Globe
                className="h-3.5 w-3.5 text-ink-tertiary"
                aria-hidden="true"
              />
              <span>Scan Live URL</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setCsvDialogOpen(true)}>
              <FileSpreadsheet
                className="h-3.5 w-3.5 text-ink-tertiary"
                aria-hidden="true"
              />
              <span>Import Spreadsheet (CSV)</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setEmailDialogOpen(true)}>
              <Mail
                className="h-3.5 w-3.5 text-ink-tertiary"
                aria-hidden="true"
              />
              <span>Paste Forwarded Email</span>
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            <DropdownMenuLabel>Sample drafts</DropdownMenuLabel>

            {SAMPLE_PRESETS.map((preset) => (
              <DropdownMenuItem
                key={preset.id}
                onSelect={() => applyPreset(preset)}
              >
                <div className="min-w-0">
                  <div className="text-[13px] text-ink truncate">
                    {preset.label}
                  </div>
                  <div className="text-[11px] text-ink-tertiary truncate">
                    {preset.description}
                  </div>
                </div>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant="primary"
          size="sm"
          loading={submitting}
          disabled={!canSubmit || loadingSourceAsset}
          onClick={() => void handleSubmit()}
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isRevising ? 'Submit Revision' : 'Submit for review'}</span>
        </Button>
      </PageHeaderActions>

      <div className="max-w-6xl mx-auto px-6 sm:px-8 py-6 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-8 items-start">
        {/* Left Calm Writing Canvas */}
        <div className="min-w-0 space-y-5">
          {/* 1-Click Owned Campaigns Needing Revision Strip */}
          {!reviseContext && revisionsNeeded.length > 0 && (
            <div className="rounded-lg border border-warning-border bg-warning-bg/70 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <StatusDot tone="warning" className="shrink-0" />
                <span className="text-xs font-medium text-warning-text shrink-0">
                  Needs revision:
                </span>
                <span className="text-xs text-ink truncate">
                  <span className="font-mono text-[11.5px] text-ink-secondary mr-1.5">
                    {revisionsNeeded[0].assetCode}
                  </span>
                  <span className="font-medium">
                    {revisionsNeeded[0].title}
                  </span>
                  {revisionsNeeded.length > 1 && (
                    <span className="text-ink-tertiary ml-1.5 tabular-nums">
                      (+{revisionsNeeded.length - 1} more)
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {revisionsNeeded.slice(0, 2).map((item, idx) => (
                  <Link
                    key={item.id}
                    href={`/submit?revise=${encodeURIComponent(item.id)}`}
                    className="inline-flex items-center h-7 px-2.5 rounded-md border border-warning-border bg-surface hover:bg-surface-hover text-xs font-medium text-ink whitespace-nowrap transition-colors duration-100"
                  >
                    {idx === 0
                      ? 'Load into Studio'
                      : `Load ${item.assetCode}`}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Quiet Revision Banner */}
          {reviseContext && (
            <div className="rounded-lg border border-warning-border bg-warning-bg px-4 py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[13px] font-semibold text-warning-text tabular-nums">
                  Revising {reviseContext.title} — submitting version{' '}
                  {reviseContext.nextVersionNumber}
                </div>
                <Link
                  href="/submit"
                  className="text-xs font-medium text-warning-text hover:underline whitespace-nowrap"
                >
                  Start new campaign
                </Link>
              </div>
              {reviseContext.reviewerNote.body && (
                <p className="text-xs text-warning-text/90 leading-relaxed">
                  {reviseContext.reviewerNote.authorName && (
                    <span className="font-medium mr-1">
                      {reviseContext.reviewerNote.authorName}:
                    </span>
                  )}
                  &ldquo;{reviseContext.reviewerNote.body}&rdquo;
                </p>
              )}
            </div>
          )}

          {/* Quiet Template Banner */}
          {templateNoticeTitle && !reviseContext && (
            <div className="rounded-lg border border-line bg-canvas px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-ink-secondary">
              <span>
                Started from approved template:{' '}
                <span className="font-medium text-ink">
                  {templateNoticeTitle}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setTemplateNoticeTitle(null)}
                aria-label="Dismiss template notice"
                className="text-ink-tertiary hover:text-ink transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loadingSourceAsset ? (
            <div className="space-y-4">
              <div className="h-8 w-2/3 rounded bg-surface-subtle" />
              <div className="h-9 w-80 rounded bg-surface-subtle" />
              <div className="h-64 rounded-lg border border-line bg-canvas" />
            </div>
          ) : (
            <>
              {/* Borderless Large Title Input */}
              <div>
                <input
                  type="text"
                  aria-label="Campaign title"
                  value={title}
                  readOnly={isRevising}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Untitled campaign"
                  className={cn(
                    'w-full bg-transparent text-[22px] font-semibold tracking-[-0.02em] text-ink placeholder:text-ink-muted',
                    'border-0 border-b border-transparent pb-1.5 focus:outline-none focus:border-line transition-colors duration-100',
                    isRevising && 'cursor-default text-ink',
                  )}
                />
              </div>

              {/* Compact Inline Selector Bar */}
              <div className="flex flex-wrap items-center gap-2.5 pb-4 border-b border-line-subtle">
                <div className="w-44">
                  <Select
                    aria-label="Product"
                    value={product}
                    disabled={isRevising}
                    onChange={(e) => setProduct(e.target.value as Product)}
                  >
                    {PRODUCT_VALUES.map((p) => (
                      <option key={p} value={p}>
                        {PRODUCT_LABELS[p]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="w-36">
                  <Select
                    aria-label="Channel"
                    value={channel}
                    disabled={isRevising}
                    onChange={(e) => setChannel(e.target.value as Channel)}
                  >
                    {CHANNEL_VALUES.map((c) => (
                      <option key={c} value={c}>
                        {MARKETER_CHANNEL_LABELS[c]}
                      </option>
                    ))}
                  </Select>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowDates((prev) => !prev)}
                  className={cn(showDates && 'bg-surface-active text-ink')}
                >
                  <Calendar
                    className="h-3.5 w-3.5 text-ink-tertiary"
                    aria-hidden="true"
                  />
                  <span>Dates</span>
                </Button>

                <div className="flex-1" />

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDisclosureDialogOpen(true)}
                >
                  <BookOpen
                    className="h-3.5 w-3.5 text-ink-tertiary"
                    aria-hidden="true"
                  />
                  <span>Insert approved disclosure</span>
                </Button>
              </div>

              {/* Optional Collapsible Launch / Expiry Dates */}
              {showDates && (
                <div className="rounded-lg border border-line bg-canvas p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <FieldLabel htmlFor="draft-launch-date">
                      Target launch date
                    </FieldLabel>
                    <Input
                      id="draft-launch-date"
                      type="date"
                      value={targetLaunchDate}
                      onChange={(e) => setTargetLaunchDate(e.target.value)}
                      className="tabular-nums text-xs"
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="draft-expiry-date">
                      Campaign end / offer expiry
                    </FieldLabel>
                    <Input
                      id="draft-expiry-date"
                      type="date"
                      value={offerExpiresAt}
                      onChange={(e) => setOfferExpiresAt(e.target.value)}
                      className="tabular-nums text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Channel-Specific Inline Metadata Fields */}
              <PreFlightChannelFields
                channel={channel}
                draft={channelDraft}
                onPatch={patchChannelDraft}
                partners={partners}
                affiliatePartnerId={affiliatePartnerId}
                onAffiliatePartnerChange={setAffiliatePartnerId}
              />

              {/* Editor / Preview Mode Bar */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center rounded-md border border-line bg-canvas p-0.5">
                    <button
                      type="button"
                      onClick={() => setEditorMode('write')}
                      className={cn(
                        'px-2.5 py-1 text-xs font-medium rounded-[5px] transition-colors duration-100 cursor-pointer',
                        editorMode === 'write'
                          ? 'bg-surface text-ink'
                          : 'text-ink-tertiary hover:text-ink',
                      )}
                    >
                      Write
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorMode('preview')}
                      className={cn(
                        'px-2.5 py-1 text-xs font-medium rounded-[5px] transition-colors duration-100 cursor-pointer',
                        editorMode === 'preview'
                          ? 'bg-surface text-ink'
                          : 'text-ink-tertiary hover:text-ink',
                      )}
                    >
                      Preview
                    </button>
                  </div>

                  {channel !== Channel.PAID_SEARCH && (
                    <span className="text-xs text-ink-tertiary tabular-nums">
                      {rawContent.length} characters
                      {channel === Channel.SMS
                        ? ` · ${smsSegments} ${
                            smsSegments === 1 ? 'segment' : 'segments'
                          }`
                        : ''}
                    </span>
                  )}
                </div>

                {editorMode === 'write' ? (
                  channel !== Channel.PAID_SEARCH ? (
                    <div className="space-y-2.5">
                      <Textarea
                        aria-label="Campaign copy"
                        value={rawContent}
                        onChange={(e) => setRawContent(e.target.value)}
                        rows={11}
                        placeholder="Write or paste your campaign copy here. Pre-flight checks run automatically as you type."
                        className="min-h-[280px] p-4 rounded-lg text-[14.5px] leading-relaxed"
                      />

                      {insertedDisclosures.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-tertiary">
                          <span>Included disclosures:</span>
                          {insertedDisclosures.map((d) => (
                            <span
                              key={d.id}
                              className="inline-flex items-center px-2 py-0.5 rounded bg-surface-subtle text-ink-secondary text-[11.5px]"
                            >
                              {d.title}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-line bg-canvas p-4 text-xs text-ink-secondary leading-relaxed">
                      Edit your Paid Search headline, display URL, and
                      description above, or switch to{' '}
                      <button
                        type="button"
                        onClick={() => setEditorMode('preview')}
                        className="font-medium text-ink underline cursor-pointer"
                      >
                        Preview
                      </button>{' '}
                      to see how it renders in search results.
                    </div>
                  )
                ) : (
                  <ChannelPreviewSurface
                    channel={channel}
                    rawContent={rawContent}
                    draft={channelDraft}
                    smsSegments={smsSegments}
                  />
                )}

                {/* Quiet inline sample-starter prompt only when canvas is blank */}
                {!effectiveRawContent.trim() && !isRevising && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-ink-tertiary">
                    <span>Start with a sample draft:</span>
                    {SAMPLE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className="text-ink-secondary hover:text-ink underline underline-offset-2 transition-colors duration-100 cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                    <span className="text-line-strong">·</span>
                    <button
                      type="button"
                      onClick={() => setUrlDialogOpen(true)}
                      className="text-ink-secondary hover:text-ink underline underline-offset-2 transition-colors duration-100 cursor-pointer"
                    >
                      Scan a live URL
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right Sticky 320px Pre-Flight Checks Panel */}
        <PreFlightInspector
          analysis={analysis}
          analyzing={analyzing}
          analyzeError={analyzeError}
          hasContent={Boolean(effectiveRawContent.trim())}
          disclosures={disclosures}
          onApplyFix={handleApplyFix}
          onInsertDisclosure={handleInsertDisclosure}
        />
      </div>

      {/* Radix Dialogs */}
      <DisclosurePickerDialog
        open={disclosureDialogOpen}
        onOpenChange={setDisclosureDialogOpen}
        disclosures={disclosures}
        product={product}
        channel={channel}
        onInsert={handleInsertDisclosure}
      />

      <CsvImportDialog
        open={csvDialogOpen}
        onOpenChange={handleCsvDialogChange}
      />

      <ForwardedEmailDialog
        open={emailDialogOpen}
        onOpenChange={handleEmailDialogChange}
      />

      <ScanUrlDialog
        open={urlDialogOpen}
        onOpenChange={handleUrlDialogChange}
        onLoaded={handleUrlScanLoaded}
      />
    </>
  );
}

function ChannelPreviewSurface({
  channel,
  rawContent,
  draft,
  smsSegments,
}: {
  channel: Channel;
  rawContent: string;
  draft: ChannelDraftState;
  smsSegments: number;
}) {
  if (channel === Channel.PAID_SEARCH) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-5">
        <div className="rounded-md border border-line bg-surface p-4 space-y-1 max-w-xl">
          <div className="flex items-center gap-1.5 text-xs text-ink-tertiary">
            <span className="font-semibold text-ink">Sponsored</span>
            <span>·</span>
            <span className="truncate">
              {draft.displayUrl || 'clearpathfinancial.com'}
            </span>
          </div>
          <div className="text-[16px] font-medium text-info-text leading-snug">
            {draft.headline.slice(0, 30) || 'ClearPath Financial'}
            {draft.headline.length > 30 && (
              <span className="bg-danger-bg text-danger-text line-through">
                {draft.headline.slice(30)}
              </span>
            )}
          </div>
          <div className="text-[13px] text-ink-secondary leading-relaxed">
            {draft.description.slice(0, 90) || 'Your search description appears here.'}
            {draft.description.length > 90 && (
              <span className="bg-danger-bg text-danger-text line-through">
                {draft.description.slice(90)}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (channel === Channel.EMAIL) {
    return (
      <div className="rounded-lg border border-line bg-surface overflow-hidden">
        <div className="px-4 py-3 bg-canvas border-b border-line-subtle space-y-0.5">
          <div className="text-xs text-ink-tertiary">
            From: ClearPath Financial &lt;offers@clearpathfinancial.com&gt;
          </div>
          <div className="text-[13.5px] font-semibold text-ink">
            {draft.emailSubject || '(No subject line)'}
          </div>
        </div>
        <div className="p-4 text-[13.5px] text-ink-secondary whitespace-pre-wrap leading-relaxed min-h-[160px]">
          {rawContent || '(No email body yet)'}
        </div>
        <div className="px-4 py-2.5 border-t border-line-subtle bg-canvas flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={
              draft.hasPhysicalAddress
                ? 'text-success-text'
                : 'text-danger-text font-medium'
            }
          >
            {draft.hasPhysicalAddress
              ? 'Mailing address included'
              : 'Missing mailing address'}
          </span>
          <span
            className={
              draft.hasUnsubscribeLink
                ? 'text-success-text'
                : 'text-danger-text font-medium'
            }
          >
            {draft.hasUnsubscribeLink
              ? 'Unsubscribe link included'
              : 'Missing unsubscribe link'}
          </span>
        </div>
      </div>
    );
  }

  if (channel === Channel.SMS) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-6 flex justify-center">
        <div className="w-full max-w-[300px] rounded-2xl border border-line bg-surface p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-ink-tertiary tabular-nums">
            <span>ClearPath Alerts</span>
            <span>{String(draft.smsSendHour).padStart(2, '0')}:00 local</span>
          </div>
          <div className="rounded-xl bg-surface-subtle px-3 py-2.5 text-[13px] text-ink leading-relaxed whitespace-pre-wrap">
            {rawContent || '(Empty SMS draft)'}
          </div>
          <div className="flex items-center justify-between text-[11px] text-ink-tertiary tabular-nums">
            <span>{rawContent.length}/160 chars</span>
            <span>
              {smsSegments} {smsSegments === 1 ? 'segment' : 'segments'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (channel === Channel.PAID_SOCIAL) {
    return (
      <div className="rounded-lg border border-line bg-canvas p-5">
        <div className="max-w-md rounded-lg border border-line bg-surface p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-7 w-7 rounded-full bg-surface-active text-ink text-xs font-semibold flex items-center justify-center">
                CP
              </span>
              <div>
                <div className="text-xs font-semibold text-ink">
                  ClearPath Financial
                </div>
                <div className="text-[11px] text-ink-tertiary">
                  Sponsored · {draft.socialPlatform}
                </div>
              </div>
            </div>
            <span className="text-[11px] text-ink-tertiary">
              {draft.specialAdCategory
                ? 'Special Ad Category on'
                : 'Special Ad Category off'}
            </span>
          </div>
          <p className="text-[13.5px] text-ink-secondary whitespace-pre-wrap leading-relaxed">
            {rawContent || '(No ad copy yet)'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-line bg-surface p-5 text-[14px] text-ink-secondary whitespace-pre-wrap leading-relaxed min-h-[200px]">
      {rawContent || '(No copy entered yet)'}
    </div>
  );
}
