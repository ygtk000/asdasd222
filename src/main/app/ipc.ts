import { IPC, type ChampionInfo, type IpcMainLike, type WebContentsLike } from '../../shared/ipc';
import type { Role, RuneTemplate } from '../storage/settings';
import type { AppService } from './appService';

export interface IpcExtras {
  openExternal(url: string): Promise<void>;
  getChampions(): Promise<ChampionInfo[]>;
}

const ROLES: readonly string[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const ACTIONS = ['pick', 'ban', 'runes'] as const;
const ALLOWED_URL_PREFIX = 'https://github.com/';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

const reject = (msg: string): Promise<never> => Promise.reject(new Error(msg));

/** Only plain https://github.com/... links without credentials or custom ports. */
export function isAllowedExternalUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 2048 || !raw.startsWith(ALLOWED_URL_PREFIX))
    return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      u.hostname === 'github.com' &&
      u.username === '' &&
      u.password === '' &&
      u.port === ''
    );
  } catch {
    return false;
  }
}

/** Registers every typed IPC handler (validating renderer input) and pushes snapshots. Returns unregister. */
export function registerIpc(
  ipcMain: IpcMainLike,
  service: AppService,
  getWebContents: () => WebContentsLike | null,
  extras: IpcExtras,
): () => void {
  const handlers: Record<string, (...args: unknown[]) => unknown> = {
    [IPC.getSnapshot]: () => service.snapshot(),
    [IPC.setSettings]: (patch) => service.setSettings(patch as never), // service validates the shape
    [IPC.stopSelection]: () => service.stopSelection(),
    [IPC.stopLobby]: () => service.stopLobby(),
    [IPC.setAction]: (a, on) => {
      if (!(ACTIONS as readonly unknown[]).includes(a) || typeof on !== 'boolean')
        return reject('Geçersiz eylem isteği');
      service.setAction(a as (typeof ACTIONS)[number], on);
    },
    [IPC.cancelAccept]: () => service.cancelAccept(),
    [IPC.queryLcu]: (path) => service.queryLcu(path), // whitelist enforced by the query
    [IPC.getChampions]: () => extras.getChampions(),
    [IPC.saveRuneTemplate]: (t) => {
      if (!isRecord(t) || !isPosInt(t.championId)) return reject('Geçersiz rün şablonu');
      return service.saveRuneTemplate(t as unknown as RuneTemplate); // service validates fully
    },
    [IPC.deleteRuneTemplate]: (key) => {
      if (
        !isRecord(key) ||
        !isPosInt(key.championId) ||
        (key.role !== undefined && !ROLES.includes(key.role as string))
      )
        return reject('Geçersiz şablon anahtarı');
      const k: { championId: number; role?: Role } = { championId: key.championId };
      if (key.role !== undefined) k.role = key.role as Role;
      return service.deleteRuneTemplate(k);
    },
    [IPC.openExternal]: (url) => {
      if (!isAllowedExternalUrl(url)) return reject('Bu bağlantıya izin verilmiyor');
      return extras.openExternal(url);
    },
    [IPC.completeOnboarding]: () => service.completeOnboarding(),
  };

  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, async (_event, ...args) => fn(...args));
  }

  const off = service.onSnapshot((snap) => {
    const wc = getWebContents();
    if (!wc || wc.isDestroyed()) return;
    try {
      wc.send(IPC.snapshot, snap);
    } catch {
      // window closing mid-send must not break the service
    }
  });

  return () => {
    off();
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
  };
}
