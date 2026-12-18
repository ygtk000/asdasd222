const REDACTED_KEYS: ReadonlySet<string> = new Set([
  'token',
  'authorization',
  'password',
  'accesstoken',
  'idtoken',
  'refreshtoken',
  'sessiontoken',
  'remotingauthtoken',
]);

const NAME_KEYS: ReadonlySet<string> = new Set([
  'summonername',
  'gamename',
  'tagline',
  'riotid',
  'riotidgamename',
  'riotidtagline',
  'displayname',
]);

const ID_KEYS: ReadonlySet<string> = new Set([
  'puuid',
  'summonerid',
  'accountid',
  'obfuscatedpuuid',
  'obfuscatedsummonerid',
]);

/** Aynı örnek içinde aynı değere aynı takma adı veren, girdiyi değiştirmeyen temizleyici. */
export function createSanitizer(): (value: unknown) => unknown {
  const pseudonyms = new Map<string, string>();
  let counter = 0;

  const pseudonymFor = (prefix: string, raw: unknown): string => {
    const mapKey = `${prefix}\u0000${String(raw)}`;
    let name = pseudonyms.get(mapKey);
    if (name === undefined) {
      counter += 1;
      name = `${prefix}-${counter}`;
      pseudonyms.set(mapKey, name);
    }
    return name;
  };

  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== 'object') return value;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      const lower = key.toLowerCase();
      const isLeaf = v === null || typeof v !== 'object';
      if (REDACTED_KEYS.has(lower)) {
        out[key] = '[REDACTED]';
      } else if (isLeaf && v !== null && NAME_KEYS.has(lower)) {
        out[key] = pseudonymFor('Player', v);
      } else if (isLeaf && v !== null && ID_KEYS.has(lower)) {
        out[key] = pseudonymFor(key, v);
      } else {
        out[key] = walk(v);
      }
    }
    return out;
  };

  return walk;
}
