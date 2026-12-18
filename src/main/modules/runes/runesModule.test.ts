/* eslint-disable @typescript-eslint/no-explicit-any -- test mutates untyped recorded JSON */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActivityLog } from '../../core/activityLog';
import { createControls } from '../../core/controls';
import type { PhaseChange } from '../../core/events';
import type { ModeClass } from '../../core/gameMode';
import type { LcuEvent } from '../../core/lcu/types';
import type { EngineContext } from '../../shared/module';
import { defaultSettings, type AppSettings, type RuneTemplate } from '../../storage/settings';
import { runesModule } from './index';

const SESSION = '/lol-champ-select/v1/session';
const OURS = '[App] Oto Rün';
const FULL_MSG = 'Rün slotu dolu, bir sayfa silersen otomatik rün çalışır';

const rows = readFileSync(
  new URL('../../core/testing/fixtures/practice-champ-select.jsonl', import.meta.url),
  'utf8',
)
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const snap = (uri: string): any =>
  structuredClone(rows.find((r) => r.kind === 'snapshot' && r.uri === uri).data);
const FIXTURE_PAGES: any[] = snap('/lol-perks/v1/pages');
const FIXTURE_INVENTORY = snap('/lol-perks/v1/inventory');

function fixtureSession(): any {
  return structuredClone(
    rows.find(
      (r) =>
        r.uri === SESSION &&
        Array.isArray(r.data?.actions) &&
        r.data.timer.adjustedTimeLeftInPhase === 90000,
    ).data,
  );
}

function session(o: { championId?: number; completed?: boolean; position?: string } = {}): any {
  const s = fixtureSession();
  const a = { ...s.actions[0][0], id: 20, type: 'pick' };
  a.championId = o.championId ?? 1;
  a.completed = o.completed ?? true;
  a.isInProgress = false;
  s.actions = [[a]];
  s.myTeam[0].assignedPosition = o.position ?? 'MIDDLE';
  return s;
}

const slot = (type: string, perks: number[]) => ({ type, perks });
const shards = [
  slot('kStatMod', [5008, 5005, 5007]),
  slot('kStatMod', [5008, 5010, 5001]),
  slot('kStatMod', [5011, 5013, 5001]),
];
const STYLES = [
  {
    id: 8400,
    slots: [
      slot('kKeyStone', [8437, 8439, 8465]),
      slot('kMixedRegularSplashable', [8446, 8463, 8401]),
      slot('kMixedRegularSplashable', [8429, 8444, 8473]),
      slot('kMixedRegularSplashable', [8451, 8453, 8242]),
      ...shards,
    ],
  },
  {
    id: 8100,
    slots: [
      slot('kKeyStone', [8112]),
      slot('kMixedRegularSplashable', [8126, 8139]),
      slot('kMixedRegularSplashable', [8136, 8120]),
      slot('kMixedRegularSplashable', [8135, 8134]),
      ...shards,
    ],
  },
];
const TPL: RuneTemplate = {
  championId: 1,
  name: 'Annie',
  primaryStyleId: 8400,
  subStyleId: 8100,
  perkIds: [8437, 8446, 8429, 8451, 8126, 8135, 5008, 5010, 5011],
};
const OUR_PAGE = { ...FIXTURE_PAGES[0], id: 777, name: OURS };

