/**
 * Timeline operations (spec §6 invariants, §3.4). Pure functions that mutate a Sequence
 * (normally an Immer draft inside a Command). Callers pass frame-aligned times.
 *
 * Invariants kept by every op (checked by validateSequence, unit-tested):
 *  1. clips on a track are sorted by start and never overlap
 *  2. media clips never extend past their source media
 *  3. clip starts and ends are frame-aligned
 *  4. linked clips have identical start and duration
 *  5. transitions only join two adjacent clips on the same track
 */
import { createMediaClip, createTrack, nextTrackName } from '@shared/factories';
import { assetHasAudio, assetHasVideo } from '@shared/mediaInfo';
import {
  framesToMicros,
  frameDuration,
  microsToFrames,
  snapToFrame,
  type Micros,
  type Rational,
} from '@shared/time';
import type { Clip, ID, MediaAsset, Sequence, Track, TrackKind } from '@shared/types/project';
import {
  clipEnd,
  findClip,
  headHandle,
  maxTimelineDuration,
  ordinalOf,
  tracksOfKind,
  withLinked,
} from './query';

export interface OpContext {
  fps: Rational;
  media: Record<ID, MediaAsset>;
  newId: () => ID;
}

export const DEFAULT_IMAGE_DURATION: Micros = 5_000_000;

const floorFrame = (t: number, fps: Rational): Micros => framesToMicros(microsToFrames(t, fps), fps);
const ceilFrame = (t: number, fps: Rational): Micros => {
  const f = floorFrame(t, fps);
  return f >= t ? f : framesToMicros(microsToFrames(t, fps) + 1, fps);
};

function cloneClip(c: Clip): Clip {
  return JSON.parse(JSON.stringify(c)) as Clip;
}

function shiftKeyframes(c: Clip, by: Micros): void {
  const shift = (p: { keyframes: { time: Micros }[] }) => {
    for (const k of p.keyframes) k.time -= by;
  };
  const t = c.transform;
  [
    t.positionX,
    t.positionY,
    t.scaleX,
    t.scaleY,
    t.rotation,
    t.anchorX,
    t.anchorY,
    t.opacity,
    t.crop.left,
    t.crop.right,
    t.crop.top,
    t.crop.bottom,
  ].forEach(shift);
  if (c.audio) {
    shift(c.audio.volumeDb);
    shift(c.audio.pan);
  }
  for (const e of c.effects) {
    for (const v of Object.values(e.params)) if (typeof v === 'object') shift(v);
  }
}

/** Moves a clip's in-point forward by `by` µs of timeline time (keeps content in place). */
function advanceHead(c: Clip, by: Micros): void {
  c.start += by;
  c.duration -= by;
  if (c.type === 'media') c.sourceIn = Math.max(0, c.sourceIn + Math.round(by * c.speed));
  shiftKeyframes(c, by);
}

/** Moves a clip by `d`, snapping both edges to the frame grid (invariant 3). */
function shiftClip(c: Clip, d: Micros, fps: Rational): void {
  const end = snapToFrame(clipEnd(c) + d, fps);
  c.start = snapToFrame(c.start + d, fps);
  c.duration = Math.max(1, end - c.start);
}

function sortTrack(track: Track): void {
  track.clips.sort((a, b) => a.start - b.start);
}

/**
 * Overwrite: removes [start, end) from a track, trimming or splitting clips that overlap it
 * (TL-03 overwrite mode). Returns ids of right-hand pieces created by splits.
 */
export function clearRange(track: Track, start: Micros, end: Micros, ctx: OpContext): void {
  if (end <= start) return;
  const out: Clip[] = [];
  for (const c of track.clips) {
    const cs = c.start;
    const ce = clipEnd(c);
    if (ce <= start || cs >= end) {
      out.push(c);
      continue;
    }
    if (cs < start) {
      const right = ce > end ? cloneClip(c) : null;
      c.duration = start - cs;
      if (c.audio) c.audio.fadeOut = Math.min(c.audio.fadeOut, c.duration);
      out.push(c);
      if (right) {
        right.id = ctx.newId();
        advanceHead(right, end - cs);
        if (right.audio) right.audio.fadeIn = 0;
        out.push(right);
      }
    } else if (ce > end) {
      advanceHead(c, end - cs);
      if (c.audio) c.audio.fadeIn = Math.min(c.audio.fadeIn, c.duration);
      out.push(c);
    }
    // else: fully covered → removed
  }
  track.clips = out;
  sortTrack(track);
}

