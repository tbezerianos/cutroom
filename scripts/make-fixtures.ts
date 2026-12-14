/**
 * Generates small test media into tests/fixtures/ (spec §11.3). Not committed to git.
 * Usage: npm run fixtures [-- --force]
 */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveBinaryPaths } from '../src/main/media/binaries';
import { runProcess } from '../src/main/media/ffmpeg';

const root = join(import.meta.dirname, '..');
const outDir = join(root, 'tests', 'fixtures');
const force = process.argv.includes('--force');
const { ffmpeg } = resolveBinaryPaths({ isPackaged: false, appPath: root, resourcesPath: '' });

interface Fixture {
  file: string;
  description: string;
  args: (out: string) => string[];
}

const common = ['-hide_banner', '-loglevel', 'error', '-y'];

const fixtures: Fixture[] = [
  {
    file: 'testsrc2_1080p30_h264.mp4',
    description: '10 s 1080p30 H.264 + 440 Hz sine (AAC)',
    args: (out) => [
      ...common,
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1920x1080:rate=30:duration=10',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=10',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '30',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '2',
      '-shortest',
      '-movflags',
      '+faststart',
      out,
    ],
  },
  {
    file: 'testsrc2_720p25_hevc.mkv',
    description: '5 s 720p25 HEVC in MKV (proxy path)',
    args: (out) => [
      ...common,
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=25:duration=5',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=660:sample_rate=48000:duration=5',
      '-c:v',
      'libx265',
      '-preset',
      'fast',
      '-pix_fmt',
      'yuv420p',
      '-x265-params',
      'log-level=error',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-shortest',
      out,
    ],
  },
  {
    file: 'vertical_1080x1920.mp4',
    description: '4 s vertical 1080x1920 30 fps H.264',
    args: (out) => [
      ...common,
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1080x1920:rate=30:duration=4',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-an',
      '-movflags',
      '+faststart',
      out,
    ],
  },
  {
    file: 'speech_gaps.wav',
    description: '12 s WAV, 1.5 s tone bursts separated by 1 s silences (silence detection)',
    args: (out) => [
      ...common,
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='0.5*sin(2*PI*220*t)*sin(2*PI*3*t)*lt(mod(t,2.5),1.5)':s=48000:d=12",
      '-c:a',
      'pcm_s16le',
      out,
    ],
  },
  {
    file: 'transparent.png',
    description: '640x360 PNG, left half opaque test pattern, right half fully transparent',
    args: (out) => [
      ...common,
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=1',
      '-vf',
      "format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,W/2),255,0)'",
      '-frames:v',
      '1',
      out,
    ],
  },
];

async function main(): Promise<void> {
  if (!existsSync(ffmpeg)) {
    throw new Error(`ffmpeg not found at ${ffmpeg}. Run npm install first.`);
  }
  mkdirSync(outDir, { recursive: true });

  for (const fx of fixtures) {
    const out = join(outDir, fx.file);
    if (!force && existsSync(out)) {
      console.log(`skip  ${fx.file} (exists)`);
      continue;
    }
    const t0 = Date.now();
    const result = await runProcess(ffmpeg, fx.args(out));
    if (result.code !== 0) {
      throw new Error(`Failed to generate ${fx.file}:\n${result.stderr}`);
    }
    const kb = Math.round(statSync(out).size / 1024);
    console.log(`made  ${fx.file}  ${kb} KB  ${Date.now() - t0} ms  — ${fx.description}`);
  }
  console.log(`Fixtures ready in ${outDir}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
