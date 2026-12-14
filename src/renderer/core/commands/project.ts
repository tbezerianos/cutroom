import { frameDuration, snapToFrame } from '@shared/time';
import type { ProjectSettings } from '@shared/types/project';
import { command, type Command } from './Command';

export function renameProject(name: string): Command {
  return command('Rename Project', (draft) => {
    draft.name = name;
  });
}

/**
 * PRJ-08: change resolution / fps / background after creation. When the frame rate changes,
 * every time in the project is re-snapped to the new frame grid (invariant 3).
 */
export function setProjectSettings(settings: ProjectSettings): Command {
  return command('Change Project Settings', (draft) => {
    const fpsChanged =
      draft.settings.fps.num !== settings.fps.num || draft.settings.fps.den !== settings.fps.den;
    const d = draft.settings;
    if (d.width !== settings.width) d.width = settings.width;
    if (d.height !== settings.height) d.height = settings.height;
    if (fpsChanged) d.fps = { ...settings.fps };
    if (d.sampleRate !== settings.sampleRate) d.sampleRate = settings.sampleRate;
    if (d.backgroundColor !== settings.backgroundColor) d.backgroundColor = settings.backgroundColor;
    if (!fpsChanged) return;
    const fps = settings.fps;
    for (const seq of Object.values(draft.sequences)) {
      for (const track of seq.tracks) {
        let cursor = 0;
        for (const clip of track.clips) {
          const start = Math.max(cursor, snapToFrame(clip.start, fps));
          const end = Math.max(start + frameDuration(fps), snapToFrame(clip.start + clip.duration, fps));
          clip.start = start;
          clip.duration = Math.max(1, end - start);
          cursor = clip.start + clip.duration;
        }
      }
      for (const m of seq.markers) m.time = snapToFrame(m.time, fps);
      if (seq.inPoint !== undefined) seq.inPoint = snapToFrame(seq.inPoint, fps);
      if (seq.outPoint !== undefined) seq.outPoint = snapToFrame(seq.outPoint, fps);
    }
  });
}
