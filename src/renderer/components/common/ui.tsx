/**
 * Small shared UI primitives on top of Radix (spec §2: Radix for dialogs, menus, tooltips).
 */
import { Dialog as RDialog, Tooltip as RTooltip } from 'radix-ui';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg hover:brightness-110 font-medium',
  secondary: 'bg-surface-2 text-fg border border-border hover:bg-[#2b2d33]',
  ghost: 'text-fg hover:bg-surface-2',
  danger: 'bg-danger text-white hover:brightness-110',
};

export function Button({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      className={`inline-flex h-8 items-center justify-center gap-1.5 rounded px-3 text-[13px] transition disabled:cursor-not-allowed disabled:opacity-40 ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

/** Icon-only button: always has an aria-label (spec §9.5) and a tooltip with the shortcut (UI-07). */
export function IconButton({
  label,
  shortcut,
  active,
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; shortcut?: string; active?: boolean }) {
  return (
    <Tooltip content={shortcut ? `${label} (${shortcut})` : label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        className={`inline-flex h-7 min-w-7 items-center justify-center rounded px-1 text-[12px] transition hover:bg-surface-2 disabled:opacity-40 ${
          active ? 'bg-surface-2 text-accent' : 'text-fg'
        } ${className}`}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}

export function Tooltip({ content, children }: { content: ReactNode; children: ReactNode }) {
  return (
    <RTooltip.Root delayDuration={500}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side="bottom"
          sideOffset={4}
          className="z-50 rounded border border-border bg-surface-2 px-2 py-1 text-[11px] text-fg shadow-lg"
        >
          {content}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  width = 480,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  testId?: string;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <RDialog.Content
          data-testid={testId}
          aria-describedby={undefined}
          style={{ width }}
          className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border border-border bg-surface p-5 shadow-2xl"
        >
          <RDialog.Title className="mb-4 text-[15px] font-semibold">{title}</RDialog.Title>
          {children}
          {footer && <div className="mt-5 flex justify-end gap-2">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="mb-3 grid grid-cols-[120px_1fr] items-center gap-3">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  'h-8 w-full rounded border border-border bg-app px-2 text-[13px] text-fg outline-none focus:border-accent';
