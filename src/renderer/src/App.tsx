import { useState } from 'react';
import type { Bridge } from '../../shared/ipc';
import { createMockBridge } from './bridge/mockBridge';
import { BridgeProvider, useApp } from './bridge/useApp';
import { Page } from './components/Page';
import { Sidebar } from './components/Sidebar';
import type { PageId } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { ActivityLog } from './pages/ActivityLog';
import { Dashboard } from './pages/Dashboard';
import { strings } from './strings';

/** Real bridge in Electron; mock only in dev or with ?mock=1. */
export function resolveBridge(): Bridge | null {
  const w = window as Partial<Window>;
  if (w.api) return w.api;
  const mock = import.meta.env.DEV || new URLSearchParams(window.location.search).has('mock');
  return mock ? createMockBridge() : null;
}

function Shell() {
  const { snapshot, api } = useApp();
  const [page, setPage] = useState<PageId>('dashboard');
  if (!snapshot) return <div className="center-screen">{strings.loading}</div>;
  return (
    <div className="shell">
      <Sidebar page={page} onNavigate={setPage} />
      <div className="main-col">
        <StatusBar snapshot={snapshot} api={api} />
        <main className="content">
          {page === 'dashboard' && <Dashboard snapshot={snapshot} />}
          {page === 'log' && <ActivityLog log={snapshot.log} />}
          {page !== 'dashboard' && page !== 'log' && (
            <Page title={strings.nav[page]}>
              <p className="muted">{strings.placeholder}</p>
            </Page>
          )}
        </main>
      </div>
    </div>
  );
}

export function App({ bridge }: { bridge?: Bridge }) {
  const [resolved] = useState(() => bridge ?? resolveBridge());
  if (!resolved)
    return (
      <div className="center-screen" role="alert">
        <h1>{strings.noBridge.title}</h1>
        <p>{strings.noBridge.body}</p>
      </div>
    );
  return (
    <BridgeProvider bridge={resolved}>
      <Shell />
    </BridgeProvider>
  );
}
