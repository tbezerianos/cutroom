import type { Micros, Rational } from '../time';

export type ExportFormat = 'mp4-h264' | 'mp4-h265' | 'webm-vp9' | 'mov-prores' | 'mp3' | 'wav';

export type VideoEncoderId =
  | 'libx264'
  | 'h264_nvenc'
  | 'h264_qsv'
  | 'h264_amf'
  | 'libx265'
  | 'hevc_nvenc'
  | 'hevc_qsv'
  | 'hevc_amf'
  | 'libvpx-vp9'
  | 'prores_ks';

export interface EncoderInfo {
  id: VideoEncoderId;
  label: string;
  codec: 'h264' | 'hevc' | 'vp9' | 'prores';
  hardware: boolean;
}

export type QualitySetting = { mode: 'crf'; crf: number } | { mode: 'bitrate'; kbps: number };

export interface ExportSettings {
  format: ExportFormat;
  width: number;
  height: number;
  fps: Rational;
  quality: QualitySetting;
  /** Video encoder; ignored for audio-only formats. */
  encoder: VideoEncoderId;
  /** x264/x265 speed preset. */
  speedPreset: 'ultrafast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow';
  audioBitrateKbps: number;
  /** EXP-05 */
  range: 'all' | 'inout';
}

export interface FfmpegJobRequest {
  label: string;
  args: string[];
  /** Absolute output path (must have been chosen in the export save dialog). */
  outputPath: string;
  /** Media files read by the job (must be project media). */
  inputs: string[];
  /** Expected output duration, for progress %. */
  durationUs: Micros;
}

export const FORMAT_INFO: Record<
  ExportFormat,
  { label: string; extension: string; video: boolean; codec?: EncoderInfo['codec'] }
> = {
  'mp4-h264': { label: 'MP4 (H.264 + AAC)', extension: 'mp4', video: true, codec: 'h264' },
  'mp4-h265': { label: 'MP4 (H.265 + AAC)', extension: 'mp4', video: true, codec: 'hevc' },
  'webm-vp9': { label: 'WebM (VP9 + Opus)', extension: 'webm', video: true, codec: 'vp9' },
  'mov-prores': { label: 'MOV (ProRes 422)', extension: 'mov', video: true, codec: 'prores' },
  mp3: { label: 'MP3 (audio only)', extension: 'mp3', video: false },
  wav: { label: 'WAV (audio only)', extension: 'wav', video: false },
};

export const SOFTWARE_ENCODERS: readonly EncoderInfo[] = [
  { id: 'libx264', label: 'Software (x264)', codec: 'h264', hardware: false },
  { id: 'libx265', label: 'Software (x265)', codec: 'hevc', hardware: false },
  { id: 'libvpx-vp9', label: 'Software (VP9)', codec: 'vp9', hardware: false },
  { id: 'prores_ks', label: 'Software (ProRes)', codec: 'prores', hardware: false },
];

export const HARDWARE_ENCODERS: readonly EncoderInfo[] = [
  { id: 'h264_nvenc', label: 'NVIDIA NVENC', codec: 'h264', hardware: true },
  { id: 'h264_qsv', label: 'Intel Quick Sync', codec: 'h264', hardware: true },
  { id: 'h264_amf', label: 'AMD AMF', codec: 'h264', hardware: true },
  { id: 'hevc_nvenc', label: 'NVIDIA NVENC', codec: 'hevc', hardware: true },
  { id: 'hevc_qsv', label: 'Intel Quick Sync', codec: 'hevc', hardware: true },
  { id: 'hevc_amf', label: 'AMD AMF', codec: 'hevc', hardware: true },
];
