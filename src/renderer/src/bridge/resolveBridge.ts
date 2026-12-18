import type { Bridge } from '../../../shared/ipc';
import { baseSnapshot, createMockBridge } from './mockBridge';

/** Real bridge in Electron; mock only in dev or with ?mock=1. */
export function resolveBridge(): Bridge | null {
  const w = window as Partial<Window>;
  if (w.api) return w.api;
  const mock = import.meta.env.DEV || new URLSearchParams(window.location.search).has('mock');
  if (!mock) return null;
  // ?onboarding=1 shows the first-run tour in the mock (screenshots, manual checks).
  const fresh = new URLSearchParams(window.location.search).has('onboarding');
  const base = baseSnapshot();
  return createMockBridge(fresh ? { settings: { ...base.settings, onboardingDone: false } } : {});
}
