import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBinaryPaths } from '../../../src/main/media/binaries';
import { probeFile } from '../../../src/main/media/probe';
import { mapProbe, needsProxyFor, normalizeRotation } from '../../../src/main/media/probeMap';
import { parseProgressOutTime, runProcess } from '../../../src/main/media/ffmpeg';
import { JobQueue, type JobSpec } from '../../../src/main/jobs/JobQueue';
import {
  PeakAccumulator,
  derivedJobs,
  thumbnailLayout,
  type DerivedRequest,
} from '../../../src/main/jobs/mediaJobs';
import { CacheService, computeCacheKey } from '../../../src/main/services/CacheService';
import { parseEncoderList } from '../../../src/main/services/encoderList';
import type { JobInfo, ProbedMedia } from '../../../src/shared/types/media';
import { displaySize } from '../../../src/shared/mediaInfo';

const root = join(import.meta.dirname, '..', '..', '..');
const fx = (n: string) => join(root, 'tests', 'fixtures', n);
const bins = resolveBinaryPaths({ isPackaged: false, appPath: root, resourcesPath: '' });
const facts = { path: 'C:\\x\\clip.mp4', fileSize: 1, mtimeMs: 1, cacheKey: 'k' };
const haveFixtures = existsSync(fx('testsrc2_1080p30_h264.mp4'));

describe('mapProbe', () => {
  it('maps a video with audio', () => {
    const m = mapProbe(
      {
        streams: [
          {
            codec_type: 'video',
            codec_name: 'h264',
            width: 1920,
            height: 1080,
            pix_fmt: 'yuv420p',
            avg_frame_rate: '30000/1001',
          },
          { codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '48000' },
        ],
        format: { duration: '10.010000' },
      },
      facts,
    );
    expect(m.kind).toBe('video');
    expect(m.durationUs).toBe(10_010_000);
    expect(m.video).toMatchObject({ width: 1920, height: 1080, fps: { num: 30000, den: 1001 }, rotation: 0 });
    expect(m.audio).toEqual({ channels: 2, sampleRate: 48000, codec: 'aac' });
    expect(m.needsProxy).toBe(false);
    expect(m.proxyStatus).toBe('none');
  });

  it('treats images as images with zero duration and alpha detection', () => {
    const m = mapProbe(
      {
        streams: [{ codec_type: 'video', codec_name: 'png', width: 64, height: 32, pix_fmt: 'rgba' }],
        format: {},
      },
      { ...facts, path: 'C:\\x\\logo.png' },
    );
    expect(m.kind).toBe('image');
    expect(m.durationUs).toBe(0);
    expect(m.video?.hasAlpha).toBe(true);
  });

  it('ignores cover art in audio files', () => {
    const m = mapProbe(
      {
        streams: [
          {
            codec_type: 'video',
            codec_name: 'mjpeg',
            width: 300,
            height: 300,
            disposition: { attached_pic: 1 },
          },
          { codec_type: 'audio', codec_name: 'mp3', channels: 2, sample_rate: '44100' },
        ],
        format: { duration: '3.5' },
      },
      { ...facts, path: 'C:\\x\\song.mp3' },
    );
    expect(m.kind).toBe('audio');
    expect(m.video).toBeUndefined();
  });

  it('reads rotation from the display matrix or the rotate tag', () => {
    expect(normalizeRotation({ side_data_list: [{ rotation: -90 }] })).toBe(90);
    expect(normalizeRotation({ side_data_list: [{ rotation: 90 }] })).toBe(270);
    expect(normalizeRotation({ tags: { rotate: '180' } })).toBe(180);
    expect(normalizeRotation({})).toBe(0);
    expect(displaySize({ width: 1920, height: 1080, rotation: 90 })).toEqual({ width: 1080, height: 1920 });
  });

  it('decides when a proxy is needed (PRX-01)', () => {
    expect(needsProxyFor('mp4', 'video', { codec: 'h264', pixFmt: 'yuv420p' })).toBe(false);
    expect(needsProxyFor('webm', 'video', { codec: 'vp9', pixFmt: 'yuv420p' })).toBe(false);
    expect(needsProxyFor('mp4', 'video', { codec: 'hevc', pixFmt: 'yuv420p' })).toBe(true);
    expect(needsProxyFor('mov', 'video', { codec: 'prores', pixFmt: 'yuv422p10le' })).toBe(true);
    expect(needsProxyFor('mkv', 'video', { codec: 'h264', pixFmt: 'yuv420p' })).toBe(true);
    expect(needsProxyFor('avi', 'video', { codec: 'h264' })).toBe(true);
    expect(needsProxyFor('mp4', 'video', { codec: 'h264', pixFmt: 'yuv444p' })).toBe(true);
    expect(needsProxyFor('mp3', 'audio', undefined)).toBe(false);
  });

  it('rejects files without usable streams', () => {
    expect(() => mapProbe({ streams: [], format: {} }, facts)).toThrow(/no video or audio/);
  });
});

