/**
 * Thumbnail, waveform and proxy jobs (spec §7.1.2–4). Each writes to a temp name and renames
 * on success, so a cancelled/failed job never leaves a half-written cache file behind.
 */
import { existsSync } from 'node:fs';
import { rename, unlink, writeFile } from 'node:fs/promises';
import {
  WAVEFORM_SAMPLE_RATE,
  WAVEFORM_SAMPLES_PER_PEAK,
  basename,
  type DerivedRequest,
  type ThumbnailIndex,
} from '@shared/types/media';
import { microsToSeconds } from '@shared/time';
import { runFfmpeg } from '../media/ffmpeg';
import type { CacheService } from '../services/CacheService';
import type { JobSpec } from './JobQueue';

export type { DerivedRequest };

export const THUMB_WIDTH = 160;
export const THUMB_COLS = 10;
export const MAX_THUMBS = 200;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Sprite layout: one frame per second, at most 200 (spec §7.1.2). */
export function thumbnailLayout(
  req: Pick<DerivedRequest, 'kind' | 'durationUs' | 'width' | 'height'>,
): ThumbnailIndex {
  const seconds = microsToSeconds(req.durationUs);
  const count = req.kind === 'image' ? 1 : Math.max(1, Math.min(MAX_THUMBS, Math.ceil(seconds)));
  const cols = Math.min(THUMB_COLS, count);
  return {
    count,
    cols,
    rows: Math.ceil(count / cols),
    tileWidth: THUMB_WIDTH,
    tileHeight: even((THUMB_WIDTH * req.height) / Math.max(1, req.width)),
    interval: req.kind === 'image' ? 0 : seconds / count,
  };
}

export function thumbnailArgs(req: DerivedRequest, layout: ThumbnailIndex, out: string): string[] {
  const scale = `scale=${layout.tileWidth}:${layout.tileHeight}`;
  if (req.kind === 'image') {
    return ['-y', '-i', req.path, '-vf', `${scale},format=yuvj420p`, '-frames:v', '1', '-q:v', '4', out];
  }
  // Select one frame every `interval` seconds, then pack them into a grid.
  const select = `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${layout.interval.toFixed(4)})'`;
  return [
    '-y',
    '-i',
    req.path,
    '-an',
    '-sn',
    '-vf',
    `${select},${scale},tile=${layout.cols}x${layout.rows}`,
    '-fps_mode',
    'passthrough',
    '-frames:v',
    '1',
    '-q:v',
    '5',
    out,
  ];
}

export function thumbnailJob(ffmpeg: string, cache: CacheService, req: DerivedRequest): JobSpec {
  const out = cache.thumbsPath(req.cacheKey);
  const tmp = `${out}.tmp.jpg`;
  return {
    kind: 'thumbnail',
    label: `Thumbnails: ${basename(req.path)}`,
    pool: 'light',
    cacheKey: req.cacheKey,
    dedupeKey: `thumb:${req.cacheKey}`,
    async run({ signal, onProgress }) {
      const layout = thumbnailLayout(req);
      await runFfmpeg(ffmpeg, ['-loglevel', 'error', ...thumbnailArgs(req, layout, tmp)], { signal });
      onProgress(0.9);
      await rename(tmp, out);
      await writeFile(cache.thumbsIndexPath(req.cacheKey), JSON.stringify(layout), 'utf8');
    },
    cleanup: () => unlink(tmp).catch(() => undefined),
  };
}

/** Streaming min/max peak computation over Float32 PCM (spec §7.1.3). */
export class PeakAccumulator {
  private peaks: number[] = [];
  private min = Infinity;
  private max = -Infinity;
  private count = 0;
  private remainder = Buffer.alloc(0);

  constructor(private readonly samplesPerPeak = WAVEFORM_SAMPLES_PER_PEAK) {}

  push(chunk: Buffer): void {
    const buf = this.remainder.length ? Buffer.concat([this.remainder, chunk]) : chunk;
    const usable = buf.length - (buf.length % 4);
    for (let i = 0; i < usable; i += 4) {
      const v = buf.readFloatLE(i);
      if (v < this.min) this.min = v;
      if (v > this.max) this.max = v;
      if (++this.count === this.samplesPerPeak) this.flush();
    }
    this.remainder = Buffer.from(buf.subarray(usable));
  }

