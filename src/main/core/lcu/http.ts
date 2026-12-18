import { Agent, request } from 'node:https';
import type { HttpResponse, LcuCredentials, LcuHttp } from './types';

const LOOPBACK = '127.0.0.1';

export const DEFAULT_HTTP_TIMEOUT_MS = 8000;

/** `timeoutMs`: isteğin toplam süre sınırı; aşımda istek iptal edilir ve söz reddedilir. */
export function createLcuHttp(creds: LcuCredentials, opts: { timeoutMs?: number } = {}): LcuHttp {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  // Riot'un self-signed sertifikası: doğrulama yalnızca bu loopback ajanında kapalı.
  const agent = new Agent({ rejectUnauthorized: false });
  const auth = `Basic ${Buffer.from(`riot:${creds.token}`).toString('base64')}`;

  const send = (method: string, path: string, body?: unknown): Promise<HttpResponse> =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers: Record<string, string | number> = {
        Authorization: auth,
        Accept: 'application/json',
      };
      if (payload !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      const timerRef: { current?: NodeJS.Timeout } = {};
      const done =
        <T>(fn: (v: T) => void) =>
        (v: T) => {
          clearTimeout(timerRef.current);
          fn(v);
        };
      const ok = done(resolve);
      const fail = done(reject);
      const req = request(
        { host: LOOPBACK, port: creds.port, path, method, headers, agent },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('error', fail);
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let parsed: unknown;
            if (text !== '') {
              try {
                parsed = JSON.parse(text);
              } catch {
                parsed = text;
              }
            }
            ok({ status: res.statusCode ?? 0, body: parsed });
          });
        },
      );
      req.on('error', fail);
      timerRef.current = setTimeout(() => {
        req.destroy(
          new Error(`LCU isteği zaman aşımına uğradı (${timeoutMs} ms): ${method} ${path}`),
        );
      }, timeoutMs);
      if (payload !== undefined) req.write(payload);
      req.end();
    });

  return {
    get: (path) => send('GET', path),
    request: (method, path, body) => send(method, path, body),
  };
}
