import { describe, expect, it } from 'vitest';
import {
  createMediaClip,
  createProject,
  createTrack,
  defaultClipAudio,
  nextTrackName,
} from '../../../src/shared/factories';
import {
  ProjectParseError,
  parseProjectJson,
  serializeProject,
  validateProject,
} from '../../../src/shared/schema/project';
import { MigrationError, migrateProject } from '../../../src/shared/schema/migrations';
import type { Project } from '../../../src/shared/types/project';
import { sampleAsset } from './fixtures';

function richProject(): Project {
  const p = createProject('Round trip', undefined, new Date('2026-01-01T00:00:00Z'));
  const asset = sampleAsset();
  p.media[asset.id] = asset;
  const seq = p.sequences[p.activeSequenceId]!;
  const clip = createMediaClip(asset, { start: 0, duration: 1_000_000, withAudio: false, linkGroupId: 'g1' });
  clip.transform.opacity.keyframes.push({ time: 0, value: 0, easing: 'easeInOut' });
  clip.transform.opacity.keyframes.push({
    time: 500_000,
    value: 1,
    easing: { bezier: [0.1, 0.2, 0.3, 0.4] },
  });
  seq.tracks[0]!.clips.push(clip);
  const audioClip = createMediaClip(asset, {
    start: 0,
    duration: 1_000_000,
    withAudio: true,
    linkGroupId: 'g1',
  });
  audioClip.audio = { ...defaultClipAudio(), fadeIn: 100_000 };
  seq.tracks[2]!.clips.push(audioClip);
  seq.tracks[0]!.clips.push({
    id: 't1',
    type: 'text',
    name: 'Title',
    start: 2_000_000,
    duration: 1_000_000,
    enabled: true,
    transform: clip.transform,
    effects: [
      {
        id: 'e1',
        effectType: 'blur',
        enabled: true,
        params: { sigma: { value: 2, keyframes: [] }, mode: 'x', on: true },
      },
    ],
    text: {
      content: 'Hello',
      fontFamily: 'Segoe UI',
      fontSize: 64,
      fontWeight: 700,
      italic: false,
      color: '#ffffff',
      align: 'center',
      lineHeight: 1.2,
      letterSpacing: 0,
      shadow: { color: '#000', blur: 4, offsetX: 2, offsetY: 2 },
    },
  });
  seq.markers.push({ id: 'mk', time: 0, duration: 0, name: 'Intro', color: '#f00', notes: '' });
  seq.inPoint = 0;
  seq.outPoint = 3_000_000;
  p.bins.push({ id: 'b1', name: 'Footage' });
  return p;
}

describe('project schema', () => {
  it('round-trips save → load exactly', () => {
    const p = richProject();
    const loaded = parseProjectJson(serializeProject(p));
    expect(loaded).toEqual(p);
    // Saving a loaded project again is byte-stable (keys come out in schema order).
    const text = serializeProject(loaded);
    expect(serializeProject(parseProjectJson(text))).toBe(text);
  });

  it('validates a fresh project', () => {
    const p = createProject('New');
    expect(validateProject(p)).toEqual(p);
    expect(Object.values(p.sequences)[0]!.tracks.map((t) => t.name)).toEqual(['V1', 'V2', 'A1', 'A2']);
  });

  it('rejects invalid data with a readable path', () => {
    const p = richProject() as unknown as Record<string, unknown>;
    const bad = JSON.parse(JSON.stringify(p)) as Project;
    bad.sequences[bad.activeSequenceId]!.tracks[0]!.clips[0]!.start = 1.5;
    expect(() => validateProject(bad)).toThrow(ProjectParseError);
    expect(() => validateProject(bad)).toThrow(/tracks\.0\.clips\.0\.start/);
  });

  it('rejects a dangling activeSequenceId', () => {
    const p = createProject('x');
    expect(() => validateProject({ ...p, activeSequenceId: 'nope' })).toThrow(/activeSequenceId/);
  });

  it('reports malformed JSON', () => {
    expect(() => parseProjectJson('{oops')).toThrow(/JSON error/);
  });
});

describe('migrations', () => {
  it('passes current-version projects through', () => {
    const p = createProject('x');
    expect(migrateProject(p)).toEqual(p);
  });

  it('applies each step in order up to the target', () => {
    const migrations = {
      1: (o: Record<string, unknown>) => ({ ...o, renamed: o['name'] }),
      2: (o: Record<string, unknown>) => ({ ...o, extra: true }),
    };
    const out = migrateProject({ schemaVersion: 1, name: 'a' }, migrations, 3) as Record<string, unknown>;
    expect(out).toEqual({ schemaVersion: 3, name: 'a', renamed: 'a', extra: true });
  });

  it('refuses newer files and broken versions', () => {
    expect(() => migrateProject({ schemaVersion: 99 })).toThrow(/newer version/);
    expect(() => migrateProject({ name: 'x' })).toThrow(MigrationError);
    expect(() => migrateProject([])).toThrow(MigrationError);
    expect(() => migrateProject({ schemaVersion: 1 }, {}, 2)).toThrow(/No migration/);
  });
});

describe('factories', () => {
  it('names new tracks after the highest existing number', () => {
    const tracks = [createTrack('video', 'V1'), createTrack('video', 'V2'), createTrack('audio', 'A1')];
    expect(nextTrackName(tracks, 'video')).toBe('V3');
    expect(nextTrackName(tracks, 'audio')).toBe('A2');
  });
});
