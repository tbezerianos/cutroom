import { HARDWARE_ENCODERS, SOFTWARE_ENCODERS, type EncoderInfo } from '@shared/types/export';
import { runProcess } from '../media/ffmpeg';
import { log } from '../logging';

/** Encoder names listed by `ffmpeg -encoders`. */
export function parseEncoderList(stdout: string): Set<string> {
  const names = new Set<string>();
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^\s*[VAS][.FSXBD]{5}\s+(\S+)/.exec(line);
    if (m?.[1]) names.add(m[1]);
  }
  return names;
}

/**
 * EXP-07: finds usable encoders. A hardware encoder is only reported if it appears in
 * `ffmpeg -encoders` *and* a 1-frame test encode succeeds (the build lists NVENC etc. even
 * when no such GPU is installed). Result is cached for the session.
 */
export class EncoderDetection {
  private cached: Promise<EncoderInfo[]> | null = null;

  constructor(private readonly ffmpeg: string) {}

  detect(): Promise<EncoderInfo[]> {
    this.cached ??= this.run().catch((err: unknown) => {
      log.warn(`[encoders] detection failed: ${String(err)}`);
      return [...SOFTWARE_ENCODERS];
    });
    return this.cached;
  }

  private async run(): Promise<EncoderInfo[]> {
    const list = await runProcess(this.ffmpeg, ['-hide_banner', '-encoders'], { timeoutMs: 15_000 });
    const names = parseEncoderList(list.stdout);
    const available = SOFTWARE_ENCODERS.filter((e) => names.has(e.id));
    const tests = HARDWARE_ENCODERS.filter((e) => names.has(e.id)).map(async (enc) => {
      const res = await runProcess(
        this.ffmpeg,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=black:s=256x256:r=30:d=0.1',
          '-frames:v',
          '1',
          '-pix_fmt',
          enc.id.endsWith('_qsv') ? 'nv12' : 'yuv420p',
          '-c:v',
          enc.id,
          '-f',
          'null',
          '-',
        ],
        { timeoutMs: 15_000 },
      );
      return res.code === 0 ? enc : null;
    });
    const hardware = (await Promise.all(tests)).filter((e): e is EncoderInfo => e !== null);
    log.info(`[encoders] hardware: ${hardware.map((e) => e.id).join(', ') || 'none'}`);
    return [...hardware, ...available];
  }
}
