import { useState } from 'react';
import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';
import { strings } from '../strings';
import { RiskNotice } from './RiskNotice';

const STEPS = 4;
const t = strings.onboarding;

type ModuleKey = 'autoAccept' | 'pick' | 'ban' | 'runes';
const MODULES: { key: ModuleKey; label: string }[] = [
  { key: 'autoAccept', label: strings.dashboard.autoAccept },
  { key: 'pick', label: strings.dashboard.pick },
  { key: 'ban', label: strings.dashboard.ban },
  { key: 'runes', label: strings.dashboard.runes },
];

export function Onboarding({ snapshot, api }: { snapshot: AppSnapshot; api: Bridge }) {
  const [step, setStep] = useState(0);
  const finish = () => void api.completeOnboarding();
  const advance = () => (step >= STEPS - 1 ? finish() : setStep(step + 1));
  const last = step === STEPS - 1;

  return (
    <div className="onboarding-backdrop">
      <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="ob-title">
        <div className="onboarding-top">
          <span className="tag">{t.stepOf(step + 1, STEPS)}</span>
          <button type="button" className="btn" onClick={finish}>
            {t.skipAll}
          </button>
        </div>
        <div className="onboarding-body">
          {step === 0 && (
            <>
              <h1 id="ob-title">{t.step1.title}</h1>
              <div className="two-col">
                <section className="card">
                  <h2>{t.step1.doesTitle}</h2>
                  <ul className="plain-list">
                    {t.step1.does.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </section>
                <section className="card">
                  <h2>{t.step1.doesNotTitle}</h2>
                  <ul className="plain-list">
                    {t.step1.doesNot.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </section>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <h1 id="ob-title">{t.step2.title}</h1>
              <RiskNotice />
            </>
          )}
          {step === 2 && (
            <>
              <h1 id="ob-title">{t.step3.title}</h1>
              <p className="muted">{t.step3.help}</p>
              <div className="card module-switches" role="group" aria-label={t.step3.group}>
                {MODULES.map((m) => (
                  <label key={m.key} className="switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={snapshot.settings[m.key].enabled}
                      onChange={(e) =>
                        void api.setSettings({ [m.key]: { enabled: e.target.checked } })
                      }
                    />
                    <span className="track" aria-hidden="true" />
                    <span>{m.label}</span>
                  </label>
                ))}
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h1 id="ob-title">{t.step4.title}</h1>
              <p>{t.step4.body}</p>
            </>
          )}
        </div>
        <div className="onboarding-actions">
          <button type="button" className="btn" onClick={advance}>
            {t.skip}
          </button>
          <button type="button" className="btn btn-primary" onClick={advance}>
            {last ? t.finish : t.next}
          </button>
        </div>
      </div>
    </div>
  );
}
