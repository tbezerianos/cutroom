/**
 * PlaybackEngine (spec §7.2): owns the clock and transport, drives the media pools and the
 * compositor every animation frame. The clock is performance.now()-based; every media element
 * (video and audio) is slaved to it with rate nudging, so A/V stay within a frame (D-019).
 */
import { fpsToNumber, frameDuration, snapToFrame, type Micros } from '@shared/time';
import type { MediaAsset, Project, Sequence } from '@shared/types/project';
import { activeSequence, useProjectStore } from '../stores/projectStore';
import { onSeek, usePlaybackStore } from '../stores/playbackStore';
import { useUiStore } from '../stores/uiStore';
import { playbackUrl, useMediaCache } from '../services/mediaService';
import { sequenceDuration } from '../core/timeline/query';
import { toMediaUrl } from '@shared/mediaUrl';
import { MediaPool, type Wanted } from './MediaPool';
import { AudioEngine } from './AudioEngine';
import { Compositor, hexToRgb, type CompositeLayer } from './Compositor';
import { audioVoicesAt, clipsNear, mediaTimeAt, visualLayersAt, voiceMix } from './scene';

const LOOKAHEAD: Micros = 2_000_000;

class PlaybackEngine {
  private container: HTMLDivElement | null = null;
  private video: MediaPool<HTMLVideoElement> | null = null;
  private audio: AudioEngine | null = null;
  private compositor: Compositor | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  private dirty = true;
  private anchorTime: Micros = 0;
  private anchorClock = 0;
  private lastTick = 0;
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly freshFrames = new Set<string>();
  avStats = { samples: 0, maxDrift: 0, sumDrift: 0, maxRaw: 0 };
  /** Smoothed A/V offset per linked pair (currentTime readings jitter by a few ms). */
  private avEma = new Map<string, number>();

  /** Creates the hidden element container and starts the frame loop. */
  init(): void {
    if (this.container) return;
    const c = document.createElement('div');
    c.style.cssText =
      'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    this.container = c;
    this.video = new MediaPool<HTMLVideoElement>(
      () => {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        c.appendChild(v);
        return v;
      },
      (e) => {
        const mark = () => {
          this.freshFrames.add(e.key);
          this.dirty = true;
        };
        e.el.addEventListener('loadeddata', mark);
        e.el.addEventListener('seeked', mark);
      },
      (e) => e.el.remove(),
    );
    this.video.maxCorrection = 0.25;
    this.audio = new AudioEngine(c);
    this.audio.pool.maxCorrection = 0.05;
    const invalidate = () => {
      this.dirty = true;
    };
    useProjectStore.subscribe(invalidate);
    useMediaCache.subscribe(invalidate);
    onSeek((t) => {
      this.anchorTime = t;
      this.anchorClock = performance.now();
      this.dirty = true;
    });
    this.raf = requestAnimationFrame(this.tick);
  }

  attachCanvas(canvas: HTMLCanvasElement | null): void {
    this.compositor?.dispose();
    this.compositor = null;
    this.canvas = canvas;
    if (canvas) {
      try {
        this.compositor = new Compositor(canvas);
      } catch (err) {
        console.error(err);
      }
    }
    this.dirty = true;
  }

  invalidate(): void {
    this.dirty = true;
  }

  get playing(): boolean {
    return usePlaybackStore.getState().playing;
  }

  play(rate = 1): void {
    const project = useProjectStore.getState().project;
    if (!project) return;
    const seq = activeSequence(project);
    const end = sequenceDuration(seq);
    let t = usePlaybackStore.getState().time;
    if (rate > 0 && t >= end - frameDuration(project.settings.fps)) t = 0;
    this.anchorTime = t;
    this.anchorClock = performance.now();
    this.lastTick = 0;
    usePlaybackStore.setState({ playing: true, rate, time: t });
    void this.audio?.ctx.resume();
    this.resetStats();
  }

  pause(): void {
    if (!this.playing) return;
    const project = useProjectStore.getState().project;
    const t = usePlaybackStore.getState().time;
    usePlaybackStore.setState({
      playing: false,
      rate: 1,
      time: project ? snapToFrame(t, project.settings.fps) : t,
    });
    this.dirty = true;
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play(1);
  }

