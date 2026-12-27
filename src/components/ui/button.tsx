'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'destructive'
  | 'success';

export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-surface border border-primary hover:bg-primary-hover active:bg-primary',
  secondary:
    'bg-surface-subtle text-ink border border-line hover:bg-surface-active hover:border-line-strong',
  outline:
    'bg-surface text-ink border border-line hover:bg-surface-hover hover:border-line-strong',
  ghost:
    'bg-transparent text-ink-secondary border border-transparent hover:bg-surface-hover hover:text-ink',
  danger:
    'bg-danger text-surface border border-danger hover:bg-danger-text active:bg-danger-text',
  destructive:
    'bg-danger text-surface border border-danger hover:bg-danger-text active:bg-danger-text',
  success:
    'bg-primary text-surface border border-primary hover:bg-primary-hover active:bg-primary',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-xs gap-1 rounded-md',
  sm: 'h-8 px-2.5 text-[12.5px] gap-1.5 rounded-md',
  md: 'h-8 px-3 text-[13px] gap-1.5 rounded-md',
  lg: 'h-9 px-3.5 text-[13.5px] gap-2 rounded-md',
  icon: 'h-8 w-8 p-0 rounded-md',
  'icon-sm': 'h-7 w-7 p-0 rounded-md',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      className,
      variant = 'outline',
      size = 'md',
      loading = false,
      disabled,
      type = 'button',
      children,
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={cn(
          'inline-flex items-center justify-center font-medium whitespace-nowrap transition-colors duration-100 ease-out select-none cursor-pointer',
          'disabled:opacity-50 disabled:pointer-events-none',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className,
        )}
        {...props}
      >
        {loading && (
          <Loader2
            className="h-3.5 w-3.5 animate-spin shrink-0"
            aria-hidden="true"
          />
        )}
        {children}
      </button>
    );
  },
);
