import { z } from 'zod';
import { IPC } from '@shared/types/ipc';
import { getBinaryVersion } from '../media/ffmpeg';
import type { BinaryPaths } from '../media/binaries';
import { handle } from './handle';

export function registerMediaIpc(binaries: BinaryPaths): void {
  handle(IPC.mediaGetFfmpegVersion, z.tuple([]), () => getBinaryVersion(binaries.ffmpeg));
}
