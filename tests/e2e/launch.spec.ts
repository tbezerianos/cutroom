import { existsSync, statSync } from 'node:fs';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { fixture, launch } from './helpers';

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launch());
});

test.afterAll(async () => {
  await app?.close();
});

test('opens a secure window that meets the minimum size', async () => {
  await expect(page).toHaveTitle('Cutroom');

  const minSize = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.getMinimumSize(),
  );
  expect(minSize).toEqual([1280, 720]);

  // nodeIntegration off + sandbox on: no Node globals in the page.
  // contextIsolation on: the bridge object is frozen by contextBridge and ipcRenderer is not exposed.
  const globals = await page.evaluate(() => {
    const g = globalThis as Record<string, unknown>;
    return {
      require: typeof g['require'],
      process: typeof g['process'],
      module: typeof g['module'],
      api: typeof window.api,
      apiFrozen: Object.isFrozen(window.api),
      ipcRenderer: typeof g['ipcRenderer'],
    };
  });
  expect(globals).toEqual({
    require: 'undefined',
    process: 'undefined',
    module: 'undefined',
    api: 'object',
    apiFrozen: true,
    ipcRenderer: 'undefined',
  });
});

test('renderer gets the ffmpeg version through the preload bridge', async () => {
  await expect(page.getByTestId('ffmpeg-version')).toHaveText(/^ffmpeg version /, { timeout: 15_000 });
});

test('cutroom-media:// serves allow-listed files with range support and blocks others', async () => {
  const file = fixture('testsrc2_1080p30_h264.mp4');
  test.skip(!existsSync(file), 'run `npm run fixtures` first');
  const size = statSync(file).size;
  const url = `cutroom-media://file/${encodeURIComponent(file)}`;

  // Not yet allow-listed → 403.
  const denied = await page.evaluate(async (u) => (await fetch(u)).status, url);
  expect(denied).toBe(403);

  await app.evaluate((_electron, p) => {
    (globalThis as unknown as { __cutroomTest: { allowFile(p: string): void } }).__cutroomTest.allowFile(p);
  }, file);

  const ranged = await page.evaluate(async (u) => {
    const res = await fetch(u, { headers: { Range: 'bytes=100-199' } });
    return {
      status: res.status,
      contentRange: res.headers.get('content-range'),
      length: (await res.arrayBuffer()).byteLength,
    };
  }, url);
  expect(ranged).toEqual({ status: 206, contentRange: `bytes 100-199/${size}`, length: 100 });

  // A <video> element can load, seek and decode it through the protocol, and the frame is
  // CORS-clean: drawing it to a canvas and reading pixels back must not throw (needed by WebGL).
  const result = await page.evaluate(
    (u) =>
      new Promise<{ duration: number; pixel: number[] }>((resolve, reject) => {
        const v = document.createElement('video');
        v.muted = true;
        v.crossOrigin = 'anonymous';
        v.onerror = () => reject(new Error(`video error ${v.error?.code}`));
        v.onloadedmetadata = () => {
          v.currentTime = 5;
        };
        v.onseeked = () => {
          try {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 36;
            const ctx = c.getContext('2d')!;
            ctx.drawImage(v, 0, 0, 64, 36);
            resolve({ duration: v.duration, pixel: Array.from(ctx.getImageData(32, 18, 1, 1).data) });
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        };
        v.src = u;
      }),
    url,
  );
  expect(result.duration).toBeGreaterThan(9.9);
  expect(result.duration).toBeLessThan(10.2);
  expect(result.pixel).toHaveLength(4);
});
