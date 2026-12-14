import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IPC, type CutroomApi } from '@shared/types/ipc';

/**
 * The only bridge between the sandboxed renderer and Node/Electron (spec §7.6, §9.4).
 * Never expose ipcRenderer itself.
 */
function on<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]) => cb(...(args as T));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const invoke = ipcRenderer.invoke.bind(ipcRenderer);

const api: CutroomApi = {
  app: {
    getInfo: () => invoke(IPC.appGetInfo),
    getSettings: () => invoke(IPC.appGetSettings),
    setSettings: (patch) => invoke(IPC.appSetSettings, patch),
    showItemInFolder: (path) => invoke(IPC.appShowItemInFolder, path),
    setWindowState: (state) => invoke(IPC.appSetWindowState, state),
    confirmClose: () => invoke(IPC.appConfirmClose),
    getLaunchFile: () => invoke(IPC.appGetLaunchFile),
    getCacheInfo: () => invoke(IPC.appGetCacheInfo),
    clearCache: () => invoke(IPC.appClearCache),
    notify: (title, body) => invoke(IPC.appNotify, title, body),
    toggleFullScreen: () => invoke(IPC.appToggleFullScreen),
    onMenuCommand: (cb) => on(IPC.evMenuCommand, cb),
    onCloseRequested: (cb) => on(IPC.evCloseRequested, cb),
    onOpenFile: (cb) => on(IPC.evOpenFile, cb),
  },
  project: {
    showOpenDialog: () => invoke(IPC.projectShowOpenDialog),
    showSaveDialog: (name) => invoke(IPC.projectShowSaveDialog, name),
    open: (path) => invoke(IPC.projectOpen, path),
    save: (project, path) => invoke(IPC.projectSave, project, path),
    listRecent: () => invoke(IPC.projectListRecent),
    removeRecent: (path) => invoke(IPC.projectRemoveRecent, path),
    autosave: (project, projectPath) => invoke(IPC.projectAutosave, project, projectPath),
    getRecovery: () => invoke(IPC.projectGetRecovery),
    restoreRecovery: (path) => invoke(IPC.projectRestoreRecovery, path),
    dismissRecovery: () => invoke(IPC.projectDismissRecovery),
  },
  media: {
    getFfmpegVersion: () => invoke(IPC.mediaGetFfmpegVersion),
    pickFiles: () => invoke(IPC.mediaPickFiles),
    pathForFile: (file) => webUtils.getPathForFile(file),
    import: (paths) => invoke(IPC.mediaImport, paths),
    getDerived: (cacheKey) => invoke(IPC.mediaGetDerived, cacheKey),
    ensureDerived: (media) => invoke(IPC.mediaEnsureDerived, media),
    checkStatus: (paths) => invoke(IPC.mediaCheckStatus, paths),
    pickRelink: (name) => invoke(IPC.mediaPickRelink, name),
    findInFolder: (folder, names) => invoke(IPC.mediaFindInFolder, folder, names),
  },
  jobs: {
    list: () => invoke(IPC.jobsList),
    cancel: (id) => invoke(IPC.jobsCancel, id),
    retry: (id) => invoke(IPC.jobsRetry, id),
    onUpdate: (cb) => on(IPC.evJobUpdate, cb),
  },
  export: {
    detectEncoders: () => invoke(IPC.exportDetectEncoders),
    showSaveDialog: (name, ext) => invoke(IPC.exportShowSaveDialog, name, ext),
    start: (request) => invoke(IPC.exportStart, request),
    writeTempPng: (dataUrl) => invoke(IPC.exportWriteTempPng, dataUrl),
  },
};

contextBridge.exposeInMainWorld('api', api);
