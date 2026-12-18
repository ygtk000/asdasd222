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
  /** HTTP status of the last attempt, when one was received. */
  status?: number;
  /** First 200 chars of the last response body. */
  bodySnippet?: string;
}

const MODULE = 'champ-select';

export const bodySnippet = (body: unknown): string => {
  if (body === null || body === undefined || body === '') return '';
  let text: string;
  try {
    text = typeof body === 'string' ? body : (JSON.stringify(body) ?? '');
  } catch {
    text = String(body);
  }
  return text.slice(0, 200);
};

/** One diagnostic line per request: status and (for non-2xx) the body start. */
export function describeResponse(status: number, body: unknown): string {
  if (status >= 200 && status < 300) {
    return `HTTP ${status} (2xx${bodySnippet(body) === '' ? ', gövde boş' : ''})`;
  }
  const snip = bodySnippet(body);
  return `HTTP ${status} gövde: ${snip === '' ? '(boş)' : snip}`;
}

export function logRequest(
  ctx: EngineContext,
  method: string,
  path: string,
  outcome: { status: number; body: unknown } | { error: string },
  phase?: string,
): void {
  const what =
    'error' in outcome
      ? `istisna: ${outcome.error}`
      : describeResponse(outcome.status, outcome.body);
  ctx.log.add({
    module: MODULE,
    level: 'info',
    message: `tanı: ${method} ${path} → ${what} faz=${phase ?? '?'}`,
  });
}

/**
 * Sends one request, retrying at most MAX_RETRIES times while the deadline allows
 * and `alive()` stays true. Any 2xx counts as success.
 */
export async function sendWithRetry(
  ctx: EngineContext,
  req: Request,
  opts: { deadline: number; alive: () => boolean; phase?: string },
): Promise<SendResult> {
  let error = '';
  let status: number | undefined;
  let snippet: string | undefined;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const http = ctx.http();
      if (!http) throw new Error('İstemci bağlı değil');
      const res = await http.request(req.method, req.path, req.body);
      logRequest(ctx, req.method, req.path, res, opts.phase);
      status = res.status;
      snippet = bodySnippet(res.body);
      if (res.status >= 200 && res.status < 300) return { ok: true, status, bodySnippet: snippet };
      error = `HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      status = undefined;
      snippet = undefined;
      logRequest(ctx, req.method, req.path, { error }, opts.phase);
    }
    if (attempt === MAX_RETRIES || !opts.alive() || ctx.now() + RETRY_MS >= opts.deadline) break;
    await new Promise<void>((resolve) => {
      ctx.setTimer(resolve, RETRY_MS);
    });
    if (!opts.alive()) break;
  }
  return { ok: false, error, status, bodySnippet: snippet };
}
