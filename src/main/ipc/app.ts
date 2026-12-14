import { app } from 'electron';
import { z } from 'zod';
import { IPC, type AppInfo } from '@shared/types/ipc';
import { handle } from './handle';

export function registerAppIpc(): void {
  handle(IPC.appGetInfo, z.tuple([]), (): AppInfo => ({
    appName: app.getName(),
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    isPackaged: app.isPackaged,
  }));
}
