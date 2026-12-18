import { useState } from 'react';
import type { RuneTemplate } from '../../../main/storage/settings';
import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';
import { useChampions } from '../bridge/useChampions';
import { useRuneStyles } from '../bridge/useRuneStyles';
import { Page } from '../components/Page';
import { ChampionIcon } from '../components/PriorityList';
import { RuneEditor } from '../components/RuneEditor';
import { strings } from '../strings';

const SLOT_WARNING = 'Rün slotu';

export function Runes({ snapshot, api }: { snapshot: AppSnapshot; api: Bridge }) {
  const t = strings.runes;
  const { champions, ownedIds } = useChampions(api, snapshot.connection);
  const { styles, perkNames, loading } = useRuneStyles(api, snapshot.connection);
  const [editing, setEditing] = useState<RuneTemplate | 'new' | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const { enabled, templates } = snapshot.settings.runes;
  const slotWarnings = snapshot.warnings.filter((w) => w.includes(SLOT_WARNING));
  const byChamp = new Map(champions.map((c) => [c.id, c]));
  const styleName = (id: number) => styles?.find((s) => s.id === id)?.name ?? t.unknownStyle(id);
  const canEdit = styles !== null;

  const close = () => {
    setEditing(null);
    setErrors([]);
  };
  const save = (tpl: RuneTemplate) => {
    setSaving(true);
    setErrors([]);
    api.saveRuneTemplate(tpl).then(
      (res) => {
        setSaving(false);
        if (res.ok) close();
        else setErrors(res.errors);
      },
      () => {
        setSaving(false);
        setErrors([t.saveFailed]);
      },
    );
  };

  return (
    <Page title={t.title}>
      {slotWarnings.length > 0 && (
        <div className="notice notice-warn" role="alert">
          <strong>{t.slotWarningTitle}</strong>
          {slotWarnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}
      <section className="card form-card" aria-labelledby="h-rune-switch">
        <h2 id="h-rune-switch">{t.enable}</h2>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            onChange={(e) => void api.setSettings({ runes: { enabled: e.target.checked } })}
          />
          <span className="track" aria-hidden="true" />
          <span>{t.enable}</span>
        </label>
        <p className="muted">{t.help}</p>
      </section>

      {!canEdit && !loading && (
        <div className="notice">
          <strong>{t.needClient}</strong>
          <p>{t.needClientHelp}</p>
        </div>
      )}

      {editing !== null && styles !== null ? (
        <RuneEditor
          key={editing === 'new' ? 'new' : `${editing.championId}-${editing.role ?? ''}`}
          styles={styles}
          perkNames={perkNames}
          champions={champions}
          ownedIds={ownedIds}
          {...(editing !== 'new' && { initial: editing })}
          existing={templates}
          errors={errors}
          saving={saving}
          onSave={save}
          onCancel={close}
        />
      ) : (
        <section className="card" aria-labelledby="h-rune-list">
          <div className="list-head">
            <h2 id="h-rune-list">{t.templates}</h2>
            <button
              type="button"
              className="btn"
              disabled={!canEdit}
              onClick={() => setEditing('new')}
            >
              {t.newTemplate}
            </button>
          </div>
          {templates.length === 0 ? (
            <p className="muted">{t.empty}</p>
          ) : (
            <ul className="template-list">
              {templates.map((tpl) => {
                const champ = byChamp.get(tpl.championId);
                const champName =
                  champ?.name ?? strings.champSelect.unknownChampion(tpl.championId);
                return (
                  <li key={`${tpl.championId}-${tpl.role ?? ''}`}>
                    {champ ? <ChampionIcon champion={champ} /> : <span className="champ-icon" />}
                    <div className="tpl-main">
                      <strong>{champName}</strong>
                      <span className="tag">
                        {tpl.role ? strings.champSelect.roles[tpl.role] : t.anyRole}
                      </span>
                    </div>
                    <div className="tpl-meta">
                      <span>{tpl.name}</span>
                      <span className="muted">
                        {styleName(tpl.primaryStyleId)} + {styleName(tpl.subStyleId)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      aria-label={t.edit(tpl.name)}
                      disabled={!canEdit}
                      onClick={() => setEditing(tpl)}
                    >
                      {t.editLabel}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      aria-label={t.delete(tpl.name)}
                      onClick={() =>
                        void api.deleteRuneTemplate({
                          championId: tpl.championId,
                          ...(tpl.role && { role: tpl.role }),
                        })
                      }
                    >
                      {t.deleteLabel}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </Page>
  );
}
