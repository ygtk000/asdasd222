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
export interface PerkInfo {
  name: string;
  desc?: string;
}
export interface RuneStylesState {
  /** null = unavailable (client offline, unexpected answer) or still loading. */
  styles: RuneStyle[] | null;
  loading: boolean;
  /** Perk id -> name/description from `/lol-perks/v1/perks`; empty when unavailable. */
  perkNames: Map<number, PerkInfo>;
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

function parsePerks(data: unknown): Map<number, PerkInfo> {
  const out = new Map<number, PerkInfo>();
  if (!Array.isArray(data)) return out;
  for (const p of data as unknown[]) {
    if (typeof p !== 'object' || p === null) continue;
    const r = p as { id?: unknown; name?: unknown; shortDesc?: unknown };
    if (typeof r.id !== 'number' || typeof r.name !== 'string' || r.name === '') continue;
    out.set(r.id, {
      name: r.name,
      ...(typeof r.shortDesc === 'string' && r.shortDesc !== '' && { desc: r.shortDesc }),
    });
  }
  return out;
}

const EMPTY_PERKS = new Map<number, PerkInfo>();

/** `refreshKey` (e.g. the connection state) re-queries the styles when it changes. */
export function useRuneStyles(api: Bridge, refreshKey?: unknown): RuneStylesState {
  const [state, setState] = useState<RuneStylesState>({
    styles: null,
    loading: true,
    perkNames: EMPTY_PERKS,
  });
  useEffect(() => {
    let alive = true;
    const done = (styles: RuneStyle[] | null, perkNames: Map<number, PerkInfo>, error?: string) => {
      if (alive) setState({ styles, loading: false, perkNames, ...(error ? { error } : {}) });
    };
    // Perk names are optional: a failed perks query only means chips show ids.
    const perksP = api.queryLcu('/lol-perks/v1/perks').then(
      (res) => (res.ok ? parsePerks(res.data) : EMPTY_PERKS),
      () => EMPTY_PERKS,
    );
    const stylesP = api.queryLcu('/lol-perks/v1/styles').then(
      (res) => (res.ok ? parseStyles(res.data) : null),
      () => null,
    );
    void Promise.all([stylesP, perksP]).then(([styles, perks]) =>
      done(styles, perks, styles ? undefined : 'unavailable'),
    );
    return () => {
      alive = false;
    };
  }, [api, refreshKey]);
  return state;
}
