import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createProject } from '../../../src/shared/factories';
import { framesToMicros } from '../../../src/shared/time';
import type { MediaAsset, Project, Sequence } from '../../../src/shared/types/project';
import * as ops from '../../../src/renderer/core/timeline/ops';
import { editPoints, findClip, sequenceDuration } from '../../../src/renderer/core/timeline/query';
import { snapEdges, snapTargets } from '../../../src/renderer/core/timeline/snapping';
import { History } from '../../../src/renderer/core/history';
import * as cmd from '../../../src/renderer/core/commands/timeline';
import { sampleAsset } from '../shared/fixtures';

const fps = { num: 30, den: 1 };
const F = (n: number) => framesToMicros(n, fps);
const SEC = 1_000_000;

let counter = 0;
const ctxFor = (media: Record<string, MediaAsset>): ops.OpContext => ({
  fps,
  media,
  newId: () => `id${++counter}`,
});

const video = sampleAsset({ id: 'v', durationUs: 10 * SEC }); // video with audio
const audio = sampleAsset({ id: 'a', kind: 'audio', video: undefined, durationUs: 4 * SEC, name: 'a.wav' });
const image = sampleAsset({ id: 'i', kind: 'image', audio: undefined, durationUs: 0, name: 'i.png' });
const media = { v: video, a: audio, i: image };

function setup(): { seq: Sequence; ctx: ops.OpContext } {
  const p = createProject('t');
  const seq = p.sequences[p.activeSequenceId]!;
  return { seq, ctx: ctxFor(media) };
}

function check(seq: Sequence) {
  expect(ops.validateSequence(seq, media, fps)).toEqual([]);
}

const V1 = 0;
const V2 = 1;
const A1 = 2;

describe('addMediaClips (TL-02)', () => {
  it('creates a linked video + audio pair on V1/A1', () => {
    const { seq, ctx } = setup();
    const ids = ops.addMediaClips(seq, video, V1, 0, ctx);
    expect(ids).toHaveLength(2);
    expect(seq.tracks[V1]!.clips).toHaveLength(1);
    expect(seq.tracks[A1]!.clips).toHaveLength(1);
    const [v, a] = [seq.tracks[V1]!.clips[0]!, seq.tracks[A1]!.clips[0]!];
    expect(v.linkGroupId).toBeDefined();
    expect(v.linkGroupId).toBe(a.linkGroupId);
    expect(v.duration).toBe(10 * SEC);
    expect(v.audio).toBeUndefined();
    expect(a.audio).toBeDefined();
    check(seq);
  });

  it('pairs V2 with A2 and creates the audio track if missing', () => {
    const { seq, ctx } = setup();
    ops.addMediaClips(seq, video, V2, 0, ctx);
    expect(seq.tracks.map((t) => [t.name, t.clips.length])).toEqual([
      ['V1', 0],
      ['V2', 1],
      ['A1', 0],
      ['A2', 1],
    ]);
    const p = createProject('x');
    const s2 = p.sequences[p.activeSequenceId]!;
    s2.tracks.splice(3, 1); // only A1
    ops.addMediaClips(s2, video, V2, 0, ctx);
    expect(s2.tracks.map((t) => t.name)).toEqual(['V1', 'V2', 'A1', 'A2']);
    check(s2);
  });

  it('routes audio-only files to audio tracks and images to video tracks', () => {
    const { seq, ctx } = setup();
    ops.addMediaClips(seq, audio, V1, 0, ctx);
    expect(seq.tracks[A1]!.clips).toHaveLength(1);
    ops.addMediaClips(seq, image, A1, 0, ctx);
    expect(seq.tracks[V1]!.clips[0]!.duration).toBe(ops.DEFAULT_IMAGE_DURATION);
    check(seq);
  });

  it('overwrites what is under the drop (TL-03)', () => {
    const { seq, ctx } = setup();
    ops.addMediaClips(seq, image, V1, 0, ctx); // 0–5 s
    ops.addMediaClips(seq, image, V1, 2 * SEC, ctx); // 2–7 s overwrites the tail
    const clips = seq.tracks[V1]!.clips;
    expect(clips.map((c) => [c.start, c.duration])).toEqual([
      [0, 2 * SEC],
      [2 * SEC, 5 * SEC],
    ]);
    check(seq);
  });

  it('refuses locked tracks', () => {
    const { seq, ctx } = setup();
    seq.tracks[V1]!.locked = true;
    expect(ops.addMediaClips(seq, image, V1, 0, ctx)).toEqual([]);
  });
});

