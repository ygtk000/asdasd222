import { describe, expect, it, vi } from 'vitest';
import { createActivityLog } from '../core/activityLog';
import type { ConnectionManager, ConnectionState } from '../core/connection';
import { createControls } from '../core/controls';
import type { LcuHttp } from '../core/lcu/types';
import type { Engine } from '../engine';
import type { AutoAcceptApi, CountdownState } from '../modules/auto-accept';
import { defaultSettings, type AppSettings, type RuneTemplate } from '../storage/settings';
import { createAppService, createSettingsHolder } from './appService';

const STYLES = [
  {
    id: 8000,
    slots: [
      { type: 'kKeyStone', perks: [8005] },
      { type: 'kMixedRegularSplashable', perks: [9111] },
      { type: 'kMixedRegularSplashable', perks: [9104] },
      { type: 'kMixedRegularSplashable', perks: [8014] },
      { type: 'kStatMod', perks: [5008] },
      { type: 'kStatMod', perks: [5008] },
      { type: 'kStatMod', perks: [5001] },
    ],
  },
  {
    id: 8100,
    slots: [
      { type: 'kKeyStone', perks: [8112] },
      { type: 'kMixedRegularSplashable', perks: [8126] },
      { type: 'kMixedRegularSplashable', perks: [8139] },
      { type: 'kMixedRegularSplashable', perks: [8135] },
    ],
  },
];

const tpl = (over: Partial<RuneTemplate> = {}): RuneTemplate => ({
  championId: 1,
  role: 'TOP',
  name: 't',
  primaryStyleId: 8000,
  subStyleId: 8100,
  perkIds: [8005, 9111, 9104, 8014, 8126, 8139, 5008, 5008, 5001],
  ...over,
});

function setup(opts: { stored?: AppSettings | Error; styles?: unknown; connected?: boolean } = {}) {
  let t = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock = {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    advance(ms: number) {
      t += ms;
      for (const [id, tm] of [...timers]) {
        if (tm.at <= t) {
          timers.delete(id);
          tm.fn();
        }
      }
    },
  };
  const controls = createControls();
  const log = createActivityLog();
  const changeCbs = new Set<() => void>();
  const engine: Engine & { fire(): void; started: number } = {
    start() {
      engine.started++;
    },
    stop: vi.fn(),
    controls,
    log,
    phase: () => 'Lobby',
    mode: () => 'custom',
    onChange(cb) {
      changeCbs.add(cb);
      return () => changeCbs.delete(cb);
    },
    fire: () => changeCbs.forEach((cb) => cb()),
    started: 0,
  };
  const state: ConnectionState = opts.connected === false ? 'disconnected' : 'connected';
  const http: LcuHttp = {
    get: async () => ({ status: 200, body: opts.styles ?? STYLES }),
    request: vi.fn(),
  } as unknown as LcuHttp;
  const connection = {
    state: () => state,
    onState: () => () => undefined,
    http: () => (state === 'connected' ? http : null),
  } as unknown as ConnectionManager;
  const store = {
    load: vi.fn(async () => {
      if (opts.stored instanceof Error) throw opts.stored;
      return opts.stored ?? structuredClone(defaultSettings);
    }),
    save: vi.fn<(s: AppSettings) => Promise<void>>(async () => undefined),
  };
  const cdCbs = new Set<(s: CountdownState | null) => void>();
  const accept: AutoAcceptApi = {
    stop: vi.fn(),
    cancelCurrent: vi.fn(),
    onCountdown(cb) {
      cdCbs.add(cb);
      return () => cdCbs.delete(cb);
    },
  };
  const settings = createSettingsHolder();
  const service = createAppService({
    engine,
    store,
    connection,
    settings,
    autoAccept: () => accept,
    version: '1.2.3',
    ...clock,
  });
  return { service, engine, store, settings, controls, log, clock, accept, cdCbs };
}

