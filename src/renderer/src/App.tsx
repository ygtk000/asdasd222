import { useState } from 'react';
import type { Bridge } from '../../shared/ipc';
import { resolveBridge } from './bridge/resolveBridge';
import { BridgeProvider, useApp } from './bridge/useApp';
import { Page } from './components/Page';
import { Sidebar } from './components/Sidebar';
import type { PageId } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { ActivityLog } from './pages/ActivityLog';
import { AutoAccept } from './pages/AutoAccept';
import { ChampSelect } from './pages/ChampSelect';
import { Dashboard } from './pages/Dashboard';
import { Runes } from './pages/Runes';
import { strings } from './strings';

export { resolveBridge };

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
          {page === 'auto-accept' && <AutoAccept snapshot={snapshot} api={api} />}
          {page === 'champ-select' && <ChampSelect snapshot={snapshot} api={api} />}
          {page === 'runes' && <Runes snapshot={snapshot} api={api} />}
          {page === 'log' && <ActivityLog log={snapshot.log} />}
          {page !== 'dashboard' &&
            page !== 'log' &&
            page !== 'auto-accept' &&
            page !== 'champ-select' &&
            page !== 'runes' && (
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
