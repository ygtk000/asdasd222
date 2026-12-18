import type { DeepPartial } from '../../shared/ipc';
import { validateSettingsPatch } from '../../shared/ipc';
import type { AppSnapshot } from '../../shared/state';
import type { ConnectionManager } from '../core/connection';
import type { Engine } from '../engine';
import type { AutoAcceptApi, CountdownState } from '../modules/auto-accept';
import { validateTemplate } from '../modules/runes/templates';
import type { TimerId } from '../shared/module';
import {
  defaultSettings,
  type AppSettings,
  type Role,
  type RuneTemplate,
} from '../storage/settings';
import { createLcuQuery, type LcuQueryResult } from './lcuQuery';

const MIN_EMIT_INTERVAL_MS = 100; // => at most 10 snapshots per second
const CORRUPT_WARNING = 'Ayar dosyası okunamadı, varsayılanlar kullanıldı';
const STYLES_PATH = '/lol-perks/v1/styles';

/** Mutable settings holder: the engine reads `get()` on every use, so changes apply without restart. */
export interface SettingsHolder {
  get(): AppSettings;
  set(next: AppSettings): void;
}

export function createSettingsHolder(initial: AppSettings = defaultSettings): SettingsHolder {
  let current = structuredClone(initial);
  return {
    get: () => current,
    set(next) {
      current = next;
    },
  };
}

export interface AppServiceDeps {
  engine: Engine;
  store: { load(): Promise<AppSettings>; save(s: AppSettings): Promise<void> };
  connection: ConnectionManager;
  /** Same holder whose `get` was given to createEngine as `settings`. */
  settings: SettingsHolder;
  autoAccept: () => AutoAcceptApi | null;
  version: string;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => TimerId;
  clearTimer?: (id: TimerId) => void;
}

export interface AppService {
  init(): Promise<void>;
  snapshot(): AppSnapshot;
  onSnapshot(cb: (s: AppSnapshot) => void): () => void;
  setSettings(patch: DeepPartial<AppSettings>): Promise<void>;
  stopSelection(): void;
  stopLobby(): void;
  setAction(a: 'pick' | 'ban' | 'runes', on: boolean): void;
  cancelAccept(): void;
  queryLcu(path: unknown): Promise<LcuQueryResult>;
  saveRuneTemplate(t: RuneTemplate): Promise<{ ok: true } | { ok: false; errors: string[] }>;
  deleteRuneTemplate(key: { championId: number; role?: Role }): Promise<void>;
  completeOnboarding(): Promise<void>;
  /** Stops listening to the engine and cancels any pending emit. Does not stop the engine. */
  dispose(): void;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Objects merge recursively; arrays and primitives replace. `undefined` patch values are skipped. */
function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch))
    return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    out[k] = k in base ? deepMerge(base[k], v) : v;
  }
  return out as T;
}

const sameKey = (a: { championId: number; role?: Role }, b: { championId: number; role?: Role }) =>
  a.championId === b.championId && a.role === b.role;

