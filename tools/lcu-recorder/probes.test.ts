import { describe, expect, it } from 'vitest';
import type { HttpResponse, LcuHttp } from '../../src/main/core/lcu/types';
import { ConfirmationRequired, probeHover, probeRunePage } from './probes';

interface Req {
  method: string;
  path: string;
  body?: unknown;
}

const USER_PAGES = [
  { id: 11, name: 'Benim Sayfam', isEditable: true },
  { id: 12, name: 'Diğer', isEditable: true },
];
const CURRENT = {
  id: 11,
  name: 'Benim Sayfam',
  primaryStyleId: 8000,
  subStyleId: 8100,
  selectedPerkIds: [1, 2, 3, 4, 5, 6],
  current: true,
};

function fakeRunes(
  opts: {
    leftovers?: Array<{ id: number; name: string }>;
    postStatus?: number;
    putStatus?: number;
    putThrows?: boolean;
    currentStatus?: number;
    postId?: number;
    pagesStatus?: number;
    pagesBody?: unknown;
    current?: unknown;
  } = {},
) {
  const reqs: Req[] = [];
  const created: Array<{ id: number; name: string }> = [];
  const http: LcuHttp = {
    get: (path) => {
      reqs.push({ method: 'GET', path });
      if (path === '/lol-perks/v1/currentpage')
        return Promise.resolve({
          status: opts.currentStatus ?? 200,
          body: opts.current ?? CURRENT,
        });
      if (path === '/lol-perks/v1/pages')
        return Promise.resolve({
          status: opts.pagesStatus ?? 200,
          body:
            'pagesBody' in opts
              ? opts.pagesBody
              : [...USER_PAGES, ...(opts.leftovers ?? []), ...created],
        });
      return Promise.resolve({ status: 404, body: null });
    },
    request: (method, path, body) => {
      reqs.push({ method, path, body });
      if (method === 'POST') {
        const status = opts.postStatus ?? 200;
        const id = opts.postId ?? 99;
        if (status < 300 && !USER_PAGES.some((u) => u.id === id))
          created.push({ id, name: '[App] Probe' });
        const res: HttpResponse =
          status < 300 ? { status, body: { id, name: '[App] Probe' } } : { status, body: null };
        return Promise.resolve(res);
      }
      if (method === 'PUT') {
        if (opts.putThrows) return Promise.reject(new Error('net'));
        return Promise.resolve({ status: opts.putStatus ?? 204, body: null });
      }
      return Promise.resolve({ status: 204, body: null });
    },
  };
  return { http, reqs };
}

const writes = (reqs: Req[]) => reqs.filter((r) => r.method !== 'GET');

