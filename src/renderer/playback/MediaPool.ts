/**
 * Pool of media elements slaved to the playback clock (spec §7.2 VideoPool; also used for audio).
 * Each wanted clip gets one element. While playing, drift is corrected by nudging playbackRate,
 * and by seeking when it exceeds SEEK_DRIFT. While paused, seeks are coalesced: a new target
 * issued during a seek is applied once the current one completes (fast scrubbing).
 */

export interface Wanted {
  key: string;
  url: string;
  /** Desired element time, seconds. */
  mediaTime: number;
  /** On the playhead now (else: preloading an upcoming clip). */
  active: boolean;
}

export interface PoolEntry<E extends HTMLMediaElement> {
  key: string;
  url: string;
  el: E;
  pendingSeek: number | null;
  seeking: boolean;
  /** performance.now() when this element last started playing (drift stats skip warm-up). */
  playStartedAt: number;
}

const SEEK_DRIFT = 0.25;
const WARMUP_MS = 600;

export interface DriftStats {
  samples: number;
  maxDrift: number;
  sumDrift: number;
}

export class MediaPool<E extends HTMLMediaElement> {
  readonly entries = new Map<string, PoolEntry<E>>();
  stats: DriftStats = { samples: 0, maxDrift: 0, sumDrift: 0 };

  constructor(
    private readonly create: () => E,
    private readonly onCreated: (entry: PoolEntry<E>) => void = () => undefined,
    private readonly onDisposed: (entry: PoolEntry<E>) => void = () => undefined,
    /** Half a frame, seconds: paused seeks smaller than this are skipped. */
    public tolerance = 1 / 60,
    /** Largest playbackRate nudge (fraction) used to correct drift. */
    public maxCorrection = 0.1,
  ) {}

  sync(wanted: readonly Wanted[], playing: boolean, rate: number): void {
    const keep = new Set<string>();
    for (const w of wanted) {
      keep.add(w.key);
      let e = this.entries.get(w.key);
      if (!e || e.url !== w.url) {
        if (e) this.dispose(e);
        e = this.make(w);
      }
      this.drive(e, w, playing, rate);
    }
    for (const e of [...this.entries.values()]) if (!keep.has(e.key)) this.dispose(e);
  }

  get(key: string): E | undefined {
    return this.entries.get(key)?.el;
  }

  resetStats(): void {
    this.stats = { samples: 0, maxDrift: 0, sumDrift: 0 };
  }

  disposeAll(): void {
    for (const e of [...this.entries.values()]) this.dispose(e);
  }

  private make(w: Wanted): PoolEntry<E> {
    const el = this.create();
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.src = w.url;
    const e: PoolEntry<E> = {
      key: w.key,
      url: w.url,
      el,
      pendingSeek: null,
      seeking: false,
      playStartedAt: 0,
    };
    el.addEventListener('seeked', () => {
      e.seeking = false;
      if (e.pendingSeek !== null) {
        const t = e.pendingSeek;
        e.pendingSeek = null;
        this.seek(e, t);
      }
    });
    el.addEventListener('playing', () => {
      e.playStartedAt = performance.now();
    });
    this.entries.set(w.key, e);
    this.onCreated(e);
    return e;
  }

  private seek(e: PoolEntry<E>, t: number): void {
    if (e.seeking) {
      e.pendingSeek = t;
      return;
    }
    e.seeking = true;
    // +1 ms keeps float error from landing on the previous frame.
    e.el.currentTime = Math.max(0, t + 0.001);
  }

  private drive(e: PoolEntry<E>, w: Wanted, playing: boolean, rate: number): void {
    const el = e.el;
    if (el.readyState === 0) {
      // Metadata not loaded yet: remember the target, applied on 'loadedmetadata'.
      if (!el.dataset['initialSeek']) {
        el.dataset['initialSeek'] = '1';
        el.addEventListener('loadedmetadata', () => this.seek(e, e.pendingSeek ?? w.mediaTime), {
          once: true,
        });
      }
      e.pendingSeek = w.mediaTime;
      return;
    }
    const forward = playing && rate > 0 && w.active;
    if (!forward) {
      if (!el.paused) el.pause();
      const target = e.pendingSeek ?? (e.seeking ? null : el.currentTime);
      if (target === null || Math.abs(target - w.mediaTime) > this.tolerance) {
        if (Math.abs(el.currentTime - w.mediaTime) > this.tolerance || e.seeking) this.seek(e, w.mediaTime);
      }
      return;
    }
    const drift = el.currentTime - w.mediaTime;
    if (el.paused) {
      if (Math.abs(drift) > this.tolerance) this.seek(e, w.mediaTime);
      el.playbackRate = rate;
      void el.play().catch(() => undefined);
      return;
    }
    if (e.seeking) return;
    if (Math.abs(drift) > SEEK_DRIFT) {
      this.seek(e, w.mediaTime + 0.05); // land slightly ahead: the seek itself takes time
      return;
    }
    const correction = Math.max(-this.maxCorrection, Math.min(this.maxCorrection, -drift * 4));
    const target = rate * (1 + correction);
    if (Math.abs(el.playbackRate - target) > 0.005) el.playbackRate = target;
    if (performance.now() - e.playStartedAt > WARMUP_MS) {
      const d = Math.abs(drift);
      this.stats.samples++;
      this.stats.sumDrift += d;
      this.stats.maxDrift = Math.max(this.stats.maxDrift, d);
    }
  }

  private dispose(e: PoolEntry<E>): void {
    this.onDisposed(e);
    e.el.pause();
    e.el.removeAttribute('src');
    e.el.load();
    this.entries.delete(e.key);
  }
}
