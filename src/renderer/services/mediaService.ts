/**
 * Renderer side of the media pipeline (M2): import, derived-file cache (thumbnails, waveforms,
 * proxies), background job tracking, offline detection and relinking.
 */
import { create } from 'zustand';
import { newId } from '@shared/factories';
import { displaySize, assetHasAudio } from '@shared/mediaInfo';
import {
  basename,
  dirname,
  isSupportedMediaPath,
  type DerivedMedia,
  type JobInfo,
  type ProbedMedia,
} from '@shared/types/media';
import type { ID, MediaAsset, Project } from '@shared/types/project';
import { toMediaUrl } from '@shared/mediaUrl';
import { addMedia, relinkMedia, toAsset } from '../core/commands/media';
import { projectActions, useProjectStore } from '../stores/projectStore';
import { errorMessage, ui } from '../stores/uiStore';
import { onProjectLoaded } from './projectLifecycle';

interface MediaCacheState {
  derived: Record<string, DerivedMedia>;
  jobs: Record<string, JobInfo>;
}

export const useMediaCache = create<MediaCacheState>(() => ({ derived: {}, jobs: {} }));

/** Cache keys whose proxy finished in this session; survives undo/redo (see reconcile). */
const proxyReady = new Set<string>();
const proxyFailed = new Set<string>();

async function refreshDerived(cacheKey: string): Promise<void> {
  try {
    const d = await window.api.media.getDerived(cacheKey);
    useMediaCache.setState((s) => ({ derived: { ...s.derived, [cacheKey]: d } }));
    if (d.proxyUrl) proxyReady.add(cacheKey);
    reconcile();
  } catch (err) {
    console.error('getDerived failed', err);
  }
}

/** Re-applies runtime job results (not undoable) after any project change, e.g. undo/redo. */
function reconcile(): void {
  const project = useProjectStore.getState().project;
  if (!project) return;
  const fixes: { id: ID; proxyStatus: MediaAsset['proxyStatus'] }[] = [];
  for (const a of Object.values(project.media)) {
    if (a.proxyStatus === 'none') continue;
    const want = proxyReady.has(a.cacheKey)
      ? 'ready'
      : proxyFailed.has(a.cacheKey)
        ? 'failed'
        : a.proxyStatus;
    if (want !== a.proxyStatus) fixes.push({ id: a.id, proxyStatus: want });
  }
  if (fixes.length === 0) return;
  projectActions.applySilently((draft) => {
    for (const f of fixes) {
      const a = draft.media[f.id];
      if (a) a.proxyStatus = f.proxyStatus;
    }
  });
}

export function derivedRequest(a: MediaAsset) {
  const size = a.video ? displaySize(a.video) : { width: 0, height: 0 };
  return {
    path: a.path,
    cacheKey: a.cacheKey,
    kind: a.kind,
    hasAudio: assetHasAudio(a),
    needsProxy: a.proxyStatus !== 'none',
    durationUs: a.durationUs,
    width: size.width,
    height: size.height,
  };
}

function ensureDerivedFor(assets: MediaAsset[]): void {
  const online = assets.filter((a) => a.status === 'online');
  if (online.length === 0) return;
  void window.api.media.ensureDerived(online.map(derivedRequest)).catch(() => undefined);
  for (const a of online) void refreshDerived(a.cacheKey);
}

/** MED-01: import files by path (dialog or Explorer drop). Returns the new media ids. */
export async function importPaths(paths: string[]): Promise<ID[]> {
  const project = useProjectStore.getState().project;
  if (!project || paths.length === 0) return [];
  const existing = new Set(Object.values(project.media).map((m) => m.path.toLowerCase()));
  const unsupported = paths.filter((p) => !isSupportedMediaPath(p));
  const wanted = paths.filter((p) => isSupportedMediaPath(p) && !existing.has(p.toLowerCase()));
  if (unsupported.length > 0) {
    ui.toast(`Unsupported file type: ${unsupported.map(basename).slice(0, 3).join(', ')}`, 'warning');
  }
  if (wanted.length === 0) {
    if (unsupported.length === 0) ui.toast('Those files are already in the project', 'info');
    return [];
  }
  let results;
  try {
    results = await window.api.media.import(wanted);
  } catch (err) {
    ui.toast(`Import failed: ${errorMessage(err)}`, 'error');
    return [];
  }
  const assets: MediaAsset[] = [];
  for (const r of results) {
    if (r.ok) assets.push(toAsset(newId(), r.media));
    else ui.toast(`Could not import ${basename(r.path)}: ${r.error}`, 'error');
  }
  if (assets.length === 0) return [];
  projectActions.execute(addMedia(assets));
  for (const a of assets) void refreshDerived(a.cacheKey);
  return assets.map((a) => a.id);
}

export async function importViaDialog(): Promise<void> {
  const paths = await window.api.media.pickFiles();
  if (paths.length > 0) await importPaths(paths);
}

/** MED-01: files dropped from Explorer. */
export async function importDroppedFiles(files: FileList | File[]): Promise<ID[]> {
  const paths = [...files].map((f) => window.api.media.pathForFile(f)).filter(Boolean);
  return importPaths(paths);
}

