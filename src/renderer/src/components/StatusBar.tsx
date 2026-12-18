import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';
import { strings } from '../strings';

export function phaseLabel(phase: string): string {
  return strings.phase[phase] ?? phase;
}

type ActionKey = 'pick' | 'ban' | 'runes';
const ACTIONS: readonly ActionKey[] = ['pick', 'ban', 'runes'];

export function StatusBar({ snapshot, api }: { snapshot: AppSnapshot; api: Bridge }) {
  const inSelect = snapshot.phase === 'ChampSelect';
  const { controls } = snapshot;
  return (
    <header className="statusbar" role="region" aria-label={strings.status.barLabel}>
      <div className="status-group">
        <span className={`dot dot-${snapshot.connection}`} aria-hidden="true" />
        <span className="status-text">
          <span className="status-key">{strings.connection.label}</span>
          <strong>{strings.connection[snapshot.connection]}</strong>
        </span>
        <span className="status-text">
          <span className="status-key">{strings.phase.label}</span>
          <strong>{phaseLabel(snapshot.phase)}</strong>
        </span>
      </div>
      <div className="status-group status-controls">
        {snapshot.mode === 'custom' && (
          <span className="badge badge-info">{strings.status.customMode}</span>
        )}
        {controls.selectionStopped && (
          <span className="badge badge-warn">{strings.status.selectionStoppedBadge}</span>
        )}
        {controls.lobbyStopped && (
          <span className="badge badge-warn">{strings.status.lobbyStoppedBadge}</span>
        )}
        <button
          type="button"
          className="btn btn-danger"
          disabled={!inSelect}
          onClick={() => void api.stopSelection()}
        >
          {strings.status.stopSelection}
        </button>
        <button type="button" className="btn" onClick={() => void api.stopLobby()}>
          {strings.status.stopLobby}
        </button>
        <div className="switches" role="group" aria-label={strings.status.actionsLabel}>
          {ACTIONS.map((a) => (
            <label key={a} className={`switch${inSelect ? '' : ' is-disabled'}`}>
              <input
                type="checkbox"
                role="switch"
                disabled={!inSelect}
                checked={controls.actions[a]}
                onChange={(e) => void api.setAction(a, e.target.checked)}
              />
              <span className="track" aria-hidden="true" />
              <span>{strings.status[a]}</span>
            </label>
          ))}
        </div>
      </div>
    </header>
  );
}
