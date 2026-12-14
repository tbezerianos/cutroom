import { cpus, tmpdir } from 'node:os';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import { IPC } from '@shared/types/ipc';
import { initLogging, log } from './logging';
import { createMainWindow } from './windows';
import { registerMediaProtocol, registerMediaSchemePrivileges } from './protocol';
import { PathRegistry } from './services/PathRegistry';
import { SettingsService } from './services/SettingsService';
import { AutosaveService } from './services/AutosaveService';
import { CacheService } from './services/CacheService';
import { JobQueue } from './jobs/JobQueue';
import { resolveBinaryPaths } from './media/binaries';
import { findProjectArg, refreshMenu, registerAppIpc, windowControl } from './ipc/app';
import { registerProjectIpc } from './ipc/project';
import { registerMediaIpc } from './ipc/media';
import { registerJobsIpc } from './ipc/jobs';
import { registerExportIpc } from './ipc/export';
import type { MainContext } from './context';
import { queueDialogResult } from './dialogs';

// E2E isolation: tests point userData at a temp folder (settings, autosave, cache, logs).
const userDataOverride = process.env['CUTROOM_USER_DATA'];
if (userDataOverride) {
  mkdirSync(userDataOverride, { recursive: true });
  app.setPath('userData', userDataOverride);
}

app.setName('Cutroom');
initLogging();

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerMediaSchemePrivileges();

  let mainWindow: BrowserWindow | null = null;
  const userData = app.getPath('userData');
  const pathRegistry = new PathRegistry();
  const binaries = resolveBinaryPaths({
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
  });
  const tempDir = join(tmpdir(), `cutroom-${process.pid}`);

  const ctx: MainContext = {
    getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
    binaries,
    paths: pathRegistry,
    settings: new SettingsService(),
    autosave: new AutosaveService(join(userData, 'autosave')),
    cache: new CacheService(join(userData, 'cache')),
    jobs: new JobQueue({ light: Math.max(1, Math.floor(cpus().length / 2)), proxy: 1, export: 1 }, (job) =>
      ctx.getWindow()?.webContents.send(IPC.evJobUpdate, job),
    ),
    tempDir,
    allowedOutputs: new Set(),
  };

  windowControl.launchFile = findProjectArg(process.argv);

  // Test hook for E2E only: lets Playwright allow-list a fixture file for the media protocol.
  if (process.env['CUTROOM_E2E'] === '1') {
    (globalThis as Record<string, unknown>)['__cutroomTest'] = {
      allowFile: (p: string) => pathRegistry.allowFile(p),
      allowOutput: (p: string) => ctx.allowedOutputs.add(p.toLowerCase()),
      queueDialogResult,
    };
  }

  app.on('second-instance', (_event, argv) => {
    const win = ctx.getWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const file = findProjectArg(argv);
    if (file) win.webContents.send(IPC.evOpenFile, file);
  });

  void app.whenReady().then(async () => {
    await ctx.cache.init();
    await ctx.autosave.startSession();
    mkdirSync(tempDir, { recursive: true });
    pathRegistry.allowDirectory(userData); // cache, autosave
    pathRegistry.allowDirectory(tempDir);
    registerMediaProtocol(pathRegistry);
    registerAppIpc(ctx);
    registerProjectIpc(ctx);
    registerMediaIpc(ctx);
    registerJobsIpc(ctx);
    registerExportIpc(ctx);
    log.info(`ffmpeg: ${binaries.ffmpeg}`);

    const open = () => {
      windowControl.forceClose = false;
      mainWindow = createMainWindow({
        shouldConfirmClose: () => windowControl.state.dirty && !windowControl.forceClose,
      });
      refreshMenu(ctx);
    };
    open();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) open();
    });
  });

  app.on('will-quit', () => {
    for (const job of ctx.jobs.list()) ctx.jobs.cancel(job.id);
    ctx.autosave.markCleanExit();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
