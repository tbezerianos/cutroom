import { useRef } from 'react';

/**
 * Draggable splitter (UI-02). Reports the pointer delta since drag start; the parent clamps
 * and persists the size on release. Keyboard: arrow keys move it by 16 px.
 */
export function Splitter({
  orientation,
  onDrag,
  onEnd,
  label,
}: {
  orientation: 'vertical' | 'horizontal';
  onDrag: (delta: number) => void;
  onEnd: () => void;
  label: string;
}) {
  const start = useRef<number | null>(null);
  const vertical = orientation === 'vertical'; // vertical bar → resizes widths

  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={label}
      tabIndex={0}
      className={`group relative z-10 shrink-0 bg-app outline-none ${
        vertical ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize'
      }`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = vertical ? e.clientX : e.clientY;
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        onDrag((vertical ? e.clientX : e.clientY) - start.current);
      }}
      onPointerUp={() => {
        if (start.current === null) return;
        start.current = null;
        onEnd();
      }}
      onKeyDown={(e) => {
        const step =
          e.key === 'ArrowLeft' || e.key === 'ArrowUp'
            ? -16
            : e.key === 'ArrowRight' || e.key === 'ArrowDown'
              ? 16
              : 0;
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        onDrag(step);
        onEnd();
      }}
    >
      <div
        className={`absolute bg-accent opacity-0 transition group-hover:opacity-60 group-focus-visible:opacity-100 ${
          vertical ? 'inset-y-0 left-0 w-1' : 'inset-x-0 top-0 h-1'
        }`}
      />
    </div>
  );
}

export function Panel({
  title,
  children,
  actions,
  testId,
}: {
  title: string;
  children: React.ReactNode;
  actions?: React.ReactNode;
  testId?: string;
}) {
  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col bg-surface"
      data-testid={testId}
      aria-label={title}
    >
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h2>
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </header>
      <div className="relative min-h-0 flex-1">{children}</div>
    </section>
  );
}
