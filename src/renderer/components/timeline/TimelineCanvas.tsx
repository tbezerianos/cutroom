import { useEffect, useRef } from 'react';
import { snapToFrame, type Micros } from '@shared/time';
import type { ID, Sequence, TrackKind } from '@shared/types/project';
import * as cmd from '../../core/commands/timeline';
import { clipEnd, findClip, ordinalOf, withLinked } from '../../core/timeline/query';
import { snapEdges, snapTargets } from '../../core/timeline/snapping';
import { activeSequence, projectActions, useProjectStore } from '../../stores/projectStore';
import { playheadTime, seek, usePlaybackStore } from '../../stores/playbackStore';
import { ui, useUiStore } from '../../stores/uiStore';
import { importDroppedFiles, useMediaCache } from '../../services/mediaService';
import { selectClips, setZoom, timelineView } from '../../services/timelineActions';
import { drawTimeline, type DrawState } from './drawTimeline';
import { onAssetLoaded } from './assetCache';
import { EDGE_HIT_PX, RULER_HEIGHT, rowAtY, timeToX, xToTime, type Row } from './geometry';
import { MEDIA_DRAG_TYPE, currentMediaDrag } from './dragTypes';

type Gesture =
  | { kind: 'scrub' }
  | {
      kind: 'move';
      startX: number;
      startY: number;
      ids: ID[];
      anchorKind: TrackKind;
      anchorOrdinal: number;
      edges: Micros[];
      targets: Micros[];
      started: boolean;
      clickedId: ID;
      collapseOnClick: boolean;
    }
  | {
      kind: 'trim';
      id: ID;
      edge: 'start' | 'end';
      startX: number;
      edgeTime: Micros;
      targets: Micros[];
      started: boolean;
    }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; base: ID[] };

export interface MenuTarget {
  clipId: ID | null;
  trackIndex: number | null;
  time: Micros;
}

interface Hit {
  row: Row | null;
  clipId: ID | null;
  edge: 'start' | 'end' | null;
  time: Micros;
}