  /** J/L shuttle (PRV-02): repeated presses double the speed up to 8×. */
  shuttle(dir: 1 | -1): void {
    const { playing, rate } = usePlaybackStore.getState();
    if (playing && Math.sign(rate) === dir) {
      const next = Math.min(8, Math.abs(rate) * 2) * dir;
      this.anchorTime = usePlaybackStore.getState().time;
      this.anchorClock = performance.now();
      usePlaybackStore.setState({ rate: next });
    } else this.play(dir);
  }

  resetStats(): void {
    this.video?.resetStats();
    this.audio?.pool.resetStats();
    this.avStats = { samples: 0, maxDrift: 0, sumDrift: 0, maxRaw: 0 };
    this.avEma.clear();
    usePlaybackStore.setState({ droppedFrames: 0 });
  }

  stats() {
    return {
      video: this.video?.stats,
      audio: this.audio?.pool.stats,
      av: this.avStats,
      layers: this.compositor?.lastLayerCount ?? 0,
      videoElements: this.video?.entries.size ?? 0,
      audioElements: this.audio?.pool.entries.size ?? 0,
    };
  }

  /** Pixel of the preview canvas (tests). */
  samplePixel(x: number, y: number): [number, number, number, number] | null {
    return this.compositor?.sample(x, y) ?? null;
  }

  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    const project = useProjectStore.getState().project;
    if (!project || !this.video || !this.audio) {
      if (usePlaybackStore.getState().playing)
        usePlaybackStore.setState({ playing: false, rate: 1, time: 0 });
      this.video?.sync([], false, 1);
      this.audio?.sync([], false, 1);
      return;
    }
    const seq = activeSequence(project);
    const pb = usePlaybackStore.getState();
    let t = pb.time;
    if (pb.playing) {
      const end = sequenceDuration(seq);
      t = Math.round(this.anchorTime + (now - this.anchorClock) * 1000 * pb.rate);
      if (pb.rate > 0 && t >= end) {
        usePlaybackStore.setState({ playing: false, rate: 1, time: end });
        t = end;
      } else if (pb.rate < 0 && t <= 0) {
        usePlaybackStore.setState({ playing: false, rate: 1, time: 0 });
        t = 0;
      } else usePlaybackStore.setState({ time: t });
      // PRV-06: a frame interval more than 1.5 project frames counts as dropped frames.
      if (this.lastTick) {
        const frameMs = 1000 / fpsToNumber(project.settings.fps);
        const gap = now - this.lastTick;
        if (gap > frameMs * 1.5)
          usePlaybackStore.setState((s) => ({
            droppedFrames: s.droppedFrames + Math.floor(gap / frameMs) - 1,
          }));
      }
      this.lastTick = now;
    }
    const playing = usePlaybackStore.getState().playing;
    const rate = usePlaybackStore.getState().rate;
    this.syncMedia(project, seq, t, playing, rate);
    if (playing || this.dirty || this.freshFrames.size > 0) this.render(project, seq, t, playing);
  };

  private syncMedia(project: Project, seq: Sequence, t: Micros, playing: boolean, rate: number): void {
    const useProxies = useUiStore.getState().settings.useProxies;
    const fps = fpsToNumber(project.settings.fps);
    this.video!.tolerance = 0.5 / fps;
    this.audio!.pool.tolerance = 0.5 / fps;
    const urlFor = (a: MediaAsset) => playbackUrl(a, useProxies);

    const anySolo = seq.tracks.some((tr) => tr.kind === 'audio' && tr.solo);
    const aWanted: (Wanted & { gain: number; pan: number })[] = [];
    for (const { clip, track } of clipsNear(seq, t, playing ? LOOKAHEAD : 1, 'audio')) {
      if (clip.type !== 'media' || !clip.audio) continue;
      const a = project.media[clip.mediaId];
      if (!a?.audio) continue;
      const url = urlFor(a);
      if (!url) continue;
      const active = clip.start <= t;
      aWanted.push({
        key: clip.id,
        url,
        mediaTime: mediaTimeAt(clip, active ? t : clip.start),
        active,
        ...voiceMix(clip, track, t, anySolo),
      });
    }
    this.audio!.sync(aWanted, playing, rate);

    // Audio is the master clock (spec §7.2): a linked video follows its audio element's actual
    // position, so A/V stay locked even if the audio element drifts from the wall clock.
    const audioOffset = new Map<string, number>();
    if (playing && rate > 0) {
      for (const w of aWanted) {
        const e = this.audio!.pool.entries.get(w.key);
        const group = seq.tracks.flatMap((tr) => tr.clips).find((c) => c.id === w.key)?.linkGroupId;
        if (!e || !group || !w.active || e.el.paused || e.seeking) continue;
        const off = e.el.currentTime - w.mediaTime;
        if (Math.abs(off) < 0.2) audioOffset.set(group, off);
      }
    }

    const vWanted: Wanted[] = [];
    for (const { clip } of clipsNear(seq, t, playing ? LOOKAHEAD : 1, 'video')) {
      if (clip.type !== 'media') continue;
      const a = project.media[clip.mediaId];
      if (!a || a.kind !== 'video') continue;
      const url = urlFor(a);
      if (!url) continue;
      const active = clip.start <= t;
      const off = active && clip.linkGroupId ? (audioOffset.get(clip.linkGroupId) ?? 0) : 0;
      vWanted.push({
        key: clip.id,
        url,
        mediaTime: mediaTimeAt(clip, active ? t : clip.start) + off,
        active,
      });
    }
    this.video!.sync(vWanted, playing, rate);

    if (playing && rate === 1) this.measureAv(seq, t, project);
  }

  /** A/V drift between linked video/audio pairs currently playing (acceptance: < 1 frame). */
  private measureAv(seq: Sequence, t: Micros, project: Project): void {
    for (const voice of audioVoicesAt(seq, project.media, t)) {
      const group = voice.clip.linkGroupId;
      if (!group) continue;
      const vClip = seq.tracks
        .filter((tr) => tr.kind === 'video')
        .flatMap((tr) => tr.clips)
        .find((c) => c.linkGroupId === group);
      if (!vClip) continue;
      const vEntry = this.video!.entries.get(vClip.id);
      const aEntry = this.audio!.pool.entries.get(voice.clip.id);
      if (!vEntry || !aEntry || vEntry.el.paused || aEntry.el.paused || vEntry.seeking || aEntry.seeking)
        continue;
      const warm = performance.now() - Math.max(vEntry.playStartedAt, aEntry.playStartedAt) > 600;
      if (!warm || !vEntry.playStartedAt || !aEntry.playStartedAt) continue;
      const vErr = vEntry.el.currentTime - mediaTimeAt(vClip, t);
      const aErr = aEntry.el.currentTime - voice.mediaTime;
      const raw = vErr - aErr;
      const prev = this.avEma.get(group);
      const ema = prev === undefined ? raw : prev + (raw - prev) * 0.1;
      this.avEma.set(group, ema);
      const d = Math.abs(ema);
      this.avStats.maxRaw = Math.max(this.avStats.maxRaw, Math.abs(raw));
      this.avStats.samples++;
      this.avStats.sumDrift += d;
      this.avStats.maxDrift = Math.max(this.avStats.maxDrift, d);
    }
  }

  private render(project: Project, seq: Sequence, t: Micros, playing: boolean): void {
    if (!this.compositor || !this.canvas) return;
    this.dirty = false;
    const { width: W, height: H } = project.settings;
    const layers: CompositeLayer[] = [];
    for (const l of visualLayersAt(seq, project.media, t, W, H)) {
      if (l.clip.type === 'color') {
        layers.push({
          key: l.clip.id,
          source: null,
          dirty: false,
          color: hexToRgb(l.clip.color),
          geometry: l.geometry,
        });
        continue;
      }
      const a = l.asset;
      if (!a || a.status === 'offline') continue;
      if (a.kind === 'image') {
        const img = this.image(toMediaUrl(a.path));
        if (img)
          layers.push({
            key: l.clip.id,
            source: img,
            dirty: !this.compositor.hasTexture(l.clip.id),
            geometry: l.geometry,
          });
        continue;
      }
      const el = this.video!.get(l.clip.id);
      if (!el) continue;
      if (el.readyState < 2) {
        // Keep the last uploaded frame (if any) rather than flashing black.
        layers.push({ key: l.clip.id, source: el, dirty: false, geometry: l.geometry });
        continue;
      }
      const fresh = playing || this.freshFrames.has(l.clip.id) || !this.compositor.hasTexture(l.clip.id);
      layers.push({ key: l.clip.id, source: el, dirty: fresh, geometry: l.geometry });
    }
    this.freshFrames.clear();
    this.compositor.render(layers, W, H);
  }

  private image(url: string): HTMLImageElement | null {
    let img = this.images.get(url);
    if (!img) {
      img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.dirty = true;
      };
      img.src = url;
      this.images.set(url, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }
}

export const playbackEngine = new PlaybackEngine();
