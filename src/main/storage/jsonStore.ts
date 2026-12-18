import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface JsonStoreOptions<T> {
  dir: string;
  name: string;
  version: number;
  defaults: T;
  migrate?: (old: unknown, fromVersion: number) => T;
}

interface Envelope {
  version: number;
  data: unknown;
}

type ReadResult = { kind: 'ok'; env: Envelope } | { kind: 'missing' } | { kind: 'corrupt' };

async function readEnvelope(path: string): Promise<ReadResult> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'corrupt' };
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as Envelope).version === 'number' &&
      'data' in parsed
    ) {
      return { kind: 'ok', env: parsed as Envelope };
    }
  } catch {
    // fall through
  }
  return { kind: 'corrupt' };
}

export function createJsonStore<T>(opts: JsonStoreOptions<T>): {
  load(): Promise<T>;
  save(v: T): Promise<void>;
} {
  const file = join(opts.dir, `${opts.name}.json`);
  const bak = `${file}.bak`;
  const tmp = `${file}.tmp`;

  async function hasNewerVersion(): Promise<boolean> {
    for (const path of [file, bak]) {
      const r = await readEnvelope(path);
      if (r.kind === 'ok') return r.env.version > opts.version;
    }
    return false;
  }

  return {
    async load() {
      for (const path of [file, bak]) {
        const r = await readEnvelope(path);
        if (r.kind !== 'ok') continue;
        const { version, data } = r.env;
        if (version > opts.version) return opts.defaults;
        if (version === opts.version) return data as T;
        if (!opts.migrate) return opts.defaults;
        try {
          return opts.migrate(data, version);
        } catch {
          return opts.defaults;
        }
      }
      return opts.defaults;
    },
    async save(v) {
      if (await hasNewerVersion()) {
        throw new Error(
          `${opts.name}: stored data has a newer schema version; refusing to overwrite`,
        );
      }
      await mkdir(opts.dir, { recursive: true });
      const envelope: Envelope = { version: opts.version, data: v };
      await writeFile(tmp, JSON.stringify(envelope, null, 2), 'utf8');
      // Back up only a valid current file so a corrupt one never replaces a good backup.
      if ((await readEnvelope(file)).kind === 'ok') await copyFile(file, bak);
      await rename(tmp, file);
    },
  };
}
