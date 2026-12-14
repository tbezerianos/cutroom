/** Timeline actions for menus, shortcuts and context menus (TL-*). */
import { frameDuration, snapToFrame, type Micros } from '@shared/time';
import type { ID, Sequence } from '@shared/types/project';
import { registerActions } from '../actions';
import * as cmd from '../core/commands/timeline';
import { copyClips } from '../core/timeline/ops';
import {
  allClips,
  clipEnd,
  editPoints,
  findClip,
  sequenceDuration,
  withLinked,
} from '../core/timeline/query';
import { activeSequence, projectActions, useProjectStore } from '../stores/projectStore';
import { playheadTime, seek } from '../stores/playbackStore';
import { ui, useUiStore } from '../stores/uiStore';
import { playbackEngine } from '../playback/PlaybackEngine';
import { MAX_PX_PER_SECOND, MIN_PX_PER_SECOND } from '../components/timeline/geometry';

function seq(): Sequence | null {
  const p = useProjectStore.getState().project;
  return p ? activeSequence(p) : null;
}
const hasProject = () => seq() !== null;
const selection = (): ID[] => {
  const s = seq();
  if (!s) return [];
  // Drop ids that no longer exist (e.g. after undo).
  return useUiStore.getState().selectedClipIds.filter((id) => findClip(s, id));
};
const hasSelection = () => selection().length > 0;

/** Selects clips plus their linked partners (TL-13). */
export function selectClips(ids: ID[], mode: 'replace' | 'add' | 'toggle' = 'replace'): void {
  const s = seq();
  if (!s) return;
  const expanded = [...withLinked(s, ids)];
  const current = new Set(useUiStore.getState().selectedClipIds);
  let next: ID[];
  if (mode === 'replace') next = expanded;
  else if (mode === 'add') next = [...new Set([...current, ...expanded])];
  else {
    const allIn = expanded.every((id) => current.has(id));
    next = allIn
      ? [...current].filter((id) => !expanded.includes(id))
      : [...new Set([...current, ...expanded])];
  }
  ui.set({ selectedClipIds: next, inspectedClipId: ids.at(-1) ?? next.at(-1) ?? null });
}

function split(): void {
  const s = seq();
  if (!s) return;
  const out: cmd.CommandOutput = { ids: [] };
  const ids = selection();
  // TL-05: with nothing selected, split every clip under the playhead on unlocked tracks.
  projectActions.execute(cmd.splitClips(ids.length ? ids : null, playheadTime(), out));
}

function copy(): void {
  const s = seq();
  const ids = selection();
  if (!s || ids.length === 0) return;
  ui.set({ clipboard: copyClips(s, ids) });
}

function paste(): void {
  const items = useUiStore.getState().clipboard;
  if (items.length === 0) return;
  const out: cmd.CommandOutput = { ids: [] };
  projectActions.execute(cmd.pasteClips(items, playheadTime(), 'Paste', out));
  selectClips(out.ids);
}

function duplicate(): void {
  const s = seq();
  const ids = selection();
  if (!s || ids.length === 0) return;
  const items = copyClips(s, ids);
  const end = Math.max(...items.map((i) => clipEnd(i.clip)));
  const out: cmd.CommandOutput = { ids: [] };
  projectActions.execute(cmd.pasteClips(items, end, 'Duplicate', out));
  selectClips(out.ids);
}

function toggleLink(): void {
  const s = seq();
  const ids = selection();
  if (!s || ids.length === 0) return;
  const clips = ids.map((id) => findClip(s, id)?.clip).filter((c) => c !== undefined);
  const anyLinked = clips.some((c) => c.linkGroupId);
  if (anyLinked) {
    projectActions.execute(cmd.unlinkClips(ids));
    return;
  }
  const first = clips[0];
  if (
    !first ||
    clips.length < 2 ||
    !clips.every((c) => c.start === first.start && c.duration === first.duration)
  ) {
    ui.toast('To link clips, select clips that start and end at the same time', 'warning');
    return;
  }
  projectActions.execute(cmd.linkClips(ids));
}

function gotoEdit(dir: 1 | -1): void {
  const s = seq();
  if (!s) return;
  const t = playheadTime();
  const pts = editPoints(s);
  const target = dir > 0 ? pts.find((p) => p > t) : [...pts].reverse().find((p) => p < t);
  if (target !== undefined) seek(target);
}

function stepFrames(n: number): void {
  const p = useProjectStore.getState().project;
  if (!p) return;
  seek(playheadTime() + n * frameDuration(p.settings.fps));
}

export function setZoom(pxPerSecond: number, anchorX?: number): void {
  const { pxPerSecond: old, scrollX } = useUiStore.getState();
  const pps = Math.max(MIN_PX_PER_SECOND, Math.min(MAX_PX_PER_SECOND, pxPerSecond));
  // Keep the time under the anchor (pointer or playhead) fixed on screen.
  const ax = anchorX ?? (playheadTime() / 1e6) * old - scrollX;
  const tAtAnchor = (ax + scrollX) / old;
  ui.set({ pxPerSecond: pps, scrollX: Math.max(0, tAtAnchor * pps - ax) });
}

/** Width of the visible timeline area, reported by the canvas. */
export const timelineView = { width: 1000 };