  private flush(): void {
    if (this.count === 0) return;
    this.peaks.push(Math.max(-1, this.min), Math.min(1, this.max));
    this.min = Infinity;
    this.max = -Infinity;
    this.count = 0;
  }

  finish(): Float32Array {
    this.flush();
    return Float32Array.from(this.peaks);
  }
}

export function waveformJob(ffmpeg: string, cache: CacheService, req: DerivedRequest): JobSpec {
  const out = cache.waveformPath(req.cacheKey);
  const tmp = `${out}.tmp`;
  return {
    kind: 'waveform',
    label: `Waveform: ${basename(req.path)}`,
    pool: 'light',
    cacheKey: req.cacheKey,
    dedupeKey: `wave:${req.cacheKey}`,
    async run({ signal, onProgress }) {
      const acc = new PeakAccumulator();
      const totalSamples = microsToSeconds(req.durationUs) * WAVEFORM_SAMPLE_RATE;
      let samples = 0;
      await runFfmpeg(
        ffmpeg,
        [
          '-loglevel',
          'error',
          '-i',
          req.path,
          '-vn',
          '-sn',
          '-ac',
          '1',
          '-ar',
          String(WAVEFORM_SAMPLE_RATE),
          '-f',
          'f32le',
          'pipe:1',
        ],
        {
          signal,
          onStdout: (chunk) => {
            acc.push(chunk);
            samples += chunk.length / 4;
            if (totalSamples > 0) onProgress(Math.min(0.99, samples / totalSamples));
          },
        },
      );
      const peaks = acc.finish();
      await writeFile(tmp, Buffer.from(peaks.buffer, peaks.byteOffset, peaks.byteLength));
      await rename(tmp, out);
    },
    cleanup: () => unlink(tmp).catch(() => undefined),
  };
}

export const PROXY_HEIGHT = 540;

/** Proxy encode (spec §7.1.4): H.264 540p, keyframe every 15 frames, AAC audio. */
export function proxyArgs(req: DerivedRequest, out: string): string[] {
  const height = even(Math.min(PROXY_HEIGHT, req.height));
  return [
    '-y',
    '-i',
    req.path,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    `scale=-2:${height}`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-g',
    '15',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    out,
  ];
}

export function proxyJob(ffmpeg: string, cache: CacheService, req: DerivedRequest): JobSpec {
  const out = cache.proxyPath(req.cacheKey);
  const tmp = `${out}.tmp.mp4`;
  return {
    kind: 'proxy',
    label: `Proxy: ${basename(req.path)}`,
    pool: 'proxy',
    cacheKey: req.cacheKey,
    dedupeKey: `proxy:${req.cacheKey}`,
    async run({ signal, onProgress }) {
      await runFfmpeg(ffmpeg, ['-loglevel', 'error', ...proxyArgs(req, tmp)], {
        signal,
        durationUs: req.durationUs,
        onProgress,
      });
      await rename(tmp, out);
    },
    cleanup: () => unlink(tmp).catch(() => undefined),
  };
}

/** Jobs needed to complete the cache for one media file. */
export function derivedJobs(
  ffmpeg: string,
  cache: CacheService,
  req: DerivedRequest,
  opts: { proxyLargeMedia: boolean },
): JobSpec[] {
  const jobs: JobSpec[] = [];
  if ((req.kind === 'video' || req.kind === 'image') && !existsSync(cache.thumbsIndexPath(req.cacheKey))) {
    jobs.push(thumbnailJob(ffmpeg, cache, req));
  }
  if (req.hasAudio && !existsSync(cache.waveformPath(req.cacheKey))) {
    jobs.push(waveformJob(ffmpeg, cache, req));
  }
  const wantsProxy = req.kind === 'video' && (req.needsProxy || (opts.proxyLargeMedia && req.height > 1080));
  if (wantsProxy && !existsSync(cache.proxyPath(req.cacheKey))) {
    jobs.push(proxyJob(ffmpeg, cache, req));
  }
  return jobs;
}