function placeClip(track: Track, clip: Clip, ctx: OpContext): void {
  clearRange(track, clip.start, clipEnd(clip), ctx);
  track.clips.push(clip);
  sortTrack(track);
}

/** Invariant 4: regroup linked clips that no longer line up; dissolve lone members. */
export function normalizeLinks(seq: Sequence, ctx: OpContext): void {
  const groups = new Map<ID, Clip[]>();
  for (const t of seq.tracks) {
    for (const c of t.clips) {
      if (!c.linkGroupId) continue;
      const list = groups.get(c.linkGroupId) ?? [];
      list.push(c);
      groups.set(c.linkGroupId, list);
    }
  }
  for (const [groupId, members] of groups) {
    const byKey = new Map<string, Clip[]>();
    for (const c of members) {
      const key = `${c.start}:${c.duration}`;
      byKey.set(key, [...(byKey.get(key) ?? []), c]);
    }
    let first = true;
    for (const list of byKey.values()) {
      if (list.length < 2) {
        for (const c of list) delete c.linkGroupId;
        continue;
      }
      const id = first ? groupId : ctx.newId();
      first = false;
      for (const c of list) c.linkGroupId = id;
    }
  }
}

/** Invariant 5: drop transitions whose clips are gone or no longer adjacent. */
export function normalizeTransitions(seq: Sequence): void {
  for (const track of seq.tracks) {
    if (track.transitions.length === 0) continue;
    track.transitions = track.transitions.filter((tr) => {
      const ia = track.clips.findIndex((c) => c.id === tr.clipAId);
      const b = track.clips[ia + 1];
      return ia >= 0 && b?.id === tr.clipBId && clipEnd(track.clips[ia]!) === b.start;
    });
  }
}

function finish(seq: Sequence, ctx: OpContext): void {
  normalizeLinks(seq, ctx);
  normalizeTransitions(seq);
}

// ---------------------------------------------------------------------------------------------

/**
 * TL-03: moves clips (and their linked partners) by `delta` in time and `trackDelta` tracks
 * (applied to clips whose track kind is `trackKind`; partners of the other kind keep their track).
 * Overwrites whatever is under the destination. Returns false (no change) if the move is invalid.
 */
export function moveClips(
  seq: Sequence,
  ids: Iterable<ID>,
  delta: Micros,
  trackDelta: number,
  trackKind: TrackKind | null,
  ctx: OpContext,
): boolean {
  const moving = withLinked(seq, ids);
  const locs = [...moving].map((id) => findClip(seq, id)).filter((l) => l !== null);
  if (locs.length === 0 || locs.some((l) => l.track.locked)) return false;
  const minStart = Math.min(...locs.map((l) => l.clip.start));
  const d = Math.max(delta, -minStart);

  const plan: { clip: Clip; target: Track }[] = [];
  for (const l of locs) {
    let target = l.track;
    if (trackDelta !== 0 && l.track.kind === trackKind) {
      const same = tracksOfKind(seq, l.track.kind);
      const t = same[ordinalOf(seq, l.trackIndex) + trackDelta];
      if (!t || t.locked) return false;
      target = t;
    }
    plan.push({ clip: l.clip, target });
  }
  if (d === 0 && plan.every((p, i) => p.target === locs[i]!.track)) return false;

  for (const l of locs) l.track.clips = l.track.clips.filter((c) => c.id !== l.clip.id);
  plan.sort((a, b) => a.clip.start - b.clip.start);
  for (const p of plan) {
    shiftClip(p.clip, d, ctx.fps);
    placeClip(p.target, p.clip, ctx);
  }
  finish(seq, ctx);
  return true;
}

