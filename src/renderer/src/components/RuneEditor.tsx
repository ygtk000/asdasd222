import { useState } from 'react';
import type { Role, RuneTemplate } from '../../../main/storage/settings';
import type { ChampionInfo } from '../../../shared/ipc';
import type { PerkInfo, RuneSlot, RuneStyle } from '../bridge/useRuneStyles';
import { strings } from '../strings';
import { ChampionPicker } from './ChampionPicker';
import { ChampionIcon } from './PriorityList';

export const ROLES: readonly Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

const KEYSTONE = 'kKeyStone';
const REGULAR = 'kMixedRegularSplashable';
const SHARD = 'kStatMod';

const slotsOfType = (s: RuneStyle | undefined, type: string): RuneSlot[] =>
  s ? s.slots.filter((x) => x.type === type) : [];

/** Selectable chips for one slot. Names come from the perks data; the id is the fallback. */
function Chips({
  label,
  perks,
  perkNames,
  value,
  disabled,
  onPick,
}: {
  label: string;
  perks: number[];
  perkNames: Map<number, PerkInfo>;
  value: number | null;
  disabled?: boolean;
  onPick: (id: number) => void;
}) {
  return (
    <div className="chip-group" role="group" aria-label={label}>
      <span className="chip-label">{label}</span>
      <div className="chips">
        {perks.map((id) => {
          const info = perkNames.get(id);
          return (
            <button
              key={id}
              type="button"
              className="chip"
              {...(info?.desc && { title: info.desc })}
              aria-pressed={value === id}
              disabled={disabled === true && value !== id}
              onClick={() => onPick(id)}
            >
              {info?.name ?? id}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const nullArr = (n: number): (number | null)[] => Array.from({ length: n }, () => null);

export function RuneEditor({
  styles,
  perkNames,
  champions,
  ownedIds,
  initial,
  existing,
  errors,
  saving,
  onSave,
  onCancel,
}: {
  styles: RuneStyle[];
  perkNames: Map<number, PerkInfo>;
  champions: ChampionInfo[];
  ownedIds: Set<number> | null;
  initial?: RuneTemplate;
  existing: RuneTemplate[];
  errors: string[];
  saving: boolean;
  onSave: (t: RuneTemplate) => void;
  onCancel: () => void;
}) {
  const t = strings.runes;
  const byId = new Map(styles.map((s) => [s.id, s]));
  const locked = initial !== undefined;

  const [championId, setChampionId] = useState<number | null>(initial?.championId ?? null);
  const [role, setRole] = useState<Role | ''>(initial?.role ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [primaryId, setPrimaryId] = useState<number>(initial?.primaryStyleId ?? styles[0]!.id);
  const [subId, setSubId] = useState<number | null>(
    initial?.subStyleId ?? styles.find((s) => s.id !== (styles[0]?.id ?? 0))?.id ?? null,
  );

  const primary = byId.get(primaryId);
  const sub = subId === null ? undefined : byId.get(subId);
  const keystoneSlot = slotsOfType(primary, KEYSTONE)[0];
  const regularSlots = slotsOfType(primary, REGULAR).slice(0, 3);
  const subSlots = slotsOfType(sub, REGULAR).slice(0, 3);
  const shardSlots = slotsOfType(primary, SHARD).slice(0, 3);

  const ids = initial?.perkIds;
  const [keystone, setKeystone] = useState<number | null>(ids?.[0] ?? null);
  const [regular, setRegular] = useState<(number | null)[]>(
    ids ? [ids[1] ?? null, ids[2] ?? null, ids[3] ?? null] : nullArr(3),
  );
  // One choice per secondary slot index; at most two of them are set.
  const [subPicks, setSubPicks] = useState<(number | null)[]>(() => {
    const picks = nullArr(3);
    if (!ids || !initial) return picks;
    const slots = slotsOfType(byId.get(initial.subStyleId), REGULAR).slice(0, 3);
    for (const id of [ids[4], ids[5]]) {
      const i = slots.findIndex((s) => id !== undefined && s.perks.includes(id));
      if (i >= 0) picks[i] = id ?? null;
    }
    return picks;
  });
  const [shards, setShards] = useState<(number | null)[]>(
    ids ? [ids[6] ?? null, ids[7] ?? null, ids[8] ?? null] : nullArr(3),
  );

  const changePrimary = (id: number) => {
    setPrimaryId(id);
    setKeystone(null);
    setRegular(nullArr(3));
    setShards(nullArr(3));
    if (subId === id) {
      setSubId(styles.find((s) => s.id !== id)?.id ?? null);
      setSubPicks(nullArr(3));
    }
  };
  const changeSub = (id: number) => {
    setSubId(id);
    setSubPicks(nullArr(3));
  };

  const setAt = (arr: (number | null)[], i: number, v: number | null) =>
    arr.map((x, j) => (j === i ? v : x));
  const toggleSub = (i: number, id: number) =>
    setSubPicks((cur) => setAt(cur, i, cur[i] === id ? null : id));
  const subCount = subPicks.filter((x) => x !== null).length;

  const chosenSub = subPicks.filter((x): x is number => x !== null);
  const complete =
    championId !== null &&
    sub !== undefined &&
    keystone !== null &&
    regular.every((x) => x !== null) &&
    shards.every((x) => x !== null) &&
    chosenSub.length === 2 &&
    keystoneSlot !== undefined &&
    regularSlots.length === 3 &&
    subSlots.length === 3 &&
    shardSlots.length === 3;

  const champion = champions.find((c) => c.id === championId);
  const key = (r: Role | '') => (r === '' ? undefined : r);
  const overwrites =
    !locked &&
    championId !== null &&
    existing.some((x) => x.championId === championId && x.role === key(role));

  const submit = () => {
    if (!complete || championId === null || subId === null) return;
    const finalName = name.trim() || champion?.name || `#${championId}`;
    const r = key(role);
    onSave({
      championId,
      ...(r ? { role: r } : {}),
      name: finalName,
      primaryStyleId: primaryId,
      subStyleId: subId,
      perkIds: [
        keystone as number,
        ...(regular as number[]),
        ...chosenSub,
        ...(shards as number[]),
      ],
    });
  };

  return (
    <section className="card rune-editor" aria-labelledby="rune-editor-title">
      <h2 id="rune-editor-title">{locked ? t.editorEdit : t.editorNew}</h2>

      <div className="rune-head">
        <div className="field">
          <span className="field-label">{t.champion}</span>
          <div className="selected-champ">
            {champion ? (
              <>
                <ChampionIcon champion={champion} />
                <strong>{champion.name}</strong>
              </>
            ) : (
              <span className="muted">{t.championNone}</span>
            )}
          </div>
        </div>
        <div className="field">
          <label htmlFor="rune-role">{t.role}</label>
          <select
            id="rune-role"
            className="text-input"
            value={role}
            disabled={locked}
            onChange={(e) => setRole(e.target.value as Role | '')}
          >
            <option value="">{t.anyRole}</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {strings.champSelect.roles[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rune-name">{t.name}</label>
          <input
            id="rune-name"
            className="text-input"
            value={name}
            maxLength={100}
            placeholder={t.namePlaceholder}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </div>

      {!locked && (
        <ChampionPicker
          champions={champions}
          selectedIds={[]}
          ownedIds={ownedIds}
          onAdd={setChampionId}
        />
      )}
      {overwrites && <p className="notice">{t.overwrite}</p>}

      <div className="rune-trees">
        <div className="rune-col">
          <div className="field">
            <label htmlFor="rune-primary">{t.primaryTree}</label>
            <select
              id="rune-primary"
              className="text-input"
              value={primaryId}
              onChange={(e) => changePrimary(Number(e.target.value))}
            >
              {styles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <h3>{t.primaryTitle}</h3>
          {keystoneSlot && (
            <Chips
              perkNames={perkNames}
              label={t.keystone}
              perks={keystoneSlot.perks}
              value={keystone}
              onPick={setKeystone}
            />
          )}
          {regularSlots.map((s, i) => (
            <Chips
              perkNames={perkNames}
              key={i}
              label={t.primaryRune(i + 1)}
              perks={s.perks}
              value={regular[i] ?? null}
              onPick={(id) => setRegular((cur) => setAt(cur, i, id))}
            />
          ))}
        </div>
        <div className="rune-col">
          <div className="field">
            <label htmlFor="rune-sub">{t.subTree}</label>
            <select
              id="rune-sub"
              className="text-input"
              value={subId ?? ''}
              onChange={(e) => changeSub(Number(e.target.value))}
            >
              {styles.map((s) => (
                <option key={s.id} value={s.id} disabled={s.id === primaryId}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <h3>{t.subTitle}</h3>
          <p className="muted">{t.subHelp}</p>
          {subSlots.map((s, i) => (
            <Chips
              perkNames={perkNames}
              key={`${subId}-${i}`}
              label={t.subRune(i + 1)}
              perks={s.perks}
              value={subPicks[i] ?? null}
              disabled={subPicks[i] !== null || subCount >= 2}
              onPick={(id) => toggleSub(i, id)}
            />
          ))}
          <h3>{t.shardsTitle}</h3>
          {shardSlots.map((s, i) => (
            <Chips
              perkNames={perkNames}
              key={i}
              label={t.shard(i + 1)}
              perks={s.perks}
              value={shards[i] ?? null}
              onPick={(id) => setShards((cur) => setAt(cur, i, id))}
            />
          ))}
        </div>
      </div>

      {errors.length > 0 && (
        <div className="notice notice-danger" role="alert">
          <strong>{t.errorsTitle}</strong>
          <ul>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="editor-actions">
        <button type="button" className="btn" disabled={!complete || saving} onClick={submit}>
          {saving ? t.saving : t.save}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t.cancel}
        </button>
        {!complete && (
          <span className="muted">{championId === null ? t.needChampion : t.missing}</span>
        )}
      </div>
    </section>
  );
}
