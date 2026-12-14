import { z } from 'zod';
import { IPC } from '@shared/types/ipc';
import type { MainContext } from '../context';
import { handle } from './handle';

export function registerJobsIpc(ctx: MainContext): void {
  const id = z.string().min(1).max(64);
  handle(IPC.jobsList, z.tuple([]), () => ctx.jobs.list());
  handle(IPC.jobsCancel, z.tuple([id]), (jobId) => ctx.jobs.cancel(jobId));
  handle(IPC.jobsRetry, z.tuple([id]), (jobId) => {
    ctx.jobs.retry(jobId);
  });
}
