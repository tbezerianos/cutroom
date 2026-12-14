import { useEffect } from 'react';
import { Tooltip } from 'radix-ui';
import type { WindowState } from '@shared/types/ipc';
import { runAction } from './actions';
import { useProjectStore } from './stores/projectStore';
import { ui, useUiStore } from './stores/uiStore';
import { useShortcuts } from './shortcuts/useShortcuts';
import { handleCloseRequested, openProject, startAutosave } from './services/projectLifecycle';
import { WelcomeScreen } from './components/welcome/WelcomeScreen';
import { Workspace } from './components/layout/Workspace';
import { Dialogs } from './components/dialogs/Dialogs';
import { Toaster } from './components/common/Toaster';
import { initMediaService } from './services/mediaService';

/** Keeps the native menu (undo labels, enabled items) and the close prompt in sync. */
function useWindowStateSync(): void {
  useEffect(() => {
    let last = '';
    const push = () => {
      const p = useProjectStore.getState();
      const u = useUiStore.getState();
      const state: WindowState = {
        hasProject: p.project !== null,
        dirty: p.dirty,
        undoLabel: p.undoLabel,
        redoLabel: p.redoLabel,
        canPaste: u.clipboard.length > 0,
        hasSelection: u.selectedClipIds.length > 0,
        snapping: u.settings.snapping,
      };
      const key = JSON.stringify(state);
      if (key === last) return;
      last = key;
      void window.api.app.setWindowState(state);
      // PRJ-07: '*' in the title bar when dirty.
      document.title = p.project ? `${p.project.name}${p.dirty ? '*' : ''} — Cutroom` : 'Cutroom';
    };
    push();
    const a = useProjectStore.subscribe(push);
    const b = useUiStore.subscribe(push);
    return () => {
      a();
      b();
    };
  }, []);
}

export function App() {
  const hasProject = useProjectStore((s) => s.project !== null);
  const autosaveEnabled = useUiStore((s) => s.settings.autosaveEnabled);
  const autosaveInterval = useUiStore((s) => s.settings.autosaveIntervalSec);

  useShortcuts();
  useWindowStateSync();

  useEffect(() => {
    void window.api.app.getSettings().then((settings) => ui.set({ settings }));
    void window.api.app.getLaunchFile().then((file) => {
      if (file) void openProject(file);
    });
    const offs = [
      initMediaService(),
      window.api.app.onMenuCommand((cmd) => runAction(cmd)),
      window.api.app.onCloseRequested(() => void handleCloseRequested()),
      window.api.app.onOpenFile((file) => void openProject(file)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  useEffect(() => {
    startAutosave(autosaveInterval, autosaveEnabled);
  }, [autosaveEnabled, autosaveInterval]);

  return (
    <Tooltip.Provider>
      {hasProject ? <Workspace /> : <WelcomeScreen />}
      <Dialogs />
      <Toaster />
    </Tooltip.Provider>
  );
}
