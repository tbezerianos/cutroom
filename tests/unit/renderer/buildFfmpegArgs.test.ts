import { describe, expect, it } from 'vitest';
import { buildFfmpegArgs, crfLabel, exportRange } from '../../../src/renderer/export/buildFfmpegArgs';

import { fixtureProject, settings } from './exportFixture';

const SEC = 1_000_000;

describe('buildFfmpegArgs (EXP-*, spec §7.5)', () => {
  it('builds the expected graph and argv', () => {
    const p = fixtureProject();
    const { request, graph } = buildFfmpegArgs(p, p.activeSequenceId, settings(), 'C:\\out\\movie.mp4');
    expect(graph).toMatchSnapshot();
    expect(request.args).toMatchSnapshot();
    expect(request.args.at(-1)).toBe('C:\\out\\movie.mp4');
    expect(request.durationUs).toBe(4 * SEC);
    expect(request.inputs).toEqual(['C:\\media\\clip.mp4']);
    // Clip A: trimmed input from 1 s for 2 s; B from 0 s for 1 s; the audio clip reads 1 s for 2 s.
    const s = request.args.join(' ');
    expect(s).toContain('-ss 1 -t 2 -i C:\\media\\clip.mp4');
    expect(s).toContain('-ss 0 -t 1 -i C:\\media\\clip.mp4');
    expect(graph).toContain('amix=inputs=2:duration=first:dropout_transition=0:normalize=0');
    expect(graph).toContain('volume=0.501187');
    expect(graph).toContain('pan=stereo|c0=0.5*c0|c1=1*c1');
    expect(graph).toContain('afade=t=in:st=0:d=0.5');
    expect(graph).toContain('afade=t=out:st=1.75:d=0.25');
    expect(graph).toContain("enable='between(t,3,4)'");
    expect(graph).toContain('rotate=a=1.570796');
    expect(graph).toContain('colorchannelmixer=aa=0.5');
    expect(graph).toContain('hflip');
    expect(graph).toContain('color=c=0xFF8800');
  });

  it('honours the In/Out range (EXP-05) and audio-only formats', () => {
    const p = fixtureProject();
    const seq = p.sequences[p.activeSequenceId]!;
    seq.inPoint = 1_500_000;
    seq.outPoint = 3_500_000;
    expect(exportRange(seq, 'inout')).toEqual({ start: 1_500_000, end: 3_500_000 });
    const { request, graph } = buildFfmpegArgs(
      p,
      p.activeSequenceId,
      settings({ range: 'inout' }),
      'C:\\o.mp4',
    );
    expect(request.durationUs).toBe(2 * SEC);
    // A is cut to 1.5–2 s → source 2.5 s for 0.5 s; B starts 1.5 s into the export.
    expect(request.args.join(' ')).toContain('-ss 2.5 -t 0.5 -i');
    expect(graph).toContain("enable='between(t,1.5,2)'");
    const wav = buildFfmpegArgs(p, p.activeSequenceId, settings({ format: 'wav' }), 'C:\\o.wav');
    expect(wav.graph).not.toContain('overlay');
    expect(wav.request.args).toContain('pcm_s16le');
    expect(wav.request.args).not.toContain('-c:v');
  });

  it('letterboxes into a different output aspect and skips muted/solo-excluded audio', () => {
    const p = fixtureProject();
    const seq = p.sequences[p.activeSequenceId]!;
    seq.tracks[3]!.solo = true; // A2 solo → A1 silent
    const { graph } = buildFfmpegArgs(
      p,
      p.activeSequenceId,
      settings({ width: 1080, height: 1920 }),
      'C:\\o.mp4',
    );
    expect(graph).toContain('scale=1080:1920:force_original_aspect_ratio=decrease');
    expect(graph).toContain('pad=1080:1920');
    expect(graph).toContain('[abase]anull[aout]');
  });

  it('labels CRF values in plain language (EXP-04)', () => {
    expect([14, 18, 23, 30].map(crfLabel)).toEqual(['Best', 'High', 'Medium', 'Small file']);
  });
});
