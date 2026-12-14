import { useEffect, useState } from 'react';
import type { RecoveryInfo } from '@shared/types/ipc';
import type { RecentProject } from '@shared/types/settings';
import { basename } from '@shared/types/media';
import { runAction } from '../../actions';
import { openProject, restoreRecovery } from '../../services/projectLifecycle';
import { Button } from '../common/ui';

/** UI-05 / PRJ-04 / PRJ-06: new, open, recent projects, crash recovery offer. */
export function WelcomeScreen() {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [recovery, setRecovery] = useState<RecoveryInfo | null>(null);
  const [ffmpeg, setFfmpeg] = useState('');
  const [version, setVersion] = useState('');

  useEffect(() => {
    void window.api.project.listRecent().then(setRecent);
    void window.api.project.getRecovery().then(setRecovery);
    void window.api.app.getInfo().then((i) => setVersion(i.appVersion));
    window.api.media
      .getFfmpegVersion()
      .then(setFfmpeg)
      .catch((err: unknown) => setFfmpeg(`unavailable: ${String(err)}`));
  }, []);

  const removeRecent = async (path: string) => setRecent(await window.api.project.removeRecent(path));

  return (
    <main className="flex h-full items-center justify-center bg-app" data-testid="welcome">
      <div className="flex w-[760px] gap-8 rounded-xl border border-border bg-surface p-8 shadow-2xl">
        <div className="flex w-[240px] flex-col">
          <h1 className="text-3xl font-semibold tracking-tight">
            Cut<span className="text-accent">room</span>
          </h1>
          <p className="mt-1 text-muted">Video editor {version && `· v${version}`}</p>
          <div className="mt-8 flex flex-col gap-2">
            <Button variant="primary" onClick={() => runAction('file.new')} data-testid="welcome-new">
              New Project
            </Button>
            <Button onClick={() => void openProject()} data-testid="welcome-open">
              Open Project…
            </Button>
          </div>
          <p
            className="mt-auto pt-8 font-mono text-[10px] leading-relaxed text-muted"
            data-testid="ffmpeg-version"
          >
            {ffmpeg}
          </p>
        </div>

        <div className="flex min-h-[320px] flex-1 flex-col">
          {recovery && (
            <div
              className="mb-4 rounded-md border border-accent/50 bg-accent/10 p-3"
              data-testid="recovery-banner"
            >
              <p className="text-[13px] font-medium">Recover unsaved work?</p>
              <p className="mt-1 text-[12px] text-muted">
                Cutroom did not close properly. An autosave of “{recovery.projectName}” from{' '}
                {new Date(recovery.savedAt).toLocaleString()} is newer than the last save.
              </p>
              <div className="mt-3 flex gap-2">
                <Button
                  variant="primary"
                  onClick={() => void restoreRecovery(recovery)}
                  data-testid="recovery-restore"
                >
                  Restore
                </Button>
                <Button
                  onClick={() => {
                    void window.api.project.dismissRecovery();
                    setRecovery(null);
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Recent projects
          </h2>
          {recent.length === 0 ? (
            <p className="mt-6 text-center text-muted">No recent projects yet. Create one to get started.</p>
          ) : (
            <ul className="flex flex-col gap-0.5" data-testid="recent-list">
              {recent.map((r) => (
                <li key={r.path} className="group flex items-center rounded hover:bg-surface-2">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 flex-col items-start px-3 py-2 text-left"
                    onClick={() => void openProject(r.path)}
                    title={r.path}
                  >
                    <span className="truncate font-medium">{r.name}</span>
                    <span className="w-full truncate text-[11px] text-muted">{r.path}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${basename(r.path)} from recent projects`}
                    className="invisible mr-2 px-2 text-muted hover:text-fg group-hover:visible"
                    onClick={() => void removeRecent(r.path)}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </main>
  );
}
