import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFfmpegArgs } from '../../../src/renderer/export/buildFfmpegArgs';
import { resolveBinaryPaths } from '../../../src/main/media/binaries';
import { runProcess } from '../../../src/main/media/ffmpeg';
import { fixtureProject, settings } from '../renderer/exportFixture';

const root = join(import.meta.dirname, '..', '..', '..');
const FIXTURE = join(root, 'tests', 'fixtures', 'testsrc2_1080p30_h264.mp4');

describe('export render (M5)', () => {
  it.runIf(existsSync(FIXTURE))(
    'renders a real file with the right duration and streams',
    { timeout: 120_000 },
    async () => {
      const bins = resolveBinaryPaths({ isPackaged: false, appPath: root, resourcesPath: '' });
      const p = fixtureProject(FIXTURE);
      const out = join(mkdtempSync(join(tmpdir(), 'cutroom-export-')), 'out.mp4');
      const { request } = buildFfmpegArgs(p, p.activeSequenceId, settings({ width: 640, height: 360 }), out);
      await runProcess(bins.ffmpeg, ['-y', '-loglevel', 'error', ...request.args]);
      const probe = await runProcess(bins.ffprobe, [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=codec_type,width,height',
        '-of',
        'json',
        out,
      ]);
      const info = JSON.parse(probe.stdout) as {
        format: { duration: string };
        streams: { codec_type: string; width?: number; height?: number }[];
      };
      expect(Math.abs(Number(info.format.duration) - 4)).toBeLessThan(1 / 30 + 0.03);
      expect(info.streams.map((s) => s.codec_type).sort()).toEqual(['audio', 'video']);
      expect(info.streams.find((s) => s.codec_type === 'video')).toMatchObject({ width: 640, height: 360 });
    },
  );
});
