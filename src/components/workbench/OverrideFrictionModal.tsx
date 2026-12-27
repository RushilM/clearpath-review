'use client';

import * as React from 'react';
import { AlertTriangle, Lock, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import {
  DISMISS_RATIONALE_CODE_VALUES,
  DISMISS_RATIONALE_LABELS,
  SEVERITY_LABELS,
  type DismissRationaleCode,
} from '@/lib/domain/enums';
import {
  getOverrideFrictionPolicy,
  isNonWaivableRule,
  validateFindingDismissal,
} from '@/lib/domain/state-machine';
import type { FindingDTO } from '@/lib/domain/types';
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
  FieldLabel,
  Select,
  StatusDot,
  Textarea,
  getSeverityDotTone,
} from '@/components/ui';
import { useWorkspace } from '@/components/shell';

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
      toast.warning('Override requirements not met', {
        description: validation.reason,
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
        toast.error('Could not dismiss finding', {
          description: data.error || `Server returned HTTP ${res.status}`,
        });
        return;
      }

      toast.success(`Finding ${finding.ruleId} overridden`, {
        description: `${DISMISS_RATIONALE_LABELS[rationaleCode]} logged to the immutable audit trail.`,
      });
      await onDismissed();
      onClose();
    } catch (err) {
      toast.error('Dismissal request failed', {
        description:
          err instanceof Error ? err.message : 'Unable to reach server.',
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
          <div className="flex items-center gap-2.5 mb-1 text-xs text-ink-tertiary">
            <StatusDot
              tone={getSeverityDotTone(finding.severity)}
              label={SEVERITY_LABELS[finding.severity]}
              emphasis="semantic"
            />
            <span className="tabular-nums">{finding.ruleId}</span>
            {nonWaivable && (
              <span className="text-danger-text font-medium">
                · Non-waivable hard-stop
              </span>
            )}
          </div>
          <DialogTitle>Dismiss or override finding</DialogTitle>
          <DialogDescription>{finding.title}</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {/* Statutory Citation & Policy Requirement */}
          <div className="rounded-lg border border-line bg-canvas p-3.5 space-y-1.5">
            <div className="text-xs font-medium text-ink tabular-nums">
              {finding.statutoryCitation}
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              {policy.summary}
            </p>
          </div>

          {/* Non-Waivable Warning */}
          {nonWaivable && (
            <div className="rounded-lg border border-danger-border bg-danger-bg p-3.5 flex items-start gap-2.5 text-xs text-danger-text">
              <ShieldAlert className="h-4 w-4 text-danger shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong className="font-semibold">
                  {finding.ruleId} cannot be risk-accepted.
                </strong>{' '}
                Legal risk acceptance is disabled for this rule. Remediate the
                copy, or document verified false-positive context (at least 40
                characters) as Legal Counsel.
              </div>
            </div>
          )}

          {/* Role Gate Enforcement */}
          {!roleAllowed && (
            <div className="rounded-lg border border-warning-border bg-warning-bg p-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 text-xs text-warning-text min-w-0 flex-1">
                <Lock className="h-4 w-4 text-warning shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-medium">
                    {requiresLegalOnly
                      ? 'Legal Counsel authority required.'
                      : 'Compliance or Legal authority required.'}
                  </span>{' '}
                  Currently acting as {personaProfile.fullLabel} ({actorName}).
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
                    { stayOnCurrentPage: true },
                  )
                }
              >
                Switch to {requiresLegalOnly ? 'Legal Counsel' : 'Compliance'}
              </Button>
            </div>
          )}

          {/* Rationale Code Selector */}
          <div>
            <FieldLabel htmlFor="override-rationale-code" required>
              Override rationale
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
                    {forbidden ? ' (Not permitted — non-waivable)' : ''}
                  </option>
                );
              })}
            </Select>
          </div>

          {/* Written Justification Note */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <FieldLabel
                htmlFor="override-rationale-note"
                required={minLen > 0}
                className="mb-0"
              >
                Written justification
              </FieldLabel>
              <span
                className={cn(
                  'text-xs tabular-nums',
                  noteMet ? 'text-success-text font-medium' : 'text-ink-tertiary',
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
                  ? 'Provide detailed factual verification (at least 40 characters) explaining why this trigger is a verified false positive...'
                  : 'Document exact statutory basis or adjacent disclosure context for examiner records...'
              }
            />
            {!validation.valid && roleAllowed && trimmedLen > 0 && (
              <p className="mt-1.5 text-xs text-danger-text flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" />
                <span>{validation.reason}</span>
              </p>
            )}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={submitting}
            disabled={!validation.valid}
            onClick={() => void handleSubmit()}
          >
            Record override
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