export function createAppService(deps: AppServiceDeps): AppService {
  const { engine, store, connection, settings } = deps;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as NodeJS.Timeout));
  const queryLcu = createLcuQuery(() => connection.http());

  const warnings: string[] = [];
  const listeners = new Set<(s: AppSnapshot) => void>();
  let countdown: CountdownState | null = null;
  let boundApi: AutoAcceptApi | null = null;
  let unbindCountdown: (() => void) | null = null;

  // --- coalesced emission -------------------------------------------------
  let lastEmit = Number.NEGATIVE_INFINITY;
  let pending: TimerId | null = null;

  const snapshot = (): AppSnapshot => {
    bindCountdown();
    const c = engine.controls;
    return {
      connection: connection.state(),
      phase: engine.phase(),
      mode: engine.mode(),
      controls: {
        stopped: c.isStopped(),
        selectionStopped: c.isSelectionStopped(),
        lobbyStopped: c.isLobbyStopped(),
        actions: {
          pick: c.actionEnabled('pick'),
          ban: c.actionEnabled('ban'),
          runes: c.actionEnabled('runes'),
        },
        manual: { pick: c.isManual('pick'), ban: c.isManual('ban') },
      },
      settings: settings.get(),
      log: [...engine.log.list()],
      warnings: [...warnings],
      countdown,
      version: deps.version,
    };
  };

  const emit = (): void => {
    if (listeners.size === 0) return;
    lastEmit = now();
    const snap = snapshot();
    for (const cb of [...listeners]) {
      try {
        cb(snap);
      } catch {
        // one broken listener must not affect the others
      }
    }
  };

  const changed = (): void => {
    if (pending !== null) return; // a trailing emit is already scheduled and will carry this change
    const wait = MIN_EMIT_INTERVAL_MS - (now() - lastEmit);
    if (wait <= 0) {
      emit();
      return;
    }
    pending = setTimer(() => {
      pending = null;
      emit();
    }, wait);
  };

  // The auto-accept API only exists while the engine runs, so (re)bind lazily.
  function bindCountdown(): void {
    const api = deps.autoAccept();
    if (api === boundApi) return;
    unbindCountdown?.();
    unbindCountdown = null;
    boundApi = api;
    countdown = null;
    if (api) {
      unbindCountdown = api.onCountdown((s) => {
        countdown = s;
        changed();
      });
    }
  }

  const offs = [
    engine.onChange(() => {
      bindCountdown();
      changed();
    }),
    engine.controls.onChange(changed),
    engine.log.onAdd(changed),
  ];

  // --- settings -----------------------------------------------------------
  let queue: Promise<unknown> = Promise.resolve();
  /** Serializes read-modify-write so concurrent updates never overwrite each other. */
  const update = (fn: (cur: AppSettings) => AppSettings): Promise<void> => {
    const run = queue.then(async () => {
      const next = fn(settings.get());
      await store.save(next); // persist first: a failed write leaves the live settings untouched
      settings.set(next);
      changed();
    });
    queue = run.catch(() => undefined);
    return run;
  };

  const templatesAfter = (cur: AppSettings, templates: RuneTemplate[]): AppSettings => ({
    ...cur,
    runes: { ...cur.runes, templates },
  });

  return {
    async init() {
      try {
        settings.set(deepMerge(structuredClone(defaultSettings), await store.load()));
      } catch {
        settings.set(structuredClone(defaultSettings));
        warnings.push(CORRUPT_WARNING);
      }
      bindCountdown();
      engine.start();
    },
    snapshot,
    onSnapshot(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    setSettings(patch) {
      const v = validateSettingsPatch(patch);
      if (!v.ok) return Promise.reject(new Error(`Geçersiz ayar: ${v.reason}`));
      return update((cur) => deepMerge(cur, v.patch));
    },
    stopSelection: () => engine.controls.stopSelection(),
    stopLobby: () => engine.controls.stopLobby(),
    setAction: (a, on) => engine.controls.setActionEnabled(a, on),
    cancelAccept() {
      deps.autoAccept()?.cancelCurrent();
    },
    queryLcu,
    async saveRuneTemplate(t) {
      const shape = validateSettingsPatch({ runes: { templates: [t] } });
      if (!shape.ok) return { ok: false, errors: [shape.reason] };
      const styles = await queryLcu(STYLES_PATH);
      if (!styles.ok)
        return { ok: false, errors: ['İstemciye bağlı değilken rün şablonu doğrulanamaz'] };
      const verdict = validateTemplate(t, styles.data);
      if (!verdict.ok) return { ok: false, errors: [verdict.reason] };
      await update((cur) =>
        templatesAfter(cur, [...cur.runes.templates.filter((x) => !sameKey(x, t)), t]),
      );
      return { ok: true };
    },
    deleteRuneTemplate(key) {
      return update((cur) =>
        templatesAfter(
          cur,
          cur.runes.templates.filter((x) => !sameKey(x, key)),
        ),
      );
    },
    dispose() {
      for (const off of offs) off();
      unbindCountdown?.();
      unbindCountdown = null;
      if (pending !== null) clearTimer(pending);
      pending = null;
      listeners.clear();
    },
    completeOnboarding: () => update((cur) => ({ ...cur, onboardingDone: true })),
  };
}
