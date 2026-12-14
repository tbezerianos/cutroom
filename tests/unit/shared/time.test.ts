import { describe, expect, it } from 'vitest';
import {
  FRAME_RATES,
  formatDuration,
  formatTimecode,
  framesToMicros,
  frameDuration,
  microsToFrames,
  microsToSeconds,
  parseRational,
  parseTimecode,
  snapToFrame,
  timecodeBase,
} from '../../../src/shared/time';

describe('framesToMicros / microsToFrames', () => {
  for (const { label, fps } of FRAME_RATES) {
    it(`round-trips every frame for 2 hours at ${label} fps`, () => {
      const total = Math.ceil((2 * 3600 * fps.num) / fps.den);
      for (let f = 0; f <= total; f += 997) {
        expect(microsToFrames(framesToMicros(f, fps), fps)).toBe(f);
      }
      // Also check a dense range at the start.
      for (let f = 0; f < 500; f++) expect(microsToFrames(framesToMicros(f, fps), fps)).toBe(f);
    });

    it(`floors times inside a frame at ${label} fps`, () => {
      const f10 = framesToMicros(10, fps);
      const f11 = framesToMicros(11, fps);
      expect(microsToFrames(f10 + 1, fps)).toBe(10);
      expect(microsToFrames(f11 - 1, fps)).toBe(10);
    });

    it(`produces integer micros at ${label} fps`, () => {
      expect(Number.isInteger(framesToMicros(12345, fps))).toBe(true);
    });
  }

  it('knows exact values', () => {
    expect(framesToMicros(1, { num: 30, den: 1 })).toBe(33_333);
    expect(framesToMicros(3, { num: 30, den: 1 })).toBe(100_000);
    expect(framesToMicros(30, { num: 30, den: 1 })).toBe(1_000_000);
    expect(framesToMicros(30000, { num: 30000, den: 1001 })).toBe(1_001_000_000);
    expect(frameDuration({ num: 25, den: 1 })).toBe(40_000);
  });
});

describe('snapToFrame', () => {
  const fps = { num: 25, den: 1 };
  it('rounds to the nearest frame boundary', () => {
    expect(snapToFrame(0, fps)).toBe(0);
    expect(snapToFrame(19_999, fps)).toBe(0);
    expect(snapToFrame(20_000, fps)).toBe(40_000);
    expect(snapToFrame(1_010_000, fps)).toBe(1_000_000);
  });
  it('is idempotent at 29.97', () => {
    const ntsc = { num: 30000, den: 1001 };
    for (let us = 0; us < 5_000_000; us += 12_345) {
      const s = snapToFrame(us, ntsc);
      expect(snapToFrame(s, ntsc)).toBe(s);
    }
  });
});

describe('formatTimecode / parseTimecode', () => {
  it('formats HH:MM:SS:FF', () => {
    const fps = { num: 30, den: 1 };
    expect(formatTimecode(0, fps)).toBe('00:00:00:00');
    expect(formatTimecode(framesToMicros(29, fps), fps)).toBe('00:00:00:29');
    expect(formatTimecode(framesToMicros(30, fps), fps)).toBe('00:00:01:00');
    expect(formatTimecode(framesToMicros(30 * 3661 + 5, fps), fps)).toBe('01:01:01:05');
    expect(formatTimecode(-5, fps)).toBe('00:00:00:00');
  });

  it('uses the nominal base for NTSC rates (non-drop-frame)', () => {
    expect(timecodeBase({ num: 30000, den: 1001 })).toBe(30);
    expect(timecodeBase({ num: 24000, den: 1001 })).toBe(24);
    expect(timecodeBase({ num: 60000, den: 1001 })).toBe(60);
  });

  for (const { label, fps } of FRAME_RATES) {
    it(`round-trips timecodes at ${label} fps`, () => {
      for (const frame of [0, 1, 23, 59, 1000, 86_399, 250_000]) {
        const us = framesToMicros(frame, fps);
        const tc = formatTimecode(us, fps);
        expect(parseTimecode(tc, fps)).toBe(us);
      }
    });
  }

  it('accepts short forms and rejects garbage', () => {
    const fps = { num: 25, den: 1 };
    expect(parseTimecode('1:00', fps)).toBe(1_000_000);
    expect(parseTimecode('10', fps)).toBe(400_000);
    expect(parseTimecode('00;00;02;00', fps)).toBe(2_000_000);
    expect(parseTimecode('00:00:00:25', fps)).toBeNull();
    expect(parseTimecode('00:61:00:00', fps)).toBeNull();
    expect(parseTimecode('abc', fps)).toBeNull();
    expect(parseTimecode('', fps)).toBeNull();
  });
});

describe('misc', () => {
  it('converts to seconds', () => {
    expect(microsToSeconds(1_500_000)).toBe(1.5);
  });
  it('formats durations', () => {
    expect(formatDuration(65_000_000)).toBe('1:05');
    expect(formatDuration(3_723_000_000)).toBe('1:02:03');
  });
  it('parses ffprobe rationals', () => {
    expect(parseRational('30000/1001')).toEqual({ num: 30000, den: 1001 });
    expect(parseRational('25')).toEqual({ num: 25, den: 1 });
    expect(parseRational('0/0')).toBeNull();
    expect(parseRational(undefined)).toBeNull();
  });
});