describe('helpers', () => {
  it('parses ffmpeg progress output', () => {
    expect(parseProgressOutTime('frame=10\nout_time_us=1500000\nprogress=continue\n')).toBe(1_500_000);
    expect(parseProgressOutTime('out_time_ms=200\nout_time_us=300\n')).toBe(300);
    expect(parseProgressOutTime('frame=1\n')).toBeNull();
  });

  it('computes stable cache keys that change with size/mtime', () => {
    const a = computeCacheKey('C:\\A.mp4', 10, 1000);
    expect(computeCacheKey('c:\\a.mp4', 10, 1000)).toBe(a);
    expect(computeCacheKey('C:\\A.mp4', 11, 1000)).not.toBe(a);
    expect(computeCacheKey('C:\\A.mp4', 10, 2000)).not.toBe(a);
    expect(a).toMatch(/^[a-f0-9]{20}$/);
  });

  it('lays out thumbnail sprites (1/s, max 200)', () => {
    expect(thumbnailLayout({ kind: 'video', durationUs: 10_000_000, width: 1920, height: 1080 })).toEqual({
      count: 10,
      cols: 10,
      rows: 1,
      tileWidth: 160,
      tileHeight: 90,
      interval: 1,
    });
    const long = thumbnailLayout({ kind: 'video', durationUs: 3_600_000_000, width: 1080, height: 1920 });
    expect(long.count).toBe(200);
    expect(long.rows).toBe(20);
    expect(long.tileHeight).toBe(284);
    expect(thumbnailLayout({ kind: 'image', durationUs: 0, width: 640, height: 360 }).count).toBe(1);
  });

  it('accumulates min/max peaks across chunk boundaries', () => {
    const acc = new PeakAccumulator(4);
    const samples = Float32Array.from([0.1, -0.5, 0.3, 0.2, 0.9, -0.1, 0, 0, 0.25]);
    const buf = Buffer.from(samples.buffer);
    acc.push(buf.subarray(0, 7)); // split mid-float
    acc.push(buf.subarray(7));
    const peaks = Array.from(acc.finish()).map((v) => Math.round(v * 100) / 100);
    expect(peaks).toEqual([-0.5, 0.3, -0.1, 0.9, 0.25, 0.25]);
  });

  it('parses ffmpeg -encoders', () => {
    const out =
      ' V....D libx264              libx264 H.264\n V....D h264_nvenc           NVIDIA\n A....D aac   AAC\n';
    expect([...parseEncoderList(out)]).toEqual(['libx264', 'h264_nvenc', 'aac']);
  });
});

describe('JobQueue', () => {
  const job = (label: string, ms: number, pool: JobSpec['pool'] = 'light', fail = false): JobSpec => ({
    kind: 'thumbnail',
    label,
    pool,
    run: ({ signal, onProgress }) =>
      new Promise((resolve, reject) => {
        const t = setTimeout(() => (fail ? reject(new Error('boom')) : (onProgress(1), resolve())), ms);
        signal.addEventListener('abort', () => {
          clearTimeout(t);
          reject(new Error('aborted'));
        });
      }),
  });

  it('respects pool concurrency and reports final states', async () => {
    const updates: JobInfo[] = [];
    const q = new JobQueue({ light: 2, proxy: 1, export: 1 }, (j) => updates.push(j));
    const ids = ['a', 'b', 'c'].map((l) => q.enqueue(job(l, 30)).id);
    expect(q.list().filter((j) => j.status === 'running')).toHaveLength(2);
    const results = await Promise.all(ids.map((id) => q.waitFor(id)));
    expect(results.map((r) => r.status)).toEqual(['done', 'done', 'done']);
    expect(updates.some((u) => u.status === 'queued')).toBe(true);
  });

  it('isolates failures, supports cancel and retry', async () => {
    let cleaned = 0;
    const q = new JobQueue({ light: 1, proxy: 1, export: 1 }, () => undefined);
    const bad = q.enqueue({ ...job('bad', 5, 'light', true), cleanup: async () => void cleaned++ });
    const slow = q.enqueue(job('slow', 5000, 'proxy'));
    const queued = q.enqueue(job('queued', 5000, 'proxy'));
    expect((await q.waitFor(bad.id)).status).toBe('failed');
    expect(q.get(bad.id)?.error).toBe('boom');
    expect(cleaned).toBe(1);
    q.cancel(queued.id);
    expect(q.get(queued.id)?.status).toBe('cancelled');
    q.cancel(slow.id);
    expect((await q.waitFor(slow.id)).status).toBe('cancelled');
    const retried = q.retry(bad.id);
    expect(retried?.status).toBe('running');
  });

  it('dedupes identical pending jobs', () => {
    const q = new JobQueue({ light: 1, proxy: 1, export: 1 }, () => undefined);
    const a = q.enqueue({ ...job('a', 50), dedupeKey: 'x' });
    const b = q.enqueue({ ...job('b', 50), dedupeKey: 'x' });
    expect(b.id).toBe(a.id);
  });
});

