import { describe, expect, it } from 'vitest';
import type { HttpResponse, LcuEvent, LcuHttp, LcuSocket } from '../../src/main/core/lcu/types';
import { startRecording } from './recorder';
import type { RecordLine, RecordSink } from './sink';
import { createSanitizer } from './sanitize';

const PHASE = '/lol-gameflow/v1/gameflow-phase';

function setup(
  opts: {
    paths?: string[];
    failOn?: string;
    hold?: boolean;
    sanitize?: (v: unknown) => unknown;
    sinkClose?: () => Promise<void>;
    log?: (m: string) => void;
  } = {},
) {
  const paths = opts.paths ?? [PHASE, '/a', '/b'];
  const gets: string[] = [];
  const releases: Array<() => void> = [];
  const http: LcuHttp = {
    get: (path) => {
      gets.push(path);
      if (path === opts.failOn) return Promise.reject(new Error('boom'));
      const res: HttpResponse = { status: 200, body: { summonerName: 'Real', path } };
      if (!opts.hold) return Promise.resolve(res);
      return new Promise((resolve) => releases.push(() => resolve(res)));
    },
    request: () => Promise.reject(new Error('unused')),
  };
  let listener: ((e: LcuEvent) => void) | undefined;
  let closeCb: (() => void) | undefined;
  const socket: LcuSocket = {
    onEvent: (cb) => {
      listener = cb;
      return () => {
        listener = undefined;
      };
    },
    onClose: (cb) => {
      closeCb = cb;
      return () => {};
    },
    close: () => {},
  };
  const lines: RecordLine[] = [];
  let closes = 0;
  const sink: RecordSink = {
    write: (l) => lines.push(l),
    close: () => {
      closes += 1;
      return opts.sinkClose?.() ?? Promise.resolve();
    },
  };
  let now = 100;
  const rec = startRecording({
    http,
    socket,
    sink,
    sanitize: opts.sanitize ?? createSanitizer(),
    ...(opts.log === undefined ? {} : { log: opts.log }),
    clock: () => now++,
    snapshotPaths: paths,
    eventPrefixes: ['/lol-gameflow', '/lol-lobby'],
  });
  return {
    rec,
    gets,
    lines,
    releases,
    closes: () => closes,
    emit: (e: LcuEvent) => listener?.(e),
    closeSocket: () => closeCb?.(),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const ev = (uri: string, eventType: LcuEvent['eventType'] = 'Update'): LcuEvent => ({
  uri,
  eventType,
  data: { summonerName: 'Real' },
});

describe('startRecording', () => {
  it('başlangıçta her yol için bir snapshot satırı yazar', async () => {
    const s = setup();
    await tick();
    expect(s.gets).toEqual([PHASE, '/a', '/b']);
    expect(s.lines.filter((l) => l.kind === 'snapshot')).toHaveLength(3);
    expect(s.lines[0]).toMatchObject({ kind: 'snapshot', uri: PHASE, status: 200 });
  });

  it('yalnızca önek eşleşen olayları yazar', async () => {
    const s = setup();
    await tick();
    s.emit(ev('/lol-other/v1/x'));
    s.emit(ev('/lol-lobby/v2/lobby', 'Create'));
    const events = s.lines.filter((l) => l.kind === 'event');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ uri: '/lol-lobby/v2/lobby', eventType: 'Create' });
  });

  it('faz Update olayı yeni tur başlatır; faz dışı olaylar GET üretmez (polling yok)', async () => {
    const s = setup();
    await tick();
    expect(s.gets).toHaveLength(3);
    for (let i = 0; i < 50; i++) s.emit(ev('/lol-lobby/v2/lobby'));
    await tick();
    expect(s.gets).toHaveLength(3);
    s.emit(ev(PHASE));
    await tick();
    expect(s.gets).toHaveLength(6);
  });

  it('süren tur varken gelen faz olayı çakışan tur başlatmaz', async () => {
    const s = setup({ hold: true });
    await tick();
    s.emit(ev(PHASE));
    s.emit(ev(PHASE));
    await tick();
    expect(s.gets).toHaveLength(1);
    while (s.releases.length > 0) {
      s.releases.shift()?.();
      await tick();
    }
    await tick();
    expect(s.gets).toHaveLength(6);
  });

  it('tek GET hatası status 0 + error satırı olur, diğerleri sürer', async () => {
    const s = setup({ failOn: '/a' });
    await tick();
    const snaps = s.lines.filter((l) => l.kind === 'snapshot');
    expect(snaps).toHaveLength(3);
    expect(snaps.find((l) => l.uri === '/a')).toMatchObject({ status: 0, error: 'boom' });
    expect(snaps.find((l) => l.uri === '/b')).toMatchObject({ status: 200 });
  });

  it('yazılan veri sanitize edilir', async () => {
    const s = setup();
    await tick();
    s.emit(ev('/lol-lobby/v2/lobby'));
    for (const l of s.lines) {
      expect(JSON.stringify(l)).not.toContain('Real');
    }
    expect(JSON.stringify(s.lines[0])).toContain('Player-');
  });

  it('soket kapanınca done çözülür, sink bir kez kapanır; stop sonra/iki kez hata vermez', async () => {
    const s = setup();
    await tick();
    s.closeSocket();
    await s.rec.done;
    expect(s.closes()).toBe(1);
    await s.rec.stop();
    await s.rec.stop();
    expect(s.closes()).toBe(1);
  });

  it('stop() done çözer ve sink bir kez kapanır', async () => {
    const s = setup();
    await tick();
    await s.rec.stop();
    await s.rec.stop();
    await s.rec.done;
    expect(s.closes()).toBe(1);
  });

  it('sanitize hata fırlatırsa olay yolu çökmez, hata satırı yazılır, kayıt sürer', async () => {
    let calls = 0;
    const s = setup({
      paths: [],
      sanitize: (v) => {
        calls += 1;
        if (calls === 1) throw new Error('sanitize patladı');
        return v;
      },
    });
    await tick();
    expect(() => s.emit(ev('/lol-lobby/v2/lobby'))).not.toThrow();
    expect(s.lines[0]).toMatchObject({
      kind: 'event',
      uri: '/lol-lobby/v2/lobby',
      error: 'sanitize patladı',
    });
    expect(s.lines[0]).not.toHaveProperty('data');
    s.emit(ev('/lol-lobby/v2/lobby'));
    expect(s.lines).toHaveLength(2);
    expect(s.lines[1]).toMatchObject({ data: { summonerName: 'Real' } });
  });

  it('sanitize snapshot sırasında fırlatırsa error satırı olur ve tur sürer', async () => {
    const s = setup({
      sanitize: () => {
        throw new Error('hep patlar');
      },
    });
    await tick();
    const snaps = s.lines.filter((l) => l.kind === 'snapshot');
    expect(snaps).toHaveLength(3);
    expect(snaps.every((l) => l.error === 'hep patlar')).toBe(true);
  });

  it('sink.close reddederse stop() reddeder, done yine çözülür; soket kapanışında işlenmemiş reddetme olmaz', async () => {
    const logs: string[] = [];
    const s = setup({
      sinkClose: () => Promise.reject(new Error('disk dolu')),
      log: (m) => logs.push(m),
    });
    await tick();
    s.closeSocket();
    await s.rec.done;
    await tick();
    expect(logs.join('\n')).toContain('disk dolu');
    await expect(s.rec.stop()).rejects.toThrow('disk dolu');
  });
});
