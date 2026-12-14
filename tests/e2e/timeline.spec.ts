import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { Clip } from '../../src/shared/types/project';
import { closeApp, createProjectViaUi, fixture, getProject, launch, queueDialog, runAction } from './helpers';

const VIDEO = fixture('testsrc2_1080p30_h264.mp4');

async function clips(page: Page): Promise<{ track: string; clip: Clip }[]> {
  const p = await getProject(page);
  const seq = p!.sequences[p!.activeSequenceId]!;
  return seq.tracks.flatMap((t) => t.clips.map((clip) => ({ track: t.name, clip })));
}

async function seek(page: Page, us: number): Promise<void> {
  await page.evaluate((t) => {
    const w = window as unknown as { __cutroom: { playbackStore: { setState(s: { time: number }): void } } };
    w.__cutroom.playbackStore.setState({ time: t });
  }, us);
}

async function seqJson(page: Page): Promise<string> {
  return JSON.stringify(Object.values((await getProject(page))!.sequences)[0]);
}

test('drag to timeline, split, delete, 20-step undo/redo, 500 clips draw fast (M3)', async () => {
  test.skip(!existsSync(VIDEO), 'run `npm run fixtures` first');
  test.setTimeout(120_000);
  const { app, page } = await launch();
  try {
    await createProjectViaUi(page, 'Timeline');
    await queueDialog(app, [VIDEO]);
    await runAction(page, 'file.import');
    const item = page.getByTestId('media-item');
    await expect(item).toHaveCount(1);

    // TL-02: drag from library onto V1 (rows: ruler 28, V2 56, V1 56).
    const canvas = page.getByTestId('timeline-canvas');
    await item.dragTo(canvas, { targetPosition: { x: 5, y: 28 + 56 + 20 } });
    await expect.poll(async () => (await clips(page)).length).toBe(2);
    let all = await clips(page);
    expect(all.map((c) => c.track).sort()).toEqual(['A1', 'V1']);
    const dur = all[0]!.clip.duration;
    expect(all[0]!.clip.start).toBe(0);
    expect(all[0]!.clip.linkGroupId).toBeTruthy();

    // TL-05: split at the middle with the S shortcut (selection is the dropped pair).
    await seek(page, Math.round(dur / 2));
    await canvas.focus();
    await page.keyboard.press('s');
    await expect.poll(async () => (await clips(page)).length).toBe(4);

    // Click the right half of V1 and delete it (linked audio goes too).
    const box = (await canvas.boundingBox())!;
    const pps = await page.evaluate(
      () =>
        (
          window as unknown as { __cutroom: { uiStore: { getState(): { pxPerSecond: number } } } }
        ).__cutroom.uiStore.getState().pxPerSecond,
    );
    const xRight = ((dur * 0.75) / 1e6) * pps;
    expect(xRight).toBeLessThan(box.width);
    await canvas.click({ position: { x: xRight, y: 28 + 56 + 20 } });
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await clips(page)).length).toBe(2);
    all = await clips(page);
    expect(all.every((c) => c.clip.start === 0 && c.clip.duration <= Math.round(dur / 2) + 40_000)).toBe(
      true,
    );

    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/m3-timeline.png' });

    // TL-12: 20 operations, then undo all and redo all, comparing snapshots.
    const snapshots = [await seqJson(page)];
    const ops = ['edit.selectAll', 'edit.duplicate'];
    for (let i = 0; i < 20; i++) {
      if (i % 4 === 0) await runAction(page, 'seq.addVideoTrack');
      else if (i % 4 === 1) {
        await runAction(page, ops[0]!);
        await runAction(page, ops[1]!);
      } else if (i % 4 === 2) {
        await runAction(page, 'edit.deselectAll');
        await seek(page, 200_000 + i * 100_000);
        await runAction(page, 'clip.split');
      } else await runAction(page, 'seq.addAudioTrack');
      snapshots.push(await seqJson(page));
    }
    expect(new Set(snapshots).size).toBe(21);
    for (let i = 19; i >= 0; i--) {
      await runAction(page, 'edit.undo');
      expect(await seqJson(page)).toBe(snapshots[i]);
    }
    for (let i = 1; i <= 20; i++) {
      await runAction(page, 'edit.redo');
      expect(await seqJson(page)).toBe(snapshots[i]);
    }

    // PERF: grow to 500+ clips by repeated select-all + duplicate, then measure draw time.
    while ((await clips(page)).length < 500) {
      await runAction(page, 'edit.selectAll');
      await runAction(page, 'edit.duplicate');
    }
    await runAction(page, 'view.zoomFit');
    await page.evaluate(() => {
      (window as unknown as { __timelineStats: unknown }).__timelineStats = {
        frames: 0,
        totalMs: 0,
        maxMs: 0,
      };
    });
    for (let i = 0; i < 30; i++) {
      await canvas.hover({ position: { x: 300, y: 80 } });
      await page.mouse.wheel(0, i % 2 ? 120 : -120);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    }
    const stats = await page.evaluate(
      () =>
        (window as unknown as { __timelineStats: { frames: number; totalMs: number; maxMs: number } })
          .__timelineStats,
    );
    expect(stats.frames).toBeGreaterThan(5);
    // 60 fps budget is 16.7 ms per frame; draw must be well inside it.
    expect(stats.totalMs / stats.frames).toBeLessThan(8);
  } finally {
    await closeApp(app, page);
  }
});
