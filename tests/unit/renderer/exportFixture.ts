import {
  createColorClip,
  createMediaClip,
  createProject,
  defaultProjectSettings,
} from '../../../src/shared/factories';
import type { ExportSettings } from '../../../src/shared/types/export';
import type { Project } from '../../../src/shared/types/project';
import { sampleAsset } from '../shared/fixtures';

const SEC = 1_000_000;

export const settings = (patch: Partial<ExportSettings> = {}): ExportSettings => ({
  format: 'mp4-h264',
  width: 1920,
  height: 1080,
  fps: { num: 30, den: 1 },
  quality: { mode: 'crf', crf: 20 },
  encoder: 'libx264',
  speedPreset: 'veryfast',
  audioBitrateKbps: 192,
  range: 'all',
  ...patch,
});

/** V1: A (0–2 s, source 1 s) + B (3–4 s, transformed); V2: colour 1–1.5 s; A1: A's audio. */
export function fixtureProject(path = 'C:\\media\\clip.mp4'): Project {
  const p = createProject('Export', defaultProjectSettings());
  const asset = sampleAsset({ path });
  p.media[asset.id] = asset;
  const seq = p.sequences[p.activeSequenceId]!;
  const [v1, v2, a1] = [seq.tracks[0]!, seq.tracks[1]!, seq.tracks[2]!];
  const a = createMediaClip(asset, {
    start: 0,
    duration: 2 * SEC,
    sourceIn: SEC,
    withAudio: false,
    linkGroupId: 'g1',
  });
  a.id = 'A';
  const aAudio = createMediaClip(asset, {
    start: 0,
    duration: 2 * SEC,
    sourceIn: SEC,
    withAudio: true,
    linkGroupId: 'g1',
  });
  aAudio.id = 'AA';
  aAudio.audio!.volumeDb.value = -6;
  aAudio.audio!.pan.value = 0.5;
  aAudio.audio!.fadeIn = 500_000;
  aAudio.audio!.fadeOut = 250_000;
  const b = createMediaClip(asset, { start: 3 * SEC, duration: SEC, sourceIn: 0, withAudio: false });
  b.id = 'B';
  b.transform.scaleX.value = 0.5;
  b.transform.scaleY.value = 0.5;
  b.transform.rotation.value = 90;
  b.transform.opacity.value = 0.5;
  b.transform.flipH = true;
  b.transform.crop.left.value = 0.1;
  b.transform.positionX.value = 100;
  const color = createColorClip('#ff8800', SEC, 500_000);
  color.id = 'C';
  v1.clips.push(a, b);
  v2.clips.push(color);
  a1.clips.push(aAudio);
  return p;
}
