import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChampionInfo } from '../../shared/ipc';

const BASE = 'https://ddragon.leagueoflegends.com';

export interface DataDragonDeps {
  fetchJson: (url: string) => Promise<unknown>;
  dir: string;
  locale: () => string;
  ownedFallback: () => Promise<{ id: number; name: string }[] | null>;
  now?: () => number;
}

export interface DataDragon {
  getChampions(): Promise<ChampionInfo[]>;
  version(): Promise<string | null>;
}

interface Resolved {
  version: string | null;
  champions: ChampionInfo[];
}

function sortChampions(list: ChampionInfo[]): ChampionInfo[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

function parseChampionJson(raw: unknown, version: string): ChampionInfo[] | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = (raw as { data?: unknown }).data;
  if (typeof data !== 'object' || data === null) return null;
  const out: ChampionInfo[] = [];
  for (const entry of Object.values(data)) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { id, key, name } = entry as Record<string, unknown>;
    const numeric = typeof key === 'string' ? Number(key) : NaN;
    if (typeof id !== 'string' || typeof name !== 'string' || !Number.isInteger(numeric)) {
      return null;
    }
    out.push({ id: numeric, name, iconUrl: `${BASE}/cdn/${version}/img/champion/${id}.png` });
  }
  return out;
}

function isChampionList(v: unknown): v is ChampionInfo[] {
  return (
    Array.isArray(v) &&
    v.every((c) => {
      if (typeof c !== 'object' || c === null) return false;
      const o = c as Record<string, unknown>;
      return (
        typeof o.id === 'number' && typeof o.name === 'string' && typeof o.iconUrl === 'string'
      );
    })
  );
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function createDataDragon(deps: DataDragonDeps): DataDragon {
  const prefix = 'champions-';
  let session: Promise<Resolved> | null = null;

  const fileFor = (version: string, locale: string) =>
    join(deps.dir, `${prefix}${version}-${locale}.json`);

  async function readCache(path: string): Promise<ChampionInfo[] | null> {
    try {
      const parsed = JSON.parse(await readFile(path, 'utf8')) as unknown;
      return isChampionList(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async function cachedVersions(locale: string): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(deps.dir);
    } catch {
      return [];
    }
    const suffix = `-${locale}.json`;
    return names
      .filter((n) => n.startsWith(prefix) && n.endsWith(suffix))
      .map((n) => n.slice(prefix.length, n.length - suffix.length))
      .sort(compareVersions);
  }

  async function fetchLatestVersion(): Promise<string> {
    const raw = await deps.fetchJson(`${BASE}/api/versions.json`);
    const v = Array.isArray(raw) ? (raw[0] as unknown) : undefined;
    if (typeof v !== 'string' || v === '') throw new Error('invalid versions.json');
    return v;
  }

  async function resolve(): Promise<Resolved> {
    const locale = deps.locale();
    try {
      const version = await fetchLatestVersion();
      const path = fileFor(version, locale);
      const cached = await readCache(path);
      if (cached) return { version, champions: sortChampions(cached) };
      const raw = await deps.fetchJson(`${BASE}/cdn/${version}/data/${locale}/champion.json`);
      const champions = parseChampionJson(raw, version);
      if (!champions) throw new Error('invalid champion.json');
      await mkdir(deps.dir, { recursive: true });
      await writeFile(`${path}.tmp`, JSON.stringify(champions), 'utf8');
      await rename(`${path}.tmp`, path);
      for (const old of await cachedVersions(locale)) {
        if (old !== version) await rm(fileFor(old, locale), { force: true });
      }
      return { version, champions: sortChampions(champions) };
    } catch {
      // network or parse failure: fall back to the newest usable cache
    }
    const versions = await cachedVersions(locale);
    for (const version of versions.reverse()) {
      const cached = await readCache(fileFor(version, locale));
      if (cached) return { version, champions: sortChampions(cached) };
    }
    try {
      const owned = await deps.ownedFallback();
      if (owned) {
        const champions = owned.map((c) => ({ id: c.id, name: c.name, iconUrl: '' }));
        return { version: null, champions: sortChampions(champions) };
      }
    } catch {
      // ignore
    }
    return { version: null, champions: [] };
  }

  function get(): Promise<Resolved> {
    session ??= resolve();
    return session;
  }

  return {
    async getChampions() {
      return (await get()).champions;
    },
    async version() {
      return (await get()).version;
    },
  };
}
