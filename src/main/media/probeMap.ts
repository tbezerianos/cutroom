/**
 * Maps `ffprobe -print_format json -show_format -show_streams` output to a ProbedMedia (MED-03)
 * and decides whether a playback proxy is needed (PRX-01). Pure: unit-tested with fixtures.
 */
import { parseRational, secondsToMicros, type Rational } from '@shared/time';
import { SUPPORTED_EXTENSIONS, basename, extensionOf, type ProbedMedia } from '@shared/types/media';
import type { MediaKind, Rotation } from '@shared/types/project';

export interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  channels?: number;
  sample_rate?: string;
  duration?: string;
  disposition?: { attached_pic?: number };
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number }[];
}

export interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: { format_name?: string; duration?: string };
}

export interface FileFacts {
  path: string;
  fileSize: number;
  mtimeMs: number;
  cacheKey: string;
}

/** Codecs Chromium decodes natively (in MP4/MOV/WebM containers). */
const PLAYABLE_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
const PLAYABLE_PIX_FMTS = new Set(['yuv420p', 'yuvj420p', 'nv12', 'yuva420p']);
const PLAYABLE_CONTAINERS = new Set(['mp4', 'm4v', 'mov', 'webm']);

export function normalizeRotation(stream: FfprobeStream): Rotation {
  let deg = 0;
  const side = stream.side_data_list?.find((s) => typeof s.rotation === 'number');
  if (side?.rotation !== undefined) {
    // Display-matrix rotation is counter-clockwise; we store clockwise display rotation.
    deg = -side.rotation;
  } else if (stream.tags?.['rotate']) {
    deg = Number(stream.tags['rotate']) || 0;
  }
  const norm = (((Math.round(deg / 90) * 90) % 360) + 360) % 360;
  return norm as Rotation;
}

function hasAlpha(pixFmt: string | undefined): boolean {
  if (!pixFmt) return false;
  return /^(rgba|bgra|argb|abgr|yuva|ya8|ya16|gbrap|pal8|rgba64|bgra64)/.test(pixFmt);
}

export function needsProxyFor(
  ext: string,
  kind: MediaKind,
  video: { codec: string; pixFmt?: string } | undefined,
): boolean {
  if (kind !== 'video' || !video) return false;
  if (!PLAYABLE_CONTAINERS.has(ext)) return true;
  if (!PLAYABLE_VIDEO_CODECS.has(video.codec)) return true;
  if (video.pixFmt && !PLAYABLE_PIX_FMTS.has(video.pixFmt)) return true;
  return false;
}

export class UnsupportedMediaError extends Error {
  override name = 'UnsupportedMediaError';
}

export function mapProbe(probe: FfprobeOutput, facts: FileFacts): ProbedMedia {
  const ext = extensionOf(facts.path);
  const streams = probe.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const isImageExt = (SUPPORTED_EXTENSIONS.image as readonly string[]).includes(ext);

  let kind: MediaKind;
  if (isImageExt && videoStream) kind = 'image';
  else if (videoStream) kind = 'video';
  else if (audioStream) kind = 'audio';
  else throw new UnsupportedMediaError(`${basename(facts.path)} has no video or audio stream`);

  const formatDuration = Number(probe.format?.duration);
  const streamDuration = Number(videoStream?.duration ?? audioStream?.duration);
  const seconds = Number.isFinite(formatDuration) && formatDuration > 0 ? formatDuration : streamDuration;
  const durationUs =
    kind === 'image' ? 0 : Number.isFinite(seconds) && seconds > 0 ? secondsToMicros(seconds) : 0;
  if (kind !== 'image' && durationUs === 0) {
    throw new UnsupportedMediaError(`${basename(facts.path)}: could not determine duration`);
  }

  let video: ProbedMedia['video'];
  if (videoStream && (kind === 'video' || kind === 'image')) {
    const fps: Rational = parseRational(videoStream.avg_frame_rate) ??
      parseRational(videoStream.r_frame_rate) ?? { num: 30, den: 1 };
    video = {
      width: videoStream.width ?? 0,
      height: videoStream.height ?? 0,
      fps: fps.num / fps.den > 240 ? { num: 30, den: 1 } : fps,
      codec: videoStream.codec_name ?? 'unknown',
      rotation: normalizeRotation(videoStream),
      hasAlpha: hasAlpha(videoStream.pix_fmt),
    };
    if (video.width <= 0 || video.height <= 0) {
      throw new UnsupportedMediaError(`${basename(facts.path)}: invalid frame size`);
    }
  }

  const audio: ProbedMedia['audio'] =
    audioStream && kind !== 'image'
      ? {
          channels: audioStream.channels ?? 2,
          sampleRate: Number(audioStream.sample_rate) || 48000,
          codec: audioStream.codec_name ?? 'unknown',
        }
      : undefined;

  const needsProxy = needsProxyFor(
    ext,
    kind,
    video ? { codec: video.codec, pixFmt: videoStream?.pix_fmt } : undefined,
  );

  return {
    kind,
    path: facts.path,
    name: basename(facts.path),
    fileSize: facts.fileSize,
    mtimeMs: facts.mtimeMs,
    durationUs,
    video,
    audio,
    cacheKey: facts.cacheKey,
    proxyStatus: needsProxy ? 'pending' : 'none',
    status: 'online',
    needsProxy,
  };
}

export { displaySize } from '@shared/mediaInfo';
