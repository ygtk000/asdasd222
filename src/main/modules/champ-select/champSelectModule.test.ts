/* eslint-disable @typescript-eslint/no-explicit-any -- test mutates untyped recorded JSON */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActivityLog } from '../../core/activityLog';
import { createControls } from '../../core/controls';
import type { PhaseChange } from '../../core/events';
import type { ModeClass } from '../../core/gameMode';
import type { LcuEvent } from '../../core/lcu/types';
import type { EngineContext } from '../../shared/module';
import { defaultSettings, type AppSettings } from '../../storage/settings';
import { championSelectModule } from './index';

const PICKS = '/lol-champ-select/v1/pickable-champion-ids';
const BANS = '/lol-champ-select/v1/bannable-champion-ids';
const SESSION = '/lol-champ-select/v1/session';

function fixtureSession(): any {
  const url = new URL('../../core/testing/fixtures/practice-champ-select.jsonl', import.meta.url);
  const row = readFileSync(url, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .find(
      (r) =>
        r.uri === SESSION &&
        Array.isArray(r.data?.actions) &&
        r.data.timer.adjustedTimeLeftInPhase === 90000,
    );
  return structuredClone(row.data);
}

interface Act {
  championId?: number;
  inProgress?: boolean;
  completed?: boolean;
}
interface Opts {
  phase?: string;
  timeLeftMs?: number;
  pick?: Act;
  /** Present => session has a ban phase. */
  ban?: Act;
  position?: string;
  intents?: number[];
  teamBans?: number[];
  enemyBans?: number[];
}

function session(o: Opts = {}): any {
  const s = fixtureSession();
  s.timer.phase = o.phase ?? 'BAN_PICK';
  s.timer.adjustedTimeLeftInPhase = o.timeLeftMs ?? 90000;
  const template = s.actions[0][0];
  const action = (id: number, type: string, a: Act) => ({
    ...template,
    id,
    type,
    championId: a.championId ?? 0,
    isInProgress: a.inProgress ?? true,
    completed: a.completed ?? false,
  });
  s.actions = [];
  if (o.ban) s.actions.push([action(10, 'ban', o.ban)]);
  s.actions.push([action(20, 'pick', o.pick ?? {})]);
  s.myTeam[0].assignedPosition = o.position ?? '';
  s.myTeam[0].championPickIntent = o.pick?.championId ?? 0;
  const mate = { ...s.myTeam[0], cellId: 1, championId: 0, championPickIntent: 0 };
  const intents = o.intents ?? [];
  s.myTeam = [
    s.myTeam[0],
    ...intents.map((id, i) => ({ ...mate, cellId: 1 + i, championPickIntent: id })),
  ];
  s.bans = { myTeamBans: o.teamBans ?? [], theirTeamBans: o.enemyBans ?? [], numBans: 0 };
  return s;
}

function setup(
  opts: {
    mode?: ModeClass | 'unknown';
    pick?: Partial<AppSettings['pick']>;
    ban?: Partial<AppSettings['ban']>;
    pickable?: number[];
    bannable?: number[];
    getSession?: unknown;
  } = {},
) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const gets: string[] = [];
  const responses: Record<string, (n: number) => { status: number; body: unknown } | 'throw'> = {};
  const counts: Record<string, number> = {};
  const settings: AppSettings = {
    ...defaultSettings,
    pick: { ...defaultSettings.pick, enabled: true, general: [39, 1], ...opts.pick },
    ban: { ...defaultSettings.ban, enabled: true, general: [3, 4], ...opts.ban },
  };
  const state = { mode: opts.mode ?? 'summoners-rift' };
  const lists = { pickable: opts.pickable ?? [39, 1, 22], bannable: opts.bannable ?? [3, 4, 5] };
  // A tiny fake client: it holds the "server" session and (unless told not to) applies
  // accepted hovers / locks to it, so the module can verify them by re-reading.
  const server: { session: any } = { session: structuredClone(opts.getSession ?? null) };
  const reflect: {
    hover: boolean;
    lock: boolean | ((method: string, path: string, body: any) => boolean);
  } = { hover: true, lock: true };
  const apply = (method: string, path: string, body: any) => {
    const m = /\/actions\/(\d+)(\/complete)?$/.exec(path);
    const s = server.session;
    if (!m || !s) return;
    const id = Number(m[1]);
    const act = s.actions.flat().find((a: any) => a.id === id);
    if (!act) return;
    const isLock = m[2] !== undefined || body?.completed === true;
    const lockOk =
      typeof reflect.lock === 'function' ? reflect.lock(method, path, body) : reflect.lock;
    if (isLock ? !lockOk : !reflect.hover) return;
    if (body?.championId !== undefined) act.championId = body.championId;
    if (!isLock && act.type === 'pick') {
      const me = s.myTeam.find((x: any) => x.cellId === s.localPlayerCellId);
      if (me) me.championPickIntent = body.championId;
    }
    if (isLock) {
      act.completed = true;
      act.isInProgress = false;
    }
  };
  const http = {
    get: vi.fn(async (path: string) => {
      gets.push(path);
      if (path === PICKS) return { status: 200, body: lists.pickable };
      if (path === BANS) return { status: 200, body: lists.bannable };
      if (path === SESSION) return { status: 200, body: structuredClone(server.session) };
      return { status: 404, body: null };
    }),
    request: vi.fn(async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body });
      const key = `${method} ${path}`;
      counts[key] = (counts[key] ?? 0) + 1;
      const r = responses[key]?.(counts[key]);
      if (r === 'throw') throw new Error('boom');
      const res = r ?? { status: 204, body: null };
      if (res.status >= 200 && res.status < 300) apply(method, path, body);
      return res;
    }),
  };
  const phaseCbs = new Set<(p: PhaseChange) => void>();
  const eventCbs: { uri: string | RegExp; cb: (e: LcuEvent) => void }[] = [];
  const controls = createControls();
  const log = createActivityLog();
  const ctx: EngineContext = {
    http: () => http as never,
    log,
    settings: () => settings,
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    onPhase: (cb) => {
      phaseCbs.add(cb);
      return () => phaseCbs.delete(cb);
    },
    onEvent: (uri, cb) => {
      const e = { uri, cb };
      eventCbs.push(e);
      return () => void eventCbs.splice(eventCbs.indexOf(e), 1);
    },
    mode: () => state.mode,
    controls,
  };
  const stop = championSelectModule.start(ctx);
  const phase = async (from: string, to: string) => {
    controls.handlePhase({ from, to });
    phaseCbs.forEach((cb) => cb({ from, to }));
    await vi.advanceTimersByTimeAsync(0);
  };
  const emit = async (data: unknown, eventType: LcuEvent['eventType'] = 'Update') => {
    if (eventType !== 'Delete') server.session = structuredClone(data);
    for (const e of eventCbs) {
      if (typeof e.uri === 'string' ? e.uri === SESSION : e.uri.test(SESSION)) {
        e.cb({ uri: SESSION, eventType, data });
      }
    }
    await vi.advanceTimersByTimeAsync(0);
  };
  const patches = () => calls.filter((c) => c.method === 'PATCH');
  const completes = () => calls.filter((c) => c.path.endsWith('/complete'));
  return {
    calls,
    gets,
    responses,
    settings,
    state,
    lists,
    reflect,
    server,
    controls,
    log,
    phase,
    emit,
    patches,
    completes,
    stop,
  };
}