export function zoomToFit(): void {
  const s = seq();
  if (!s) return;
  const dur = Math.max(sequenceDuration(s), 1_000_000) / 1e6;
  const pps = Math.max(MIN_PX_PER_SECOND, Math.min(MAX_PX_PER_SECOND, (timelineView.width - 40) / dur));
  ui.set({ pxPerSecond: pps, scrollX: 0 });
}

function setInOut(which: 'in' | 'out'): void {
  const s = seq();
  if (!s) return;
  const t = playheadTime();
  if (which === 'in')
    projectActions.execute(cmd.setInOut(t, s.outPoint !== undefined && s.outPoint <= t ? undefined : null));
  else projectActions.execute(cmd.setInOut(s.inPoint !== undefined && s.inPoint >= t ? undefined : null, t));
}

export function deleteSelection(ripple: boolean): void {
  const ids = selection();
  if (ids.length === 0) return;
  projectActions.execute(ripple ? cmd.rippleDelete(ids) : cmd.deleteClips(ids));
  ui.selectClips([]);
}

export function snapTimeToFrame(t: Micros): Micros {
  const p = useProjectStore.getState().project;
  return p ? snapToFrame(t, p.settings.fps) : t;
}

export function registerTimelineActions(): void {
  registerActions({
    'clip.split': { run: split, enabled: hasProject },
    'edit.delete': { run: () => deleteSelection(false), enabled: hasSelection },
    'edit.rippleDelete': { run: () => deleteSelection(true), enabled: hasSelection },
    'edit.copy': { run: copy, enabled: hasSelection },
    'edit.cut': {
      run: () => {
        copy();
        deleteSelection(false);
      },
      enabled: hasSelection,
    },
    'edit.paste': { run: paste, enabled: () => hasProject() && useUiStore.getState().clipboard.length > 0 },
    'edit.duplicate': { run: duplicate, enabled: hasSelection },
    'edit.selectAll': {
      run: () => {
        const s = seq();
        if (s) ui.selectClips(s.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id)));
      },
      enabled: hasProject,
    },
    'edit.deselectAll': { run: () => ui.selectClips([]), enabled: hasProject },
    'clip.toggleLink': { run: toggleLink, enabled: hasSelection },
    'clip.detachAudio': {
      run: () => projectActions.execute(cmd.unlinkClips(selection(), 'Detach Audio')),
      enabled: hasSelection,
    },
    'clip.toggleEnabled': {
      run: () => {
        const s = seq();
        if (!s) return;
        const ids = selection();
        const anyEnabled = ids.some((id) => findClip(s, id)?.clip.enabled);
        projectActions.execute(cmd.setClipsEnabled(ids, !anyEnabled));
      },
      enabled: hasSelection,
    },
    'seq.toggleSnapping': {
      run: () => void ui.updateSettings({ snapping: !useUiStore.getState().settings.snapping }),
      enabled: hasProject,
    },
    'seq.addVideoTrack': { run: () => projectActions.execute(cmd.addTrack('video')), enabled: hasProject },
    'seq.addAudioTrack': { run: () => projectActions.execute(cmd.addTrack('audio')), enabled: hasProject },
    'seq.setIn': { run: () => setInOut('in'), enabled: hasProject },
    'seq.setOut': { run: () => setInOut('out'), enabled: hasProject },
    'seq.clearInOut': {
      run: () => projectActions.execute(cmd.setInOut(undefined, undefined)),
      enabled: hasProject,
    },
    'seq.prevEdit': { run: () => gotoEdit(-1), enabled: hasProject, repeat: true },
    'seq.nextEdit': { run: () => gotoEdit(1), enabled: hasProject, repeat: true },
    'play.prevFrame': { run: () => stepFrames(-1), enabled: hasProject, repeat: true },
    'play.nextFrame': { run: () => stepFrames(1), enabled: hasProject, repeat: true },
    'play.back1s': { run: () => seek(playheadTime() - 1_000_000), enabled: hasProject, repeat: true },
    'play.forward1s': { run: () => seek(playheadTime() + 1_000_000), enabled: hasProject, repeat: true },
    'play.start': { run: () => seek(0), enabled: hasProject },
    'play.end': {
      run: () => {
        const s = seq();
        if (s) seek(sequenceDuration(s));
      },
      enabled: hasProject,
    },
    'view.zoomIn': {
      run: () => setZoom(useUiStore.getState().pxPerSecond * 1.5),
      enabled: hasProject,
      repeat: true,
    },
    'view.zoomOut': {
      run: () => setZoom(useUiStore.getState().pxPerSecond / 1.5),
      enabled: hasProject,
      repeat: true,
    },
    'view.zoomFit': { run: zoomToFit, enabled: hasProject },
    'play.toggle': { run: () => playbackEngine.toggle(), enabled: hasProject },
    'play.stop': { run: () => playbackEngine.pause(), enabled: hasProject },
    'play.shuttleForward': { run: () => playbackEngine.shuttle(1), enabled: hasProject },
    'play.shuttleReverse': { run: () => playbackEngine.shuttle(-1), enabled: hasProject },
    'tool.select': () => ui.set({ tool: 'select' }),
    'tool.razor': () => ui.set({ tool: 'razor' }),
  });
}

/** Clips currently selected that still exist. */
export function currentSelection(): ID[] {
  return selection();
}

export function allClipIds(): ID[] {
  const s = seq();
  return s ? allClips(s).map((c) => c.id) : [];
}
