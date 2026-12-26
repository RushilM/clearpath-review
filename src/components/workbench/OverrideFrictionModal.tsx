'use client';

import * as React from 'react';
import { AlertTriangle, Lock, ShieldAlert } from 'lucide-react';
import {
  DISMISS_RATIONALE_CODE_VALUES,
  DISMISS_RATIONALE_LABELS,
  type DismissRationaleCode,
} from '@/lib/domain/enums';
import {
  getOverrideFrictionPolicy,
  isNonWaivableRule,
  validateFindingDismissal,
} from '@/lib/domain/state-machine';
import type { FindingDTO } from '@/lib/domain/types';
import { cn } from '@/lib/utils';
import { Badge, SeverityBadge } from '@/components/ui/badge';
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
import { FieldLabel, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { useWorkspace } from '@/components/shell/WorkspaceProvider';

interface OverrideFrictionModalProps {
  finding: FindingDTO | null;
  onClose: () => void;
  onDismissed: () => Promise<void>;
}

export function OverrideFrictionModal({
  finding,
  onClose,
  onDismissed,
}: OverrideFrictionModalProps) {
  const { actorName, actorRole, personaProfile, setPersona } = useWorkspace();
  const { toast } = useToast();

  const [rationaleCode, setRationaleCode] =
    React.useState<DismissRationaleCode>('FALSE_POSITIVE_CONTEXT');
  const [rationaleNote, setRationaleNote] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (finding) {
      const policy = getOverrideFrictionPolicy(finding.ruleId, finding.severity);
      setRationaleCode(
        policy.allowedRationaleCodes[0] ?? 'FALSE_POSITIVE_CONTEXT',
      );
      setRationaleNote('');
    }
  }, [finding]);

  if (!finding) return null;

  const policy = getOverrideFrictionPolicy(finding.ruleId, finding.severity);
  const nonWaivable = isNonWaivableRule(finding.ruleId);
  const validation = validateFindingDismissal({
    ruleId: finding.ruleId,
    severity: finding.severity,
    actorRole,
    rationaleCode,
    rationaleNote,
  });

  const roleAllowed = policy.requiredRoles.includes(actorRole);
  const requiresLegalOnly =
    policy.requiredRoles.length === 1 &&
    policy.requiredRoles[0] === 'LEGAL_APPROVER';
  const trimmedLen = rationaleNote.trim().length;
  const minLen = policy.minNoteLength;
  const noteMet = trimmedLen >= minLen;

  const handleSubmit = async () => {
    if (!validation.valid) {
      toast({
        title: 'Override Friction Gate blocked submission',
        description: validation.reason,
        variant: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/findings/${encodeURIComponent(finding.id)}/dismiss`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actorName,
            actorRole,
            rationaleCode,
            rationaleNote: rationaleNote.trim(),
          }),
        },
      );

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({
          title: 'Could not dismiss finding',
          description: data.error || `Server returned HTTP ${res.status}`,
          variant: 'error',
        });
        return;
      }

      toast({
        title: `Finding ${finding.ruleId} dismissed`,
        description: `Override rationale (${DISMISS_RATIONALE_LABELS[rationaleCode]}) recorded in the 25-month SHA-256 audit chain.`,
        variant: 'success',
      });
      await onDismissed();
      onClose();
    } catch (err) {
      toast({
        title: 'Dismissal request failed',
        description:
          err instanceof Error ? err.message : 'Unable to reach server.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(finding)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <SeverityBadge severity={finding.severity} size="xs" />
            <Badge tone="slate" size="xs" mono>
              {finding.ruleId}
            </Badge>
            {nonWaivable && (
              <Badge tone="rose" size="xs">
                Non-Waivable Hard-Stop
              </Badge>
            )}
          </div>
          <DialogTitle>Override Friction Gate · Dismiss Finding</DialogTitle>
          <DialogDescription>{finding.title}</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {/* Statutory Citation & Policy Requirement */}
          <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-1.5">
            <div className="font-mono text-[11px] font-semibold text-[#334155]">
              {finding.statutoryCitation}
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              {policy.summary}
            </p>
          </div>

          {/* Non-Waivable Warning */}
          {nonWaivable && (
            <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] p-3 flex items-start gap-2.5 text-xs text-[#991B1B]">
              <ShieldAlert className="h-4 w-4 text-[#DC2626] shrink-0 mt-0.5" />
              <div>
                <strong>{finding.ruleId} cannot be risk-accepted.</strong>{' '}
                <code className="font-mono text-[11px]">
                  RISK_ACCEPTED_LEGAL_COUNSEL
                </code>{' '}
                is strictly disabled. Remediate the copy, or document verified{' '}
                <code className="font-mono text-[11px]">
                  FALSE_POSITIVE_CONTEXT
                </code>{' '}
                (&gt;= 40 characters) as Legal Counsel.
              </div>
            </div>
          )}

          {/* Role Gate Enforcement */}
          {!roleAllowed && (
            <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 text-xs text-[#92400E] min-w-0 flex-1">
                <Lock className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">
                    {requiresLegalOnly
                      ? 'Legal Approver authority required.'
                      : 'Compliance or Legal authority required.'}
                  </span>{' '}
                  Currently acting as <strong>{personaProfile.shortLabel}</strong>{' '}
                  ({actorName}).
                </div>
              </div>
              <Button
                variant="primary"
                size="xs"
                onClick={() =>
                  setPersona(
                    requiresLegalOnly
                      ? 'LEGAL_APPROVER'
                      : 'COMPLIANCE_REVIEWER',
                  )
                }
              >
                Switch to {requiresLegalOnly ? 'Legal' : 'Compliance'}
              </Button>
            </div>
          )}

          {/* Rationale Code Selector */}
          <div>
            <FieldLabel htmlFor="override-rationale-code" required>
              Override / Dismissal Rationale Code
            </FieldLabel>
            <Select
              id="override-rationale-code"
              value={rationaleCode}
              onChange={(e) =>
                setRationaleCode(e.target.value as DismissRationaleCode)
              }
              disabled={!roleAllowed}
            >
              {DISMISS_RATIONALE_CODE_VALUES.map((code) => {
                const forbidden =
                  policy.forbiddenRationaleCodes.includes(code) ||
                  !policy.allowedRationaleCodes.includes(code);
                return (
                  <option key={code} value={code} disabled={forbidden}>
                    {DISMISS_RATIONALE_LABELS[code]}
                    {forbidden ? ' (Forbidden — Non-Waivable)' : ''}
                  </option>
                );
              })}
            </Select>
          </div>

          {/* Written Justification Note */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <FieldLabel
                htmlFor="override-rationale-note"
                required={minLen > 0}
                className="mb-0"
              >
                Examiner-Defensible Justification Note
              </FieldLabel>
              <span
                className={cn(
                  'font-mono text-[11px] tabular-nums',
                  noteMet ? 'text-[#047857] font-medium' : 'text-[#D97706]',
                )}
              >
                {trimmedLen}
                {minLen > 0 ? ` / ${minLen} min chars` : ' chars'}
              </span>
            </div>
            <Textarea
              id="override-rationale-note"
              value={rationaleNote}
              onChange={(e) => setRationaleNote(e.target.value)}
              disabled={!roleAllowed}
              rows={4}
              error={roleAllowed && minLen > 0 && trimmedLen > 0 && !noteMet}
              placeholder={
                nonWaivable
                  ? 'Provide detailed factual verification (>= 40 chars) explaining why this trigger is a verified false positive...'
                  : 'Document exact statutory basis or adjacent disclosure context for regulatory examination...'
              }
            />
            {!validation.valid && roleAllowed && trimmedLen > 0 && (
              <p className="mt-1.5 text-[11.5px] text-[#DC2626] flex items-center gap-1">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {validation.reason}
              </p>
            )}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            loading={submitting}
            disabled={!validation.valid}
            onClick={() => void handleSubmit()}
          >
            Record Override & Dismiss
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
