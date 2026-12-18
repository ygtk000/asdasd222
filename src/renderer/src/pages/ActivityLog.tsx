import { useState } from 'react';
import type { ActivityEntry } from '../../../main/core/activityLog';
import { Page } from '../components/Page';
import { strings } from '../strings';

export function formatTime(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function logToText(entries: readonly ActivityEntry[]): string {
  return [...entries]
    .reverse()
    .map((e) => `${formatTime(e.t)} [${e.level}] ${e.module}: ${e.message}`)
    .join('\n');
}

export function ActivityLog({ log }: { log: ActivityEntry[] }) {
  const [note, setNote] = useState('');
  const entries = [...log].reverse();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(logToText(log));
      setNote(strings.log.copied);
    } catch {
      setNote(strings.log.copyFailed);
    }
  };
  return (
    <Page title={strings.log.title}>
      <div className="toolbar">
        <button type="button" className="btn" onClick={() => void copy()}>
          {strings.log.copy}
        </button>
        <span role="status" className="muted">
          {note}
        </span>
      </div>
      {entries.length === 0 ? (
        <p className="muted">{strings.log.empty}</p>
      ) : (
        <ul className="log-list log-full" data-testid="log-list">
          {entries.map((e, i) => (
            <li key={`${e.t}-${i}`}>
              <time>{formatTime(e.t)}</time>
              <span className={`badge badge-${e.level}`}>{strings.log.level[e.level]}</span>
              <span className="log-module">{e.module}</span>
              <span className="log-msg">{e.message}</span>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
