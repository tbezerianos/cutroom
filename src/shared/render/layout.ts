/**
 * Clip layout math shared by the WebGL preview and the ffmpeg export builder, so the two agree.
 * Coordinates are project pixels, origin top-left, y down; rotation is clockwise in degrees.
 *
 * Model (D-019): a clip is first fitted into the frame (fit/fill/stretch), giving its local size
 * fw×fh centred on its own origin. Crop removes fractions of each edge. Then
 *   world = frameCentre + position + R(rotation) · S(scale) · (local − anchor)
 */
import type { AnimProp, AnimatableTransform, FitMode, Keyframe } from '../types/project';

export interface Point {
  x: number;
  y: number;
}

/** Value of an animatable property at `tRel` µs from the clip start (linear/hold; eases ≈ smoothstep). */
export function evalProp(p: AnimProp, tRel: number): number {
  const k = p.keyframes;
  if (k.length === 0) return p.value;
  const first = k[0]!;
  if (tRel <= first.time) return first.value;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i]!;
    const b = k[i + 1]!;
    if (tRel < b.time) return interpolate(a, b, (tRel - a.time) / Math.max(1, b.time - a.time));
  }
  return k[k.length - 1]!.value;
}

function interpolate(a: Keyframe, b: Keyframe, u: number): number {
  let e = u;
  if (a.easing === 'hold') e = 0;
  else if (a.easing === 'easeIn') e = u * u;
  else if (a.easing === 'easeOut') e = 1 - (1 - u) * (1 - u);
  else if (a.easing === 'easeInOut' || typeof a.easing === 'object') e = u * u * (3 - 2 * u);
  return a.value + (b.value - a.value) * e;
}

/** Size of a w×h source fitted into a W×H frame. */
export function fittedSize(
  w: number,
  h: number,
  W: number,
  H: number,
  mode: FitMode,
): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: W, h: H };
  if (mode === 'stretch') return { w: W, h: H };
  const s = mode === 'fit' ? Math.min(W / w, H / h) : Math.max(W / w, H / h);
  return { w: w * s, h: h * s };
}

export interface ResolvedTransform {
  positionX: number;
  positionY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  anchorX: number;
  anchorY: number;
  opacity: number;
  crop: { left: number; right: number; top: number; bottom: number };
  flipH: boolean;
  flipV: boolean;
}

export function resolveTransform(t: AnimatableTransform, tRel: number): ResolvedTransform {
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const crop = {
    left: clamp01(evalProp(t.crop.left, tRel)),
    right: clamp01(evalProp(t.crop.right, tRel)),
    top: clamp01(evalProp(t.crop.top, tRel)),
    bottom: clamp01(evalProp(t.crop.bottom, tRel)),
  };
  // Keep at least 1% visible on each axis.
  if (crop.left + crop.right > 0.99) crop.right = 0.99 - crop.left;
  if (crop.top + crop.bottom > 0.99) crop.bottom = 0.99 - crop.top;
  return {
    positionX: evalProp(t.positionX, tRel),
    positionY: evalProp(t.positionY, tRel),
    scaleX: evalProp(t.scaleX, tRel),
    scaleY: evalProp(t.scaleY, tRel),
    rotation: evalProp(t.rotation, tRel),
    anchorX: evalProp(t.anchorX, tRel),
    anchorY: evalProp(t.anchorY, tRel),
    opacity: clamp01(evalProp(t.opacity, tRel)),
    crop,
    flipH: t.flipH,
    flipV: t.flipV,
  };
}

export interface ClipGeometry {
  /** Visible quad corners in project space: TL, TR, BR, BL (of the cropped, unrotated rect). */
  corners: [Point, Point, Point, Point];
  /** Texture coordinates for those corners (crop + flip applied), 0..1, v down. */
  uvs: [Point, Point, Point, Point];
  /** Visible (cropped) size after scale, before rotation; may be 0. */
  width: number;
  height: number;
  /** Centre of the visible quad in project space. */
  center: Point;
  rotation: number;
  opacity: number;
  /** Size the source is fitted to before scale (fw×fh). */
  fitted: { w: number; h: number };
  resolved: ResolvedTransform;
}

/**
 * Geometry of one clip. `srcW/srcH` are the displayed source dimensions (rotation metadata
 * applied); `frameW/frameH` the project resolution.
 */
export function clipGeometry(
  t: ResolvedTransform,
  srcW: number,
  srcH: number,
  frameW: number,
  frameH: number,
  fitMode: FitMode,
): ClipGeometry {
  const fitted = fittedSize(srcW, srcH, frameW, frameH, fitMode);
  const { w: fw, h: fh } = fitted;
  const { left, right, top, bottom } = t.crop;
  const x0 = -fw / 2 + left * fw;
  const x1 = fw / 2 - right * fw;
  const y0 = -fh / 2 + top * fh;
  const y1 = fh / 2 - bottom * fh;
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = frameW / 2 + t.positionX;
  const cy = frameH / 2 + t.positionY;
  const map = (lx: number, ly: number): Point => {
    const sx = (lx - t.anchorX) * t.scaleX;
    const sy = (ly - t.anchorY) * t.scaleY;
    return { x: cx + sx * cos - sy * sin, y: cy + sx * sin + sy * cos };
  };
  const corners: [Point, Point, Point, Point] = [map(x0, y0), map(x1, y0), map(x1, y1), map(x0, y1)];
  // UVs in source space; flipping mirrors the image within the fitted rect, so crop is
  // measured on the mirrored image (what you see is what you crop).
  const u0 = left;
  const u1 = 1 - right;
  const v0 = top;
  const v1 = 1 - bottom;
  const fu = (u: number) => (t.flipH ? 1 - u : u);
  const fv = (v: number) => (t.flipV ? 1 - v : v);
  const uvs: [Point, Point, Point, Point] = [
    { x: fu(u0), y: fv(v0) },
    { x: fu(u1), y: fv(v0) },
    { x: fu(u1), y: fv(v1) },
    { x: fu(u0), y: fv(v1) },
  ];
  return {
    corners,
    uvs,
    width: Math.abs((x1 - x0) * t.scaleX),
    height: Math.abs((y1 - y0) * t.scaleY),
    center: map((x0 + x1) / 2, (y0 + y1) / 2),
    rotation: t.rotation,
    opacity: t.opacity,
    fitted,
    resolved: t,
  };
}

/** Axis-aligned bounding box size of a w×h rect rotated by `deg`. */
export function rotatedBounds(w: number, h: number, deg: number): { w: number; h: number } {
  const r = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return { w: w * c + h * s, h: w * s + h * c };
}

export const dbToGain = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20));

/** Fade multiplier for a clip-relative time (fade in/out in µs). */
export function fadeGain(tRel: number, duration: number, fadeIn: number, fadeOut: number): number {
  let g = 1;
  if (fadeIn > 0 && tRel < fadeIn) g *= Math.max(0, tRel / fadeIn);
  if (fadeOut > 0 && tRel > duration - fadeOut) g *= Math.max(0, (duration - tRel) / fadeOut);
  return g;
}