describe('createAppService', () => {
  it('init loads settings, starts the engine and exposes a snapshot', async () => {
    const s = setup();
    await s.service.init();
    const snap = s.service.snapshot();
    expect(s.engine.started).toBe(1);
    expect(snap.settings).toEqual(defaultSettings);
    expect(snap.version).toBe('1.2.3');
    expect(snap.connection).toBe('connected');
    expect(snap.phase).toBe('Lobby');
    expect(snap.mode).toBe('custom');
    expect(snap.warnings).toEqual([]);
    expect(snap.controls.actions).toEqual({ pick: true, ban: true, runes: true });
    expect(snap.countdown).toBeNull();
  });

  it('falls back to defaults with a warning when the store is corrupt', async () => {
    const s = setup({ stored: new Error('bad json') });
    await s.service.init();
    expect(s.service.snapshot().settings).toEqual(defaultSettings);
    expect(s.service.snapshot().warnings).toContain(
      'Ayar dosyası okunamadı, varsayılanlar kullanıldı',
    );
  });

  it('merges missing fields of an older file with defaults', async () => {
    const old: Partial<AppSettings> = structuredClone(defaultSettings);
    delete old.general;
    const s = setup({ stored: { ...old, onboardingDone: true } as unknown as AppSettings });
    await s.service.init();
    expect(s.service.snapshot().settings.general.launchAtLogin).toBe(false);
    expect(s.service.snapshot().settings.onboardingDone).toBe(true);
  });

  it('setSettings deep-merges, persists, and is visible to the engine getter at once', async () => {
    const s = setup();
    await s.service.init();
    await s.service.setSettings({ autoAccept: { enabled: true }, pick: { general: [5, 6] } });
    const seen = s.settings.get();
    expect(seen.autoAccept).toEqual({ enabled: true, delaySec: 2 });
    expect(seen.pick.general).toEqual([5, 6]);
    expect(seen.pick.lockSecondsBefore).toBe(10);
    expect(s.store.save).toHaveBeenCalledTimes(1);
    expect(s.store.save).toHaveBeenCalledWith(seen);
    expect(s.service.snapshot().settings).toEqual(seen);
  });

  it('rejects an invalid patch and does not write', async () => {
    const s = setup();
    await s.service.init();
    await expect(s.service.setSettings({ autoAccept: { delaySec: 99 } })).rejects.toThrow();
    await expect(s.service.setSettings({ evil: 1 } as never)).rejects.toThrow();
    expect(s.store.save).not.toHaveBeenCalled();
    expect(s.settings.get().autoAccept.delaySec).toBe(2);
  });

  it('keeps previous settings when saving fails', async () => {
    const s = setup();
    await s.service.init();
    s.store.save.mockRejectedValueOnce(new Error('disk'));
    await expect(s.service.setSettings({ autoAccept: { enabled: true } })).rejects.toThrow();
    expect(s.settings.get().autoAccept.enabled).toBe(false);
  });

  it('forwards controls and cancelAccept', async () => {
    const s = setup();
    await s.service.init();
    s.service.stopSelection();
    s.service.stopLobby();
    s.service.setAction('ban', false);
    s.service.cancelAccept();
    const c = s.service.snapshot().controls;
    expect(c.selectionStopped).toBe(true);
    expect(c.lobbyStopped).toBe(true);
    expect(c.stopped).toBe(true);
    expect(c.actions.ban).toBe(false);
    expect(s.accept.cancelCurrent).toHaveBeenCalledTimes(1);
  });

  it('reflects countdown in the snapshot', async () => {
    const s = setup();
    await s.service.init();
    s.engine.fire();
    s.cdCbs.forEach((cb) => cb({ remainingMs: 1500, cancelled: false }));
    expect(s.service.snapshot().countdown).toEqual({ remainingMs: 1500, cancelled: false });
    s.cdCbs.forEach((cb) => cb(null));
    expect(s.service.snapshot().countdown).toBeNull();
  });

  describe('snapshot emission', () => {
    it('emits promptly, then coalesces bursts into one trailing emit (<=10/s)', async () => {
      const s = setup();
      await s.service.init();
      const cb = vi.fn();
      s.service.onSnapshot(cb);
      for (let i = 0; i < 20; i++) s.engine.fire();
      expect(cb).toHaveBeenCalledTimes(1);
      s.clock.advance(100);
      expect(cb).toHaveBeenCalledTimes(2);
      s.clock.advance(1000);
      expect(cb).toHaveBeenCalledTimes(2);
    });

    it('emits promptly again after a quiet period and reacts to controls, log and countdown', async () => {
      const s = setup();
      await s.service.init();
      const cb = vi.fn();
      const off = s.service.onSnapshot(cb);
      s.controls.stopSelection();
      expect(cb).toHaveBeenCalledTimes(1);
      s.clock.advance(500);
      s.log.add({ module: 'x', level: 'info', message: 'm' });
      expect(cb).toHaveBeenCalledTimes(2);
      s.clock.advance(500);
      s.engine.fire();
      s.cdCbs.forEach((c) => c({ remainingMs: 1, cancelled: false }));
      expect(cb).toHaveBeenCalledTimes(3);
      off();
      s.clock.advance(1000);
      s.engine.fire();
      expect(cb).toHaveBeenCalledTimes(3);
    });

    it('a failing listener does not break others', async () => {
      const s = setup();
      await s.service.init();
      const good = vi.fn();
      s.service.onSnapshot(() => {
        throw new Error('x');
      });
      s.service.onSnapshot(good);
      s.engine.fire();
      expect(good).toHaveBeenCalled();
    });
  });

  it('queryLcu is whitelisted', async () => {
    const s = setup();
    await s.service.init();
    expect(await s.service.queryLcu('/lol-perks/v1/styles')).toEqual({ ok: true, data: STYLES });
    expect(await s.service.queryLcu('/lol-perks/v1/perks')).toEqual({ ok: true, data: STYLES });
    expect(await s.service.queryLcu('/lol-summoner/v1/current-summoner')).toEqual({ ok: false });
  });

  describe('rune templates', () => {
    it('saves a valid template', async () => {
      const s = setup();
      await s.service.init();
      expect(await s.service.saveRuneTemplate(tpl())).toEqual({ ok: true });
      expect(s.settings.get().runes.templates).toEqual([tpl()]);
      expect(s.store.save).toHaveBeenCalledTimes(1);
    });

    it('rejects an invalid template without writing', async () => {
      const s = setup();
      await s.service.init();
      const r = await s.service.saveRuneTemplate(tpl({ perkIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] }));
      expect(r.ok).toBe(false);
      expect(r.ok === false && r.errors.length).toBeGreaterThan(0);
      expect(s.store.save).not.toHaveBeenCalled();
    });

    it('rejects when styles are unavailable', async () => {
      const s = setup({ connected: false });
      await s.service.init();
      expect(await s.service.saveRuneTemplate(tpl())).toEqual({
        ok: false,
        errors: ['İstemciye bağlı değilken rün şablonu doğrulanamaz'],
      });
      expect(s.store.save).not.toHaveBeenCalled();
    });

    it('replaces a template with the same championId+role, keeps others', async () => {
      const s = setup();
      await s.service.init();
      await s.service.saveRuneTemplate(tpl());
      await s.service.saveRuneTemplate(tpl({ role: 'MIDDLE' }));
      await s.service.saveRuneTemplate(tpl({ name: 'yeni' }));
      const list = s.settings.get().runes.templates;
      expect(list).toHaveLength(2);
      expect(list.find((x) => x.role === 'TOP')?.name).toBe('yeni');
    });

    it('deleteRuneTemplate removes only the matching key and persists', async () => {
      const s = setup();
      await s.service.init();
      await s.service.saveRuneTemplate(tpl());
      await s.service.saveRuneTemplate(tpl({ role: undefined }));
      s.store.save.mockClear();
      await s.service.deleteRuneTemplate({ championId: 1, role: 'TOP' });
      const list = s.settings.get().runes.templates;
      expect(list).toHaveLength(1);
      expect(list[0]!.role).toBeUndefined();
      expect(s.store.save).toHaveBeenCalledTimes(1);
    });
  });

  it('completeOnboarding sets onboardingDone and persists', async () => {
    const s = setup();
    await s.service.init();
    await s.service.completeOnboarding();
    expect(s.settings.get().onboardingDone).toBe(true);
    expect(s.store.save).toHaveBeenCalledTimes(1);
  });
});
