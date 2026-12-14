/**
 * Helpers for the `cutroom-media://` protocol (spec §7.6), which lets <video>/<img>
 * elements stream local files with HTTP range support without disabling webSecurity.
 *
 * URL format: cutroom-media://file/<encodeURIComponent(absolutePath)>
 * Pure: no Node or DOM imports.
 */

export const MEDIA_SCHEME = 'cutroom-media';
const HOST = 'file';

export function toMediaUrl(absolutePath: string): string {
  return `${MEDIA_SCHEME}://${HOST}/${encodeURIComponent(absolutePath)}`;
}

/** Returns the absolute path encoded in a media URL, or null if the URL is not one of ours. */
export function fromMediaUrl(url: string): string | null {
  const prefix = `${MEDIA_SCHEME}://${HOST}/`;
  if (!url.startsWith(prefix)) return null;
  const encoded = url.slice(prefix.length).split(/[?#]/)[0] ?? '';
  if (encoded.length === 0) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

export type ByteRange = { start: number; end: number }; // inclusive

/**
 * Parses a single HTTP `Range: bytes=...` header against a file size.
 * - `null`: no/unsupported header → serve the whole file (200)
 * - `'unsatisfiable'`: respond 416
 * - ByteRange: respond 206 with that inclusive range
 * Multi-range requests are treated as unsupported (whole file), like most servers do for media.
 */
export function parseRange(
  header: string | null | undefined,
  size: number,
): ByteRange | 'unsatisfiable' | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startStr = '', endStr = ''] = match;
  if (startStr === '' && endStr === '') return null;

  if (size === 0) return 'unsatisfiable';

  if (startStr === '') {
    // Suffix range: last N bytes.
    const suffix = Number(endStr);
    if (suffix === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(startStr);
  if (start >= size) return 'unsatisfiable';
  const end = endStr === '' ? size - 1 : Math.min(Number(endStr), size - 1);
  if (end < start) return 'unsatisfiable';
  return { start, end };
}

const MIME_BY_EXT: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  json: 'application/json',
  bin: 'application/octet-stream',
};

export function mimeForPath(filePath: string): string {
  const dot = filePath.lastIndexOf('.');
  const ext = dot >= 0 ? filePath.slice(dot + 1).toLowerCase() : '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}
