import { useMemo } from 'react';
import type { JobInfo } from '@shared/types/media';
import { useMediaCache } from '../../services/mediaService';
import { ui } from '../../stores/uiStore';
import { Panel } from '../layout/Splitter';
import { IconButton } from '../common/ui';

const statusColor: Record<JobInfo['status'], string> = {
  queued: 'text-muted',
  running: 'text-accent',
  done: 'text-success',
  failed: 'text-danger',
  cancelled: 'text-muted',
};

/** PRX-06: background job panel (proxy, thumbnail, waveform, export). */
export function JobsPanel() {
  const jobsMap = useMediaCache((s) => s.jobs);
  const jobs = useMemo(() => {
    const order = { running: 0, queued: 1, failed: 2, done: 3, cancelled: 4 };
    return Object.values(jobsMap).sort(
      (a, b) => order[a.status] - order[b.status] || (b.startedAt ?? 0) - (a.startedAt ?? 0),
    );
  }, [jobsMap]);

  return (
    <Panel
      title="Background jobs"
      testId="jobs-panel"
      actions={
        <IconButton label="Close jobs panel" onClick={() => ui.set({ showJobs: false })}>
          ✕
        </IconButton>
      }
    >
      <div className="h-full overflow-auto p-2">
        {jobs.length === 0 && <p className="p-4 text-center text-muted">No background jobs</p>}
        <ul className="flex flex-col gap-1.5">
          {jobs.map((j) => (
            <li key={j.id} className="rounded border border-border bg-app px-2 py-1.5" data-testid="job-row">
              <div className="flex items-center gap-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate" title={j.label}>
                  {j.label}
                </span>
                <span className={`shrink-0 text-[11px] ${statusColor[j.status]}`}>{j.status}</span>
                {(j.status === 'running' || j.status === 'queued') && (
                  <IconButton label="Cancel job" onClick={() => void window.api.jobs.cancel(j.id)}>
                    ✕
                  </IconButton>
                )}
                {(j.status === 'failed' || j.status === 'cancelled') && j.kind !== 'export' && (
                  <IconButton label="Retry job" onClick={() => void window.api.jobs.retry(j.id)}>
                    ↻
                  </IconButton>
                )}
              </div>
              {j.status === 'running' && (
                <div className="mt-1 h-1 overflow-hidden rounded bg-surface-2">
                  <div
                    className="h-full bg-accent transition-[width]"
                    style={{ width: `${Math.round(j.progress * 100)}%` }}
                  />
                </div>
              )}
              {j.error && <p className="mt-1 break-words text-[11px] text-danger">{j.error}</p>}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

/** Compact indicator for the status bar: number of active jobs. */
export function useActiveJobCount(): number {
  return useMediaCache(
    (s) => Object.values(s.jobs).filter((j) => j.status === 'running' || j.status === 'queued').length,
  );
}
