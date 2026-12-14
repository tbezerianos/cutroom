import { stat } from 'node:fs/promises';
import type { ProbedMedia } from '@shared/types/media';
import { isSupportedMediaPath, basename } from '@shared/types/media';
import { computeCacheKey } from '../services/CacheService';
import { runProcess } from './ffmpeg';
import { mapProbe, UnsupportedMediaError, type FfprobeOutput } from './probeMap';

/** MediaProbeService (spec §7.1.1): ffprobe → ProbedMedia. */
export async function probeFile(ffprobe: string, path: string): Promise<ProbedMedia> {
  if (!isSupportedMediaPath(path)) {
    throw new UnsupportedMediaError(`${basename(path)}: unsupported file type`);
  }
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`${basename(path)} is not a file`);
  const result = await runProcess(
    ffprobe,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', path],
    { timeoutMs: 30_000 },
  );
  if (result.code !== 0) {
    throw new UnsupportedMediaError(`${basename(path)}: ffprobe could not read the file`);
  }
  const json = JSON.parse(result.stdout) as FfprobeOutput;
  return mapProbe(json, {
    path,
    fileSize: info.size,
    mtimeMs: info.mtimeMs,
    cacheKey: computeCacheKey(path, info.size, info.mtimeMs),
  });
}
