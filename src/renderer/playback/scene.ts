/**
 * Pure scene evaluation: which clips are visible/audible at a time, and with what parameters.
 * Shared by the preview engine; the export builder applies the same rules (layout.ts).
 */
import type { Micros } from '@shared/time';
import type { Clip, MediaAsset, Sequence, Track } from '@shared/types/project';
import { displaySize } from '@shared/mediaInfo';
import {
  clipGeometry,
  dbToGain,
  evalProp,
  fadeGain,
  resolveTransform,
  type ClipGeometry,
} from '@shared/render/layout';
import { clipEnd } from '../core/timeline/query';

export interface VisualLayer {
  clip: Clip;
  asset: MediaAsset | null;
  /** Source time in seconds for media clips. */
  mediaTime: number;
  geometry: ClipGeometry;
}

export interface AudioVoice {
  clip: Clip;
  asset: MediaAsset;
  track: Track;
  mediaTime: number;
  /** Linear gain including clip volume, fades, track volume, mute/solo. */
  gain: number;
  pan: number;
}

const covers = (c: Clip, t: Micros) => c.enabled && c.start <= t && t < clipEnd(c);

export function mediaTimeAt(c: Clip, t: Micros): number {
  if (c.type !== 'media') return 0;
  return (c.sourceIn + (t - c.start) * c.speed) / 1e6;
}

/** Visible layers at `t`, bottom (V1) first. */
export function visualLayersAt(
  seq: Sequence,
  media: Record<string, MediaAsset>,
  t: Micros,
  frameW: number,
  frameH: number,
): VisualLayer[] {
  const out: VisualLayer[] = [];
  for (const track of seq.tracks) {
    if (track.kind !== 'video' || track.hidden) continue;
    const c = track.clips.find((x) => covers(x, t));
    if (!c) continue;
    const tRel = t - c.start;
    const tr = resolveTransform(c.transform, tRel);
    if (tr.opacity <= 0) continue;
    if (c.type === 'media') {
      const asset = media[c.mediaId] ?? null;
      if (!asset || asset.kind === 'audio') continue;
      const size = asset.video ? displaySize(asset.video) : { width: frameW, height: frameH };
      out.push({
        clip: c,
        asset,
        mediaTime: mediaTimeAt(c, t),
        geometry: clipGeometry(tr, size.width, size.height, frameW, frameH, c.fitMode),
      });
    } else if (c.type === 'color') {
      out.push({
        clip: c,
        asset: null,
        mediaTime: 0,
        geometry: clipGeometry(tr, frameW, frameH, frameW, frameH, 'stretch'),
      });
    }
  }
  return out;
}

/** Audible voices at `t` (audio-track clips only; video-track clips carry no audio, D-012). */
export function audioVoicesAt(seq: Sequence, media: Record<string, MediaAsset>, t: Micros): AudioVoice[] {
  const audioTracks = seq.tracks.filter((tr) => tr.kind === 'audio');
  const anySolo = audioTracks.some((tr) => tr.solo);
  const out: AudioVoice[] = [];
  for (const track of audioTracks) {
    const c = track.clips.find((x) => covers(x, t));
    if (!c || c.type !== 'media' || !c.audio) continue;
    const asset = media[c.mediaId];
    if (!asset?.audio) continue;
    out.push({ clip: c, asset, track, mediaTime: mediaTimeAt(c, t), ...voiceMix(c, track, t, anySolo) });
  }
  return out;
}

export function voiceMix(c: Clip, track: Track, t: Micros, anySolo: boolean): { gain: number; pan: number } {
  const a = c.audio;
  if (!a) return { gain: 0, pan: 0 };
  const silent = a.muted || track.muted || (anySolo && !track.solo);
  const tRel = t - c.start;
  const gain = silent
    ? 0
    : dbToGain(evalProp(a.volumeDb, tRel)) *
      fadeGain(tRel, c.duration, a.fadeIn, a.fadeOut) *
      dbToGain(track.volumeDb);
  const pan = Math.max(-1, Math.min(1, evalProp(a.pan, tRel) + track.pan));
  return { gain, pan };
}

/** Media clips (with their track) that start within `[t, t + lookahead)` or cover `t`. */
export function clipsNear(
  seq: Sequence,
  t: Micros,
  lookahead: Micros,
  kind: Track['kind'],
): { clip: Clip; track: Track }[] {
  const out: { clip: Clip; track: Track }[] = [];
  for (const track of seq.tracks) {
    if (track.kind !== kind || (kind === 'video' && track.hidden)) continue;
    for (const c of track.clips) {
      if (c.type !== 'media' || !c.enabled) continue;
      if (clipEnd(c) > t && c.start < t + lookahead) out.push({ clip: c, track });
    }
  }
  return out;
}
