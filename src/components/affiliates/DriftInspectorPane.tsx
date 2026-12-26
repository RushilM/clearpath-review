'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  FileDiff,
  MailWarning,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  CLEARPATH_ENTITY,
  DRIFT_STATUS_LABELS,
  DRIFT_TYPE_LABELS,
} from '@/lib/domain/enums';
import type { AffiliatePartnerDTO, DriftEventDTO } from '@/lib/domain/types';
import { cn, formatRelativeTime } from '@/lib/utils';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SeverityBadge,
  Textarea,
} from '@/components/ui';

interface DriftInspectorPaneProps {
  driftEvents: DriftEventDTO[];
  partnersById: Map<string, AffiliatePartnerDTO>;
  selectedDriftId: string | null;
  onSelectDrift: (id: string) => void;
  onSendRemediation: (
    drift: DriftEventDTO,
    noticeBody: string,
  ) => Promise<void>;
  remediatingId: string | null;
}

function buildDefaultNotice(
  drift: DriftEventDTO,
  partner?: AffiliatePartnerDTO,
): string {
  const portalUrl = partner
    ? `/partner/${partner.portalToken}`
    : '/partner/scoped-link';
  return [
    `COMPLIANCE REMEDIATION NOTICE — ${CLEARPATH_ENTITY.legalName} (${CLEARPATH_ENTITY.nmlsLabel})`,
    `Partner: ${partner?.name ?? drift.affiliatePartnerName ?? 'Affiliate Partner'}`,
    `Asset Reference: ${drift.assetCode ?? drift.assetId} (${drift.assetTitle ?? 'Monitored Placement'})`,
    `Violation Category: ${DRIFT_TYPE_LABELS[drift.driftType]} [${drift.severity}]`,
    '',
    `Summary of Observed Drift:`,
    drift.summary,
    '',
    `Required Action (SLA: 4 Business Hours):`,
    `1. Remove unauthorized, stale, or cloaked copy immediately and align displayed terms with ClearPath's current live Rate Card.`,
    `2. Submit updated compliant placement copy directly via your scoped ClearPath Partner Compliance Portal: ${portalUrl}`,
    `3. Confirm removal of any hidden CSS/HTML disclosures or unapproved ranking superlatives.`,
    '',
    `Failure to remediate within the 4-hour SLA will result in temporary placement suspension pending re-verification.`,
  ].join('\n');
}