/** MED-08: refresh online/offline for every asset (on load and when the window regains focus). */
export async function checkMediaStatus(): Promise<void> {
  const project = useProjectStore.getState().project;
  if (!project) return;
  const assets = Object.values(project.media);
  if (assets.length === 0) return;
  const statuses = await window.api.media.checkStatus(assets.map((a) => a.path)).catch(() => null);
  if (!statuses) return;
  const byPath = new Map(statuses.map((s) => [s.path, s]));
  const changes: { id: ID; status: MediaAsset['status'] }[] = [];
  for (const a of assets) {
    const s = byPath.get(a.path);
    if (!s) continue;
    const status = s.online ? 'online' : 'offline';
    if (status !== a.status) changes.push({ id: a.id, status });
  }
  if (changes.length === 0) return;
  projectActions.applySilently((draft) => {
    for (const c of changes) {
      const d = draft.media[c.id];
      if (d) d.status = c.status;
    }
  });
  const nowOffline = changes.filter((c) => c.status === 'offline').length;
  if (nowOffline > 0)
    ui.toast(`${nowOffline} media file${nowOffline > 1 ? 's' : ''} went offline`, 'warning');
  const back = changes.filter((c) => c.status === 'online').map((c) => c.id);
  const project2 = useProjectStore.getState().project;
  if (project2) ensureDerivedFor(back.map((id) => project2.media[id]).filter((a): a is MediaAsset => !!a));
}

/**
 * PRJ-03: ask for the new location of one file, then automatically relink every other offline
 * file found under the same name in that folder. One undoable command.
 */
export async function relinkAsset(mediaId: ID): Promise<void> {
  const project = useProjectStore.getState().project;
  const asset = project?.media[mediaId];
  if (!project || !asset) return;
  let picked: ProbedMedia | null;
  try {
    picked = await window.api.media.pickRelink(asset.name);
  } catch (err) {
    ui.toast(`Relink failed: ${errorMessage(err)}`, 'error');
    return;
  }
  if (!picked) return;
  if (asset.kind !== picked.kind) {
    ui.toast(`“${basename(picked.path)}” is ${picked.kind}, but “${asset.name}” was ${asset.kind}`, 'error');
    return;
  }
  const updates = [{ id: mediaId, probed: picked }];
  const others = Object.values(project.media).filter((m) => m.status === 'offline' && m.id !== mediaId);
  if (others.length > 0) {
    const names = [...new Set(others.map((m) => basename(m.path)))];
    const found = await window.api.media.findInFolder(dirname(picked.path), names).catch(() => []);
    for (const m of others) {
      const match = found.find((f) => basename(f.path).toLowerCase() === basename(m.path).toLowerCase());
      if (match && match.kind === m.kind) updates.push({ id: m.id, probed: match });
    }
  }
  projectActions.execute(relinkMedia(updates));
  for (const u of updates) void refreshDerived(u.probed.cacheKey);
  ui.toast(updates.length === 1 ? 'Media relinked' : `Relinked ${updates.length} media files`, 'success');
}

/** URL the preview should play for an asset (PRX-01/03): proxy when needed or preferred. */
export function playbackUrl(asset: MediaAsset, useProxies: boolean): string | null {
  if (asset.status === 'offline') return null;
  const derived = useMediaCache.getState().derived[asset.cacheKey];
  const proxyNeeded = asset.proxyStatus !== 'none';
  if (derived?.proxyUrl && (proxyNeeded || useProxies)) return derived.proxyUrl;
  if (proxyNeeded && asset.kind === 'video') return null; // waiting for the proxy
  return toMediaUrl(asset.path);
}

function onJobUpdate(job: JobInfo): void {
  useMediaCache.setState((s) => ({ jobs: { ...s.jobs, [job.id]: job } }));
  if (!job.cacheKey) return;
  if (job.status === 'done') {
    if (job.kind === 'proxy') proxyReady.add(job.cacheKey);
    void refreshDerived(job.cacheKey);
  } else if (job.status === 'failed' && job.kind === 'proxy') {
    proxyFailed.add(job.cacheKey);
    reconcile();
    ui.toast(`${job.label} failed. Retry it from Window → Background Jobs.`, 'error');
  }
}

export function initMediaService(): () => void {
  const offJobs = window.api.jobs.onUpdate(onJobUpdate);
  void window.api.jobs.list().then((jobs) => {
    useMediaCache.setState((s) => ({
      jobs: { ...Object.fromEntries(jobs.map((j) => [j.id, j])), ...s.jobs },
    }));
  });
  const offLoad = onProjectLoaded((project: Project) => {
    useMediaCache.setState({ derived: {} });
    ensureDerivedFor(Object.values(project.media));
  });
  let lastRevision = -1;
  const offStore = useProjectStore.subscribe((s) => {
    if (s.revision === lastRevision) return;
    lastRevision = s.revision;
    reconcile();
  });
  const onFocus = () => void checkMediaStatus();
  window.addEventListener('focus', onFocus);
  return () => {
    offJobs();
    offLoad();
    offStore();
    window.removeEventListener('focus', onFocus);
  };
}