describe('champion select module', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hovers the first choice, then locks at timeLeft - 10s', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    expect(t.patches()).toEqual([
      {
        method: 'PATCH',
        path: '/lol-champ-select/v1/session/actions/20',
        body: { championId: 39 },
      },
    ]);
    await vi.advanceTimersByTimeAsync(79_900);
    expect(t.completes()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(t.completes()).toEqual([
      { method: 'POST', path: '/lol-champ-select/v1/session/actions/20/complete', body: undefined },
    ]);
    expect(t.patches()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.completes()).toHaveLength(1);
  });

  it('does not re-PATCH when the hover is already the target', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ pick: { championId: 39 } }));
    await vi.advanceTimersByTimeAsync(80_000);
    expect(t.patches()).toHaveLength(0);
    expect(t.completes()).toHaveLength(1);
  });

  it('does not send the same hover twice across repeated events', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await t.emit(session());
    await t.emit(session({ pick: { championId: 39 } }));
    expect(t.patches()).toHaveLength(1);
  });

  it('hovers before the action is in progress but does not lock', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ pick: { inProgress: false } }));
    expect(t.patches()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(0);
  });

  it('manual change silences the pick entirely', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ pick: { championId: 22 } }));
    expect(t.controls.isManual('pick')).toBe(true);
    await vi.advanceTimersByTimeAsync(100_000);
    await t.emit(session({ pick: { championId: 22 } }));
    expect(t.calls).toHaveLength(0);
  });

  it('manual change after our hover stops the lock; ban keeps running', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ ban: {}, pick: { inProgress: false } }));
    expect(t.patches().map((p) => p.body)).toEqual([{ championId: 39 }, { championId: 3 }]);
    await t.emit(session({ ban: {}, pick: { championId: 22, inProgress: false } }));
    expect(t.controls.isManual('pick')).toBe(true);
    expect(t.controls.isManual('ban')).toBe(false);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes().map((c) => c.path)).toEqual([
      '/lol-champ-select/v1/session/actions/10/complete',
    ]);
  });

  it('rebuilds the single lock timer when a later event changes the time', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ timeLeftMs: 90_000 }));
    await vi.advanceTimersByTimeAsync(30_000);
    await t.emit(session({ pick: { championId: 39 }, timeLeftMs: 20_000 }));
    await vi.advanceTimersByTimeAsync(9_900);
    expect(t.completes()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(t.completes()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(1);
  });

  it('a lengthened phase moves the lock later', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ timeLeftMs: 20_000 }));
    await t.emit(session({ pick: { championId: 39 }, timeLeftMs: 60_000 }));
    await vi.advanceTimersByTimeAsync(11_000);
    expect(t.completes()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(t.completes()).toHaveLength(1);
  });

  it('retries a failing complete at most twice', async () => {
    const t = setup();
    t.responses[`POST /lol-champ-select/v1/session/actions/20/complete`] = () => ({
      status: 500,
      body: null,
    });
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await vi.advanceTimersByTimeAsync(90_000);
    expect(t.completes().filter((c) => c.body === undefined)).toHaveLength(3);
    expect(t.log.list().some((e) => e.level === 'error')).toBe(true);
  });

  it('a throwing then succeeding complete stops retrying', async () => {
    const t = setup();
    t.responses[`POST /lol-champ-select/v1/session/actions/20/complete`] = (n) =>
      n === 1 ? 'throw' : { status: 204, body: null };
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await vi.advanceTimersByTimeAsync(90_000);
    expect(t.completes()).toHaveLength(2);
  });

  it('does not retry when the remaining time is too short', async () => {
    const t = setup();
    t.responses[`POST /lol-champ-select/v1/session/actions/20/complete`] = () => ({
      status: 500,
      body: null,
    });
    await t.phase('Lobby', 'ChampSelect');
    // 1s left: lock fires at 0.5s (half), a 0.5s retry would land on the deadline.
    await t.emit(session({ timeLeftMs: 1_000 }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.completes()).toHaveLength(1);
  });

  it('does nothing in custom mode', async () => {
    const t = setup({ mode: 'custom' });
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ ban: {} }));
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.calls).toHaveLength(0);
  });

  it('does nothing when the setting is off', async () => {
    const t = setup({ pick: { enabled: false } });
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.calls).toHaveLength(0);
  });

  it('does nothing when the action toggle is off', async () => {
    const t = setup();
    t.controls.setActionEnabled('pick', false);
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.calls).toHaveLength(0);
  });

  it('stopSelection cancels a pending lock and blocks requests', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    t.controls.stopSelection();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(0);
    await t.emit(session({ pick: { championId: 39 } }));
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(0);
  });

  it('stopSelection before any request sends nothing', async () => {
    const t = setup();
    t.controls.stopSelection();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ ban: {} }));
    expect(t.calls).toHaveLength(0);
  });

  describe('ban', () => {
    it('skips a teammate-hovered first choice and returns to it when the hover leaves', async () => {
      const t = setup({ ban: { general: [3, 4] } });
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ ban: {}, pick: { inProgress: false }, intents: [3] }));
      expect(t.patches().filter((p) => p.path.endsWith('/10'))).toEqual([
        {
          method: 'PATCH',
          path: '/lol-champ-select/v1/session/actions/10',
          body: { championId: 4 },
        },
      ]);
      await t.emit(session({ ban: { championId: 4 }, pick: { inProgress: false }, intents: [] }));
      expect(
        t
          .patches()
          .filter((p) => p.path.endsWith('/10'))
          .map((p) => p.body),
      ).toEqual([{ championId: 4 }, { championId: 3 }]);
      expect(t.controls.isManual('ban')).toBe(false);
    });

    it('re-decides at lock time with the latest teammate intent', async () => {
      const t = setup({ ban: { general: [3, 4] } });
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(
        session({ ban: {}, pick: { inProgress: false }, intents: [3], timeLeftMs: 30_000 }),
      );
      // hover leaves; the next event arrives late, close to lock time
      await t.emit(
        session({
          ban: { championId: 4 },
          pick: { inProgress: false },
          intents: [],
          timeLeftMs: 30_000,
        }),
      );
      await vi.advanceTimersByTimeAsync(30_000);
      const bans = t.calls.filter((c) => c.path.includes('/actions/10'));
      expect(bans.map((c) => c.body ?? c.path.split('/').pop())).toEqual([
        { championId: 4 },
        { championId: 3 },
        'complete',
      ]);
    });

    it('locks 8 seconds before the end by default', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ ban: {}, pick: { inProgress: false }, timeLeftMs: 30_000 }));
      await vi.advanceTimersByTimeAsync(21_900);
      expect(t.completes()).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(200);
      expect(t.completes().map((c) => c.path)).toEqual([
        '/lol-champ-select/v1/session/actions/10/complete',
      ]);
    });

    it('manual ban silences only the ban', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ ban: { championId: 5 }, pick: { inProgress: false } }));
      expect(t.controls.isManual('ban')).toBe(true);
      expect(t.controls.isManual('pick')).toBe(false);
      expect(t.patches().map((p) => p.body)).toEqual([{ championId: 39 }]);
    });

    it('uses the bannable list endpoint', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ ban: {}, pick: { inProgress: false } }));
      expect(t.gets).toContain(BANS);
      expect(t.gets).toContain(PICKS);
    });
  });

  describe('blind pick', () => {
    it('never bans and picks from the general list, ignoring role lists', async () => {
      const byRole = { ...defaultSettings.pick.byRole, MIDDLE: [22] };
      const t = setup({ pick: { byRole, general: [39, 1] } });
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ position: 'MIDDLE' }));
      expect(t.patches().map((p) => p.body)).toEqual([{ championId: 39 }]);
      expect(t.gets).not.toContain(BANS);
    });

    it('uses the role list when there is a ban phase', async () => {
      const byRole = { ...defaultSettings.pick.byRole, MIDDLE: [22] };
      const t = setup({ pick: { byRole, general: [39, 1] } });
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(
        session({ position: 'MIDDLE', ban: { inProgress: false }, pick: { inProgress: false } }),
      );
      expect(
        t
          .patches()
          .filter((p) => p.path.endsWith('/20'))
          .map((p) => p.body),
      ).toEqual([{ championId: 22 }]);
    });
  });

  it('pickable list is fetched once per phase and refreshed on phase change', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session({ phase: 'BAN_PICK' }));
    await t.emit(session({ phase: 'BAN_PICK', pick: { championId: 39 } }));
    expect(t.gets.filter((g) => g === PICKS)).toHaveLength(1);
    await t.emit(session({ phase: 'FINALIZATION', pick: { championId: 39 } }));
    expect(t.gets.filter((g) => g === PICKS)).toHaveLength(2);
  });

  it('leaving ChampSelect cancels the pending lock', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await t.phase('ChampSelect', 'Lobby');
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(0);
  });

  it('a Delete event cancels the pending lock', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await t.emit(null, 'Delete');
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(0);
  });

  it('syncs once with GET on entering ChampSelect and continues', async () => {
    const t = setup({ getSession: session({ pick: { championId: 39 }, timeLeftMs: 40_000 }) });
    await t.phase('Lobby', 'ChampSelect');
    expect(t.gets.filter((g) => g === SESSION)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_100);
    expect(t.patches()).toHaveLength(0);
    expect(t.completes()).toHaveLength(1);
  });

  it('reconnect: a session event mid-select does not resend the same action', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await t.phase('ChampSelect', 'ChampSelect'); // no-op transition
    await t.emit(session({ pick: { championId: 39 }, timeLeftMs: 50_000 }));
    expect(t.patches()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(1);
  });

  it('after the lock, a completed action is not locked again', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    await vi.advanceTimersByTimeAsync(81_000);
    await t.emit(session({ pick: { championId: 39, completed: true, inProgress: false } }));
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(1);
  });

  it('role change re-evaluates the target', async () => {
    const byRole = { ...defaultSettings.pick.byRole, MIDDLE: [22], TOP: [1] };
    const t = setup({ pick: { byRole, general: [39] } });
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(
      session({ position: 'MIDDLE', ban: { inProgress: false }, pick: { inProgress: false } }),
    );
    await t.emit(
      session({
        position: 'TOP',
        ban: { inProgress: false },
        pick: { championId: 22, inProgress: false },
      }),
    );
    expect(
      t
        .patches()
        .filter((p) => p.path.endsWith('/20'))
        .map((p) => p.body),
    ).toEqual([{ championId: 22 }, { championId: 1 }]);
  });

  it('unparseable session logs a warning and does nothing', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit({ nonsense: true });
    expect(t.calls).toHaveLength(0);
    expect(t.log.list().some((e) => e.level === 'warn')).toBe(true);
  });

  it('without controls it logs a warning and does nothing', async () => {
    const t = setup();
    t.stop();
    const log = createActivityLog();
    const cbs: ((e: LcuEvent) => void)[] = [];
    const request = vi.fn();
    const ctx = {
      http: () => ({ get: vi.fn(), request }) as never,
      log,
      settings: () => defaultSettings,
      now: () => Date.now(),
      setTimer: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimer: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>),
      onPhase: () => () => {},
      onEvent: (_u: unknown, cb: (e: LcuEvent) => void) => {
        cbs.push(cb);
        return () => {};
      },
      mode: () => 'summoners-rift' as const,
    } satisfies EngineContext;
    championSelectModule.start(ctx);
    cbs[0]!({ uri: SESSION, eventType: 'Update', data: session() });
    await vi.advanceTimersByTimeAsync(100_000);
    expect(request).not.toHaveBeenCalled();
    expect(log.list().some((e) => e.level === 'warn')).toBe(true);
  });

  it('stopping the module cancels timers', async () => {
    const t = setup();
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    t.stop();
    await vi.advanceTimersByTimeAsync(100_000);
    expect(t.completes()).toHaveLength(0);
  });

  describe('verification and diagnostics', () => {
    const msgs = (t: ReturnType<typeof setup>) => t.log.list().map((e) => e.message);
    const LOCK_AT = 80_000;

    it('confirms a reflected hover with "doğrulandı"', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      await vi.advanceTimersByTimeAsync(1_000);
      expect(msgs(t).filter((m) => m.includes('doğrulandı'))).toHaveLength(1);
      expect(t.patches()).toHaveLength(1);
    });

    it('an unreflected hover warns with status/body and is retried exactly once', async () => {
      const t = setup();
      t.reflect.hover = false;
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      expect(t.patches()).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(t.patches()).toHaveLength(2);
      const warns = t.log.list().filter((e) => e.level === 'warn');
      expect(
        warns.some((w) => w.message.includes('doğrulanamadı') && w.message.includes('204')),
      ).toBe(true);
      await t.emit(session());
      await vi.advanceTimersByTimeAsync(50_000);
      expect(t.patches()).toHaveLength(2);
      expect(msgs(t).some((m) => m.includes('doğrulandı'))).toBe(false);
    });

    it('an event that reflects the hover confirms it early', async () => {
      const t = setup();
      t.reflect.hover = false;
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      await t.emit(session({ pick: { championId: 39 } }));
      expect(msgs(t).filter((m) => m.includes('doğrulandı'))).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(t.patches()).toHaveLength(1);
    });

    it('lock POST that is not reflected falls back to PATCH completed:true', async () => {
      const t = setup();
      t.reflect.lock = (m) => m === 'PATCH';
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      await vi.advanceTimersByTimeAsync(LOCK_AT + 100);
      expect(t.completes()).toHaveLength(1);
      expect(msgs(t).some((m) => m.includes('kilitlendi'))).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(t.patches().at(-1)).toEqual({
        method: 'PATCH',
        path: '/lol-champ-select/v1/session/actions/20',
        body: { championId: 39, completed: true },
      });
      expect(msgs(t).filter((m) => m.includes('kilitleme doğrulanamadı'))).toHaveLength(1);
      expect(msgs(t).filter((m) => m.includes('kilitlendi'))).toEqual(['Seçim kilitlendi.']);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(t.completes()).toHaveLength(1);
      expect(msgs(t).filter((m) => m.includes('kilitlendi'))).toHaveLength(1);
    });

    it('third alternative: POST complete with the full action object', async () => {
      const t = setup();
      t.reflect.lock = (m, _p, body) => m === 'POST' && body !== undefined;
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      await vi.advanceTimersByTimeAsync(LOCK_AT + 5_000);
      const withBody = t.completes().find((c) => c.body !== undefined);
      expect(withBody?.body).toMatchObject({
        id: 20,
        type: 'pick',
        championId: 39,
        completed: true,
      });
      expect(msgs(t).filter((m) => m.includes('kilitlendi'))).toHaveLength(1);
    });

    it('when every alternative fails: one error, no spam, never claims "kilitlendi"', async () => {
      const t = setup();
      t.reflect.lock = false;
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      await vi.advanceTimersByTimeAsync(LOCK_AT + 10_000);
      const lockReqs = t.calls.filter(
        (c) => c.path.endsWith('/complete') || (c.method === 'PATCH' && (c.body as any)?.completed),
      );
      expect(lockReqs).toHaveLength(3);
      expect(t.log.list().filter((e) => e.level === 'error')).toHaveLength(1);
      expect(msgs(t).some((m) => m.includes('kilitlendi'))).toBe(false);
      const before = t.calls.length;
      await t.emit(session({ pick: { championId: 39 } }));
      await vi.advanceTimersByTimeAsync(100_000);
      expect(t.calls).toHaveLength(before);
    });

    it('does not hover a ban while it is not in progress, only once it is', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ ban: { inProgress: false }, pick: { inProgress: false } }));
      expect(t.patches().filter((p) => p.path.endsWith('/10'))).toHaveLength(0);
      expect(t.patches().filter((p) => p.path.endsWith('/20'))).toHaveLength(1);
      await t.emit(session({ ban: { inProgress: true }, pick: { inProgress: false } }));
      expect(
        t
          .patches()
          .filter((p) => p.path.endsWith('/10'))
          .map((p) => p.body),
      ).toEqual([{ championId: 3 }]);
      await t.emit(session({ ban: { championId: 3 }, pick: { inProgress: false } }));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(t.patches().filter((p) => p.path.endsWith('/10'))).toHaveLength(1);
    });

    it('logs raw facts: phase, time left, action, target, lock time, short-time rule', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session({ ban: {}, pick: { inProgress: false }, timeLeftMs: 4_000 }));
      const diag = msgs(t).filter((m) => m.startsWith('tanı:'));
      const decision = diag.find((m) => m.includes('karar') && m.includes('Yasak'));
      expect(decision).toContain('BAN_PICK');
      expect(decision).toContain('4000');
      expect(decision).toContain('id=10');
      expect(decision).toContain('hedef=3');
      expect(msgs(t).some((m) => m.includes('kalan süre kısa, yarısında kilitlenecek'))).toBe(true);
      expect(diag.some((m) => m.includes('PATCH /lol-champ-select/v1/session/actions/10'))).toBe(
        true,
      );
      // no per-event spam
      const n = msgs(t).length;
      await t.emit(session({ ban: {}, pick: { inProgress: false }, timeLeftMs: 3_900 }));
      expect(msgs(t).length).toBe(n);
    });

    it('logs status and body start of non-2xx responses', async () => {
      const t = setup();
      t.responses['PATCH /lol-champ-select/v1/session/actions/20'] = () => ({
        status: 400,
        body: { message: 'x'.repeat(300) },
      });
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      const line = msgs(t).find((m) => m.startsWith('tanı: PATCH') && m.includes('400'));
      expect(line).toBeDefined();
      expect(line!.length).toBeLessThan(400);
      expect(line).toContain('gövde:');
    });

    it('logs the freshly re-read action at lock time', async () => {
      const t = setup();
      await t.phase('Lobby', 'ChampSelect');
      await t.emit(session());
      await vi.advanceTimersByTimeAsync(LOCK_AT + 100);
      expect(msgs(t).some((m) => m.startsWith('tanı:') && m.includes('kilit anı'))).toBe(true);
    });
  });
});
