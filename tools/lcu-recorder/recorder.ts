import type { LcuHttp, LcuSocket } from '../../src/main/core/lcu/types';
import type { RecordSink } from './sink';

export const DEFAULT_SNAPSHOT_PATHS: readonly string[] = [
  '/lol-gameflow/v1/gameflow-phase',
  '/lol-gameflow/v1/session',
  '/lol-lobby/v2/lobby',
  '/lol-champ-select/v1/session',
  '/lol-champ-select/v1/pickable-champion-ids',
  '/lol-champ-select/v1/bannable-champion-ids',
  '/lol-champions/v1/owned-champions-minimal',
  '/lol-perks/v1/pages',
  '/lol-perks/v1/currentpage',
  '/lol-perks/v1/inventory',
  '/lol-perks/v1/perks',
  '/lol-perks/v1/styles',
  '/lol-ready-check/v1/ready-check',
];

export const DEFAULT_EVENT_PREFIXES: readonly string[] = [
  '/lol-gameflow',
  '/lol-lobby',
  '/lol-champ-select',
  '/lol-ready-check',
  '/lol-perks',
];

const PHASE_URI = '/lol-gameflow/v1/gameflow-phase';

export interface RecorderDeps {
  http: LcuHttp;
  socket: LcuSocket;
  sink: RecordSink;
  sanitize: (v: unknown) => unknown;
  clock: () => number;
  snapshotPaths: readonly string[];
  eventPrefixes: readonly string[];
  /** Yutulan hataları bildirmek için (isteğe bağlı). */
  log?: (message: string) => void;
}

export function startRecording(deps: RecorderDeps): { stop(): Promise<void>; done: Promise<void> } {
  const { http, socket, sink, sanitize, clock, snapshotPaths, eventPrefixes } = deps;
  const log = deps.log ?? (() => {});
  const describe = (err: unknown): string => (err instanceof Error ? err.message : String(err));
  let closed = false;
  let running = false;
  let rerun = false;
  let finishing: Promise<void> | undefined;
  let resolveDone: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const writeLine = (line: Parameters<RecordSink['write']>[0]): void => {
    if (closed) return;
    try {
      sink.write(line);
    } catch (err) {
      log(`Satır yazılamadı (${line.uri}): ${describe(err)}`);
    }
  };

  const snapshotOne = async (uri: string): Promise<void> => {
    try {
      const res = await http.get(uri);
      writeLine({
        t: clock(),
        kind: 'snapshot',
        uri,
        status: res.status,
        data: sanitize(res.body),
      });
    } catch (err) {
      writeLine({ t: clock(), kind: 'snapshot', uri, status: 0, error: describe(err) });
    }
  };

  const snapshotRound = async (): Promise<void> => {
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    try {
      do {
        rerun = false;
        for (const uri of snapshotPaths) {
          if (closed) return;
          await snapshotOne(uri);
        }
      } while (rerun && !closed);
    } finally {
      running = false;
    }
  };

  const runRound = (): void => {
    snapshotRound().catch((err: unknown) => log(`Anlık görüntü turu başarısız: ${describe(err)}`));
  };

  const unsubscribe = socket.onEvent((e) => {
    if (closed) return;
    if (eventPrefixes.some((p) => e.uri.startsWith(p))) {
      try {
        writeLine({
          t: clock(),
          kind: 'event',
          uri: e.uri,
          eventType: e.eventType,
          data: sanitize(e.data),
        });
      } catch (err) {
        writeLine({
          t: clock(),
          kind: 'event',
          uri: e.uri,
          eventType: e.eventType,
          error: describe(err),
        });
      }
    }
    if (e.uri === PHASE_URI && e.eventType === 'Update') runRound();
  });

  const finish = (): Promise<void> => {
    finishing ??= (async () => {
      closed = true;
      unsubscribe();
      try {
        socket.close();
      } catch {
        // soket zaten kapanmış olabilir
      }
      try {
        await sink.close();
      } finally {
        resolveDone();
      }
    })();
    return finishing;
  };

  socket.onClose(() => {
    finish().catch((err: unknown) => log(`Kayıt kapatılamadı: ${describe(err)}`));
  });

  runRound();

  return { stop: finish, done };
}
