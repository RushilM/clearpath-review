'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type ToastVariant = 'default' | 'success' | 'warning' | 'error' | 'info';

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (input: ToastInput) => string;
  dismiss: (id: string) => void;
  dismissAll: () => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a <ToastProvider>.');
  }
  return ctx;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    container: string;
    icon: React.ComponentType<{ className?: string }>;
    iconClass: string;
  }
> = {
  default: {
    container: 'bg-white border-[#E2E8F0] text-[#0F172A]',
    icon: Info,
    iconClass: 'text-[#475569]',
  },
  info: {
    container: 'bg-white border-[#BFDBFE] text-[#0F172A]',
    icon: Info,
    iconClass: 'text-[#2563EB]',
  },
  success: {
    container: 'bg-white border-[#A7F3D0] text-[#0F172A]',
    icon: CheckCircle2,
    iconClass: 'text-[#059669]',
  },
  warning: {
    container: 'bg-white border-[#FDE68A] text-[#0F172A]',
    icon: AlertTriangle,
    iconClass: 'text-[#D97706]',
  },
  error: {
    container: 'bg-white border-[#FECACA] text-[#0F172A]',
    icon: XCircle,
    iconClass: 'text-[#DC2626]',
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const timersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const dismiss = React.useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const dismissAll = React.useCallback(() => {
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const toast = React.useCallback(
    (input: ToastInput): string => {
      const id = `cp-toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const variant: ToastVariant = input.variant ?? 'default';
      const durationMs = input.durationMs ?? (variant === 'error' ? 6000 : 4200);

      setToasts((prev) => [...prev.slice(-3), { ...input, id, variant }]);

      if (durationMs > 0) {
        const timer = setTimeout(() => {
          dismiss(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismiss],
  );

  React.useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const value = React.useMemo<ToastContextValue>(
    () => ({ toast, dismiss, dismissAll }),
    [toast, dismiss, dismissAll],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Anchored bottom-left so it never overlaps bottom-right EvaluatorTourPill or top-right LlmStatusPopover */}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none no-print"
      >
        {toasts.map((item) => {
          const style = VARIANT_STYLES[item.variant];
          const Icon = style.icon;
          return (
            <div
              key={item.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 p-3 rounded-lg border',
                'shadow-[0_10px_30px_rgba(15,23,42,0.12)] transition-all',
                style.container,
              )}
            >
              <Icon
                className={cn('h-4 w-4 shrink-0 mt-0.5', style.iconClass)}
              />
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium leading-snug text-[#0F172A]">
                  {item.title}
                </p>
                {item.description && (
                  <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                    {item.description}
                  </p>
                )}
                {item.action && (
                  <button
                    type="button"
                    onClick={() => {
                      item.action?.onClick();
                      dismiss(item.id);
                    }}
                    className="mt-1.5 text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    {item.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label="Dismiss notification"
                className="h-5 w-5 rounded inline-flex items-center justify-center text-[#94A3B8] hover:text-[#0F172A] hover:bg-[#F1F5F9] shrink-0 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
