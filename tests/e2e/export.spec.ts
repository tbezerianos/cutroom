import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  closeApp,
  createProjectViaUi,
  fixture,
  getProject,
  launch,
  queueDialog,
  root,
  runAction,
} from './helpers';

const VIDEO = fixture('testsrc2_1080p30_h264.mp4');
const FFPROBE = join(root, 'vendor', 'ffprobe', 'ffprobe.exe');

test('import → drag → split → delete half → export MP4 with the right duration (M5)', async () => {
  test.skip(!existsSync(VIDEO), 'run `npm run fixtures` first');
  test.setTimeout(180_000);
  const out = join(mkdtempSync(join(tmpdir(), 'cutroom-export-e2e-')), 'My Export.mp4');
  const { app, page } = await launch();
  try {
    await createProjectViaUi(page, 'Export');
    await queueDialog(app, [VIDEO]);
    await runAction(page, 'file.import');
    const item = page.getByTestId('media-item');
    await expect(item).toHaveCount(1);
    const canvas = page.getByTestId('timeline-canvas');
    await item.dragTo(canvas, { targetPosition: { x: 5, y: 28 + 56 + 20 } });

    const clips = async () => {
      const p = await getProject(page);
      return p!.sequences[p!.activeSequenceId]!.tracks.flatMap((t) => t.clips);
    };
    await expect.poll(async () => (await clips()).length).toBe(2);
    const full = (await clips())[0]!.duration;

    // Split at 4 s, then delete the right half (selected by clicking it).
    await page.evaluate(() => {
      const w = window as unknown as {
        __cutroom: { playbackStore: { setState(s: { time: number }): void } };
      };
      w.__cutroom.playbackStore.setState({ time: 4_000_000 });
    });
    await runAction(page, 'edit.deselectAll');
    await runAction(page, 'clip.split');
    await expect.poll(async () => (await clips()).length).toBe(4);
    const pps = await page.evaluate(
      () =>
        (
          window as unknown as { __cutroom: { uiStore: { getState(): { pxPerSecond: number } } } }
        ).__cutroom.uiStore.getState().pxPerSecond,
    );
    await canvas.click({ position: { x: 6 * pps, y: 28 + 56 + 20 } });
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await clips()).length).toBe(2);
    const expected = Math.max(...(await clips()).map((c) => c.start + c.duration));
    expect(expected).toBe(4_000_000);
    expect(full).toBeGreaterThan(expected);

    // EXP-01: export through the dialog (the save dialog is answered by the test hook).
    await runAction(page, 'file.export');
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    await expect(page.getByTestId('export-quality-label')).toContainText('High');
    await queueDialog(app, [out]);
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-status')).toHaveText('Finished', { timeout: 120_000 });
    await expect(page.getByText('Exported My Export.mp4')).toBeVisible();
    await page.screenshot({ path: 'test-results/m5-export.png' });

    const probe = JSON.parse(
      execFileSync(FFPROBE, [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=codec_type,codec_name,width,height',
        '-of',
        'json',
        out,
      ]).toString(),
    ) as {
      format: { duration: string };
      streams: { codec_type: string; codec_name: string; width?: number }[];
    };
    const duration = Number(probe.format.duration);
    // Acceptance: duration within ±1 frame (30 fps) of the timeline.
    expect(Math.abs(duration - expected / 1e6)).toBeLessThanOrEqual(1 / 30 + 0.025);
    expect(probe.streams.find((s) => s.codec_type === 'video')).toMatchObject({
      codec_name: 'h264',
      width: 1920,
    });
    expect(probe.streams.find((s) => s.codec_type === 'audio')).toMatchObject({ codec_name: 'aac' });
  } finally {
    await closeApp(app, page);
  }
});
