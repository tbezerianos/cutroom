/** Canvas 2D renderer for the timeline (spec §2: canvas, DOM is too slow for long timelines). */
import { formatTimecode, fpsToNumber, type Micros, type Rational } from '@shared/time';
import { WAVEFORM_SAMPLE_RATE, WAVEFORM_SAMPLES_PER_PEAK, type DerivedMedia } from '@shared/types/media';
import type { Clip, ID, MediaAsset, Sequence } from '@shared/types/project';
import { clipEnd } from '../../core/timeline/query';
import { RULER_HEIGHT, rulerStep, timeToX, type Row } from './geometry';
import { getImage, getPeaks } from './assetCache';

export interface DrawState {
  width: number;
  height: number;
  dpr: number;
  seq: Sequence;
  media: Record<ID, MediaAsset>;
  derived: Record<string, DerivedMedia>;
  fps: Rational;
  rows: Row[];
  pxPerSecond: number;
  scrollX: number;
  scrollY: number;
  selected: ReadonlySet<ID>;
  playhead: Micros;
  snapIndicator: Micros | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  ghost: { trackIndex: number; start: Micros; duration: Micros } | null;
}

const C = {
  bg: '#16171a',
  lane: '#1c1d21',
  laneAlt: '#1f2024',
  laneLocked: '#1a1a1c',
  ruler: '#202227',
  tick: '#4a4d55',
  text: '#9a9ca5',
  video: '#35507e',
  audio: '#2c6b52',
  image: '#5d4a87',
  text2: '#e8e9ec',
  selected: '#f5a524',
  playhead: '#f05252',
  snap: '#3ecf8e',
  inout: 'rgba(245,165,36,0.10)',
  offline: '#a33',
};

function clipColor(clip: Clip, asset: MediaAsset | undefined, isAudioTrack: boolean): string {
  if (clip.color) return clip.color;
  if (clip.type === 'color') return clip.color;
  if (isAudioTrack) return C.audio;
  if (asset?.kind === 'image') return C.image;
  return C.video;
}

export function drawTimeline(ctx: CanvasRenderingContext2D, s: DrawState): void {
  const { width, height, dpr } = s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, width, height);
  ctx.font = '11px "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  const tMin = ((s.scrollX - 2) / s.pxPerSecond) * 1e6;
  const tMax = ((s.scrollX + width + 2) / s.pxPerSecond) * 1e6;
  const x = (t: Micros) => timeToX(t, s.pxPerSecond, s.scrollX);

  // In/out range shading.
  if (s.seq.inPoint !== undefined || s.seq.outPoint !== undefined) {
    const a = x(s.seq.inPoint ?? 0);
    const b = s.seq.outPoint !== undefined ? x(s.seq.outPoint) : width;
    ctx.fillStyle = C.inout;
    ctx.fillRect(a, 0, b - a, height);
  }

  // Lanes + clips.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, RULER_HEIGHT, width, height - RULER_HEIGHT);
  ctx.clip();
  for (const row of s.rows) {
    const track = s.seq.tracks[row.trackIndex];
    if (!track) continue;
    const y = RULER_HEIGHT + row.y - s.scrollY;
    if (y > height || y + row.height < RULER_HEIGHT) continue;
    ctx.fillStyle = track.locked ? C.laneLocked : row.trackIndex % 2 ? C.lane : C.laneAlt;
    ctx.fillRect(0, y, width, row.height - 1);
    const isAudio = track.kind === 'audio';
    const dim = (track.kind === 'video' && track.hidden) || (isAudio && track.muted);

    for (const clip of track.clips) {
      if (clipEnd(clip) < tMin) continue;
      if (clip.start > tMax) break;
      drawClip(
        ctx,
        s,
        clip,
        x(clip.start),
        y + 1,
        Math.max(1, x(clipEnd(clip)) - x(clip.start)),
        row.height - 3,
        isAudio,
        dim,
      );
    }
    if (track.locked) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      for (let hx = -((s.scrollX | 0) % 12); hx < width; hx += 12) ctx.fillRect(hx, y, 1, row.height - 1);
    }
  }

  // Drop ghost.
  if (s.ghost) {
    const row = s.rows.find((r) => r.trackIndex === s.ghost!.trackIndex);
    if (row) {
      const gy = RULER_HEIGHT + row.y - s.scrollY;
      ctx.fillStyle = 'rgba(245,165,36,0.25)';
      ctx.strokeStyle = C.selected;
      const gx = x(s.ghost.start);
      const gw = (s.ghost.duration / 1e6) * s.pxPerSecond;
      ctx.fillRect(gx, gy + 1, gw, row.height - 3);
      ctx.strokeRect(gx + 0.5, gy + 1.5, gw - 1, row.height - 4);
    }
  }

  // Marquee.
  if (s.marquee) {
    const { x0, y0, x1, y1 } = s.marquee;
    ctx.fillStyle = 'rgba(245,165,36,0.12)';
    ctx.strokeStyle = 'rgba(245,165,36,0.8)';
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
  }
  ctx.restore();

  drawRuler(ctx, s, x);

  // Markers.
  for (const m of s.seq.markers) {
    const mx = x(m.time);
    if (mx < -10 || mx > width + 10) continue;
    ctx.fillStyle = m.color || C.selected;
    ctx.beginPath();
    ctx.moveTo(mx - 5, 2);
    ctx.lineTo(mx + 5, 2);
    ctx.lineTo(mx + 5, 10);
    ctx.lineTo(mx, 15);
    ctx.lineTo(mx - 5, 10);
    ctx.fill();
  }

  // Snap indicator.
  if (s.snapIndicator !== null) {
    const sx = Math.round(x(s.snapIndicator)) + 0.5;
    ctx.strokeStyle = C.snap;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, RULER_HEIGHT);
    ctx.lineTo(sx, height);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Playhead.
  const px = Math.round(x(s.playhead)) + 0.5;
  if (px >= -8 && px <= width + 8) {
    ctx.strokeStyle = C.playhead;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, RULER_HEIGHT - 8);
    ctx.lineTo(px, height);
    ctx.stroke();
    ctx.fillStyle = C.playhead;
    ctx.beginPath();
    ctx.moveTo(px - 6, RULER_HEIGHT - 12);
    ctx.lineTo(px + 6, RULER_HEIGHT - 12);
    ctx.lineTo(px + 6, RULER_HEIGHT - 6);
    ctx.lineTo(px, RULER_HEIGHT);
    ctx.lineTo(px - 6, RULER_HEIGHT - 6);
    ctx.fill();
  }
}

