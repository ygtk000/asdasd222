import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLcuHttp } from './http';
import { startFakeLcuServer } from './testing/fakeLcuServer';

type Fake = Awaited<ReturnType<typeof startFakeLcuServer>>;

describe('createLcuHttp', () => {
  let fake: Fake;
  beforeEach(async () => {
    fake = await startFakeLcuServer({ token: 'secret' });
  });
  afterEach(async () => {
    await fake.stop();
  });

  it('GET sends Basic auth and parses JSON', async () => {
    fake.setResponse('GET', '/x', { status: 200, body: { ok: true } });
    const http = createLcuHttp({ port: fake.port, token: 'secret' });
    const res = await http.get('/x');
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(fake.requests).toEqual([{ method: 'GET', path: '/x', body: undefined }]);
  });

  it('is rejected with 401 when the token is wrong', async () => {
    fake.setResponse('GET', '/x', { status: 200, body: {} });
    const http = createLcuHttp({ port: fake.port, token: 'wrong' });
    expect((await http.get('/x')).status).toBe(401);
  });

  it('returns undefined body for 204', async () => {
    fake.setResponse('GET', '/empty', { status: 204, body: undefined });
    const http = createLcuHttp({ port: fake.port, token: 'secret' });
    expect(await http.get('/empty')).toEqual({ status: 204, body: undefined });
  });

  it('returns raw string for non-JSON body', async () => {
    fake.setResponse('GET', '/text', { status: 200, body: 'plain text' });
    const http = createLcuHttp({ port: fake.port, token: 'secret' });
    expect(await http.get('/text')).toEqual({ status: 200, body: 'plain text' });
  });

  it('sends the body as JSON on PATCH', async () => {
    fake.setResponse('PATCH', '/p', { status: 200, body: { done: 1 } });
    const http = createLcuHttp({ port: fake.port, token: 'secret' });
    const res = await http.request('PATCH', '/p', { a: 1 });
    expect(res).toEqual({ status: 200, body: { done: 1 } });
    expect(fake.requests).toEqual([{ method: 'PATCH', path: '/p', body: { a: 1 } }]);
  });
});

describe('createLcuHttp timeout', () => {
  it('rejects when the server never answers', async () => {
    const fake = await startFakeLcuServer({ token: 'secret' });
    try {
      fake.hang('GET', '/slow');
      const http = createLcuHttp({ port: fake.port, token: 'secret' }, { timeoutMs: 150 });
      await expect(http.get('/slow')).rejects.toThrow(/zaman aşımı/);
    } finally {
      await fake.stop();
    }
  });
});
