import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { showOpen } from '../dialogs';
import { z } from 'zod';
import { IPC } from '@shared/types/ipc';
import { toMediaUrl } from '@shared/mediaUrl';
import {
  ALL_SUPPORTED_EXTENSIONS,
  extensionOf,
  type DerivedMedia,
  type DerivedRequest,
  type FileStatus,
  type ImportResult,
  type ProbedMedia,
  type ThumbnailIndex,
} from '@shared/types/media';
import { displaySize } from '@shared/mediaInfo';
import { getBinaryVersion } from '../media/ffmpeg';
import { probeFile } from '../media/probe';
import { derivedJobs } from '../jobs/mediaJobs';
import type { MainContext } from '../context';
import { log } from '../logging';
import { handle } from './handle';

const pathSchema = z.string().min(1).max(32_767);
const cacheKeySchema = z.string().regex(/^[a-f0-9]{8,64}$/);
const derivedRequestSchema = z.object({
  path: pathSchema,
  cacheKey: cacheKeySchema,
  kind: z.enum(['video', 'audio', 'image']),
  hasAudio: z.boolean(),
  needsProxy: z.boolean(),
  durationUs: z.number().nonnegative(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export function derivedRequestFor(media: ProbedMedia): DerivedRequest {
  const size = media.video ? displaySize(media.video) : { width: 0, height: 0 };
  return {
    path: media.path,
    cacheKey: media.cacheKey,
    kind: media.kind,
    hasAudio: media.audio !== undefined,
    needsProxy: media.needsProxy,
    durationUs: media.durationUs,
    width: size.width,
    height: size.height,
  };
}

export function registerMediaIpc(ctx: MainContext): void {
  const { binaries, cache, jobs, paths } = ctx;

  const queueDerived = (req: DerivedRequest) => {
    for (const job of derivedJobs(binaries.ffmpeg, cache, req, {
      proxyLargeMedia: ctx.settings.get().proxyLargeMedia,
    })) {
      jobs.enqueue(job);
    }
  };

  const probeAndAllow = async (path: string): Promise<ProbedMedia> => {
    const media = await probeFile(binaries.ffprobe, path);
    paths.allowFile(path);
    return media;
  };

  handle(IPC.mediaGetFfmpegVersion, z.tuple([]), () => getBinaryVersion(binaries.ffmpeg));

  handle(IPC.mediaPickFiles, z.tuple([]), async () => {
    const files = await showOpen(ctx.getWindow(), {
      title: 'Import Media',
      defaultPath: ctx.settings.get().lastImportDir,
      filters: [
        { name: 'Media', extensions: [...ALL_SUPPORTED_EXTENSIONS] },
        { name: 'All files', extensions: ['*'] },
      ],
      properties: ['openFile', 'multiSelections'],
    });
    if (files.length === 0) return [];
    ctx.settings.set({ lastImportDir: dirname(files[0]!) });
    return files;
  });

  // Paths come from the import dialog or from files the user dropped from Explorer.
  handle(
    IPC.mediaImport,
    z.tuple([z.array(pathSchema).max(1000)]),
    async (files): Promise<ImportResult[]> => {
      const results = await Promise.all(
        files.map(async (path): Promise<ImportResult> => {
          try {
            const media = await probeAndAllow(path);
            queueDerived(derivedRequestFor(media));
            return { ok: true, media };
          } catch (err) {
            log.warn(`[media] import failed for ${path}: ${String(err)}`);
            return { ok: false, path, error: err instanceof Error ? err.message : String(err) };
          }
        }),
      );
      return results;
    },
  );

  handle(IPC.mediaGetDerived, z.tuple([cacheKeySchema]), async (key): Promise<DerivedMedia> => {
    const out: DerivedMedia = {};
    if (existsSync(cache.thumbsPath(key)) && existsSync(cache.thumbsIndexPath(key))) {
      try {
        const index = JSON.parse(await readFile(cache.thumbsIndexPath(key), 'utf8')) as ThumbnailIndex;
        out.thumbnails = { url: toMediaUrl(cache.thumbsPath(key)), index };
      } catch {
        // Corrupt index: treated as missing.
      }
    }
    if (existsSync(cache.waveformPath(key))) out.waveformUrl = toMediaUrl(cache.waveformPath(key));
    if (existsSync(cache.proxyPath(key))) out.proxyUrl = toMediaUrl(cache.proxyPath(key));
    return out;
  });

  handle(IPC.mediaEnsureDerived, z.tuple([z.array(derivedRequestSchema).max(10_000)]), (requests) => {
    for (const req of requests) {
      if (!paths.isAllowed(req.path) || !existsSync(req.path)) continue;
      queueDerived(req);
    }
  });

  handle(IPC.mediaCheckStatus, z.tuple([z.array(pathSchema).max(10_000)]), async (files) =>
    Promise.all(
      files.map(async (path): Promise<FileStatus> => {
        try {
          const s = await stat(path);
          return { path, online: s.isFile(), fileSize: s.size, mtimeMs: s.mtimeMs };
        } catch {
          return { path, online: false };
        }
      }),
    ),
  );

  handle(IPC.mediaPickRelink, z.tuple([z.string().max(1000)]), async (name) => {
    const ext = extensionOf(name);
    const files = await showOpen(ctx.getWindow(), {
      title: `Locate "${name}"`,
      defaultPath: name,
      filters: [
        ...(ext ? [{ name: `${ext.toUpperCase()} file`, extensions: [ext] }] : []),
        { name: 'Media', extensions: [...ALL_SUPPORTED_EXTENSIONS] },
      ],
      properties: ['openFile'],
    });
    const file = files[0];
    if (!file) return null;
    const media = await probeAndAllow(file);
    queueDerived(derivedRequestFor(media));
    return media;
  });

  // Only called with a folder the user just picked a relink target in.
  handle(
    IPC.mediaFindInFolder,
    z.tuple([pathSchema, z.array(z.string().min(1).max(1000)).max(10_000)]),
    async (folder, names) => {
      const found: ProbedMedia[] = [];
      for (const name of names) {
        if (/[\\/]/.test(name)) continue;
        const candidate = join(folder, name);
        if (!existsSync(candidate)) continue;
        try {
          const media = await probeAndAllow(candidate);
          queueDerived(derivedRequestFor(media));
          found.push(media);
        } catch {
          // Not readable: leave offline.
        }
      }
      return found;
    },
  );
}
