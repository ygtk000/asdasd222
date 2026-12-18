import type { Role } from '../../storage/settings';

export interface ActionView {
  actionId: number;
  championId: number;
  inProgress: boolean;
  completed: boolean;
}

export interface ChampSelectView {
  phase: string;
  timeLeftMs: number;
  nowMs: number;
  isInfinite: boolean;
  localCellId: number;
  myPosition: Role | '';
  myPick: ActionView | null;
  myBan: ActionView | null;
  /** championPickIntent of the local player's myTeam entry (0 when none). */
  myPickIntent: number;
  /** Every action in the session (all actors), in order. */
  actions: ActionView[];
  /** Raw action objects by id, as the client sent them. */
  rawActions: Record<number, Record<string, unknown>>;
  /** False when the session has no ban action at all (blind pick). */
  hasBanPhase: boolean;
  teammateIntents: number[];
  teamBans: number[];
  enemyBans: number[];
  teammatePicks: number[];
  enemyPicks: number[];
  disallowTeammateHoverBan: boolean;
}

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const records = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRecord) : []);
const positive = (ids: unknown[]): number[] =>
  ids.filter((x): x is number => typeof x === 'number' && x > 0);

const ROLES: Record<string, Role> = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  MIDDLE: 'MIDDLE',
  BOTTOM: 'BOTTOM',
  UTILITY: 'UTILITY',
};

const toView = (a: Rec): ActionView => ({
  actionId: num(a.id),
  championId: num(a.championId),
  inProgress: a.isInProgress === true,
  completed: a.completed === true,
});

function pickAction(actions: Rec[], cell: number, type: string): ActionView | null {
  const mine = actions.filter((a) => a.actorCellId === cell && a.type === type);
  const chosen =
    mine.find((a) => a.isInProgress === true) ??
    mine.find((a) => a.completed !== true) ??
    mine.at(-1);
  return chosen ? toView(chosen) : null;
}

export function parseChampSelect(raw: unknown): ChampSelectView | null {
  try {
    if (!isRecord(raw)) return null;
    const timer = raw.timer;
    if (!isRecord(timer) || typeof timer.phase !== 'string' || timer.phase === '') return null;
    if (!Array.isArray(raw.actions) || !Array.isArray(raw.myTeam)) return null;
    if (typeof raw.localPlayerCellId !== 'number') return null;
    const localCellId = raw.localPlayerCellId;

    const actions = raw.actions.flatMap((g) => (Array.isArray(g) ? records(g) : []));
    const myTeam = records(raw.myTeam);
    const theirTeam = records(raw.theirTeam);
    const bans = isRecord(raw.bans) ? raw.bans : {};
    const me = myTeam.find((m) => m.cellId === localCellId);
    const mates = myTeam.filter((m) => m.cellId !== localCellId);
    const position =
      me && typeof me.assignedPosition === 'string'
        ? ROLES[me.assignedPosition.toUpperCase()]
        : undefined;

    return {
      phase: timer.phase,
      timeLeftMs: num(timer.adjustedTimeLeftInPhase),
      nowMs: num(timer.internalNowInEpochMs),
      isInfinite: timer.isInfinite === true,
      localCellId,
      myPosition: position ?? '',
      myPick: pickAction(actions, localCellId, 'pick'),
      myBan: pickAction(actions, localCellId, 'ban'),
      myPickIntent: me ? num(me.championPickIntent) : 0,
      actions: actions.map(toView),
      rawActions: Object.fromEntries(actions.map((a) => [num(a.id), a])),
      hasBanPhase: actions.some((a) => a.type === 'ban'),
      teammateIntents: positive(mates.map((m) => m.championPickIntent)),
      teamBans: positive(Array.isArray(bans.myTeamBans) ? bans.myTeamBans : []),
      enemyBans: positive(Array.isArray(bans.theirTeamBans) ? bans.theirTeamBans : []),
      teammatePicks: positive(mates.map((m) => m.championId)),
      enemyPicks: positive(theirTeam.map((m) => m.championId)),
      disallowTeammateHoverBan: raw.disallowBanningTeammateHoveredChampions === true,
    };
  } catch {
    return null;
  }
}
