import type { EngineContext } from '../../shared/module';

export const RETRY_MS = 500;
const MAX_RETRIES = 2;

export interface Request {
  method: 'POST' | 'PATCH';
  path: string;
  body?: unknown;
}

export interface SendResult {
  ok: boolean;
  error?: string;
}

/**
 * Sends one request, retrying at most MAX_RETRIES times while the deadline allows
 * and `alive()` stays true. Any 2xx counts as success.
 */
export async function sendWithRetry(
  ctx: EngineContext,
  req: Request,
  opts: { deadline: number; alive: () => boolean },
): Promise<SendResult> {
  let error = '';
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const http = ctx.http();
      if (!http) throw new Error('İstemci bağlı değil');
      const res = await http.request(req.method, req.path, req.body);
      if (res.status >= 200 && res.status < 300) return { ok: true };
      error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    if (attempt === MAX_RETRIES || !opts.alive() || ctx.now() + RETRY_MS >= opts.deadline) break;
    await new Promise<void>((resolve) => {
      ctx.setTimer(resolve, RETRY_MS);
    });
    if (!opts.alive()) break;
  }
  return { ok: false, error };
}
