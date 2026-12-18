import { defaultSettings } from '../../../main/storage/settings';
import type { Bridge, ChampionInfo, DeepPartial } from '../../../shared/ipc';
import type { AppSettings } from '../../../main/storage/settings';
import type { AppSnapshot } from '../../../shared/state';

export type MockBridge = Bridge & {
  emit(s: Partial<AppSnapshot>): void;
  calls: Record<string, unknown[][]>;
};

export function baseSnapshot(): AppSnapshot {
  return {
    connection: 'disconnected',
    phase: 'None',
    mode: 'unknown',
    controls: {
      stopped: false,
      selectionStopped: false,
      lobbyStopped: false,
      actions: { pick: true, ban: true, runes: true },
      manual: { pick: false, ban: false },
    },
    settings: structuredClone(defaultSettings),
    log: [],
    warnings: [],
    countdown: null,
    version: '0.0.0',
  };
}

const DDRAGON = 'https://ddragon.leagueoflegends.com/cdn/15.1.1/img/champion';
const SAMPLE: [number, string, string][] = [
  [266, 'Aatrox', 'Aatrox'],
  [103, 'Ahri', 'Ahri'],
  [84, 'Akali', 'Akali'],
  [22, 'Ashe', 'Ashe'],
  [122, 'Darius', 'Darius'],
  [81, 'Ezreal', 'Ezreal'],
  [86, 'Garen', 'Garen'],
  [39, 'Irelia', 'Irelia'],
  [202, 'Jhin', 'Jhin'],
  [222, 'Jinx', 'Jinx'],
  [145, "Kai'Sa", 'Kaisa'],
  [64, 'Lee Sin', 'LeeSin'],
  [99, 'Lux', 'Lux'],
  [25, 'Morgana', 'Morgana'],
  [412, 'Thresh', 'Thresh'],
  [157, 'Yasuo', 'Yasuo'],
  [777, 'Yone', 'Yone'],
  [238, 'Zed', 'Zed'],
  [89, 'Leona', 'Leona'],
  [875, 'Sett', 'Sett'],
];

export const mockChampions: ChampionInfo[] = SAMPLE.map(([id, name, key]) => ({
  id,
  name,
  iconUrl: `${DDRAGON}/${key}.png`,
}));
/** Partial owned list: Aatrox, Zed, Yone and Sett are not owned. */
export const mockOwnedIds: number[] = mockChampions
  .map((c) => c.id)
  .filter((id) => ![266, 238, 777, 875].includes(id));

export interface MockOptions {
  champions?: ChampionInfo[];
  /** Owned champion ids; null = client offline (owned query fails). */
  owned?: number[] | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function merge<T>(base: T, patch: unknown): T {
  if (!isRecord(base) || !isRecord(patch)) return (patch ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = merge(out[k], v);
  return out as T;
}

export function createMockBridge(
  initial: Partial<AppSnapshot> = {},
  opts: MockOptions = {},
): MockBridge {
  const champions = opts.champions ?? mockChampions;
  const owned = opts.owned === undefined ? mockOwnedIds : opts.owned;
  let snapshot: AppSnapshot = { ...baseSnapshot(), ...initial };
  const subs = new Set<(s: AppSnapshot) => void>();
  const calls: Record<string, unknown[][]> = {};
  const rec = (name: string, args: unknown[]) => {
    (calls[name] ??= []).push(args);
  };
  const emit = (s: Partial<AppSnapshot>) => {
    snapshot = { ...snapshot, ...s };
    for (const cb of [...subs]) cb(snapshot);
  };
  return {
    calls,
    emit,
    getSnapshot: () => Promise.resolve(snapshot),
    onSnapshot(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    setSettings: (p: DeepPartial<AppSettings>) => {
      rec('setSettings', [p]);
      emit({ settings: merge(snapshot.settings, p) });
      return Promise.resolve();
    },
    stopSelection: () => (rec('stopSelection', []), Promise.resolve()),
    stopLobby: () => (rec('stopLobby', []), Promise.resolve()),
    setAction: (a, on) => (rec('setAction', [a, on]), Promise.resolve()),
    cancelAccept: () => (rec('cancelAccept', []), Promise.resolve()),
    queryLcu: (p) => {
      rec('queryLcu', [p]);
      if (p !== '/lol-champions/v1/owned-champions-minimal' || owned === null)
        return Promise.resolve({ ok: false });
      const data = champions.map((c) => ({
        id: c.id,
        name: c.name,
        ownership: { owned: owned.includes(c.id) },
      }));
      return Promise.resolve({ ok: true, data });
    },
    getChampions: () => Promise.resolve(champions),
    saveRuneTemplate: (t) => (rec('saveRuneTemplate', [t]), Promise.resolve({ ok: true as const })),
    deleteRuneTemplate: (k) => (rec('deleteRuneTemplate', [k]), Promise.resolve()),
    openExternal: (u) => (rec('openExternal', [u]), Promise.resolve()),
    completeOnboarding: () => (rec('completeOnboarding', []), Promise.resolve()),
  };
}
