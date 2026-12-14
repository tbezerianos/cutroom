import type { MediaAsset, Rotation } from './types/project';

/** Display size after rotation metadata is applied (Chromium and ffmpeg both auto-rotate). */
export function displaySize(video: { width: number; height: number; rotation: Rotation }): {
  width: number;
  height: number;
} {
  return video.rotation === 90 || video.rotation === 270
    ? { width: video.height, height: video.width }
    : { width: video.width, height: video.height };
}

/** Whether clips of this asset carry sound. */
export function assetHasAudio(asset: MediaAsset): boolean {
  return asset.kind === 'audio' || (asset.kind === 'video' && asset.audio !== undefined);
}

/** Whether clips of this asset produce a picture. */
export function assetHasVideo(asset: MediaAsset): boolean {
  return asset.kind === 'video' || asset.kind === 'image';
}