describe('moveClips (TL-03, TL-13)', () => {
  it('moves linked partners together and clamps at 0', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, F(30), ctx);
    expect(ops.moveClips(seq, [vid!], F(15), 0, 'video', ctx)).toBe(true);
    expect(seq.tracks[V1]!.clips[0]!.start).toBe(F(45));
    expect(seq.tracks[A1]!.clips[0]!.start).toBe(F(45));
    ops.moveClips(seq, [vid!], -100 * SEC, 0, 'video', ctx);
    expect(seq.tracks[V1]!.clips[0]!.start).toBe(0);
    check(seq);
  });

  it('moves between tracks of the same kind only', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, 0, ctx);
    expect(ops.moveClips(seq, [vid!], 0, 1, 'video', ctx)).toBe(true);
    expect(seq.tracks[V2]!.clips).toHaveLength(1);
    expect(seq.tracks[A1]!.clips).toHaveLength(1); // audio partner keeps its track
    expect(ops.moveClips(seq, [vid!], 0, 1, 'video', ctx)).toBe(false); // no V3
    check(seq);
  });

  it('overwrites at the destination', () => {
    const { seq, ctx } = setup();
    const [a] = ops.addMediaClips(seq, image, V1, 0, ctx);
    ops.addMediaClips(seq, image, V1, 6 * SEC, ctx);
    ops.moveClips(seq, [a!], 4 * SEC, 0, 'video', ctx); // 4–9 over 6–11
    expect(seq.tracks[V1]!.clips.map((c) => [c.start, c.duration])).toEqual([
      [4 * SEC, 5 * SEC],
      [9 * SEC, 2 * SEC],
    ]);
    check(seq);
  });

  it('does nothing on locked tracks', () => {
    const { seq, ctx } = setup();
    const [a] = ops.addMediaClips(seq, image, V1, 0, ctx);
    seq.tracks[V1]!.locked = true;
    expect(ops.moveClips(seq, [a!], SEC, 0, 'video', ctx)).toBe(false);
    seq.tracks[V1]!.locked = false;
    seq.tracks[V2]!.locked = true;
    expect(ops.moveClips(seq, [a!], 0, 1, 'video', ctx)).toBe(false);
  });
});