/**
 * TL-04: trims the start or end edge of a clip (and its linked partners) by `delta`.
 * The trim is clamped so it never passes the source media, a neighbouring clip, time 0,
 * or makes the clip shorter than one frame. Returns the delta actually applied.
 */
export function trimClip(
  seq: Sequence,
  id: ID,
  edge: 'start' | 'end',
  delta: Micros,
  ctx: OpContext,
): Micros {
  const group = [...withLinked(seq, [id])].map((cid) => findClip(seq, cid)).filter((l) => l !== null);
  if (group.length === 0 || group.some((l) => l.track.locked)) return 0;
  const groupIds = new Set(group.map((l) => l.clip.id));
  const minDur = frameDuration(ctx.fps);
  let lo = -Infinity;
  let hi = Infinity;
  for (const { track, clip, clipIndex } of group) {
    const prev = track.clips
      .slice(0, clipIndex)
      .reverse()
      .find((c) => !groupIds.has(c.id));
    const next = track.clips.slice(clipIndex + 1).find((c) => !groupIds.has(c.id));
    if (edge === 'start') {
      const earliest = Math.max(0, clip.start - headHandle(clip, ctx.media), prev ? clipEnd(prev) : 0);
      lo = Math.max(lo, ceilFrame(earliest, ctx.fps) - clip.start);
      hi = Math.min(hi, clipEnd(clip) - minDur - clip.start);
    } else {
      const latest = Math.min(
        clip.start + maxTimelineDuration(clip, ctx.media),
        next ? next.start : Infinity,
      );
      hi = Math.min(hi, (Number.isFinite(latest) ? floorFrame(latest, ctx.fps) : Infinity) - clipEnd(clip));
      lo = Math.max(lo, clip.start + minDur - clipEnd(clip));
    }
  }
  if (lo > hi) return 0;
  const d = Math.max(lo, Math.min(hi, delta));
  if (d === 0 || !Number.isFinite(d)) return 0;
  for (const { clip } of group) {
    if (edge === 'start') advanceHead(clip, snapToFrame(clip.start + d, ctx.fps) - clip.start);
    else clip.duration = snapToFrame(clipEnd(clip) + d, ctx.fps) - clip.start;
    if (clip.audio) {
      clip.audio.fadeIn = Math.min(clip.audio.fadeIn, clip.duration);
      clip.audio.fadeOut = Math.min(clip.audio.fadeOut, clip.duration);
    }
  }
  finish(seq, ctx);
  return d;
}

/**
 * TL-05: splits the given clips (and linked partners) at time `t`.
 * Returns the ids of the new right-hand pieces.
 */
export function splitClips(seq: Sequence, ids: Iterable<ID>, t: Micros, ctx: OpContext): ID[] {
  const targets = withLinked(seq, ids);
  const newGroups = new Map<ID, ID>();
  const created: ID[] = [];
  for (const track of seq.tracks) {
    if (track.locked) continue;
    const out: Clip[] = [];
    for (const c of track.clips) {
      out.push(c);
      if (!targets.has(c.id) || c.start >= t || clipEnd(c) <= t) continue;
      const right = cloneClip(c);
      right.id = ctx.newId();
      c.duration = t - c.start;
      advanceHead(right, t - right.start);
      if (c.audio) c.audio.fadeOut = 0;
      if (right.audio) right.audio.fadeIn = 0;
      if (c.linkGroupId) {
        if (!newGroups.has(c.linkGroupId)) newGroups.set(c.linkGroupId, ctx.newId());
        right.linkGroupId = newGroups.get(c.linkGroupId);
      }
      out.push(right);
      created.push(right.id);
    }
    track.clips = out;
  }
  if (created.length > 0) finish(seq, ctx);
  return created;
}

/** Clips under `t` on unlocked tracks (split target when nothing is selected). */
export function clipsAtTime(seq: Sequence, t: Micros): ID[] {
  const ids: ID[] = [];
  for (const track of seq.tracks) {
    if (track.locked) continue;
    for (const c of track.clips) if (c.start < t && t < clipEnd(c)) ids.push(c.id);
  }
  return ids;
}

