import { nanoid } from 'nanoid';
import type { JobInfo, JobKind } from '@shared/types/media';

/**
 * Concurrency-limited background job queue (spec §7.1.5, PRX-06).
 * Pools: `light` (thumbnails, waveforms) = max(1, cpus/2); `proxy` = 1; `export` = 1.
 * A failing job never throws out of the queue (spec §9.2); it ends in status 'failed'.
 */
export type JobPool = 'light' | 'proxy' | 'export';

export interface JobContext {
  signal: AbortSignal;
  onProgress(progress: number): void;
}

export interface JobSpec {
  kind: JobKind;
  label: string;
  pool: JobPool;
  cacheKey?: string;
  outputPath?: string;
  /** Jobs with the same dedupe key are not queued twice while one is queued/running. */
  dedupeKey?: string;
  run(ctx: JobContext): Promise<void>;
  /** Called after a cancel or failure, e.g. to delete a partial output file. */
  cleanup?(): Promise<void>;
}

interface Entry {
  info: JobInfo;
  spec: JobSpec;
  abort: AbortController | null;
}

const KEEP_FINISHED = 200;

export class JobQueue {
  private readonly entries = new Map<string, Entry>();
  private readonly running: Record<JobPool, number> = { light: 0, proxy: 0, export: 0 };

  constructor(
    private readonly limits: Record<JobPool, number>,
    private readonly onUpdate: (job: JobInfo) => void,
  ) {}

  list(): JobInfo[] {
    return [...this.entries.values()].map((e) => ({ ...e.info }));
  }

  get(id: string): JobInfo | undefined {
    const e = this.entries.get(id);
    return e ? { ...e.info } : undefined;
  }

  enqueue(spec: JobSpec): JobInfo {
    if (spec.dedupeKey) {
      for (const e of this.entries.values()) {
        if (
          e.spec.dedupeKey === spec.dedupeKey &&
          (e.info.status === 'queued' || e.info.status === 'running')
        ) {
          return { ...e.info };
        }
      }
    }
    const info: JobInfo = {
      id: nanoid(10),
      kind: spec.kind,
      label: spec.label,
      status: 'queued',
      progress: 0,
      cacheKey: spec.cacheKey,
      outputPath: spec.outputPath,
    };
    this.entries.set(info.id, { info, spec, abort: null });
    this.emit(info);
    this.prune();
    this.pump();
    return { ...info };
  }

  cancel(id: string): void {
    const e = this.entries.get(id);
    if (!e) return;
    if (e.info.status === 'queued') {
      this.finish(e, 'cancelled');
      void e.spec.cleanup?.();
    } else if (e.info.status === 'running') {
      e.abort?.abort();
    }
  }

  retry(id: string): JobInfo | null {
    const e = this.entries.get(id);
    if (!e || (e.info.status !== 'failed' && e.info.status !== 'cancelled')) return null;
    this.entries.delete(id);
    return this.enqueue(e.spec);
  }

  /** Resolves when the job reaches a final state. */
  waitFor(id: string): Promise<JobInfo> {
    return new Promise((resolve) => {
      const check = () => {
        const info = this.get(id);
        if (!info || ['done', 'failed', 'cancelled'].includes(info.status)) {
          resolve(info ?? ({ id, status: 'cancelled' } as JobInfo));
          return true;
        }
        return false;
      };
      if (check()) return;
      const timer = setInterval(() => {
        if (check()) clearInterval(timer);
      }, 50);
    });
  }

  private emit(info: JobInfo): void {
    try {
      this.onUpdate({ ...info });
    } catch {
      // Listener errors must not break the queue.
    }
  }

  private finish(e: Entry, status: JobInfo['status'], error?: string): void {
    e.info.status = status;
    e.info.finishedAt = Date.now();
    if (status === 'done') e.info.progress = 1;
    if (error) e.info.error = error;
    this.emit(e.info);
  }

  private prune(): void {
    const finished = [...this.entries.values()].filter((e) =>
      ['done', 'failed', 'cancelled'].includes(e.info.status),
    );
    for (const e of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) {
      this.entries.delete(e.info.id);
    }
  }

  private pump(): void {
    for (const e of this.entries.values()) {
      if (e.info.status !== 'queued') continue;
      const pool = e.spec.pool;
      if (this.running[pool] >= this.limits[pool]) continue;
      this.running[pool]++;
      void this.start(e).finally(() => {
        this.running[pool]--;
        this.pump();
      });
    }
  }

  private async start(e: Entry): Promise<void> {
    const abort = new AbortController();
    e.abort = abort;
    e.info.status = 'running';
    e.info.startedAt = Date.now();
    this.emit(e.info);
    let lastEmit = 0;
    try {
      await e.spec.run({
        signal: abort.signal,
        onProgress: (p) => {
          e.info.progress = Math.max(0, Math.min(1, p));
          const now = Date.now();
          if (now - lastEmit > 100) {
            lastEmit = now;
            this.emit(e.info);
          }
        },
      });
      if (abort.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      this.finish(e, 'done');
    } catch (err) {
      await e.spec.cleanup?.().catch(() => undefined);
      if (abort.signal.aborted) this.finish(e, 'cancelled');
      else this.finish(e, 'failed', err instanceof Error ? err.message : String(err));
    } finally {
      e.abort = null;
    }
  }
}
