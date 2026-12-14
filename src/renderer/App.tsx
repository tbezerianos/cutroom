import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/types/ipc';

/**
 * M0 placeholder shell: proves the secure preload bridge and the bundled ffmpeg work.
 * Replaced by the welcome screen + workspace in M1.
 */
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [ffmpeg, setFfmpeg] = useState<string>('checking…');

  useEffect(() => {
    void window.api.app.getInfo().then(setInfo);
    window.api.media
      .getFfmpegVersion()
      .then(setFfmpeg)
      .catch((err: unknown) => setFfmpeg(`unavailable: ${String(err)}`));
  }, []);

  return (
    <main className="flex h-full items-center justify-center bg-app">
      <div className="w-[520px] rounded-lg border border-border bg-surface p-8 shadow-2xl">
        <h1 className="text-2xl font-semibold tracking-tight">
          Cut<span className="text-accent">room</span>
        </h1>
        <p className="mt-1 text-muted">Foundation build (M0)</p>

        <dl className="mt-6 grid grid-cols-[110px_1fr] gap-y-2 font-mono text-xs">
          <dt className="text-muted">App</dt>
          <dd data-testid="app-version">{info ? `${info.appName} ${info.appVersion}` : '…'}</dd>
          <dt className="text-muted">Electron</dt>
          <dd>{info?.electron ?? '…'}</dd>
          <dt className="text-muted">Chromium</dt>
          <dd>{info?.chrome ?? '…'}</dd>
          <dt className="text-muted">FFmpeg</dt>
          <dd data-testid="ffmpeg-version" className="break-all">
            {ffmpeg}
          </dd>
        </dl>
      </div>
    </main>
  );
}
