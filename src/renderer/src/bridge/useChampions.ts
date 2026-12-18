import { useEffect, useState } from 'react';
import type { Bridge, ChampionInfo } from '../../../shared/ipc';

export interface ChampionsState {
  champions: ChampionInfo[];
  /** null = unknown (client offline or unexpected answer): show no ownership warnings. */
  ownedIds: Set<number> | null;
  loading: boolean;
}

function parseOwned(res: { ok: boolean; data?: unknown }): Set<number> | null {
  if (!res.ok || !Array.isArray(res.data)) return null;
  const ids = new Set<number>();
  for (const e of res.data as unknown[]) {
    if (typeof e !== 'object' || e === null) continue;
    const r = e as { id?: unknown; ownership?: { owned?: unknown } };
    if (typeof r.id === 'number' && r.ownership?.owned === true) ids.add(r.id);
  }
  return ids;
}

/** `refreshKey` (e.g. the connection state) re-queries the owned list when it changes. */
export function useChampions(api: Bridge, refreshKey?: unknown): ChampionsState {
  const [champions, setChampions] = useState<ChampionInfo[]>([]);
  const [ownedIds, setOwnedIds] = useState<Set<number> | null>(null);
  const [champsDone, setChampsDone] = useState(false);
  const [ownedDone, setOwnedDone] = useState(false);

  useEffect(() => {
    let alive = true;
    void api.getChampions().then(
      (c) => {
        if (!alive) return;
        setChampions(c);
        setChampsDone(true);
      },
      () => alive && setChampsDone(true),
    );
    return () => {
      alive = false;
    };
  }, [api]);

  useEffect(() => {
    let alive = true;
    void api.queryLcu('/lol-champions/v1/owned-champions-minimal').then(
      (res) => {
        if (!alive) return;
        setOwnedIds(parseOwned(res));
        setOwnedDone(true);
      },
      () => {
        if (!alive) return;
        setOwnedIds(null);
        setOwnedDone(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [api, refreshKey]);

  return { champions, ownedIds, loading: !champsDone || !ownedDone };
}
