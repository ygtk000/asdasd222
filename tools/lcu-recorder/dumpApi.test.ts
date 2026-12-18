import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HttpResponse, LcuHttp } from '../../src/main/core/lcu/types';
import { dumpApi, explore } from './dumpApi';

function fakeHttp(routes: Record<string, HttpResponse>) {
  const gets: string[] = [];
  let writes = 0;
  const http: LcuHttp = {
    get: (path) => {
      gets.push(path);
      return Promise.resolve(routes[path] ?? { status: 404, body: null });
    },
    request: () => {
      writes += 1;
      return Promise.reject(new Error('no writes expected'));
    },
  };
  return { http, gets, writes: () => writes };
}

const tmp = () => mkdtempSync(join(tmpdir(), 'dump-'));

describe('dumpApi', () => {
  it('ilk 200 yanıtını yazar ve sonrakileri denemez', async () => {
    const f = fakeHttp({
      '/swagger/v2/swagger.json': { status: 200, body: { paths: {}, summonerName: 'Real' } },
    });
    const dir = tmp();
    const res = await dumpApi(f.http, dir);
    expect(f.gets).toEqual(['/swagger/v3/openapi.json', '/swagger/v2/swagger.json']);
    expect(res?.sourcePath).toBe('/swagger/v2/swagger.json');
    const text = readFileSync(res!.file, 'utf8');
    expect(text).not.toContain('Real');
    expect(res!.file.startsWith(dir)).toBe(true);
  });

  it('hepsi 404 ise null döner', async () => {
    const f = fakeHttp({});
    expect(await dumpApi(f.http, tmp())).toBeNull();
    expect(f.gets).toEqual(['/swagger/v3/openapi.json', '/swagger/v2/swagger.json', '/help']);
  });
});

describe('explore', () => {
  it('yalnızca GET atar, sanitize eder ve yol güvenli adla yazar', async () => {
    const f = fakeHttp({
      '/lol-x/v1/y': { status: 200, body: { summonerName: 'Real', n: 1 } },
    });
    const dir = tmp();
    const file = await explore(f.http, '/lol-x/v1/y', dir);
    expect(file).toBe(join(dir, 'explore-_lol-x_v1_y.json'));
    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain('Real');
    expect(JSON.parse(text)).toMatchObject({ status: 200 });
    expect(f.gets).toEqual(['/lol-x/v1/y']);
    expect(f.writes()).toBe(0);
  });
});
