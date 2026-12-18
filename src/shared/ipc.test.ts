import { describe, expect, it } from 'vitest';
import { IPC, validateSettingsPatch } from './ipc';

const ok = (raw: unknown) => validateSettingsPatch(raw).ok;
const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];

describe('validateSettingsPatch', () => {
  it('accepts valid patches', () => {
    expect(ok({})).toBe(true);
    expect(ok({ general: { launchAtLogin: true } })).toBe(true);
    expect(ok({ general: { launchAtLogin: 'x' } })).toBe(false);
    expect(ok({ general: { other: 1 } })).toBe(false);
    expect(ok({ autoAccept: { enabled: true, delaySec: 3 } })).toBe(true);
    expect(ok({ pick: { lockSecondsBefore: 10, general: [1, 2], byRole: { TOP: [3] } } })).toBe(
      true,
    );
    expect(
      ok({
        runes: {
          templates: [
            {
              championId: 1,
              role: 'TOP',
              name: 'x',
              primaryStyleId: 8000,
              subStyleId: 8100,
              perkIds: nine,
            },
          ],
        },
      }),
    ).toBe(true);
  });

  it('rejects out-of-range delay and lock seconds', () => {
    expect(ok({ autoAccept: { delaySec: 99 } })).toBe(false);
    expect(ok({ autoAccept: { delaySec: 0 } })).toBe(false);
    expect(ok({ ban: { lockSecondsBefore: 61 } })).toBe(false);
    expect(ok({ ban: { lockSecondsBefore: 0 } })).toBe(false);
  });

  it('rejects bad id lists', () => {
    expect(ok({ pick: { general: Array.from({ length: 51 }, (_, i) => i + 1) } })).toBe(false);
    expect(ok({ pick: { general: [-1] } })).toBe(false);
    expect(ok({ pick: { general: [NaN] } })).toBe(false);
    expect(ok({ pick: { general: ['5'] } })).toBe(false);
    expect(ok({ pick: { general: [1.5] } })).toBe(false);
    expect(ok({ ban: { byRole: { TOP: ['x'] } } })).toBe(false);
  });

  it('rejects unknown keys and non-objects', () => {
    expect(ok({ evil: 1 })).toBe(false);
    expect(ok({ pick: { evil: 1 } })).toBe(false);
    expect(ok({ ban: { byRole: { SUPPORT: [] } } })).toBe(false);
    expect(ok(null)).toBe(false);
    expect(ok([])).toBe(false);
    expect(ok('x')).toBe(false);
  });

  it('requires 9 perk ids in templates', () => {
    const t = { championId: 1, name: 'x', primaryStyleId: 1, subStyleId: 2 };
    expect(ok({ runes: { templates: [{ ...t, perkIds: [1, 2, 3] }] } })).toBe(false);
    expect(ok({ runes: { templates: [{ ...t, perkIds: [...nine.slice(1), -2] }] } })).toBe(false);
  });
});

describe('IPC channels', () => {
  it('are unique', () => {
    const v = Object.values(IPC);
    expect(new Set(v).size).toBe(v.length);
  });
});
