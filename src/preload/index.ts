import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type CutroomApi } from '@shared/types/ipc';

/**
 * The only bridge between the sandboxed renderer and Node/Electron (spec §7.6, §9.4).
 * Never expose ipcRenderer itself.
 */
const api: CutroomApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.appGetInfo),
  },
  media: {
    getFfmpegVersion: () => ipcRenderer.invoke(IPC.mediaGetFfmpegVersion),
  },
};

contextBridge.exposeInMainWorld('api', api);
