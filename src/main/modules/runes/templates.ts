import type { Role, RuneTemplate } from '../../storage/settings';

/** Role-specific template wins over a generic (role-less) one for the champion. */
export function selectTemplate(
  templates: RuneTemplate[],
  championId: number,
  role: Role | '',
): RuneTemplate | null {
  const mine = templates.filter((t) => t.championId === championId);
  const byRole = role === '' ? undefined : mine.find((t) => t.role === role);
  return byRole ?? mine.find((t) => t.role === undefined) ?? null;
}

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

interface Slot {
  type: string;
  perks: number[];
}

function slotsOf(styles: unknown, id: number): Slot[] | null {
  if (!Array.isArray(styles)) return null;
  const style = styles.find((s) => isRecord(s) && s.id === id);
  if (!isRecord(style) || !Array.isArray(style.slots)) return null;
  const out: Slot[] = [];
  for (const s of style.slots) {
    if (!isRecord(s) || typeof s.type !== 'string' || !Array.isArray(s.perks)) return null;
    out.push({
      type: s.type,
      perks: s.perks.filter((p): p is number => typeof p === 'number'),
    });
  }
  return out;
}

type Result = { ok: true } | { ok: false; reason: string };
const fail = (reason: string): Result => ({ ok: false, reason });

/** Checks a template against the real `/lol-perks/v1/styles` data. Never throws. */
export function validateTemplate(t: RuneTemplate, styles: unknown): Result {
  try {
    const ids = t.perkIds;
    if (!Array.isArray(ids) || ids.length !== 9) return fail('9 rün kimliği gerekli');
    if (t.primaryStyleId === t.subStyleId) return fail('Ana ve ikincil stil aynı olamaz');
    const primary = slotsOf(styles, t.primaryStyleId);
    const sub = slotsOf(styles, t.subStyleId);
    if (!primary) return fail('Ana stil bulunamadı');
    if (!sub) return fail('İkincil stil bulunamadı');

    const keystones = primary.filter((s) => s.type === 'kKeyStone');
    const regular = primary.filter((s) => s.type === 'kMixedRegularSplashable');
    if (keystones.length < 1 || regular.length < 3) return fail('Ana stil verisi eksik');
    if (!keystones[0]!.perks.includes(ids[0]!)) return fail('Anahtar taş ana stilde yok');
    for (let i = 0; i < 3; i++) {
      if (!regular[i]!.perks.includes(ids[1 + i]!)) return fail(`Ana stil ${i + 1}. rün geçersiz`);
    }

    const subRegular = sub.filter((s) => s.type === 'kMixedRegularSplashable');
    const slotOf = (id: number): number => subRegular.findIndex((s) => s.perks.includes(id));
    const a = slotOf(ids[4]!);
    const b = slotOf(ids[5]!);
    if (a < 0 || b < 0) return fail('İkincil rün ikincil stilde yok');
    if (a === b) return fail('İkincil rünler farklı sıralardan olmalı');

    const shards = primary.filter((s) => s.type === 'kStatMod');
    if (shards.length < 3) return fail('Parça verisi eksik');
    for (let i = 0; i < 3; i++) {
      if (!shards[i]!.perks.includes(ids[6 + i]!)) return fail(`${i + 1}. parça geçersiz`);
    }
    return { ok: true };
  } catch {
    return fail('Doğrulama başarısız');
  }
}
