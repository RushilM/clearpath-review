'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  Globe,
  Lock,
  MessageSquareWarning,
  Scale,
  XCircle,
} from 'lucide-react';
import type { AssetStatus } from '@/lib/domain/enums';
import { validateAssetTransition } from '@/lib/domain/state-machine';
import type { AssetDetailDTO, AssetVersionDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import {
  Badge,
  ChannelBadge,
  ProductBadge,
  RiskTierBadge,
  StatusBadge,
} from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldLabel, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from '@/components/shell/WorkspaceProvider';

interface WorkbenchHeaderProps {
  detail: AssetDetailDTO;
  selectedVersion: AssetVersionDTO | null;
  onSelectVersion: (versionId: string) => void;
  prevAssetId: string | null;
  nextAssetId: string | null;
  onNavigateAsset: (assetId: string) => void;
  openCriticalCount: number;
  hasCriticalOverride: boolean;
  transitioning: boolean;
  onExecuteTransition: (
    toStatus: AssetStatus,
    note?: string,
  ) => Promise<boolean>;
}

interface PendingDecision {
  toStatus: AssetStatus;
  title: string;
  description: string;
  confirmLabel: string;
  confirmVariant: 'primary' | 'destructive' | 'success' | 'outline';
  placeholder: string;
}

export function WorkbenchHeader({
  detail,
  selectedVersion,
  onSelectVersion,
  prevAssetId,
  nextAssetId,
  onNavigateAsset,
  openCriticalCount,
  hasCriticalOverride,
  transitioning,
  onExecuteTransition,
}: WorkbenchHeaderProps) {
  const { actorRole, personaProfile, setPersona } = useWorkspace();
  const { toast } = useToast();

  const [pendingDecision, setPendingDecision] =
    React.useState<PendingDecision | null>(null);
  const [decisionNote, setDecisionNote] = React.useState('');

  const { asset, versions } = detail;
  const sortedVersions = React.useMemo(
    () => [...versions].sort((a, b) => a.versionNumber - b.versionNumber),
    [versions],
  );

  const isViewingCurrentVersion =
    !selectedVersion || selectedVersion.id === asset.currentVersionId;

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

  const handleApproveClick = async () => {
    if (!approveCheck.allowed) {
      if (legalRequiredForApprove) {
        toast({
          title: 'Legal Approver role required',
          description:
            'Tier-2 Legal Escalation assets and assets with Critical overrides can only be approved by Legal Counsel (Elena Vance, Esq.).',
          variant: 'warning',
          durationMs: 6000,
          action: {
            label: 'Switch to Legal persona',
            onClick: () => setPersona('LEGAL_APPROVER'),
          },
        });
        return;
      }

      if (approveCheck.code === 'ROLE_FORBIDDEN') {
        toast({
          title: 'Reviewer role required to approve',
          description: `Acting as ${personaProfile.shortLabel}. Switch to Compliance or Legal to approve this version.`,
          variant: 'warning',
          action: {
            label: 'Switch to Compliance',
            onClick: () => setPersona('COMPLIANCE_REVIEWER'),
          },
        });
        return;
      }

      toast({
        title: 'Cannot approve version yet',
        description:
          approveCheck.reason ||
          'Resolve open Critical findings before approving.',
        variant: 'error',
      });
      return;
    }

    await onExecuteTransition('APPROVED');
  };

  const openDecisionDialog = (config: PendingDecision) => {
    setDecisionNote('');
    setPendingDecision(config);
  };

  const handleConfirmDecision = async () => {
    if (!pendingDecision) return;
    const ok = await onExecuteTransition(
      pendingDecision.toStatus,
      decisionNote.trim() || undefined,
    );
    if (ok) {
      setPendingDecision(null);
      setDecisionNote('');
    }
  };

  return (
    <>
      <header className="sticky top-[52px] z-20 bg-white/95 backdrop-blur border-b border-[#E2E8F0] px-4 py-2 min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Back to Queue + Asset Identity + Version Switcher */}
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <Link
              href="/queue"
              className="h-7 px-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-medium text-[#334155] hover:text-[#0F172A] inline-flex items-center gap-1.5 transition-colors shrink-0"
              title="Back to Review Queue (Esc)"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Queue</span>
              <kbd className="hidden sm:inline px-1 rounded bg-white border border-[#CBD5E1] font-mono text-[9.5px] text-[#64748B]">
                Esc
              </kbd>
            </Link>

            <div className="h-4 w-px bg-[#E2E8F0] hidden sm:block" />

            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs font-semibold text-[#475569] tabular-nums shrink-0">
                {asset.assetCode}
              </span>
              <h1
                title={asset.title}
                className="text-[13.5px] font-semibold tracking-tight text-[#0F172A] truncate max-w-[260px] xl:max-w-[340px]"
              >
                {asset.title}
              </h1>
            </div>

            <div className="hidden md:flex items-center gap-1.5 shrink-0">
              <ProductBadge product={asset.product} size="xs" />
              <ChannelBadge channel={asset.channel} size="xs" />
              {asset.affiliatePartnerName && (
                <Link href="/affiliates" title="Inspect partner drift monitor">
                  <Badge tone="amber" size="xs">
                    <Globe className="h-2.5 w-2.5" aria-hidden="true" />
                    {asset.affiliatePartnerName}
                  </Badge>
                </Link>
              )}
              <StatusBadge status={asset.status} size="xs" />
              <RiskTierBadge tier={asset.riskTier} compact size="xs" />
            </div>

            {/* Immutable Version Switcher */}
            {sortedVersions.length > 0 && (
              <div
                role="group"
                aria-label="Asset version switcher"
                className="inline-flex items-center bg-[#F1F5F9] p-0.5 rounded-md border border-[#E2E8F0] shrink-0"
              >
                {sortedVersions.map((ver) => {
                  const isCurrent = ver.id === asset.currentVersionId;
                  const isSelected = selectedVersion?.id === ver.id;
                  return (
                    <button
                      key={ver.id}
                      type="button"
                      onClick={() => onSelectVersion(ver.id)}
                      className={cn(
                        'px-2 py-0.5 rounded-[4px] font-mono text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                        isSelected
                          ? 'bg-white text-[#0F172A] shadow-[0_1px_1px_rgba(15,23,42,0.08)]'
                          : 'text-[#64748B] hover:text-[#0F172A]',
                      )}
                    >
                      v{ver.versionNumber}
                      {isCurrent && (
                        <span className="ml-1 font-sans text-[10px] text-[#059669]">
                          (Current)
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Queue Stepper (Prev / Next) + Role-Aware Decision Action Bar */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* Prev / Next Stepper */}
            <div className="inline-flex items-center border border-[#E2E8F0] rounded-md overflow-hidden bg-white mr-1">
              <button
                type="button"
                disabled={!prevAssetId}
                onClick={() => prevAssetId && onNavigateAsset(prevAssetId)}
                title="Previous asset in queue (k)"
                aria-label="Previous asset in queue"
                className="h-7 px-2 inline-flex items-center gap-1 text-xs text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer border-r border-[#E2E8F0]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Prev</span>
              </button>
              <button
                type="button"
                disabled={!nextAssetId}
                onClick={() => nextAssetId && onNavigateAsset(nextAssetId)}
                title="Next asset in queue (j)"
                aria-label="Next asset in queue"
                className="h-7 px-2 inline-flex items-center gap-1 text-xs text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {!isViewingCurrentVersion ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() =>
                  asset.currentVersionId &&
                  onSelectVersion(asset.currentVersionId)
                }
              >
                Viewing Historical v{selectedVersion?.versionNumber} · Jump to
                Current
              </Button>
            ) : asset.status === 'APPROVED' ? (
              <div className="inline-flex items-center gap-1.5">
                <Badge tone="emerald" size="md" dot>
                  Approved v{selectedVersion?.versionNumber ?? asset.currentVersionNumber}
                </Badge>
                <Link
                  href={`/audit/certificate?assetId=${encodeURIComponent(asset.id)}`}
                  className="h-7 px-2.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] inline-flex items-center gap-1.5"
                >
                  <FileCheck2 className="h-3.5 w-3.5 text-[#059669]" />
                  Certificate
                </Link>
              </div>
            ) : (
              <>
                {/* Approve Version Button (smart role & critical gating) */}
                <Button
                  variant={approveCheck.allowed ? 'success' : 'outline'}
                  size="xs"
                  loading={transitioning}
                  onClick={() => void handleApproveClick()}
                  className={cn(
                    !approveCheck.allowed &&
                      legalRequiredForApprove &&
                      'border-[#FECACA] bg-[#FEF2F2]/70 text-[#B91C1C] hover:bg-[#FEF2F2]',
                    !approveCheck.allowed &&
                      !legalRequiredForApprove &&
                      'text-[#64748B]',
                  )}
                  title={
                    approveCheck.allowed
                      ? 'Approve and lock this immutable version'
                      : approveCheck.reason
                  }
                >
                  {legalRequiredForApprove ? (
                    <Lock className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {legalRequiredForApprove
                    ? 'Approve (Legal Req.)'
                    : 'Approve Version'}
                </Button>

                {/* Request Changes */}
                <Button
                  variant="outline"
                  size="xs"
                  disabled={transitioning || !changesCheck.allowed}
                  title={
                    changesCheck.allowed
                      ? 'Request copy revisions from submitter (pauses SLA clock)'
                      : changesCheck.reason
                  }
                  onClick={() =>
                    openDecisionDialog({
                      toStatus: 'CHANGES_REQUESTED',
                      title: `Request Changes on ${asset.assetCode}`,
                      description:
                        'Returns this asset to the submitter and pauses the Compliance SLA timer until a new immutable version v(n+1) is submitted.',
                      confirmLabel: 'Request Changes',
                      confirmVariant: 'primary',
                      placeholder:
                        'Specify required copy edits, rate corrections, or missing disclosures...',
                    })
                  }
                >
                  <MessageSquareWarning
                    className="h-3.5 w-3.5 text-[#D97706]"
                    aria-hidden="true"
                  />
                  Request Changes
                </Button>

                {/* Escalate to Legal */}
                {asset.status !== 'ESCALATED_LEGAL' && (
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={transitioning || !escalateCheck.allowed}
                    title={
                      escalateCheck.allowed
                        ? 'Escalate to Legal Counsel (Elena Vance, Esq.)'
                        : escalateCheck.reason
                    }
                    onClick={() =>
                      openDecisionDialog({
                        toStatus: 'ESCALATED_LEGAL',
                        title: `Escalate ${asset.assetCode} to Legal`,
                        description:
                          'Routes asset to Tier-2 Legal Counsel for statutory interpretation, high-risk affiliate review, or Critical finding override evaluation.',
                        confirmLabel: 'Escalate to Legal',
                        confirmVariant: 'primary',
                        placeholder:
                          'Summarize legal question or regulatory exposure for Elena Vance, Esq...',
                      })
                    }
                  >
                    <Scale
                      className="h-3.5 w-3.5 text-[#DC2626]"
                      aria-hidden="true"
                    />
                    Escalate to Legal
                  </Button>
                )}

                {/* Reject */}
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={transitioning || !rejectCheck.allowed}
                  title={
                    rejectCheck.allowed
                      ? 'Reject marketing asset'
                      : rejectCheck.reason
                  }
                  className="text-[#B91C1C] hover:text-[#991B1B] hover:bg-[#FEF2F2]"
                  onClick={() =>
                    openDecisionDialog({
                      toStatus: 'REJECTED',
                      title: `Reject ${asset.assetCode}`,
                      description:
                        'Formally rejects this submission and records the disposition in the 25-month SHA-256 immutable audit log.',
                      confirmLabel: 'Reject Asset',
                      confirmVariant: 'destructive',
                      placeholder:
                        'Document statutory reason for formal rejection...',
                    })
                  }
                >
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Reject
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Historical Version Warning Strip */}
        {!isViewingCurrentVersion && selectedVersion && (
          <div className="mt-2 px-3 py-1.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] flex items-center justify-between gap-2 text-xs text-[#92400E]">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
              Inspecting immutable snapshot <strong>v{selectedVersion.versionNumber}</strong>{' '}
              (read-only). Switch back to current version to edit drafts or record decisions.
            </span>
            <button
              type="button"
              onClick={() =>
                asset.currentVersionId &&
                onSelectVersion(asset.currentVersionId)
              }
              className="font-medium text-[#B45309] hover:underline cursor-pointer shrink-0"
            >
              Return to v{asset.currentVersionNumber}
            </button>
          </div>
        )}
      </header>

      {/* Lightweight Decision Note Dialog */}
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
              <FieldLabel htmlFor="decision-note">
                Reviewer Note (logged to immutable audit trail)
              </FieldLabel>
              <Textarea
                id="decision-note"
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder={pendingDecision?.placeholder}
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
