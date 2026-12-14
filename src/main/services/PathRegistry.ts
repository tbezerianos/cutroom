import { resolve, sep } from 'node:path';

/**
 * Allow-list of local files the renderer may read through `cutroom-media://` (spec §9.4:
 * "only allow file paths the user picked or that are in the project").
 * Paths are added when the user picks them in a dialog, when a project is opened,
 * or when they live inside an allowed directory (e.g. the cache folder).
 */
export class PathRegistry {
  private readonly files = new Set<string>();
  private readonly dirs = new Set<string>();

  constructor(private readonly caseInsensitive = process.platform === 'win32') {}

  private normalize(p: string): string {
    const abs = resolve(p);
    return this.caseInsensitive ? abs.toLowerCase() : abs;
  }

  allowFile(p: string): void {
    this.files.add(this.normalize(p));
  }

  allowDirectory(p: string): void {
    const dir = this.normalize(p);
    this.dirs.add(dir.endsWith(sep) ? dir : dir + sep);
  }

  isAllowed(p: string): boolean {
    const target = this.normalize(p);
    if (this.files.has(target)) return true;
    for (const dir of this.dirs) {
      if (target.startsWith(dir)) return true;
    }
    return false;
  }
}
