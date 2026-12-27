'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  function Input({ className, error, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          'w-full h-8 px-2.5 rounded-md bg-surface text-[13px] text-ink placeholder:text-ink-muted',
          'border transition-colors duration-100 ease-out',
          error
            ? 'border-danger focus:border-danger focus:ring-2 focus:ring-danger/15'
            : 'border-line hover:border-line-strong focus:border-focus focus:ring-2 focus:ring-focus/15',
          'focus:outline-none',
          'disabled:bg-canvas disabled:text-ink-muted disabled:cursor-not-allowed',
          className,
        )}
        {...props}
      />
    );
  },
);

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ className, error, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        className={cn(
          'w-full min-h-[84px] px-3 py-2 rounded-md bg-surface text-[13px] text-ink placeholder:text-ink-muted leading-relaxed',
          'border transition-colors duration-100 ease-out resize-y',
          error
            ? 'border-danger focus:border-danger focus:ring-2 focus:ring-danger/15'
            : 'border-line hover:border-line-strong focus:border-focus focus:ring-2 focus:ring-focus/15',
          'focus:outline-none',
          'disabled:bg-canvas disabled:text-ink-muted disabled:cursor-not-allowed',
          className,
        )}
        {...props}
      />
    );
  },
);

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  function Select({ className, error, children, ...props }, ref) {
    return (
      <select
        ref={ref}
        className={cn(
          'w-full h-8 pl-2.5 pr-7 rounded-md bg-surface text-[13px] text-ink cursor-pointer',
          'border transition-colors duration-100 ease-out',
          error
            ? 'border-danger focus:border-danger focus:ring-2 focus:ring-danger/15'
            : 'border-line hover:border-line-strong focus:border-focus focus:ring-2 focus:ring-focus/15',
          'focus:outline-none',
          'disabled:bg-canvas disabled:text-ink-muted disabled:cursor-not-allowed',
          className,
        )}
        {...props}
      >
        {children}
      </select>
    );
  },
);

export function FieldLabel({
  className,
  required,
  children,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement> & { required?: boolean }) {
  return (
    <label
      className={cn(
        'block text-xs font-medium text-ink-secondary mb-1.5',
        className,
      )}
      {...props}
    >
      {children}
      {required && (
        <span className="text-danger ml-0.5" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}
