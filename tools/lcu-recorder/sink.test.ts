import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createJsonlSink, type RecordLine } from './sink';

describe('createJsonlSink', () => {
  it('her yazımı bir JSON satırı olarak dosyaya yazar ve çift close hata vermez', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sink-'));
    const file = join(dir, 'a.jsonl');
    const sink = createJsonlSink(file);
    const a: RecordLine = { t: 1, kind: 'snapshot', uri: '/x', status: 200, data: { a: 1 } };
    const b: RecordLine = { t: 2, kind: 'event', uri: '/y', eventType: 'Update', data: [1, 2] };
    sink.write(a);
    sink.write(b);
    await sink.close();
    await sink.close();
    const lines = (await readFile(file, 'utf8')).split('\n').filter((l) => l !== '');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] as string)).toEqual(a);
    expect(JSON.parse(lines[1] as string)).toEqual(b);
  });

  it('akış hatasından sonra close() hatayla reddeder (işlenmemiş reddetme olmadan, tekrar çağrıda da)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sink-'));
    const sink = createJsonlSink(join(dir, 'yok-klasor', 'a.jsonl'));
    sink.write({ t: 1, kind: 'event', uri: '/x' });
    await new Promise((r) => setTimeout(r, 50));
    await expect(sink.close()).rejects.toThrow(/ENOENT/);
    await expect(sink.close()).rejects.toThrow(/ENOENT/);
  });
});