/** TL-06: delete, leaving a gap. Linked partners are deleted too. */
export function deleteClips(seq: Sequence, ids: Iterable<ID>, ctx: OpContext): number {
  const del = withLinked(seq, ids);
  let n = 0;
  for (const track of seq.tracks) {
    if (track.locked) continue;
    const before = track.clips.length;
    track.clips = track.clips.filter((c) => !del.has(c.id));
    n += before - track.clips.length;
  }
  if (n > 0) finish(seq, ctx);
  return n;
}

/** TL-06: ripple delete — delete and close the gap on each affected track. */
export function rippleDelete(seq: Sequence, ids: Iterable<ID>, ctx: OpContext): number {
  const del = withLinked(seq, ids);
  let n = 0;
  for (const track of seq.tracks) {
    if (track.locked) continue;
    const removed = track.clips.filter((c) => del.has(c.id));
    if (removed.length === 0) continue;
    n += removed.length;
    const kept = track.clips.filter((c) => !del.has(c.id));
    for (const c of kept) {
      let shift = 0;
      for (const r of removed) if (clipEnd(r) <= c.start) shift += r.duration;
      if (shift > 0) shiftClip(c, -shift, ctx.fps);
    }
    track.clips = kept;
    sortTrack(track);
  }
  if (n > 0) finish(seq, ctx);
  return n;
}

export interface ClipboardItem {
  trackIndex: number;
  clip: Clip;
}

/** Copies clips (with linked partners) for the clipboard (TL-12). */
export function copyClips(seq: Sequence, ids: Iterable<ID>): ClipboardItem[] {
  const all = withLinked(seq, ids);
  const items: ClipboardItem[] = [];
  seq.tracks.forEach((track, trackIndex) => {
    for (const c of track.clips) if (all.has(c.id)) items.push({ trackIndex, clip: cloneClip(c) });
  });
  return items;
}

/**
 * TL-12: pastes clipboard clips so the earliest one starts at `t`, each on its original track
 * (or the first unlocked track of the same kind). Overwrites. Returns the new clip ids.
 */
export function pasteClips(seq: Sequence, items: ClipboardItem[], t: Micros, ctx: OpContext): ID[] {
  if (items.length === 0) return [];
  const base = Math.min(...items.map((i) => i.clip.start));
  const groupMap = new Map<ID, ID>();
  const created: ID[] = [];
  for (const item of [...items].sort((a, b) => a.clip.start - b.clip.start)) {
    const src = seq.tracks[item.trackIndex];
    const kind: TrackKind =
      src?.kind ??
      (item.clip.type === 'media' && ctx.media[item.clip.mediaId]?.kind === 'audio' ? 'audio' : 'video');
    const target = src && !src.locked ? src : seq.tracks.find((tr) => tr.kind === kind && !tr.locked);
    if (!target) continue;
    const clip = cloneClip(item.clip);
    clip.id = ctx.newId();
    clip.start = item.clip.start;
    shiftClip(clip, t - base, ctx.fps);
    if (clip.linkGroupId) {
      if (!groupMap.has(clip.linkGroupId)) groupMap.set(clip.linkGroupId, ctx.newId());
      clip.linkGroupId = groupMap.get(clip.linkGroupId);
    }
    placeClip(target, clip, ctx);
    created.push(clip.id);
  }
  finish(seq, ctx);
  return created;
}

/** TL-13: link clips that line up exactly; returns false if they do not. */
export function linkClips(seq: Sequence, ids: ID[], ctx: OpContext): boolean {
  const clips = ids.map((id) => findClip(seq, id)?.clip).filter((c): c is Clip => !!c);
  if (clips.length < 2) return false;
  const first = clips[0]!;
  if (!clips.every((c) => c.start === first.start && c.duration === first.duration)) return false;
  const group = ctx.newId();
  for (const c of clips) c.linkGroupId = group;
  return true;
}

/** TL-13 / AUD-05: unlink (detach) clips from their groups. */
export function unlinkClips(seq: Sequence, ids: Iterable<ID>): number {
  const all = withLinked(seq, ids);
  let n = 0;
  for (const id of all) {
    const c = findClip(seq, id)?.clip;
    if (c?.linkGroupId) {
      delete c.linkGroupId;
      n++;
    }
  }
  return n;
}

