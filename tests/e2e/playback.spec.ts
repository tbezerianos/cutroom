import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, createProjectViaUi, fixture, getProject, launch, queueDialog, runAction } from './helpers';

const VIDEO = fixture('testsrc2_1080p30_h264.mp4');

interface Engine {
  stats(): {
    video: { samples: number; maxDrift: number };
    audio: { samples: number; maxDrift: number };
    av: { samples: number; maxDrift: number; sumDrift: number };
    layers: number;
  };
  samplePixel(x: number, y: number): [number, number, number, number] | null;
  resetStats(): void;
}

const engine = <T>(page: Page, fn: string) =>
  page.evaluate((f) => {
    const e = (window as unknown as { __cutroom: { playbackEngine: Engine } }).__cutroom.playbackEngine;
    const c = document.querySelector('[data-testid="preview-canvas"]') as HTMLCanvasElement;
    return new Function('e', 'c', `return (${f})`)(e, c) as T;
  }, fn);

const centrePixel = (page: Page) =>
  engine<[number, number, number, number] | null>(page, 'e.samplePixel(c.width / 2, c.height / 2)');
const brightness = (px: [number, number, number, number] | null) => (px ? px[0] + px[1] + px[2] : 0);
const playback = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __cutroom: { playbackStore: { getState(): { time: number; playing: boolean; rate: number } } };
    };
    return w.__cutroom.playbackStore.getState();
  });

test('preview composites the timeline, inspector updates live, A/V stay in sync for 60 s (M4)', async () => {
  test.skip(!existsSync(VIDEO), 'run `npm run fixtures` first');
  test.setTimeout(180_000);
  const { app, page } = await launch();
  try {
    await createProjectViaUi(page, 'Playback');
    await queueDialog(app, [VIDEO]);
    await runAction(page, 'file.import');
    const item = page.getByTestId('media-item');
    await expect(item).toHaveCount(1);
    const canvas = page.getByTestId('timeline-canvas');
    await item.dragTo(canvas, { targetPosition: { x: 5, y: 28 + 56 + 20 } });
    await expect
      .poll(
        async () =>
          Object.values((await getProject(page))!.sequences)[0]!.tracks.flatMap((t) => t.clips).length,
      )
      .toBe(2);

    // PRV-01: the preview shows the clip's frame (testsrc2 is bright and colourful).
    await expect
      .poll(async () => brightness(await centrePixel(page)), { timeout: 20_000 })
      .toBeGreaterThan(60);
    expect((await engine<{ layers: number }>(page, 'e.stats()')).layers).toBe(1);

    // INS-02 + acceptance: an Inspector change updates the preview immediately.
    await expect(page.getByTestId('inspector-name')).toHaveText('testsrc2_1080p30_h264.mp4');
    const opacity = page.getByTestId('opacity');
    await opacity.fill('0');
    await opacity.press('Enter');
    await expect.poll(async () => brightness(await centrePixel(page))).toBe(0);
    await runAction(page, 'edit.undo');
    await expect.poll(async () => brightness(await centrePixel(page))).toBeGreaterThan(60);
    // Scale to 50%: the corner becomes black (letterboxed), the centre stays lit.
    const scale = page.getByTestId('scale');
    await scale.fill('50');
    await scale.press('Enter');
    await expect
      .poll(async () =>
        brightness(await engine<[number, number, number, number]>(page, 'e.samplePixel(4, 4)')),
      )
      .toBe(0);
    await runAction(page, 'edit.undo');

    await page.screenshot({ path: 'test-results/m4-preview.png' });

    // PRV-02: J/K/L shuttle.
    await canvas.focus();
    await page.keyboard.press('l');
    await page.keyboard.press('l');
    expect(await playback(page)).toMatchObject({ playing: true, rate: 2 });
    await page.keyboard.press('k');
    expect((await playback(page)).playing).toBe(false);

    // Build a 60+ s timeline (10 s → 80 s) and play 60 s, measuring A/V drift.
    for (let i = 0; i < 3; i++) {
      await runAction(page, 'edit.selectAll');
      await runAction(page, 'edit.duplicate');
    }
    await runAction(page, 'edit.deselectAll');
    await runAction(page, 'play.start');
    await runAction(page, 'play.toggle');
    await page.waitForTimeout(Number(process.env['PLAYBACK_SECONDS'] ?? 60) * 1000);
    const pb = await playback(page);
    await runAction(page, 'play.toggle');
    expect(pb.playing).toBe(true);
    expect(pb.time).toBeGreaterThan(55_000_000);
    const stats = await engine<ReturnType<Engine['stats']>>(page, 'e.stats()');
    console.log('playback stats', JSON.stringify(stats));
    expect(stats.av.samples).toBeGreaterThan(500);
    // Acceptance: A/V drift < 1 frame (33.3 ms at 30 fps) over 60 s.
    expect(stats.av.maxDrift).toBeLessThan(1 / 30);
  } finally {
    await closeApp(app, page);
  }
});