describe('probeRunePage', () => {
  it('onaysız hiç istek atmadan ConfirmationRequired fırlatır', async () => {
    const f = fakeRunes();
    await expect(probeRunePage(f.http, { confirmed: false })).rejects.toBeInstanceOf(
      ConfirmationRequired,
    );
    expect(f.reqs).toEqual([]);
  });

  it('POST, PUT, DELETE akışını yalnızca kendi sayfasında yürütür', async () => {
    const f = fakeRunes();
    const report = await probeRunePage(f.http, { confirmed: true });
    const w = writes(f.reqs);
    expect(w.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /lol-perks/v1/pages',
      'PUT /lol-perks/v1/pages/99',
      'DELETE /lol-perks/v1/pages/99',
    ]);
    expect(w[0]!.body).toMatchObject({
      name: '[App] Probe',
      primaryStyleId: 8000,
      subStyleId: 8100,
      selectedPerkIds: [1, 2, 3, 4, 5, 6],
    });
    expect(w[1]!.body).toMatchObject({ name: '[App] Probe 2' });
    expect(report.probe).toBe('rune-page');
    expect(report.steps.map((s) => s.name)).toEqual(
      expect.arrayContaining(['create', 'update', 'delete']),
    );
  });

  it('kullanıcının başka sayfalarına hiç yazma isteği atılmaz', async () => {
    const f = fakeRunes({ putStatus: 500 });
    await probeRunePage(f.http, { confirmed: true });
    for (const r of writes(f.reqs)) {
      const ok =
        (r.method === 'POST' && r.path === '/lol-perks/v1/pages') ||
        ((r.method === 'PUT' || r.method === 'DELETE') && r.path === '/lol-perks/v1/pages/99');
      expect(ok).toBe(true);
      expect(JSON.stringify(r.body ?? '')).not.toContain('Benim Sayfam');
    }
  });

  it.each([11, 12])(
    'POST kullanıcı sayfası %i kimliğini dönerse PUT/DELETE atılmaz',
    async (id) => {
      const f = fakeRunes({ postId: id });
      const report = await probeRunePage(f.http, { confirmed: true });
      expect(writes(f.reqs).map((r) => r.method)).toEqual(['POST']);
      expect(report.steps.some((s) => s.name === 'verify')).toBe(true);
    },
  );

  it.each([
    ['404', { pagesStatus: 404, pagesBody: null }],
    ['dizi değil', { pagesBody: { x: 1 } }],
  ])('sayfa listesi alınamazsa (%s) hiç yazma yapılmaz', async (_n, o) => {
    const f = fakeRunes(o);
    const report = await probeRunePage(f.http, { confirmed: true });
    expect(writes(f.reqs)).toEqual([]);
    expect(report.steps.some((s) => s.note)).toBe(true);
  });

  it('geçerli sayfa probe adlıysa ona dokunulmaz', async () => {
    const f = fakeRunes({
      current: { ...CURRENT, id: 70, name: '[App] Probe' },
      leftovers: [{ id: 70, name: '[App] Probe' }],
    });
    await probeRunePage(f.http, { confirmed: true });
    expect(f.reqs.some((r) => r.method !== 'GET' && r.path.endsWith('/70'))).toBe(false);
  });

  it('önceki çalışmadan kalan tam adlı sayfaları siler, diğerlerine dokunmaz', async () => {
    const f = fakeRunes({
      leftovers: [
        { id: 50, name: '[App] Probe' },
        { id: 51, name: '[App] Probe 2' },
        { id: 52, name: '[App] Probe 3' },
        { id: 53, name: 'x [App] Probe' },
      ],
    });
    await probeRunePage(f.http, { confirmed: true });
    const deletes = f.reqs.filter((r) => r.method === 'DELETE').map((r) => r.path);
    expect(deletes).toContain('/lol-perks/v1/pages/50');
    expect(deletes).toContain('/lol-perks/v1/pages/51');
    expect(deletes).not.toContain('/lol-perks/v1/pages/52');
    expect(deletes).not.toContain('/lol-perks/v1/pages/53');
    expect(deletes).not.toContain('/lol-perks/v1/pages/11');
    expect(deletes).not.toContain('/lol-perks/v1/pages/12');
  });

  it('POST 4xx dönerse created:false notu yazar, PUT/DELETE atılmaz', async () => {
    const f = fakeRunes({ postStatus: 400 });
    const report = await probeRunePage(f.http, { confirmed: true });
    expect(writes(f.reqs).map((r) => r.method)).toEqual(['POST']);
    const create = report.steps.find((s) => s.name === 'create');
    expect(create?.status).toBe(400);
    expect(create?.note).toContain('created:false');
  });

  it('PUT hata alsa da DELETE atılır', async () => {
    const f = fakeRunes({ putThrows: true });
    const report = await probeRunePage(f.http, { confirmed: true });
    expect(writes(f.reqs).map((r) => r.method)).toEqual(['POST', 'PUT', 'DELETE']);
    expect(report.steps.find((s) => s.name === 'update')?.status).toBe(0);
  });

  it('currentpage beklenmedik şekildeyse çökmez, yazma yapmaz', async () => {
    const f = fakeRunes({ currentStatus: 404 });
    const report = await probeRunePage(f.http, { confirmed: true });
    expect(writes(f.reqs)).toEqual([]);
    expect(report.steps[0]?.note).toBeTruthy();
  });
});

function fakeSession(body: unknown) {
  const reqs: Req[] = [];
  const http: LcuHttp = {
    get: (path) => {
      reqs.push({ method: 'GET', path });
      return Promise.resolve({ status: 200, body });
    },
    request: (method, path, b) => {
      reqs.push({ method, path, body: b });
      return Promise.resolve({ status: 204, body: null });
    },
  };
  return { http, reqs };
}

describe('probeHover', () => {
  it('onaysız ConfirmationRequired, istek yok', async () => {
    const f = fakeSession({});
    await expect(probeHover(f.http, { confirmed: false, championId: 1 })).rejects.toBeInstanceOf(
      ConfirmationRequired,
    );
    expect(f.reqs).toEqual([]);
  });

  it('sıradaki aksiyona yalnızca { championId } PATCH eder', async () => {
    const f = fakeSession({
      localPlayerCellId: 2,
      actions: [
        [
          { id: 1, actorCellId: 0, isInProgress: true, type: 'pick' },
          { id: 5, actorCellId: 2, isInProgress: false, type: 'pick' },
        ],
        [{ id: 7, actorCellId: 2, isInProgress: true, type: 'pick', completed: false }],
      ],
    });
    const report = await probeHover(f.http, { confirmed: true, championId: 103 });
    const patches = f.reqs.filter((r) => r.method !== 'GET');
    expect(patches).toEqual([
      {
        method: 'PATCH',
        path: '/lol-champ-select/v1/session/actions/7',
        body: { championId: 103 },
      },
    ]);
    expect(Object.keys(patches[0]!.body as object)).toEqual(['championId']);
    expect(report.steps.some((s) => s.name === 'hover')).toBe(true);
  });

  it('localPlayerCellId sayı değilse PATCH atılmaz', async () => {
    const f = fakeSession({
      actions: [[{ id: 5, isInProgress: true }]],
    });
    await probeHover(f.http, { confirmed: true, championId: 1 });
    expect(f.reqs.filter((r) => r.method !== 'GET')).toEqual([]);
  });

  it('aksiyon yoksa PATCH atılmaz, no-action-in-progress notu', async () => {
    const f = fakeSession({
      localPlayerCellId: 2,
      actions: [[{ id: 5, actorCellId: 2, isInProgress: false }]],
    });
    const report = await probeHover(f.http, { confirmed: true, championId: 103 });
    expect(f.reqs.filter((r) => r.method !== 'GET')).toEqual([]);
    expect(report.steps.some((s) => s.note === 'no-action-in-progress')).toBe(true);
  });
});