function setup(
  opts: {
    mode?: ModeClass | 'unknown';
    templates?: RuneTemplate[];
    enabled?: boolean;
    pages?: unknown;
    inventory?: unknown;
    styles?: unknown;
  } = {},
) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const gets: string[] = [];
  const responses: Record<string, (n: number) => { status: number; body: unknown } | 'throw'> = {};
  const counts: Record<string, number> = {};
  const settings: AppSettings = {
    ...defaultSettings,
    runes: { enabled: opts.enabled ?? true, templates: opts.templates ?? [TPL] },
  };
  const state = { mode: opts.mode ?? 'summoners-rift' };
  const pages = 'pages' in opts ? opts.pages : FIXTURE_PAGES;
  const inventory = 'inventory' in opts ? opts.inventory : FIXTURE_INVENTORY;
  const styles = 'styles' in opts ? opts.styles : STYLES;
  const http = {
    get: vi.fn(async (path: string) => {
      gets.push(path);
      if (path === '/lol-perks/v1/pages') return { status: 200, body: pages };
      if (path === '/lol-perks/v1/inventory') return { status: 200, body: inventory };
      if (path === '/lol-perks/v1/styles') return { status: 200, body: styles };
      return { status: 404, body: null };
    }),
    request: vi.fn(async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body });
      const key = `${method} ${path}`;
      counts[key] = (counts[key] ?? 0) + 1;
      const r = responses[key]?.(counts[key]);
      if (r === 'throw') throw new Error('boom');
      if (r) return r;
      if (method === 'POST' && path === '/lol-perks/v1/pages') {
        return { status: 200, body: { ...(body as object), id: 555 } };
      }
      return { status: 204, body: null };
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
  const stop = runesModule.start(ctx);
  const phase = async (from: string, to: string) => {
    controls.handlePhase({ from, to });
    phaseCbs.forEach((cb) => cb({ from, to }));
    await vi.advanceTimersByTimeAsync(0);
  };
  const emit = async (data: unknown) => {
    for (const e of eventCbs) {
      if (typeof e.uri === 'string' ? e.uri === SESSION : e.uri.test(SESSION)) {
        e.cb({ uri: SESSION, eventType: 'Update', data });
      }
    }
    await vi.advanceTimersByTimeAsync(0);
  };
  const writes = () => calls.filter((c) => c.method !== 'GET');
  const warnings = () => log.list().filter((e) => e.level === 'warn');
  return {
    calls,
    gets,
    responses,
    settings,
    state,
    controls,
    log,
    phase,
    emit,
    writes,
    warnings,
    stop,
  };
}

/** Anti-goal: every request ever sent in every scenario is checked here. */
const allCalls: { method: string; path: string; body?: unknown }[] = [];
const ourIds = new Set<number>([777, 555]);

const EXPECTED_BODY = {
  name: OURS,
  primaryStyleId: 8400,
  subStyleId: 8100,
  selectedPerkIds: TPL.perkIds,
  current: true,
};