describe('trimClip (TL-04)', () => {
  it('cannot trim past the source media', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, F(30), ctx);
    expect(ops.trimClip(seq, vid!, 'end', 5 * SEC, ctx)).toBe(0); // already full length
    expect(ops.trimClip(seq, vid!, 'start', -F(10), ctx)).toBe(0); // no head handle
    expect(ops.trimClip(seq, vid!, 'start', F(15), ctx)).toBe(F(15));
    const v = findClip(seq, vid!)!.clip;
    expect(v.start).toBe(F(45));
    expect(v.type === 'media' && v.sourceIn).toBe(F(15));
    // Linked audio trimmed identically.
    expect(seq.tracks[A1]!.clips[0]!.start).toBe(F(45));
    // Now there is head handle again, but only 15 frames of it.
    expect(ops.trimClip(seq, vid!, 'start', -F(100), ctx)).toBe(-F(15));
    check(seq);
  });

  it('images can be extended indefinitely', () => {
    const { seq, ctx } = setup();
    const [img] = ops.addMediaClips(seq, image, V1, 0, ctx);
    expect(ops.trimClip(seq, img!, 'end', 60 * SEC, ctx)).toBe(60 * SEC);
    check(seq);
  });

  it('stops at neighbours and keeps at least one frame', () => {
    const { seq, ctx } = setup();
    const [a] = ops.addMediaClips(seq, image, V1, 0, ctx);
    ops.addMediaClips(seq, image, V1, 6 * SEC, ctx);
    expect(ops.trimClip(seq, a!, 'end', 3 * SEC, ctx)).toBe(SEC);
    expect(ops.trimClip(seq, a!, 'end', -60 * SEC, ctx)).toBe(-(6 * SEC - F(1)));
    expect(findClip(seq, a!)!.clip.duration).toBe(F(1));
    check(seq);
  });

  it('keeps ends frame-aligned at 29.97', () => {
    const ntsc = { num: 30000, den: 1001 };
    const p = createProject('n', {
      width: 1920,
      height: 1080,
      fps: ntsc,
      sampleRate: 48000,
      backgroundColor: '#000',
    });
    const seq = p.sequences[p.activeSequenceId]!;
    const ctx = { ...ctxFor(media), fps: ntsc };
    const [vid] = ops.addMediaClips(seq, video, V1, framesToMicros(7, ntsc), ctx);
    ops.trimClip(seq, vid!, 'start', framesToMicros(3, ntsc), ctx);
    ops.trimClip(seq, vid!, 'end', -framesToMicros(5, ntsc), ctx);
    expect(ops.validateSequence(seq, media, ntsc)).toEqual([]);
  });
});

describe('splitClips (TL-05)', () => {
  it('splits linked clips into two linked pairs with continuous source', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, 0, ctx);
    const created = ops.splitClips(seq, [vid!], F(90), ctx);
    expect(created).toHaveLength(2);
    const [l, r] = seq.tracks[V1]!.clips;
    expect([l!.start, l!.duration, r!.start, r!.duration]).toEqual([0, F(90), F(90), 10 * SEC - F(90)]);
    expect(r!.type === 'media' && r!.sourceIn).toBe(F(90));
    const [al, ar] = seq.tracks[A1]!.clips;
    expect(al!.linkGroupId).toBe(l!.linkGroupId);
    expect(ar!.linkGroupId).toBe(r!.linkGroupId);
    expect(l!.linkGroupId).not.toBe(r!.linkGroupId);
    check(seq);
  });

  it('splits everything under the playhead when nothing is selected', () => {
    const { seq, ctx } = setup();
    ops.addMediaClips(seq, video, V1, 0, ctx);
    ops.addMediaClips(seq, image, V2, 0, ctx);
    const ids = ops.clipsAtTime(seq, SEC);
    expect(ids).toHaveLength(3);
    expect(ops.splitClips(seq, ids, SEC, ctx)).toHaveLength(3);
    check(seq);
  });

  it('ignores split points on clip boundaries and locked tracks', () => {
    const { seq, ctx } = setup();
    const [img] = ops.addMediaClips(seq, image, V1, 0, ctx);
    expect(ops.splitClips(seq, [img!], 0, ctx)).toEqual([]);
    expect(ops.splitClips(seq, [img!], 5 * SEC, ctx)).toEqual([]);
    seq.tracks[V1]!.locked = true;
    expect(ops.splitClips(seq, [img!], SEC, ctx)).toEqual([]);
  });

  it('shifts keyframes of the right piece', () => {
    const { seq, ctx } = setup();
    const [img] = ops.addMediaClips(seq, image, V1, 0, ctx);
    findClip(seq, img!)!.clip.transform.opacity.keyframes = [
      { time: 0, value: 0, easing: 'linear' },
      { time: 4 * SEC, value: 1, easing: 'linear' },
    ];
    ops.splitClips(seq, [img!], SEC, ctx);
    const right = seq.tracks[V1]!.clips[1]!;
    expect(right.transform.opacity.keyframes.map((k) => k.time)).toEqual([-SEC, 3 * SEC]);
  });
});

