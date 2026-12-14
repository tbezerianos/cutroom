import { app, BrowserWindow, Menu, Notification, shell } from 'electron';
import { z } from 'zod';
import { IPC, type AppInfo, type WindowState } from '@shared/types/ipc';
import { buildMenu } from '../menu';
import { settingsPatchSchema } from '../services/SettingsService';
import type { MainContext } from '../context';
import { handle } from './handle';

const windowStateSchema = z.object({
  hasProject: z.boolean(),
  dirty: z.boolean(),
  undoLabel: z.string().nullable(),
  redoLabel: z.string().nullable(),
  canPaste: z.boolean(),
  hasSelection: z.boolean(),
  snapping: z.boolean(),
});

export const INITIAL_WINDOW_STATE: WindowState = {
  hasProject: false,
  dirty: false,
  undoLabel: null,
  redoLabel: null,
  canPaste: false,
  hasSelection: false,
  snapping: true,
};

/** Mutable state shared with the window close handler. */
export const windowControl = {
  state: { ...INITIAL_WINDOW_STATE },
  forceClose: false,
  launchFile: null as string | null,
};

export function findProjectArg(argv: readonly string[]): string | null {
  return argv.slice(1).find((a) => /\.cutroom$/i.test(a) && !a.startsWith('-')) ?? null;
}

export function refreshMenu(ctx: MainContext): void {
  const win = ctx.getWindow();
  if (!win) return;
  Menu.setApplicationMenu(buildMenu(win, windowControl.state, !app.isPackaged));
}

export function registerAppIpc(ctx: MainContext): void {
  handle(IPC.appGetInfo, z.tuple([]), (): AppInfo => ({
    appName: app.getName(),
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    isPackaged: app.isPackaged,
  }));

  handle(IPC.appGetSettings, z.tuple([]), () => ctx.settings.get());
  handle(IPC.appSetSettings, z.tuple([settingsPatchSchema]), (patch) => ctx.settings.set(patch));

  handle(IPC.appShowItemInFolder, z.tuple([z.string().min(1)]), (path) => {
    shell.showItemInFolder(path);
  });

  handle(IPC.appSetWindowState, z.tuple([windowStateSchema]), (state) => {
    const prev = windowControl.state;
    windowControl.state = state;
    const menuChanged =
      prev.hasProject !== state.hasProject ||
      prev.undoLabel !== state.undoLabel ||
      prev.redoLabel !== state.redoLabel ||
      prev.canPaste !== state.canPaste ||
      prev.hasSelection !== state.hasSelection ||
      prev.snapping !== state.snapping;
    if (menuChanged) refreshMenu(ctx);
  });

  handle(IPC.appConfirmClose, z.tuple([]), () => {
    windowControl.forceClose = true;
    ctx.getWindow()?.close();
  });

  handle(IPC.appGetLaunchFile, z.tuple([]), () => {
    const file = windowControl.launchFile;
    windowControl.launchFile = null;
    return file;
  });

  handle(IPC.appGetCacheInfo, z.tuple([]), async () => ({
    path: ctx.cache.root,
    bytes: await ctx.cache.size(),
  }));
  handle(IPC.appClearCache, z.tuple([]), async () => {
    await ctx.cache.clear();
    return { path: ctx.cache.root, bytes: await ctx.cache.size() };
  });

  handle(IPC.appNotify, z.tuple([z.string().max(200), z.string().max(500)]), (title, body) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body });
    n.on('click', () => ctx.getWindow()?.focus());
    n.show();
  });

  handle(IPC.appToggleFullScreen, z.tuple([]), () => {
    const win = ctx.getWindow() ?? BrowserWindow.getFocusedWindow();
    win?.setFullScreen(!win.isFullScreen());
  });
}
