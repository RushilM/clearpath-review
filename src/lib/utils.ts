import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// ============================================================================
// ClearPath Review — Shared UI & Formatting Utilities
// ============================================================================

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatRelativeTime(
  isoDate: string | Date | null | undefined,
  now: Date = new Date(),
): string {
  if (!isoDate) return '—';
  const target = isoDate instanceof Date ? isoDate : new Date(isoDate);
  if (Number.isNaN(target.getTime())) return '—';

  const diffMs = target.getTime() - now.getTime();
  const absMs = Math.abs(diffMs);
  const isFuture = diffMs > 0;

  const mins = Math.round(absMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return isFuture ? `in ${mins}m` : `${mins}m ago`;

  const hours = absMs / 3_600_000;
  if (hours < 24) {
    const rounded = hours < 10 ? Number(hours.toFixed(1)) : Math.round(hours);
    return isFuture ? `in ${rounded}h` : `${rounded}h ago`;
  }

  const days = Math.round(hours / 24);
  if (days < 60) return isFuture ? `in ${days}d` : `${days}d ago`;

  const months = Math.round(days / 30);
  return isFuture ? `in ${months}mo` : `${months}mo ago`;
}

export interface SlaCountdownDisplay {
  label: string;
  isBreached: boolean;
  isUrgent: boolean;
  isPaused: boolean;
  hoursRemaining: number | null;
}

export function formatSlaCountdown(
  slaDueAt: string | null | undefined,
  options?: {
    pausedAt?: string | null;
    now?: Date;
  },
): SlaCountdownDisplay {
  if (!slaDueAt) {
    return {
      label: '—',
      isBreached: false,
      isUrgent: false,
      isPaused: false,
      hoursRemaining: null,
    };
  }

  if (options?.pausedAt) {
    return {
      label: 'PAUSED',
      isBreached: false,
      isUrgent: false,
      isPaused: true,
      hoursRemaining: null,
    };
  }

  const due = new Date(slaDueAt);
  if (Number.isNaN(due.getTime())) {
    return {
      label: '—',
      isBreached: false,
      isUrgent: false,
      isPaused: false,
      hoursRemaining: null,
    };
  }

  const now = options?.now ?? new Date();
  const diffHours = (due.getTime() - now.getTime()) / 3_600_000;

  if (diffHours < 0) {
    const overdue = Math.abs(diffHours);
    const formatted =
      overdue < 10 ? overdue.toFixed(1) : String(Math.round(overdue));
    return {
      label: `-${formatted}h BREACHED`,
      isBreached: true,
      isUrgent: true,
      isPaused: false,
      hoursRemaining: Number(diffHours.toFixed(1)),
    };
  }

  if (diffHours < 1) {
    const mins = Math.max(1, Math.round(diffHours * 60));
    return {
      label: `${mins}m left`,
      isBreached: false,
      isUrgent: true,
      isPaused: false,
      hoursRemaining: Number(diffHours.toFixed(2)),
    };
  }

  const formatted =
    diffHours < 24 ? diffHours.toFixed(1) : String(Math.round(diffHours));
  return {
    label: `${formatted}h left`,
    isBreached: false,
    isUrgent: diffHours <= 4,
    isPaused: false,
    hoursRemaining: Number(diffHours.toFixed(1)),
  };
}

export function formatHoursCompact(hours: number): string {
  if (!Number.isFinite(hours)) return '—';
  if (hours < 1 && hours > 0) {
    return `${Math.max(1, Math.round(hours * 60))}m`;
  }
  const rounded = hours < 10 ? Number(hours.toFixed(1)) : Math.round(hours);
  return `${rounded}h`;
}

export function formatDateShort(
  isoDate: string | Date | null | undefined,
): string {
  if (!isoDate) return '—';
  const d = isoDate instanceof Date ? isoDate : new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatApr(
  value: number | null | undefined,
  decimals = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  if (value === 0) return '0%';
  return `${value.toFixed(decimals)}%`;
}

export function formatAprRange(
  minApr: number | null | undefined,
  maxApr: number | null | undefined,
  decimals = 2,
): string {
  if (minApr !== null && minApr !== undefined && maxApr !== null && maxApr !== undefined) {
    if (minApr === maxApr) {
      return `${formatApr(minApr, decimals)} APR`;
    }
    return `${formatApr(minApr, decimals)}–${formatApr(maxApr, decimals)} APR`;
  }
  if (minApr !== null && minApr !== undefined) {
    return `${formatApr(minApr, decimals)} APR`;
  }
  if (maxApr !== null && maxApr !== undefined) {
    return `${formatApr(maxApr, decimals)} APR`;
  }
  return '—';
}

export function formatCurrency(
  amount: number | null | undefined,
  options?: { decimals?: number },
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '—';
  }
  const decimals = options?.decimals ?? (Number.isInteger(amount) ? 0 : 2);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);
}

export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function shortHash(
  hash: string | null | undefined,
  length = 10,
): string {
  if (!hash) return '—';
  return hash.slice(0, length);
}

export function safeJsonParse<T>(
  raw: string | null | undefined,
  fallback: T,
): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
