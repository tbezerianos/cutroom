import { spawn } from 'node:child_process';

export interface ProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * Runs a binary with an argument array — never through a shell (spec §9.4).
 * Resolves with exit code and captured output; rejects only if the process cannot start.
 */
export function runProcess(bin: string, args: string[], opts: RunOptions = {}): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      shell: false,
      windowsHide: true,
      signal: opts.signal,
      timeout: opts.timeoutMs,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (err) => {
      if (opts.signal?.aborted) resolve({ code: null, stdout, stderr });
      else reject(err);
    });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/** Returns the first line of `ffmpeg -version` (or `ffprobe -version`). */
export async function getBinaryVersion(bin: string): Promise<string> {
  const result = await runProcess(bin, ['-version'], { timeoutMs: 15_000 });
  if (result.code !== 0) {
    throw new Error(`${bin} -version exited with code ${result.code}: ${result.stderr.trim()}`);
  }
  return result.stdout.split(/\r?\n/)[0]?.trim() ?? '';
}

/**
 * Parses ffmpeg `-progress pipe:1` key=value output; returns the latest out_time in µs
 * found in `chunk`, or null. (`out_time_ms` is, despite its name, also in microseconds.)
 */
export function parseProgressOutTime(chunk: string): number | null {
  let latest: number | null = null;
  for (const line of chunk.split(/\r?\n/)) {
    const m = /^out_time_(?:us|ms)=(\d+)$/.exec(line.trim());
    if (m) latest = Number(m[1]);
  }
  return latest;
}

export interface FfmpegRunOptions {
  signal?: AbortSignal;
  /** Expected output duration; enables onProgress (0..1). Adds `-progress pipe:1 -nostats`. */
  durationUs?: number;
  onProgress?: (progress: number) => void;
  /** Raw stdout (binary); when set, progress reporting is not available. */
  onStdout?: (chunk: Buffer) => void;
}

/**
 * Runs ffmpeg for a job. Rejects with the tail of stderr on a non-zero exit, and with an
 * AbortError when cancelled (the child process is killed).
 */
export function runFfmpeg(bin: string, args: string[], opts: FfmpegRunOptions = {}): Promise<void> {
  const withProgress = !opts.onStdout && opts.durationUs !== undefined && opts.onProgress;
  const fullArgs = withProgress
    ? ['-hide_banner', '-nostdin', '-progress', 'pipe:1', '-nostats', ...args]
    : ['-hide_banner', '-nostdin', ...args];
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const child = spawn(bin, fullArgs, { shell: false, windowsHide: true });
    let stderr = '';
    const onAbort = () => child.kill('SIGKILL');
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (opts.onStdout) {
        opts.onStdout(chunk);
        return;
      }
      if (withProgress && opts.durationUs) {
        const t = parseProgressOutTime(chunk.toString('utf8'));
        if (t !== null) opts.onProgress?.(Math.min(1, t / opts.durationUs));
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-8000);
    });
    child.on('error', (err) => {
      opts.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) reject(new DOMException('Aborted', 'AbortError'));
      else if (code === 0) resolve();
      else {
        const tail = stderr.trim().split(/\r?\n/).slice(-6).join('\n');
        reject(new Error(`ffmpeg exited with code ${code}: ${tail}`));
      }
    });
  });
}
