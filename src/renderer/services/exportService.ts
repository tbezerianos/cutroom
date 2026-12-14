/** Export orchestration (EXP-*): presets, start, completion notification. */
import type { ExportFormat, ExportSettings } from '@shared/types/export';
import { FORMAT_INFO } from '@shared/types/export';
import type { Project } from '@shared/types/project';
import { buildFfmpegArgs, exportRange } from '../export/buildFfmpegArgs';
import { activeSequence, useProjectStore } from '../stores/projectStore';
import { errorMessage, ui } from '../stores/uiStore';
import { useMediaCache } from './mediaService';

export interface ExportPreset {
  id: string;
  label: string;
  /** null = project resolution. */
  size: { width: number; height: number } | null;
  format: ExportFormat;
  crf: number;
}

/** EXP-03 */
export const EXPORT_PRESETS: readonly ExportPreset[] = [
  {
    id: 'youtube1080',
    label: 'YouTube 1080p',
    size: { width: 1920, height: 1080 },
    format: 'mp4-h264',
    crf: 18,
  },
  { id: 'youtube4k', label: 'YouTube 4K', size: { width: 3840, height: 2160 }, format: 'mp4-h264', crf: 18 },
  {
    id: 'vertical',
    label: 'TikTok / Reels / Shorts',
    size: { width: 1080, height: 1920 },
    format: 'mp4-h264',
    crf: 20,
  },
  {
    id: 'square',
    label: 'Instagram square',
    size: { width: 1080, height: 1080 },
    format: 'mp4-h264',
    crf: 20,
  },
  { id: 'master', label: 'High quality master', size: null, format: 'mov-prores', crf: 14 },
  { id: 'small', label: 'Small file size', size: { width: 1280, height: 720 }, format: 'mp4-h264', crf: 28 },
];

export function defaultExportSettings(project: Project): ExportSettings {
  return {
    format: 'mp4-h264',
    width: project.settings.width,
    height: project.settings.height,
    fps: project.settings.fps,
    quality: { mode: 'crf', crf: 20 },
    encoder: 'libx264',
    speedPreset: 'veryfast',
    audioBitrateKbps: 192,
    range: 'all',
  };
}

/** Starts an export after asking for the output file; returns the job id or null if cancelled. */
export async function startExport(settings: ExportSettings): Promise<string | null> {
  const project = useProjectStore.getState().project;
  if (!project) return null;
  const seq = activeSequence(project);
  const range = exportRange(seq, settings.range);
  if (range.end <= range.start) {
    ui.toast('Nothing to export: add clips to the timeline first', 'warning');
    return null;
  }
  const ext = FORMAT_INFO[settings.format].extension;
  const output = await window.api.export.showSaveDialog(project.name, ext);
  if (!output) return null;
  try {
    const { request } = buildFfmpegArgs(project, seq.id, settings, output);
    const offline = Object.values(project.media).filter((m) => m.status === 'offline').length;
    if (offline > 0) ui.toast(`${offline} offline media file(s) will be left out of the export`, 'warning');
    const jobId = await window.api.export.start(request);
    watchExport(jobId, output);
    return jobId;
  } catch (err) {
    ui.toast(`Export failed to start: ${errorMessage(err)}`, 'error');
    return null;
  }
}

/** EXP-09: toast with "Open folder" and a Windows notification when the export finishes. */
function watchExport(jobId: string, output: string): void {
  const name = output.split(/[\\/]/).pop() ?? output;
  const unsub = useMediaCache.subscribe((s) => {
    const job = s.jobs[jobId];
    if (!job) return;
    if (job.status === 'done') {
      unsub();
      ui.toast(`Exported ${name}`, 'success', {
        action: { label: 'Open folder', run: () => void window.api.app.showItemInFolder(output) },
        timeout: 10_000,
      });
      void window.api.app.notify('Export finished', name);
    } else if (job.status === 'failed') {
      unsub();
      ui.toast(`Export failed: ${job.error ?? 'unknown error'}`, 'error');
    } else if (job.status === 'cancelled') {
      unsub();
      ui.toast('Export cancelled', 'info');
    }
  });
}