describe('delete / ripple delete (TL-06)', () => {
  it('delete leaves a gap and removes linked partners', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, 0, ctx);
    ops.addMediaClips(seq, image, V1, 10 * SEC, ctx);
    expect(ops.deleteClips(seq, [vid!], ctx)).toBe(2);
    expect(seq.tracks[V1]!.clips[0]!.start).toBe(10 * SEC);
    expect(seq.tracks[A1]!.clips).toHaveLength(0);
  });

  it('ripple delete closes the gap on affected tracks', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, 0, ctx);
    ops.addMediaClips(seq, video, V1, 10 * SEC, ctx);
    ops.rippleDelete(seq, [vid!], ctx);
    expect(seq.tracks[V1]!.clips.map((c) => c.start)).toEqual([0]);
    expect(seq.tracks[A1]!.clips.map((c) => c.start)).toEqual([0]);
    check(seq);
  });
});

describe('copy / paste (TL-12)', () => {
  it('pastes at the playhead on the original tracks with new ids and new link groups', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, 0, ctx);
    const items = ops.copyClips(seq, [vid!]);
    expect(items).toHaveLength(2);
    const created = ops.pasteClips(seq, items, 12 * SEC, ctx);
    expect(created).toHaveLength(2);
    expect(seq.tracks[V1]!.clips.map((c) => c.start)).toEqual([0, 12 * SEC]);
    const [o, n] = seq.tracks[V1]!.clips;
    expect(n!.id).not.toBe(o!.id);
    expect(n!.linkGroupId).toBeDefined();
    expect(n!.linkGroupId).not.toBe(o!.linkGroupId);
    check(seq);
  });

  it('keeps relative offsets of multiple clips', () => {
    const { seq, ctx } = setup();
    const [a] = ops.addMediaClips(seq, image, V1, SEC, ctx);
    const [b] = ops.addMediaClips(seq, image, V2, 3 * SEC, ctx);
    ops.pasteClips(seq, ops.copyClips(seq, [a!, b!]), 20 * SEC, ctx);
    expect(seq.tracks[V1]!.clips.at(-1)!.start).toBe(20 * SEC);
    expect(seq.tracks[V2]!.clips.at(-1)!.start).toBe(22 * SEC);
    check(seq);
  });
});

describe('link / unlink / enable / gaps / tracks', () => {
  it('links only clips that line up; unlink detaches audio (AUD-05)', () => {
    const { seq, ctx } = setup();
    const [vid, aud] = ops.addMediaClips(seq, video, V1, 0, ctx);
    expect(ops.unlinkClips(seq, [vid!])).toBe(2);
    ops.moveClips(seq, [aud!], SEC, 0, null, ctx);
    expect(findClip(seq, vid!)!.clip.start).toBe(0);
    expect(ops.linkClips(seq, [vid!, aud!], ctx)).toBe(false);
    ops.moveClips(seq, [aud!], -SEC, 0, null, ctx);
    expect(ops.linkClips(seq, [vid!, aud!], ctx)).toBe(true);
    check(seq);
  });

  it('disables linked clips together (TL-20)', () => {
    const { seq, ctx } = setup();
    const [vid] = ops.addMediaClips(seq, video, V1, 0, ctx);
    ops.setClipsEnabled(seq, [vid!], false);
    expect(seq.tracks[A1]!.clips[0]!.enabled).toBe(false);
  });

  it('closes gaps on a track (TL-21)', () => {
    const { seq, ctx } = setup();
    ops.addMediaClips(seq, image, V1, 2 * SEC, ctx);
    ops.addMediaClips(seq, image, V1, 9 * SEC, ctx);
    ops.closeGaps(seq, seq.tracks[V1]!.id, ctx);
    expect(seq.tracks[V1]!.clips.map((c) => c.start)).toEqual([0, 5 * SEC]);
  });

  it('adds, removes and reorders tracks keeping video before audio', () => {
    const { seq, ctx } = setup();
    ops.addTrack(seq, 'video', ctx);
    ops.addTrack(seq, 'audio', ctx);
    expect(seq.tracks.map((t) => t.name)).toEqual(['V1', 'V2', 'V3', 'A1', 'A2', 'A3']);
    const v3 = seq.tracks[2]!.id;
    expect(ops.moveTrack(seq, v3, 1)).toBe(false);
    expect(ops.moveTrack(seq, v3, -1)).toBe(true);
    expect(seq.tracks.map((t) => t.name)).toEqual(['V1', 'V3', 'V2', 'A1', 'A2', 'A3']);
    expect(ops.removeTrack(seq, v3, ctx)).toBe(true);
    const onlyAudio = seq.tracks.filter((t) => t.kind === 'audio');
    ops.removeTrack(seq, onlyAudio[0]!.id, ctx);
    ops.removeTrack(seq, onlyAudio[1]!.id, ctx);
    expect(ops.removeTrack(seq, onlyAudio[2]!.id, ctx)).toBe(false); // last audio track stays
    check(seq);
  });
});

