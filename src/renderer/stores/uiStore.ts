/**
 * UI store (spec §2: one UI store): selection, timeline view, dialogs, toasts, clipboard.
 * Nothing here is part of the project file.
 */
import { create } from 'zustand';
import type { Clip, ID } from '@shared/types/project';
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/types/settings';

export type DialogState =
  | { kind: 'none' }
  | { kind: 'newProject' }
  | { kind: 'projectSettings' }
  | { kind: 'export' }
  | { kind: 'about' }
  | { kind: 'shortcuts' }
  | { kind: 'unsaved'; resolve: (choice: 'save' | 'discard' | 'cancel') => void };

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'warning';
  message: string;
  action?: { label: string; run: () => void };
  /** ms; 0 = sticky. */
  timeout: number;
}

/** Clips copied to the clipboard with the track index they came from. */
export interface ClipboardEntry {
  trackIndex: number;
  clip: Clip;
}

export type TimelineTool = 'select' | 'razor';

interface UiState {
  settings: AppSettings;
  dialog: DialogState;
  toasts: Toast[];
  showJobs: boolean;

  /** Selected clip ids in the active sequence. */
  selectedClipIds: ID[];
  /** Selected media ids in the library. */
  selectedMediaIds: ID[];
  /** Clip shown in the inspector (last clicked). */
  inspectedClipId: ID | null;
  clipboard: ClipboardEntry[];

  /** Timeline horizontal zoom, pixels per second. */
  pxPerSecond: number;
  /** Timeline scroll offsets, px. */
  scrollX: number;
  scrollY: number;
  tool: TimelineTool;
  /** Time of the current snap indicator line, or null. */
  snapIndicator: number | null;
}

let toastId = 1;

export const useUiStore = create<UiState>(() => ({
  settings: DEFAULT_SETTINGS,
  dialog: { kind: 'none' },
  toasts: [],
  showJobs: false,
  selectedClipIds: [],
  selectedMediaIds: [],
  inspectedClipId: null,
  clipboard: [],
  pxPerSecond: 60,
  scrollX: 0,
  scrollY: 0,
  tool: 'select',
  snapIndicator: null,
}));

export const ui = {
  set: useUiStore.setState,
  get: useUiStore.getState,

  openDialog(dialog: DialogState): void {
    useUiStore.setState({ dialog });
  },
  closeDialog(): void {
    useUiStore.setState({ dialog: { kind: 'none' } });
  },

  toast(
    message: string,
    kind: Toast['kind'] = 'info',
    opts: Partial<Pick<Toast, 'action' | 'timeout'>> = {},
  ): void {
    const toast: Toast = {
      id: toastId++,
      kind,
      message,
      action: opts.action,
      timeout: opts.timeout ?? (kind === 'error' ? 8000 : 4000),
    };
    useUiStore.setState((s) => ({ toasts: [...s.toasts.slice(-4), toast] }));
    if (toast.timeout > 0) setTimeout(() => ui.dismissToast(toast.id), toast.timeout);
  },
  dismissToast(id: number): void {
    useUiStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  async updateSettings(patch: Partial<AppSettings>): Promise<void> {
    useUiStore.setState((s) => ({ settings: { ...s.settings, ...patch } }));
    try {
      const saved = await window.api.app.setSettings(patch);
      useUiStore.setState({ settings: saved });
    } catch (err) {
      console.error('settings save failed', err);
    }
  },

  selectClips(ids: ID[]): void {
    useUiStore.setState({ selectedClipIds: ids, inspectedClipId: ids.at(-1) ?? null });
  },

  resetForProject(): void {
    useUiStore.setState({
      selectedClipIds: [],
      selectedMediaIds: [],
      inspectedClipId: null,
      scrollX: 0,
      scrollY: 0,
      snapIndicator: null,
    });
  },
};

/** Removes Electron's "Error invoking remote method 'x': Error: " prefix for user messages. */
export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/, '');
}
