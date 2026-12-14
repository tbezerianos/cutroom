import { describe, expect, it } from 'vitest';
import { defaultTransform } from '../../../src/shared/factories';
import {
  clipGeometry,
  dbToGain,
  evalProp,
  fadeGain,
  fittedSize,
  resolveTransform,
  rotatedBounds,
} from '../../../src/shared/render/layout';

const R = (patch: Partial<ReturnType<typeof resolveTransform>> = {}) => ({
  ...resolveTransform(defaultTransform(), 0),
  ...patch,
});

describe('fittedSize', () => {
  it('fit letterboxes, fill crops, stretch fills', () => {
    expect(fittedSize(1080, 1920, 1920, 1080, 'fit')).toEqual({ w: 607.5, h: 1080 });
    expect(fittedSize(1080, 1920, 1920, 1080, 'fill').h).toBeCloseTo(3413.333, 2);
    expect(fittedSize(1080, 1920, 1920, 1080, 'stretch')).toEqual({ w: 1920, h: 1080 });
    expect(fittedSize(1280, 720, 1920, 1080, 'fit')).toEqual({ w: 1920, h: 1080 });
  });
});

describe('clipGeometry', () => {
  it('default transform fills the frame exactly', () => {
    const g = clipGeometry(R(), 1920, 1080, 1920, 1080, 'fit');
    expect(g.corners).toEqual([
      { x: 0, y: 0 },
      { x: 1920, y: 0 },
      { x: 1920, y: 1080 },
      { x: 0, y: 1080 },
    ]);
    expect(g.uvs[0]).toEqual({ x: 0, y: 0 });
    expect(g.center).toEqual({ x: 960, y: 540 });
  });

  it('applies position, scale, rotation about the anchor', () => {
    const g = clipGeometry(R({ positionX: 100, scaleX: 0.5, scaleY: 0.5 }), 1920, 1080, 1920, 1080, 'fit');
    expect(g.corners[0]).toEqual({ x: 580, y: 270 });
    expect(g.width).toBe(960);
    const r = clipGeometry(R({ rotation: 90 }), 1920, 1080, 1920, 1080, 'fit');
    // TL corner (-960,-540) rotated 90° clockwise (y down) → (540,-960) from centre.
    expect(r.corners[0].x).toBeCloseTo(960 + 540);
    expect(r.corners[0].y).toBeCloseTo(540 - 960);
  });

  it('crop shrinks the quad in place and flips mirror the UVs', () => {
    const crop = { left: 0.25, right: 0, top: 0, bottom: 0.5 };
    const g = clipGeometry(R({ crop, flipH: true }), 1920, 1080, 1920, 1080, 'fit');
    expect(g.corners[0]).toEqual({ x: 480, y: 0 });
    expect(g.corners[2]).toEqual({ x: 1920, y: 540 });
    expect(g.uvs[0]).toEqual({ x: 0.75, y: 0 });
    expect(g.uvs[1]).toEqual({ x: 0, y: 0 });
    expect(g.center).toEqual({ x: 1200, y: 270 });
  });
});

describe('helpers', () => {
  it('rotatedBounds', () => {
    const b = rotatedBounds(100, 50, 90);
    expect(b.w).toBeCloseTo(50);
    expect(b.h).toBeCloseTo(100);
  });
  it('evalProp interpolates keyframes', () => {
    const p = {
      value: 0,
      keyframes: [
        { time: 0, value: 0, easing: 'linear' as const },
        { time: 100, value: 10, easing: 'hold' as const },
        { time: 200, value: 20, easing: 'linear' as const },
      ],
    };
    expect(evalProp(p, 50)).toBe(5);
    expect(evalProp(p, 150)).toBe(10);
    expect(evalProp(p, 500)).toBe(20);
  });
  it('gain helpers', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-60)).toBe(0);
    expect(dbToGain(6)).toBeCloseTo(1.995, 2);
    expect(fadeGain(50, 1000, 100, 100)).toBe(0.5);
    expect(fadeGain(950, 1000, 100, 100)).toBe(0.5);
    expect(fadeGain(500, 1000, 100, 100)).toBe(1);
  });
});