describe('snapping (TL-07) and queries', () => {
  it('snaps the nearest moving edge within the threshold', () => {
    const targets = [0, 100, 500, 1000];
    expect(snapEdges([95], targets, 10)).toEqual({ offset: 5, target: 100 });
    expect(snapEdges([300, 490], targets, 20)).toEqual({ offset: 10, target: 500 });
    expect(snapEdges([300], targets, 20)).toEqual({ offset: 0, target: null });
  });

  it('collects targets from clips, playhead, markers and in/out but not moving clips', () => {
    const { seq, ctx } = setup();
    const [img] = ops.addMediaClips(seq, image, V1, SEC, ctx);
    seq.markers.push({ id: 'm', time: 7 * SEC, duration: 0, name: '', color: '', notes: '' });
    seq.inPoint = 8 * SEC;
    expect(snapTargets(seq, 3 * SEC)).toEqual([0, SEC, 3 * SEC, 6 * SEC, 7 * SEC, 8 * SEC]);
    expect(snapTargets(seq, 3 * SEC, new Set([img!]))).toEqual([0, 3 * SEC, 7 * SEC, 8 * SEC]);
    expect(editPoints(seq)).toEqual([0, SEC, 6 * SEC]);
    expect(sequenceDuration(seq)).toBe(6 * SEC);
  });
});

