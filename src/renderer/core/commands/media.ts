import type { ProbedMedia } from '@shared/types/media';
import type { ID, MediaAsset } from '@shared/types/project';
import { command, type Command } from './Command';

export function toAsset(id: ID, probed: ProbedMedia): MediaAsset {
  const { needsProxy: _needsProxy, ...rest } = probed;
  return { ...rest, id };
}

export function addMedia(assets: MediaAsset[]): Command {
  return command(assets.length === 1 ? 'Import Media' : `Import ${assets.length} Files`, (draft) => {
    for (const a of assets) draft.media[a.id] = a;
  });
}

/** Removes media and every clip that uses it. */
export function removeMedia(ids: ID[]): Command {
  const set = new Set(ids);
  return command(ids.length === 1 ? 'Remove Media' : 'Remove Media Files', (draft) => {
    for (const id of ids) delete draft.media[id];
    for (const seq of Object.values(draft.sequences)) {
      for (const track of seq.tracks) {
        const removed = new Set(
          track.clips.filter((c) => c.type === 'media' && set.has(c.mediaId)).map((c) => c.id),
        );
        if (removed.size === 0) continue;
        track.clips = track.clips.filter((c) => !removed.has(c.id));
        track.transitions = track.transitions.filter(
          (t) => !removed.has(t.clipAId) && !removed.has(t.clipBId),
        );
      }
    }
  });
}

export function renameMedia(id: ID, name: string): Command {
  return command('Rename Media', (draft) => {
    const a = draft.media[id];
    if (a) a.name = name;
  });
}

/** PRJ-03: point offline media at their new files. */
export function relinkMedia(updates: { id: ID; probed: ProbedMedia }[]): Command {
  return command(updates.length === 1 ? 'Relink Media' : `Relink ${updates.length} Media Files`, (draft) => {
    for (const { id, probed } of updates) {
      const a = draft.media[id];
      if (!a) continue;
      a.path = probed.path;
      a.relativePath = undefined;
      a.fileSize = probed.fileSize;
      a.mtimeMs = probed.mtimeMs;
      a.cacheKey = probed.cacheKey;
      a.status = 'online';
      a.proxyStatus = probed.needsProxy ? 'pending' : 'none';
      // Keep the clip-facing metadata but refresh what the new file reports.
      a.durationUs = probed.durationUs || a.durationUs;
      if (probed.video) a.video = probed.video;
      if (probed.audio) a.audio = probed.audio;
    }
  });
}
