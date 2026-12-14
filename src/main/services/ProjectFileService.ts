import { randomBytes } from 'node:crypto';
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { parseProjectJson, serializeProject, validateProject } from '@shared/schema/project';
import type { Project } from '@shared/types/project';

/**
 * Writes atomically (spec §9.2): write `<file>.<random>.tmp` next to the target, then rename
 * over it, so a crash mid-write never leaves a truncated project file.
 */
export async function writeFileAtomic(path: string, data: string): Promise<void> {
  const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, data, 'utf8');
    await rename(tmp, path);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

async function fileInfo(p: string): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const s = await stat(p);
    return s.isFile() ? { size: s.size, mtimeMs: s.mtimeMs } : null;
  } catch {
    return null;
  }
}

/**
 * After loading: find media that moved together with the project (via relativePath, PRJ-03)
 * and mark missing files offline (MED-08). Returns a new project object.
 */
export async function resolveMediaPaths(project: Project, projectPath: string | null): Promise<Project> {
  const media: Project['media'] = {};
  for (const [id, asset] of Object.entries(project.media)) {
    let path = asset.path;
    let info = await fileInfo(path);
    if (!info && projectPath && asset.relativePath && !isAbsolute(asset.relativePath)) {
      const candidate = resolve(dirname(projectPath), asset.relativePath);
      const candidateInfo = await fileInfo(candidate);
      if (candidateInfo) {
        path = candidate;
        info = candidateInfo;
      }
    }
    media[id] = { ...asset, path, status: info ? 'online' : 'offline' };
  }
  return { ...project, media };
}

export async function readProjectFile(path: string): Promise<Project> {
  const text = await readFile(path, 'utf8');
  return resolveMediaPaths(parseProjectJson(text), path);
}

/** Stamps relative media paths and modifiedAt, validates, and writes atomically. */
export async function writeProjectFile(path: string, project: Project, now = new Date()): Promise<Project> {
  const dir = dirname(path);
  const media: Project['media'] = {};
  for (const [id, asset] of Object.entries(project.media)) {
    media[id] = { ...asset, relativePath: relative(dir, asset.path) };
  }
  const stamped = validateProject({ ...project, media, modifiedAt: now.toISOString() });
  await writeFileAtomic(path, serializeProject(stamped));
  return stamped;
}
