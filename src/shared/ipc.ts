import type { Role, RuneTemplate, AppSettings } from '../main/storage/settings';
import type { AppSnapshot } from './state';

export const IPC = {
  getSnapshot: 'app:get-snapshot',
  snapshot: 'app:snapshot',
  setSettings: 'app:set-settings',
  stopSelection: 'app:stop-selection',
  stopLobby: 'app:stop-lobby',
  setAction: 'app:set-action',
  cancelAccept: 'app:cancel-accept',
  queryLcu: 'app:query-lcu',
  getChampions: 'app:get-champions',
  saveRuneTemplate: 'app:save-rune-template',
  deleteRuneTemplate: 'app:delete-rune-template',
  openExternal: 'app:open-external',
  completeOnboarding: 'app:complete-onboarding',
} as const;

export type DeepPartial<T> = T extends (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface ChampionInfo {
  id: number;
  name: string;
  iconUrl: string;
}

export const LCU_QUERY_PATHS = [
  '/lol-champions/v1/owned-champions-minimal',
  '/lol-perks/v1/styles',
  '/lol-perks/v1/perks',
] as const;
export type LcuQueryPath = (typeof LCU_QUERY_PATHS)[number];

export interface Bridge {
  getSnapshot(): Promise<AppSnapshot>;
  onSnapshot(cb: (snapshot: AppSnapshot) => void): () => void;
  setSettings(patch: DeepPartial<AppSettings>): Promise<void>;
  stopSelection(): Promise<void>;
  stopLobby(): Promise<void>;
  setAction(a: 'pick' | 'ban' | 'runes', on: boolean): Promise<void>;
  cancelAccept(): Promise<void>;
  queryLcu(path: LcuQueryPath): Promise<{ ok: boolean; data?: unknown }>;
  getChampions(): Promise<ChampionInfo[]>;
  saveRuneTemplate(t: RuneTemplate): Promise<{ ok: true } | { ok: false; errors: string[] }>;
  deleteRuneTemplate(key: { championId: number; role?: Role }): Promise<void>;
  openExternal(url: string): Promise<void>;
  completeOnboarding(): Promise<void>;
}

/** Minimal structural subset of Electron's ipcMain, so tests need no Electron. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

/** Minimal structural subset of Electron's webContents. */
export interface WebContentsLike {
  send(channel: string, payload: unknown): void;
  isDestroyed(): boolean;
}

declare global {
  interface Window {
    api: Bridge;
  }
}

type Result = { ok: true; patch: DeepPartial<AppSettings> } | { ok: false; reason: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const ROLES: readonly Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

const isPosInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;
const isIdList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length <= 50 && v.every(isPosInt);
const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function checkKeys(obj: Record<string, unknown>, allowed: readonly string[], where: string) {
  const bad = Object.keys(obj).find((k) => !allowed.includes(k));
  return bad === undefined ? null : `${where}: bilinmeyen anahtar "${bad}"`;
}

function checkModule(raw: unknown, where: string): string | null {
  if (!isRecord(raw)) return `${where}: nesne bekleniyor`;
  const e = checkKeys(raw, ['enabled', 'lockSecondsBefore', 'byRole', 'general'], where);
  if (e) return e;
  if ('enabled' in raw && typeof raw.enabled !== 'boolean') return `${where}.enabled: boolean`;
  if ('lockSecondsBefore' in raw && !inRange(raw.lockSecondsBefore, 1, 60))
    return `${where}.lockSecondsBefore: 1-60 olmalı`;
  if ('general' in raw && !isIdList(raw.general)) return `${where}.general: geçersiz liste`;
  if ('byRole' in raw) {
    if (!isRecord(raw.byRole)) return `${where}.byRole: nesne bekleniyor`;
    const ke = checkKeys(raw.byRole, ROLES, `${where}.byRole`);
    if (ke) return ke;
    for (const [role, list] of Object.entries(raw.byRole))
      if (!isIdList(list)) return `${where}.byRole.${role}: geçersiz liste`;
  }
  return null;
}

function checkTemplate(t: unknown): string | null {
  if (!isRecord(t)) return 'runes.templates: nesne bekleniyor';
  const e = checkKeys(
    t,
    ['championId', 'role', 'name', 'primaryStyleId', 'subStyleId', 'perkIds'],
    'runes.templates',
  );
  if (e) return e;
  if (!isPosInt(t.championId) || !isPosInt(t.primaryStyleId) || !isPosInt(t.subStyleId))
    return 'runes.templates: kimlikler pozitif tamsayı olmalı';
  if ('role' in t && t.role !== undefined && !ROLES.includes(t.role as Role))
    return 'runes.templates.role: geçersiz';
  if (typeof t.name !== 'string' || t.name.length === 0 || t.name.length > 100)
    return 'runes.templates.name: geçersiz';
  if (!Array.isArray(t.perkIds) || t.perkIds.length !== 9 || !t.perkIds.every(isPosInt))
    return 'runes.templates.perkIds: 9 pozitif tamsayı olmalı';
  return null;
}

/** Validates a renderer-supplied settings patch (shape + bounds). */
export function validateSettingsPatch(raw: unknown): Result {
  if (!isRecord(raw)) return fail('yama bir nesne olmalı');
  const top = checkKeys(
    raw,
    ['locale', 'autoAccept', 'pick', 'ban', 'runes', 'general', 'onboardingDone'],
    'settings',
  );
  if (top) return fail(top);
  if (
    'locale' in raw &&
    (typeof raw.locale !== 'string' || !/^[a-z]{2}_[A-Z]{2}$/.test(raw.locale))
  )
    return fail('locale: geçersiz');
  if ('onboardingDone' in raw && typeof raw.onboardingDone !== 'boolean')
    return fail('onboardingDone: boolean');
  if ('autoAccept' in raw) {
    const a = raw.autoAccept;
    if (!isRecord(a)) return fail('autoAccept: nesne bekleniyor');
    const e = checkKeys(a, ['enabled', 'delaySec'], 'autoAccept');
    if (e) return fail(e);
    if ('enabled' in a && typeof a.enabled !== 'boolean')
      return fail('autoAccept.enabled: boolean');
    if ('delaySec' in a && !inRange(a.delaySec, 1, 5))
      return fail('autoAccept.delaySec: 1-5 olmalı');
  }
  if ('general' in raw) {
    const g = raw.general;
    if (!isRecord(g)) return fail('general: nesne bekleniyor');
    const e = checkKeys(g, ['launchAtLogin'], 'general');
    if (e) return fail(e);
    if ('launchAtLogin' in g && typeof g.launchAtLogin !== 'boolean')
      return fail('general.launchAtLogin: boolean');
  }
  for (const key of ['pick', 'ban'] as const) {
    if (key in raw) {
      const e = checkModule(raw[key], key);
      if (e) return fail(e);
    }
  }
  if ('runes' in raw) {
    const r = raw.runes;
    if (!isRecord(r)) return fail('runes: nesne bekleniyor');
    const e = checkKeys(r, ['enabled', 'templates'], 'runes');
    if (e) return fail(e);
    if ('enabled' in r && typeof r.enabled !== 'boolean') return fail('runes.enabled: boolean');
    if ('templates' in r) {
      if (!Array.isArray(r.templates)) return fail('runes.templates: dizi bekleniyor');
      if (r.templates.length > 500) return fail('runes.templates: çok fazla şablon');
      for (const t of r.templates) {
        const te = checkTemplate(t);
        if (te) return fail(te);
      }
    }
  }
  return { ok: true, patch: raw as DeepPartial<AppSettings> };
}
