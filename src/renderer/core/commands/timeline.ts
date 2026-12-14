/**
 * Timeline commands (spec §7.3). Each wraps a pure op from core/timeline/ops.ts and applies it
 * to the project's active sequence. Ops that create clips report the new ids through `out`.
 */
import { newId } from '@shared/factories';
import { snapToFrame, type Micros } from '@shared/time';
import type {
  ClipAudio,
  FitMode,
  ID,
  MediaAsset,
  Project,
  Sequence,
  Track,
  TrackKind,
} from '@shared/types/project';
import * as ops from '../timeline/ops';
import { findClip, withLinked } from '../timeline/query';
import { command, type Command } from './Command';

export interface CommandOutput {
  ids: ID[];
  /** Applied amount for trims. */
  applied?: Micros;
}

function seqOf(draft: Project): Sequence {
  const seq = draft.sequences[draft.activeSequenceId];
  if (!seq) throw new Error('Active sequence missing');
  return seq;
}

function ctxOf(draft: Project): ops.OpContext {
  return { fps: draft.settings.fps, media: draft.media, newId };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function addMediaToTimeline(
  assets: MediaAsset[],
  trackIndex: number,
  start: Micros,
  out: CommandOutput = { ids: [] },
): Command {
  return command(plural(assets.length, 'Add Clip', 'Add Clips'), (draft) => {
    const seq = seqOf(draft);
    const ctx = ctxOf(draft);
    out.ids = [];
    let t = snapToFrame(start, ctx.fps);
    for (const a of assets) {
      const asset = draft.media[a.id];
      if (!asset) continue;
      const ids = ops.addMediaClips(seq, asset, trackIndex, t, ctx);
      out.ids.push(...ids);
      t += ops.clipSpan(t, asset, ctx.fps);
    }
  });
}

export function moveClips(
  ids: ID[],
  delta: Micros,
  trackDelta: number,
  trackKind: TrackKind | null,
  label = plural(ids.length, 'Move Clip', 'Move Clips'),
): Command {
  return command(label, (draft) => {
    ops.moveClips(seqOf(draft), ids, delta, trackDelta, trackKind, ctxOf(draft));
  });
}

export function trimClip(
  id: ID,
  edge: 'start' | 'end',
  delta: Micros,
  out: CommandOutput = { ids: [] },
): Command {
  return command('Trim Clip', (draft) => {
    out.applied = ops.trimClip(seqOf(draft), id, edge, delta, ctxOf(draft));
  });
}

export function splitClips(ids: ID[] | null, t: Micros, out: CommandOutput = { ids: [] }): Command {
  return command('Split Clip', (draft) => {
    const seq = seqOf(draft);
    const targets = ids && ids.length > 0 ? ids : ops.clipsAtTime(seq, t);
    out.ids = ops.splitClips(seq, targets, t, ctxOf(draft));
  });
}

export function deleteClips(ids: ID[]): Command {
  return command(plural(ids.length, 'Delete Clip', 'Delete Clips'), (draft) => {
    ops.deleteClips(seqOf(draft), ids, ctxOf(draft));
  });
}

export function rippleDelete(ids: ID[]): Command {
  return command('Ripple Delete', (draft) => {
    ops.rippleDelete(seqOf(draft), ids, ctxOf(draft));
  });
}

export function pasteClips(
  items: ops.ClipboardItem[],
  t: Micros,
  label = 'Paste',
  out: CommandOutput = { ids: [] },
): Command {
  return command(label, (draft) => {
    out.ids = ops.pasteClips(seqOf(draft), items, t, ctxOf(draft));
  });
}

export function linkClips(ids: ID[]): Command {
  return command('Link Clips', (draft) => {
    ops.linkClips(seqOf(draft), ids, ctxOf(draft));
  });
}

export function unlinkClips(ids: ID[], label = 'Unlink Clips'): Command {
  return command(label, (draft) => {
    ops.unlinkClips(seqOf(draft), ids);
  });
}

export function setClipsEnabled(ids: ID[], enabled: boolean): Command {
  return command(enabled ? 'Enable Clip' : 'Disable Clip', (draft) => {
    ops.setClipsEnabled(seqOf(draft), ids, enabled);
  });
}

export function closeGaps(trackId: ID): Command {
  return command('Close Gaps', (draft) => {
    ops.closeGaps(seqOf(draft), trackId, ctxOf(draft));
  });
}

export function addTrack(kind: TrackKind): Command {
  return command(kind === 'video' ? 'Add Video Track' : 'Add Audio Track', (draft) => {
    ops.addTrack(seqOf(draft), kind, ctxOf(draft));
  });
}

export function removeTrack(trackId: ID): Command {
  return command('Delete Track', (draft) => {
    ops.removeTrack(seqOf(draft), trackId, ctxOf(draft));
  });
}

export function moveTrack(trackId: ID, direction: 1 | -1): Command {
  return command('Reorder Track', (draft) => {
    ops.moveTrack(seqOf(draft), trackId, direction);
  });
}

type TrackFlags = Partial<
  Pick<Track, 'name' | 'muted' | 'solo' | 'hidden' | 'locked' | 'height' | 'volumeDb' | 'pan'>
>;

const trackLabel = (patch: TrackFlags): string => {
  if ('name' in patch) return 'Rename Track';
  if ('muted' in patch) return patch.muted ? 'Mute Track' : 'Unmute Track';
  if ('solo' in patch) return patch.solo ? 'Solo Track' : 'Unsolo Track';
  if ('hidden' in patch) return patch.hidden ? 'Hide Track' : 'Show Track';
  if ('locked' in patch) return patch.locked ? 'Lock Track' : 'Unlock Track';
  if ('height' in patch) return 'Resize Track';
  return 'Change Track';
};

export function setTrackProps(trackId: ID, patch: TrackFlags): Command {
  return command(trackLabel(patch), (draft) => {
    const t = seqOf(draft).tracks.find((tr) => tr.id === trackId);
    if (!t) return;
    for (const [k, v] of Object.entries(patch)) {
      if ((t as unknown as Record<string, unknown>)[k] !== v)
        (t as unknown as Record<string, unknown>)[k] = v;
    }
  });
}

export function renameClip(id: ID, name: string): Command {
  return command('Rename Clip', (draft) => {
    const c = findClip(seqOf(draft), id)?.clip;
    if (c && c.name !== name) c.name = name;
  });
}

export function setClipColor(ids: ID[], color: string | undefined): Command {
  return command('Set Clip Color', (draft) => {
    for (const id of ids) {
      const c = findClip(seqOf(draft), id)?.clip;
      if (c) c.color = color;
    }
  });
}

/** Sets In/Out points (seq.inPoint/outPoint); undefined clears them. */
export function setInOut(inPoint: Micros | undefined | null, outPoint: Micros | undefined | null): Command {
  return command(inPoint === undefined && outPoint === undefined ? 'Clear In/Out' : 'Set In/Out', (draft) => {
    const seq = seqOf(draft);
    if (inPoint !== null) {
      if (inPoint === undefined) delete seq.inPoint;
      else seq.inPoint = inPoint;
    }
    if (outPoint !== null) {
      if (outPoint === undefined) delete seq.outPoint;
      else seq.outPoint = outPoint;
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Inspector (INS-*): non-keyframed property edits. `apply` receives each clip draft.

export type TransformKey =
  'positionX' | 'positionY' | 'scaleX' | 'scaleY' | 'rotation' | 'anchorX' | 'anchorY' | 'opacity';

export function setTransformValue(ids: ID[], key: TransformKey, value: number, uniform?: boolean): Command {
  return command('Change Transform', (draft) => {
    const seq = seqOf(draft);
    for (const id of ids) {
      const c = findClip(seq, id)?.clip;
      if (!c) continue;
      c.transform[key].value = value;
      const linked = uniform ?? c.transform.uniformScale;
      if (linked && key === 'scaleX') c.transform.scaleY.value = value;
      if (linked && key === 'scaleY') c.transform.scaleX.value = value;
    }
  });
}

export function setTransformFlags(
  ids: ID[],
  patch: Partial<{ uniformScale: boolean; flipH: boolean; flipV: boolean }>,
): Command {
  return command('Change Transform', (draft) => {
    const seq = seqOf(draft);
    for (const id of ids) {
      const c = findClip(seq, id)?.clip;
      if (!c) continue;
      for (const [k, v] of Object.entries(patch)) {
        (c.transform as unknown as Record<string, unknown>)[k] = v;
      }
    }
  });
}

export function setCrop(ids: ID[], edge: 'left' | 'right' | 'top' | 'bottom', value: number): Command {
  return command('Change Crop', (draft) => {
    const seq = seqOf(draft);
    for (const id of ids) {
      const c = findClip(seq, id)?.clip;
      if (c) c.transform.crop[edge].value = value;
    }
  });
}

export function setFitMode(ids: ID[], fitMode: FitMode): Command {
  return command('Change Fit Mode', (draft) => {
    const seq = seqOf(draft);
    for (const id of ids) {
      const c = findClip(seq, id)?.clip;
      if (c?.type === 'media') c.fitMode = fitMode;
    }
  });
}

export function setClipAudio(
  ids: ID[],
  patch: Partial<{ volumeDb: number; pan: number; muted: boolean; fadeIn: Micros; fadeOut: Micros }>,
): Command {
  return command('Change Audio', (draft) => {
    const seq = seqOf(draft);
    for (const id of ids) {
      const c = findClip(seq, id)?.clip;
      if (!c?.audio) continue;
      const a: ClipAudio = c.audio;
      if (patch.volumeDb !== undefined) a.volumeDb.value = patch.volumeDb;
      if (patch.pan !== undefined) a.pan.value = patch.pan;
      if (patch.muted !== undefined) a.muted = patch.muted;
      if (patch.fadeIn !== undefined) a.fadeIn = Math.min(patch.fadeIn, c.duration);
      if (patch.fadeOut !== undefined) a.fadeOut = Math.min(patch.fadeOut, c.duration);
    }
  });
}

/** INS-09: reset a property group to defaults. */
export function resetClipGroup(ids: ID[], group: 'transform' | 'crop' | 'audio'): Command {
  return command(`Reset ${group[0]!.toUpperCase()}${group.slice(1)}`, (draft) => {
    const seq = seqOf(draft);
    const fresh = (v: number) => ({ value: v, keyframes: [] });
    for (const id of ids) {
      const c = findClip(seq, id)?.clip;
      if (!c) continue;
      const t = c.transform;
      if (group === 'transform') {
        Object.assign(t, {
          positionX: fresh(0),
          positionY: fresh(0),
          scaleX: fresh(1),
          scaleY: fresh(1),
          uniformScale: true,
          rotation: fresh(0),
          anchorX: fresh(0),
          anchorY: fresh(0),
          opacity: fresh(1),
          flipH: false,
          flipV: false,
        });
        if (c.type === 'media') c.fitMode = 'fit';
      } else if (group === 'crop') {
        t.crop = { left: fresh(0), right: fresh(0), top: fresh(0), bottom: fresh(0) };
      } else if (c.audio) {
        c.audio = { volumeDb: fresh(0), pan: fresh(0), muted: false, fadeIn: 0, fadeOut: 0 };
      }
    }
  });
}

/** Ids to act on: the selection expanded with linked partners. */
export function expandSelection(seq: Sequence, ids: ID[]): ID[] {
  return [...withLinked(seq, ids)];
}
