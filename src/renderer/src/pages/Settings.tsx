import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';
import { Page } from '../components/Page';
import { RiskNotice } from '../components/RiskNotice';
import type { PageId } from '../components/Sidebar';
import { strings } from '../strings';

export const REPO_URL = 'https://github.com/ygtk000/asdasd222';
const LOCALES = ['tr_TR', 'en_US'];
const SHORTCUTS: PageId[] = ['auto-accept', 'champ-select', 'runes'];

/** Only opens https://github.com/ links; main re-validates against its own allow list. */
export function openGithubLink(api: Bridge, url: string) {
  if (url.startsWith('https://github.com/')) void api.openExternal(url);
}

export function Settings({
  snapshot,
  api,
  onNavigate,
}: {
  snapshot: AppSnapshot;
  api: Bridge;
  onNavigate: (p: PageId) => void;
}) {
  const t = strings.settings;
  const { locale, general } = snapshot.settings;
  return (
    <Page title={t.title}>
      <div className="stack">
        <section className="card form-card" aria-labelledby="h-general">
          <h2 id="h-general">{t.general}</h2>
          <div className="field">
            <label htmlFor="st-locale">{t.locale}</label>
            <select
              id="st-locale"
              className="text-input select-input"
              value={locale}
              onChange={(e) => void api.setSettings({ locale: e.target.value })}
            >
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {t.localeOptions[l]}
                </option>
              ))}
            </select>
            <p className="muted">{t.localeHelp}</p>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={general.launchAtLogin}
              onChange={(e) =>
                void api.setSettings({ general: { launchAtLogin: e.target.checked } })
              }
            />
            <span className="track" aria-hidden="true" />
            <span>{t.launchAtLogin}</span>
          </label>
          <p className="muted">{t.launchHelp}</p>
          <p className="notice">{t.trayInfo}</p>
        </section>

        <section className="card form-card" aria-labelledby="h-shortcuts">
          <h2 id="h-shortcuts">{t.shortcuts}</h2>
          <div className="toolbar shortcut-row">
            {SHORTCUTS.map((p) => (
              <button key={p} type="button" className="btn" onClick={() => onNavigate(p)}>
                {t.shortcut[p]}
              </button>
            ))}
          </div>
        </section>

        <section className="card form-card" aria-labelledby="h-about">
          <h2 id="h-about">{t.about}</h2>
          <p>
            {t.version}: <strong>{snapshot.version}</strong>
          </p>
          <RiskNotice />
          <div>
            <button type="button" className="btn" onClick={() => openGithubLink(api, REPO_URL)}>
              {t.repo}
            </button>
          </div>
        </section>
      </div>
    </Page>
  );
}
