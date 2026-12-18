import { createContext, createElement, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';

const BridgeContext = createContext<Bridge | null>(null);

export function BridgeProvider({ bridge, children }: { bridge: Bridge; children: ReactNode }) {
  return createElement(BridgeContext.Provider, { value: bridge }, children);
}

export function useApp(): { snapshot: AppSnapshot | null; api: Bridge } {
  const api = useContext(BridgeContext);
  if (!api) throw new Error('BridgeProvider eksik');
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  useEffect(() => {
    let alive = true;
    const off = api.onSnapshot((s) => {
      if (alive) setSnapshot(s);
    });
    void api.getSnapshot().then((s) => {
      if (alive) setSnapshot((cur) => cur ?? s);
    });
    return () => {
      alive = false;
      off();
    };
  }, [api]);
  return { snapshot, api };
}
