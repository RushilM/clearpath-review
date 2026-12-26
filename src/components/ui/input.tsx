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
          'w-full h-9 px-3 rounded-md bg-white text-[13px] text-[#0F172A] placeholder:text-[#94A3B8]',
          'border transition-colors',
          error
            ? 'border-[#DC2626] focus:border-[#DC2626]'
            : 'border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB]',
          'focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15',
          'disabled:bg-[#F8FAFC] disabled:text-[#94A3B8] disabled:cursor-not-allowed',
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
          'w-full min-h-[84px] px-3 py-2 rounded-md bg-white text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] leading-relaxed',
          'border transition-colors resize-y',
          error
            ? 'border-[#DC2626] focus:border-[#DC2626]'
            : 'border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB]',
          'focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15',
          'disabled:bg-[#F8FAFC] disabled:text-[#94A3B8] disabled:cursor-not-allowed',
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
          'w-full h-9 pl-3 pr-3 rounded-md bg-white text-[13px] text-[#0F172A] cursor-pointer',
          'border transition-colors',
          error
            ? 'border-[#DC2626] focus:border-[#DC2626]'
            : 'border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#2563EB]',
          'focus:outline-none focus:ring-2 focus:ring-[#2563EB]/15',
          'disabled:bg-[#F8FAFC] disabled:text-[#94A3B8] disabled:cursor-not-allowed',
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
        'block text-xs font-medium text-[#334155] mb-1',
        className,
      )}
      {...props}
    >
      {children}
      {required && (
        <span className="text-[#DC2626] ml-0.5" aria-hidden="true">
          *
        </span>
      )}
    </label>
  );
}
