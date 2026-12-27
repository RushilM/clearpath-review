import * as React from 'react';
import type { AssetStatus, Severity } from '@/lib/domain/enums';
import { cn } from '@/lib/utils';

export type StatusDotTone =
  | 'danger'
  | 'warning'
  | 'success'
  | 'info'
  | 'neutral';

export interface StatusDotProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: StatusDotTone;
  label?: React.ReactNode;
  emphasis?: 'default' | 'semantic' | 'muted';
  dotClassName?: string;
}

const DOT_TONE_CLASSES: Record<StatusDotTone, string> = {
  danger: 'bg-danger',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
  neutral: 'bg-ink-muted',
};

const SEMANTIC_TEXT_CLASSES: Record<StatusDotTone, string> = {
  danger: 'text-danger-text',
  warning: 'text-warning-text',
  success: 'text-success-text',
  info: 'text-info-text',
  neutral: 'text-ink-tertiary',
};

export function StatusDot({
  tone = 'neutral',
  label,
  emphasis = 'default',
  className,
  dotClassName,
  ...props
}: StatusDotProps) {
  const dot = (
    <span
      className={cn(
        'inline-block h-1.5 w-1.5 rounded-full shrink-0',
        DOT_TONE_CLASSES[tone],
        dotClassName,
      )}
      aria-hidden="true"
    />
  );

  if (label === undefined || label === null) {
    return (
      <span
        className={cn('inline-flex items-center justify-center', className)}
        {...props}
      >
        {dot}
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap',
        emphasis === 'semantic'
          ? SEMANTIC_TEXT_CLASSES[tone]
          : emphasis === 'muted'
            ? 'text-ink-tertiary'
            : 'text-ink-secondary',
        className,
      )}
      {...props}
    >
      {dot}
      <span>{label}</span>
    </span>
  );
}

export function getSeverityDotTone(severity: Severity): StatusDotTone {
  switch (severity) {
    case 'CRITICAL':
      return 'danger';
    case 'HIGH':
      return 'warning';
    case 'MEDIUM':
      return 'info';
    case 'ADVISORY':
    default:
      return 'neutral';
  }
}

export function getAssetStatusDotTone(status: AssetStatus): StatusDotTone {
  switch (status) {
    case 'APPROVED':
      return 'success';
    case 'STALE_RATE_DRIFT':
    case 'EXPIRED':
    case 'REJECTED':
    case 'ESCALATED_LEGAL':
      return 'danger';
    case 'CHANGES_REQUESTED':
    case 'EXPIRING_SOON':
      return 'warning';
    case 'IN_REVIEW':
      return 'info';
    case 'DRAFT':
    default:
      return 'neutral';
  }
}