describe('commands undo exactly (spec §11.1)', () => {
  function project(): Project {
    const p = createProject('cmd');
    p.media = { ...media };
    return p;
  }

  it('every timeline command → apply → undo returns the previous project', () => {
    const h = new History();
    let p = project();
    const steps: (() => ReturnType<typeof cmd.addTrack>)[] = [];
    const out: cmd.CommandOutput = { ids: [] };
    p = h.execute(p, cmd.addMediaToTimeline([video, image], V1, 0, out));
    const [vid, , img] = out.ids;
    steps.push(
      () => cmd.moveClips([img!], SEC, 1, 'video'),
      () => cmd.trimClip(vid!, 'end', -SEC),
      () => cmd.splitClips([vid!], 2 * SEC),
      () => cmd.splitClips(null, 3 * SEC),
      () => cmd.setClipsEnabled([vid!], false),
      () => cmd.unlinkClips([vid!]),
      () => cmd.addTrack('audio'),
      () => cmd.setTrackProps(p.sequences[p.activeSequenceId]!.tracks[0]!.id, { muted: true, height: 80 }),
      () => cmd.setTransformValue([vid!], 'scaleX', 0.5),
      () => cmd.setFitMode([vid!], 'fill'),
      () => cmd.setClipAudio([out.ids[1]!], { volumeDb: -6, fadeIn: SEC }),
      () => cmd.setInOut(SEC, 4 * SEC),
      () => cmd.pasteClips(ops.copyClips(p.sequences[p.activeSequenceId]!, [vid!]), 20 * SEC),
      () => cmd.rippleDelete([vid!]),
      () => cmd.deleteClips([img!]),
      () => cmd.resetClipGroup([vid!], 'transform'),
    );
    for (const make of steps) {
      const before = p;
      const after = h.execute(p, make());
      expect(ops.validateSequence(after.sequences[after.activeSequenceId]!, media, fps)).toEqual([]);
      if (after !== before) {
        const undone = h.undo(after);
        expect(undone).toEqual(before);
        p = h.redo(undone);
        expect(p).toEqual(after);
      }
    }
  });

  it('a drag preview applies relative to the pre-drag state', () => {
    const h = new History();
    let p = project();
    const out: cmd.CommandOutput = { ids: [] };
    p = h.execute(p, cmd.addMediaToTimeline([image], V1, 0, out));
    const id = out.ids[0]!;
    h.begin('Move Clip');
    p = h.preview(p, cmd.moveClips([id], SEC, 0, 'video'));
    p = h.preview(p, cmd.moveClips([id], 2 * SEC, 0, 'video'));
    p = h.commit(p);
    expect(p.sequences[p.activeSequenceId]!.tracks[V1]!.clips[0]!.start).toBe(2 * SEC);
    expect(h.size).toBe(2);
  });

  for (const [label, rate, seed0] of [
    ['30', { num: 30, den: 1 }, 42],
    ['29.97', { num: 30000, den: 1001 }, 7],
    ['23.976', { num: 24000, den: 1001 }, 99],
  ] as const)
    it(`stays valid through 600 randomized edits at ${label} fps (fuzz)`, () => {
      let seed: number = seed0;
      const F = (n: number) => framesToMicros(n, rate);
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const h = new History();
      let p = project();
      p = { ...p, settings: { ...p.settings, fps: rate } };
      const pickClip = () => {
        const all = p.sequences[p.activeSequenceId]!.tracks.flatMap((t) => t.clips);
        return all[Math.floor(rnd() * all.length)]?.id;
      };
      for (let i = 0; i < 600; i++) {
        const r = rnd();
        const t = F(Math.floor(rnd() * 600));
        const id = pickClip();
        let c;
        if (r < 0.2 || !id)
          c = cmd.addMediaToTimeline(
            [[video, audio, image][Math.floor(rnd() * 3)]!],
            Math.floor(rnd() * 4),
            t,
          );
        else if (r < 0.35)
          c = cmd.moveClips([id], F(Math.floor(rnd() * 120) - 60), Math.floor(rnd() * 3) - 1, 'video');
        else if (r < 0.5)
          c = cmd.trimClip(id, rnd() < 0.5 ? 'start' : 'end', F(Math.floor(rnd() * 120) - 60));
        else if (r < 0.62) c = cmd.splitClips(null, t);
        else if (r < 0.7) c = cmd.deleteClips([id]);
        else if (r < 0.77) c = cmd.rippleDelete([id]);
        else if (r < 0.85) c = cmd.pasteClips(ops.copyClips(p.sequences[p.activeSequenceId]!, [id]), t);
        else if (r < 0.88) c = cmd.unlinkClips([id]);
        else if (r < 0.9)
          c = cmd.closeGaps(p.sequences[p.activeSequenceId]!.tracks[Math.floor(rnd() * 4)]!.id);
        else if (r < 0.95 && h.canUndo) {
          p = h.undo(p);
          continue;
        } else c = cmd.splitClips([id], t);
        const before = p;
        p = h.execute(p, c);
        const errors = ops.validateSequence(p.sequences[p.activeSequenceId]!, media, rate);
        expect(errors, `step ${i} ${c.label}`).toEqual([]);
        if (p !== before && rnd() < 0.2) {
          const undone = h.undo(p);
          expect(undone).toEqual(before);
          p = h.redo(undone);
        }
      }
    });
});

describe('immer compatibility', () => {
  it('ops work on Immer drafts', () => {
    const p = createProject('d');
    p.media = { ...media };
    const next = produce(p, (draft) => {
      const seq = draft.sequences[draft.activeSequenceId]!;
      ops.addMediaClips(seq, draft.media['v']!, V1, 0, ctxFor(draft.media));
      ops.splitClips(seq, ops.clipsAtTime(seq, SEC), SEC, ctxFor(draft.media));
    });
    expect(next.sequences[next.activeSequenceId]!.tracks[V1]!.clips).toHaveLength(2);
  });
});
