export type ModeClass = 'custom' | 'summoners-rift' | 'other';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function classifyGameMode(gameflowSession: unknown): ModeClass | 'unknown' {
  if (!isRecord(gameflowSession)) return 'unknown';
  const gameData = gameflowSession.gameData;
  if (!isRecord(gameData)) return 'unknown';
  if (gameData.isCustomGame === true) return 'custom';
  const map = gameflowSession.map;
  const queue = gameData.queue;
  if (!isRecord(map) || typeof map.id !== 'number') return 'unknown';
  if (!isRecord(queue) || typeof queue.gameMode !== 'string') return 'unknown';
  return map.id === 11 && queue.gameMode === 'CLASSIC' ? 'summoners-rift' : 'other';
}
