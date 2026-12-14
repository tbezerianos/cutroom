/**
 * Pure export graph builder (spec §7.5). Produces ffmpeg argv (never a shell string) for one
 * sequence. Layout comes from the same `layout.ts` the preview compositor uses (spec §8).
 *
 * Graph: a black `color` base at project size → each visible clip (V1 first) is trimmed with
 * -ss/-t, shifted with setpts to its timeline position, flipped/cropped/scaled/faded/rotated,
 * and overlaid with `enable` → scaled (letterboxed) to the output size. Audio clips are
 * trimmed, mixed (volume, pan, fades), delayed with adelay and summed with amix normalize=0
 * over a silent base.
 */
import { rationalToString, type Micros } from '@shared/time';
import type { Clip, MediaAsset, Project, Sequence, Track } from '@shared/types/project';
import { FORMAT_INFO, type ExportSettings, type FfmpegJobRequest } from '@shared/types/export';
import { displaySize } from '@shared/mediaInfo';
import { clipGeometry, dbToGain, resolveTransform, rotatedBounds } from '@shared/render/layout';
import { clipEnd, sequenceDuration } from '../core/timeline/query';

export interface ExportRange {
  start: Micros;
  end: Micros;
}

export function exportRange(seq: Sequence, range: ExportSettings['range']): ExportRange {
  const end = sequenceDuration(seq);
  if (
    range === 'inout' &&
    seq.inPoint !== undefined &&
    seq.outPoint !== undefined &&
    seq.outPoint > seq.inPoint
  ) {
    return { start: Math.max(0, seq.inPoint), end: Math.min(end, seq.outPoint) };
  }
  return { start: 0, end };
}

