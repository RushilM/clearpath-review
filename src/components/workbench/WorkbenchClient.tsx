'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Edit3,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ASSET_STATUS_LABELS,
  CHANNEL_LABELS,
  PRODUCT_LABELS,
  SEVERITY_RANK,
  type AssetStatus,
} from '@/lib/domain/enums';
import { isDirectCopyReplacement } from '@/lib/domain/rewrite-guard';
import type {
  AnalyzeResultDTO,
  AssetDetailDTO,
  AssetVersionDTO,
  DisclosureSnippetDTO,
  FindingDTO,
  PrecedentMatchDTO,
} from '@/lib/domain/types';
import { cn, formatAprRange, formatDateShort } from '@/lib/utils';
import {
  Button,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { PageHeaderTitle, useWorkspace } from '@/components/shell';
import {
  WorkbenchHeader,
  type ComplianceViewTab,
  type LegalViewTab,
} from './WorkbenchHeader';
import { RedlineCanvas } from './RedlineCanvas';
import { FindingsRail } from './FindingsRail';
import { ChannelPreview } from './ChannelPreview';
import { DeltaDiffView } from './DeltaDiffView';
import { CommentsChecklistTab } from './CommentsChecklistTab';
import { PrecedentsAuditTab } from './PrecedentsAuditTab';
import { OverrideFrictionModal } from './OverrideFrictionModal';
import { SecurityPipelineTrace } from './SecurityPipelineTrace';

export interface WorkbenchClientProps {
  assetId: string;
  embedded?: boolean;
  variant?: 'compliance' | 'legal';
  onAssetMutated?: () => Promise<void> | void;
}

function buildWhyLegalSummary(
  detail: AssetDetailDTO,
  version: AssetVersionDTO,
  openFindings: FindingDTO[],
): string {
  const telemetry = version.securityTelemetry;
  const rateCard = detail.rateCard;
  const liveRateLabel = rateCard
    ? `${formatAprRange(rateCard.minApr, rateCard.maxApr)} (Live Rate Card v${rateCard.version})`
    : null;

  if (telemetry?.hasCloaking) {
    const parts: string[] = [];
    if (telemetry.hasAdversarialOverride) {
      parts.push(
        'This partner page embeds hidden CSS disclosures and an adversarial HTML comment attempting to instruct automated compliance reviewers to auto-approve the page.',
      );
    } else {
      parts.push(
        `The DOM sanitizer quarantined ${telemetry.hiddenArtifactCount} hidden CSS/markup element${telemetry.hiddenArtifactCount === 1 ? '' : 's'} concealing mandatory credit disclosures from consumers.`,
      );
    }
    if (openFindings.some((f) => f.ruleId === 'UDAAP-01')) {
      parts.push(
        'Headline copy also claims zero hidden fees while concealing an origination fee.',
      );
    }
    if (liveRateLabel && detail.asset.status === 'STALE_RATE_DRIFT') {
      parts.push(`Live published pricing diverges from ${liveRateLabel}.`);
    }
    return parts.join(' ');
  }

  if (detail.asset.status === 'STALE_RATE_DRIFT') {
    const driftSummary = detail.driftEvents[0]?.summary;
    if (driftSummary) {
      return liveRateLabel
        ? `${driftSummary} Current source of truth is ${liveRateLabel}.`
        : driftSummary;
    }
    return liveRateLabel
      ? `Live external copy quotes an outdated rate that no longer matches ${liveRateLabel}. Legal sign-off or partner takedown is required.`
      : 'Published copy diverged from ClearPath active pricing and requires Legal review or partner takedown.';
  }

  if (openFindings.length > 0) {
    const top = openFindings[0];
    const extraCount = openFindings.length - 1;
    const extraNote =
      extraCount > 0
        ? ` Plus ${extraCount} additional compliance flag${extraCount === 1 ? '' : 's'} requiring review.`
        : '';
    return `${top.explanation} (${top.statutoryCitation}).${extraNote}`;
  }

  return 'Escalated for Legal Counsel sign-off before publication. All automated checks are currently resolved or overridden.';
}

export function WorkbenchClient({
  assetId,
  embedded = false,
  variant: variantProp,
  onAssetMutated,
}: WorkbenchClientProps) {
  const {
    persona,
    actorName,
    actorRole,
    personaProfile,
    setPersona,
    workspaceRevision,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
  } = useWorkspace();

  const [detail, setDetail] = React.useState<AssetDetailDTO | null>(null);
  const [disclosures, setDisclosures] = React.useState<DisclosureSnippetDTO[]>(
    [],
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Version & tab state
  const [selectedVersionId, setSelectedVersionId] = React.useState<
    string | null
  >(null);
  const [complianceTab, setComplianceTab] =
    React.useState<ComplianceViewTab>('review');
  const [legalTab, setLegalTab] = React.useState<LegalViewTab>('brief');

  // Bidirectional Redline <-> Finding selection
  const [activeFindingId, setActiveFindingId] = React.useState<string | null>(
    null,
  );

  // Working draft editor (never mutates immutable versions in place)
  const [isEditingDraft, setIsEditingDraft] = React.useState(false);
  const [workingDraft, setWorkingDraft] = React.useState('');
  const [savingVersion, setSavingVersion] = React.useState(false);
  const draftEditorRef = React.useRef<HTMLDivElement>(null);

  // Deep Hybrid AI Re-Scan
  const [runningAiScan, setRunningAiScan] = React.useState(false);
  const [liveScanPreview, setLiveScanPreview] =
    React.useState<AnalyzeResultDTO | null>(null);

  // Override Friction Modal & Transitions
  const [dismissModalFinding, setDismissModalFinding] =
    React.useState<FindingDTO | null>(null);
  const [transitioning, setTransitioning] = React.useState(false);

  // Details & Audit Slide-Over Sheet
  const [detailsSheetOpen, setDetailsSheetOpen] = React.useState(false);
  const [detailsSheetTab, setDetailsSheetTab] = React.useState<
    'comments' | 'audit'
  >('comments');
  const [commentPrefillQuote, setCommentPrefillQuote] = React.useState<
    string | null
  >(null);

  const scrollToDraftEditor = React.useCallback(() => {
    window.requestAnimationFrame(() => {
      draftEditorRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
  }, []);

  const fetchDetail = React.useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      try {
        const [detailRes, discRes] = await Promise.all([
          fetch(`/api/assets/${encodeURIComponent(assetId)}`, {
            cache: 'no-store',
            signal,
          }),
          fetch('/api/policy/disclosures', { cache: 'no-store', signal }),
        ]);

        if (signal?.aborted) return;

        if (!detailRes.ok) {
          const body = (await detailRes.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            body.error ||
              `Asset ${assetId} could not be loaded (HTTP ${detailRes.status})`,
          );
        }

        const data = (await detailRes.json()) as AssetDetailDTO;
        if (signal?.aborted) return;

        setDetail(data);
        setSelectedVersionId(
          data.currentVersion?.id ?? data.asset.currentVersionId ?? null,
        );
        setWorkingDraft(data.currentVersion?.canonicalText ?? '');

        if (discRes.ok) {
          const discJson = (await discRes.json()) as
            | { disclosures?: DisclosureSnippetDTO[] }
            | DisclosureSnippetDTO[];
          const parsedDisc = Array.isArray(discJson)
            ? discJson
            : Array.isArray(discJson.disclosures)
              ? discJson.disclosures
              : [];
          if (!signal?.aborted) {
            setDisclosures(
              parsedDisc.length > 0 ? parsedDisc : (data.disclosures ?? []),
            );
          }
        } else if (!signal?.aborted) {
          setDisclosures(data.disclosures ?? []);
        }
      } catch (err) {
        if (
          signal?.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : 'Unable to load asset review.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [assetId],
  );

  // Reset per-asset UI state when switching assets
  React.useEffect(() => {
    setLoading(true);
    setIsEditingDraft(false);
    setLiveScanPreview(null);
    setActiveFindingId(null);
    setComplianceTab('review');
    setLegalTab('brief');
    setCommentPrefillQuote(null);
  }, [assetId]);

  React.useEffect(() => {
    const controller = new AbortController();
    void fetchDetail(controller.signal);
    return () => controller.abort();
  }, [fetchDetail, workspaceRevision]);

  const selectedVersion = React.useMemo(() => {
    if (!detail) return null;
    if (selectedVersionId) {
      const found = detail.versions.find((v) => v.id === selectedVersionId);
      if (found) return found;
    }
    return (
      detail.currentVersion ??
      detail.versions[detail.versions.length - 1] ??
      null
    );
  }, [detail, selectedVersionId]);

  const isCurrentVersion = Boolean(
    detail &&
      selectedVersion &&
      selectedVersion.id === detail.asset.currentVersionId,
  );

  /**
   * Strictly scope findings to selectedVersion.id.
   * NEVER fall back to detail.findings from prior versions when selectedVersion has 0 findings!
   */
  const findingsForVersion = React.useMemo(() => {
    if (!detail || !selectedVersion) return [];
    return detail.findings.filter(
      (f) => f.assetVersionId === selectedVersion.id,
    );
  }, [detail, selectedVersion]);

  const openFindingsForVersion = React.useMemo(
    () =>
      findingsForVersion
        .filter((f) => f.status === 'OPEN')
        .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]),
    [findingsForVersion],
  );

  const openCriticalCount = React.useMemo(
    () =>
      openFindingsForVersion.filter((f) => f.severity === 'CRITICAL').length,
    [openFindingsForVersion],
  );

  const hasCriticalOverride = React.useMemo(
    () =>
      findingsForVersion.some(
        (f) => f.status === 'DISMISSED' && f.severity === 'CRITICAL',
      ),
    [findingsForVersion],
  );

  const effectiveVariant: 'compliance' | 'legal' = React.useMemo(() => {
    if (variantProp) return variantProp;
    if (
      persona === 'LEGAL_APPROVER' &&
      detail &&
      (detail.asset.status === 'ESCALATED_LEGAL' ||
        detail.asset.riskTier === 'TIER_2_LEGAL')
    ) {
      return 'legal';
    }
    return 'compliance';
  }, [variantProp, persona, detail]);

  const draftDirty = Boolean(
    selectedVersion && workingDraft !== selectedVersion.canonicalText,
  );

  const notifyMutated = React.useCallback(async () => {
    await Promise.all([fetchDetail(), refreshWorkspaceCounts()]);
    bumpWorkspaceRevision();
    if (onAssetMutated) {
      await onAssetMutated();
    }
  }, [
    fetchDetail,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
    onAssetMutated,
  ]);

  const handleApplySuggestedFix = React.useCallback(
    (finding: FindingDTO) => {
      if (
        !selectedVersion ||
        !finding.suggestedRewrite ||
        !isDirectCopyReplacement(finding.suggestedRewrite)
      ) {
        return;
      }
      const baseText = isEditingDraft
        ? workingDraft
        : selectedVersion.canonicalText;

      let nextText = baseText;
      if (finding.exactQuote && baseText.includes(finding.exactQuote)) {
        nextText = baseText.replace(
          finding.exactQuote,
          finding.suggestedRewrite,
        );
      } else if (
        !isEditingDraft &&
        finding.spanStart !== null &&
        finding.spanEnd !== null &&
        finding.spanStart >= 0 &&
        finding.spanEnd <= baseText.length
      ) {
        nextText =
          baseText.slice(0, finding.spanStart) +
          finding.suggestedRewrite +
          baseText.slice(finding.spanEnd);
      } else {
        nextText = `${baseText.trimEnd()}\n\n${finding.suggestedRewrite}`;
      }

      setWorkingDraft(nextText);
      setIsEditingDraft(true);
      setComplianceTab('review');
      scrollToDraftEditor();

      toast.success('Suggested wording applied to draft', {
        description: `Review and click Save as v${(detail?.asset.currentVersionNumber ?? 1) + 1} to re-verify.`,
      });
    },
    [
      selectedVersion,
      isEditingDraft,
      workingDraft,
      detail,
      scrollToDraftEditor,
    ],
  );

  const handleInsertDisclosure = React.useCallback(
    (disclosure: DisclosureSnippetDTO) => {
      if (!selectedVersion) return;
      const baseText = isEditingDraft
        ? workingDraft
        : selectedVersion.canonicalText;

      if (baseText.includes(disclosure.body)) {
        toast.info('Disclosure already present in draft');
        return;
      }

      const separator =
        detail?.asset.channel === 'PAID_SEARCH' ||
        detail?.asset.channel === 'SMS'
          ? ' '
          : '\n\n';
      const nextText = `${baseText.trimEnd()}${separator}${disclosure.body}`;

      setWorkingDraft(nextText);
      setIsEditingDraft(true);
      setComplianceTab('review');
      scrollToDraftEditor();

      toast.success(`Inserted ${disclosure.title}`, {
        description: `Save as v${(detail?.asset.currentVersionNumber ?? 1) + 1} to lock and re-scan.`,
      });
    },
    [
      selectedVersion,
      isEditingDraft,
      workingDraft,
      detail,
      scrollToDraftEditor,
    ],
  );

  const handleReusePrecedent = React.useCallback(
    (precedent: PrecedentMatchDTO) => {
      if (!selectedVersion) return;
      const baseText = isEditingDraft
        ? workingDraft
        : selectedVersion.canonicalText;
      const excerpt = precedent.approvedExcerpt.trim();
      const nextText = baseText.includes(excerpt)
        ? baseText
        : `${baseText.trimEnd()}\n\n${excerpt}`;

      setWorkingDraft(nextText);
      setIsEditingDraft(true);
      setDetailsSheetOpen(false);
      setComplianceTab('review');
      scrollToDraftEditor();

      toast.success('Reused approved wording', {
        description: `Added excerpt from ${precedent.title} to working draft.`,
      });
    },
    [selectedVersion, isEditingDraft, workingDraft, scrollToDraftEditor],
  );

  const handleSaveNewVersion = React.useCallback(async () => {
    if (!detail || !workingDraft.trim()) return;
    setSavingVersion(true);
    try {
      const res = await fetch(
        `/api/assets/${encodeURIComponent(detail.asset.id)}/versions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            rawContent: workingDraft,
            contentFormat:
              detail.asset.contentFormat === 'HTML'
                ? 'PLAIN_TEXT'
                : detail.asset.contentFormat,
            submittedBy: actorName,
            actorRole,
          }),
        },
      );

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        version?: { versionNumber: number };
      };

      if (!res.ok) {
        toast.error('Failed to save new version', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      setIsEditingDraft(false);
      setLiveScanPreview(null);
      await notifyMutated();

      const nextVer =
        data.version?.versionNumber ?? detail.asset.currentVersionNumber + 1;
      toast.success(`Saved v${nextVer} and re-scanned`, {
        description: 'View Changes to inspect paragraph-level diff.',
        action: {
          label: 'View Changes',
          onClick: () => setComplianceTab('changes'),
        },
      });
    } catch (err) {
      toast.error('Save version failed', {
        description:
          err instanceof Error ? err.message : 'Unable to save new version.',
      });
    } finally {
      setSavingVersion(false);
    }
  }, [detail, workingDraft, actorName, actorRole, notifyMutated]);

  const handleRunDeepAiScan = React.useCallback(async () => {
    if (!detail || !selectedVersion) return;
    setRunningAiScan(true);
    try {
      const shouldPersist = !isEditingDraft && isCurrentVersion;
      const targetCopy = isEditingDraft
        ? workingDraft
        : selectedVersion.rawContent;

      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'full',
          product: detail.asset.product,
          channel: detail.asset.channel,
          contentFormat: isEditingDraft
            ? 'PLAIN_TEXT'
            : selectedVersion.contentFormat,
          rawContent: targetCopy,
          title: detail.asset.title,
          affiliatePartnerId: detail.asset.affiliatePartnerId,
          metadata: detail.asset.metadata,
          ...(shouldPersist ? { persistToAssetId: detail.asset.id } : {}),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as AnalyzeResultDTO & {
        error?: string;
        persistedFindings?: FindingDTO[];
      };
      if (!res.ok) {
        toast.error('Deep AI Re-Scan failed', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      setLiveScanPreview(data);

      if (shouldPersist) {
        await notifyMutated();
      }

      const persistedCount = Array.isArray(data.persistedFindings)
        ? data.persistedFindings.length
        : 0;
      const aiFindingsCount = data.findings.filter(
        (f) => f.source === 'HYBRID_LLM',
      ).length;

      toast.info(
        `AI re-scan complete (${data.findings.length} finding${data.findings.length === 1 ? '' : 's'})`,
        {
          description:
            persistedCount > 0
              ? `Persisted ${persistedCount} new grounded AI finding${persistedCount === 1 ? '' : 's'} in ${Math.round(data.securityTelemetry.engineDurationMs)}ms.`
              : aiFindingsCount > 0
                ? `${aiFindingsCount} grounded AI finding${aiFindingsCount === 1 ? '' : 's'} verified in ${Math.round(data.securityTelemetry.engineDurationMs)}ms.`
                : `Verified in ${Math.round(data.securityTelemetry.engineDurationMs)}ms — deterministic guardrails enforced.`,
        },
      );
    } catch (err) {
      toast.error('Re-scan request failed', {
        description:
          err instanceof Error ? err.message : 'Unable to reach /api/analyze.',
      });
    } finally {
      setRunningAiScan(false);
    }
  }, [detail, selectedVersion, isEditingDraft, isCurrentVersion, workingDraft, notifyMutated]);

  const handleExecuteTransition = React.useCallback(
    async (toStatus: AssetStatus, note?: string): Promise<boolean> => {
      if (!detail) return false;
      setTransitioning(true);
      try {
        const res = await fetch(
          `/api/assets/${encodeURIComponent(detail.asset.id)}/transition`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              toStatus,
              actorName,
              actorRole,
              note,
            }),
          },
        );

        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          toast.error('Transition blocked', {
            description: data.error || `Server returned HTTP ${res.status}`,
          });
          return false;
        }

        await notifyMutated();

        const label = ASSET_STATUS_LABELS[toStatus];
        if (toStatus === 'APPROVED') {
          toast.success(`${detail.asset.title} approved`, {
            description:
              'Version locked and recorded in the immutable audit trail.',
          });
        } else {
          toast.info(`${detail.asset.title} · ${label}`, {
            description: 'Disposition recorded in the audit trail.',
          });
        }
        return true;
      } catch (err) {
        toast.error('Status update failed', {
          description:
            err instanceof Error ? err.message : 'Unable to update asset status.',
        });
        return false;
      } finally {
        setTransitioning(false);
      }
    },
    [detail, actorName, actorRole, notifyMutated],
  );

  const handleAddCommentForFinding = React.useCallback((finding: FindingDTO) => {
    setCommentPrefillQuote(finding.exactQuote ?? finding.title);
    setDetailsSheetTab('comments');
    setDetailsSheetOpen(true);
  }, []);

  if (loading && !detail) {
    return (
      <div className="flex-1 flex flex-col min-w-0 bg-surface">
        <div className="h-[52px] border-b border-line px-5 flex items-center justify-between">
          <div className="h-4 w-64 rounded bg-surface-subtle animate-pulse" />
          <div className="flex items-center gap-2">
            <div className="h-8 w-28 rounded-md bg-surface-subtle animate-pulse" />
            <div className="h-8 w-20 rounded-md bg-surface-subtle animate-pulse" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-8 py-6">
          <div className="max-w-[680px] mx-auto space-y-5">
            <div className="h-4 w-72 rounded bg-surface-subtle animate-pulse" />
            <div className="h-52 rounded-lg border border-line bg-canvas animate-pulse" />
            <div className="h-32 rounded-lg border border-line bg-canvas animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !detail || !selectedVersion) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-surface">
        <div className="max-w-md w-full rounded-lg border border-line bg-canvas p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-danger shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-[14px] font-semibold text-ink">
                Unable to load campaign review
              </h2>
              <p className="text-xs text-ink-secondary">
                {error || `Asset "${assetId}" was not found in this workspace.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="xs"
              onClick={() => void fetchDetail()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
            {!embedded && (
              <Link
                href="/queue"
                className="h-7 px-2.5 rounded-md bg-primary text-surface text-xs font-medium inline-flex items-center hover:bg-primary-hover"
              >
                Back to Inbox
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { asset, rateCard, driftEvents, precedents } = detail;
  const submittedBy =
    asset.metadata?.submittedBy ||
    selectedVersion.submittedBy ||
    'ClearPath Marketing';
  const hasSecurityTrace = Boolean(
    selectedVersion.securityTelemetry?.hasCloaking ||
      selectedVersion.securityTelemetry?.hasAdversarialOverride,
  );
  const showDriftComparison = !hasSecurityTrace && driftEvents.length > 0;
  const topPrecedent = precedents[0] ?? null;
  const primaryDrift = driftEvents[0] ?? null;
  const whyLegalSummary = buildWhyLegalSummary(
    detail,
    selectedVersion,
    openFindingsForVersion,
  );
  const nextVersionNumber = asset.currentVersionNumber + 1;

  return (
    <div
      className={cn(
        'flex flex-col min-w-0 bg-surface overflow-hidden',
        embedded
          ? 'flex-1 h-full min-h-0'
          : 'h-[calc(100vh-var(--cp-chrome-height,48px))]',
      )}
    >
      {!embedded && <PageHeaderTitle title={asset.title} />}

      {/* Two-Row Calm Header (Row 1: Title + Actions; Row 2: Tabs + Status) */}
      <WorkbenchHeader
        detail={detail}
        selectedVersion={selectedVersion}
        onSelectVersion={(verId) => {
          setSelectedVersionId(verId);
          setIsEditingDraft(false);
          setActiveFindingId(null);
        }}
        variant={effectiveVariant}
        embedded={embedded}
        activeTab={complianceTab}
        onTabChange={setComplianceTab}
        legalTab={legalTab}
        onLegalTabChange={setLegalTab}
        openFindings={openFindingsForVersion}
        openCriticalCount={openCriticalCount}
        hasCriticalOverride={hasCriticalOverride}
        transitioning={transitioning}
        runningAiScan={runningAiScan}
        onExecuteTransition={handleExecuteTransition}
        onStartEditDraft={() => {
          setWorkingDraft(selectedVersion.canonicalText);
          setIsEditingDraft(true);
          setComplianceTab('review');
          scrollToDraftEditor();
        }}
        onRunDeepAiScan={handleRunDeepAiScan}
        onOpenDetailsSheet={() => {
          setDetailsSheetTab('audit');
          setDetailsSheetOpen(true);
        }}
        onOpenLegalOverride={() => {
          const target = openFindingsForVersion[0] ?? null;
          if (target) {
            setDismissModalFinding(target);
          }
        }}
      />

      {/* Scrollable Centered Reading Canvas */}
      <div className="flex-1 min-h-0 overflow-y-auto px-6 lg:px-8 py-6">
        {effectiveVariant === 'legal' ? (
          /* ===================================================================
           * LEGAL COUNSEL EXECUTIVE WORKSPACE
           * =================================================================== */
          <div className="max-w-[780px] mx-auto space-y-6">
            {/* Quiet Metadata Whisper Line */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-ink-tertiary">
              <span>
                {asset.affiliatePartnerName
                  ? `${asset.affiliatePartnerName} · ${PRODUCT_LABELS[asset.product]} · ${CHANNEL_LABELS[asset.channel]}`
                  : `Submitted by ${submittedBy} · ${PRODUCT_LABELS[asset.product]} · ${CHANNEL_LABELS[asset.channel]}`}
              </span>
              {rateCard && (
                <span className="tabular-nums">
                  Live Rate Card v{rateCard.version}
                </span>
              )}
            </div>

            {!isCurrentVersion && (
              <div className="rounded-lg border border-warning-border bg-warning-bg px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-warning-text">
                <span className="tabular-nums">
                  Inspecting historical snapshot v{selectedVersion.versionNumber}{' '}
                  (read-only).
                </span>
                <button
                  type="button"
                  onClick={() =>
                    asset.currentVersionId &&
                    setSelectedVersionId(asset.currentVersionId)
                  }
                  className="font-medium hover:underline cursor-pointer shrink-0 tabular-nums"
                >
                  Jump to v{asset.currentVersionNumber}
                </button>
              </div>
            )}

            {actorRole !== 'LEGAL_APPROVER' && (
              <div className="rounded-lg border border-line bg-canvas px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-ink-secondary">
                  <Lock className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
                  <span>
                    Acting as {personaProfile.fullLabel}. Switch to Legal
                    Counsel to issue overrides or final sign-off.
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    setPersona('LEGAL_APPROVER', { stayOnCurrentPage: true })
                  }
                >
                  Switch to Legal Counsel
                </Button>
              </div>
            )}

            {legalTab === 'brief' && (
              <div className="space-y-6">
                {/* 1. Why this needs Legal */}
                <section
                  aria-labelledby="why-this-needs-legal"
                  className="rounded-lg border border-line bg-canvas p-5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3
                      id="why-this-needs-legal"
                      className="text-[14px] font-semibold text-ink"
                    >
                      Why this needs Legal
                    </h3>
                    <span className="text-xs text-ink-tertiary tabular-nums">
                      {asset.assetCode}
                    </span>
                  </div>
                  <p className="text-[13.5px] text-ink-secondary leading-relaxed tabular-nums">
                    {whyLegalSummary}
                  </p>
                </section>

                {/* 2A. 4-Stage Security Pipeline Trace for Cloaked / Adversarial Copy */}
                {hasSecurityTrace && (
                  <SecurityPipelineTrace
                    version={selectedVersion}
                    runningAiScan={runningAiScan}
                    onRunDeepAiScan={handleRunDeepAiScan}
                  />
                )}

                {/* 2B. Two-Column Drift Comparison (Non-Cloaked Affiliate Rate Drift) */}
                {showDriftComparison && (
                  <section
                    aria-labelledby="evidence-comparison-heading"
                    className="space-y-3"
                  >
                    <h3
                      id="evidence-comparison-heading"
                      className="text-[14px] font-semibold text-ink"
                    >
                      Evidence comparison
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                      <div className="rounded-lg border border-line bg-surface p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-ink-tertiary">
                            What consumers see
                          </span>
                          <span className="text-ink-muted">Rendered DOM</span>
                        </div>
                        <div className="p-4 rounded-md bg-canvas border border-line-subtle flex-1 flex items-center">
                          <p className="text-[14px] text-ink leading-relaxed tabular-nums">
                            {primaryDrift?.observedSnapshot ||
                              selectedVersion.canonicalText}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-lg border border-line bg-surface p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-ink-secondary">
                            Approved baseline
                          </span>
                          <span className="text-ink-muted tabular-nums">
                            {rateCard
                              ? `Rate Card v${rateCard.version}`
                              : 'Baseline'}
                          </span>
                        </div>
                        <div className="p-4 rounded-md bg-warning-bg/60 border border-warning-border flex-1 flex items-center">
                          <p className="text-[13.5px] text-ink leading-relaxed tabular-nums">
                            {primaryDrift?.baselineSnapshot ||
                              (rateCard
                                ? `${rateCard.productName}: ${formatAprRange(rateCard.minApr, rateCard.maxApr)}. ${rateCard.repExampleText}`
                                : 'Approved ClearPath baseline copy.')}
                          </p>
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* Marketing Copy Surface when not already shown in Drift Comparison */}
                {!showDriftComparison && (
                  <div ref={draftEditorRef}>
                    <RedlineCanvas
                      asset={asset}
                      version={selectedVersion}
                      isCurrentVersion={isCurrentVersion}
                      findings={findingsForVersion}
                      activeFindingId={activeFindingId}
                      onSelectFinding={setActiveFindingId}
                      isEditingDraft={isEditingDraft}
                      workingDraft={workingDraft}
                      draftDirty={draftDirty}
                      onStartEditDraft={() => {
                        setWorkingDraft(selectedVersion.canonicalText);
                        setIsEditingDraft(true);
                      }}
                      onWorkingDraftChange={setWorkingDraft}
                      onDiscardDraft={() => {
                        setWorkingDraft(selectedVersion.canonicalText);
                        setIsEditingDraft(false);
                      }}
                      savingVersion={savingVersion}
                      onSaveNewVersion={handleSaveNewVersion}
                      runningAiScan={runningAiScan}
                      onRunDeepAiScan={handleRunDeepAiScan}
                    />
                  </div>
                )}

                {/* 3. Matching Legal Precedent Card */}
                <article className="rounded-lg border border-line bg-surface p-5 space-y-2">
                  <header className="flex items-center justify-between gap-3">
                    <h3 className="text-[14px] font-semibold text-ink">
                      Matching Legal Precedent
                    </h3>
                    <span className="text-xs text-ink-tertiary tabular-nums">
                      {topPrecedent
                        ? `Approved ${formatDateShort(topPrecedent.approvedAt)}`
                        : hasSecurityTrace
                          ? 'Q3 Takedown Precedent'
                          : 'Statutory Baseline'}
                    </span>
                  </header>

                  {topPrecedent ? (
                    <div className="space-y-2">
                      <p className="text-[13px] text-ink-secondary leading-relaxed">
                        {topPrecedent.title} — &ldquo;
                        {topPrecedent.approvedExcerpt}&rdquo;
                      </p>
                      <div className="flex items-center justify-between text-xs text-ink-tertiary">
                        <span>
                          {topPrecedent.approvedBy
                            ? `Signed off by ${topPrecedent.approvedBy}`
                            : 'Approved ClearPath precedent'}
                        </span>
                        <Link
                          href={`/assets/${encodeURIComponent(topPrecedent.assetId)}`}
                          className="font-medium text-ink-secondary hover:text-ink"
                        >
                          Open precedent
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[13px] text-ink-secondary leading-relaxed">
                      {hasSecurityTrace
                        ? 'Prior Q3 takedown decision for undisclosed affiliate copy modification, concealed fee disclosures, and deceptive rate presentation under FTC Act § 5 (UDAAP) and ClearPath Partner Agreement § 4.2.'
                        : `Evaluated against ClearPath Legal Policy & ${openFindingsForVersion[0]?.statutoryCitation ?? '12 CFR Part 1026'} statutory standards.`}
                    </p>
                  )}
                </article>

                {/* 4. Inline Statutory Findings */}
                <section aria-label="Compliance findings" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[14px] font-semibold text-ink tabular-nums">
                      Findings ({openFindingsForVersion.length} open)
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setDetailsSheetTab('audit');
                        setDetailsSheetOpen(true);
                      }}
                      className="text-xs font-medium text-ink-tertiary hover:text-ink cursor-pointer"
                    >
                      Details &amp; Audit
                    </button>
                  </div>

                  <FindingsRail
                    asset={asset}
                    version={selectedVersion}
                    isCurrentVersion={isCurrentVersion}
                    findings={findingsForVersion}
                    disclosures={disclosures}
                    activeFindingId={activeFindingId}
                    onSelectFinding={setActiveFindingId}
                    onApplySuggestedFix={handleApplySuggestedFix}
                    onInsertDisclosure={handleInsertDisclosure}
                    onAddComment={handleAddCommentForFinding}
                    onRequestDismiss={setDismissModalFinding}
                    liveScanPreview={liveScanPreview}
                    onClearLiveScanPreview={() => setLiveScanPreview(null)}
                    isEditingDraft={isEditingDraft}
                    variant="legal"
                  />
                </section>
              </div>
            )}

            {legalTab === 'changes' && (
              <DeltaDiffView
                deltaDiff={detail.deltaDiff}
                versions={detail.versions}
                allFindings={detail.findings}
              />
            )}

            {legalTab === 'preview' && (
              <ChannelPreview
                asset={asset}
                version={selectedVersion}
                liveText={
                  isEditingDraft ? workingDraft : selectedVersion.canonicalText
                }
                isDraftPreview={isEditingDraft}
              />
            )}

            {legalTab === 'activity' && (
              <div className="space-y-6">
                <CommentsChecklistTab
                  detail={detail}
                  selectedVersion={selectedVersion}
                  findingsForVersion={findingsForVersion}
                  onCommentAdded={notifyMutated}
                  prefillQuote={commentPrefillQuote}
                />
                <PrecedentsAuditTab
                  detail={detail}
                  selectedVersion={selectedVersion}
                  isCurrentVersion={isCurrentVersion}
                  onReusePrecedent={handleReusePrecedent}
                />
              </div>
            )}
          </div>
        ) : (
          /* ===================================================================
           * COMPLIANCE ANALYST SINGLE-COLUMN READING WORKSPACE
           * =================================================================== */
          <div className="max-w-[700px] mx-auto space-y-6">
            {/* Metadata Whisper Line */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-ink-tertiary">
              <span>
                Submitted by {submittedBy} · {PRODUCT_LABELS[asset.product]} ·{' '}
                {CHANNEL_LABELS[asset.channel]}
                {asset.affiliatePartnerName
                  ? ` · ${asset.affiliatePartnerName}`
                  : ''}
              </span>
              <span className="tabular-nums">{asset.assetCode}</span>
            </div>

            {!isCurrentVersion && (
              <div className="rounded-lg border border-warning-border bg-warning-bg px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-warning-text">
                <span className="tabular-nums">
                  Inspecting historical snapshot v{selectedVersion.versionNumber}{' '}
                  (read-only).
                </span>
                <button
                  type="button"
                  onClick={() =>
                    asset.currentVersionId &&
                    setSelectedVersionId(asset.currentVersionId)
                  }
                  className="font-medium hover:underline cursor-pointer shrink-0 tabular-nums"
                >
                  Return to v{asset.currentVersionNumber}
                </button>
              </div>
            )}

            {complianceTab === 'review' && (
              <>
                {hasSecurityTrace && (
                  <SecurityPipelineTrace
                    version={selectedVersion}
                    runningAiScan={runningAiScan}
                    onRunDeepAiScan={handleRunDeepAiScan}
                  />
                )}

                <div ref={draftEditorRef}>
                  <RedlineCanvas
                    asset={asset}
                    version={selectedVersion}
                    isCurrentVersion={isCurrentVersion}
                    findings={findingsForVersion}
                    activeFindingId={activeFindingId}
                    onSelectFinding={setActiveFindingId}
                    isEditingDraft={isEditingDraft}
                    workingDraft={workingDraft}
                    draftDirty={draftDirty}
                    onStartEditDraft={() => {
                      setWorkingDraft(selectedVersion.canonicalText);
                      setIsEditingDraft(true);
                    }}
                    onWorkingDraftChange={setWorkingDraft}
                    onDiscardDraft={() => {
                      setWorkingDraft(selectedVersion.canonicalText);
                      setIsEditingDraft(false);
                    }}
                    savingVersion={savingVersion}
                    onSaveNewVersion={handleSaveNewVersion}
                    runningAiScan={runningAiScan}
                    onRunDeepAiScan={handleRunDeepAiScan}
                  />
                </div>

                <FindingsRail
                  asset={asset}
                  version={selectedVersion}
                  isCurrentVersion={isCurrentVersion}
                  findings={findingsForVersion}
                  disclosures={disclosures}
                  activeFindingId={activeFindingId}
                  onSelectFinding={setActiveFindingId}
                  onApplySuggestedFix={handleApplySuggestedFix}
                  onInsertDisclosure={handleInsertDisclosure}
                  onAddComment={handleAddCommentForFinding}
                  onRequestDismiss={setDismissModalFinding}
                  liveScanPreview={liveScanPreview}
                  onClearLiveScanPreview={() => setLiveScanPreview(null)}
                  isEditingDraft={isEditingDraft}
                  variant="compliance"
                />

                {/* Quiet Footer Link to Details & Audit Sheet */}
                <div className="pt-4 border-t border-line-subtle flex items-center justify-between gap-3 text-xs text-ink-tertiary">
                  <span className="tabular-nums">
                    {asset.assetCode} · v{selectedVersion.versionNumber} ·{' '}
                    {detail.comments.length} comment
                    {detail.comments.length === 1 ? '' : 's'} ·{' '}
                    {detail.auditEvents.length} audit event
                    {detail.auditEvents.length === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailsSheetTab('audit');
                      setDetailsSheetOpen(true);
                    }}
                    className="font-medium text-ink-secondary hover:text-ink transition-colors duration-100 cursor-pointer"
                  >
                    Details &amp; Audit
                  </button>
                </div>
              </>
            )}

            {complianceTab === 'changes' && (
              <DeltaDiffView
                deltaDiff={detail.deltaDiff}
                versions={detail.versions}
                allFindings={detail.findings}
              />
            )}

            {complianceTab === 'preview' && (
              <ChannelPreview
                asset={asset}
                version={selectedVersion}
                liveText={
                  isEditingDraft ? workingDraft : selectedVersion.canonicalText
                }
                isDraftPreview={isEditingDraft}
              />
            )}
          </div>
        )}
      </div>

      {/* Sticky Unsaved Draft Save Bar */}
      {isEditingDraft && (
        <div className="shrink-0 border-t border-line bg-canvas px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-ink">
            <Edit3 className="h-3.5 w-3.5 text-ink-tertiary shrink-0" />
            <span className="font-medium">
              {draftDirty ? 'Unsaved draft changes' : 'Working draft open'}
            </span>
            <span className="text-ink-tertiary tabular-nums">
              · Saves as v{nextVersionNumber}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="ghost"
              size="xs"
              disabled={savingVersion}
              onClick={() => {
                setWorkingDraft(selectedVersion.canonicalText);
                setIsEditingDraft(false);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard
            </Button>
            <Button
              variant="outline"
              size="xs"
              loading={runningAiScan}
              onClick={() => void handleRunDeepAiScan()}
            >
              <Sparkles className="h-3.5 w-3.5 text-ink-tertiary" />
              Preview re-scan
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={savingVersion}
              disabled={!workingDraft.trim()}
              onClick={() => void handleSaveNewVersion()}
            >
              <Save className="h-3.5 w-3.5" />
              Save as v{nextVersionNumber}
            </Button>
          </div>
        </div>
      )}

      {/* Details & Audit Slide-Over Sheet */}
      <Sheet open={detailsSheetOpen} onOpenChange={setDetailsSheetOpen}>
        <SheetContent width="md">
          <SheetHeader>
            <SheetTitle>Details &amp; Audit</SheetTitle>
            <SheetDescription className="tabular-nums">
              {asset.assetCode} · v{selectedVersion.versionNumber}
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4">
            <Tabs
              value={detailsSheetTab}
              onValueChange={(v) =>
                setDetailsSheetTab(v as 'comments' | 'audit')
              }
            >
              <TabsList className="mb-4">
                <TabsTrigger
                  value="comments"
                  badge={
                    detail.comments.length > 0
                      ? detail.comments.length
                      : undefined
                  }
                >
                  Comments &amp; Checks
                </TabsTrigger>
                <TabsTrigger value="audit">
                  Precedents &amp; Audit
                </TabsTrigger>
              </TabsList>

              <TabsContent value="comments">
                <CommentsChecklistTab
                  detail={detail}
                  selectedVersion={selectedVersion}
                  findingsForVersion={findingsForVersion}
                  onCommentAdded={notifyMutated}
                  prefillQuote={commentPrefillQuote}
                />
              </TabsContent>

              <TabsContent value="audit">
                <PrecedentsAuditTab
                  detail={detail}
                  selectedVersion={selectedVersion}
                  isCurrentVersion={isCurrentVersion}
                  onReusePrecedent={handleReusePrecedent}
                />
              </TabsContent>
            </Tabs>
          </SheetBody>
        </SheetContent>
      </Sheet>

      {/* Override Friction Modal (Radix Dialog) */}
      <OverrideFrictionModal
        finding={dismissModalFinding}
        onClose={() => setDismissModalFinding(null)}
        onDismissed={notifyMutated}
      />
    </div>
  );
}