export function DriftInspectorPane({
  driftEvents,
  partnersById,
  selectedDriftId,
  onSelectDrift,
  onSendRemediation,
  remediatingId,
}: DriftInspectorPaneProps) {
  const [noticeDialogOpen, setNoticeDialogOpen] = React.useState(false);
  const [noticeDraft, setNoticeDraft] = React.useState('');

  const selectedDrift =
    driftEvents.find((d) => d.id === selectedDriftId) ?? driftEvents[0] ?? null;
  const selectedPartner = selectedDrift?.affiliatePartnerId
    ? partnersById.get(selectedDrift.affiliatePartnerId)
    : undefined;

  const openNoticeModal = () => {
    if (!selectedDrift) return;
    setNoticeDraft(
      selectedDrift.remediationNoticeBody ||
        buildDefaultNotice(selectedDrift, selectedPartner),
    );
    setNoticeDialogOpen(true);
  };

  const handleConfirmRemediation = async () => {
    if (!selectedDrift) return;
    await onSendRemediation(selectedDrift, noticeDraft);
    setNoticeDialogOpen(false);
  };

  if (driftEvents.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center space-y-2">
          <CheckCircle2 className="h-6 w-6 text-[#059669] mx-auto" />
          <div className="text-[13px] font-semibold text-[#0F172A]">
            Zero active post-approval drift events
          </div>
          <p className="text-xs text-[#64748B]">
            All monitored live partner pages match their approved baselines and
            ClearPath&apos;s live rate card.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left Rail: Drift Alerts List */}
      <Card className="xl:col-span-4 overflow-hidden">
        <CardHeader className="py-2.5">
          <CardTitle>Detected Drift Alerts ({driftEvents.length})</CardTitle>
        </CardHeader>
        <div className="divide-y divide-[#F1F5F9] max-h-[560px] overflow-y-auto">
          {driftEvents.map((event) => {
            const isSelected = selectedDrift?.id === event.id;
            const isCloaking =
              event.driftType === 'CLOAKED_MARKUP' ||
              Boolean(event.cloakingPayload);
            return (
              <button
                key={event.id}
                type="button"
                onClick={() => onSelectDrift(event.id)}
                className={cn(
                  'w-full text-left px-3.5 py-3 transition-colors cursor-pointer space-y-1.5',
                  isSelected
                    ? 'bg-[#EFF6FF]/75 border-l-2 border-l-[#2563EB]'
                    : 'hover:bg-[#F8FAFC] border-l-2 border-l-transparent',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <SeverityBadge severity={event.severity} size="xs" />
                    <Badge
                      tone={
                        event.status === 'OPEN'
                          ? 'rose'
                          : event.status === 'REMEDIATION_SENT'
                            ? 'amber'
                            : 'emerald'
                      }
                      size="xs"
                    >
                      {DRIFT_STATUS_LABELS[event.status]}
                    </Badge>
                  </div>
                  <span className="font-mono text-[10px] text-[#64748B] tabular-nums shrink-0">
                    {formatRelativeTime(event.detectedAt)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                  {isCloaking && (
                    <ShieldAlert className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                  )}
                  <span className="truncate">
                    {event.affiliatePartnerName || 'Owned Placement'} —{' '}
                    {DRIFT_TYPE_LABELS[event.driftType]}
                  </span>
                </div>

                <p className="text-[11.5px] text-[#475569] line-clamp-2 leading-snug">
                  {event.summary}
                </p>

                <div className="font-mono text-[10.5px] text-[#64748B]">
                  {event.assetCode ?? event.assetId}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Right Detail Pane: Side-by-Side Baseline vs Live Diff + Cloaked Markup Quarantine */}
      {selectedDrift && (
        <Card className="xl:col-span-8">
          <CardHeader className="py-3 flex-wrap">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <FileDiff className="h-4 w-4 text-[#0F172A] shrink-0" />
                <CardTitle>
                  {selectedDrift.affiliatePartnerName || 'Owned Asset'} ·{' '}
                  {DRIFT_TYPE_LABELS[selectedDrift.driftType]}
                </CardTitle>
                <SeverityBadge severity={selectedDrift.severity} size="xs" />
                <Badge
                  tone={
                    selectedDrift.status === 'OPEN'
                      ? 'rose'
                      : selectedDrift.status === 'REMEDIATION_SENT'
                        ? 'amber'
                        : 'emerald'
                  }
                  size="xs"
                  dot
                >
                  {DRIFT_STATUS_LABELS[selectedDrift.status]}
                </Badge>
              </div>
              <p className="text-xs text-[#64748B]">
                Asset{' '}
                <span className="font-mono text-[#0F172A]">
                  {selectedDrift.assetCode ?? selectedDrift.assetId}
                </span>
                {selectedDrift.assetTitle
                  ? ` — ${selectedDrift.assetTitle}`
                  : ''}
                {' · '}Detected {formatRelativeTime(selectedDrift.detectedAt)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href={`/assets/${encodeURIComponent(selectedDrift.assetId)}`}
                className="h-8 px-2.5 rounded-md border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] inline-flex items-center gap-1 transition-colors"
              >
                Open in Workbench
                <ArrowUpRight className="h-3.5 w-3.5 text-[#64748B]" />
              </Link>

              {selectedPartner && (
                <Link
                  href={`/partner/${encodeURIComponent(selectedPartner.portalToken)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-2.5 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-xs font-medium text-[#1D4ED8] inline-flex items-center gap-1 transition-colors"
                >
                  Open Partner Link
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}

              <Button
                variant={
                  selectedDrift.status === 'REMEDIATION_SENT'
                    ? 'secondary'
                    : 'destructive'
                }
                size="sm"
                loading={remediatingId === selectedDrift.id}
                onClick={openNoticeModal}
              >
                <MailWarning className="h-3.5 w-3.5" />
                {selectedDrift.status === 'REMEDIATION_SENT'
                  ? 'Resend Remediation Notice'
                  : 'Send Remediation Notice'}
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Summary Callout */}
            <div className="p-3 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#334155] leading-relaxed">
              <span className="font-semibold text-[#0F172A]">
                Drift Summary:{' '}
              </span>
              {selectedDrift.summary}
            </div>

            {/* Cloaked / Adversarial Markup Quarantine Viewer — STRICTLY Escaped Monospace Text */}
            {(selectedDrift.cloakingPayload ||
              selectedDrift.driftType === 'CLOAKED_MARKUP') && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertOctagon className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap text-xs font-semibold text-[#991B1B]">
                      <span>Cloaked / Adversarial Markup Quarantined</span>
                      <code className="px-1.5 py-0.5 rounded bg-[#FEE2E2] border border-[#FECACA] font-mono text-[10.5px] font-semibold text-[#991B1B]">
                        SEC-CLOAK-01
                      </code>
                    </div>
                    <p className="text-[11.5px] text-[#7F1D1D] leading-relaxed">
                      Dual-channel HTML sanitizer isolated hidden CSS/low-contrast
                      disclosures (FTC <em>.com Disclosures</em> violation) and/or
                      hidden review-override instructions prior to semantic
                      evaluation. Rendered strictly as escaped plain text below
                      (never executed):
                    </p>
                  </div>
                </div>
                <pre className="rounded-md bg-[#0F172A] text-[#F8FAFC] border border-[#334155] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all overflow-x-auto">
                  <code>
                    {selectedDrift.cloakingPayload ||
                      'Hidden CSS/comment artifact detected during live page crawl.'}
                  </code>
                </pre>
              </div>
            )}

            {/* Side-by-Side Approved Baseline vs Live Captured Page */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/40 overflow-hidden flex flex-col">
                <div className="px-3 py-2 bg-[#ECFDF5] border-b border-[#A7F3D0] flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#047857]">
                    Approved Baseline Copy
                  </span>
                  <Badge tone="emerald" size="xs">
                    ClearPath Approved
                  </Badge>
                </div>
                <pre className="p-3 text-xs font-sans text-[#1E293B] whitespace-pre-wrap break-words leading-relaxed flex-1">
                  {selectedDrift.baselineSnapshot || '(No baseline snapshot recorded)'}
                </pre>
              </div>

              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/35 overflow-hidden flex flex-col">
                <div className="px-3 py-2 bg-[#FEF2F2] border-b border-[#FECACA] flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#B91C1C]">
                    Live Captured Page (Visible Text)
                  </span>
                  <Badge tone="rose" size="xs">
                    Live Drift Observed
                  </Badge>
                </div>
                <pre className="p-3 text-xs font-sans text-[#1E293B] whitespace-pre-wrap break-words leading-relaxed flex-1">
                  {selectedDrift.observedSnapshot || '(No live capture recorded)'}
                </pre>
              </div>
            </div>

            {selectedDrift.remediationSentAt && (
              <div className="p-3 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] flex items-center justify-between gap-2 flex-wrap">
                <span>
                  <span className="font-semibold">Remediation notice logged:</span>{' '}
                  Sent by {selectedDrift.remediationSentBy || 'Compliance Ops'}{' '}
                  ({formatRelativeTime(selectedDrift.remediationSentAt)}) and
                  sealed into the SHA-256 audit ledger.
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Remediation Notice Preview & Confirm Modal */}
      <Dialog open={noticeDialogOpen} onOpenChange={setNoticeDialogOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Send Partner Remediation Notice</DialogTitle>
            <DialogDescription>
              Logs <span className="font-mono">REMEDIATION_NOTICE_SENT</span>{' '}
              into ClearPath&apos;s immutable SHA-256 audit log and equips the
              partner with their scoped external portal link to submit fixed
              copy.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
              <span>
                <span className="text-[#64748B]">Recipient: </span>
                <span className="font-medium text-[#0F172A]">
                  {selectedPartner?.contactEmail ||
                    selectedDrift?.affiliatePartnerName ||
                    'Partner Compliance Contact'}
                </span>
              </span>
              {selectedPartner && (
                <span className="font-mono text-[11px] text-[#2563EB]">
                  Portal: /partner/{selectedPartner.portalToken}
                </span>
              )}
            </div>
            <Textarea
              value={noticeDraft}
              onChange={(e) => setNoticeDraft(e.target.value)}
              rows={12}
              className="font-mono text-xs leading-relaxed"
            />
          </DialogBody>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNoticeDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              loading={remediatingId === selectedDrift?.id}
              onClick={handleConfirmRemediation}
            >
              <Send className="h-3.5 w-3.5" />
              Confirm &amp; Log Remediation Notice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
