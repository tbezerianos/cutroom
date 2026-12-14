import { dialog, type BrowserWindow, type OpenDialogOptions, type SaveDialogOptions } from 'electron';

/**
 * Native file dialogs. In E2E mode (CUTROOM_E2E=1) tests can queue answers through the
 * __cutroomTest hook, since Playwright cannot drive native dialogs.
 */
const e2e = process.env['CUTROOM_E2E'] === '1';
const queued: (string[] | null)[] = [];

export function queueDialogResult(paths: string[] | null): void {
  if (e2e) queued.push(paths);
}

export async function showOpen(win: BrowserWindow | null, opts: OpenDialogOptions): Promise<string[]> {
  if (e2e && queued.length > 0) return queued.shift() ?? [];
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return res.canceled ? [] : res.filePaths;
}

export async function showSave(win: BrowserWindow | null, opts: SaveDialogOptions): Promise<string | null> {
  if (e2e && queued.length > 0) return queued.shift()?.[0] ?? null;
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  return res.canceled || !res.filePath ? null : res.filePath;
}
