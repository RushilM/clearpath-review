'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronDown,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileSearch,
  MoreHorizontal,
  Scale,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AssetStatus } from '@/lib/domain/enums';
import {
  isNonWaivableRule,
  validateAssetTransition,
} from '@/lib/domain/state-machine';
import type {
  AssetDetailDTO,
  AssetVersionDTO,
  FindingDTO,
} from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FieldLabel,
  StatusDot,
  Textarea,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

export type ComplianceViewTab = 'review' | 'changes' | 'preview';
export type LegalViewTab = 'brief' | 'changes' | 'preview' | 'activity';

const MIN_REJECT_REASON_CHARS = 15;

interface WorkbenchHeaderProps {
  detail: AssetDetailDTO;
  selectedVersion: AssetVersionDTO;
  onSelectVersion: (versionId: string) => void;
  variant: 'compliance' | 'legal';
  embedded: boolean;
  activeTab: ComplianceViewTab;
  onTabChange: (tab: ComplianceViewTab) => void;
  legalTab: LegalViewTab;
  onLegalTabChange: (tab: LegalViewTab) => void;
  openFindings: FindingDTO[];
  openCriticalCount: number;
  hasCriticalOverride: boolean;
  transitioning: boolean;
  runningAiScan: boolean;
  onExecuteTransition: (
    toStatus: AssetStatus,
    note?: string,
  ) => Promise<boolean>;
  onStartEditDraft: () => void;
  onRunDeepAiScan: () => Promise<void>;
  onOpenDetailsSheet: () => void;
  onOpenLegalOverride: () => void;
}

interface PendingDecision {
  toStatus: AssetStatus;
  title: string;
  description: string;
  confirmLabel: string;
  confirmVariant: 'primary' | 'danger';
  placeholder: string;
  minNoteLength?: number;
}