/** Seconds with µs precision, no exponent notation. */
const sec = (us: number): string => {
  const s = (Math.round(us) / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
};
const num = (v: number, digits = 4): string => {
  const s = v.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
};
const hex = (c: string): string => `0x${(/^#?([0-9a-f]{6})$/i.exec(c)?.[1] ?? '000000').toUpperCase()}`;

interface Piece {
  clip: Clip;
  track: Track;
  /** Portion of the clip inside the export range, timeline µs. */
  from: Micros;
  to: Micros;
}

function piecesOf(seq: Sequence, kind: Track['kind'], r: ExportRange): Piece[] {
  const out: Piece[] = [];
  for (const track of seq.tracks) {
    if (track.kind !== kind) continue;
    if (kind === 'video' && track.hidden) continue;
    for (const clip of track.clips) {
      if (!clip.enabled) continue;
      const from = Math.max(clip.start, r.start);
      const to = Math.min(clipEnd(clip), r.end);
      if (to > from) out.push({ clip, track, from, to });
    }
  }
  return out;
}

export interface BuildResult {
  request: FfmpegJobRequest;
  /** The filter graph (also inside args), exposed for tests. */
  graph: string;
}

export function buildFfmpegArgs(
  project: Project,
  sequenceId: string,
  settings: ExportSettings,
  outputPath: string,
): BuildResult {
  const seq = project.sequences[sequenceId];
  if (!seq) throw new Error(`Unknown sequence ${sequenceId}`);
  const info = FORMAT_INFO[settings.format];
  const range = exportRange(seq, settings.range);
  const duration = range.end - range.start;
  if (duration <= 0) throw new Error('Nothing to export: the sequence is empty');

  const { width: PW, height: PH } = project.settings;
  const fps = rationalToString(settings.fps);
  const D = sec(duration);
  const args: string[] = [];
  const inputs: string[] = [];
  const filters: string[] = [];
  let inputIndex = 0;

  const addInput = (path: string, before: string[]): number => {
    args.push(...before, '-i', path);
    if (!inputs.includes(path)) inputs.push(path);
    return inputIndex++;
  };
  const media = (c: Clip): MediaAsset | undefined =>
    c.type === 'media' ? project.media[c.mediaId] : undefined;

  // ---- video -------------------------------------------------------------------------------
  let vOut = '';
  if (info.video) {
    filters.push(`color=c=black:s=${PW}x${PH}:r=${fps}:d=${D},format=yuv420p[base]`);
    let prev = 'base';
    let n = 0;
    for (const p of piecesOf(seq, 'video', range)) {
      const c = p.clip;
      const asset = media(c);
      if (c.type === 'media' && (!asset || asset.kind === 'audio' || asset.status === 'offline')) continue;
      if (c.type === 'text') continue; // text clips are a v1.0 feature (TXT-*)
      const tr = resolveTransform(c.transform, p.from - c.start);
      if (tr.opacity <= 0) continue;
      const src = c.type === 'media' && asset?.video ? displaySize(asset.video) : { width: PW, height: PH };
      const g = clipGeometry(tr, src.width, src.height, PW, PH, c.type === 'media' ? c.fitMode : 'stretch');
      const w = Math.max(1, Math.round(g.width));
      const h = Math.max(1, Math.round(g.height));
      if (g.width < 0.5 || g.height < 0.5) continue;
      const len = p.to - p.from;
      const offset = sec(p.from - range.start);
      const chain: string[] = [];
      let source: string;
      if (c.type === 'color') {
        source = `color=c=${hex(c.color)}:s=${PW}x${PH}:r=${fps}:d=${sec(len)}`;
        chain.push(source);
      } else if (asset!.kind === 'image') {
        const idx = addInput(asset!.path, ['-loop', '1', '-framerate', fps, '-t', sec(len)]);
        chain.push(`[${idx}:v]setpts=PTS-STARTPTS`);
      } else {
        const m = c as Extract<Clip, { type: 'media' }>;
        const srcStart = m.sourceIn + (p.from - c.start) * m.speed;
        const idx = addInput(asset!.path, ['-ss', sec(srcStart), '-t', sec(len * m.speed)]);
        chain.push(`[${idx}:v]setpts=(PTS-STARTPTS)/${num(m.speed, 6)}`);
      }
      chain.push(`fps=${fps}`);
      if (tr.flipH) chain.push('hflip');
      if (tr.flipV) chain.push('vflip');
      const { left, right, top, bottom } = tr.crop;
      if (left || right || top || bottom) {
        chain.push(
          `crop=w=iw*${num(1 - left - right, 6)}:h=ih*${num(1 - top - bottom, 6)}:x=iw*${num(left, 6)}:y=ih*${num(top, 6)}`,
        );
      }
      chain.push(`scale=${w}:${h}:flags=bicubic`, 'format=rgba');
      if (tr.opacity < 1) chain.push(`colorchannelmixer=aa=${num(tr.opacity)}`);
      let bw = w;
      let bh = h;
      if (Math.abs(tr.rotation % 360) > 1e-6) {
        const rad = num((tr.rotation * Math.PI) / 180, 6);
        const b = rotatedBounds(w, h, tr.rotation);
        bw = Math.ceil(b.w);
        bh = Math.ceil(b.h);
        chain.push(`rotate=a=${rad}:ow=${bw}:oh=${bh}:c=none`);
      }
      chain.push(`setpts=PTS+${offset}/TB`);
      const label = `v${n}`;
      filters.push(`${chain.join(',')}[${label}]`);
      const x = Math.round(g.center.x - bw / 2);
      const y = Math.round(g.center.y - bh / 2);
      const next = `o${n}`;
      filters.push(
        `[${prev}][${label}]overlay=x=${x}:y=${y}:eof_action=pass:enable='between(t,${offset},${sec(p.to - range.start)})'[${next}]`,
      );
      prev = next;
      n++;
    }
    const W = settings.width;
    const H = settings.height;
    const pix = settings.format === 'mov-prores' ? 'yuv422p10le' : 'yuv420p';
    const scale =
      W === PW && H === PH
        ? ''
        : `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,`;
    filters.push(`[${prev}]${scale}format=${pix}[vout]`);
    vOut = 'vout';
  }

  // ---- audio -------------------------------------------------------------------------------
  const audioTracks = seq.tracks.filter((t) => t.kind === 'audio');
  const anySolo = audioTracks.some((t) => t.solo);
  filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${D}[abase]`);
  const mix: string[] = ['[abase]'];
  let k = 0;
  for (const p of piecesOf(seq, 'audio', range)) {
    const c = p.clip;
    const asset = media(c);
    if (c.type !== 'media' || !c.audio || !asset?.audio || asset.status === 'offline') continue;
    const a = c.audio;
    if (a.muted || p.track.muted || (anySolo && !p.track.solo)) continue;
    const gain = dbToGain(a.volumeDb.value) * dbToGain(p.track.volumeDb);
    if (gain <= 0) continue;
    const len = p.to - p.from;
    const srcStart = c.sourceIn + (p.from - c.start) * c.speed;
    const idx = addInput(asset.path, ['-ss', sec(srcStart), '-t', sec(len * c.speed)]);
    const chain = [`[${idx}:a]asetpts=PTS-STARTPTS`];
    if (c.speed !== 1) chain.push(`atempo=${num(c.speed, 6)}`);
    chain.push('aformat=sample_rates=48000:channel_layouts=stereo', `volume=${num(gain, 6)}`);
    const pan = Math.max(-1, Math.min(1, a.pan.value + p.track.pan));
    if (pan !== 0) {
      const l = pan > 0 ? 1 - pan : 1;
      const r = pan < 0 ? 1 + pan : 1;
      chain.push(`pan=stereo|c0=${num(l)}*c0|c1=${num(r)}*c1`);
    }
    // Fades are relative to the clip; adjust for the part cut off by the export range.
    const cut = p.from - c.start;
    if (a.fadeIn > cut) chain.push(`afade=t=in:st=${sec(0)}:d=${sec(a.fadeIn - cut)}`);
    const fadeOutStart = c.duration - a.fadeOut - cut;
    if (a.fadeOut > 0 && fadeOutStart < len) {
      chain.push(`afade=t=out:st=${sec(Math.max(0, fadeOutStart))}:d=${sec(Math.min(a.fadeOut, len))}`);
    }
    const delayMs = Math.round((p.from - range.start) / 1000);
    if (delayMs > 0) chain.push(`adelay=${delayMs}:all=1`);
    filters.push(`${chain.join(',')}[a${k}]`);
    mix.push(`[a${k}]`);
    k++;
  }
  filters.push(
    k === 0
      ? `[abase]anull[aout]`
      : `${mix.join('')}amix=inputs=${mix.length}:duration=first:dropout_transition=0:normalize=0[aout]`,
  );

  const graph = filters.join(';\n');
  args.push('-filter_complex', graph);
  if (vOut) args.push('-map', `[${vOut}]`);
  args.push('-map', '[aout]');

  // ---- encoders ----------------------------------------------------------------------------
  if (info.video) {
    args.push(...videoEncoderArgs(settings), '-r', fps);
    if (settings.format === 'mp4-h264' || settings.format === 'mp4-h265')
      args.push('-movflags', '+faststart');
  }
  switch (settings.format) {
    case 'webm-vp9':
      args.push('-c:a', 'libopus', '-b:a', `${settings.audioBitrateKbps}k`);
      break;
    case 'mov-prores':
    case 'wav':
      args.push('-c:a', 'pcm_s16le');
      break;
    case 'mp3':
      args.push('-c:a', 'libmp3lame', '-b:a', `${settings.audioBitrateKbps}k`);
      break;
    default:
      args.push('-c:a', 'aac', '-b:a', `${settings.audioBitrateKbps}k`);
  }
  args.push('-ar', '48000', '-t', D, outputPath);

  return {
    graph,
    request: {
      label: `Export ${outputPath.split(/[\\/]/).pop() ?? ''}`,
      args,
      outputPath,
      inputs,
      durationUs: duration,
    },
  };
}

export function videoEncoderArgs(s: ExportSettings): string[] {
  const q = s.quality;
  const crf = q.mode === 'crf' ? q.crf : 23;
  const rate =
    q.mode === 'bitrate'
      ? ['-b:v', `${q.kbps}k`, '-maxrate', `${Math.round(q.kbps * 1.5)}k`, '-bufsize', `${q.kbps * 2}k`]
      : null;
  switch (s.encoder) {
    case 'libx264':
      return [
        '-c:v',
        'libx264',
        '-preset',
        s.speedPreset,
        ...(rate ?? ['-crf', String(crf)]),
        '-pix_fmt',
        'yuv420p',
      ];
    case 'libx265':
      return [
        '-c:v',
        'libx265',
        '-preset',
        s.speedPreset,
        ...(rate ?? ['-crf', String(crf)]),
        '-pix_fmt',
        'yuv420p',
        '-tag:v',
        'hvc1',
      ];
    case 'h264_nvenc':
    case 'hevc_nvenc':
      return [
        '-c:v',
        s.encoder,
        '-preset',
        'p5',
        ...(rate ?? ['-rc', 'vbr', '-cq', String(crf), '-b:v', '0']),
        '-pix_fmt',
        'yuv420p',
        ...(s.encoder === 'hevc_nvenc' ? ['-tag:v', 'hvc1'] : []),
      ];
    case 'h264_qsv':
    case 'hevc_qsv':
      return [
        '-c:v',
        s.encoder,
        ...(rate ?? ['-global_quality', String(crf)]),
        '-pix_fmt',
        'nv12',
        ...(s.encoder === 'hevc_qsv' ? ['-tag:v', 'hvc1'] : []),
      ];
    case 'h264_amf':
    case 'hevc_amf':
      return [
        '-c:v',
        s.encoder,
        ...(rate ?? ['-rc', 'cqp', '-qp_i', String(crf), '-qp_p', String(crf)]),
        '-pix_fmt',
        'yuv420p',
        ...(s.encoder === 'hevc_amf' ? ['-tag:v', 'hvc1'] : []),
      ];
    case 'libvpx-vp9':
      return [
        '-c:v',
        'libvpx-vp9',
        ...(rate ?? ['-crf', String(Math.min(63, Math.round(crf * 1.5))), '-b:v', '0']),
        '-row-mt',
        '1',
        '-deadline',
        'good',
        '-cpu-used',
        '4',
        '-pix_fmt',
        'yuv420p',
      ];
    case 'prores_ks':
      return ['-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le'];
  }
}

/** EXP-04: plain-language CRF label (x264 scale). */
export function crfLabel(crf: number): string {
  if (crf <= 16) return 'Best';
  if (crf <= 20) return 'High';
  if (crf <= 25) return 'Medium';
  return 'Small file';
}
