import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HttpResponse, LcuHttp } from '../../src/main/core/lcu/types';
import { createSanitizer } from './sanitize';

const API_SOURCES: ReadonlyArray<{ name: string; path: string }> = [
  { name: 'openapi', path: '/swagger/v3/openapi.json' },
  { name: 'swagger', path: '/swagger/v2/swagger.json' },
  { name: 'help', path: '/help' },
];

async function safeGet(http: LcuHttp, path: string): Promise<HttpResponse> {
  try {
    return await http.get(path);
  } catch {
    return { status: 0, body: null };
  }
}

export async function dumpApi(
  http: LcuHttp,
  outDir: string,
): Promise<{ file: string; sourcePath: string } | null> {
  const sanitize = createSanitizer();
  for (const { name, path } of API_SOURCES) {
    const res = await safeGet(http, path);
    if (res.status !== 200) continue;
    const file = join(outDir, `api-${name}.json`);
    writeFileSync(file, JSON.stringify(sanitize(res.body), null, 2), 'utf8');
    return { file, sourcePath: path };
  }
  return null;
}

/** Yalnızca GET atar; yanıtı sanitize edip yazar. Yazılan dosya yolunu döner. */
export async function explore(http: LcuHttp, path: string, outDir: string): Promise<string> {
  const sanitize = createSanitizer();
  const res = await safeGet(http, path);
  const safeName = path.replace(/[^A-Za-z0-9._-]/g, '_');
  const file = join(outDir, `explore-${safeName}.json`);
  writeFileSync(
    file,
    JSON.stringify({ path, status: res.status, body: sanitize(res.body) }, null, 2),
    'utf8',
  );
  return file;
}
