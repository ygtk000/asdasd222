import type { Bridge } from '../../../shared/ipc';
import { createMockBridge } from './mockBridge';

/** Real bridge in Electron; mock only in dev or with ?mock=1. */
export function resolveBridge(): Bridge | null {
  const w = window as Partial<Window>;
  if (w.api) return w.api;
  const mock = import.meta.env.DEV || new URLSearchParams(window.location.search).has('mock');
  return mock ? createMockBridge() : null;
}