describe('runes module', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const run = async (t: ReturnType<typeof setup>, s: unknown = session()) => {
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(s);
    allCalls.push(...t.calls);
  };

  it('fixture has no page of ours and a full inventory', () => {
    expect(FIXTURE_PAGES.some((p) => p.name === OURS)).toBe(false);
    expect(FIXTURE_INVENTORY.canAddCustomPage).toBe(false);
  });

  it('updates our existing page with PUT, then sets it current', async () => {
    const t = setup({ pages: [...FIXTURE_PAGES, OUR_PAGE] });
    await run(t);
    expect(t.writes()).toEqual([
      { method: 'PUT', path: '/lol-perks/v1/pages/777', body: EXPECTED_BODY },
      { method: 'PUT', path: '/lol-perks/v1/currentpage', body: 777 },
    ]);
  });

  it('creates the page with POST when absent and canAddCustomPage is true', async () => {
    const t = setup({ inventory: { ...FIXTURE_INVENTORY, canAddCustomPage: true } });
    await run(t);
    expect(t.writes()).toEqual([
      { method: 'POST', path: '/lol-perks/v1/pages', body: EXPECTED_BODY },
      { method: 'PUT', path: '/lol-perks/v1/currentpage', body: 555 },
    ]);
  });

  it('sends zero write requests and warns once when the slot is full', async () => {
    const t = setup();
    await run(t);
    await t.emit(session());
    await t.emit(session());
    expect(t.writes()).toEqual([]);
    expect(t.warnings().filter((w) => w.message === FULL_MSG)).toHaveLength(1);
  });

  it('never touches the user pages (fixture pages, full slot)', async () => {
    const t = setup();
    await run(t);
    expect(t.writes()).toEqual([]);
  });

  it('does not write the same champion+role twice', async () => {
    const t = setup({ pages: [OUR_PAGE] });
    await run(t);
    await t.emit(session());
    await t.emit(session());
    expect(t.writes()).toHaveLength(2);
  });

  it('writes again for a new selection', async () => {
    const t = setup({ pages: [OUR_PAGE] });
    await run(t);
    await t.phase('ChampSelect', 'InProgress');
    await t.phase('Lobby', 'ChampSelect');
    await t.emit(session());
    allCalls.push(...t.calls);
    expect(t.writes()).toHaveLength(4);
  });

  it('does nothing while the pick is not locked', async () => {
    const t = setup({ pages: [OUR_PAGE] });
    await run(t, session({ completed: false }));
    expect(t.calls).toEqual([]);
    expect(t.gets).toEqual([]);
  });

  it('does nothing without a template, or for an invalid one', async () => {
    const none = setup({ pages: [OUR_PAGE], templates: [] });
    await run(none);
    expect(none.calls).toEqual([]);
    const bad = setup({
      pages: [OUR_PAGE],
      templates: [{ ...TPL, perkIds: TPL.perkIds.slice(0, 8) }],
    });
    await run(bad);
    expect(bad.writes()).toEqual([]);
    expect(bad.warnings().length).toBeGreaterThan(0);
  });

  it('does nothing when styles cannot be validated or shapes are unexpected', async () => {
    for (const o of [
      { styles: null },
      { styles: { nope: 1 } },
      { pages: { not: 'array' } },
      { pages: [], inventory: { weird: true } },
      { pages: [{ ...OUR_PAGE, id: 'x' }] },
    ]) {
      const t = setup({ pages: [OUR_PAGE], ...o });
      await run(t);
      expect(t.writes()).toEqual([]);
    }
  });

  it('is silent in custom mode, when disabled, switched off or stopped', async () => {
    const custom = setup({ mode: 'custom', pages: [OUR_PAGE] });
    await run(custom);
    expect(custom.calls).toEqual([]);
    const off = setup({ enabled: false, pages: [OUR_PAGE] });
    await run(off);
    expect(off.calls).toEqual([]);
    const sw = setup({ pages: [OUR_PAGE] });
    sw.controls.setActionEnabled('runes', false);
    await run(sw);
    expect(sw.calls).toEqual([]);
    const stopped = setup({ pages: [OUR_PAGE] });
    stopped.controls.stopSelection();
    await run(stopped);
    expect(stopped.calls).toEqual([]);
  });

  it('is silent outside ChampSelect', async () => {
    const t = setup({ pages: [OUR_PAGE] });
    await t.phase('Lobby', 'ChampSelect');
    await t.phase('ChampSelect', 'InProgress');
    await t.emit(session());
    expect(t.calls).toEqual([]);
  });

  it('retries a failed write at most twice and skips currentpage on failure', async () => {
    const t = setup({ pages: [OUR_PAGE] });
    t.responses['PUT /lol-perks/v1/pages/777'] = () => ({ status: 500, body: null });
    await run(t);
    await vi.advanceTimersByTimeAsync(5000);
    allCalls.push(...t.calls);
    expect(t.writes().filter((c) => c.path === '/lol-perks/v1/pages/777')).toHaveLength(3);
    expect(t.writes().some((c) => c.path === '/lol-perks/v1/currentpage')).toBe(false);
  });

  it('logs and does nothing without controls', async () => {
    const t = setup({ pages: [OUR_PAGE] });
    t.stop();
    // no controls variant is covered by the guard: re-start via a bare ctx
    const log = createActivityLog();
    const cbs: ((e: LcuEvent) => void)[] = [];
    const request = vi.fn();
    const stop = runesModule.start({
      http: () => ({ get: vi.fn(), request }) as never,
      log,
      settings: () => ({ ...defaultSettings, runes: { enabled: true, templates: [TPL] } }),
      now: () => Date.now(),
      setTimer: setTimeout,
      clearTimer: () => undefined,
      onPhase: () => () => undefined,
      onEvent: (_u, cb) => {
        cbs.push(cb);
        return () => undefined;
      },
      mode: () => 'summoners-rift',
    });
    cbs[0]!({ uri: SESSION, eventType: 'Update', data: session() });
    await vi.advanceTimersByTimeAsync(0);
    expect(request).not.toHaveBeenCalled();
    expect(log.list().some((e) => e.level === 'warn')).toBe(true);
    stop();
  });

  it('never sends DELETE and never writes a page that is not ours (all scenarios)', () => {
    expect(allCalls.length).toBeGreaterThan(0);
    for (const c of allCalls) {
      expect(c.method).not.toBe('DELETE');
      if (c.method === 'POST') {
        expect(c.path).toBe('/lol-perks/v1/pages');
        expect((c.body as any).name).toBe(OURS);
      } else if (c.path === '/lol-perks/v1/currentpage') {
        expect(c.method).toBe('PUT');
        expect(ourIds.has(c.body as number)).toBe(true);
      } else {
        expect(c.method).toBe('PUT');
        const m = /^\/lol-perks\/v1\/pages\/(\d+)$/.exec(c.path);
        expect(m).not.toBeNull();
        expect(ourIds.has(Number(m![1]))).toBe(true);
        expect((c.body as any).name).toBe(OURS);
      }
    }
    for (const p of FIXTURE_PAGES) {
      expect(allCalls.some((c) => c.path.endsWith(`/${p.id}`))).toBe(false);
    }
  });
});
