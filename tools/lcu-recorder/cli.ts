import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { discoverCredentials } from '../../src/main/core/lcu/credentials';
import { createLcuHttp } from '../../src/main/core/lcu/http';
import { connectLcuSocket } from '../../src/main/core/lcu/socket';
import type { LcuCredentials, LcuHttp, LcuSocket } from '../../src/main/core/lcu/types';
import { dumpApi, explore } from './dumpApi';
import { probeHover, probeRunePage } from './probes';
import { DEFAULT_EVENT_PREFIXES, DEFAULT_SNAPSHOT_PATHS, startRecording } from './recorder';
import { createSanitizer } from './sanitize';
import { createJsonlSink, type RecordSink } from './sink';

export type CliCommand =
  | { name: 'record'; out?: string }
  | { name: 'dump-api'; out?: string }
  | { name: 'explore'; path: string; out?: string }
  | { name: 'probe-runes'; yes: boolean }
  | { name: 'probe-hover'; yes: boolean; championId: number };

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

const USAGE = `Kullanım:
  pnpm recorder record [--out <klasör>]
  pnpm recorder dump-api [--out <klasör>]
  pnpm recorder explore <yol> [--out <klasör>]
  pnpm recorder probe-runes --yes
  pnpm recorder probe-hover --champion <id> --yes`;

function fail(reason: string): never {
  throw new UsageError(`${reason}\n${USAGE}`);
}

export function parseCliArgs(argv: readonly string[]): CliCommand {
  const [name, ...rest] = argv;
  if (name === undefined) return fail('Komut belirtilmedi.');
  const positional: string[] = [];
  let out: string | undefined;
  let yes = false;
  let champion: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (arg === '--yes') yes = true;
    else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const flag = eq === -1 ? arg : arg.slice(0, eq);
      if (flag !== '--out' && flag !== '--champion') return fail(`Bilinmeyen bayrak: ${flag}`);
      const value = eq === -1 ? rest[++i] : arg.slice(eq + 1);
      if (value === undefined || value === '') return fail(`${flag} için değer gerekli.`);
      if (flag === '--out') out = value;
      else champion = value;
    } else positional.push(arg);
  }
  const withOut = out === undefined ? {} : { out };
  switch (name) {
    case 'record':
      return { name, ...withOut };
    case 'dump-api':
      return { name, ...withOut };
    case 'explore': {
      const path = positional[0];
      if (path === undefined) return fail('explore için bir yol gerekli.');
      return { name, path, ...withOut };
    }
    case 'probe-runes':
      return { name, yes };
    case 'probe-hover': {
      const championId = champion === undefined ? NaN : Number(champion);
      if (!Number.isInteger(championId) || championId <= 0) {
        return fail('probe-hover için geçerli bir --champion <id> gerekli.');
      }
      return { name, yes, championId };
    }
    default:
      return fail(`Bilinmeyen komut: ${name}`);
  }
}

export function defaultOutDir(now: Date): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replace(/:/g, '-');
  return `recordings/${stamp}`;
}

export interface CliDeps {
  discover: () => Promise<LcuCredentials | null>;
  createHttp: (creds: LcuCredentials) => LcuHttp;
  connectSocket: (creds: LcuCredentials) => Promise<LcuSocket>;
  now: () => Date;
  log: (message: string) => void;
  /** SIGINT aboneliği; dönen fonksiyon aboneliği bırakır. */
  onSigint: (cb: () => void) => () => void;
}

const defaultDeps: CliDeps = {
  discover: () =>
    discoverCredentials(undefined, (message) => {
      console.error(`[ayrıntı] ${message}`);
    }),
  createHttp: createLcuHttp,
  connectSocket: connectLcuSocket,
  now: () => new Date(),
  log: (m) => console.log(m),
  onSigint: (cb) => {
    process.on('SIGINT', cb);
    return () => process.off('SIGINT', cb);
  },
};

export async function run(
  argv: readonly string[],
  overrides: Partial<CliDeps> = {},
): Promise<number> {
  const deps: CliDeps = { ...defaultDeps, ...overrides };
  let cmd: CliCommand;
  try {
    cmd = parseCliArgs(argv);
  } catch (err) {
    deps.log(err instanceof Error ? err.message : String(err));
    return 1;
  }

  if ((cmd.name === 'probe-runes' || cmd.name === 'probe-hover') && !cmd.yes) {
    deps.log(
      `${cmd.name} istemciye yazar. Devam etmek için --yes ekleyin (yalnızca "[App] Probe" adlı sayfaya dokunur).`,
    );
    return 1;
  }

  const creds = await deps.discover();
  if (creds === null) {
    deps.log('LoL istemcisi bulunamadı. İstemciyi açıp tekrar deneyin.');
    return 2;
  }
  const http = deps.createHttp(creds);

  const outDirFor = (out?: string): string => {
    const dir = out ?? defaultOutDir(deps.now());
    mkdirSync(dir, { recursive: true });
    return dir;
  };

  switch (cmd.name) {
    case 'dump-api': {
      const dir = outDirFor(cmd.out);
      const result = await dumpApi(http, dir);
      deps.log(
        result === null
          ? 'API tanımı alınamadı (swagger/help yanıt vermedi).'
          : `API tanımı yazıldı: ${result.file}`,
      );
      return result === null ? 3 : 0;
    }
    case 'explore': {
      const file = await explore(http, cmd.path, outDirFor(cmd.out));
      deps.log(`Yanıt yazıldı: ${file}`);
      return 0;
    }
    case 'probe-runes': {
      deps.log(JSON.stringify(await probeRunePage(http, { confirmed: cmd.yes }), null, 2));
      return 0;
    }
    case 'probe-hover': {
      const report = await probeHover(http, { confirmed: cmd.yes, championId: cmd.championId });
      deps.log(JSON.stringify(report, null, 2));
      return 0;
    }
    case 'record': {
      const dir = outDirFor(cmd.out);
      const socket = await deps.connectSocket(creds);
      const file = join(dir, 'recording.jsonl');
      let sink: RecordSink | undefined;
      let recording: ReturnType<typeof startRecording> | undefined;
      let offSigint: (() => void) | undefined;
      const describe = (err: unknown): string => (err instanceof Error ? err.message : String(err));
      try {
        sink = createJsonlSink(file);
        recording = startRecording({
          http,
          socket,
          sink,
          sanitize: createSanitizer(),
          log: deps.log,
          clock: () => Date.now(),
          snapshotPaths: DEFAULT_SNAPSHOT_PATHS,
          eventPrefixes: DEFAULT_EVENT_PREFIXES,
        });
        const active = recording;
        deps.log(`Kayıt başladı: ${file}\nDurdurmak için Ctrl+C.`);
        offSigint = deps.onSigint(() => {
          deps.log('Durduruluyor...');
          active.stop().catch((err: unknown) => deps.log(`Durdurma hatası: ${describe(err)}`));
        });
        await recording.done;
      } finally {
        offSigint?.();
        try {
          if (recording !== undefined) await recording.stop();
          else if (sink !== undefined) await sink.close();
        } catch (err) {
          deps.log(`Kayıt kapatılırken hata: ${describe(err)}`);
        }
        socket.close();
      }
      deps.log(`Kayıt bitti. Dosyaları paylaşmadan önce gözle kontrol edin: ${dir}`);
      return 0;
    }
  }
}
