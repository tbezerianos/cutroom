/** Read-only timeline queries. Pure. */
import type { Clip, ID, MediaAsset, Sequence, Track, TrackKind } from '@shared/types/project';
import type { Micros } from '@shared/time';

export const clipEnd = (c: Pick<Clip, 'start' | 'duration'>): Micros => c.start + c.duration;

export interface ClipLocation {
  track: Track;
  trackIndex: number;
  clip: Clip;
  clipIndex: number;
}

export function findClip(seq: Sequence, id: ID): ClipLocation | null {
  for (let trackIndex = 0; trackIndex < seq.tracks.length; trackIndex++) {
    const track = seq.tracks[trackIndex]!;
    const clipIndex = track.clips.findIndex((c) => c.id === id);
    if (clipIndex >= 0) return { track, trackIndex, clip: track.clips[clipIndex]!, clipIndex };
  }
  return null;
}

export function allClips(seq: Sequence): Clip[] {
  return seq.tracks.flatMap((t) => t.clips);
}

/** The ids plus every clip linked to them (TL-13: linked clips act together). */
export function withLinked(seq: Sequence, ids: Iterable<ID>): Set<ID> {
  const result = new Set(ids);
  const groups = new Set<ID>();
  for (const id of result) {
    const g = findClip(seq, id)?.clip.linkGroupId;
    if (g) groups.add(g);
  }
  if (groups.size === 0) return result;
  for (const c of allClips(seq)) if (c.linkGroupId && groups.has(c.linkGroupId)) result.add(c.id);
  return result;
}

export function sequenceDuration(seq: Sequence): Micros {
  let end = 0;
  for (const t of seq.tracks) {
    const last = t.clips.at(-1);
    if (last) end = Math.max(end, clipEnd(last));
  }
  return end;
}

export function tracksOfKind(seq: Sequence, kind: TrackKind): Track[] {
  return seq.tracks.filter((t) => t.kind === kind);
}

/** Index among tracks of the same kind (V1 → 0, A2 → 1). */
export function ordinalOf(seq: Sequence, trackIndex: number): number {
  const track = seq.tracks[trackIndex];
  if (!track) return -1;
  let n = 0;
  for (let i = 0; i < trackIndex; i++) if (seq.tracks[i]!.kind === track.kind) n++;
  return n;
}

/** Clip under time `t` on a track (start inclusive, end exclusive). */
export function clipAt(track: Track, t: Micros): Clip | null {
  for (const c of track.clips) {
    if (c.start <= t && t < clipEnd(c)) return c;
    if (c.start > t) break;
  }
  return null;
}

/** Sorted unique clip boundaries (for ↑/↓ edit-point navigation). */
export function editPoints(seq: Sequence): Micros[] {
  const pts = new Set<Micros>([0]);
  for (const c of allClips(seq)) {
    pts.add(c.start);
    pts.add(clipEnd(c));
  }
  return [...pts].sort((a, b) => a - b);
}

/** Longest the clip may be on the timeline given its source media (TL-04, invariant 2). */
export function maxTimelineDuration(clip: Clip, media: Record<ID, MediaAsset>): number {
  if (clip.type !== 'media') return Infinity;
  const asset = media[clip.mediaId];
  if (!asset || asset.kind === 'image') return Infinity;
  return (asset.durationUs - clip.sourceIn) / clip.speed;
}

/** How far the clip's start may move left while trimming (source handle before sourceIn). */
export function headHandle(clip: Clip, media: Record<ID, MediaAsset>): number {
  if (clip.type !== 'media') return Infinity;
  const asset = media[clip.mediaId];
  if (!asset || asset.kind === 'image') return Infinity;
  return clip.sourceIn / clip.speed;
}
