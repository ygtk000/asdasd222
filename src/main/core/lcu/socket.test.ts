import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectLcuSocket } from './socket';
import { startFakeLcuServer } from './testing/fakeLcuServer';
import type { LcuEvent } from './types';

type Fake = Awaited<ReturnType<typeof startFakeLcuServer>>;

describe('connectLcuSocket', () => {
  let fake: Fake;
  beforeEach(async () => {
    fake = await startFakeLcuServer({ token: 'secret' });
  });
  afterEach(async () => {
    await fake.stop();
  });

  const event: LcuEvent = { uri: '/lol-x/v1/y', eventType: 'Update', data: { n: 1 } };

  it('subscribes to OnJsonApiEvent on connect', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    await vi.waitFor(() => expect(fake.messages).toContain('[5,"OnJsonApiEvent"]'));
    socket.close();
  });

  it('delivers events and ignores empty or malformed messages', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    const got: LcuEvent[] = [];
    socket.onEvent((e) => got.push(e));
    fake.pushRaw('');
    fake.pushRaw('not json{');
    fake.pushRaw('[1,2]');
    fake.push(event);
    await vi.waitFor(() => expect(got).toEqual([event]));
    socket.close();
  });

  it('unsubscribe stops delivery', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    const got: LcuEvent[] = [];
    const off = socket.onEvent((e) => got.push(e));
    off();
    const second: LcuEvent[] = [];
    socket.onEvent((e) => second.push(e));
    fake.push(event);
    await vi.waitFor(() => expect(second).toHaveLength(1));
    expect(got).toEqual([]);
    socket.close();
  });

  it('fires onClose when the server closes sockets', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    const closed = vi.fn();
    socket.onClose(closed);
    fake.closeSockets();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });

  it('a throwing event listener does not stop later listeners', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    const got: LcuEvent[] = [];
    socket.onEvent(() => {
      throw new Error('boom');
    });
    socket.onEvent((e) => got.push(e));
    fake.push(event);
    await vi.waitFor(() => expect(got).toEqual([event]));
    socket.close();
  });

  it('a throwing close listener does not stop later ones; late onClose fires immediately', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    const later = vi.fn();
    socket.onClose(() => {
      throw new Error('boom');
    });
    socket.onClose(later);
    const off = socket.onClose(vi.fn());
    expect(typeof off).toBe('function');
    fake.closeSockets();
    await vi.waitFor(() => expect(later).toHaveBeenCalledTimes(1));
    const late = vi.fn();
    socket.onClose(late);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it('unsubscribed close listener is not called', async () => {
    const socket = await connectLcuSocket({ port: fake.port, token: 'secret' });
    const cb = vi.fn();
    socket.onClose(cb)();
    const other = vi.fn();
    socket.onClose(other);
    fake.closeSockets();
    await vi.waitFor(() => expect(other).toHaveBeenCalled());
    expect(cb).not.toHaveBeenCalled();
  });

  it('rejects when the token is wrong', async () => {
    await expect(connectLcuSocket({ port: fake.port, token: 'bad' })).rejects.toThrow();
  });
});
