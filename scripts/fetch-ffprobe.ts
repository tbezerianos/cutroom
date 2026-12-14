/**
 * Downloads ffprobe 6.1.1 (same gyan.dev essentials build as ffmpeg-static's ffmpeg) into
 * vendor/ffprobe/. Replaces ffprobe-static's 4.0.2 binary (see DECISIONS D-011).
 * Runs on `npm install` (postinstall) and is a no-op when the verified binary already exists.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const RELEASE = 'b6.1.1';
const URL = `https://github.com/eugeneware/ffmpeg-static/releases/download/${RELEASE}/ffprobe-win32-x64.gz`;
/** SHA-256 of the decompressed ffprobe.exe. */
const SHA256 = '3a7e2dc003dc2cd1472827e4c7c4f056ae1ae0ae7c5bbc580c99b49827351ba4';

const outDir = join(import.meta.dirname, '..', 'vendor', 'ffprobe');
const outFile = join(outDir, 'ffprobe.exe');

const sha = (buf: Uint8Array): string => createHash('sha256').update(buf).digest('hex');

async function main(): Promise<void> {
  if (process.platform !== 'win32') {
    console.log('fetch-ffprobe: not on Windows, skipping');
    return;
  }
  if (existsSync(outFile) && sha(readFileSync(outFile)) === SHA256) {
    console.log('fetch-ffprobe: ffprobe 6.1.1 already present');
    return;
  }
  console.log(`fetch-ffprobe: downloading ${URL}`);
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const exe = gunzipSync(new Uint8Array(await res.arrayBuffer()));
  const actual = sha(exe);
  if (actual !== SHA256) throw new Error(`checksum mismatch: expected ${SHA256}, got ${actual}`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outFile, exe);
  console.log(`fetch-ffprobe: wrote ${outFile}`);
}

main().catch((err: unknown) => {
  console.error(`fetch-ffprobe: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