describe.skipIf(!haveFixtures)('real media pipeline (fixtures)', () => {
  const probe = (n: string) => probeFile(bins.ffprobe, fx(n));

  it('probes all fixtures with correct metadata (MED-03)', async () => {
    const h264 = await probe('testsrc2_1080p30_h264.mp4');
    expect(h264).toMatchObject({ kind: 'video', needsProxy: false });
    expect(h264.video).toMatchObject({ width: 1920, height: 1080, fps: { num: 30, den: 1 }, codec: 'h264' });
    expect(h264.audio).toMatchObject({ channels: 2, sampleRate: 48000, codec: 'aac' });
    expect(Math.abs(h264.durationUs - 10_000_000)).toBeLessThan(50_000);

    const hevc = await probe('testsrc2_720p25_hevc.mkv');
    expect(hevc).toMatchObject({ kind: 'video', needsProxy: true, proxyStatus: 'pending' });
    expect(hevc.video).toMatchObject({ width: 1280, height: 720, fps: { num: 25, den: 1 }, codec: 'hevc' });

    const vertical = await probe('vertical_1080x1920.mp4');
    expect(vertical.video).toMatchObject({ width: 1080, height: 1920 });
    expect(vertical.audio).toBeUndefined();

    const wav = await probe('speech_gaps.wav');
    expect(wav).toMatchObject({ kind: 'audio', audio: { channels: 1, sampleRate: 48000 } });
    expect(Math.abs(wav.durationUs - 12_000_000)).toBeLessThan(10_000);

    const png = await probe('transparent.png');
    expect(png).toMatchObject({
      kind: 'image',
      durationUs: 0,
      video: { width: 640, height: 360, hasAlpha: true },
    });
  });

  it('generates thumbnails, waveform and an HEVC proxy', { timeout: 120_000 }, async () => {
    const cache = new CacheService(mkdtempSync(join(tmpdir(), 'cutroom-cache-')));
    await cache.init();
    const q = new JobQueue({ light: 4, proxy: 1, export: 1 }, () => undefined);
    const req = (m: ProbedMedia): DerivedRequest => {
      const s = m.video ? displaySize(m.video) : { width: 0, height: 0 };
      return {
        path: m.path,
        cacheKey: m.cacheKey,
        kind: m.kind,
        hasAudio: !!m.audio,
        needsProxy: m.needsProxy,
        durationUs: m.durationUs,
        width: s.width,
        height: s.height,
      };
    };
    const all = await Promise.all(
      ['testsrc2_1080p30_h264.mp4', 'testsrc2_720p25_hevc.mkv', 'speech_gaps.wav', 'transparent.png'].map(
        probe,
      ),
    );
    const jobs = all.flatMap((m) => derivedJobs(bins.ffmpeg, cache, req(m), { proxyLargeMedia: false }));
    expect(jobs.map((j) => j.kind).sort()).toEqual(
      ['proxy', 'thumbnail', 'thumbnail', 'thumbnail', 'waveform', 'waveform', 'waveform'].sort(),
    );
    const infos = jobs.map((j) => q.enqueue(j));
    const done = await Promise.all(infos.map((i) => q.waitFor(i.id)));
    expect(done.map((d) => `${d.label}: ${d.status} ${d.error ?? ''}`.trim())).toEqual(
      done.map((d) => `${d.label}: done`),
    );

    const [h264, hevc, wav] = all as [ProbedMedia, ProbedMedia, ProbedMedia];
    // Thumbnail sprite: 10 tiles of 160×90 in one row.
    const index = JSON.parse(readFileSync(cache.thumbsIndexPath(h264.cacheKey), 'utf8')) as { count: number };
    expect(index.count).toBe(10);
    const dims = await runProcess(bins.ffprobe, [
      '-v',
      'quiet',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      cache.thumbsPath(h264.cacheKey),
    ]);
    expect(dims.stdout.trim()).toBe('1600,90');

    // Waveform: 12 s × 8000 Hz / 256 ≈ 375 peaks → 750 floats.
    const peaks = statSync(cache.waveformPath(wav.cacheKey)).size / 4;
    expect(peaks).toBeGreaterThan(740);
    expect(peaks).toBeLessThan(760);

    // Proxy: H.264 540p with audio, same duration.
    const proxy = await probeFile(bins.ffprobe, cache.proxyPath(hevc.cacheKey).replace(/\.mp4$/, '.mp4'));
    expect(proxy.video).toMatchObject({ codec: 'h264', height: 540, width: 960 });
    expect(proxy.audio).toBeDefined();
    expect(Math.abs(proxy.durationUs - hevc.durationUs)).toBeLessThan(100_000);

    // Nothing left to do once the cache is complete.
    expect(
      all.flatMap((m) => derivedJobs(bins.ffmpeg, cache, req(m), { proxyLargeMedia: false })),
    ).toHaveLength(0);
  });
});