function drawRuler(ctx: CanvasRenderingContext2D, s: DrawState, x: (t: Micros) => number): void {
  ctx.fillStyle = C.ruler;
  ctx.fillRect(0, 0, s.width, RULER_HEIGHT);
  ctx.fillStyle = '#2e3036';
  ctx.fillRect(0, RULER_HEIGHT - 1, s.width, 1);
  const { major, minor } = rulerStep(s.pxPerSecond, fpsToNumber(s.fps));
  const t0 = Math.max(0, Math.floor(s.scrollX / s.pxPerSecond / minor) * minor);
  const t1 = (s.scrollX + s.width) / s.pxPerSecond;
  ctx.strokeStyle = C.tick;
  ctx.beginPath();
  for (let t = t0; t <= t1; t += minor) {
    const tx = Math.round(x(t * 1e6)) + 0.5;
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    ctx.moveTo(tx, isMajor ? 12 : 20);
    ctx.lineTo(tx, RULER_HEIGHT - 1);
  }
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.font = '10px "Cascadia Mono", Consolas, monospace';
  for (let t = Math.floor(t0 / major) * major; t <= t1; t += major) {
    if (t < 0) continue;
    ctx.fillText(formatTimecode(Math.round(t * 1e6), s.fps), x(t * 1e6) + 4, 8);
  }
  ctx.font = '11px "Segoe UI", system-ui, sans-serif';
}

