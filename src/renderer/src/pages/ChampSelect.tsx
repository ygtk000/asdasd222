import { useState } from 'react';
import type { Role } from '../../../main/storage/settings';
import type { Bridge, DeepPartial } from '../../../shared/ipc';
import type { AppSettings } from '../../../main/storage/settings';
import type { AppSnapshot } from '../../../shared/state';
import { useChampions } from '../bridge/useChampions';
import { ChampionPicker } from '../components/ChampionPicker';
import { Page } from '../components/Page';
import { PriorityList } from '../components/PriorityList';
import { strings } from '../strings';

type ModuleKey = 'pick' | 'ban';
type ListKey = Role | 'general';

const MODULES: readonly ModuleKey[] = ['pick', 'ban'];
const ROLES: readonly Role[] = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const LIST_KEYS: readonly ListKey[] = [...ROLES, 'general'];
const MIN_LOCK = 1;
const MAX_LOCK = 60;

function parseLock(raw: string): number | null {
  if (!/^\d{1,3}$/.test(raw.trim())) return null;
  const n = Number(raw);
  return n >= MIN_LOCK && n <= MAX_LOCK ? n : null;
}

function LockField({ module, value, api }: { module: ModuleKey; value: number; api: Bridge }) {
  const t = strings.champSelect;
  const [draft, setDraft] = useState(String(value));
  const invalid = parseLock(draft) === null;
  const id = `lock-${module}`;
  return (
    <div className="field">
      <label htmlFor={id}>{t.lock}</label>
      <input
        id={id}
        className="text-input num-input"
        type="number"
        inputMode="numeric"
        min={MIN_LOCK}
        max={MAX_LOCK}
        step={1}
        value={draft}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-err` : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = parseLock(e.target.value);
          if (n !== null) void api.setSettings({ [module]: { lockSecondsBefore: n } });
        }}
      />
      {invalid && (
        <p id={`${id}-err`} className="field-error" role="alert">
          {t.lockError}
        </p>
      )}
      <p className="muted">{t.lockHelp}</p>
    </div>
  );
}

export function ChampSelect({ snapshot, api }: { snapshot: AppSnapshot; api: Bridge }) {
  const t = strings.champSelect;
  const { champions, ownedIds, loading } = useChampions(api, snapshot.connection);
  const [module, setModule] = useState<ModuleKey>('pick');
  const [listKey, setListKey] = useState<ListKey>('TOP');
  const mod = snapshot.settings[module];
  const ids = listKey === 'general' ? mod.general : mod.byRole[listKey];

  const save = (next: number[]) => {
    const patch =
      listKey === 'general'
        ? { [module]: { general: next } }
        : { [module]: { byRole: { [listKey]: next } } };
    void api.setSettings(patch as DeepPartial<AppSettings>);
  };
  const add = (id: number) => {
    if (ids.includes(id)) return;
    save([...ids, id]);
  };

  const emptyNote =
    listKey === 'general'
      ? t.emptyGeneral
      : mod.general.length > 0
        ? t.emptyRoleFallback
        : t.emptyRole;

  return (
    <Page title={t.title}>
      <div className="tabs" role="tablist" aria-label={t.modules}>
        {MODULES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            id={`tab-mod-${m}`}
            className="tab"
            aria-selected={module === m}
            aria-controls="champ-panel"
            onClick={() => setModule(m)}
          >
            {t[m]}
          </button>
        ))}
      </div>
      <section
        id="champ-panel"
        role="tabpanel"
        aria-labelledby={`tab-mod-${module}`}
        className="card champ-panel"
      >
        <div className="module-head" key={module}>
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={mod.enabled}
              onChange={(e) => void api.setSettings({ [module]: { enabled: e.target.checked } })}
            />
            <span className="track" aria-hidden="true" />
            <span>{t.enable[module]}</span>
          </label>
          <LockField module={module} value={mod.lockSecondsBefore} api={api} />
        </div>
        <p className="muted">{t.help}</p>
        {ownedIds === null && !loading && <p className="notice">{t.ownedUnknown}</p>}
        <div className="tabs tabs-sub" role="tablist" aria-label={t.rolesLabel}>
          {LIST_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              className="tab"
              aria-selected={listKey === k}
              onClick={() => setListKey(k)}
            >
              {k === 'general' ? t.general : t.roles[k]}
            </button>
          ))}
        </div>
        {loading ? (
          <p className="muted">{t.loading}</p>
        ) : (
          <div className="lists">
            <div>
              <h2>{t.listTitle}</h2>
              {ids.length === 0 ? (
                <p className="notice">{emptyNote}</p>
              ) : (
                <PriorityList ids={ids} champions={champions} ownedIds={ownedIds} onChange={save} />
              )}
            </div>
            <div>
              <h2>{t.pickerTitle}</h2>
              <ChampionPicker
                champions={champions}
                selectedIds={ids}
                ownedIds={ownedIds}
                onAdd={add}
              />
            </div>
          </div>
        )}
      </section>
    </Page>
  );
}
