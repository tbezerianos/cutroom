/**
 * Playhead and transport state. The PlaybackEngine (M4) writes `time` every frame while playing;
 * everything else seeks through `seek()`.
 */
import { create } from 'zustand';
import { snapToFrame, type Micros } from '@shared/time';
import { useProjectStore } from './projectStore';

interface PlaybackState {
  /** Playhead position, µs (frame-aligned when paused). */
  time: Micros;
  playing: boolean;
  /** Shuttle rate: 1 = normal, negative = reverse (J/K/L). */
  rate: number;
  droppedFrames: number;
}

export const usePlaybackStore = create<PlaybackState>(() => ({
  time: 0,
  playing: false,
  rate: 1,
  droppedFrames: 0,
}));

type SeekListener = (time: Micros) => void;
const seekListeners = new Set<SeekListener>();

/** Notified on explicit seeks (not on playback ticks). */
export function onSeek(cb: SeekListener): () => void {
  seekListeners.add(cb);
  return () => seekListeners.delete(cb);
}

export function seek(time: Micros): void {
  const project = useProjectStore.getState().project;
  const t = Math.max(0, project ? snapToFrame(time, project.settings.fps) : Math.round(time));
  usePlaybackStore.setState({ time: t });
  for (const cb of seekListeners) cb(t);
}

export function playheadTime(): Micros {
  return usePlaybackStore.getState().time;
}
