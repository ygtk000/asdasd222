import { validateTemplate } from '../../../main/modules/runes/templates';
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
    settings: { ...structuredClone(defaultSettings), onboardingDone: true },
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

const SHARD_SLOTS = [
  { type: 'kStatMod', perks: [5008, 5005, 5007] },
  { type: 'kStatMod', perks: [5008, 5010, 5001] },
  { type: 'kStatMod', perks: [5011, 5013, 5001] },
];
const style = (id: number, name: string, keystones: number[], rows: number[][]) => ({
  id,
  name,
  iconPath: `/lol-game-data/assets/v1/perk-images/Styles/${id}.png`,
  slots: [
    { type: 'kKeyStone', perks: keystones },
    ...rows.map((perks) => ({ type: 'kMixedRegularSplashable', perks })),
    ...SHARD_SLOTS,
  ],
});

/** Same shape as the real `/lol-perks/v1/styles` answer (ids only; names come from the perks answer). */
export const mockStyles = [
  style(
    8400,
    'Azim',
    [8437, 8439, 8465],
    [
      [8446, 8463, 8401],
      [8429, 8444, 8473],
      [8451, 8453, 8242],
    ],
  ),
  style(
    8000,
    'Hassasiyet',
    [8005, 8008, 8021, 8010],
    [
      [9101, 9111, 8009],
      [9104, 9105, 9103],
      [8014, 8017, 8299],
    ],
  ),
  style(
    8300,
    'İlham',
    [8369, 8360, 8358],
    [
      [8306, 8304, 8321],
      [8313, 8352, 8345],
      [8347, 8410, 8316],
    ],
  ),
];

/** Turkish perk names for the mock only; the real app reads them from the client. */
const MOCK_PERK_NAMES: [number, string][] = [
  [8437, 'Hortlağın Pençesi'],
  [8439, 'Artçı Sarsıntı'],
  [8465, 'Gardiyan'],
  [8446, 'Yıkım'],
  [8463, 'Yaşam Kaynağı'],
  [8401, 'Kalkan Darbesi'],
  [8429, 'Koşullandırma'],
  [8444, 'Kemik Zırhı'],
  [8473, 'Kemik Zırhı II'],
  [8451, 'Aşırı Büyüme'],
  [8453, 'Dirilme'],
  [8242, 'Dayanmazlık'],
  [8005, 'Ölümcül Tempo'],
  [8008, 'Hızlı Adımlar'],
  [8021, 'Çevik Ayak Hareketi'],
  [8010, 'Yenilmez'],
  [9101, 'Aşırı Şifa'],
  [9111, 'Zafer'],
  [8009, 'Zihin Varlığı'],
  [9104, 'Efsane: Tempo'],
  [9105, 'Efsane: Can Çalma'],
  [9103, 'Efsane: Şifa'],
  [8014, 'Son Nefes'],
  [8017, 'Parçala'],
  [8299, 'Son Direniş'],
  [8369, 'İlk Saldırı'],
  [8360, 'Sınırsız Kitap'],
  [8358, 'Dünya Yürüyüşçüsü'],
  [8306, 'Hextech Flaşıkıtı'],
  [8304, 'Büyülü Ayakkabılar'],
  [8321, 'Bedava Hediyeler'],
  [8313, 'Üçlü Etki'],
  [8352, 'Zaman Bükücü'],
  [8345, 'Bisküvi Dağıtımı'],
  [8347, 'Kozmik Bilgi'],
  [8410, 'Onaylanmış Hız'],
  [8316, 'Minyon Bozucu'],
  [5001, 'Zamanla Can Artışı'],
  [5005, 'Saldırı Hızı'],
  [5007, 'Yetenek Hızı'],
  [5008, 'Değişken Kuvvet'],
  [5010, 'Hareket Hızı'],
  [5011, 'Can'],
  [5013, 'Dayanıklılık ve Direnç'],
];

/** Same shape as the real `/lol-perks/v1/perks` answer, for every id in `mockStyles`. */
export const mockPerks = MOCK_PERK_NAMES.map(([id, name]) => ({
  id,
  name,
  shortDesc: `${name} için kısa açıklama (örnek).`,
  slotType: id >= 5000 && id < 6000 ? 'kStatMod' : 'kMixedRegularSplashable',
  iconPath: `/lol-game-data/assets/v1/perk-images/${id}.png`,
}));

export interface MockOptions {
  champions?: ChampionInfo[];
  /** Owned champion ids; null = client offline (owned query fails). */
  owned?: number[] | null;
  /** Rune styles answer; null = client offline (styles query fails). */
  styles?: unknown[] | null;
  /** Perks answer; null = the perks query fails. */
  perks?: unknown[] | null;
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
  const styles = opts.styles === undefined ? mockStyles : opts.styles;
  const perks = opts.perks === undefined ? mockPerks : opts.perks;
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
      if (p === '/lol-perks/v1/styles')
        return Promise.resolve(styles === null ? { ok: false } : { ok: true, data: styles });
      if (p === '/lol-perks/v1/perks')
        return Promise.resolve(perks === null ? { ok: false } : { ok: true, data: perks });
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
    saveRuneTemplate: (t) => {
      rec('saveRuneTemplate', [t]);
      if (styles !== null) {
        const v = validateTemplate(t, styles);
        if (!v.ok) return Promise.resolve({ ok: false as const, errors: [v.reason] });
      }
      const rest = snapshot.settings.runes.templates.filter(
        (x) => !(x.championId === t.championId && x.role === t.role),
      );
      emit({
        settings: {
          ...snapshot.settings,
          runes: { ...snapshot.settings.runes, templates: [...rest, t] },
        },
      });
      return Promise.resolve({ ok: true as const });
    },
    deleteRuneTemplate: (k) => {
      rec('deleteRuneTemplate', [k]);
      const templates = snapshot.settings.runes.templates.filter(
        (x) => !(x.championId === k.championId && x.role === k.role),
      );
      emit({
        settings: { ...snapshot.settings, runes: { ...snapshot.settings.runes, templates } },
      });
      return Promise.resolve();
    },
    openExternal: (u) => (rec('openExternal', [u]), Promise.resolve()),
    completeOnboarding: () => {
      rec('completeOnboarding', []);
      emit({ settings: { ...snapshot.settings, onboardingDone: true } });
      return Promise.resolve();
    },
  };
}
