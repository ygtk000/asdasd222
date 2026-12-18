/* eslint-disable @typescript-eslint/no-explicit-any -- test mutates untyped recorded JSON */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChampSelect } from './session';

interface Row {
  uri: string;
  kind: string;
  status?: number;
  data: Record<string, any>;
}

const rows = (): Row[] => {
  const url = new URL('../../core/testing/fixtures/practice-champ-select.jsonl', import.meta.url);
  return readFileSync(url, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row)
    .filter((r) => r.uri === '/lol-champ-select/v1/session' && Array.isArray(r.data?.actions));
};

const byPhase = (phase: string, pred: (r: Row) => boolean = () => true): any =>
  structuredClone(rows().find((r) => r.data.timer.phase === phase && pred(r))!.data);

describe('parseChampSelect', () => {
  it('parses the opening row', () => {
    const v = parseChampSelect(
      byPhase('BAN_PICK', (r) => r.data.timer.adjustedTimeLeftInPhase === 90000),
    );
    expect(v).toMatchObject({
      phase: 'BAN_PICK',
      timeLeftMs: 90000,
      isInfinite: false,
      localCellId: 0,
      myPosition: '',
      myBan: null,
      hasBanPhase: false,
      teammateIntents: [],
      teamBans: [],
      enemyBans: [],
      myPick: { actionId: 0, championId: 0, inProgress: true, completed: false },
    });
  });

  it('reflects the hovered champion', () => {
    const v = parseChampSelect(byPhase('BAN_PICK', (r) => r.data.actions[0][0].championId === 39));
    expect(v?.myPick).toEqual({ actionId: 0, championId: 39, inProgress: true, completed: false });
  });

  it('reflects the locked pick', () => {
    const v = parseChampSelect(byPhase('FINALIZATION'));
    expect(v?.phase).toBe('FINALIZATION');
    expect(v?.myPick?.completed).toBe(true);
    expect(v?.myPick?.inProgress).toBe(false);
  });

  it('returns null for malformed input', () => {
    for (const bad of [null, undefined, 1, 'x', [], {}, { timer: {} }, { actions: 5 }]) {
      expect(parseChampSelect(bad)).toBeNull();
    }
    const noPhase = byPhase('BAN_PICK');
    noPhase.timer.phase = '';
    expect(parseChampSelect(noPhase)).toBeNull();
  });

  it('collects teammate hovers, picks, bans and position', () => {
    const raw = byPhase('BAN_PICK');
    raw.myTeam[0].assignedPosition = 'middle';
    raw.myTeam.push(
      { cellId: 1, assignedPosition: 'TOP', championId: 0, championPickIntent: 51 },
      { cellId: 2, assignedPosition: 'jungle', championId: 64, championPickIntent: 0 },
    );
    raw.theirTeam = [{ cellId: 5, championId: 7, championPickIntent: 0 }];
    raw.bans = { myTeamBans: [1, 2], theirTeamBans: [3], numBans: 6 };
    raw.actions.unshift([
      { id: 10, actorCellId: 0, championId: 5, completed: true, isInProgress: false, type: 'ban' },
    ]);
    const v = parseChampSelect(raw)!;
    expect(v.myPosition).toBe('MIDDLE');
    expect(v.teammateIntents).toEqual([51]);
    expect(v.teammatePicks).toEqual([64]);
    expect(v.enemyPicks).toEqual([7]);
    expect(v.teamBans).toEqual([1, 2]);
    expect(v.enemyBans).toEqual([3]);
    expect(v.hasBanPhase).toBe(true);
    expect(v.myBan).toEqual({ actionId: 10, championId: 5, inProgress: false, completed: true });
  });

  it('maps unknown positions to empty', () => {
    const raw = byPhase('BAN_PICK');
    raw.myTeam[0].assignedPosition = 'weird';
    expect(parseChampSelect(raw)?.myPosition).toBe('');
  });
});
