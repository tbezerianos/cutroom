import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveBinaryPaths } from '../../../src/main/media/binaries';
import { getBinaryVersion, runProcess } from '../../../src/main/media/ffmpeg';

const projectRoot = join(import.meta.dirname, '..', '..', '..');

describe('resolveBinaryPaths', () => {
  it('uses extraResources/bin when packaged', () => {
    const p = resolveBinaryPaths({
      isPackaged: true,
      appPath: 'C:\\app\\resources\\app.asar',
      resourcesPath: 'C:\\app\\resources',
      platform: 'win32',
      arch: 'x64',
    });
    expect(p.ffmpeg).toBe(join('C:\\app\\resources', 'bin', 'ffmpeg.exe'));
    expect(p.ffprobe).toBe(join('C:\\app\\resources', 'bin', 'ffprobe.exe'));
  });

  it('uses node_modules in dev', () => {
    const p = resolveBinaryPaths({
      isPackaged: false,
      appPath: projectRoot,
      resourcesPath: 'unused',
      platform: 'win32',
      arch: 'x64',
    });
    expect(p.ffmpeg).toBe(join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'));
    expect(p.ffprobe).toBe(
      join(projectRoot, 'node_modules', 'ffprobe-static', 'bin', 'win32', 'x64', 'ffprobe.exe'),
    );
  });
});

// M0 acceptance: "a test prints `ffmpeg -version` from main" — uses the real
// main-process spawn wrapper against the real bundled binaries.
describe('bundled binaries (main-process spawn wrapper)', () => {
  const paths = resolveBinaryPaths({ isPackaged: false, appPath: projectRoot, resourcesPath: '' });

  it('binaries exist', () => {
    expect(existsSync(paths.ffmpeg)).toBe(true);
    expect(existsSync(paths.ffprobe)).toBe(true);
  });

  it('runs ffmpeg -version', async () => {
    const version = await getBinaryVersion(paths.ffmpeg);
    console.log(`[ffmpeg] ${version}`);
    expect(version).toMatch(/^ffmpeg version /);
  });

  it('runs ffprobe -version', async () => {
    const version = await getBinaryVersion(paths.ffprobe);
    console.log(`[ffprobe] ${version}`);
    expect(version).toMatch(/^ffprobe version /);
  });

  it('passes arguments as an array without shell interpretation', async () => {
    // A shell would treat "&" as a command separator; with an argv array ffmpeg receives it literally.
    const result = await runProcess(paths.ffmpeg, ['-hide_banner', '-h', 'filter=color & echo pwned']);
    expect(result.stdout + result.stderr).not.toMatch(/^pwned/m);
  });

  it('reports a non-zero exit code', async () => {
    const result = await runProcess(paths.ffmpeg, ['-i', 'definitely-missing-file.mp4']);
    expect(result.code).not.toBe(0);
  });
});
