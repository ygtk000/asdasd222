import { describe, expect, it } from 'vitest';
import type { Role } from '../../storage/settings';
import {
  chooseBan,
  choosePick,
  classifyCandidate,
  explainCandidates,
  lockDelayMs,
  remainingMs,
} from './decide';
import type { ChampSelectView } from './session';

const view = (over: Partial<ChampSelectView> = {}): ChampSelectView => ({
  phase: 'BAN_PICK',
  timeLeftMs: 30000,
  nowMs: 0,
  isInfinite: false,
  localCellId: 0,
  myPosition: 'MIDDLE',
  myPick: null,
  myBan: null,
  myPickIntent: 0,
  actions: [],
  rawActions: {},
  hasBanPhase: true,
  teammateIntents: [],
  teamBans: [],
  enemyBans: [],
  teammatePicks: [],
  enemyPicks: [],
  disallowTeammateHoverBan: false,
  ...over,
});

const byRole = (over: Partial<Record<Role, number[]>> = {}): Record<Role, number[]> => ({
  TOP: [],
  JUNGLE: [],
  MIDDLE: [],
  BOTTOM: [],
  UTILITY: [],
  ...over,
});

describe('choosePick', () => {
  it('moves to the second role champion with a warning when the first is not owned', () => {
    const r = choosePick({
      view: view(),
      role: 'MIDDLE',
      byRole: byRole({ MIDDLE: [12, 13] }),
      general: [],
      pickable: new Set([13]),
      blind: false,
    });
    expect(r).toEqual({
      championId: 13,
      warnings: ['Şampiyon 12 sahip değilsin veya seçilemiyor'],
    });
  });

  it('skips banned, enemy and teammate picked champions', () => {
    const r = choosePick({
      view: view({ teamBans: [1], enemyBans: [2], teammatePicks: [3], enemyPicks: [4] }),
      role: 'MIDDLE',
      byRole: byRole({ MIDDLE: [1, 2, 3, 4, 5] }),
      general: [],
      pickable: new Set([1, 2, 3, 4, 5]),
      blind: false,
    });
    expect(r).toEqual({ championId: 5, warnings: [] });
  });

  it('falls through to general after the role list', () => {
    const r = choosePick({
      view: view(),
      role: 'MIDDLE',
      byRole: byRole({ MIDDLE: [1] }),
      general: [7],
      pickable: new Set([7]),
      blind: false,
    });
    expect(r?.championId).toBe(7);
  });

  it('uses general when role is empty', () => {
    const r = choosePick({
      view: view(),
      role: '',
      byRole: byRole({ MIDDLE: [1] }),
      general: [7],
      pickable: new Set([1, 7]),
      blind: false,
    });
    expect(r?.championId).toBe(7);
  });

  it('ignores the role list in blind pick', () => {
    const r = choosePick({
      view: view(),
      role: 'MIDDLE',
      byRole: byRole({ MIDDLE: [1] }),
      general: [7],
      pickable: new Set([1, 7]),
      blind: true,
    });
    expect(r?.championId).toBe(7);
  });

  it('returns null when nothing is eligible', () => {
    const r = choosePick({
      view: view({ enemyBans: [7] }),
      role: 'MIDDLE',
      byRole: byRole({ MIDDLE: [1] }),
      general: [7],
      pickable: new Set([7]),
      blind: false,
    });
    expect(r).toBeNull();
  });
});

describe('chooseBan', () => {
  const base = { role: 'MIDDLE' as const, byRole: byRole({ MIDDLE: [1, 2] }), general: [] };

  it('skips teammate hovered champion, then returns it once hover is gone', () => {
    const bannable = new Set([1, 2]);
    const hovered = view({ disallowTeammateHoverBan: true, teammateIntents: [1] });
    expect(chooseBan({ ...base, view: hovered, bannable })).toEqual({ championId: 2 });
    expect(
      chooseBan({ ...base, view: view({ disallowTeammateHoverBan: true }), bannable }),
    ).toEqual({ championId: 1 });
  });

  it('ignores teammate hover when the game allows banning it', () => {
    const r = chooseBan({
      ...base,
      view: view({ teammateIntents: [1] }),
      bannable: new Set([1, 2]),
    });
    expect(r).toEqual({ championId: 1 });
  });

  it('skips non-bannable and already banned champions, null when none', () => {
    expect(
      chooseBan({ ...base, view: view({ enemyBans: [1] }), bannable: new Set([1, 2]) }),
    ).toEqual({ championId: 2 });
    expect(chooseBan({ ...base, view: view(), bannable: new Set() })).toBeNull();
  });
});

