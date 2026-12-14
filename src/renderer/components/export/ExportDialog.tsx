import { useEffect, useState } from 'react';
import { FRAME_RATES, fpsEquals, formatDuration } from '@shared/time';
import {
  FORMAT_INFO,
  SOFTWARE_ENCODERS,
  type EncoderInfo,
  type ExportFormat,
  type ExportSettings,
} from '@shared/types/export';
import { crfLabel, exportRange } from '../../export/buildFfmpegArgs';
import { activeSequence, useProjectStore } from '../../stores/projectStore';
import { ui } from '../../stores/uiStore';
import { useMediaCache } from '../../services/mediaService';
import { EXPORT_PRESETS, defaultExportSettings, startExport } from '../../services/exportService';
import { Button, Field, Modal, inputClass } from '../common/ui';

/** Export dialog (EXP-01…07). */
export function ExportDialog() {
  const project = useProjectStore((s) => s.project);
  const [s, setS] = useState<ExportSettings | null>(() => (project ? defaultExportSettings(project) : null));
  const [preset, setPreset] = useState('custom');
  const [encoders, setEncoders] = useState<EncoderInfo[]>([...SOFTWARE_ENCODERS]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const job = useMediaCache((st) => (jobId ? st.jobs[jobId] : undefined));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void window.api.export.detectEncoders().then(setEncoders);
  }, []);
  useEffect(() => {
    if (job?.status !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [job?.status]);

  if (!project || !s) return null;
  const seq = activeSequence(project);
  const info = FORMAT_INFO[s.format];
  const codecEncoders = encoders.filter((e) => e.codec === info.codec);
  const hasInOut = seq.inPoint !== undefined && seq.outPoint !== undefined && seq.outPoint > seq.inPoint;
  const range = exportRange(seq, s.range);
  const set = (patch: Partial<ExportSettings>) => {
    setS({ ...s, ...patch });
    setPreset('custom');
  };

  const changeFormat = (format: ExportFormat) => {
    const codec = FORMAT_INFO[format].codec;
    const enc =
      encoders.find((e) => e.codec === codec && !e.hardware) ?? encoders.find((e) => e.codec === codec);
    set({ format, encoder: enc?.id ?? s.encoder });
  };

  const applyPreset = (id: string) => {
    setPreset(id);
    const p = EXPORT_PRESETS.find((x) => x.id === id);
    if (!p) return;
    const codec = FORMAT_INFO[p.format].codec;
    const enc =
      encoders.find((e) => e.codec === codec && !e.hardware) ?? encoders.find((e) => e.codec === codec);
    setS({
      ...s,
      format: p.format,
      encoder: enc?.id ?? s.encoder,
      width: p.size?.width ?? project.settings.width,
      height: p.size?.height ?? project.settings.height,
      quality: { mode: 'crf', crf: p.crf },
    });
  };

  const crf = s.quality.mode === 'crf' ? s.quality.crf : 20;
  const running = job && (job.status === 'running' || job.status === 'queued');
  const elapsed = job?.startedAt ? (now - job.startedAt) / 1000 : 0;
  const eta = job && job.progress > 0.02 ? (elapsed * (1 - job.progress)) / job.progress : null;

  const footer = running ? (
    <>
      <Button onClick={ui.closeDialog}>Run in background</Button>
      <Button
        variant="danger"
        data-testid="export-cancel"
        onClick={() => void window.api.jobs.cancel(job.id)}
      >
        Cancel export
      </Button>
    </>
  ) : (
    <>
      <Button onClick={ui.closeDialog}>{job?.status === 'done' ? 'Close' : 'Cancel'}</Button>
      <Button
        variant="primary"
        data-testid="export-start"
        disabled={starting || range.end <= range.start}
        onClick={async () => {
          setStarting(true);
          try {
            const id = await startExport(s);
            if (id) setJobId(id);
          } finally {
            setStarting(false);
          }
        }}
      >
        Export…
      </Button>
    </>
  );

  return (
    <Modal open title="Export" onClose={ui.closeDialog} footer={footer} width={520} testId="export-dialog">
      <fieldset disabled={!!running} className="contents">
        <Field label="Preset">
          <select
            className={inputClass}
            value={preset}
            onChange={(e) => applyPreset(e.currentTarget.value)}
            data-testid="export-preset"
          >
            <option value="custom">Custom</option>
            {EXPORT_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Format">
          <select
            className={inputClass}
            value={s.format}
            data-testid="export-format"
            onChange={(e) => changeFormat(e.currentTarget.value as ExportFormat)}
          >
            {(Object.keys(FORMAT_INFO) as ExportFormat[]).map((f) => (
              <option key={f} value={f}>
                {FORMAT_INFO[f].label}
              </option>
            ))}
          </select>
        </Field>
        {info.video && (
          <>
            <Field label="Resolution">
              <div className="flex items-center gap-2">
                <input
                  aria-label="Width"
                  type="number"
                  min={16}
                  max={7680}
                  step={2}
                  className={inputClass}
                  value={s.width}
                  onChange={(e) => set({ width: evenClamp(Number(e.currentTarget.value)) })}
                />
                <span className="text-muted">×</span>
                <input
                  aria-label="Height"
                  type="number"
                  min={16}
                  max={4320}
                  step={2}
                  className={inputClass}
                  value={s.height}
                  onChange={(e) => set({ height: evenClamp(Number(e.currentTarget.value)) })}
                />
              </div>
            </Field>
            <Field label="Frame rate">
              <select
                className={inputClass}
                value={FRAME_RATES.findIndex((r) => fpsEquals(r.fps, s.fps))}
                onChange={(e) => set({ fps: FRAME_RATES[Number(e.currentTarget.value)]!.fps })}
              >
                {FRAME_RATES.map((r, i) => (
                  <option key={r.label} value={i}>
                    {r.label} fps
                  </option>
                ))}
              </select>
            </Field>
            {s.format !== 'mov-prores' && (
              <Field label="Quality">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    aria-label="Quality (CRF)"
                    min={12}
                    max={35}
                    step={1}
                    // Left = smaller file, right = better quality.
                    value={47 - crf}
                    className="flex-1 accent-[var(--color-accent)]"
                    onChange={(e) =>
                      set({ quality: { mode: 'crf', crf: 47 - Number(e.currentTarget.value) } })
                    }
                  />
                  <span className="w-28 text-right text-[12px]" data-testid="export-quality-label">
                    {crfLabel(crf)} <span className="text-muted">(CRF {crf})</span>
                  </span>
                </div>
              </Field>
            )}
            <Field label="Encoder">
              <select
                className={inputClass}
                value={s.encoder}
                onChange={(e) => set({ encoder: e.currentTarget.value as ExportSettings['encoder'] })}
              >
                {codecEncoders.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                    {e.hardware ? ' (hardware)' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label="Range">
          <select
            className={inputClass}
            value={s.range}
            onChange={(e) => set({ range: e.currentTarget.value as ExportSettings['range'] })}
          >
            <option value="all">Entire sequence</option>
            <option value="inout" disabled={!hasInOut}>
              In to Out{hasInOut ? '' : ' (set In/Out first)'}
            </option>
          </select>
        </Field>
        <p className="mt-1 text-[12px] text-muted">Duration: {formatDuration(range.end - range.start)}</p>
      </fieldset>

      {job && (
        <div className="mt-4 rounded border border-border p-3" data-testid="export-progress">
          <div className="mb-1 flex justify-between text-[12px]">
            <span data-testid="export-status">
              {job.status === 'done'
                ? 'Finished'
                : job.status === 'failed'
                  ? `Failed: ${job.error ?? ''}`
                  : job.status === 'cancelled'
                    ? 'Cancelled'
                    : `${Math.round(job.progress * 100)}%`}
            </span>
            {running && (
              <span className="text-muted">
                {formatSeconds(elapsed)} elapsed{eta !== null ? ` · ${formatSeconds(eta)} left` : ''}
              </span>
            )}
          </div>
          <div className="h-2 overflow-hidden rounded bg-surface-2">
            <div
              className={`h-full transition-[width] ${job.status === 'failed' ? 'bg-red-500' : 'bg-accent'}`}
              style={{ width: `${Math.round((job.status === 'done' ? 1 : job.progress) * 100)}%` }}
            />
          </div>
          {job.status === 'done' && job.outputPath && (
            <button
              type="button"
              className="mt-2 text-[12px] text-accent hover:underline"
              onClick={() => void window.api.app.showItemInFolder(job.outputPath!)}
            >
              Open folder
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}

const evenClamp = (v: number) =>
  Math.max(16, Math.min(7680, Math.round((Number.isFinite(v) ? v : 16) / 2) * 2));

function formatSeconds(s: number): string {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}
