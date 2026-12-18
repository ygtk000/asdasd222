/* eslint-disable @typescript-eslint/no-explicit-any -- tests edit untyped recorded JSON */
import { describe, expect, it } from 'vitest';
import type { ConnectionManager, ConnectionState } from './core/connection';
import type { LcuEvent, LcuHttp } from './core/lcu/types';
import { loadFixtureEvents } from './core/testing/replay';
import { createEngine } from './engine';
import type { EngineContext } from './shared/module';
import { defaultSettings, type AppSettings } from './storage/settings';

const FIXTURE = new URL('./core/testing/fixtures/practice-champ-select.jsonl', import.meta.url);
const PHASE = '/lol-gameflow/v1/gameflow-phase';
const GF_SESSION = '/lol-gameflow/v1/session';
const CS_SESSION = '/lol-champ-select/v1/session';

const flush = (): Promise<void> => new Promise((r) => setImmediate(r));

function fakeClock() {
  let t = 1_000_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    setTimer(fn: () => void, ms: number) {
      const id = nextId++;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer(id: unknown) {
      timers.delete(id as number);
    },
    pending: () => timers.size,
    async advance(ms: number) {
      const target = t + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, v]) => v.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = Math.max(t, due[1].at);
        due[1].fn();
        await flush();
      }
      t = target;
      await flush();
    },
  };
}

interface Call {
  method: string;
  path: string;
  body?: unknown;
}

/** Like the real client: an accepted hover / lock shows up in the next session read. */
function applyToSession(session: any, path: string, body: any): void {
  const m = /\/actions\/(\d+)(\/complete)?$/.exec(path);
  if (!m || !Array.isArray(session?.actions)) return;
  const act = session.actions.flat().find((a: any) => a.id === Number(m[1]));
  if (!act) return;
  if (body?.championId !== undefined) act.championId = body.championId;
  const me = session.myTeam?.find((x: any) => x.cellId === session.localPlayerCellId);
  if (act.type === 'pick' && me && body?.championId !== undefined) {
    me.championPickIntent = body.championId;
  }
  if (m[2] !== undefined || body?.completed === true) {
    act.completed = true;
    act.isInProgress = false;
  }
}

function fakeHttp(snapshots: Map<string, unknown>) {
  const calls: Call[] = [];
  const http: LcuHttp = {
    get(path) {
      calls.push({ method: 'GET', path });
      return Promise.resolve(
        snapshots.has(path)
          ? { status: 200, body: structuredClone(snapshots.get(path)) }
          : { status: 404, body: null },
      );
    },
    request(method, path, body) {
      calls.push({ method, path, body });
      applyToSession(snapshots.get(CS_SESSION), path, body);
      return Promise.resolve({ status: 200, body: {} });
    },
  };
  return {
    http,
    calls,
    writes: () => calls.filter((c) => c.method !== 'GET'),
  };
}

function fakeConnection(http: LcuHttp) {
  let state: ConnectionState = 'disconnected';
  const stateCbs = new Set<(s: ConnectionState) => void>();
  const connectedCbs = new Set<() => void>();
  const eventCbs = new Set<(e: LcuEvent) => void>();
  const conn: ConnectionManager = {
    start() {},
    stop() {},
    state: () => state,
    onState(cb) {
      stateCbs.add(cb);
      return () => stateCbs.delete(cb);
    },
    onConnected(cb) {
      connectedCbs.add(cb);
      return () => connectedCbs.delete(cb);
    },
    onEvent(cb) {
      eventCbs.add(cb);
      return () => eventCbs.delete(cb);
    },
    http: () => (state === 'connected' ? http : null),
  };
  return {
    conn,
    listenerCount: () => stateCbs.size + connectedCbs.size + eventCbs.size,
    connect() {
      state = 'connected';
      for (const cb of [...stateCbs]) cb(state);
      for (const cb of [...connectedCbs]) cb();
    },
    disconnect() {
      state = 'disconnected';
      for (const cb of [...stateCbs]) cb(state);
    },
    emit(e: LcuEvent) {
      for (const cb of [...eventCbs]) cb(e);
    },
  };
}

