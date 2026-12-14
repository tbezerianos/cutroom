import { join } from 'node:path';

export interface BinaryPaths {
  ffmpeg: string;
  ffprobe: string;
}

export interface BinaryResolveOptions {
  isPackaged: boolean;
  /** app.getAppPath() — the project root in dev. */
  appPath: string;
  /** process.resourcesPath — where electron-builder puts extraResources. */
  resourcesPath: string;
  platform?: NodeJS.Platform;
  arch?: string;
}

/**
 * Resolves ffmpeg/ffprobe for dev and packaged builds (spec §13).
 * - Dev: the binaries downloaded by ffmpeg-static / ffprobe-static in node_modules.
 * - Packaged: copied by electron-builder to <resources>/bin (see electron-builder.yml).
 * Pure path math (no fs, no electron) so it is unit-testable.
 */
export function resolveBinaryPaths(opts: BinaryResolveOptions): BinaryPaths {
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const exe = platform === 'win32' ? '.exe' : '';

  if (opts.isPackaged) {
    const bin = join(opts.resourcesPath, 'bin');
    return { ffmpeg: join(bin, `ffmpeg${exe}`), ffprobe: join(bin, `ffprobe${exe}`) };
  }

  const nm = join(opts.appPath, 'node_modules');
  return {
    ffmpeg: join(nm, 'ffmpeg-static', `ffmpeg${exe}`),
    ffprobe: join(nm, 'ffprobe-static', 'bin', platform, arch, `ffprobe${exe}`),
  };
}
