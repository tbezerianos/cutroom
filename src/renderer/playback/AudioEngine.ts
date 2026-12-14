/**
 * Web Audio mixer (spec §7.2): one <audio> element per audible clip, routed
 * element → clip gain → stereo panner → master gain → analyser → destination.
 * Track volume/pan/mute/solo are folded into the per-clip gain and pan (scene.voiceMix).
 */
import { MediaPool, type PoolEntry, type Wanted } from './MediaPool';

interface Voice {
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly analyser: AnalyserNode;
  private readonly voices = new Map<string, Voice>();
  readonly pool: MediaPool<HTMLAudioElement>;

  constructor(container: HTMLElement) {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.master.connect(this.analyser).connect(this.ctx.destination);
    this.pool = new MediaPool<HTMLAudioElement>(
      () => {
        const a = document.createElement('audio');
        container.appendChild(a);
        return a;
      },
      (e) => this.connect(e),
      (e) => this.disconnect(e),
    );
  }

  sync(wanted: (Wanted & { gain: number; pan: number })[], playing: boolean, rate: number): void {
    // Chromium cannot play audio usefully beyond 4× or in reverse: mute those.
    const audible = playing && rate > 0 && rate <= 4;
    if (playing && this.ctx.state === 'suspended') void this.ctx.resume();
    this.pool.sync(wanted, playing, rate);
    const now = this.ctx.currentTime;
    for (const w of wanted) {
      const v = this.voices.get(w.key);
      if (!v) continue;
      v.gain.gain.setTargetAtTime(audible && w.active ? w.gain : 0, now, 0.01);
      v.pan.pan.setTargetAtTime(w.pan, now, 0.01);
    }
  }

  dispose(): void {
    this.pool.disposeAll();
    void this.ctx.close();
  }

  private connect(e: PoolEntry<HTMLAudioElement>): void {
    const source = this.ctx.createMediaElementSource(e.el);
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const pan = this.ctx.createStereoPanner();
    source.connect(gain).connect(pan).connect(this.master);
    this.voices.set(e.key, { source, gain, pan });
  }

  private disconnect(e: PoolEntry<HTMLAudioElement>): void {
    const v = this.voices.get(e.key);
    if (!v) return;
    v.source.disconnect();
    v.gain.disconnect();
    v.pan.disconnect();
    e.el.remove();
    this.voices.delete(e.key);
  }
}