/** The timeline canvas (TL-03…TL-11, TL-15). */
export function TimelineCanvas({
  rows,
  contentHeight,
  onMenuTarget,
}: {
  rows: Row[];
  contentHeight: number;
  onMenuTarget: (t: MenuTarget) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ width: 800, height: 200, dpr: 1 });
  const gestureRef = useRef<Gesture | null>(null);
  const ghostRef = useRef<DrawState['ghost']>(null);
  const rowsRef = useRef(rows);
  const heightRef = useRef(contentHeight);
  const frameRef = useRef(0);

  useEffect(() => {
    rowsRef.current = rows;
    heightRef.current = contentHeight;
    invalidate();
  });

  function invalidate(): void {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(draw);
  }

  function draw(): void {
    frameRef.current = 0;
    const canvas = canvasRef.current;
    const project = useProjectStore.getState().project;
    if (!canvas || !project) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ui_ = useUiStore.getState();
    const g = gestureRef.current;
    const t0 = performance.now();
    drawTimeline(ctx, {
      ...sizeRef.current,
      seq: activeSequence(project),
      media: project.media,
      derived: useMediaCache.getState().derived,
      fps: project.settings.fps,
      rows: rowsRef.current,
      pxPerSecond: ui_.pxPerSecond,
      scrollX: ui_.scrollX,
      scrollY: ui_.scrollY,
      selected: new Set(ui_.selectedClipIds),
      playhead: usePlaybackStore.getState().time,
      snapIndicator: ui_.snapIndicator,
      marquee: g?.kind === 'marquee' ? g : null,
      ghost: ghostRef.current,
    });
    const ms = performance.now() - t0;
    const stats = ((
      window as unknown as { __timelineStats?: { frames: number; totalMs: number; maxMs: number } }
    ).__timelineStats ??= {
      frames: 0,
      totalMs: 0,
      maxMs: 0,
    });
    stats.frames++;
    stats.totalMs += ms;
    stats.maxMs = Math.max(stats.maxMs, ms);
  }

  // Redraw on any relevant change.
  useEffect(() => {
    const subs = [
      useProjectStore.subscribe(invalidate),
      useUiStore.subscribe(invalidate),
      usePlaybackStore.subscribe(invalidate),
      useMediaCache.subscribe(invalidate),
      onAssetLoaded(invalidate),
    ];
    return () => subs.forEach((u) => u());
  });

  // Size tracking (HiDPI, UI-09).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { width: r.width, height: r.height, dpr };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      timelineView.width = r.width;
      invalidate();
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  });

  // Wheel: Ctrl = zoom at pointer (TL-08), Shift = horizontal, plain = vertical (or horizontal if no overflow).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { pxPerSecond, scrollX, scrollY } = useUiStore.getState();
      const x = e.clientX - canvas.getBoundingClientRect().left;
      if (e.ctrlKey) {
        setZoom(pxPerSecond * Math.pow(1.0015, -e.deltaY), x);
        return;
      }
      const maxY = Math.max(0, heightRef.current - (sizeRef.current.height - RULER_HEIGHT));
      const horizontal = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || maxY === 0;
      if (horizontal) ui.set({ scrollX: Math.max(0, scrollX + (e.deltaX || e.deltaY)) });
      else ui.set({ scrollY: Math.max(0, Math.min(maxY, scrollY + e.deltaY)) });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  });

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function seqNow(): Sequence | null {
    const p = useProjectStore.getState().project;
    return p ? activeSequence(p) : null;
  }

  function hitTest(x: number, y: number): Hit {
    const { pxPerSecond, scrollX, scrollY } = useUiStore.getState();
    const time = xToTime(x, pxPerSecond, scrollX);
    const row = y >= RULER_HEIGHT ? rowAtY(rowsRef.current, y - RULER_HEIGHT + scrollY) : null;
    const seq = seqNow();
    if (!row || !seq) return { row, clipId: null, edge: null, time };
    const track = seq.tracks[row.trackIndex];
    for (const c of track?.clips ?? []) {
      const x0 = timeToX(c.start, pxPerSecond, scrollX);
      const x1 = timeToX(clipEnd(c), pxPerSecond, scrollX);
      if (x >= x0 - 2 && x <= x1 + 2) {
        const w = x1 - x0;
        const edgeZone = Math.min(EDGE_HIT_PX, w / 3);
        const edge = x - x0 <= edgeZone ? 'start' : x1 - x <= edgeZone ? 'end' : null;
        if (x >= x0 && x <= x1) return { row, clipId: c.id, edge, time };
      }
    }
    return { row, clipId: null, edge: null, time };
  }

  const snapThreshold = () => (8 / useUiStore.getState().pxPerSecond) * 1e6;
  const snappingOn = () => useUiStore.getState().settings.snapping;
  const fps = () => useProjectStore.getState().project?.settings.fps ?? { num: 30, den: 1 };

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>): void {
    if (e.button !== 0) return;
    const seq = seqNow();
    if (!seq) return;
    const { x, y } = local(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    if (y < RULER_HEIGHT) {
      gestureRef.current = { kind: 'scrub' };
      seek(hitTest(x, y).time);
      return;
    }
    const hit = hitTest(x, y);
    const track = hit.row ? seq.tracks[hit.row.trackIndex] : undefined;
    const clipLoc = hit.clipId ? findClip(seq, hit.clipId) : null;

    if (clipLoc && track && useUiStore.getState().tool === 'razor') {
      if (track.locked) return;
      let t = snapToFrame(hit.time, fps());
      if (snappingOn()) t += snapEdges([t], [playheadTime()], snapThreshold()).offset;
      projectActions.execute(cmd.splitClips([clipLoc.clip.id], t));
      return;
    }

    if (clipLoc && track) {
      const selected = useUiStore.getState().selectedClipIds;
      const isSelected = selected.includes(clipLoc.clip.id);
      if (e.ctrlKey) selectClips([clipLoc.clip.id], 'toggle');
      else if (e.shiftKey) selectRange(seq, clipLoc.clip.id);
      else if (!isSelected) selectClips([clipLoc.clip.id]);
      else ui.set({ inspectedClipId: clipLoc.clip.id });
      if (track.locked) return;

      if (hit.edge && !e.ctrlKey && !e.shiftKey) {
        const c = clipLoc.clip;
        gestureRef.current = {
          kind: 'trim',
          id: c.id,
          edge: hit.edge,
          startX: x,
          edgeTime: hit.edge === 'start' ? c.start : clipEnd(c),
          targets: snapTargets(seq, playheadTime(), withLinked(seq, [c.id])),
          started: false,
        };
        return;
      }
      const ids = [...withLinked(seq, useUiStore.getState().selectedClipIds)];
      if (!ids.includes(clipLoc.clip.id)) return;
      const clips = ids.map((id) => findClip(seq, id)?.clip).filter((c) => c !== undefined);
      gestureRef.current = {
        kind: 'move',
        startX: x,
        startY: y,
        ids,
        anchorKind: track.kind,
        anchorOrdinal: ordinalOf(seq, clipLoc.trackIndex),
        edges: clips.flatMap((c) => [c.start, clipEnd(c)]),
        targets: snapTargets(seq, playheadTime(), new Set(ids)),
        started: false,
        clickedId: clipLoc.clip.id,
        collapseOnClick: isSelected && !e.ctrlKey && !e.shiftKey && selected.length > 1,
      };
      return;
    }

    // Empty area: marquee selection (TL-11).
    const base = e.ctrlKey || e.shiftKey ? useUiStore.getState().selectedClipIds : [];
    if (!e.ctrlKey && !e.shiftKey) ui.selectClips([]);
    gestureRef.current = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, base };
  }

  function selectRange(seq: Sequence, toId: ID): void {
    const sel = useUiStore.getState().selectedClipIds;
    const from = sel.length ? findClip(seq, sel.at(-1)!) : null;
    const to = findClip(seq, toId);
    if (!from || !to) {
      selectClips([toId]);
      return;
    }
    const t0 = Math.min(from.clip.start, to.clip.start);
    const t1 = Math.max(clipEnd(from.clip), clipEnd(to.clip));
    const tracks = new Set([from.trackIndex, to.trackIndex]);
    const ids = seq.tracks.flatMap((t, i) =>
      tracks.has(i) ? t.clips.filter((c) => c.start < t1 && clipEnd(c) > t0).map((c) => c.id) : [],
    );
    selectClips(ids, 'add');
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>): void {
    const { x, y } = local(e);
    const g = gestureRef.current;
    const canvas = e.currentTarget;
    const { pxPerSecond } = useUiStore.getState();
    if (!g) {
      const hit = y >= RULER_HEIGHT ? hitTest(x, y) : null;
      canvas.style.cursor =
        y < RULER_HEIGHT
          ? 'pointer'
          : useUiStore.getState().tool === 'razor' && hit?.clipId
            ? 'crosshair'
            : hit?.edge
              ? 'ew-resize'
              : 'default';
      return;
    }
    if (g.kind === 'scrub') {
      seek(hitTest(x, y).time);
      return;
    }
    if (g.kind === 'marquee') {
      g.x1 = x;
      g.y1 = y;
      updateMarquee(g);
      invalidate();
      return;
    }
    if (g.kind === 'trim') {
      if (!g.started && Math.abs(x - g.startX) < 2) return;
      if (!g.started) {
        g.started = true;
        projectActions.begin('Trim Clip');
      }
      let delta = ((x - g.startX) / pxPerSecond) * 1e6;
      let indicator: Micros | null = null;
      if (snappingOn()) {
        const s = snapEdges([g.edgeTime + delta], g.targets, snapThreshold());
        delta += s.offset;
        indicator = s.target;
      }
      delta = snapToFrame(g.edgeTime + delta, fps()) - g.edgeTime;
      projectActions.preview(cmd.trimClip(g.id, g.edge, delta));
      ui.set({ snapIndicator: indicator });
      return;
    }
    // move
    if (!g.started && Math.abs(x - g.startX) < 3 && Math.abs(y - g.startY) < 3) return;
    if (!g.started) {
      g.started = true;
      projectActions.begin(g.ids.length > 2 ? 'Move Clips' : 'Move Clip');
    }
    let delta = ((x - g.startX) / pxPerSecond) * 1e6;
    let indicator: Micros | null = null;
    if (snappingOn()) {
      const s = snapEdges(
        g.edges.map((t) => t + delta),
        g.targets,
        snapThreshold(),
      );
      delta += s.offset;
      indicator = s.target;
    }
    const minEdge = Math.min(...g.edges);
    delta = snapToFrame(minEdge + delta, fps()) - minEdge;
    let trackDelta = 0;
    const seq = seqNow();
    const row = rowAtY(rowsRef.current, y - RULER_HEIGHT + useUiStore.getState().scrollY);
    if (seq && row && seq.tracks[row.trackIndex]?.kind === g.anchorKind) {
      trackDelta = ordinalOf(seq, row.trackIndex) - g.anchorOrdinal;
    }
    projectActions.preview(cmd.moveClips(g.ids, delta, trackDelta, g.anchorKind));
    ui.set({ snapIndicator: indicator });
  }

  function updateMarquee(g: Extract<Gesture, { kind: 'marquee' }>): void {
    const seq = seqNow();
    if (!seq) return;
    const { pxPerSecond, scrollX, scrollY } = useUiStore.getState();
    const t0 = xToTime(Math.min(g.x0, g.x1), pxPerSecond, scrollX);
    const t1 = xToTime(Math.max(g.x0, g.x1), pxPerSecond, scrollX);
    const y0 = Math.min(g.y0, g.y1) - RULER_HEIGHT + scrollY;
    const y1 = Math.max(g.y0, g.y1) - RULER_HEIGHT + scrollY;
    const hits: ID[] = [];
    for (const row of rowsRef.current) {
      if (row.y + row.height < y0 || row.y > y1) continue;
      const track = seq.tracks[row.trackIndex];
      if (!track || track.locked) continue;
      for (const c of track.clips) if (c.start < t1 && clipEnd(c) > t0) hits.push(c.id);
    }
    ui.set({
      selectedClipIds: [...new Set([...g.base, ...withLinked(seq, hits)])],
      inspectedClipId: hits.at(-1) ?? null,
    });
  }

  function onPointerUp(): void {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g) return;
    if ((g.kind === 'move' || g.kind === 'trim') && g.started) projectActions.commitTransaction();
    if (g.kind === 'move' && !g.started && g.collapseOnClick) selectClips([g.clickedId]);
    ui.set({ snapIndicator: null });
    invalidate();
  }

  function dropTarget(e: React.DragEvent): { trackIndex: number; start: Micros } {
    const { x, y } = local(e);
    const hit = hitTest(x, y);
    const seq = seqNow();
    let start = Math.max(0, snapToFrame(hit.time, fps()));
    if (snappingOn() && seq)
      start += snapEdges([start], snapTargets(seq, playheadTime()), snapThreshold()).offset;
    return { trackIndex: hit.row?.trackIndex ?? 0, start: Math.max(0, start) };
  }

  function onDragOver(e: React.DragEvent<HTMLCanvasElement>): void {
    const isMedia = e.dataTransfer.types.includes(MEDIA_DRAG_TYPE);
    const isFiles = e.dataTransfer.types.includes('Files');
    if (!isMedia && !isFiles) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const project = useProjectStore.getState().project;
    if (!project) return;
    const { trackIndex, start } = dropTarget(e);
    const duration = isMedia
      ? currentMediaDrag.ids.reduce((sum, id) => {
          const a = project.media[id];
          return sum + (a ? (a.kind === 'image' ? 5_000_000 : a.durationUs) : 0);
        }, 0)
      : 2_000_000;
    ghostRef.current = { trackIndex, start, duration: Math.max(duration, 100_000) };
    invalidate();
  }

  async function onDrop(e: React.DragEvent<HTMLCanvasElement>): Promise<void> {
    e.preventDefault();
    ghostRef.current = null;
    invalidate();
    const { trackIndex, start } = dropTarget(e);
    let ids: ID[] = [];
    const raw = e.dataTransfer.getData(MEDIA_DRAG_TYPE);
    if (raw) {
      try {
        ids = JSON.parse(raw) as ID[];
      } catch {
        ids = [];
      }
    } else if (e.dataTransfer.files.length > 0) {
      ids = await importDroppedFiles(e.dataTransfer.files);
    }
    const project = useProjectStore.getState().project;
    if (!project || ids.length === 0) return;
    const assets = ids.map((id) => project.media[id]).filter((a) => a !== undefined);
    const out: cmd.CommandOutput = { ids: [] };
    projectActions.execute(cmd.addMediaToTimeline(assets, trackIndex, start, out));
    if (out.ids.length === 0) ui.toast('That track is locked', 'warning');
    else selectClips(out.ids);
  }

  function onContextMenu(e: React.MouseEvent<HTMLCanvasElement>): void {
    const { x, y } = local(e);
    const hit = hitTest(x, y);
    if (hit.clipId && !useUiStore.getState().selectedClipIds.includes(hit.clipId)) selectClips([hit.clipId]);
    onMenuTarget({
      clipId: hit.clipId,
      trackIndex: hit.row?.trackIndex ?? null,
      time: snapToFrame(hit.time, fps()),
    });
  }

  return (
    <canvas
      ref={canvasRef}
      tabIndex={0}
      aria-label="Timeline"
      data-testid="timeline-canvas"
      className="block h-full w-full outline-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragOver={onDragOver}
      onDragLeave={() => {
        ghostRef.current = null;
        invalidate();
      }}
      onDrop={(e) => void onDrop(e)}
      onContextMenu={onContextMenu}
    />
  );
}
