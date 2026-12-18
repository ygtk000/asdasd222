import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc';
import type { Bridge } from '../shared/ipc';
import type { AppSnapshot } from '../shared/state';

// Only narrow, typed calls are exposed; ipcRenderer itself never reaches the renderer.
const api: Bridge = {
  getSnapshot: () => ipcRenderer.invoke(IPC.getSnapshot),
  onSnapshot(cb) {
    const listener = (_e: unknown, snapshot: AppSnapshot) => cb(snapshot);
    ipcRenderer.on(IPC.snapshot, listener);
    return () => {
      ipcRenderer.removeListener(IPC.snapshot, listener);
    };
  },
  setSettings: (patch) => ipcRenderer.invoke(IPC.setSettings, patch),
  stopSelection: () => ipcRenderer.invoke(IPC.stopSelection),
  stopLobby: () => ipcRenderer.invoke(IPC.stopLobby),
  setAction: (a, on) => ipcRenderer.invoke(IPC.setAction, a, on),
  cancelAccept: () => ipcRenderer.invoke(IPC.cancelAccept),
  queryLcu: (path) => ipcRenderer.invoke(IPC.queryLcu, path),
  getChampions: () => ipcRenderer.invoke(IPC.getChampions),
  saveRuneTemplate: (t) => ipcRenderer.invoke(IPC.saveRuneTemplate, t),
  deleteRuneTemplate: (key) => ipcRenderer.invoke(IPC.deleteRuneTemplate, key),
  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
  completeOnboarding: () => ipcRenderer.invoke(IPC.completeOnboarding),
};

contextBridge.exposeInMainWorld('api', api);
