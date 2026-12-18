import { LCU_QUERY_PATHS, type LcuQueryPath } from '../../shared/ipc';
import type { LcuHttp } from '../core/lcu/types';

export type LcuQueryResult = { ok: boolean; data?: unknown };

const isAllowed = (path: unknown): path is LcuQueryPath =>
  typeof path === 'string' && (LCU_QUERY_PATHS as readonly string[]).includes(path);

/** Read-only LCU query limited to the whitelisted GET paths. Never throws. */
export function createLcuQuery(
  http: () => LcuHttp | null,
): (path: unknown) => Promise<LcuQueryResult> {
  return async (path) => {
    if (!isAllowed(path)) return { ok: false };
    const client = http();
    if (!client) return { ok: false };
    try {
      const res = await client.get(path);
      return res.status === 200 ? { ok: true, data: res.body } : { ok: false };
    } catch {
      return { ok: false };
    }
  };
}
