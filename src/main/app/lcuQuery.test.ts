import { describe, expect, it, vi } from 'vitest';
import type { LcuHttp } from '../core/lcu/types';
import { createLcuQuery } from './lcuQuery';

const httpWith = (status: number, body: unknown = [1]) => {
  const get = vi.fn(async () => ({ status, body }));
  return { http: { get, request: vi.fn() } as unknown as LcuHttp, get };
};

describe('createLcuQuery', () => {
  it('returns data for the three whitelisted paths', async () => {
    const { http, get } = httpWith(200, { a: 1 });
    const q = createLcuQuery(() => http);
    expect(await q('/lol-champions/v1/owned-champions-minimal')).toEqual({
      ok: true,
      data: { a: 1 },
    });
    expect(await q('/lol-perks/v1/styles')).toEqual({ ok: true, data: { a: 1 } });
    expect(await q('/lol-perks/v1/perks')).toEqual({ ok: true, data: { a: 1 } });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('rejects non-whitelisted paths without calling the client', async () => {
    const { http, get } = httpWith(200);
    const q = createLcuQuery(() => http);
    for (const p of [
      '/lol-summoner/v1/current-summoner',
      '/lol-perks/v1/styles?x=1',
      '/lol-perks/v1/perks/8437',
      '/lol-perks/v1/pages',
      5,
      null,
      {},
    ])
      expect(await q(p)).toEqual({ ok: false });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails when http is null, status is not 200, or the request throws', async () => {
    expect(await createLcuQuery(() => null)('/lol-perks/v1/styles')).toEqual({ ok: false });
    const { http } = httpWith(404);
    expect(await createLcuQuery(() => http)('/lol-perks/v1/styles')).toEqual({ ok: false });
    const bad = { get: async () => Promise.reject(new Error('x')) } as unknown as LcuHttp;
    expect(await createLcuQuery(() => bad)('/lol-perks/v1/styles')).toEqual({ ok: false });
  });
});