function drawClip(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  clip: Clip,
  cx: number,
  cy: number,
  cw: number,
  ch: number,
  isAudio: boolean,
  dim: boolean,
): void {
  const asset = clip.type === 'media' ? s.media[clip.mediaId] : undefined;
  const selected = s.selected.has(clip.id);
  ctx.save();
  ctx.globalAlpha = clip.enabled && !dim ? 1 : 0.4;
  ctx.fillStyle = clipColor(clip, asset, isAudio);
  ctx.fillRect(cx, cy, cw, ch);

  // Visible part of the clip only (performance with long clips).
  const vx0 = Math.max(cx, 0);
  const vx1 = Math.min(cx + cw, s.width);

  ctx.beginPath();
  ctx.rect(cx, cy, cw, ch);
  ctx.clip();

  const derived = asset ? s.derived[asset.cacheKey] : undefined;
  if (clip.type === 'media' && asset && derived) {
    const sourceAt = (px: number) => (clip.sourceIn + ((px - cx) / s.pxPerSecond) * 1e6 * clip.speed) / 1e6;
    if (!isAudio && derived.thumbnails && ch > 24) {
      const img = getImage(derived.thumbnails.url);
      if (img) {
        const { index } = derived.thumbnails;
        const th = ch - 14;
        const tw = (th * index.tileWidth) / index.tileHeight;
        const first = Math.floor((vx0 - cx) / tw);
        for (let i = first; cx + i * tw < vx1; i++) {
          const dx = cx + i * tw;
          const frame =
            asset.kind === 'image'
              ? 0
              : Math.min(
                  index.count - 1,
                  Math.max(0, Math.floor(sourceAt(dx + tw / 2) / Math.max(index.interval, 1e-6))),
                );
          const sx = (frame % index.cols) * index.tileWidth;
          const sy = Math.floor(frame / index.cols) * index.tileHeight;
          ctx.drawImage(img, sx, sy, index.tileWidth, index.tileHeight, dx, cy + 14, tw, th);
        }
      }
    }
    if (isAudio && derived.waveformUrl) {
      const peaks = getPeaks(derived.waveformUrl);
      if (peaks) {
        const peaksPerSec = WAVEFORM_SAMPLE_RATE / WAVEFORM_SAMPLES_PER_PEAK;
        const mid = cy + 8 + (ch - 8) / 2;
        const amp = (ch - 12) / 2;
        const gain = Math.pow(10, (clip.audio?.volumeDb.value ?? 0) / 20);
        ctx.fillStyle = 'rgba(190,240,215,0.75)';
        const n = peaks.length / 2;
        for (let px = Math.floor(vx0); px < vx1; px++) {
          const a = Math.floor(sourceAt(px) * peaksPerSec);
          const b = Math.max(a + 1, Math.floor(sourceAt(px + 1) * peaksPerSec));
          let lo = 0;
          let hi = 0;
          for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
            lo = Math.min(lo, peaks[i * 2]!);
            hi = Math.max(hi, peaks[i * 2 + 1]!);
          }
          const top = mid - Math.min(1, hi * gain) * amp;
          const bot = mid - Math.max(-1, lo * gain) * amp;
          ctx.fillRect(px, top, 1, Math.max(1, bot - top));
        }
      }
    }
  }

  // Label strip.
  if (cw > 18) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(cx, cy, cw, 14);
    ctx.fillStyle = C.text2;
    const label = `${clip.linkGroupId ? '⛓ ' : ''}${clip.name}${clip.type === 'media' && clip.speed !== 1 ? ` (${Math.round(clip.speed * 100)}%)` : ''}`;
    ctx.fillText(label, Math.max(cx, 0) + 4, cy + 7, Math.max(10, Math.min(cw, vx1 - Math.max(cx, 0)) - 8));
  }
  if (asset?.status === 'offline') {
    ctx.fillStyle = C.offline;
    ctx.fillRect(cx, cy + ch - 4, cw, 4);
  }
  ctx.restore();

  // Fades (audio corner handles) as diagonal lines.
  if (clip.audio && isAudio && (clip.audio.fadeIn > 0 || clip.audio.fadeOut > 0)) {
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    if (clip.audio.fadeIn > 0) {
      ctx.moveTo(cx, cy + ch);
      ctx.lineTo(cx + (clip.audio.fadeIn / 1e6) * s.pxPerSecond, cy + 14);
    }
    if (clip.audio.fadeOut > 0) {
      ctx.moveTo(cx + cw - (clip.audio.fadeOut / 1e6) * s.pxPerSecond, cy + 14);
      ctx.lineTo(cx + cw, cy + ch);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = selected ? C.selected : 'rgba(0,0,0,0.5)';
  ctx.lineWidth = selected ? 2 : 1;
  ctx.strokeRect(
    cx + (selected ? 1 : 0.5),
    cy + (selected ? 1 : 0.5),
    cw - (selected ? 2 : 1),
    ch - (selected ? 2 : 1),
  );
  ctx.lineWidth = 1;
}
