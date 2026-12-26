'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export type TabsVariant = 'underline' | 'pill';

interface TabsContextValue {
  value: string;
  setValue: (next: string) => void;
  variant: TabsVariant;
  baseId: string;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);

function useTabsContext(): TabsContextValue {
  const ctx = React.useContext(TabsContext);
  if (!ctx) {
    throw new Error('Tabs subcomponents must be rendered inside <Tabs>.');
  }
  return ctx;
}

export interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  variant?: TabsVariant;
}

export function Tabs({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  variant = 'underline',
  className,
  children,
  ...props
}: TabsProps) {
  const [uncontrolledValue, setUncontrolledValue] =
    React.useState(defaultValue);
  const baseId = React.useId();

  const isControlled = controlledValue !== undefined;
  const activeValue = isControlled ? controlledValue : uncontrolledValue;

  const setValue = React.useCallback(
    (next: string) => {
      if (!isControlled) {
        setUncontrolledValue(next);
      }
      onValueChange?.(next);
    },
    [isControlled, onValueChange],
  );

  const ctxValue = React.useMemo<TabsContextValue>(
    () => ({ value: activeValue, setValue, variant, baseId }),
    [activeValue, setValue, variant, baseId],
  );

  return (
    <TabsContext.Provider value={ctxValue}>
      <div className={cn('w-full', className)} {...props}>
        {children}
      </div>
    </TabsContext.Provider>
  );
}

export interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: TabsVariant;
}

export function TabsList({
  className,
  variant: overrideVariant,
  children,
  ...props
}: TabsListProps) {
  const ctx = useTabsContext();
  const variant = overrideVariant ?? ctx.variant;

  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center',
        variant === 'underline'
          ? 'border-b border-[#E2E8F0] gap-4 w-full'
          : 'bg-[#F1F5F9] p-0.5 rounded-md border border-[#E2E8F0] gap-0.5',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface TabsTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string;
  badge?: React.ReactNode;
}

export function TabsTrigger({
  value,
  badge,
  className,
  children,
  disabled,
  ...props
}: TabsTriggerProps) {
  const { value: activeValue, setValue, variant, baseId } = useTabsContext();
  const isActive = activeValue === value;

  return (
    <button
      type="button"
      role="tab"
      id={`${baseId}-tab-${value}`}
      aria-selected={isActive}
      aria-controls={`${baseId}-panel-${value}`}
      disabled={disabled}
      onClick={() => setValue(value)}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer select-none',
        'disabled:opacity-50 disabled:pointer-events-none',
        variant === 'underline'
          ? cn(
              'pb-2.5 pt-1 text-[13px] font-medium border-b-2 -mb-px',
              isActive
                ? 'border-[#0F172A] text-[#0F172A]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A] hover:border-[#CBD5E1]',
            )
          : cn(
              'px-2.5 py-1 text-xs font-medium rounded-[5px]',
              isActive
                ? 'bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                : 'text-[#64748B] hover:text-[#0F172A]',
            ),
        className,
      )}
      {...props}
    >
      {children}
      {badge !== undefined && badge !== null && (
        <span
          className={cn(
            'inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10.5px] font-mono rounded-full tabular-nums',
            isActive
              ? 'bg-[#0F172A] text-white'
              : 'bg-[#E2E8F0]/80 text-[#475569]',
          )}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

export interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
}

export function TabsContent({
  value,
  className,
  children,
  ...props
}: TabsContentProps) {
  const { value: activeValue, baseId } = useTabsContext();
  if (activeValue !== value) return null;

  return (
    <div
      role="tabpanel"
      id={`${baseId}-panel-${value}`}
      aria-labelledby={`${baseId}-tab-${value}`}
      className={cn('focus-visible:outline-none', className)}
      {...props}
    >
      {children}
    </div>
  );
}
