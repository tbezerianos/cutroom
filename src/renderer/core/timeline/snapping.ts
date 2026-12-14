/** TL-07: snapping to clip edges, playhead, markers and in/out points. Pure. */
import type { Micros } from '@shared/time';
import type { ID, Sequence } from '@shared/types/project';
import { clipEnd } from './query';

/** Candidate snap times in a sequence, excluding the edges of `exclude` clips. */
export function snapTargets(seq: Sequence, playhead: Micros, exclude: ReadonlySet<ID> = new Set()): Micros[] {
  const pts = new Set<Micros>([0, playhead]);
  for (const t of seq.tracks) {
    for (const c of t.clips) {
      if (exclude.has(c.id)) continue;
      pts.add(c.start);
      pts.add(clipEnd(c));
    }
  }
  for (const m of seq.markers) pts.add(m.time);
  if (seq.inPoint !== undefined) pts.add(seq.inPoint);
  if (seq.outPoint !== undefined) pts.add(seq.outPoint);
  return [...pts].sort((a, b) => a - b);
}

export interface SnapResult {
  /** Correction to add to the moving edges. */
  offset: Micros;
  /** The time snapped to (for the indicator line), or null. */
  target: Micros | null;
}

/**
 * Snaps any of `edges` (times of the moving thing) to the nearest target within `threshold`.
 * Returns the offset to apply so that edge lands exactly on the target.
 */
export function snapEdges(
  edges: readonly Micros[],
  targets: readonly Micros[],
  threshold: Micros,
): SnapResult {
  let best: SnapResult = { offset: 0, target: null };
  let bestDist = threshold + 1;
  for (const e of edges) {
    // Binary search for the nearest target.
    let lo = 0;
    let hi = targets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (targets[mid]! < e) lo = mid + 1;
      else hi = mid;
    }
    for (const i of [lo - 1, lo]) {
      const t = targets[i];
      if (t === undefined) continue;
      const dist = Math.abs(t - e);
      if (dist < bestDist) {
        bestDist = dist;
        best = { offset: t - e, target: t };
      }
    }
  }
  return best;
}