export function setClipsEnabled(seq: Sequence, ids: Iterable<ID>, enabled: boolean): void {
  for (const id of withLinked(seq, ids)) {
    const c = findClip(seq, id)?.clip;
    if (c) c.enabled = enabled;
  }
}

/** TL-21: closes all gaps on a track. */
export function closeGaps(seq: Sequence, trackId: ID, ctx: OpContext): void {
  const track = seq.tracks.find((t) => t.id === trackId);
  if (!track || track.locked) return;
  let cursor = 0;
  for (const c of track.clips) {
    if (c.start !== cursor) shiftClip(c, cursor - c.start, ctx.fps);
    cursor = clipEnd(c);
  }
  finish(seq, ctx);
}

// ---------------------------------------------------------------------------------------------
// Tracks (TL-01, TL-14)

/** Adds a track after the last track of its kind (video tracks stay before audio tracks). */
export function addTrack(seq: Sequence, kind: TrackKind, ctx: OpContext): Track {
  const track = createTrack(kind, nextTrackName(seq.tracks, kind));
  track.id = ctx.newId();
  const lastOfKind = seq.tracks.map((t) => t.kind).lastIndexOf(kind);
  const at = lastOfKind >= 0 ? lastOfKind + 1 : kind === 'video' ? 0 : seq.tracks.length;
  seq.tracks.splice(at, 0, track);
  return track;
}

export function removeTrack(seq: Sequence, trackId: ID, ctx: OpContext): boolean {
  const i = seq.tracks.findIndex((t) => t.id === trackId);
  if (i < 0) return false;
  const kind = seq.tracks[i]!.kind;
  if (tracksOfKind(seq, kind).length <= 1) return false; // keep at least one of each kind
  seq.tracks.splice(i, 1);
  finish(seq, ctx);
  return true;
}

