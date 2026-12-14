import type { MediaAsset } from '../../../src/shared/types/project';

export function sampleAsset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'm1',
    kind: 'video',
    path: 'C:\\media\\clip.mp4',
    name: 'clip.mp4',
    fileSize: 1000,
    mtimeMs: 1,
    durationUs: 10_000_000,
    video: {
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      codec: 'h264',
      rotation: 0,
      hasAlpha: false,
    },
    audio: { channels: 2, sampleRate: 48000, codec: 'aac' },
    cacheKey: 'abc123abc123',
    proxyStatus: 'none',
    status: 'online',
    ...overrides,
  };
}
