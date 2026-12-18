import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifyGameMode } from './gameMode';

const fixtureSession = (): unknown => {
  const url = new URL('./testing/fixtures/practice-champ-select.jsonl', import.meta.url);
  const rows = readFileSync(url, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { uri: string; data: { phase?: string } });
  const row = rows.find(
    (r) => r.uri === '/lol-gameflow/v1/session' && r.data?.phase === 'ChampSelect',
  );
  if (!row) throw new Error('fixture row missing');
  return row.data;
};

const make = (mapId: number, gameMode: string, isCustomGame: boolean): unknown => ({
  map: { id: mapId },
  gameData: { isCustomGame, queue: { gameMode } },
});

describe('classifyGameMode', () => {
  it('classifies the recorded practice lobby as custom', () => {
    expect(classifyGameMode(fixtureSession())).toBe('custom');
  });
  it('classifies Summoner’s Rift classic', () => {
    expect(classifyGameMode(make(11, 'CLASSIC', false))).toBe('summoners-rift');
  });
  it('classifies other maps and modes as other', () => {
    expect(classifyGameMode(make(12, 'ARAM', false))).toBe('other');
    expect(classifyGameMode(make(11, 'ARAM', false))).toBe('other');
  });
  it('returns unknown for missing or malformed data', () => {
    expect(classifyGameMode(null)).toBe('unknown');
    expect(classifyGameMode({})).toBe('unknown');
    expect(classifyGameMode('x')).toBe('unknown');
    expect(classifyGameMode({ map: { id: 11 }, gameData: {} })).toBe('unknown');
  });
});