/** Reorders a track among tracks of its kind; direction +1 = up (higher video track). */
export function moveTrack(seq: Sequence, trackId: ID, direction: 1 | -1): boolean {
  const i = seq.tracks.findIndex((t) => t.id === trackId);
  const track = seq.tracks[i];
  if (!track) return false;
  // Video: index 0 is V1 (bottom), so "up" is +1. Audio: A1 is first, "up" (towards video) is -1.
  const j = track.kind === 'video' ? i + direction : i - direction;
  const other = seq.tracks[j];
  if (!other || other.kind !== track.kind) return false;
  seq.tracks[i] = other;
  seq.tracks[j] = track;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Adding media (TL-02)

function ensureTrack(seq: Sequence, kind: TrackKind, ordinal: number, ctx: OpContext): Track {
  let list = tracksOfKind(seq, kind);
  while (list.length <= ordinal) {
    addTrack(seq, kind, ctx);
    list = tracksOfKind(seq, kind);
  }
  return list[ordinal]!;
}

/** Default timeline duration for a media file (approximate; see clipSpan for exact placement). */
export function defaultClipDuration(asset: MediaAsset, fps: Rational): Micros {
  if (asset.kind === 'image') return DEFAULT_IMAGE_DURATION;
  return Math.max(frameDuration(fps), floorFrame(asset.durationUs, fps));
}

/** Duration of a whole-media clip starting at `start`, so that its end lands on a frame. */
export function clipSpan(start: Micros, asset: MediaAsset, fps: Rational): Micros {
  const startFrame = microsToFrames(start, fps);
  const frames =
    asset.kind === 'image'
      ? microsToFrames(DEFAULT_IMAGE_DURATION, fps)
      : Math.max(1, microsToFrames(asset.durationUs, fps));
  let end = framesToMicros(startFrame + frames, fps);
  // Rounding may push the end 1 µs past the source; drop a frame in that case (invariant 2).
  if (asset.kind !== 'image' && end - start > asset.durationUs && frames > 1) {
    end = framesToMicros(startFrame + frames - 1, fps);
  }
  return end - start;
}

/**
 * TL-02: places media at `start` on the track at `trackIndex` (overwrite). A video with audio
 * creates a linked video + audio pair on the tracks with the same number (V2 ↔ A2).
 * Returns the created clip ids (empty if the target is locked).
 */
export function addMediaClips(
  seq: Sequence,
  asset: MediaAsset,
  trackIndex: number,
  start: Micros,
  ctx: OpContext,
): ID[] {
  const dropTrack = seq.tracks[trackIndex];
  const ordinal = dropTrack ? ordinalOf(seq, trackIndex) : 0;
  const hasVideo = assetHasVideo(asset);
  const hasAudio = assetHasAudio(asset);
  const videoTrack = hasVideo
    ? dropTrack?.kind === 'video'
      ? dropTrack
      : ensureTrack(seq, 'video', ordinal, ctx)
    : null;
  const audioTrack = hasAudio
    ? dropTrack?.kind === 'audio'
      ? dropTrack
      : ensureTrack(seq, 'audio', hasVideo ? ordinal : 0, ctx)
    : null;
  if (videoTrack?.locked || audioTrack?.locked) return [];
  const duration = clipSpan(start, asset, ctx.fps);
  const linkGroupId = videoTrack && audioTrack ? ctx.newId() : undefined;
  const ids: ID[] = [];
  if (videoTrack) {
    const clip = createMediaClip(asset, { start, duration, withAudio: false, linkGroupId });
    clip.id = ctx.newId();
    placeClip(videoTrack, clip, ctx);
    ids.push(clip.id);
  }
  if (audioTrack) {
    const clip = createMediaClip(asset, { start, duration, withAudio: true, linkGroupId });
    clip.id = ctx.newId();
    placeClip(audioTrack, clip, ctx);
    ids.push(clip.id);
  }
  finish(seq, ctx);
  return ids;
}

// ---------------------------------------------------------------------------------------------

/** Returns a list of invariant violations (empty = valid). Used by tests and debug checks. */
export function validateSequence(seq: Sequence, media: Record<ID, MediaAsset>, fps: Rational): string[] {
  const errors: string[] = [];
  const aligned = (t: Micros) => framesToMicros(microsToFrames(t, fps), fps) === t;
  const groups = new Map<ID, Clip[]>();
  let videoSeen = true;
  for (const track of seq.tracks) {
    if (track.kind === 'audio') videoSeen = false;
    else if (!videoSeen) errors.push(`video track ${track.name} after an audio track`);
    track.clips.forEach((c, i) => {
      const prev = track.clips[i - 1];
      if (prev && c.start < clipEnd(prev)) errors.push(`${track.name}: ${c.id} overlaps ${prev.id}`);
      if (prev && c.start < prev.start) errors.push(`${track.name}: clips not sorted`);
      if (!Number.isInteger(c.start) || !Number.isInteger(c.duration))
        errors.push(`${c.id}: non-integer time`);
      if (!aligned(c.start) || !aligned(clipEnd(c))) errors.push(`${c.id}: not frame-aligned`);
      if (c.duration <= 0) errors.push(`${c.id}: non-positive duration`);
      if (c.start < 0) errors.push(`${c.id}: negative start`);
      if (c.type === 'media') {
        const a = media[c.mediaId];
        if (a && a.kind !== 'image' && c.sourceIn + c.duration * c.speed > a.durationUs + 1) {
          errors.push(`${c.id}: extends past source media`);
        }
        if (c.sourceIn < 0) errors.push(`${c.id}: negative sourceIn`);
      }
      if (c.linkGroupId) groups.set(c.linkGroupId, [...(groups.get(c.linkGroupId) ?? []), c]);
    });
    for (const tr of track.transitions) {
      const ia = track.clips.findIndex((c) => c.id === tr.clipAId);
      if (ia < 0 || track.clips[ia + 1]?.id !== tr.clipBId)
        errors.push(`transition ${tr.id}: clips not adjacent`);
    }
  }
  for (const [g, list] of groups) {
    if (list.length < 2) errors.push(`link group ${g} has one member`);
    if (!list.every((c) => c.start === list[0]!.start && c.duration === list[0]!.duration)) {
      errors.push(`link group ${g} out of sync`);
    }
  }
  return errors;
}
