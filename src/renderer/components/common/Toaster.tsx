import { ui, useUiStore } from '../../stores/uiStore';

const colors = {
  info: 'border-border',
  success: 'border-success/60',
  warning: 'border-accent/60',
  error: 'border-danger/70',
};

/** Non-blocking notifications (UI-08). */
export function Toaster() {
  const toasts = useUiStore((s) => s.toasts);
  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[360px] flex-col gap-2"
      role="status"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          data-testid={`toast-${t.kind}`}
          className={`pointer-events-auto flex items-start gap-3 rounded-md border bg-surface-2 px-3 py-2 shadow-xl ${colors[t.kind]}`}
        >
          <p className="flex-1 py-1 text-[12px] leading-snug">{t.message}</p>
          {t.action && (
            <button
              type="button"
              className="shrink-0 rounded px-2 py-1 text-[12px] text-accent hover:bg-surface"
              onClick={() => {
                t.action?.run();
                ui.dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            className="shrink-0 px-1 py-1 text-muted hover:text-fg"
            onClick={() => ui.dismissToast(t.id)}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
