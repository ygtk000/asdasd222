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

export type Rejection =
  | 'listede-yok'
  | 'takım-yasağı'
  | 'rakip-yasağı'
  | 'takım-arkadaşı-seçti'
  | 'rakip-seçti'
  | 'takım-arkadaşı-hover';

type DecideKind = 'pick' | 'ban';

/**
 * Why a candidate cannot be used (null when it can). Single source of truth: the
 * choosers skip with it and the diagnostics print it. `allowed` is the client's
 * pickable / bannable set.
 */
export function classifyCandidate(
  kind: DecideKind,
  view: ChampSelectView,
  id: number,
  allowed: ReadonlySet<number>,
): Rejection | null {
  if (view.teamBans.includes(id)) return 'takım-yasağı';
  if (view.enemyBans.includes(id)) return 'rakip-yasağı';
  if (view.teammatePicks.includes(id)) return 'takım-arkadaşı-seçti';
  if (view.enemyPicks.includes(id)) return 'rakip-seçti';
  if (kind === 'ban' && view.disallowTeammateHoverBan && view.teammateIntents.includes(id)) {
    return 'takım-arkadaşı-hover';
  }
  if (!allowed.has(id)) return 'listede-yok';
  return null;
}

const ID_CAP = 15;
const capIds = (ids: number[]): string =>
  `[${ids.slice(0, ID_CAP).join(',')}${ids.length > ID_CAP ? `,…+${ids.length - ID_CAP}` : ''}]`;

/** One diagnostic line explaining why every candidate was rejected. */
export function explainCandidates(
  i: Priorities & { kind: DecideKind; allowed: ReadonlySet<number>; blind: boolean },
): string {
  const roleList = !i.blind && i.role !== '' ? i.byRole[i.role] : [];
  const unique = [...new Set([...roleList, ...i.general])];
  const listName = i.kind === 'ban' ? 'bannable' : 'pickable';
  const reasons = unique.slice(0, ID_CAP * 2).map((id) => {
    const why = classifyCandidate(i.kind, i.view, id, i.allowed);
    return `${id}=${why === 'listede-yok' ? `listede-yok(${listName})` : (why ?? 'uygun')}`;
  });
  return (
    `tanı: aday bulunamadı (${i.kind === 'ban' ? 'yasak' : 'seçim'}): ` +
    `pozisyon=${i.role === '' ? '-' : i.role} rol=${capIds(roleList)} genel=${capIds(i.general)} ` +
    `listeBoyutu=${i.allowed.size} nedenler: ${reasons.length > 0 ? reasons.join(', ') : '(aday yok)'}`
  );
}

export function choosePick(
  i: Priorities & { pickable: ReadonlySet<number>; blind: boolean },
): { championId: number; warnings: string[] } | null {
  const warnings: string[] = [];
  for (const id of candidates(i, !i.blind)) {
    const why = classifyCandidate('pick', i.view, id, i.pickable);
    if (why === 'listede-yok') {
      warnings.push(`Şampiyon ${id} sahip değilsin veya seçilemiyor`);
      continue;
    }
    if (why) continue;
    return { championId: id, warnings };
  }
  return null;
}

export function chooseBan(
  i: Priorities & { bannable: ReadonlySet<number> },
): { championId: number } | null {
  const id = candidates(i, true).find(
    (c) => classifyCandidate('ban', i.view, c, i.bannable) === null,
  );
  return id === undefined ? null : { championId: id };
}

export function lockDelayMs(i: { timeLeftMs: number; secondsBefore: number }): number | null {
  if (!Number.isFinite(i.timeLeftMs) || i.timeLeftMs <= 0) return null;
  const lead = i.secondsBefore * 1000;
  return i.timeLeftMs > lead ? i.timeLeftMs - lead : i.timeLeftMs / 2;
}

/** A snapshot older than this is not trusted to carry a usable age. */
const MAX_SNAPSHOT_AGE_MS = 120_000;

/**
 * The time really left in the phase: `timeLeftMs` is a snapshot taken at `view.nowMs`
 * (client clock), so the time elapsed since then is subtracted. An unrelated or missing
 * `nowMs` leaves `timeLeftMs` unchanged.
 */
export function remainingMs(
  view: Pick<ChampSelectView, 'timeLeftMs' | 'nowMs'>,
  now: number,
): number {
  const age = now - view.nowMs;
  if (!(view.nowMs > 0) || age < 0 || age > MAX_SNAPSHOT_AGE_MS) return view.timeLeftMs;
  return view.timeLeftMs - Math.min(Math.max(age, 0), Math.max(view.timeLeftMs, 0));
}
