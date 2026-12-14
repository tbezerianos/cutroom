/**
 * Time math (spec §5). All project times are integer microseconds; frame rates are rationals.
 * Pure: no Node or DOM imports.
 */

export type Micros = number;
export interface Rational {
  num: number;
  den: number;
}

export const MICROS_PER_SECOND = 1_000_000;

/** Frame rates offered in the new-project dialog (PRJ-01). */
export const FRAME_RATES: readonly { label: string; fps: Rational }[] = [
  { label: '23.976', fps: { num: 24000, den: 1001 } },
  { label: '24', fps: { num: 24, den: 1 } },
  { label: '25', fps: { num: 25, den: 1 } },
  { label: '29.97', fps: { num: 30000, den: 1001 } },
  { label: '30', fps: { num: 30, den: 1 } },
  { label: '50', fps: { num: 50, den: 1 } },
  { label: '59.94', fps: { num: 60000, den: 1001 } },
  { label: '60', fps: { num: 60, den: 1 } },
];

export function fpsToNumber(fps: Rational): number {
  return fps.num / fps.den;
}

export function fpsEquals(a: Rational, b: Rational): boolean {
  return a.num * b.den === b.num * a.den;
}

/** Microseconds at the start of `frame` (rounded to the nearest integer µs). */
export function framesToMicros(frame: number, fps: Rational): Micros {
  return Math.round((frame * MICROS_PER_SECOND * fps.den) / fps.num);
}

/**
 * Frame index containing time `us` (floor). The +0.5 µs compensates for the rounding in
 * framesToMicros, so microsToFrames(framesToMicros(n)) === n for every n and rate.
 */
export function microsToFrames(us: Micros, fps: Rational): number {
  return Math.floor(((us + 0.5) * fps.num) / (MICROS_PER_SECOND * fps.den));
}

/** Rounds to the nearest frame boundary. */
export function snapToFrame(us: Micros, fps: Rational): Micros {
  const frame = Math.round((us * fps.num) / (MICROS_PER_SECOND * fps.den));
  return framesToMicros(frame, fps);
}

/** Duration of one frame in µs (rounded). Use framesToMicros for exact multi-frame math. */
export function frameDuration(fps: Rational): Micros {
  return framesToMicros(1, fps);
}

/** Nominal integer frames per second used for timecode (29.97 → 30, non-drop-frame). */
export function timecodeBase(fps: Rational): number {
  return Math.round(fps.num / fps.den);
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** `HH:MM:SS:FF` non-drop-frame timecode (spec §5). Negative times clamp to 0. */
export function formatTimecode(us: Micros, fps: Rational): string {
  const base = timecodeBase(fps);
  const total = Math.max(0, microsToFrames(us, fps));
  const ff = total % base;
  const totalSeconds = Math.floor(total / base);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

/**
 * Parses `HH:MM:SS:FF` (also `MM:SS:FF`, `SS:FF`, `FF`, and `;`/`.` separators).
 * Returns null for malformed input or a frame field ≥ the timecode base.
 */
export function parseTimecode(str: string, fps: Rational): Micros | null {
  const trimmed = str.trim();
  if (!/^\d+([:;.]\d+){0,3}$/.test(trimmed)) return null;
  const parts = trimmed.split(/[:;.]/).map(Number);
  while (parts.length < 4) parts.unshift(0);
  const [hh = 0, mm = 0, ss = 0, ff = 0] = parts;
  const base = timecodeBase(fps);
  if (mm >= 60 || ss >= 60 || ff >= base) return null;
  const frames = ((hh * 60 + mm) * 60 + ss) * base + ff;
  return framesToMicros(frames, fps);
}

/** Seconds as a float — only for FFmpeg arguments and HTMLMediaElement.currentTime. */
export function microsToSeconds(us: Micros): number {
  return us / MICROS_PER_SECOND;
}

export function secondsToMicros(seconds: number): Micros {
  return Math.round(seconds * MICROS_PER_SECOND);
}

/** Human-readable duration like "1:05" or "1:02:03" (library list view). */
export function formatDuration(us: Micros): string {
  const total = Math.max(0, Math.round(us / MICROS_PER_SECOND));
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** "30000/1001" style string for FFmpeg. */
export function rationalToString(r: Rational): string {
  return `${r.num}/${r.den}`;
}

/** Parses ffprobe rates like "30000/1001" or "25"; returns null for "0/0". */
export function parseRational(str: string | undefined): Rational | null {
  if (!str) return null;
  const [n, d = '1'] = str.split('/');
  const num = Number(n);
  const den = Number(d);
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return null;
  return { num, den };
}