describe('lockDelayMs', () => {
  it('waits until secondsBefore remain', () => {
    expect(lockDelayMs({ timeLeftMs: 30000, secondsBefore: 10 })).toBe(20000);
  });
  it('halves the time in a short phase', () => {
    expect(lockDelayMs({ timeLeftMs: 6000, secondsBefore: 10 })).toBe(3000);
  });
  it('returns null for zero, negative, NaN and infinite time', () => {
    expect(lockDelayMs({ timeLeftMs: 0, secondsBefore: 10 })).toBeNull();
    expect(lockDelayMs({ timeLeftMs: -5, secondsBefore: 10 })).toBeNull();
    expect(lockDelayMs({ timeLeftMs: NaN, secondsBefore: 10 })).toBeNull();
    expect(lockDelayMs({ timeLeftMs: Infinity, secondsBefore: 10 })).toBeNull();
  });
});

describe('remainingMs', () => {
  const v = (timeLeftMs: number, nowMs: number) => view({ timeLeftMs, nowMs });
  it('subtracts the age of the snapshot', () => {
    expect(remainingMs(v(17_670, 1_000_000), 1_008_000)).toBe(9_670);
  });
  it('is the raw time for a fresh snapshot', () => {
    expect(remainingMs(v(20_000, 1_000_000), 1_000_000)).toBe(20_000);
  });
  it('never goes below zero', () => {
    expect(remainingMs(v(3_000, 1_000_000), 1_010_000)).toBe(0);
  });
  it('ignores a missing or unrelated nowMs', () => {
    expect(remainingMs(v(20_000, 0), 1_000_000)).toBe(20_000);
    expect(remainingMs(v(20_000, 5), 1_000_000)).toBe(20_000);
    expect(remainingMs(v(20_000, 1_200_000), 1_000_000)).toBe(20_000); // snapshot in the future
    expect(remainingMs(v(20_000, 1_000_000), 1_120_001)).toBe(20_000);
  });
});

describe('classifyCandidate', () => {
  const v = view({
    teamBans: [1],
    enemyBans: [2],
    teammatePicks: [3],
    enemyPicks: [4],
    teammateIntents: [5],
    disallowTeammateHoverBan: true,
  });
  const all = new Set([1, 2, 3, 4, 5, 6]);
  it('names every rejection reason for a ban', () => {
    const r = (id: number) => classifyCandidate('ban', v, id, all);
    expect([1, 2, 3, 4, 5, 6, 7].map(r)).toEqual([
      'takım-yasağı',
      'rakip-yasağı',
      'takım-arkadaşı-seçti',
      'rakip-seçti',
      'takım-arkadaşı-hover',
      null,
      'listede-yok',
    ]);
  });
  it('ignores teammate hover for picks and when hover bans are allowed', () => {
    expect(classifyCandidate('pick', v, 5, all)).toBeNull();
    expect(classifyCandidate('ban', { ...v, disallowTeammateHoverBan: false }, 5, all)).toBeNull();
  });
});

describe('explainCandidates', () => {
  it('explains every candidate of a ban with no result', () => {
    const line = explainCandidates({
      kind: 'ban',
      view: view({
        teamBans: [1],
        enemyBans: [2],
        teammatePicks: [3],
        enemyPicks: [4],
        teammateIntents: [5],
        disallowTeammateHoverBan: true,
      }),
      role: 'MIDDLE',
      byRole: byRole({ MIDDLE: [1, 2, 3] }),
      general: [4, 5, 7],
      allowed: new Set([1, 2, 3, 4, 5]),
      blind: false,
    });
    expect(line.startsWith('tanı: ')).toBe(true);
    expect(line).toContain('pozisyon=MIDDLE');
    expect(line).toContain('rol=[1,2,3]');
    expect(line).toContain('genel=[4,5,7]');
    expect(line).toContain('listeBoyutu=5');
    expect(line).toContain('1=takım-yasağı');
    expect(line).toContain('2=rakip-yasağı');
    expect(line).toContain('3=takım-arkadaşı-seçti');
    expect(line).toContain('4=rakip-seçti');
    expect(line).toContain('5=takım-arkadaşı-hover');
    expect(line).toContain('7=listede-yok(bannable)');
  });
  it('uses pickable naming, "-" for no role, ignores role list when blind, caps lists', () => {
    const many = Array.from({ length: 40 }, (_, i) => 100 + i);
    const line = explainCandidates({
      kind: 'pick',
      view: view({ myPosition: '' }),
      role: '',
      byRole: byRole({ MIDDLE: [1] }),
      general: many,
      allowed: new Set(),
      blind: true,
    });
    expect(line).toContain('pozisyon=-');
    expect(line).toContain('rol=[]');
    expect(line).toContain('listeBoyutu=0');
    expect(line).toContain('100=listede-yok(pickable)');
    expect(line).toContain(
      'genel=[100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,…+25]',
    );
    expect(line).toContain('129=');
    expect(line).not.toContain('130=');
  });
});
