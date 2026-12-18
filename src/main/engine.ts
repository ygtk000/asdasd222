import { createActivityLog, type ActivityLog } from './core/activityLog';
import type { ConnectionManager } from './core/connection';
import { createControls } from './core/controls';
import { TypedEmitter, type PhaseChange } from './core/events';
import { classifyGameMode, type ModeClass } from './core/gameMode';
import type { LcuEvent, LcuHttp } from './core/lcu/types';
import { createPhaseTracker, type GamePhase } from './core/phase';
import { autoAcceptModule } from './modules/auto-accept';
import { championSelectModule } from './modules/champ-select';
import { runesModule } from './modules/runes';
import type { Controls, EngineContext, ModuleManifest, TimerId } from './shared/module';
import type { AppSettings } from './storage/settings';

const PHASE_URI = '/lol-gameflow/v1/gameflow-phase';
const GAMEFLOW_SESSION_URI = '/lol-gameflow/v1/session';
const MODULE = 'motor';

export interface EngineDeps {
  connection: ConnectionManager;
  settings: () => AppSettings;
  /** Optional shared log (e.g. also used by the ConnectionManager). */
  log?: ActivityLog;
  modules?: ModuleManifest[];
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => TimerId;
  clearTimer?: (id: TimerId) => void;
}

export interface Engine {
  start(): void;
  stop(): void;
  controls: Controls;
  log: ActivityLog;
  phase(): GamePhase;
  mode(): ModeClass | 'unknown';
  onChange(cb: () => void): () => void;
}

export function createEngine(deps: EngineDeps): Engine {
  const { connection } = deps;
  const modules = deps.modules ?? [autoAcceptModule, championSelectModule, runesModule];
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as NodeJS.Timeout));

  const log = deps.log ?? createActivityLog();
  const emitter = new TypedEmitter<{ phase: PhaseChange }>((error) =>
    log.add({
      module: MODULE,
      level: 'error',
      message: `Dinleyici hatası: ${error instanceof Error ? error.message : String(error)}`,
    }),
  );
  const tracker = createPhaseTracker(emitter);
  const controls = createControls();
  const changeListeners = new Set<() => void>();
  const notify = (): void => {
    for (const cb of [...changeListeners]) {
      try {
        cb();
      } catch {
        // a broken UI listener must not break the engine
      }
    }
  };

  // Controls first, so modules see reset controls when they receive the same phase change.
  emitter.on('phase', (c) => controls.handlePhase(c));
  emitter.on('phase', notify);

  let mode: ModeClass | 'unknown' = 'unknown';
  const setMode = (m: ModeClass | 'unknown'): void => {
    if (m === mode) return;
    mode = m;
    notify();
  };

  const http = (): LcuHttp | null =>
    tracker.current() === 'InProgress' ? null : connection.http();

  const ctx: EngineContext = {
    http,
    log,
    settings: deps.settings,
    now,
    setTimer,
    clearTimer,
    onPhase: (cb) => emitter.on('phase', cb),
    onEvent(uri, cb) {
      const matches =
        typeof uri === 'string' ? (u: string) => u === uri : (u: string) => uri.test(u);
      return connection.onEvent((e) => {
        if (matches(e.uri)) cb(e);
      });
    },
    mode: () => mode,
    controls,
  };

  let phaseEvents = 0; // bumped by live phase events; lets a slow initial sync yield to them
  let generation = 0; // bumped on disconnect; voids an in-flight sync

  const onEvent = (e: LcuEvent): void => {
    if (e.uri === PHASE_URI) {
      if (e.eventType === 'Delete') return;
      phaseEvents++;
      tracker.handleGameflowPhase(e.data);
    } else if (e.uri === GAMEFLOW_SESSION_URI) {
      setMode(e.eventType === 'Delete' ? 'unknown' : classifyGameMode(e.data));
    }
  };

  const sync = async (): Promise<void> => {
    const gen = generation;
    const seen = phaseEvents;
    const client = connection.http();
    if (!client) return;
    try {
      const phaseRes = await client.get(PHASE_URI);
      const sessionRes = await client.get(GAMEFLOW_SESSION_URI);
      if (gen !== generation) return;
      // Mode first, so modules entering ChampSelect below already see the right mode.
      setMode(sessionRes.status === 200 ? classifyGameMode(sessionRes.body) : 'unknown');
      if (phaseRes.status === 200 && seen === phaseEvents)
        tracker.handleGameflowPhase(phaseRes.body);
    } catch (error) {
      log.add({
        module: MODULE,
        level: 'warn',
        message: `Başlangıç senkronu başarısız: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };

  const onState = (s: string): void => {
    if (s === 'disconnected') {
      generation++;
      setMode('unknown');
      tracker.handleGameflowPhase('None'); // emits, so controls and module timers reset
    }
    notify();
  };

  let teardown: (() => void)[] = [];
  let running = false;

  return {
    controls,
    log,
    phase: () => tracker.current(),
    mode: () => mode,
    onChange(cb) {
      changeListeners.add(cb);
      return () => {
        changeListeners.delete(cb);
      };
    },
    start() {
      if (running) return;
      running = true;
      // Engine handlers go first: mode and phase are current before modules see an event.
      teardown.push(connection.onEvent(onEvent));
      teardown.push(connection.onConnected(() => void sync()));
      teardown.push(connection.onState(onState));
      for (const m of modules) {
        try {
          teardown.push(m.start(ctx));
        } catch (error) {
          log.add({
            module: m.id,
            level: 'error',
            message: `Modül başlatılamadı: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }
      connection.start();
    },
    stop() {
      if (!running) return;
      running = false;
      for (const off of teardown.reverse()) off();
      teardown = [];
      connection.stop();
    },
  };
}
