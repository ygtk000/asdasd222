const REDACT_SUBSTRINGS: readonly string[] = [
  'token',
  'password',
  'secret',
  'encryptionkey',
  'authorization',
];

const NAME_SUFFIXES: readonly string[] = [
  'summonername',
  'internalname',
  'gamename',
  'displayname',
  'tagline',
  'riotid',
];

const ID_SUFFIXES: readonly string[] = ['summonerid', 'accountid', 'puuid'];

const REDACTED = '[REDACTED]';

const endsWithAny = (key: string, suffixes: readonly string[]): boolean =>
  suffixes.some((s) => key.endsWith(s));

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
    const set = (key: string, v: unknown): void => {
      Object.defineProperty(out, key, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    };
    for (const [key, v] of Object.entries(value)) {
      const lower = key.toLowerCase();
      const isName = endsWithAny(lower, NAME_SUFFIXES);
      const isId = !isName && endsWithAny(lower, ID_SUFFIXES);
      if (REDACT_SUBSTRINGS.some((p) => lower.includes(p))) {
        set(key, REDACTED);
      } else if ((isName || isId) && v !== null) {
        if (typeof v === 'object') set(key, REDACTED);
        else set(key, pseudonymFor(isName ? 'Player' : lower, v));
      } else {
        set(key, walk(v));
      }
    }
    return out;
  };

  return walk;
}
