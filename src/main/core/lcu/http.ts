import { Agent, request } from 'node:https';
import type { HttpResponse, LcuCredentials, LcuHttp } from './types';

const LOOPBACK = '127.0.0.1';

export function createLcuHttp(creds: LcuCredentials): LcuHttp {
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
      const req = request(
        { host: LOOPBACK, port: creds.port, path, method, headers, agent },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('error', reject);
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
            resolve({ status: res.statusCode ?? 0, body: parsed });
          });
        },
      );
      req.on('error', reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });

  return {
    get: (path) => send('GET', path),
    request: (method, path, body) => send(method, path, body),
  };
}
