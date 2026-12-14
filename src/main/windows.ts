import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, shell } from 'electron';
import { IPC } from '@shared/types/ipc';

const MIN_WIDTH = 1280; // spec UI-10
const MIN_HEIGHT = 720;

const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
const rendererHtml = join(import.meta.dirname, '../renderer/index.html');

/** True for URLs that belong to our own renderer (dev server or bundled file). */
export function isTrustedRendererUrl(url: string): boolean {
  if (devServerUrl && url.startsWith(devServerUrl)) return true;
  return url === pathToFileURL(rendererHtml).href || url.startsWith(pathToFileURL(rendererHtml).href + '#');
}

export interface MainWindowOptions {
  /** True when closing must first go through the renderer's unsaved-changes prompt. */
  shouldConfirmClose(): boolean;
}

export function createMainWindow(opts: MainWindowOptions): BrowserWindow {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    backgroundColor: '#111214',
    title: 'Cutroom',
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      // Security defaults (spec §9.4) — do not change.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => win.show());

  // PRJ-07: with unsaved changes, let the renderer ask Save / Don't Save / Cancel; it calls
  // app.confirmClose() to really close.
  win.on('close', (event) => {
    if (opts.shouldConfirmClose()) {
      event.preventDefault();
      win.webContents.send(IPC.evCloseRequested);
    }
  });

  // No in-app navigation away from our renderer, and no new windows.
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url)) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(rendererHtml);
  }
  return win;
}
