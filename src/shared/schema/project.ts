/**
 * Zod schemas for the project file (spec §6, PRJ-09) and the load pipeline:
 * JSON text → parse → migrate to CURRENT_SCHEMA_VERSION → validate.
 */
import { z } from 'zod';
import { CURRENT_SCHEMA_VERSION, type Project } from '../types/project';
import { migrateProject } from './migrations';

const id = z.string().min(1);
const micros = z.number().int();
const nonNegMicros = micros.nonnegative();
const finite = z.number().refine(Number.isFinite, 'must be finite');

export const rationalSchema = z.object({
  num: z.number().int().positive(),
  den: z.number().int().positive(),
});

const easingSchema = z.union([
  z.enum(['linear', 'hold', 'easeIn', 'easeOut', 'easeInOut']),
  z.object({ bezier: z.tuple([finite, finite, finite, finite]) }),
]);

const keyframeSchema = z.object({ time: micros, value: finite, easing: easingSchema });
export const animPropSchema = z.object({ value: finite, keyframes: z.array(keyframeSchema) });

const transformSchema = z.object({
  positionX: animPropSchema,
  positionY: animPropSchema,
  scaleX: animPropSchema,
  scaleY: animPropSchema,
  uniformScale: z.boolean(),
  rotation: animPropSchema,
  anchorX: animPropSchema,
  anchorY: animPropSchema,
  opacity: animPropSchema,
  crop: z.object({
    left: animPropSchema,
    right: animPropSchema,
    top: animPropSchema,
    bottom: animPropSchema,
  }),
  flipH: z.boolean(),
  flipV: z.boolean(),
});

const clipAudioSchema = z.object({
  volumeDb: animPropSchema,
  pan: animPropSchema,
  muted: z.boolean(),
  fadeIn: nonNegMicros,
  fadeOut: nonNegMicros,
});

const effectSchema = z.object({
  id,
  effectType: z.string(),
  enabled: z.boolean(),
  params: z.record(z.string(), z.union([animPropSchema, z.string(), z.boolean()])),
});

const clipBase = {
  id,
  name: z.string(),
  start: nonNegMicros,
  duration: micros.positive(),
  enabled: z.boolean(),
  color: z.string().optional(),
  linkGroupId: id.optional(),
  transform: transformSchema,
  effects: z.array(effectSchema),
  audio: clipAudioSchema.optional(),
};

const textStyleSchema = z.object({
  fontFamily: z.string(),
  fontSize: finite,
  fontWeight: finite,
  italic: z.boolean(),
  color: z.string(),
  align: z.enum(['left', 'center', 'right']),
  lineHeight: finite,
  letterSpacing: finite,
  stroke: z.object({ color: z.string(), width: finite }).optional(),
  shadow: z.object({ color: z.string(), blur: finite, offsetX: finite, offsetY: finite }).optional(),
  background: z.object({ color: z.string(), opacity: finite, padding: finite, radius: finite }).optional(),
});

const mediaClipSchema = z.object({
  ...clipBase,
  type: z.literal('media'),
  mediaId: id,
  sourceIn: nonNegMicros,
  speed: z.number().positive(),
  reversed: z.boolean(),
  preservePitch: z.boolean(),
  fitMode: z.enum(['fit', 'fill', 'stretch']),
});

const textClipSchema = z.object({
  ...clipBase,
  type: z.literal('text'),
  text: textStyleSchema.extend({ content: z.string() }),
});

const colorClipSchema = z.object({ ...clipBase, type: z.literal('color'), color: z.string() });

const clipSchema = z.discriminatedUnion('type', [mediaClipSchema, textClipSchema, colorClipSchema]);

const transitionSchema = z.object({
  id,
  transitionType: z.string(),
  clipAId: id,
  clipBId: id,
  duration: micros.positive(),
  alignment: z.enum(['center', 'startAtCut', 'endAtCut']),
  params: z.record(z.string(), z.union([finite, z.string(), z.boolean()])),
});

const trackSchema = z.object({
  id,
  kind: z.enum(['video', 'audio']),
  name: z.string(),
  clips: z.array(clipSchema),
  transitions: z.array(transitionSchema),
  muted: z.boolean(),
  solo: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  volumeDb: finite,
  pan: z.number().min(-1).max(1),
  height: z.number().positive(),
});

const markerSchema = z.object({
  id,
  time: nonNegMicros,
  duration: nonNegMicros,
  name: z.string(),
  color: z.string(),
  notes: z.string(),
});

const sequenceSchema = z.object({
  id,
  name: z.string(),
  tracks: z.array(trackSchema),
  markers: z.array(markerSchema),
  inPoint: nonNegMicros.optional(),
  outPoint: nonNegMicros.optional(),
});

const mediaAssetSchema = z.object({
  id,
  kind: z.enum(['video', 'audio', 'image']),
  path: z.string().min(1),
  relativePath: z.string().optional(),
  name: z.string(),
  fileSize: z.number().nonnegative(),
  mtimeMs: z.number().nonnegative(),
  durationUs: nonNegMicros,
  video: z
    .object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      fps: rationalSchema,
      codec: z.string(),
      rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
      hasAlpha: z.boolean(),
    })
    .optional(),
  audio: z
    .object({
      channels: z.number().int().nonnegative(),
      sampleRate: z.number().int().nonnegative(),
      codec: z.string(),
    })
    .optional(),
  cacheKey: z.string(),
  proxyStatus: z.enum(['none', 'pending', 'ready', 'failed']),
  status: z.enum(['online', 'offline']),
  binId: id.optional(),
});

export const projectSettingsSchema = z.object({
  width: z.number().int().min(16).max(8192),
  height: z.number().int().min(16).max(8192),
  fps: rationalSchema,
  sampleRate: z.number().int().positive(),
  backgroundColor: z.string(),
});

export const projectSchema = z
  .object({
    schemaVersion: z
      .number()
      .int()
      .refine((v): boolean => v === CURRENT_SCHEMA_VERSION, 'unsupported schemaVersion'),
    id,
    name: z.string(),
    createdAt: z.string(),
    modifiedAt: z.string(),
    settings: projectSettingsSchema,
    media: z.record(z.string(), mediaAssetSchema),
    bins: z.array(z.object({ id, name: z.string(), parentId: id.optional() })),
    sequences: z.record(z.string(), sequenceSchema),
    activeSequenceId: id,
  })
  .refine((p) => p.activeSequenceId in p.sequences, {
    message: 'activeSequenceId must reference a sequence',
    path: ['activeSequenceId'],
  });

// Compile-time check that the schema matches the hand-written types.
type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _schemaMatchesTypes: Equals<z.infer<typeof projectSchema>, Project> = true;
void _schemaMatchesTypes;

export class ProjectParseError extends Error {
  override name = 'ProjectParseError';
}

/** Validates an already-migrated object. Throws ProjectParseError with a readable message. */
export function validateProject(value: unknown): Project {
  const result = projectSchema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.join('.') || '(root)';
    throw new ProjectParseError(`Invalid project file at ${where}: ${issue?.message ?? 'unknown error'}`);
  }
  return result.data;
}

/** JSON text → current-version Project (PRJ-09). */
export function parseProjectJson(text: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ProjectParseError(`Not a valid project file (JSON error: ${(err as Error).message})`);
  }
  return validateProject(migrateProject(raw));
}

export function serializeProject(project: Project): string {
  return JSON.stringify(project, null, 2);
}
