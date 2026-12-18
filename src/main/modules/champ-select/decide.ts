import type { Role } from '../../storage/settings';
import type { ChampSelectView } from './session';

interface Priorities {
  view: ChampSelectView;
  role: Role | '';
  byRole: Record<Role, number[]>;
  general: number[];
}

/** Role list first (when a role is known and the list is non-empty), then general. */
function candidates(i: Priorities, useRole: boolean): number[] {
  const roleList = useRole && i.role !== '' ? i.byRole[i.role] : [];
  return [...roleList, ...i.general];
}

function taken(view: ChampSelectView): Set<number> {
  return new Set([...view.teamBans, ...view.enemyBans, ...view.teammatePicks, ...view.enemyPicks]);
}

export function choosePick(
  i: Priorities & { pickable: ReadonlySet<number>; blind: boolean },
): { championId: number; warnings: string[] } | null {
  const blocked = taken(i.view);
  const warnings: string[] = [];
  for (const id of candidates(i, !i.blind)) {
    if (blocked.has(id)) continue;
    if (!i.pickable.has(id)) {
      warnings.push(`Şampiyon ${id} sahip değilsin veya seçilemiyor`);
      continue;
    }
    return { championId: id, warnings };
  }
  return null;
}

export function chooseBan(
  i: Priorities & { bannable: ReadonlySet<number> },
): { championId: number } | null {
  const blocked = taken(i.view);
  const hovered = new Set(i.view.disallowTeammateHoverBan ? i.view.teammateIntents : []);
  const id = candidates(i, true).find(
    (c) => i.bannable.has(c) && !blocked.has(c) && !hovered.has(c),
  );
  return id === undefined ? null : { championId: id };
}

export function lockDelayMs(i: { timeLeftMs: number; secondsBefore: number }): number | null {
  if (!Number.isFinite(i.timeLeftMs) || i.timeLeftMs <= 0) return null;
  const lead = i.secondsBefore * 1000;
  return i.timeLeftMs > lead ? i.timeLeftMs - lead : i.timeLeftMs / 2;
}
