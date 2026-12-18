import { describe, expect, it } from 'vitest';
import { createSanitizer } from './sanitize';

describe('createSanitizer', () => {
  it('gizli anahtarları [REDACTED] yapar', () => {
    const s = createSanitizer();
    expect(s({ token: 'abc', authorization: 'Basic x', password: 'p' })).toEqual({
      token: '[REDACTED]',
      authorization: '[REDACTED]',
      password: '[REDACTED]',
    });
  });

  it('kimlik alanlarını <anahtar>-<n> takma adına çevirir', () => {
    const out = createSanitizer()({
      puuid: 'p1',
      summonerId: 's1',
      accountId: 'a1',
      obfuscatedPuuid: 'op',
      obfuscatedSummonerId: 'os',
    }) as Record<string, string>;
    for (const [k, v] of Object.entries(out)) expect(v).toMatch(new RegExp(`^${k}-\\d+$`));
  });

  it('ad alanlarını Player-<n> takma adına çevirir (büyük/küçük harf duyarsız)', () => {
    const out = createSanitizer()({
      summonerName: 'a',
      GAMENAME: 'b',
      tagLine: 'c',
      riotId: 'd',
      riotIdGameName: 'e',
      riotIdTagline: 'f',
      displayName: 'g',
    }) as Record<string, string>;
    for (const v of Object.values(out)) expect(v).toMatch(/^Player-\d+$/);
    expect(new Set(Object.values(out)).size).toBe(7);
  });

  it('iç içe dizilerde çalışır, aynı değer aynı takma adı alır, diğer alanlar kalır', () => {
    const input = {
      myTeam: [
        { summonerName: 'A', cellId: 0, championId: 5 },
        { summonerName: 'B', cellId: 1 },
      ],
      theirTeam: [{ deep: { summonerName: 'A' } }],
    };
    const out = createSanitizer()(input) as {
      myTeam: { summonerName: string; cellId: number; championId?: number }[];
      theirTeam: { deep: { summonerName: string } }[];
    };
    expect(out.myTeam[0]!.cellId).toBe(0);
    expect(out.myTeam[0]!.championId).toBe(5);
    expect(out.myTeam[0]!.summonerName).not.toBe('A');
    expect(out.myTeam[0]!.summonerName).toBe(out.theirTeam[0]!.deep.summonerName);
    expect(out.myTeam[0]!.summonerName).not.toBe(out.myTeam[1]!.summonerName);
  });

  it('girdiyi değiştirmez', () => {
    const input = { token: 't', list: [{ puuid: 'x' }] };
    const copy = structuredClone(input);
    const out = createSanitizer()(input);
    expect(input).toEqual(copy);
    expect(out).not.toBe(input);
  });

  it('ilkel değerleri ve boş diziyi aynen geçirir', () => {
    const s = createSanitizer();
    expect(s(null)).toBeNull();
    expect(s(7)).toBe(7);
    expect(s('x')).toBe('x');
    expect(s([])).toEqual([]);
  });
});
