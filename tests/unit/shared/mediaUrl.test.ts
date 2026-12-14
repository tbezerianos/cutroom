import { describe, expect, it } from 'vitest';
import { fromMediaUrl, mimeForPath, parseRange, toMediaUrl } from '@shared/mediaUrl';

describe('media URL round-trip', () => {
  it.each([
    'C:\\Users\\me\\Videos\\clip.mp4',
    'C:\\Users\\debbi\\OneDrive\\Έγγραφα\\my clip #1 (final)?.mov',
    'D:\\a%20b\\c.wav',
  ])('round-trips %s', (p) => {
    expect(fromMediaUrl(toMediaUrl(p))).toBe(p);
  });

  it('rejects foreign URLs', () => {
    expect(fromMediaUrl('https://example.com/x.mp4')).toBeNull();
    expect(fromMediaUrl('cutroom-media://other/abc')).toBeNull();
    expect(fromMediaUrl('cutroom-media://file/')).toBeNull();
  });

  it('rejects malformed encoding', () => {
    expect(fromMediaUrl('cutroom-media://file/%E0%A4%A')).toBeNull();
  });
});

describe('parseRange', () => {
  const size = 1000;

  it('returns null without a header', () => {
    expect(parseRange(null, size)).toBeNull();
    expect(parseRange('', size)).toBeNull();
  });

  it('parses open-ended ranges', () => {
    expect(parseRange('bytes=0-', size)).toEqual({ start: 0, end: 999 });
    expect(parseRange('bytes=500-', size)).toEqual({ start: 500, end: 999 });
  });

  it('parses closed ranges and clamps the end', () => {
    expect(parseRange('bytes=10-19', size)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=900-5000', size)).toEqual({ start: 900, end: 999 });
  });

  it('parses suffix ranges', () => {
    expect(parseRange('bytes=-100', size)).toEqual({ start: 900, end: 999 });
    expect(parseRange('bytes=-5000', size)).toEqual({ start: 0, end: 999 });
  });

  it('flags unsatisfiable ranges', () => {
    expect(parseRange('bytes=1000-', size)).toBe('unsatisfiable');
    expect(parseRange('bytes=20-10', size)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', size)).toBe('unsatisfiable');
    expect(parseRange('bytes=0-', 0)).toBe('unsatisfiable');
  });

  it('ignores unsupported syntax (multi-range, other units)', () => {
    expect(parseRange('bytes=0-1,5-6', size)).toBeNull();
    expect(parseRange('items=0-1', size)).toBeNull();
    expect(parseRange('bytes=-', size)).toBeNull();
  });
});

describe('mimeForPath', () => {
  it('maps known extensions case-insensitively', () => {
    expect(mimeForPath('C:\\a\\B.MP4')).toBe('video/mp4');
    expect(mimeForPath('x.wav')).toBe('audio/wav');
    expect(mimeForPath('x.png')).toBe('image/png');
  });
  it('falls back to octet-stream', () => {
    expect(mimeForPath('noext')).toBe('application/octet-stream');
    expect(mimeForPath('x.xyz')).toBe('application/octet-stream');
  });
});
