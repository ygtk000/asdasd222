import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';
import { Page } from '../components/Page';
import { strings } from '../strings';

const MIN_DELAY = 1;
const MAX_DELAY = 5;

export function AutoAccept({ snapshot, api }: { snapshot: AppSnapshot; api: Bridge }) {
  const { enabled, delaySec } = snapshot.settings.autoAccept;
  const t = strings.autoAccept;
  return (
    <Page title={t.title}>
      <section className="card form-card" aria-labelledby="h-aa">
        <h2 id="h-aa">{t.enable}</h2>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            onChange={(e) => void api.setSettings({ autoAccept: { enabled: e.target.checked } })}
          />
          <span className="track" aria-hidden="true" />
          <span>{t.enable}</span>
        </label>
        <div className="field">
          <label htmlFor="aa-delay">{t.delay}</label>
          <div className="range-row">
            <input
              id="aa-delay"
              type="range"
              min={MIN_DELAY}
              max={MAX_DELAY}
              step={1}
              value={delaySec}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                if (!Number.isFinite(n)) return;
                const delay = Math.min(MAX_DELAY, Math.max(MIN_DELAY, n));
                void api.setSettings({ autoAccept: { delaySec: delay } });
              }}
            />
            <output htmlFor="aa-delay" className="range-value">
              {t.delayValue(delaySec)}
            </output>
          </div>
        </div>
        <p className="muted">{t.help}</p>
        <p className="notice">{t.customNote}</p>
        <p className="muted">{t.independent}</p>
      </section>
    </Page>
  );
}
