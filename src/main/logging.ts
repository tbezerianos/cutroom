import { join } from 'node:path';
import { app } from 'electron';
import log from 'electron-log/main';

/**
 * Rotating file log in %APPDATA%/Cutroom/logs (spec §9.2). electron-log rotates
 * main.log to main.old.log when it exceeds maxSize.
 */
export function initLogging(): void {
  log.initialize();
  log.transports.file.resolvePathFn = () => join(app.getPath('userData'), 'logs', 'main.log');
  log.transports.file.maxSize = 5 * 1024 * 1024;
  log.errorHandler.startCatching({ showDialog: false });
  log.info(`Cutroom ${app.getVersion()} starting (electron ${process.versions.electron})`);
}

export { log };
