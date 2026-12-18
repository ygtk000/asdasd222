import { describe, expect, it } from 'vitest';
import type { HttpResponse, LcuHttp, LcuSocket } from '../../src/main/core/lcu/types';
import { defaultOutDir, parseCliArgs, run, UsageError } from './cli';

describe('parseCliArgs', () => {
  it('parses commands', () => {
    expect(parseCliArgs(['record'])).toEqual({ name: 'record' });
    expect(parseCliArgs(['record', '--out', 'x'])).toEqual({ name: 'record', out: 'x' });
    expect(parseCliArgs(['dump-api'])).toEqual({ name: 'dump-api' });
    expect(parseCliArgs(['explore', '/lol-perks/v1/pages'])).toEqual({
      name: 'explore',
      path: '/lol-perks/v1/pages',
    });
    expect(parseCliArgs(['probe-runes', '--yes'])).toEqual({ name: 'probe-runes', yes: true });
    expect(parseCliArgs(['probe-runes'])).toEqual({ name: 'probe-runes', yes: false });
    expect(parseCliArgs(['probe-hover', '--champion', '103', '--yes'])).toEqual({
      name: 'probe-hover',
      yes: true,
      championId: 103,
    });
  });

  it('throws Turkish UsageError on bad input', () => {
    expect(() => parseCliArgs(['nope'])).toThrow(UsageError);
    expect(() => parseCliArgs([])).toThrow(/Kullanım/);
    expect(() => parseCliArgs(['probe-hover', '--yes'])).toThrow(UsageError);
    expect(() => parseCliArgs(['probe-hover', '--champion', 'abc'])).toThrow(UsageError);
    expect(() => parseCliArgs(['explore'])).toThrow(UsageError);
  });

  it('bilinmeyen -- bayraklarını reddeder, --out= ve --champion= biçimlerini kabul eder', () => {
    expect(() => parseCliArgs(['record', '--bilinmeyen'])).toThrow(UsageError);
    expect(() => parseCliArgs(['probe-runes', '--yes', '--force'])).toThrow(/--force/);
    expect(() => parseCliArgs(['explore', '/x', '--outt', 'a'])).toThrow(UsageError);
    expect(parseCliArgs(['record', '--out=dir'])).toEqual({ name: 'record', out: 'dir' });
    expect(parseCliArgs(['probe-hover', '--champion=103', '--yes'])).toEqual({
      name: 'probe-hover',
      yes: true,
      championId: 103,
    });
    expect(() => parseCliArgs(['record', '--out='])).toThrow(UsageError);
  });
});

describe('defaultOutDir', () => {
  it('has no colon', () => {
    const dir = defaultOutDir(new Date('2026-12-18T12:00:00Z'));
    expect(dir).toBe('recordings/2026-12-18T12-00-00Z');
    expect(dir).not.toContain(':');
  });
});

function makeDeps(overrides: Record<string, unknown> = {}) {
  const logs: string[] = [];
  let socketCloses = 0;
  const requests: string[] = [];
  let created = 0;
  const http: LcuHttp = {
    async get(path): Promise<HttpResponse> {
      requests.push(`GET ${path}`);
      return { status: 404, body: null };
    },
    async request(method, path): Promise<HttpResponse> {
      requests.push(`${method} ${path}`);
      return { status: 404, body: null };
    },
  };
  let closeCb: () => void = () => {};
  const socket: LcuSocket = {
    onEvent: () => () => {},
    onClose: (cb) => {
      closeCb = cb;
      return () => {};
    },
    close: () => {
      socketCloses += 1;
    },
  };
  const deps = {
    discover: async () => ({ port: 1, token: 't' }),
    createHttp: () => {
      created++;
      return http;
    },
    connectSocket: async () => {
      created++;
      return socket;
    },
    now: () => new Date('2026-12-18T12:00:00Z'),
    log: (m: string) => logs.push(m),
    onSigint: () => () => {},
    ...overrides,
  };
  return {
    deps,
    logs,
    requests,
    created: () => created,
    close: () => closeCb(),
    socketCloses: () => socketCloses,
  };
}

describe('run', () => {
  it('exits 2 when client not running', async () => {
    const t = makeDeps({ discover: async () => null });
    expect(await run(['record'], t.deps)).toBe(2);
    expect(t.logs.join('\n')).toContain('LoL istemcisi bulunamadı');
    expect(t.created()).toBe(0);
    expect(t.requests).toEqual([]);
  });

  it('exits 1 on usage error', async () => {
    const t = makeDeps();
    expect(await run(['nope'], t.deps)).toBe(1);
    expect(t.created()).toBe(0);
  });

  it('refuses mutating probes without --yes', async () => {
    for (const argv of [['probe-runes'], ['probe-hover', '--champion', '1']]) {
      const t = makeDeps();
      expect(await run(argv, t.deps)).toBe(1);
      expect(t.requests).toEqual([]);
      expect(t.created()).toBe(0);
    }
  });

  it('record returns 0 when socket closes', async () => {
    const t = makeDeps({ outRoot: undefined });
    const out = `${process.env['TMPDIR'] ?? '/tmp'}/lcu-cli-test-${Date.now()}`;
    const p = run(['record', '--out', out], t.deps);
    await new Promise((r) => setTimeout(r, 50));
    t.close();
    expect(await p).toBe(0);
    expect(t.logs.join('\n')).toContain(out);
  });

  it('record stops on SIGINT with 0', async () => {
    let fire: () => void = () => {};
    const t = makeDeps({
      onSigint: (cb: () => void) => {
        fire = cb;
        return () => {};
      },
    });
    const out = `${process.env['TMPDIR'] ?? '/tmp'}/lcu-cli-test-sig-${Date.now()}`;
    const p = run(['record', '--out', out], t.deps);
    await new Promise((r) => setTimeout(r, 50));
    fire();
    expect(await p).toBe(0);
  });

  it('record sırasında hata olsa da soket kapatılır ve SIGINT aboneliği bırakılır', async () => {
    const t = makeDeps({
      onSigint: () => {
        throw new Error('abonelik patladı');
      },
    });
    const out = `${process.env['TMPDIR'] ?? '/tmp'}/lcu-cli-test-err-${Date.now()}`;
    await expect(run(['record', '--out', out], t.deps)).rejects.toThrow('abonelik patladı');
    expect(t.socketCloses()).toBeGreaterThanOrEqual(1);
  });

  it('record normal bitişte soketi kapatır ve aboneliği bırakır', async () => {
    let unsubscribed = 0;
    const t = makeDeps({
      onSigint: () => () => {
        unsubscribed += 1;
      },
    });
    const out = `${process.env['TMPDIR'] ?? '/tmp'}/lcu-cli-test-ok-${Date.now()}`;
    const p = run(['record', '--out', out], t.deps);
    await new Promise((r) => setTimeout(r, 50));
    t.close();
    expect(await p).toBe(0);
    expect(unsubscribed).toBe(1);
    expect(t.socketCloses()).toBeGreaterThanOrEqual(1);
  });
});
