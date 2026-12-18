import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc';
import type { Bridge } from '../shared/ipc';

// Skeleton: only getSnapshot is bound; the full bridge is wired in later tasks.
const api: Pick<Bridge, 'getSnapshot'> = {
  getSnapshot: () => ipcRenderer.invoke(IPC.getSnapshot),
};

contextBridge.exposeInMainWorld('api', api);
