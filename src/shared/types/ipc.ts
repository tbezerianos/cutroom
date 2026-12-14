/**
 * Typed IPC contract between renderer (window.api) and main (spec §7.6).
 * Every channel name lives here; payloads are validated with Zod in main.
 */
import type { EncoderInfo, FfmpegJobRequest } from './export';
import type { DerivedMedia, DerivedRequest, FileStatus, ImportResult, JobInfo, ProbedMedia } from './media';
import type { Project } from './project';
import type { AppSettings, RecentProject } from './settings';

export const IPC = {
  appGetInfo: 'app:getInfo',
  appGetSettings: 'app:getSettings',
  appSetSettings: 'app:setSettings',
  appShowItemInFolder: 'app:showItemInFolder',
  appSetWindowState: 'app:setWindowState',
  appConfirmClose: 'app:confirmClose',
  appGetLaunchFile: 'app:getLaunchFile',
  appGetCacheInfo: 'app:getCacheInfo',
  appClearCache: 'app:clearCache',
  appNotify: 'app:notify',
  appToggleFullScreen: 'app:toggleFullScreen',

  projectShowOpenDialog: 'project:showOpenDialog',
  projectShowSaveDialog: 'project:showSaveDialog',
  projectOpen: 'project:open',
  projectSave: 'project:save',
  projectListRecent: 'project:listRecent',
  projectRemoveRecent: 'project:removeRecent',
  projectAutosave: 'project:autosave',
  projectGetRecovery: 'project:getRecovery',
  projectRestoreRecovery: 'project:restoreRecovery',
  projectDismissRecovery: 'project:dismissRecovery',

  mediaGetFfmpegVersion: 'media:getFfmpegVersion',
  mediaPickFiles: 'media:pickFiles',
  mediaImport: 'media:import',
  mediaGetDerived: 'media:getDerived',
  mediaEnsureDerived: 'media:ensureDerived',
  mediaCheckStatus: 'media:checkStatus',
  mediaPickRelink: 'media:pickRelink',
  mediaFindInFolder: 'media:findInFolder',

  jobsList: 'jobs:list',
  jobsCancel: 'jobs:cancel',
  jobsRetry: 'jobs:retry',

  exportDetectEncoders: 'export:detectEncoders',
  exportShowSaveDialog: 'export:showSaveDialog',
  exportStart: 'export:start',
  exportWriteTempPng: 'export:writeTempPng',

  // main → renderer events
  evMenuCommand: 'ev:menuCommand',
  evJobUpdate: 'ev:jobUpdate',
  evCloseRequested: 'ev:closeRequested',
  evOpenFile: 'ev:openFile',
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

/** Renderer → main: drives the native menu labels and the close prompt. */
export interface WindowState {
  hasProject: boolean;
  dirty: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  canPaste: boolean;
  hasSelection: boolean;
  snapping: boolean;
}

export interface OpenedProject {
  project: Project;
  path: string | null;
}

export interface RecoveryInfo {
  autosavePath: string;
  projectName: string;
  projectPath: string | null;
  savedAt: string;
}

export interface CacheInfo {
  path: string;
  bytes: number;
}

type Unsubscribe = () => void;

/** The API exposed on `window.api` by the preload script. */
export interface CutroomApi {
  app: {
    getInfo(): Promise<AppInfo>;
    getSettings(): Promise<AppSettings>;
    setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
    showItemInFolder(path: string): Promise<void>;
    setWindowState(state: WindowState): Promise<void>;
    /** After the renderer handled a close request: actually close the window. */
    confirmClose(): Promise<void>;
    /** A .cutroom file passed on the command line (file association), if any. */
    getLaunchFile(): Promise<string | null>;
    getCacheInfo(): Promise<CacheInfo>;
    clearCache(): Promise<CacheInfo>;
    notify(title: string, body: string): Promise<void>;
    toggleFullScreen(): Promise<void>;
    onMenuCommand(cb: (command: string) => void): Unsubscribe;
    onCloseRequested(cb: () => void): Unsubscribe;
    onOpenFile(cb: (path: string) => void): Unsubscribe;
  };
  project: {
    showOpenDialog(): Promise<string | null>;
    showSaveDialog(defaultName: string): Promise<string | null>;
    open(path: string): Promise<OpenedProject>;
    save(project: Project, path: string): Promise<{ path: string; project: Project }>;
    listRecent(): Promise<RecentProject[]>;
    removeRecent(path: string): Promise<RecentProject[]>;
    autosave(project: Project, projectPath: string | null): Promise<void>;
    getRecovery(): Promise<RecoveryInfo | null>;
    restoreRecovery(autosavePath: string): Promise<OpenedProject>;
    dismissRecovery(): Promise<void>;
  };
  media: {
    getFfmpegVersion(): Promise<string>;
    pickFiles(): Promise<string[]>;
    /** Absolute path of a file dropped from Explorer (webUtils.getPathForFile). */
    pathForFile(file: File): string;
    import(paths: string[]): Promise<ImportResult[]>;
    getDerived(cacheKey: string): Promise<DerivedMedia>;
    /** Queue missing thumbnails/waveforms/proxies for assets (after opening a project). */
    ensureDerived(media: DerivedRequest[]): Promise<void>;
    checkStatus(paths: string[]): Promise<FileStatus[]>;
    pickRelink(name: string): Promise<ProbedMedia | null>;
    /** Probes files with these names in `folder` (auto-relink, PRJ-03). */
    findInFolder(folder: string, names: string[]): Promise<ProbedMedia[]>;
  };
  jobs: {
    list(): Promise<JobInfo[]>;
    cancel(jobId: string): Promise<void>;
    retry(jobId: string): Promise<void>;
    onUpdate(cb: (job: JobInfo) => void): Unsubscribe;
  };
  export: {
    detectEncoders(): Promise<EncoderInfo[]>;
    showSaveDialog(defaultName: string, extension: string): Promise<string | null>;
    start(request: FfmpegJobRequest): Promise<string>;
    /** Writes a PNG (data URL) to a temp file for the export graph; returns its path. */
    writeTempPng(dataUrl: string): Promise<string>;
  };
}
