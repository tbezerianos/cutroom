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
    child.on('error', reject);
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
