import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import log from 'electron-log/main';
import type { IpcChannel } from '@shared/types/ipc';
import { isTrustedRendererUrl } from '../windows';

/**
 * Registers an invoke handler whose arguments are validated with a Zod tuple schema
 * (spec §9.4) and whose sender must be our own renderer.
 */
export function handle<S extends z.ZodType<unknown[]>>(
  channel: IpcChannel,
  argsSchema: S,
  fn: (...args: z.infer<S>) => unknown,
): void {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...rawArgs: unknown[]) => {
    const url = event.senderFrame?.url ?? '';
    if (!isTrustedRendererUrl(url)) {
      log.warn(`[ipc] rejected ${channel} from untrusted frame: ${url}`);
      throw new Error('Untrusted IPC sender');
    }
    const parsed = argsSchema.safeParse(rawArgs);
    if (!parsed.success) {
      log.warn(`[ipc] invalid args for ${channel}: ${parsed.error.message}`);
      throw new Error(`Invalid arguments for ${channel}`);
    }
    return fn(...parsed.data);
  });
}
