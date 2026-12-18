import { describe, expect, it, vi } from 'vitest';
import { createActivityLog } from './activityLog';
import { createConnectionManager } from './connection';
import type { LcuCredentials, LcuEvent, LcuHttp, LcuSocket } from './lcu/types';

function fakeClock() {
  let now = 0;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const h = ++id;
      timers.set(h, { at: now + ms, fn });
      return h;
    },
    clearTimer: (h: unknown) => {
      timers.delete(h as number);
    },
    pending: () => timers.size,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()]
          .filter(([, t]) => t.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        await flush();
      }
      now = end;
    },
  };
}
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function fakeSocket() {
  const evs = new Set<(e: LcuEvent) => void>();
  const closes = new Set<() => void>();
  const socket: LcuSocket & { emit(e: LcuEvent): void; drop(): void; closed: boolean } = {
    closed: false,
    onEvent: (cb) => {
      evs.add(cb);
      return () => evs.delete(cb);
    },
    onClose: (cb) => {
      closes.add(cb);
      return () => closes.delete(cb);
    },
    close() {
      socket.closed = true;
    },
    emit: (e) => evs.forEach((cb) => cb(e)),
    drop: () => closes.forEach((cb) => cb()),
  };
  return socket;
}

const creds: LcuCredentials = { port: 1, token: 't' };
const http: LcuHttp = { get: vi.fn(), request: vi.fn() };

function setup(found: () => LcuCredentials | null = () => null) {
  const clock = fakeClock();
  const sockets: ReturnType<typeof fakeSocket>[] = [];
  const discover = vi.fn(() => Promise.resolve(found()));
  const connectSocket = vi.fn(() => {
    const s = fakeSocket();
    sockets.push(s);
    return Promise.resolve(s);
  });
  const mgr = createConnectionManager({
    discover,
    makeHttp: () => http,
    connectSocket,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    log: createActivityLog(),
  });
  return { clock, sockets, discover, connectSocket, mgr };
}

describe('createConnectionManager', () => {
  it('scans every 3s while the client is absent and never connects', async () => {
    const { clock, discover, connectSocket, mgr } = setup();
    mgr.start();
    await flush();
    expect(discover).toHaveBeenCalledTimes(1);
    await clock.advance(2999);
    expect(discover).toHaveBeenCalledTimes(1);
    await clock.advance(1);
    expect(discover).toHaveBeenCalledTimes(2);
    await clock.advance(3000);
    expect(discover).toHaveBeenCalledTimes(3);
    expect(connectSocket).not.toHaveBeenCalled();
    expect(mgr.state()).toBe('disconnected');
    expect(mgr.http()).toBeNull();
  });

  it('connects when found, emits connected once, forwards events, and stops scanning', async () => {
    let up = false;
    const { clock, sockets, discover, mgr } = setup(() => (up ? creds : null));
    const states: string[] = [];
    mgr.onState((s) => states.push(s));
    const onConnected = vi.fn();
    mgr.onConnected(onConnected);
    const got: LcuEvent[] = [];
    mgr.onEvent((e) => got.push(e));
    mgr.start();
    await flush();
    up = true;
    await clock.advance(3000);
    expect(mgr.state()).toBe('connected');
    expect(states).toEqual(['connecting', 'connected']);
    expect(onConnected).toHaveBeenCalledTimes(1);
    expect(mgr.http()).toBe(http);
    const e: LcuEvent = { uri: '/x', eventType: 'Update', data: 1 };
    sockets[0]!.emit(e);
    expect(got).toEqual([e]);
    const calls = discover.mock.calls.length;
    await clock.advance(30000);
    expect(discover).toHaveBeenCalledTimes(calls);
    expect(clock.pending()).toBe(0);
  });

  it('goes disconnected on socket close and rescans', async () => {
    const { clock, sockets, discover, connectSocket, mgr } = setup(() => creds);
    mgr.start();
    await flush();
    expect(mgr.state()).toBe('connected');
    sockets[0]!.drop();
    expect(mgr.state()).toBe('disconnected');
    expect(mgr.http()).toBeNull();
    expect(discover).toHaveBeenCalledTimes(1);
    await clock.advance(3000);
    expect(discover).toHaveBeenCalledTimes(2);
    expect(connectSocket).toHaveBeenCalledTimes(2);
    expect(mgr.state()).toBe('connected');
  });

  it('stop() halts scanning and closes the socket', async () => {
    const a = setup();
    a.mgr.start();
    await flush();
    a.mgr.stop();
    await a.clock.advance(20000);
    expect(a.discover).toHaveBeenCalledTimes(1);

    const b = setup(() => creds);
    b.mgr.start();
    await flush();
    b.mgr.stop();
    expect(b.sockets[0]!.closed).toBe(true);
    expect(b.mgr.state()).toBe('disconnected');
    await b.clock.advance(20000);
    expect(b.discover).toHaveBeenCalledTimes(1);
  });

  it('never runs two scans at once', async () => {
    const clock = fakeClock();
    let resolve!: (v: LcuCredentials | null) => void;
    const discover = vi.fn(() => new Promise<LcuCredentials | null>((r) => (resolve = r)));
    const mgr = createConnectionManager({
      discover,
      makeHttp: () => http,
      connectSocket: () => Promise.resolve(fakeSocket()),
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      log: createActivityLog(),
    });
    mgr.start();
    mgr.start();
    await clock.advance(20000);
    expect(discover).toHaveBeenCalledTimes(1);
    resolve(null);
    await flush();
    await clock.advance(3000);
    expect(discover).toHaveBeenCalledTimes(2);
  });

  it('retries after a failed connect and survives a throwing discover', async () => {
    const clock = fakeClock();
    const discover = vi
      .fn<() => Promise<LcuCredentials | null>>()
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValue(creds);
    const connectSocket = vi
      .fn<() => Promise<LcuSocket>>()
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValue(fakeSocket());
    const mgr = createConnectionManager({
      discover,
      makeHttp: () => http,
      connectSocket,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      log: createActivityLog(),
    });
    mgr.start();
    await flush();
    await clock.advance(3000);
    expect(mgr.state()).toBe('disconnected');
    await clock.advance(3000);
    expect(mgr.state()).toBe('connected');
  });
});
