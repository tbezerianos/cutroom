import type { MediaAsset, MediaKind } from './project';

/** What main returns after probing a file (MED-03); the renderer adds the id via a command. */
export type ProbedMedia = Omit<MediaAsset, 'id' | 'binId' | 'relativePath'> & {
  /** PRX-01: the original cannot be played by Chromium, so preview needs a proxy. */
  needsProxy: boolean;
};

export type ImportResult = { ok: true; media: ProbedMedia } | { ok: false; path: string; error: string };

export interface ThumbnailIndex {
  /** Number of frames in the sprite. */
  count: number;
  cols: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  /** Seconds between frames. */
  interval: number;
}

/** Cached derived files for a media file (PRX-04), as cutroom-media:// URLs. */
export interface DerivedMedia {
  thumbnails?: { url: string; index: ThumbnailIndex };
  /** Float32 [min,max] pairs per 256 samples of 8 kHz mono audio. */
  waveformUrl?: string;
  proxyUrl?: string;
}

export const WAVEFORM_SAMPLE_RATE = 8000;
export const WAVEFORM_SAMPLES_PER_PEAK = 256;

export interface FileStatus {
  path: string;
  online: boolean;
  fileSize?: number;
  mtimeMs?: number;
}

export type JobKind = 'proxy' | 'thumbnail' | 'waveform' | 'export';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface JobInfo {
  id: string;
  kind: JobKind;
  label: string;
  status: JobStatus;
  /** 0..1 */
  progress: number;
  /** Media cache key for media jobs. */
  cacheKey?: string;
  /** Output file for export jobs. */
  outputPath?: string;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

export const SUPPORTED_EXTENSIONS = {
  video: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi'],
  audio: ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'],
} as const;

export const ALL_SUPPORTED_EXTENSIONS: readonly string[] = [
  ...SUPPORTED_EXTENSIONS.video,
  ...SUPPORTED_EXTENSIONS.audio,
  ...SUPPORTED_EXTENSIONS.image,
];

export function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function isSupportedMediaPath(path: string): boolean {
  return ALL_SUPPORTED_EXTENSIONS.includes(extensionOf(path));
}

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function dirname(path: string): string {
  const i = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  return i >= 0 ? path.slice(0, i) : '';
}

/** What main needs to build thumbnails/waveform/proxy for a media file. */
export interface DerivedRequest {
  path: string;
  cacheKey: string;
  kind: MediaKind;
  hasAudio: boolean;
  needsProxy: boolean;
  durationUs: number;
  /** Display size (after rotation). */
  width: number;
  height: number;
}
