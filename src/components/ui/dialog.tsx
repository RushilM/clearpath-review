'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// Centered Modal Dialog (Radix UI Dialog)
// ============================================================================

export type DialogProps = React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Root
>;

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(function DialogOverlay({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Overlay
      ref={ref}
      className={cn(
        'fixed inset-0 z-50 bg-ink/30 backdrop-blur-[1px] cp-overlay-animate no-print',
        className,
      )}
      {...props}
    />
  );
});

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

const DIALOG_SIZE_CLASSES: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-xl',
  xl: 'max-w-3xl',
  '2xl': 'max-w-4xl',
};

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: DialogSize;
  position?: 'center' | 'top';
  showCloseButton?: boolean;
  closeOnBackdropClick?: boolean;
}

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(function DialogContent(
  {
    className,
    size = 'md',
    position = 'center',
    showCloseButton = true,
    closeOnBackdropClick = true,
    onPointerDownOutside,
    children,
    ...props
  },
  ref,
) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <div
        className={cn(
          'fixed inset-0 z-50 flex justify-center p-4 pointer-events-none no-print',
          position === 'top' ? 'items-start pt-[12vh]' : 'items-center',
        )}
      >
        <DialogPrimitive.Content
          ref={ref}
          onPointerDownOutside={(event) => {
            if (!closeOnBackdropClick) {
              event.preventDefault();
            }
            onPointerDownOutside?.(event);
          }}
          className={cn(
            'pointer-events-auto relative w-full bg-surface border border-line rounded-[10px] shadow-modal',
            'flex flex-col max-h-[86vh] overflow-hidden focus:outline-none cp-dialog-animate',
            DIALOG_SIZE_CLASSES[size],
            className,
          )}
          {...props}
        >
          {showCloseButton && (
            <DialogPrimitive.Close
              aria-label="Close dialog"
              className="absolute top-3.5 right-3.5 h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          )}
          {children}
        </DialogPrimitive.Content>
      </div>
    </DialogPortal>
  );
});

export function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'px-5 py-4 border-b border-line-subtle pr-12 space-y-1 shrink-0',
        className,
      )}
      {...props}
    />
  );
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function DialogTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn(
        'text-[15px] font-semibold tracking-[-0.015em] text-ink leading-snug',
        className,
      )}
      {...props}
    />
  );
});

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function DialogDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('text-xs text-ink-tertiary leading-relaxed', className)}
      {...props}
    />
  );
});

export function DialogBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('px-5 py-4 overflow-y-auto flex-1', className)}
      {...props}
    />
  );
}

export function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'px-5 py-3 border-t border-line-subtle bg-canvas flex items-center justify-end gap-2 shrink-0',
        className,
      )}
      {...props}
    />
  );
}

// ============================================================================
// Right-Edge Slide-Over Sheet (Radix UI Dialog)
// ============================================================================

export type SheetProps = DialogProps;
export type SheetWidth = 'sm' | 'md' | 'lg' | 'xl';

const SHEET_WIDTH_CLASSES: Record<SheetWidth, string> = {
  sm: 'w-[380px]',
  md: 'w-[460px]',
  lg: 'w-[560px]',
  xl: 'w-[760px]',
};

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  width?: SheetWidth;
  showCloseButton?: boolean;
  closeOnBackdropClick?: boolean;
}

export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  SheetContentProps
>(function SheetContent(
  {
    className,
    width = 'sm',
    showCloseButton = true,
    closeOnBackdropClick = true,
    onPointerDownOutside,
    children,
    ...props
  },
  ref,
) {
  return (
    <DialogPortal>
      <DialogOverlay className="bg-ink/20 backdrop-blur-none" />
      <DialogPrimitive.Content
        ref={ref}
        onPointerDownOutside={(event) => {
          if (!closeOnBackdropClick) {
            event.preventDefault();
          }
          onPointerDownOutside?.(event);
        }}
        className={cn(
          'fixed inset-y-0 right-0 z-50 h-full max-w-[100vw] box-border overflow-hidden',
          'bg-surface border-l border-line shadow-sheet flex flex-col focus:outline-none cp-sheet-animate no-print',
          SHEET_WIDTH_CLASSES[width],
          className,
        )}
        {...props}
      >
        {showCloseButton && (
          <DialogPrimitive.Close
            aria-label="Close panel"
            className="absolute top-3 right-3.5 z-10 h-7 w-7 rounded-md inline-flex items-center justify-center text-ink-tertiary hover:text-ink hover:bg-surface-hover transition-colors duration-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </DialogPrimitive.Close>
        )}
        {children}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});

export function SheetHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'px-5 py-3.5 border-b border-line-subtle pr-12 space-y-0.5 shrink-0 min-w-0',
        className,
      )}
      {...props}
    />
  );
}

export const SheetTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(function SheetTitle({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Title
      ref={ref}
      className={cn(
        'text-[15px] font-semibold tracking-[-0.015em] text-ink leading-snug',
        className,
      )}
      {...props}
    />
  );
});

export const SheetDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(function SheetDescription({ className, ...props }, ref) {
  return (
    <DialogPrimitive.Description
      ref={ref}
      className={cn('text-xs text-ink-tertiary leading-relaxed', className)}
      {...props}
    />
  );
});

export function SheetBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('px-5 py-4 overflow-y-auto overflow-x-hidden flex-1 min-w-0', className)}
      {...props}
    />
  );
}

export function SheetFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'px-5 py-3 border-t border-line-subtle bg-canvas flex items-center justify-end gap-2 shrink-0 min-w-0',
        className,
      )}
      {...props}
    />
  );
}
