import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Cache folder %APPDATA%/Cutroom/cache (PRX-04) holding proxies, thumbnail sprites and
 * waveform peaks, keyed by a hash of (path, size, mtime) so an edited file gets fresh data.
 */
export function computeCacheKey(path: string, size: number, mtimeMs: number): string {
  return createHash('sha1')
    .update(`${path.toLowerCase()}|${size}|${Math.round(mtimeMs)}`)
    .digest('hex')
    .slice(0, 20);
}

export class CacheService {
  constructor(readonly root: string) {}

  async init(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  proxyPath(key: string): string {
    return join(this.root, `${key}.proxy.mp4`);
  }
  thumbsPath(key: string): string {
    return join(this.root, `${key}.thumbs.jpg`);
  }
  thumbsIndexPath(key: string): string {
    return join(this.root, `${key}.thumbs.json`);
  }
  waveformPath(key: string): string {
    return join(this.root, `${key}.peaks.bin`);
  }

  async size(): Promise<number> {
    return dirSize(this.root);
  }

  async clear(): Promise<void> {
    await rm(this.root, { recursive: true, force: true });
    await mkdir(this.root, { recursive: true });
  }
}

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else
      total += await stat(p).then(
        (s) => s.size,
        () => 0,
      );
  }
  return total;
}
