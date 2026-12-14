/**
 * Typed IPC contract between renderer (window.api) and main (spec §7.6).
 * Every channel name lives here; payloads are validated with Zod in main.
 */

export const IPC = {
  appGetInfo: 'app:getInfo',
  mediaGetFfmpegVersion: 'media:getFfmpegVersion',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];

export interface AppInfo {
  appName: string;
  appVersion: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  isPackaged: boolean;
}

/** The API exposed on `window.api` by the preload script. Grows phase by phase. */
export interface CutroomApi {
  app: {
    getInfo(): Promise<AppInfo>;
  };
  media: {
    /** First line of `ffmpeg -version`, e.g. "ffmpeg version 6.1 ...". */
    getFfmpegVersion(): Promise<string>;
  };
}
