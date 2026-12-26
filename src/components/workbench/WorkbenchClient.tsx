'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  BookMarked,
  FileText,
  GitCompareArrows,
  MessageSquare,
  MonitorSmartphone,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { ASSET_STATUS_LABELS, type AssetStatus } from '@/lib/domain/enums';
import type {
  AnalyzeResultDTO,
  AssetDetailDTO,
  AssetSummaryDTO,
  DisclosureSnippetDTO,
  FindingDTO,
  PrecedentMatchDTO,
} from '@/lib/domain/types';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from '@/components/shell/WorkspaceProvider';
import { WorkbenchHeader } from './WorkbenchHeader';
import { RedlineCanvas } from './RedlineCanvas';
import { ChannelPreview } from './ChannelPreview';
import { DeltaDiffView } from './DeltaDiffView';
import { FindingsRail } from './FindingsRail';
import {
  CommentsChecklistTab,
  type ChecklistAttestationState,
} from './CommentsChecklistTab';
import { PrecedentsAuditTab } from './PrecedentsAuditTab';
import { OverrideFrictionModal } from './OverrideFrictionModal';

type AssetDetailResponse = AssetDetailDTO & {
  queueIds?: string[];
};

function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName?.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    el.isContentEditable
  );
}

export function WorkbenchClient({ assetId }: { assetId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const {
    actorName,
    actorRole,
    workspaceRevision,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
    markStepDone,
    shortcutsOpen,
  } = useWorkspace();

  const [detail, setDetail] = React.useState<AssetDetailResponse | null>(null);
  const [queueIds, setQueueIds] = React.useState<string[]>([]);
  const [disclosures, setDisclosures] = React.useState<DisclosureSnippetDTO[]>(
    [],
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Version & tab state
  const [selectedVersionId, setSelectedVersionId] = React.useState<string | null>(
    null,
  );
  const [leftTab, setLeftTab] = React.useState<'redline' | 'preview' | 'delta'>(
    'redline',
  );
  const [rightTab, setRightTab] = React.useState<
    'findings' | 'comments' | 'precedents'
  >('findings');

  // Bidirectional Redline <-> Finding selection
  const [activeFindingId, setActiveFindingId] = React.useState<string | null>(
    null,
  );

  // Inline working draft editor (never mutates immutable versions in place)
  const [isEditingDraft, setIsEditingDraft] = React.useState(false);
  const [workingDraft, setWorkingDraft] = React.useState('');
  const [savingVersion, setSavingVersion] = React.useState(false);

  // Deep Hybrid AI Re-Scan
  const [runningAiScan, setRunningAiScan] = React.useState(false);
  const [liveScanPreview, setLiveScanPreview] =
    React.useState<AnalyzeResultDTO | null>(null);

  // Override Friction Modal & Transitions
  const [dismissModalFinding, setDismissModalFinding] =
    React.useState<FindingDTO | null>(null);
  const [transitioning, setTransitioning] = React.useState(false);

  // Reviewer Pre-Approval Attestations (sent on Approve)
  const [attestations, setAttestations] =
    React.useState<ChecklistAttestationState>({
      ratesVerified: false,
      disclosuresVerified: false,
    });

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

        const data = (await detailRes.json()) as AssetDetailResponse;
        if (signal?.aborted) return;
        setDetail(data);
        setSelectedVersionId(
          data.currentVersion?.id ?? data.asset.currentVersionId ?? null,
        );
        setWorkingDraft(data.currentVersion?.canonicalText ?? '');

        if (Array.isArray(data.queueIds) && data.queueIds.length > 0) {
          setQueueIds(data.queueIds);
        } else {
          // Fallback so Prev / Next queue stepper always works even if detail API omits queueIds
          try {
            const listRes = await fetch('/api/assets', {
              cache: 'no-store',
              signal,
            });
            if (!signal?.aborted && listRes.ok) {
              const listJson = (await listRes.json()) as
                | { assets?: AssetSummaryDTO[] }
                | AssetSummaryDTO[];
              const arr = Array.isArray(listJson)
                ? listJson
                : Array.isArray(listJson.assets)
                  ? listJson.assets
                  : [];
              if (!signal?.aborted) setQueueIds(arr.map((a) => a.id));
            }
          } catch {
            // Non-fatal
          }
        }

        if (!signal?.aborted) {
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
          } else {
            setDisclosures(data.disclosures ?? []);
          }
        }
      } catch (err) {
        if (
          signal?.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        setError(
          err instanceof Error ? err.message : 'Unable to load asset workbench.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [assetId],
  );

  // Reset workbench UI state only when navigating to a different asset
  React.useEffect(() => {
    setLoading(true);
    setIsEditingDraft(false);
    setLiveScanPreview(null);
    setActiveFindingId(null);
    setLeftTab('redline');
    setRightTab('findings');
    setAttestations({ ratesVerified: false, disclosuresVerified: false });
  }, [assetId]);

  // Fetch (and silently refresh on workspaceRevision bumps such as Reset Demo Data)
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
    return detail.currentVersion ?? detail.versions[detail.versions.length - 1] ?? null;
  }, [detail, selectedVersionId]);

  const isCurrentVersion = Boolean(
    detail &&
      selectedVersion &&
      selectedVersion.id === detail.asset.currentVersionId,
  );

  // Findings scoped to the currently inspected version
  const findingsForVersion = React.useMemo(() => {
    if (!detail || !selectedVersion) return [];
    const matching = detail.findings.filter(
      (f) => f.assetVersionId === selectedVersion.id,
    );
    // If API only returned current version findings without version mismatch, fall back cleanly
    if (matching.length === 0 && isCurrentVersion) {
      return detail.findings;
    }
    return matching;
  }, [detail, selectedVersion, isCurrentVersion]);

  const openFindingsCount = React.useMemo(
    () => findingsForVersion.filter((f) => f.status === 'OPEN').length,
    [findingsForVersion],
  );

  const openCriticalCount = React.useMemo(
    () =>
      findingsForVersion.filter(
        (f) => f.status === 'OPEN' && f.severity === 'CRITICAL',
      ).length,
    [findingsForVersion],
  );

  const hasCriticalOverride = React.useMemo(
    () =>
      findingsForVersion.some(
        (f) => f.status === 'DISMISSED' && f.severity === 'CRITICAL',
      ),
    [findingsForVersion],
  );

  // Prev / Next Queue IDs
  const { prevAssetId, nextAssetId } = React.useMemo(() => {
    if (!detail || queueIds.length === 0) {
      return { prevAssetId: null, nextAssetId: null };
    }
    const idx = queueIds.findIndex(
      (qId) => qId === detail.asset.id || qId === detail.asset.assetCode,
    );
    if (idx === -1) return { prevAssetId: null, nextAssetId: null };
    return {
      prevAssetId: idx > 0 ? queueIds[idx - 1] : null,
      nextAssetId: idx < queueIds.length - 1 ? queueIds[idx + 1] : null,
    };
  }, [detail, queueIds]);

  const handleNavigateAsset = React.useCallback(
    (targetId: string) => {
      router.push(`/assets/${encodeURIComponent(targetId)}`);
    },
    [router],
  );

  // Keyboard shortcuts: Esc -> Queue, j/k -> Next/Prev asset
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (shortcutsOpen || dismissModalFinding) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;

      if (event.key === 'Escape') {
        if (isEditingDraft) {
          setIsEditingDraft(false);
          return;
        }
        event.preventDefault();
        router.push('/queue');
        return;
      }

      if (event.key === 'j' && nextAssetId) {
        event.preventDefault();
        handleNavigateAsset(nextAssetId);
        return;
      }

      if (event.key === 'k' && prevAssetId) {
        event.preventDefault();
        handleNavigateAsset(prevAssetId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    shortcutsOpen,
    dismissModalFinding,
    isEditingDraft,
    router,
    nextAssetId,
    prevAssetId,
    handleNavigateAsset,
  ]);

  const draftDirty = Boolean(
    selectedVersion && workingDraft !== selectedVersion.canonicalText,
  );

  // 1-Click Apply Suggested Fix -> patches working draft and activates editor
  const handleApplySuggestedFix = React.useCallback(
    (finding: FindingDTO) => {
      if (!selectedVersion || !finding.suggestedRewrite) return;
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
      setLeftTab('redline');

      toast({
        title: `Applied suggested fix for ${finding.ruleId}`,
        description: `Review your working draft and click "Save as v${(detail?.asset.currentVersionNumber ?? 1) + 1}" to lock & re-verify.`,
        variant: 'success',
      });
    },
    [selectedVersion, isEditingDraft, workingDraft, detail, toast],
  );

  // 1-Click Insert Approved Disclosure -> injects locked snippet into working draft
  const handleInsertDisclosure = React.useCallback(
    (disclosure: DisclosureSnippetDTO) => {
      if (!selectedVersion) return;
      const baseText = isEditingDraft
        ? workingDraft
        : selectedVersion.canonicalText;

      if (baseText.includes(disclosure.body)) {
        toast({
          title: `${disclosure.id} already present in draft`,
          variant: 'info',
          durationMs: 2400,
        });
        return;
      }

      const separator =
        detail?.asset.channel === 'PAID_SEARCH' || detail?.asset.channel === 'SMS'
          ? ' '
          : '\n\n';
      const nextText = `${baseText.trimEnd()}${separator}${disclosure.body}`;

      setWorkingDraft(nextText);
      setIsEditingDraft(true);
      setLeftTab('redline');

      toast({
        title: `Inserted ${disclosure.title}`,
        description: `Locked disclosure ${disclosure.id} added to working draft. Save as v${(detail?.asset.currentVersionNumber ?? 1) + 1} to persist.`,
        variant: 'success',
      });
    },
    [selectedVersion, isEditingDraft, workingDraft, detail, toast],
  );

  // 1-Click Reuse Approved Precedent Wording -> patches draft & marks tour step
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
      setLeftTab('redline');
      markStepDone('delta-diff-precedents');

      toast({
        title: `Reused approved wording from ${precedent.assetCode}`,
        description: `Added verified excerpt to working draft. Click "Save as v${(detail?.asset.currentVersionNumber ?? 1) + 1}" to create the next version.`,
        variant: 'success',
      });
    },
    [selectedVersion, isEditingDraft, workingDraft, detail, markStepDone, toast],
  );

  // Save as v(n+1) via POST /api/assets/[id]/versions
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
        toast({
          title: 'Failed to save new version',
          description: data.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }

      setIsEditingDraft(false);
      setLiveScanPreview(null);
      await Promise.all([fetchDetail(), refreshWorkspaceCounts()]);
      bumpWorkspaceRevision();

      const nextVer =
        data.version?.versionNumber ?? detail.asset.currentVersionNumber + 1;
      toast({
        title: `Saved immutable v${nextVer} & re-scanned`,
        description:
          'Delta Diff updated with collapsed Verified unchanged paragraphs.',
        variant: 'success',
        action: {
          label: 'View Delta Diff',
          onClick: () => setLeftTab('delta'),
        },
      });
    } catch (err) {
      toast({
        title: 'Save version error',
        description:
          err instanceof Error ? err.message : 'Unable to save new version.',
        variant: 'error',
      });
    } finally {
      setSavingVersion(false);
    }
  }, [
    detail,
    workingDraft,
    actorName,
    actorRole,
    fetchDetail,
    refreshWorkspaceCounts,
    bumpWorkspaceRevision,
    toast,
  ]);

  // Run Deep Hybrid AI Re-Scan via POST /api/analyze (mode: 'full')
  const handleRunDeepAiScan = React.useCallback(async () => {
    if (!detail || !selectedVersion) return;
    setRunningAiScan(true);
    try {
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
        }),
      });

      const data = (await res.json().catch(() => ({}))) as AnalyzeResultDTO & {
        error?: string;
      };
      if (!res.ok) {
        toast({
          title: 'Deep Hybrid AI Re-Scan failed',
          description: data.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }

      setLiveScanPreview(data);
      setRightTab('findings');

      toast({
        title: `Deep Re-Scan complete (${data.findings.length} finding${data.findings.length === 1 ? '' : 's'})`,
        description: `Engine: ${data.engineMode} · Risk Score ${data.riskScore}/100 (${Math.round(data.securityTelemetry.engineDurationMs)}ms)`,
        variant: data.findings.length === 0 ? 'success' : 'info',
      });
    } catch (err) {
      toast({
        title: 'Re-Scan request failed',
        description:
          err instanceof Error ? err.message : 'Unable to reach /api/analyze.',
        variant: 'error',
      });
    } finally {
      setRunningAiScan(false);
    }
  }, [detail, selectedVersion, isEditingDraft, workingDraft, toast]);

  // Workflow State Transition via POST /api/assets/[id]/transition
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
              ...(toStatus === 'APPROVED'
                ? {
                    checklistAttestations: {
                      ratesVerified: attestations.ratesVerified,
                      disclosuresVerified: attestations.disclosuresVerified,
                      attestedBy: actorName,
                      attestedAt: new Date().toISOString(),
                    },
                  }
                : {}),
            }),
          },
        );

        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          toast({
            title: 'Workflow transition blocked',
            description: data.error || `Server returned HTTP ${res.status}`,
            variant: 'error',
          });
          return false;
        }

        if (toStatus === 'APPROVED' && detail.versions.length >= 2) {
          markStepDone('delta-diff-precedents');
        }

        await Promise.all([fetchDetail(), refreshWorkspaceCounts()]);
        bumpWorkspaceRevision();

        toast({
          title: `${detail.asset.assetCode} → ${ASSET_STATUS_LABELS[toStatus]}`,
          description:
            toStatus === 'APPROVED'
              ? 'Version locked, expiry scheduled, and SHA-256 audit event appended.'
              : 'Disposition recorded in ClearPath immutable audit trail.',
          variant: toStatus === 'APPROVED' ? 'success' : 'info',
        });
        return true;
      } catch (err) {
        toast({
          title: 'Transition failed',
          description:
            err instanceof Error ? err.message : 'Unable to update asset status.',
          variant: 'error',
        });
        return false;
      } finally {
        setTransitioning(false);
      }
    },
    [
      detail,
      actorName,
      actorRole,
      attestations,
      markStepDone,
      fetchDetail,
      refreshWorkspaceCounts,
      bumpWorkspaceRevision,
      toast,
    ],
  );

  const handleViewedDeltaDiff = React.useCallback(() => {
    markStepDone('delta-diff-precedents');
  }, [markStepDone]);

  if (loading && !detail) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-12 rounded-lg bg-[#F1F5F9] animate-pulse" />
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,58fr)_minmax(0,42fr)] gap-4">
          <div className="h-[460px] rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] animate-pulse" />
          <div className="h-[460px] rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !detail || !selectedVersion) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#991B1B]">
                Unable to open Redline Review Workbench
              </h2>
              <p className="text-xs text-[#B91C1C] mt-1">
                {error || `Asset "${assetId}" was not found in this workspace.`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchDetail()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
            <Link
              href="/queue"
              className="h-8 px-3 rounded-md bg-[#0F172A] text-white text-xs font-medium inline-flex items-center hover:bg-[#1E293B]"
            >
              ← Return to Review Queue
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const hasMultipleVersions = detail.versions.length >= 2;
  const deltaTabLabel = hasMultipleVersions
    ? `Delta Diff (v${Math.max(1, detail.asset.currentVersionNumber - 1)}→v${detail.asset.currentVersionNumber})`
    : 'Delta Diff';

  return (
    <div className="flex flex-col min-h-[calc(100vh-52px)] min-w-0 max-w-full overflow-x-clip bg-[#F8FAFC]/50">
      {/* Sticky 52px Queue Stepper & Decision Header */}
      <WorkbenchHeader
        detail={detail}
        selectedVersion={selectedVersion}
        onSelectVersion={(verId) => {
          setSelectedVersionId(verId);
          setIsEditingDraft(false);
          setActiveFindingId(null);
        }}
        prevAssetId={prevAssetId}
        nextAssetId={nextAssetId}
        onNavigateAsset={handleNavigateAsset}
        openCriticalCount={openCriticalCount}
        hasCriticalOverride={hasCriticalOverride}
        transitioning={transitioning}
        onExecuteTransition={handleExecuteTransition}
      />

      {/* Split-Pane Workspace: 58% Left Canvas / 42% Right Inspector */}
      <div className="flex-1 min-w-0 grid grid-cols-1 xl:grid-cols-[minmax(0,58fr)_minmax(0,42fr)] divide-y xl:divide-y-0 xl:divide-x divide-[#E2E8F0]">
        {/* LEFT PANE (58%): Redline Copy | Channel Preview | Delta Diff */}
        <section
          aria-label="Asset copy canvas"
          className="p-4 lg:p-5 bg-white min-w-0 max-w-full overflow-x-hidden"
        >
          <Tabs
            value={leftTab}
            onValueChange={(val) =>
              setLeftTab(val as 'redline' | 'preview' | 'delta')
            }
          >
            <TabsList className="mb-4 gap-3 max-w-full">
              <TabsTrigger
                value="redline"
                className="text-xs px-0.5 whitespace-nowrap"
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                Redline Copy
              </TabsTrigger>
              <TabsTrigger
                value="preview"
                className="text-xs px-0.5 whitespace-nowrap"
              >
                <MonitorSmartphone className="h-3.5 w-3.5 shrink-0" />
                Channel Preview
              </TabsTrigger>
              <TabsTrigger
                value="delta"
                badge={hasMultipleVersions ? 'Δ' : undefined}
                className="text-xs px-0.5 whitespace-nowrap"
              >
                <GitCompareArrows className="h-3.5 w-3.5 shrink-0" />
                {deltaTabLabel}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="redline">
              <RedlineCanvas
                asset={detail.asset}
                version={selectedVersion}
                isCurrentVersion={isCurrentVersion}
                findings={findingsForVersion}
                activeFindingId={activeFindingId}
                onSelectFinding={(id) => {
                  setActiveFindingId(id);
                  setRightTab('findings');
                }}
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
                liveScanPreview={liveScanPreview}
              />
            </TabsContent>

            <TabsContent value="preview">
              <ChannelPreview
                asset={detail.asset}
                version={selectedVersion}
                liveText={
                  isEditingDraft ? workingDraft : selectedVersion.canonicalText
                }
                isDraftPreview={isEditingDraft}
              />
            </TabsContent>

            <TabsContent value="delta">
              <DeltaDiffView
                deltaDiff={detail.deltaDiff}
                versions={detail.versions}
                onViewedDeltaDiff={handleViewedDeltaDiff}
              />
            </TabsContent>
          </Tabs>
        </section>

        {/* RIGHT PANE (42%): Findings (N) | Comments | Precedents & Audit */}
        <aside
          aria-label="Compliance inspector"
          className="p-4 lg:p-5 bg-[#F8FAFC]/70 min-w-0 max-w-full overflow-x-hidden"
        >
          <Tabs
            value={rightTab}
            onValueChange={(val) =>
              setRightTab(val as 'findings' | 'comments' | 'precedents')
            }
          >
            <TabsList className="mb-4 gap-2.5 max-w-full">
              <TabsTrigger
                value="findings"
                badge={openFindingsCount}
                className="text-xs px-0.5 whitespace-nowrap"
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                Findings
              </TabsTrigger>
              <TabsTrigger
                value="comments"
                badge={detail.comments.length || undefined}
                className="text-xs px-0.5 whitespace-nowrap"
              >
                <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                Comments
              </TabsTrigger>
              <TabsTrigger
                value="precedents"
                badge={detail.precedents.length || undefined}
                className="text-xs px-0.5 whitespace-nowrap"
              >
                <BookMarked className="h-3.5 w-3.5 shrink-0" />
                Precedents &amp; Audit
              </TabsTrigger>
            </TabsList>

            <TabsContent value="findings">
              <FindingsRail
                asset={detail.asset}
                version={selectedVersion}
                isCurrentVersion={isCurrentVersion}
                findings={findingsForVersion}
                disclosures={disclosures}
                activeFindingId={activeFindingId}
                onSelectFinding={(id) => {
                  setActiveFindingId(id);
                  if (leftTab !== 'redline' && !isEditingDraft) {
                    setLeftTab('redline');
                  }
                }}
                onApplySuggestedFix={handleApplySuggestedFix}
                onInsertDisclosure={handleInsertDisclosure}
                onRequestDismiss={(finding) => setDismissModalFinding(finding)}
                liveScanPreview={liveScanPreview}
                onClearLiveScanPreview={() => setLiveScanPreview(null)}
              />
            </TabsContent>

            <TabsContent value="comments">
              <CommentsChecklistTab
                detail={detail}
                selectedVersion={selectedVersion}
                findingsForVersion={findingsForVersion}
                attestations={attestations}
                onAttestationsChange={setAttestations}
                onCommentAdded={fetchDetail}
              />
            </TabsContent>

            <TabsContent value="precedents">
              <PrecedentsAuditTab
                detail={detail}
                selectedVersion={selectedVersion}
                isCurrentVersion={isCurrentVersion}
                onReusePrecedent={handleReusePrecedent}
              />
            </TabsContent>
          </Tabs>
        </aside>
      </div>

      {/* Override Friction Gate Modal */}
      <OverrideFrictionModal
        finding={dismissModalFinding}
        onClose={() => setDismissModalFinding(null)}
        onDismissed={async () => {
          await Promise.all([fetchDetail(), refreshWorkspaceCounts()]);
          bumpWorkspaceRevision();
        }}
      />
    </div>
  );
}
