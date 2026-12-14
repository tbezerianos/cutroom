import { copyFileSync, existsSync, mkdtempSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, createProjectViaUi, fixture, getProject, launch, queueDialog, runAction } from './helpers';

const FILES = [
  'testsrc2_1080p30_h264.mp4',
  'testsrc2_720p25_hevc.mkv',
  'vertical_1080x1920.mp4',
  'speech_gaps.wav',
  'transparent.png',
];

test('import all fixtures, proxy for HEVC, offline + relink (M2)', async () => {
  test.skip(!existsSync(fixture(FILES[0]!)), 'run `npm run fixtures` first');
  test.setTimeout(120_000);
  // Work on copies so renaming does not disturb the shared fixtures.
  const dir = mkdtempSync(join(tmpdir(), 'cutroom-media-'));
  const paths = FILES.map((f) => {
    const p = join(dir, f);
    copyFileSync(fixture(f), p);
    return p;
  });

  const { app, page } = await launch();
  try {
    await createProjectViaUi(page, 'Media');
    await queueDialog(app, paths);
    await runAction(page, 'file.import');
    await expect(page.getByTestId('media-item')).toHaveCount(5);

    const project = await getProject(page);
    const byName = Object.fromEntries(Object.values(project!.media).map((m) => [m.name, m]));
    expect(byName['testsrc2_1080p30_h264.mp4']).toMatchObject({
      kind: 'video',
      video: { width: 1920, height: 1080, fps: { num: 30, den: 1 }, codec: 'h264' },
      audio: { channels: 2, sampleRate: 48000 },
      proxyStatus: 'none',
    });
    expect(byName['testsrc2_720p25_hevc.mkv']).toMatchObject({ kind: 'video', video: { codec: 'hevc' } });
    expect(byName['speech_gaps.wav']).toMatchObject({ kind: 'audio' });
    expect(byName['transparent.png']).toMatchObject({ kind: 'image', video: { hasAlpha: true } });
    expect(byName['vertical_1080x1920.mp4']?.video).toMatchObject({ width: 1080, height: 1920 });

    // Thumbnails appear for the 4 visual items (sprite background images).
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              [...document.querySelectorAll('[data-testid="media-item"] [style*="background-image"]')].length,
          ),
        { timeout: 30_000 },
      )
      .toBe(4);

    // The HEVC/MKV file gets a proxy automatically (PRX-01).
    const hevcItem = page.locator('[data-media-name="testsrc2_720p25_hevc.mkv"]');
    await expect(hevcItem.getByTestId('proxy-ready')).toBeVisible({ timeout: 60_000 });

    // Import is undoable, and redo restores the same assets.
    await page.keyboard.press('Control+Z');
    await expect(page.getByTestId('media-item')).toHaveCount(0);
    await page.keyboard.press('Control+Y');
    await expect(page.getByTestId('media-item')).toHaveCount(5);
    await expect(hevcItem.getByTestId('proxy-ready')).toBeVisible();

    // Rename a file on disk → offline when the window regains focus (MED-08).
    const original = paths[0]!;
    const renamed = join(dir, 'renamed', 'testsrc2_1080p30_h264.mp4');
    const renamedDir = join(dir, 'renamed');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(renamedDir);
    renameSync(original, renamed);
    // Move a second file too, to check auto-relink of other missing files in the same folder.
    const wavMoved = join(renamedDir, 'speech_gaps.wav');
    renameSync(paths[3]!, wavMoved);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByTestId('offline-badge')).toHaveCount(2);

    // Relink via the context menu (PRJ-03), the other file is found automatically.
    await queueDialog(app, [renamed]);
    await page.locator('[data-media-name="testsrc2_1080p30_h264.mp4"]').click({ button: 'right' });
    await page.getByTestId('menu-relink').click();
    await expect(page.getByTestId('offline-badge')).toHaveCount(0);
    const relinked = await getProject(page);
    const paths2 = Object.values(relinked!.media).map((m) => m.path);
    expect(paths2).toContain(renamed);
    expect(paths2).toContain(wavMoved);
  } finally {
    await closeApp(app, page);
  }
});
