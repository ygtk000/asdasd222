import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActivityLog } from '../../core/activityLog';
import type { PhaseChange } from '../../core/events';
import type { ModeClass } from '../../core/gameMode';
import type { LcuHttp } from '../../core/lcu/types';
import { defaultSettings } from '../../storage/settings';
import type { EngineContext } from '../../shared/module';
import { autoAcceptModule, createAutoAccept } from './index';

function setup(
  opts: { enabled?: boolean; mode?: ModeClass | 'unknown'; connected?: boolean } = {},
) {
  const request = vi.fn(async () => ({ status: 204, body: null }));
  const http: LcuHttp = { get: vi.fn(), request } as unknown as LcuHttp;
  const log = createActivityLog();
  const phaseCbs = new Set<(p: PhaseChange) => void>();
  const ctx: EngineContext = {
    http: () => (opts.connected === false ? null : http),
    log,
    settings: () => ({
      ...defaultSettings,
      autoAccept: { enabled: opts.enabled ?? true, delaySec: 2 },
    }),
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    onPhase: (cb) => {
      phaseCbs.add(cb);
      return () => phaseCbs.delete(cb);
    },
    onEvent: () => () => {},
    mode: () => opts.mode ?? 'summoners-rift',
  };
  const phase = (from: string, to: string) => phaseCbs.forEach((cb) => cb({ from, to }));
  return { ctx, request, log, phase };
}

describe('auto accept', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts exactly once after the delay', async () => {
    const { ctx, request, phase } = setup();
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(1900);
    expect(request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await vi.advanceTimersByTimeAsync(5000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('POST', '/lol-matchmaking/v1/ready-check/accept');
  });

  it('cancelCurrent prevents the accept', async () => {
    const { ctx, request, phase } = setup();
    const aa = createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(1500);
    aa.cancelCurrent();
    await vi.advanceTimersByTimeAsync(5000);
    expect(request).not.toHaveBeenCalled();
  });

  it('leaving ReadyCheck cancels the pending accept', async () => {
    const { ctx, request, phase } = setup();
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(1000);
    phase('ReadyCheck', 'Lobby');
    await vi.advanceTimersByTimeAsync(5000);
    expect(request).not.toHaveBeenCalled();
  });

  it('does nothing when disabled', async () => {
    const { ctx, request, phase } = setup({ enabled: false });
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(5000);
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['custom', 'unknown'] as const)('does nothing in %s mode', async (mode) => {
    const { ctx, request, phase } = setup({ mode });
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(5000);
    expect(request).not.toHaveBeenCalled();
  });

  it('accepts in other mode', async () => {
    const { ctx, request, phase } = setup({ mode: 'other' });
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(3000);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('a second ReadyCheck gets a new accept', async () => {
    const { ctx, request, phase } = setup();
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(3000);
    phase('ReadyCheck', 'Matchmaking');
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(3000);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('does not POST and warns when the client is not connected', async () => {
    const { ctx, request, log, phase } = setup({ connected: false });
    createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(3000);
    expect(request).not.toHaveBeenCalled();
    expect(log.list().some((e) => e.level === 'warn' && e.module === 'auto-accept')).toBe(true);
  });

  it('reports countdown and cancellation to listeners', async () => {
    const { ctx, phase } = setup();
    const aa = createAutoAccept(ctx);
    const seen: Array<{ remainingMs: number; cancelled: boolean } | null> = [];
    aa.onCountdown((s) => seen.push(s));
    phase('Matchmaking', 'ReadyCheck');
    expect(seen[0]).toEqual({ remainingMs: 2000, cancelled: false });
    await vi.advanceTimersByTimeAsync(500);
    aa.cancelCurrent();
    expect(seen.at(-1)).toMatchObject({ cancelled: true });
    phase('ReadyCheck', 'Lobby');
    expect(seen.at(-1)).toBeNull();
  });

  it('stop cancels pending work and unsubscribes', async () => {
    const { ctx, request, phase } = setup();
    const aa = createAutoAccept(ctx);
    phase('Matchmaking', 'ReadyCheck');
    aa.stop();
    phase('Lobby', 'ReadyCheck');
    await vi.advanceTimersByTimeAsync(5000);
    expect(request).not.toHaveBeenCalled();
  });

  it('manifest start returns a stop function and exposes api while started', () => {
    const { ctx } = setup();
    const stop = autoAcceptModule.start(ctx);
    expect(autoAcceptModule.api).not.toBeNull();
    stop();
    expect(autoAcceptModule.api).toBeNull();
  });
});
