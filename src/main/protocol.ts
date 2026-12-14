import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { protocol } from 'electron';
import { MEDIA_SCHEME, fromMediaUrl, mimeForPath, parseRange } from '@shared/mediaUrl';
import type { PathRegistry } from './services/PathRegistry';

/** Must run before app 'ready'. */
export function registerMediaSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      // corsEnabled + ACAO header: video frames must be CORS-clean so the WebGL compositor
      // can upload them as textures without tainting the canvas (M4).
      privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
}

/** Serves allow-listed local files with HTTP range support so <video> can seek large files. */
/** The scheme is only reachable from our own renderer, so a wildcard origin is safe here. */
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
};

export function registerMediaProtocol(registry: PathRegistry): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const filePath = fromMediaUrl(request.url);
    if (!filePath || !registry.isAllowed(filePath)) {
      return new Response('Forbidden', { status: 403, headers: CORS_HEADERS });
    }

    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) {
      return new Response('Not found', { status: 404, headers: CORS_HEADERS });
    }

    const size = info.size;
    const baseHeaders = {
      ...CORS_HEADERS,
      'Content-Type': mimeForPath(filePath),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    };

    const range = parseRange(request.headers.get('range'), size);
    if (range === 'unsatisfiable') {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, 'Content-Range': `bytes */${size}` },
      });
    }
    if (size === 0) {
      return new Response(new Uint8Array(0), {
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': '0' },
      });
    }

    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    const body = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream<Uint8Array>;
    const headers: Record<string, string> = { ...baseHeaders, 'Content-Length': String(end - start + 1) };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    return new Response(body, { status: range ? 206 : 200, headers });
  });
}