const allEnabled: AppSettings = {
  ...defaultSettings,
  autoAccept: { enabled: true, delaySec: 2 },
  pick: { ...defaultSettings.pick, enabled: true, general: [1] },
  ban: { ...defaultSettings.ban, enabled: true, general: [2] },
  runes: {
    enabled: true,
    templates: [
      {
        championId: 1,
        name: 'Annie',
        primaryStyleId: 8100,
        subStyleId: 8200,
        perkIds: [8112, 8126, 8138, 8135, 8226, 8210, 5008, 5008, 5001],
      },
    ],
  },
};

/** Marks a recorded gameflow session as a normal Summoner's Rift queue game. */
function asRankedRift(body: unknown): void {
  const s = body as any;
  s.gameData.isCustomGame = false;
  s.map.id = 11;
  s.gameData.queue.gameMode = 'CLASSIC';
}

function setup(opts: { settings: AppSettings; rift: boolean; phase?: string }) {
  const { events, snapshots } = loadFixtureEvents(FIXTURE);
  if (opts.rift) {
    for (const e of events) if (e.uri === GF_SESSION) asRankedRift(e.data);
    asRankedRift(snapshots.get(GF_SESSION));
  }
  if (opts.phase) snapshots.set(PHASE, opts.phase);
  const clock = fakeClock();
  const h = fakeHttp(snapshots);
  const c = fakeConnection(h.http);
  const engine = createEngine({
    connection: c.conn,
    settings: () => opts.settings,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  engine.start();
  return { events, snapshots, clock, h, c, engine };
}

async function replay(c: { emit(e: LcuEvent): void }, events: LcuEvent[]): Promise<void> {
  for (const e of events) {
    c.emit(e);
    await flush();
  }
}

const upToChampSelect = (events: LcuEvent[]): LcuEvent[] =>
  events.slice(0, events.findIndex((e) => e.uri === PHASE && e.data === 'ChampSelect') + 1);

describe('engine + recorded custom game', () => {
  it('sends no write request for a custom game, even with every module enabled', async () => {
    const t = setup({ settings: allEnabled, rift: false });
    t.c.connect();
    await flush();
    const modes = new Set<string>();
    t.engine.onChange(() => modes.add(t.engine.mode()));
    await replay(t.c, t.events);
    await t.clock.advance(200_000);
    expect(modes.has('custom')).toBe(true);
    expect(t.engine.phase()).toBe('None');
    expect(t.h.writes()).toEqual([]);
  });
});

describe("engine + same replay as a normal Summoner's Rift game", () => {
  it('hovers the configured champion and locks at the right fake-clock moment', async () => {
    const t = setup({ settings: allEnabled, rift: true });
    t.c.connect();
    await flush();
    await replay(t.c, upToChampSelect(t.events));
    expect(t.engine.phase()).toBe('ChampSelect');
    expect(t.engine.mode()).toBe('summoners-rift');

    const patch = t.h.writes().find((w) => w.method === 'PATCH');
    expect(patch).toMatchObject({
      path: '/lol-champ-select/v1/session/actions/0',
      body: { championId: 1 },
    });

    // ReadyCheck was auto-accepted after the 2 s delay only once the clock moved.
    await t.clock.advance(79_000);
    const complete = (): Call[] =>
      t.h
        .writes()
        .filter((w) => w.path.endsWith('/complete') || (w.body as any)?.completed === true);
    expect(complete()).toEqual([]);
    await t.clock.advance(1_000);
    expect(complete()).toEqual([
      {
        method: 'PATCH',
        path: '/lol-champ-select/v1/session/actions/0',
        body: { championId: 1, completed: true },
      },
    ]);
    await t.clock.advance(60_000);
    expect(complete()).toHaveLength(1);
  });

  it('auto-accepts the ready check after the configured delay', async () => {
    const t = setup({ settings: allEnabled, rift: true });
    t.c.connect();
    await flush();
    const ev = t.events;
    await replay(
      t.c,
      ev.slice(0, ev.findIndex((e) => e.uri === PHASE && e.data === 'ReadyCheck') + 1),
    );
    const accepts = (): Call[] =>
      t.h.writes().filter((w) => w.path.endsWith('/ready-check/accept'));
    await t.clock.advance(1_900);
    expect(accepts()).toEqual([]);
    await t.clock.advance(1_000);
    expect(accepts()).toHaveLength(1);
  });

  it('cancels pending timers when the connection drops', async () => {
    const t = setup({ settings: allEnabled, rift: true });
    t.c.connect();
    await flush();
    await replay(t.c, upToChampSelect(t.events));
    expect(t.clock.pending()).toBeGreaterThan(0);
    t.c.disconnect();
    expect(t.engine.phase()).toBe('None');
    expect(t.engine.mode()).toBe('unknown');
    expect(t.clock.pending()).toBe(0);
    const before = t.h.writes().length;
    await t.clock.advance(200_000);
    expect(t.h.writes()).toHaveLength(before);
  });

  it('syncs once on connect and continues from a client that is already in champion select', async () => {
    const t = setup({ settings: allEnabled, rift: true, phase: 'ChampSelect' });
    t.c.connect();
    await flush();
    expect(t.engine.phase()).toBe('ChampSelect');
    expect(t.engine.mode()).toBe('summoners-rift');
    const gets = (p: string): number =>
      t.h.calls.filter((c) => c.method === 'GET' && c.path === p).length;
    expect(gets(PHASE)).toBe(1);
    expect(gets(GF_SESSION)).toBe(1);
    expect(gets(CS_SESSION)).toBe(1);
    const hovers = (): Call[] =>
      t.h.writes().filter((w) => w.method === 'PATCH' && (w.body as any)?.completed !== true);
    expect(hovers()).toHaveLength(1);
    await t.clock.advance(80_000);
    expect(
      t.h
        .writes()
        .filter((w) => (w.body as any)?.completed === true || w.path.endsWith('/complete')),
    ).toHaveLength(1);
  });

  it('gives modules no http access during InProgress', async () => {
    const { snapshots } = loadFixtureEvents(FIXTURE);
    const h = fakeHttp(snapshots);
    const c = fakeConnection(h.http);
    let captured: EngineContext | null = null;
    const engine = createEngine({
      connection: c.conn,
      settings: () => allEnabled,
      modules: [
        {
          id: 'probe',
          title: 'probe',
          start(ctx) {
            captured = ctx;
            return () => {};
          },
        },
      ],
    });
    engine.start();
    c.connect();
    await flush();
    const ctx = captured as unknown as EngineContext;
    expect(ctx.http()).not.toBeNull();
    c.emit({ uri: PHASE, eventType: 'Update', data: 'InProgress' });
    expect(engine.phase()).toBe('InProgress');
    expect(ctx.http()).toBeNull();
    c.emit({ uri: PHASE, eventType: 'Update', data: 'WaitingForStats' });
    expect(ctx.http()).not.toBeNull();
    engine.stop();
  });

  it('issues no requests at all while InProgress', async () => {
    const t = setup({ settings: allEnabled, rift: true });
    t.c.connect();
    await flush();
    await replay(t.c, upToChampSelect(t.events));
    t.c.emit({ uri: PHASE, eventType: 'Update', data: 'InProgress' });
    await flush();
    const before = t.h.calls.length;
    await t.clock.advance(200_000);
    t.c.emit({ uri: CS_SESSION, eventType: 'Update', data: t.snapshots.get(CS_SESSION) });
    await flush();
    expect(t.h.calls).toHaveLength(before);
  });

  it('sends no write and only the entry-sync reads with first-run (all disabled) settings', async () => {
    const t = setup({ settings: defaultSettings, rift: true });
    t.c.connect();
    await flush();
    await replay(t.c, t.events);
    await t.clock.advance(200_000);
    expect(t.h.writes()).toEqual([]);
    // Only read-only syncs: gameflow (engine) and the champion select session (module entry sync).
    expect([...new Set(t.h.calls.map((c) => c.path))].sort()).toEqual(
      [CS_SESSION, PHASE, GF_SESSION].sort(),
    );
  });

  it('notifies onChange for phase, mode and connection changes, and unsubscribes on stop', async () => {
    const t = setup({ settings: defaultSettings, rift: true });
    let n = 0;
    t.engine.onChange(() => n++);
    t.c.connect();
    await flush();
    expect(n).toBeGreaterThanOrEqual(2);
    t.engine.stop();
    expect(t.c.listenerCount()).toBe(0);
  });
});
