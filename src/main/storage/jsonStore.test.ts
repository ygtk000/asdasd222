import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createJsonStore } from './jsonStore';

interface Data {
  n: number;
}

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jsonstore-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const opts = () => ({ dir, name: 'test', version: 1, defaults: { n: 0 } as Data });

describe('createJsonStore', () => {
  it('returns defaults when no file exists', async () => {
    expect(await createJsonStore<Data>(opts()).load()).toEqual({ n: 0 });
  });

  it('round-trips saved data', async () => {
    const store = createJsonStore<Data>(opts());
    await store.save({ n: 5 });
    expect(await createJsonStore<Data>(opts()).load()).toEqual({ n: 5 });
    const raw = JSON.parse(await readFile(join(dir, 'test.json'), 'utf8')) as unknown;
    expect(raw).toEqual({ version: 1, data: { n: 5 } });
  });

  it('falls back to the backup when the main file is truncated', async () => {
    const store = createJsonStore<Data>(opts());
    await store.save({ n: 1 });
    await store.save({ n: 2 });
    await writeFile(join(dir, 'test.json'), '{"version":1,"da');
    expect(await store.load()).toEqual({ n: 1 });
  });

  it('returns defaults when both files are corrupt', async () => {
    await writeFile(join(dir, 'test.json'), '{bad');
    await writeFile(join(dir, 'test.json.bak'), 'nope');
    expect(await createJsonStore<Data>(opts()).load()).toEqual({ n: 0 });
  });

  it('returns defaults and refuses to save for a future version', async () => {
    await writeFile(join(dir, 'test.json'), JSON.stringify({ version: 9, data: { n: 99 } }));
    const store = createJsonStore<Data>(opts());
    expect(await store.load()).toEqual({ n: 0 });
    await expect(store.save({ n: 1 })).rejects.toThrow();
    const raw = JSON.parse(await readFile(join(dir, 'test.json'), 'utf8')) as { version: number };
    expect(raw.version).toBe(9);
  });

  it('migrates older versions', async () => {
    await writeFile(join(dir, 'test.json'), JSON.stringify({ version: 1, data: { count: 7 } }));
    const store = createJsonStore<Data>({
      ...opts(),
      version: 2,
      migrate: (old, from) => ({ n: (old as { count: number }).count + from }),
    });
    expect(await store.load()).toEqual({ n: 8 });
  });
});
