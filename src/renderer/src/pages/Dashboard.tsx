import type { AppSnapshot } from '../../../shared/state';
import { Page } from '../components/Page';
import { strings } from '../strings';
import { formatTime } from './ActivityLog';

export function Dashboard({ snapshot }: { snapshot: AppSnapshot }) {
  const s = snapshot.settings;
  const modules: [string, boolean][] = [
    [strings.dashboard.autoAccept, s.autoAccept.enabled],
    [strings.dashboard.pick, s.pick.enabled],
    [strings.dashboard.ban, s.ban.enabled],
    [strings.dashboard.runes, s.runes.enabled],
  ];
  const recent = snapshot.log.slice(-5).reverse();
  return (
    <Page title={strings.dashboard.title}>
      <div className="grid">
        <section className="card" aria-labelledby="h-modules">
          <h2 id="h-modules">{strings.dashboard.modules}</h2>
          <ul className="module-list">
            {modules.map(([name, on]) => (
              <li key={name}>
                <span>{name}</span>
                <span className={`badge ${on ? 'badge-ok' : 'badge-off'}`}>
                  {on ? strings.dashboard.on : strings.dashboard.off}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card" aria-labelledby="h-warn">
          <h2 id="h-warn">{strings.dashboard.warnings}</h2>
          {snapshot.warnings.length === 0 ? (
            <p className="muted">{strings.dashboard.noWarnings}</p>
          ) : (
            <ul className="warn-list">
              {snapshot.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </section>
        <section className="card card-wide" aria-labelledby="h-recent">
          <h2 id="h-recent">{strings.dashboard.recent}</h2>
          {recent.length === 0 ? (
            <p className="muted">{strings.dashboard.noActivity}</p>
          ) : (
            <ul className="log-list" data-testid="recent-list">
              {recent.map((e) => (
                <li key={`${e.t}-${e.message}`}>
                  <time>{formatTime(e.t)}</time>
                  <span className={`badge badge-${e.level}`}>{strings.log.level[e.level]}</span>
                  <span className="log-msg">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Page>
  );
}
