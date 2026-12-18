import type { createActivityLog } from './activityLog';
import type { LcuCredentials, LcuEvent, LcuHttp, LcuSocket } from './lcu/types';

type ActivityLog = ReturnType<typeof createActivityLog>;

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface ConnectionDeps {
  discover: () => Promise<LcuCredentials | null>;
  makeHttp: (creds: LcuCredentials) => LcuHttp;
  connectSocket: (creds: LcuCredentials) => Promise<LcuSocket>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  scanIntervalMs?: number;
  log: ActivityLog;
}

export interface ConnectionManager {
  start(): void;
  stop(): void;
  state(): ConnectionState;
  onState(cb: (s: ConnectionState) => void): () => void;
  /** Her yeni bağlantıda, soket aboneliğinden sonra bir kez çağrılır (başlangıç senkronu için). */
  onConnected(cb: () => void): () => void;
  onEvent(cb: (e: LcuEvent) => void): () => void;
  http(): LcuHttp | null;
}

const MODULE = 'bağlantı';

export function createConnectionManager(deps: ConnectionDeps): ConnectionManager {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  const interval = deps.scanIntervalMs ?? 3000;

  let running = false;
  let state: ConnectionState = 'disconnected';
  let timer: unknown = null;
  let generation = 0;
  let socket: LcuSocket | null = null;
  let currentHttp: LcuHttp | null = null;
  let offSocketEvents: (() => void) | null = null;
  let offSocketClose: (() => void) | null = null;

  const stateListeners = new Set<(s: ConnectionState) => void>();
  const connectedListeners = new Set<() => void>();
  const eventListeners = new Set<(e: LcuEvent) => void>();

  const safe = (fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      deps.log.add({
        module: MODULE,
        level: 'error',
        message: `Dinleyici hatası: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };
  const setState = (s: ConnectionState): void => {
    if (state === s) return;
    state = s;
    for (const cb of [...stateListeners]) safe(() => cb(s));
  };
  const schedule = (): void => {
    if (!running || timer !== null) return;
    timer = setTimer(() => {
      timer = null;
      void scan();
    }, interval);
  };
  const teardown = (): void => {
    offSocketEvents?.();
    offSocketClose?.();
    offSocketEvents = offSocketClose = null;
    socket = null;
    currentHttp = null;
  };

  // Tek zincir: bir tarama bitmeden bir sonraki zamanlanmaz; bağlıyken zamanlayıcı yoktur.
  async function scan(): Promise<void> {
    if (!running || state !== 'disconnected') return;
    const gen = generation;
    let creds: LcuCredentials | null = null;
    try {
      creds = await deps.discover();
    } catch (err) {
      deps.log.add({
        module: MODULE,
        level: 'warn',
        message: `İstemci taraması başarısız: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
    if (gen !== generation || !running) return;
    if (creds === null) {
      schedule();
      return;
    }
    setState('connecting');
    let sock: LcuSocket;
    try {
      sock = await deps.connectSocket(creds);
    } catch (err) {
      if (gen !== generation) return;
      deps.log.add({
        module: MODULE,
        level: 'warn',
        message: `İstemciye bağlanılamadı: ${err instanceof Error ? err.message : String(err)}`,
      });
      setState('disconnected');
      schedule();
      return;
    }
    if (gen !== generation || !running) {
      sock.close();
      return;
    }
    socket = sock;
    currentHttp = deps.makeHttp(creds);
    offSocketEvents = sock.onEvent((e) => {
      for (const cb of [...eventListeners]) safe(() => cb(e));
    });
    offSocketClose = sock.onClose(() => {
      if (gen !== generation) return;
      teardown();
      deps.log.add({ module: MODULE, level: 'info', message: 'İstemci bağlantısı koptu.' });
      setState('disconnected');
      schedule();
    });
    // onClose hemen tetiklenmişse (soket zaten kapalı) bağlı duruma geçme.
    if (socket === null) return;
    deps.log.add({ module: MODULE, level: 'info', message: 'İstemciye bağlanıldı.' });
    setState('connected');
    for (const cb of [...connectedListeners]) safe(cb);
  }

  return {
    start() {
      if (running) return;
      running = true;
      void scan();
    },
    stop() {
      if (!running && state === 'disconnected') return;
      running = false;
      generation++;
      if (timer !== null) clearTimer(timer);
      timer = null;
      const s = socket;
      teardown();
      s?.close();
      setState('disconnected');
    },
    state: () => state,
    onState(cb) {
      stateListeners.add(cb);
      return () => {
        stateListeners.delete(cb);
      };
    },
    onConnected(cb) {
      connectedListeners.add(cb);
      return () => {
        connectedListeners.delete(cb);
      };
    },
    onEvent(cb) {
      eventListeners.add(cb);
      return () => {
        eventListeners.delete(cb);
      };
    },
    http: () => currentHttp,
  };
}
