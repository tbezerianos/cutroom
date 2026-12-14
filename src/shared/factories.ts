/**
 * Constructors for model objects with spec defaults. Pure (nanoid uses Web Crypto / node:crypto
 * through its own conditional exports, no imports from us).
 */
import { nanoid } from 'nanoid';
import {
  CURRENT_SCHEMA_VERSION,
  type AnimProp,
  type AnimatableTransform,
  type ClipAudio,
  type ColorClip,
  type ID,
  type MediaAsset,
  type MediaClip,
  type Project,
  type ProjectSettings,
  type Sequence,
  type Track,
  type TrackKind,
} from './types/project';
import type { Micros } from './time';

export const newId = (): ID => nanoid(12);

export const DEFAULT_TRACK_HEIGHT = { video: 56, audio: 48 } as const;

export const RESOLUTION_PRESETS: readonly { label: string; width: number; height: number }[] = [
  { label: '1920×1080 (Full HD)', width: 1920, height: 1080 },
  { label: '3840×2160 (4K UHD)', width: 3840, height: 2160 },
  { label: '1280×720 (HD)', width: 1280, height: 720 },
  { label: '1080×1920 (Vertical)', width: 1080, height: 1920 },
  { label: '1080×1080 (Square)', width: 1080, height: 1080 },
];

export function defaultProjectSettings(): ProjectSettings {
  return {
    width: 1920,
    height: 1080,
    fps: { num: 30, den: 1 },
    sampleRate: 48000,
    backgroundColor: '#000000',
  };
}

export function animProp(value: number): AnimProp {
  return { value, keyframes: [] };
}

export function defaultTransform(): AnimatableTransform {
  return {
    positionX: animProp(0),
    positionY: animProp(0),
    scaleX: animProp(1),
    scaleY: animProp(1),
    uniformScale: true,
    rotation: animProp(0),
    anchorX: animProp(0),
    anchorY: animProp(0),
    opacity: animProp(1),
    crop: { left: animProp(0), right: animProp(0), top: animProp(0), bottom: animProp(0) },
    flipH: false,
    flipV: false,
  };
}

export function defaultClipAudio(): ClipAudio {
  return { volumeDb: animProp(0), pan: animProp(0), muted: false, fadeIn: 0, fadeOut: 0 };
}

export function createTrack(kind: TrackKind, name: string): Track {
  return {
    id: newId(),
    kind,
    name,
    clips: [],
    transitions: [],
    muted: false,
    solo: false,
    hidden: false,
    locked: false,
    volumeDb: 0,
    pan: 0,
    height: DEFAULT_TRACK_HEIGHT[kind],
  };
}

export function createSequence(name = 'Sequence 1'): Sequence {
  return {
    id: newId(),
    name,
    tracks: [
      createTrack('video', 'V1'),
      createTrack('video', 'V2'),
      createTrack('audio', 'A1'),
      createTrack('audio', 'A2'),
    ],
    markers: [],
  };
}

export function createProject(
  name: string,
  settings: ProjectSettings = defaultProjectSettings(),
  now: Date = new Date(),
): Project {
  const sequence = createSequence();
  const iso = now.toISOString();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id: newId(),
    name,
    createdAt: iso,
    modifiedAt: iso,
    settings,
    media: {},
    bins: [],
    sequences: { [sequence.id]: sequence },
    activeSequenceId: sequence.id,
  };
}

/** A media clip with defaults; `audio` is added when the clip carries sound. */
export function createMediaClip(
  asset: MediaAsset,
  opts: { start: Micros; duration: Micros; sourceIn?: Micros; withAudio: boolean; linkGroupId?: ID },
): MediaClip {
  return {
    id: newId(),
    type: 'media',
    name: asset.name,
    mediaId: asset.id,
    start: opts.start,
    duration: opts.duration,
    sourceIn: opts.sourceIn ?? 0,
    enabled: true,
    linkGroupId: opts.linkGroupId,
    transform: defaultTransform(),
    effects: [],
    audio: opts.withAudio ? defaultClipAudio() : undefined,
    speed: 1,
    reversed: false,
    preservePitch: true,
    fitMode: 'fit',
  };
}

export function createColorClip(color: string, start: Micros, duration: Micros): ColorClip {
  return {
    id: newId(),
    type: 'color',
    name: 'Color',
    color,
    start,
    duration,
    enabled: true,
    transform: defaultTransform(),
    effects: [],
  };
}

/** Next free track name like "V3" / "A4". */
export function nextTrackName(tracks: readonly Track[], kind: TrackKind): string {
  const prefix = kind === 'video' ? 'V' : 'A';
  let max = 0;
  for (const t of tracks) {
    if (t.kind !== kind) continue;
    const m = /^[VA](\d+)$/.exec(t.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${Math.max(max, tracks.filter((t) => t.kind === kind).length) + 1}`;
}
