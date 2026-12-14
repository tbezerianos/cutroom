import { app, BrowserWindow } from 'electron';
import { initLogging, log } from './logging';
import { createMainWindow } from './windows';
import { registerMediaProtocol, registerMediaSchemePrivileges } from './protocol';
import { PathRegistry } from './services/PathRegistry';
import { resolveBinaryPaths } from './media/binaries';
import { registerAppIpc } from './ipc/app';
import { registerMediaIpc } from './ipc/media';

app.setName('Cutroom');
initLogging();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerMediaSchemePrivileges();

  const pathRegistry = new PathRegistry();
  const binaries = resolveBinaryPaths({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
  });

  // Test hook for E2E only: lets Playwright allow-list a fixture file for the media protocol.
  if (process.env['CUTROOM_E2E'] === '1') {
    (globalThis as Record<string, unknown>)['__cutroomTest'] = {
      allowFile: (p: string) => pathRegistry.allowFile(p),
    };
  }

  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  void app.whenReady().then(() => {
    pathRegistry.allowDirectory(app.getPath('userData')); // cache, autosave
    registerMediaProtocol(pathRegistry);
    registerAppIpc();
    registerMediaIpc(binaries);
    log.info(`ffmpeg: ${binaries.ffmpeg}`);

    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
