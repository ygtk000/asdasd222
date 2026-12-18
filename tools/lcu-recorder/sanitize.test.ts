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
    for (const [k, v] of Object.entries(out))
      expect(v).toMatch(new RegExp(`^${k.toLowerCase()}-\\d+$`));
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

  it('lobi davetindeki ad ve kimlik anahtarlarını temizler', () => {
    const out = createSanitizer()({
      invitations: [
        { toSummonerName: 'Real', toSummonerId: 11, fromSummonerName: 'Real', fromSummonerId: 22 },
      ],
    });
    const text = JSON.stringify(out);
    expect(text).not.toContain('Real');
    expect(text).not.toMatch(/:(11|22)\b/);
    const inv = (out as { invitations: Record<string, string>[] }).invitations[0]!;
    expect(inv['toSummonerName']).toBe(inv['fromSummonerName']);
    expect(inv['toSummonerName']).toMatch(/^Player-\d+$/);
    expect(inv['toSummonerId']).toMatch(/^tosummonerid-\d+$/);
    expect(inv['fromSummonerId']).toMatch(/^fromsummonerid-\d+$/);
  });

  it('iç içe gameData içindeki summonerInternalName temizlenir', () => {
    const out = createSanitizer()({
      gameData: { teamOne: [{ summonerInternalName: 'real_internal', championId: 3 }] },
    });
    expect(JSON.stringify(out)).not.toContain('real_internal');
    expect(JSON.stringify(out)).toContain('"championId":3');
  });

  it('parola/anahtar/sır içeren anahtarlar içerik eşleşmesiyle gizlenir', () => {
    const out = createSanitizer()({
      chatDetails: { multiUserChatPassword: 'pw', mucJwtDto: 1 },
      observerEncryptionKey: 'k',
      clientSecret: 's',
      cellId: 4,
    }) as Record<string, unknown>;
    expect(out['chatDetails']).toEqual({ multiUserChatPassword: '[REDACTED]', mucJwtDto: 1 });
    expect(out['observerEncryptionKey']).toBe('[REDACTED]');
    expect(out['clientSecret']).toBe('[REDACTED]');
    expect(out['cellId']).toBe(4);
  });

  it('ad/kimlik anahtarı nesne ya da dizi tutarsa alt ağaç tamamen gizlenir', () => {
    const out = createSanitizer()({
      summonerName: { first: 'Real' },
      puuid: ['Real'],
      riotId: null,
    });
    expect(out).toEqual({ summonerName: '[REDACTED]', puuid: '[REDACTED]', riotId: null });
  });

  it('__proto__ anahtarı çıktıda korunur ve prototipi değiştirmez', () => {
    const input = JSON.parse('{"__proto__":{"summonerName":"Real"},"a":1}') as unknown;
    const out = createSanitizer()(input) as object;
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toContain('__proto__');
    expect(JSON.stringify(out)).not.toContain('Real');
  });
});
