import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDataDragon } from './dataDragon';

const BASE = 'https://ddragon.leagueoflegends.com';
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ddragon-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function championJson(version: string, names: Record<string, [string, string]>) {
  const data: Record<string, unknown> = {};
  for (const [id, [key, name]] of Object.entries(names)) data[id] = { id, key, name };
  return { version, data };
}

function makeFetch(version: string, names: Record<string, [string, string]>) {
  return vi.fn(async (url: string) => {
    if (url === `${BASE}/api/versions.json`) return [version, '0.0.1'];
    if (url === `${BASE}/cdn/${version}/data/tr_TR/champion.json`) {
      return championJson(version, names);
    }
    throw new Error(`unexpected url ${url}`);
  });
}

const deps = (fetchJson: (u: string) => Promise<unknown>, extra = {}) => ({
  fetchJson,
  dir,
  locale: () => 'tr_TR',
  ownedFallback: async () => null,
  ...extra,
});

describe('createDataDragon', () => {
  it('fetches versions and champions, writes cache, builds icon urls', async () => {
    const fetchJson = makeFetch('14.1.1', { Aatrox: ['266', 'Aatrox'], Ahri: ['103', 'Ahri'] });
    const dd = createDataDragon(deps(fetchJson));
    const list = await dd.getChampions();
    expect(fetchJson).toHaveBeenCalledTimes(2);
    expect(list).toEqual([
      { id: 266, name: 'Aatrox', iconUrl: `${BASE}/cdn/14.1.1/img/champion/Aatrox.png` },
      { id: 103, name: 'Ahri', iconUrl: `${BASE}/cdn/14.1.1/img/champion/Ahri.png` },
    ]);
    expect(await readdir(dir)).toContain('champions-14.1.1-tr_TR.json');
    expect(await dd.version()).toBe('14.1.1');
  });

  it('makes no further network calls within a session', async () => {
    const fetchJson = makeFetch('14.1.1', { Aatrox: ['266', 'Aatrox'] });
    const dd = createDataDragon(deps(fetchJson));
    await dd.getChampions();
    await dd.getChampions();
    await dd.version();
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('reads from disk when the version is unchanged (only versions request)', async () => {
    await createDataDragon(deps(makeFetch('14.1.1', { Aatrox: ['266', 'Aatrox'] }))).getChampions();
    const fetchJson = makeFetch('14.1.1', {});
    const list = await createDataDragon(deps(fetchJson)).getChampions();
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(list.map((c) => c.name)).toEqual(['Aatrox']);
  });

  it('deletes the old cache when the version changes', async () => {
    await createDataDragon(deps(makeFetch('14.1.1', { Aatrox: ['266', 'Aatrox'] }))).getChampions();
    await createDataDragon(deps(makeFetch('14.2.1', { Ahri: ['103', 'Ahri'] }))).getChampions();
    expect((await readdir(dir)).sort()).toEqual(['champions-14.2.1-tr_TR.json']);
  });

  it('uses the latest cache on network failure', async () => {
    await createDataDragon(deps(makeFetch('14.1.1', { Aatrox: ['266', 'Aatrox'] }))).getChampions();
    const fail = vi.fn(async () => {
      throw new Error('offline');
    });
    const dd = createDataDragon(deps(fail));
    expect((await dd.getChampions()).map((c) => c.name)).toEqual(['Aatrox']);
    expect(await dd.version()).toBe('14.1.1');
  });

  it('uses ownedFallback without icons when there is no cache', async () => {
    const fail = vi.fn(async () => {
      throw new Error('offline');
    });
    const dd = createDataDragon(
      deps(fail, { ownedFallback: async () => [{ id: 266, name: 'Aatrox' }] }),
    );
    expect(await dd.getChampions()).toEqual([{ id: 266, name: 'Aatrox', iconUrl: '' }]);
    expect(await dd.version()).toBeNull();
  });

  it('returns [] when nothing is available', async () => {
    const fail = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await createDataDragon(deps(fail)).getChampions()).toEqual([]);
  });

  it('ignores a corrupt cache file and refetches', async () => {
    await writeFile(join(dir, 'champions-14.1.1-tr_TR.json'), '{"oops');
    const fetchJson = makeFetch('14.1.1', { Aatrox: ['266', 'Aatrox'] });
    const list = await createDataDragon(deps(fetchJson)).getChampions();
    expect(fetchJson).toHaveBeenCalledTimes(2);
    expect(list.map((c) => c.name)).toEqual(['Aatrox']);
  });

  it('sorts by Turkish collation', async () => {
    const fetchJson = makeFetch('14.1.1', {
      Zed: ['238', 'Zed'],
      Illaoi: ['420', 'İllaoi'],
      Cho: ['31', 'Çö'],
      Ahri: ['103', 'Ahri'],
      Ivern: ['427', 'Ivern'],
    });
    const list = await createDataDragon(deps(fetchJson)).getChampions();
    expect(list.map((c) => c.name)).toEqual(['Ahri', 'Çö', 'Ivern', 'İllaoi', 'Zed']);
  });
});
