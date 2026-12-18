import type { EngineContext, ModuleManifest } from '../../shared/module';

const MODULE = 'auto-accept';
const ACCEPT_PATH = '/lol-matchmaking/v1/ready-check/accept';
const TICK_MS = 250;
const RETRY_MS = 500;
const MAX_RETRIES = 2;

export interface CountdownState {
  remainingMs: number;
  cancelled: boolean;
}

export interface AutoAcceptApi {
  stop(): void;
  cancelCurrent(): void;
  onCountdown(cb: (s: CountdownState | null) => void): () => void;
}

export function createAutoAccept(ctx: EngineContext): AutoAcceptApi {
  const listeners = new Set<(s: CountdownState | null) => void>();
  let timer: unknown = null;
  let deadline = 0;
  let active = false;
  let cancelled = false;
  let generation = 0;

  const emit = (s: CountdownState | null): void => {
    for (const cb of [...listeners]) cb(s);
  };
  const clear = (): void => {
    if (timer !== null) ctx.clearTimer(timer);
    timer = null;
  };
  const reset = (): void => {
    clear();
    active = false;
    cancelled = false;
    generation++;
  };

  const accept = async (gen: number, attempt: number): Promise<void> => {
    const http = ctx.http();
    if (!http) {
      ctx.log.add({
        module: MODULE,
        level: 'warn',
        message: 'İstemci bağlı değil, kabul edilemedi.',
      });
      return;
    }
    try {
      const res = await http.request('POST', ACCEPT_PATH);
      if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
      ctx.log.add({ module: MODULE, level: 'info', message: 'Maç otomatik kabul edildi.' });
    } catch (error) {
      if (attempt < MAX_RETRIES && gen === generation && active) {
        timer = ctx.setTimer(() => void accept(gen, attempt + 1), RETRY_MS);
      } else {
        ctx.log.add({
          module: MODULE,
          level: 'error',
          message: `Kabul isteği başarısız: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
  };

  const tick = (gen: number): void => {
    if (gen !== generation || !active || cancelled) return;
    const remaining = deadline - ctx.now();
    if (remaining <= 0) {
      timer = null;
      emit({ remainingMs: 0, cancelled: false });
      void accept(gen, 0);
      return;
    }
    emit({ remainingMs: remaining, cancelled: false });
    timer = ctx.setTimer(() => tick(gen), Math.min(TICK_MS, remaining));
  };

  const begin = (): void => {
    reset();
    const { enabled, delaySec } = ctx.settings().autoAccept;
    if (!enabled) return;
    const mode = ctx.mode();
    if (mode === 'custom' || mode === 'unknown') return;
    active = true;
    deadline = ctx.now() + delaySec * 1000;
    const gen = generation;
    emit({ remainingMs: delaySec * 1000, cancelled: false });
    timer = ctx.setTimer(() => tick(gen), Math.min(TICK_MS, delaySec * 1000));
  };

  const offPhase = ctx.onPhase(({ from, to }) => {
    if (to === 'ReadyCheck' && from !== 'ReadyCheck') begin();
    else if (from === 'ReadyCheck' && to !== 'ReadyCheck') {
      const wasActive = active;
      reset();
      if (wasActive) emit(null);
    }
  });

  return {
    stop() {
      offPhase();
      reset();
      listeners.clear();
    },
    cancelCurrent() {
      if (!active || cancelled) return;
      cancelled = true;
      clear();
      emit({ remainingMs: Math.max(0, deadline - ctx.now()), cancelled: true });
    },
    onCountdown(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

export interface AutoAcceptModule extends ModuleManifest {
  /** Set while the module is started; null otherwise. UI uses it for cancelCurrent/onCountdown. */
  api: AutoAcceptApi | null;
}

export const autoAcceptModule: AutoAcceptModule = {
  id: MODULE,
  title: 'Otomatik Kabul',
  api: null,
  start(ctx) {
    const api = createAutoAccept(ctx);
    autoAcceptModule.api = api;
    return () => {
      api.stop();
      if (autoAcceptModule.api === api) autoAcceptModule.api = null;
    };
  },
};