export function WorkbenchHeader({
  detail,
  selectedVersion,
  onSelectVersion,
  variant,
  embedded,
  activeTab,
  onTabChange,
  legalTab,
  onLegalTabChange,
  openFindings,
  openCriticalCount,
  hasCriticalOverride,
  transitioning,
  runningAiScan,
  onExecuteTransition,
  onStartEditDraft,
  onRunDeepAiScan,
  onOpenDetailsSheet,
  onOpenLegalOverride,
}: WorkbenchHeaderProps) {
  const router = useRouter();
  const { actorRole, personaProfile, setPersona } = useWorkspace();

  const [pendingDecision, setPendingDecision] =
    React.useState<PendingDecision | null>(null);
  const [decisionNote, setDecisionNote] = React.useState('');

  const { asset, versions, rateCard } = detail;
  const sortedVersions = React.useMemo(
    () => [...versions].sort((a, b) => b.versionNumber - a.versionNumber),
    [versions],
  );

  const isViewingCurrentVersion =
    selectedVersion.id === asset.currentVersionId;
  const hasCloaking = Boolean(selectedVersion.securityTelemetry?.hasCloaking);
  const hasNonWaivableOpen = React.useMemo(
    () => openFindings.some((f) => isNonWaivableRule(f.ruleId)),
    [openFindings],
  );

  const approveCheck = validateAssetTransition({
    fromStatus: asset.status,
    toStatus: 'APPROVED',
    actorRole,
    riskTier: asset.riskTier,
    openCriticalCount,
    hasCriticalOverride,
  });

  const changesCheck = validateAssetTransition({
    fromStatus: asset.status,
    toStatus: 'CHANGES_REQUESTED',
    actorRole,
    riskTier: asset.riskTier,
    openCriticalCount,
    hasCriticalOverride,
  });

  const escalateCheck = validateAssetTransition({
    fromStatus: asset.status,
    toStatus: 'ESCALATED_LEGAL',
    actorRole,
    riskTier: asset.riskTier,
    openCriticalCount,
    hasCriticalOverride,
  });

  const rejectCheck = validateAssetTransition({
    fromStatus: asset.status,
    toStatus: 'REJECTED',
    actorRole,
    riskTier: asset.riskTier,
    openCriticalCount,
    hasCriticalOverride,
  });

  const legalRequiredForApprove =
    approveCheck.code === 'LEGAL_APPROVAL_REQUIRED' ||
    (asset.status === 'ESCALATED_LEGAL' && actorRole !== 'LEGAL_APPROVER');

  const isTakedownCandidate =
    asset.channel === 'AFFILIATE_PAGE' ||
    hasCloaking ||
    asset.status === 'STALE_RATE_DRIFT';

  const openDecisionDialog = (config: PendingDecision) => {
    setDecisionNote('');
    setPendingDecision(config);
  };

  const trimmedNoteLen = decisionNote.trim().length;
  const requiredMinLen = pendingDecision?.minNoteLength ?? 0;
  const noteRequirementMet = trimmedNoteLen >= requiredMinLen;

  const handleConfirmDecision = async () => {
    if (!pendingDecision) return;
    if (!noteRequirementMet) {
      toast.warning('Documented reason required', {
        description: `Enter at least ${requiredMinLen} characters for audit records.`,
      });
      return;
    }
    const ok = await onExecuteTransition(
      pendingDecision.toStatus,
      decisionNote.trim() || undefined,
    );
    if (ok) {
      setPendingDecision(null);
      setDecisionNote('');
    }
  };

  const handleApproveClick = async () => {
    if (!approveCheck.allowed) {
      if (legalRequiredForApprove) {
        toast.warning('Legal Counsel approval required', {
          description:
            'High-risk escalations and critical overrides must be signed off by Legal Counsel.',
          action: {
            label: 'Switch to Legal',
            onClick: () =>
              setPersona('LEGAL_APPROVER', { stayOnCurrentPage: true }),
          },
        });
        return;
      }

      if (approveCheck.code === 'ROLE_FORBIDDEN') {
        toast.warning('Reviewer role required', {
          description: `Currently acting as ${personaProfile.fullLabel}. Switch to Compliance or Legal to approve.`,
          action: {
            label: 'Switch to Compliance',
            onClick: () =>
              setPersona('COMPLIANCE_REVIEWER', { stayOnCurrentPage: true }),
          },
        });
        return;
      }

      toast.error('Cannot approve yet', {
        description:
          approveCheck.reason ||
          'Resolve or override open critical findings before approving.',
      });
      return;
    }

    await onExecuteTransition('APPROVED');
  };

  const handleLegalOverrideClick = () => {
    if (openFindings.length > 0) {
      onOpenLegalOverride();
      return;
    }
    void handleApproveClick();
  };

  const openRequestRevisionDialog = () =>
    openDecisionDialog({
      toStatus: 'CHANGES_REQUESTED',
      title: 'Request revision',
      description:
        'Returns this campaign to the submitter and pauses the compliance SLA clock until a revised version is submitted.',
      confirmLabel: 'Request Revision',
      confirmVariant: 'primary',
      placeholder:
        'Describe the exact wording edits, updated rates, or disclosures required...',
    });

  const openRejectDialog = (isTakedown: boolean) =>
    openDecisionDialog({
      toStatus: 'REJECTED',
      title: isTakedown ? 'Reject & issue takedown' : 'Reject asset',
      description: isTakedown
        ? 'Rejects the live placement, records a formal takedown disposition, and logs the statutory basis to the 25-month audit trail.'
        : 'Formally rejects this submission and records the statutory basis in the immutable audit trail.',
      confirmLabel: isTakedown ? 'Reject & Issue Takedown' : 'Reject',
      confirmVariant: 'danger',
      placeholder:
        'Document the statutory basis for rejection or partner takedown (min 15 characters)...',
      minNoteLength: MIN_REJECT_REASON_CHARS,
    });

  const openEscalateDialog = () =>
    openDecisionDialog({
      toStatus: 'ESCALATED_LEGAL',
      title: 'Escalate to Legal Counsel',
      description:
        'Routes this submission to Elena Vance, Esq. for legal review, statutory interpretation, or critical override evaluation.',
      confirmLabel: 'Escalate to Legal',
      confirmVariant: 'primary',
      placeholder:
        'Summarize the legal question or regulatory exposure for Legal Counsel...',
    });

  const legalSeverity = React.useMemo(() => {
    if (asset.status === 'APPROVED') {
      return { tone: 'success' as const, label: 'Approved' };
    }
    if (hasCloaking || openCriticalCount > 0 || asset.slaBreached) {
      return { tone: 'danger' as const, label: 'High severity' };
    }
    return { tone: 'warning' as const, label: 'Elevated risk' };
  }, [asset.status, asset.slaBreached, hasCloaking, openCriticalCount]);

  return (
    <>
      <header className="shrink-0 bg-surface">
        {/* Row 1: Readable Asset Title + Compact Version Selector | Right-Aligned Action Buttons */}
        <div className="h-[52px] px-6 border-b border-line flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <h2
              title={asset.title}
              className="text-[15px] font-semibold tracking-[-0.015em] text-ink truncate min-w-0"
            >
              {asset.title}
            </h2>

            {sortedVersions.length >= 2 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Select version"
                    className="h-7 px-2 rounded-md border border-line bg-canvas hover:bg-surface-hover text-xs font-medium text-ink-secondary inline-flex items-center gap-1 shrink-0 tabular-nums transition-colors duration-100 cursor-pointer"
                  >
                    <span>v{selectedVersion.versionNumber}</span>
                    <ChevronDown className="h-3 w-3 text-ink-tertiary" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>Versions</DropdownMenuLabel>
                  {sortedVersions.map((ver) => {
                    const isCurrent = ver.id === asset.currentVersionId;
                    const isSelected = ver.id === selectedVersion.id;
                    return (
                      <DropdownMenuItem
                        key={ver.id}
                        onSelect={() => onSelectVersion(ver.id)}
                        className="justify-between tabular-nums"
                      >
                        <span className={cn(isSelected && 'font-semibold')}>
                          v{ver.versionNumber}
                          {isCurrent ? ' (Current)' : ''}
                        </span>
                        {isSelected && (
                          <StatusDot tone="neutral" className="ml-2" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-2">
            {!isViewingCurrentVersion ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  asset.currentVersionId &&
                  onSelectVersion(asset.currentVersionId)
                }
              >
                Return to v{asset.currentVersionNumber}
              </Button>
            ) : asset.status === 'APPROVED' ? (
              <>
                <StatusDot
                  tone="success"
                  label="Approved"
                  emphasis="semantic"
                  className="mr-1"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push('/analytics?tab=audit')}
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-ink-tertiary" />
                  Audit Ledger
                </Button>
              </>
            ) : variant === 'legal' ? (
              hasNonWaivableOpen ? (
                <>
                  {changesCheck.allowed && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={transitioning}
                      onClick={openRequestRevisionDialog}
                    >
                      Request Revision
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    size="sm"
                    loading={transitioning}
                    disabled={!rejectCheck.allowed}
                    title={
                      rejectCheck.allowed
                        ? isTakedownCandidate
                          ? 'Reject and issue partner takedown (non-waivable hard-stop)'
                          : 'Reject submission (non-waivable hard-stop)'
                        : rejectCheck.reason
                    }
                    onClick={() => openRejectDialog(isTakedownCandidate)}
                  >
                    {isTakedownCandidate ? 'Reject & Issue Takedown' : 'Reject'}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={transitioning || !rejectCheck.allowed}
                    title={
                      rejectCheck.allowed
                        ? isTakedownCandidate
                          ? 'Reject and issue partner takedown'
                          : 'Reject submission'
                        : rejectCheck.reason
                    }
                    onClick={() => openRejectDialog(isTakedownCandidate)}
                  >
                    Reject
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={transitioning}
                    onClick={handleLegalOverrideClick}
                  >
                    {openFindings.length > 1
                      ? `Review Override (1 of ${openFindings.length})`
                      : openFindings.length === 1
                        ? 'Review Override'
                        : 'Approve'}
                  </Button>
                </>
              )
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={transitioning || !changesCheck.allowed}
                  title={changesCheck.allowed ? undefined : changesCheck.reason}
                  onClick={openRequestRevisionDialog}
                >
                  Request Revision
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  loading={transitioning}
                  title={approveCheck.allowed ? undefined : approveCheck.reason}
                  onClick={() => void handleApproveClick()}
                >
                  Approve
                </Button>
              </>
            )}

            {/* Overflow Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="More actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {variant === 'compliance' &&
                  isViewingCurrentVersion &&
                  asset.status !== 'APPROVED' &&
                  asset.status !== 'ESCALATED_LEGAL' &&
                  escalateCheck.allowed && (
                    <DropdownMenuItem onSelect={openEscalateDialog}>
                      <Scale className="h-3.5 w-3.5 text-ink-tertiary" />
                      <span>Escalate to Legal</span>
                    </DropdownMenuItem>
                  )}

                {variant === 'legal' &&
                  !hasNonWaivableOpen &&
                  isViewingCurrentVersion &&
                  asset.status !== 'APPROVED' &&
                  changesCheck.allowed && (
                    <DropdownMenuItem onSelect={openRequestRevisionDialog}>
                      <Edit3 className="h-3.5 w-3.5 text-ink-tertiary" />
                      <span>Request Revision</span>
                    </DropdownMenuItem>
                  )}

                {isViewingCurrentVersion && variant === 'compliance' && (
                  <DropdownMenuItem onSelect={onStartEditDraft}>
                    <Edit3 className="h-3.5 w-3.5 text-ink-tertiary" />
                    <span>Edit working draft</span>
                  </DropdownMenuItem>
                )}

                <DropdownMenuItem
                  disabled={runningAiScan}
                  onSelect={() => void onRunDeepAiScan()}
                >
                  <Sparkles className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>
                    {runningAiScan ? 'Running AI scan…' : 'Deep AI Re-Scan'}
                  </span>
                </DropdownMenuItem>

                <DropdownMenuItem onSelect={onOpenDetailsSheet}>
                  <FileSearch className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Details &amp; Audit</span>
                </DropdownMenuItem>

                <DropdownMenuItem
                  onSelect={() => router.push('/analytics?tab=audit')}
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-ink-tertiary" />
                  <span>Audit Ledger</span>
                </DropdownMenuItem>

                {embedded && (
                  <DropdownMenuItem
                    onSelect={() =>
                      router.push(`/assets/${encodeURIComponent(asset.id)}`)
                    }
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-ink-tertiary" />
                    <span>
                      {variant === 'legal' ? 'Open full view' : 'Open full page'}
                    </span>
                  </DropdownMenuItem>
                )}

                {variant === 'compliance' &&
                  isViewingCurrentVersion &&
                  asset.status !== 'APPROVED' &&
                  asset.status !== 'REJECTED' &&
                  rejectCheck.allowed && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        destructive
                        onSelect={() => openRejectDialog(false)}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </DropdownMenuItem>
                    </>
                  )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Row 2: Clean Horizontal Underline Tabs | Right-Aligned Quiet Metadata / Severity */}
        <div className="h-[40px] px-6 border-b border-line-subtle bg-surface flex items-center justify-between gap-4">
          {variant === 'compliance' ? (
            <div
              role="tablist"
              aria-label="Compliance review sections"
              className="flex items-center gap-5 h-full min-w-0"
            >
              {(
                [
                  { id: 'review', label: 'Review' },
                  { id: 'changes', label: 'Changes' },
                  { id: 'preview', label: 'Preview' },
                ] as const
              ).map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onTabChange(tab.id)}
                    className={cn(
                      'h-full inline-flex items-center text-[13px] font-medium border-b-2 -mb-px whitespace-nowrap transition-colors duration-100 cursor-pointer',
                      isSelected
                        ? 'border-ink text-ink'
                        : 'border-transparent text-ink-tertiary hover:text-ink',
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              role="tablist"
              aria-label="Legal review sections"
              className="flex items-center gap-5 h-full min-w-0"
            >
              {(
                [
                  { id: 'brief', label: 'Brief' },
                  { id: 'changes', label: 'Changes' },
                  { id: 'preview', label: 'Preview' },
                  { id: 'activity', label: 'Activity' },
                ] as const
              ).map((tab) => {
                const isSelected = legalTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onLegalTabChange(tab.id)}
                    className={cn(
                      'h-full inline-flex items-center text-[13px] font-medium border-b-2 -mb-px whitespace-nowrap transition-colors duration-100 cursor-pointer',
                      isSelected
                        ? 'border-ink text-ink'
                        : 'border-transparent text-ink-tertiary hover:text-ink',
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="shrink-0 flex items-center gap-3">
            {variant === 'legal' ? (
              <StatusDot
                tone={legalSeverity.tone}
                label={legalSeverity.label}
                emphasis="semantic"
                className="whitespace-nowrap"
              />
            ) : (
              <span className="text-xs text-ink-tertiary tabular-nums whitespace-nowrap">
                {rateCard
                  ? `Live Rate Card v${rateCard.version}`
                  : `Version v${selectedVersion.versionNumber}`}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Decision Note Dialog */}
      <Dialog
        open={pendingDecision !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDecision(null);
        }}
      >
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{pendingDecision?.title}</DialogTitle>
            <DialogDescription>
              {pendingDecision?.description}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <FieldLabel
                  htmlFor="decision-note"
                  required={requiredMinLen > 0}
                  className="mb-0"
                >
                  {requiredMinLen > 0
                    ? 'Rejection reason (required)'
                    : 'Reviewer note (optional, recorded in audit log)'}
                </FieldLabel>
                {requiredMinLen > 0 && (
                  <span
                    className={cn(
                      'text-xs tabular-nums',
                      noteRequirementMet
                        ? 'text-success-text font-medium'
                        : trimmedNoteLen > 0
                          ? 'text-danger-text'
                          : 'text-ink-tertiary',
                    )}
                  >
                    {trimmedNoteLen} / {requiredMinLen} min chars
                  </span>
                )}
              </div>
              <Textarea
                id="decision-note"
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder={pendingDecision?.placeholder}
                error={
                  requiredMinLen > 0 &&
                  trimmedNoteLen > 0 &&
                  !noteRequirementMet
                }
                rows={3}
              />
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPendingDecision(null)}
            >
              Cancel
            </Button>
            <Button
              variant={pendingDecision?.confirmVariant ?? 'primary'}
              size="sm"
              loading={transitioning}
              disabled={!noteRequirementMet}
              onClick={() => void handleConfirmDecision()}
            >
              {pendingDecision?.confirmLabel ?? 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
