'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export type SwitchTone =
  | 'primary'
  | 'slate'
  | 'emerald'
  | 'success'
  | 'amber'
  | 'warning'
  | 'blue'
  | 'info'
  | 'danger';

export interface SwitchProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    'onChange' | 'role'
  > {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  size?: 'sm' | 'md';
  tone?: SwitchTone;
  label?: string;
}

const ACTIVE_BG: Record<SwitchTone, string> = {
  primary: 'bg-primary',
  slate: 'bg-primary',
  emerald: 'bg-success',
  success: 'bg-success',
  amber: 'bg-warning',
  warning: 'bg-warning',
  blue: 'bg-focus',
  info: 'bg-focus',
  danger: 'bg-danger',
};

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  function Switch(
    {
      checked,
      onCheckedChange,
      size = 'md',
      tone = 'primary',
      label,
      disabled,
      className,
      id,
      ...props
    },
    ref,
  ) {
    const autoId = React.useId();
    const controlId = id ?? autoId;

    const trackClasses = size === 'sm' ? 'h-4 w-7 p-0.5' : 'h-5 w-9 p-0.5';
    const thumbClasses =
      size === 'sm'
        ? cn('h-3 w-3', checked ? 'translate-x-3' : 'translate-x-0')
        : cn('h-4 w-4', checked ? 'translate-x-4' : 'translate-x-0');

    const button = (
      <button
        ref={ref}
        id={controlId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onCheckedChange(!checked);
        }}
        className={cn(
          'relative inline-flex shrink-0 items-center rounded-full transition-colors duration-100 ease-out cursor-pointer',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          trackClasses,
          checked ? ACTIVE_BG[tone] : 'bg-line-strong',
          className,
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none block rounded-full bg-surface transition-transform duration-100 ease-out',
            thumbClasses,
          )}
        />
      </button>
    );

    if (!label) return button;

    return (
      <div className="inline-flex items-center gap-2">
        {button}
        <label
          htmlFor={controlId}
          className={cn(
            'text-xs font-medium text-ink-secondary select-none',
            disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
          )}
        >
          {label}
        </label>
      </div>
    );
  },
);
