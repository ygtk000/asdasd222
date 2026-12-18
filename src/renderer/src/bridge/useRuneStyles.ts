import { useEffect, useState } from 'react';
import type { Bridge } from '../../../shared/ipc';

export interface RuneSlot {
  type: string;
  perks: number[];
}
export interface RuneStyle {
  id: number;
  name: string;
  slots: RuneSlot[];
}
export interface RuneStylesState {
  /** null = unavailable (client offline, unexpected answer) or still loading. */
  styles: RuneStyle[] | null;
  loading: boolean;
  error?: string;
}

function parseStyles(data: unknown): RuneStyle[] | null {
  if (!Array.isArray(data)) return null;
  const out: RuneStyle[] = [];
  for (const s of data as unknown[]) {
    if (typeof s !== 'object' || s === null) continue;
    const r = s as { id?: unknown; name?: unknown; slots?: unknown };
    if (typeof r.id !== 'number' || typeof r.name !== 'string' || !Array.isArray(r.slots)) continue;
    const slots: RuneSlot[] = [];
    for (const sl of r.slots as unknown[]) {
      if (typeof sl !== 'object' || sl === null) continue;
      const x = sl as { type?: unknown; perks?: unknown };
      if (typeof x.type !== 'string' || !Array.isArray(x.perks)) continue;
      slots.push({
        type: x.type,
        perks: (x.perks as unknown[]).filter((p): p is number => typeof p === 'number'),
      });
    }
    out.push({ id: r.id, name: r.name, slots });
  }
  return out.length > 0 ? out : null;
}

/** `refreshKey` (e.g. the connection state) re-queries the styles when it changes. */
export function useRuneStyles(api: Bridge, refreshKey?: unknown): RuneStylesState {
  const [state, setState] = useState<RuneStylesState>({ styles: null, loading: true });
  useEffect(() => {
    let alive = true;
    const done = (styles: RuneStyle[] | null, error?: string) => {
      if (alive) setState({ styles, loading: false, ...(error ? { error } : {}) });
    };
    void api.queryLcu('/lol-perks/v1/styles').then(
      (res) => {
        const styles = res.ok ? parseStyles(res.data) : null;
        done(styles, styles ? undefined : 'unavailable');
      },
      () => done(null, 'unavailable'),
    );
    return () => {
      alive = false;
    };
  }, [api, refreshKey]);
  return state;
}
