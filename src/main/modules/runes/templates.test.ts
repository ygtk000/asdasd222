import { describe, expect, it } from 'vitest';
import type { RuneTemplate } from '../../storage/settings';
import { selectTemplate, validateTemplate } from './templates';

const t = (over: Partial<RuneTemplate>): RuneTemplate => ({
  championId: 1,
  name: 'x',
  primaryStyleId: 8400,
  subStyleId: 8100,
  perkIds: [],
  ...over,
});

describe('selectTemplate', () => {
  it('prefers the role match over the generic template', () => {
    const generic = t({ name: 'generic' });
    const mid = t({ name: 'mid', role: 'MIDDLE' });
    expect(selectTemplate([generic, mid], 1, 'MIDDLE')).toBe(mid);
    expect(selectTemplate([mid, generic], 1, 'MIDDLE')).toBe(mid);
  });

  it('falls back to the generic template when no role matches', () => {
    const generic = t({ name: 'generic' });
    const mid = t({ role: 'MIDDLE' });
    expect(selectTemplate([mid, generic], 1, 'TOP')).toBe(generic);
    expect(selectTemplate([mid, generic], 1, '')).toBe(generic);
  });

  it('never picks another champion or another role only', () => {
    expect(selectTemplate([t({ championId: 2 })], 1, 'TOP')).toBeNull();
    expect(selectTemplate([t({ role: 'MIDDLE' })], 1, 'TOP')).toBeNull();
    expect(selectTemplate([], 1, 'TOP')).toBeNull();
  });
});

const slot = (type: string, perks: number[]) => ({ type, perks });
const styles = [
  {
    id: 8400,
    name: 'Resolve',
    slots: [
      slot('kKeyStone', [8437, 8439, 8465]),
      slot('kMixedRegularSplashable', [8446, 8463, 8401]),
      slot('kMixedRegularSplashable', [8429, 8444, 8473]),
      slot('kMixedRegularSplashable', [8451, 8453, 8242]),
      slot('kStatMod', [5008, 5005, 5007]),
      slot('kStatMod', [5008, 5010, 5001]),
      slot('kStatMod', [5011, 5013, 5001]),
    ],
  },
  {
    id: 8100,
    name: 'Domination',
    slots: [
      slot('kKeyStone', [8112, 8128, 9923]),
      slot('kMixedRegularSplashable', [8126, 8139, 8143]),
      slot('kMixedRegularSplashable', [8136, 8120, 8138]),
      slot('kMixedRegularSplashable', [8135, 8134, 8105]),
      slot('kStatMod', [5008, 5005, 5007]),
      slot('kStatMod', [5008, 5010, 5001]),
      slot('kStatMod', [5011, 5013, 5001]),
    ],
  },
];
const good = t({
  perkIds: [8437, 8446, 8429, 8451, 8126, 8135, 5008, 5010, 5011],
});

describe('validateTemplate', () => {
  it('accepts a valid template', () => {
    expect(validateTemplate(good, styles)).toEqual({ ok: true });
  });

  it('rejects wrong perk count', () => {
    expect(validateTemplate(t({ perkIds: good.perkIds.slice(0, 8) }), styles).ok).toBe(false);
  });

  it('rejects the same style as primary and sub', () => {
    expect(validateTemplate({ ...good, subStyleId: 8400 }, styles).ok).toBe(false);
  });

  it('rejects a perk that is not in its slot', () => {
    const bad = [...good.perkIds];
    bad[1] = 8429; // slot 2 perk in slot 1
    expect(validateTemplate({ ...good, perkIds: bad }, styles).ok).toBe(false);
    const bad2 = [...good.perkIds];
    bad2[0] = 8446; // not a keystone
    expect(validateTemplate({ ...good, perkIds: bad2 }, styles).ok).toBe(false);
  });

  it('rejects two secondary perks from the same slot', () => {
    const bad = [...good.perkIds];
    bad[5] = 8139;
    expect(validateTemplate({ ...good, perkIds: bad }, styles).ok).toBe(false);
  });

  it('rejects an invalid shard', () => {
    const bad = [...good.perkIds];
    bad[6] = 9999;
    expect(validateTemplate({ ...good, perkIds: bad }, styles).ok).toBe(false);
    const bad2 = [...good.perkIds];
    bad2[8] = 5008; // not in shard slot 3
    expect(validateTemplate({ ...good, perkIds: bad2 }, styles).ok).toBe(false);
  });

  it('rejects unknown styles and never throws on garbage', () => {
    expect(validateTemplate({ ...good, primaryStyleId: 1 }, styles).ok).toBe(false);
    for (const g of [
      null,
      undefined,
      5,
      'x',
      {},
      [],
      [null],
      [{ id: 8400 }],
      [{ id: 8400, slots: 3 }],
    ]) {
      expect(validateTemplate(good, g).ok).toBe(false);
    }
    expect(validateTemplate({ ...good, perkIds: null as never }, styles).ok).toBe(false);
  });
});
