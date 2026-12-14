/**
 * Project data model (spec §6) — the single source of truth for every feature.
 * Validated by Zod in src/shared/schema/project.ts. Pure types, no imports beyond time.
 */
import type { Micros, Rational } from '../time';

export type { Micros, Rational };
export type ID = string;

export const CURRENT_SCHEMA_VERSION = 1;

export interface Project {
  schemaVersion: number;
  id: ID;
  name: string;
  createdAt: string;
  modifiedAt: string;
  settings: ProjectSettings;
  media: Record<ID, MediaAsset>;
  bins: Bin[];
  sequences: Record<ID, Sequence>;
  activeSequenceId: ID;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: Rational;
  sampleRate: number;
  backgroundColor: string;
}

export type MediaKind = 'video' | 'audio' | 'image';
export type Rotation = 0 | 90 | 180 | 270;

export interface MediaVideoInfo {
  width: number;
  height: number;
  fps: Rational;
  codec: string;
  rotation: Rotation;
  hasAlpha: boolean;
}

export interface MediaAudioInfo {
  channels: number;
  sampleRate: number;
  codec: string;
}

export interface MediaAsset {
  id: ID;
  kind: MediaKind;
  path: string;
  relativePath?: string;
  name: string;
  fileSize: number;
  mtimeMs: number;
  durationUs: Micros;
  video?: MediaVideoInfo;
  audio?: MediaAudioInfo;
  cacheKey: string;
  proxyStatus: 'none' | 'pending' | 'ready' | 'failed';
  status: 'online' | 'offline';
  binId?: ID;
}

export interface Bin {
  id: ID;
  name: string;
  parentId?: ID;
}

export interface Sequence {
  id: ID;
  name: string;
  /** Ordered: video tracks first (index 0 = V1 = bottom), then audio tracks (A1, A2, …). */
  tracks: Track[];
  markers: Marker[];
  inPoint?: Micros;
  outPoint?: Micros;
}

export type TrackKind = 'video' | 'audio';

export interface Track {
  id: ID;
  kind: TrackKind;
  name: string;
  /** Sorted by start, never overlapping (invariant 1). */
  clips: Clip[];
  transitions: Transition[];
  muted: boolean;
  solo: boolean;
  hidden: boolean;
  locked: boolean;
  volumeDb: number;
  pan: number;
  height: number;
}

export type Clip = MediaClip | TextClip | ColorClip;

export interface ClipBase {
  id: ID;
  name: string;
  start: Micros;
  duration: Micros;
  enabled: boolean;
  /** Label color (TL-19). */
  color?: string;
  linkGroupId?: ID;
  /** Present on every clip for simplicity; only used for clips on video tracks (D-012). */
  transform: AnimatableTransform;
  effects: EffectInstance[];
  audio?: ClipAudio;
}

export type FitMode = 'fit' | 'fill' | 'stretch';

export interface MediaClip extends ClipBase {
  type: 'media';
  mediaId: ID;
  sourceIn: Micros;
  speed: number;
  reversed: boolean;
  preservePitch: boolean;
  fitMode: FitMode;
}

export interface TextClip extends ClipBase {
  type: 'text';
  text: TextStyle & { content: string };
}

export interface ColorClip extends ClipBase {
  type: 'color';
  color: string;
}

export interface AnimProp {
  value: number;
  keyframes: Keyframe[];
}

export type Easing =
  'linear' | 'hold' | 'easeIn' | 'easeOut' | 'easeInOut' | { bezier: [number, number, number, number] };

export interface Keyframe {
  /** Relative to clip start. */
  time: Micros;
  value: number;
  easing: Easing;
}

export interface AnimatableTransform {
  /** px offset from center, project space. */
  positionX: AnimProp;
  positionY: AnimProp;
  /** 1 = 100%. */
  scaleX: AnimProp;
  scaleY: AnimProp;
  uniformScale: boolean;
  /** Degrees, clockwise. */
  rotation: AnimProp;
  /** px offset from the clip's center, in the clip's own (fitted, unscaled) space. */
  anchorX: AnimProp;
  anchorY: AnimProp;
  /** 0..1 */
  opacity: AnimProp;
  /** Fraction 0..1 of the source width/height removed from each edge (D-012). */
  crop: { left: AnimProp; right: AnimProp; top: AnimProp; bottom: AnimProp };
  flipH: boolean;
  flipV: boolean;
}

export interface ClipAudio {
  volumeDb: AnimProp;
  /** -1..1 */
  pan: AnimProp;
  muted: boolean;
  fadeIn: Micros;
  fadeOut: Micros;
}

export interface EffectInstance {
  id: ID;
  effectType: string;
  enabled: boolean;
  params: Record<string, AnimProp | string | boolean>;
}

export interface Transition {
  id: ID;
  transitionType: string;
  clipAId: ID;
  clipBId: ID;
  duration: Micros;
  alignment: 'center' | 'startAtCut' | 'endAtCut';
  params: Record<string, number | string | boolean>;
}

export interface Marker {
  id: ID;
  time: Micros;
  duration: Micros;
  name: string;
  color: string;
  notes: string;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  stroke?: { color: string; width: number };
  shadow?: { color: string; blur: number; offsetX: number; offsetY: number };
  background?: { color: string; opacity: number; padding: number; radius: number };
}
