/** Timeline layout math shared by the canvas, headers and hit testing. */
import type { Sequence } from '@shared/types/project';
import type { Micros } from '@shared/time';

export const RULER_HEIGHT = 28;
export const HEADER_WIDTH = 176;
export const SECTION_GAP = 6;
export const EDGE_HIT_PX = 6;
export const MIN_PX_PER_SECOND = 0.5;
export const MAX_PX_PER_SECOND = 3000;

export interface Row {
  trackIndex: number;
  /** Top of the row in content space (0 = just below the ruler, before scrollY). */
  y: number;
  height: number;
}

/** Display order: video tracks top-down from the highest (Vn … V1), then A1 … An. */
export function computeRows(seq: Sequence): { rows: Row[]; contentHeight: number } {
  const rows: Row[] = [];
  let y = 0;
  const video = seq.tracks
    .map((t, i) => ({ t, i }))
    .filter((x) => x.t.kind === 'video')
    .reverse();
  const audio = seq.tracks.map((t, i) => ({ t, i })).filter((x) => x.t.kind === 'audio');
  for (const { t, i } of video) {
    rows.push({ trackIndex: i, y, height: t.height });
    y += t.height;
  }
  y += SECTION_GAP;
  for (const { t, i } of audio) {
    rows.push({ trackIndex: i, y, height: t.height });
    y += t.height;
  }
  return { rows, contentHeight: y };
}

export function rowAtY(rows: readonly Row[], contentY: number): Row | null {
  return rows.find((r) => contentY >= r.y && contentY < r.y + r.height) ?? null;
}

export const timeToX = (t: Micros, pxPerSecond: number, scrollX: number): number =>
  (t / 1e6) * pxPerSecond - scrollX;
export const xToTime = (x: number, pxPerSecond: number, scrollX: number): Micros =>
  Math.round(((x + scrollX) / pxPerSecond) * 1e6);

/** Ruler tick spacing (seconds) giving labels at least `minPx` apart. */
export function rulerStep(
  pxPerSecond: number,
  fpsValue: number,
  minPx = 90,
): { major: number; minor: number } {
  const frame = 1 / fpsValue;
  const candidates = [
    frame,
    2 * frame,
    5 * frame,
    10 * frame,
    0.5,
    1,
    2,
    5,
    10,
    15,
    30,
    60,
    120,
    300,
    600,
    1800,
    3600,
  ];
  const major = candidates.find((c) => c * pxPerSecond >= minPx) ?? 3600;
  const minor = major >= 1 ? major / 5 : major / 2;
  return { major, minor };
}
