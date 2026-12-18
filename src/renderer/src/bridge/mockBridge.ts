import { defaultSettings } from '../../../main/storage/settings';
import type { Bridge } from '../../../shared/ipc';
import type { AppSnapshot } from '../../../shared/state';

export type MockBridge = Bridge & {
  emit(s: Partial<AppSnapshot>): void;
  calls: Record<string, unknown[][]>;
};

export function baseSnapshot(): AppSnapshot {
  return {
    connection: 'disconnected',
    phase: 'None',
    mode: 'unknown',
    controls: {
      stopped: false,
      selectionStopped: false,
      lobbyStopped: false,
      actions: { pick: true, ban: true, runes: true },
      manual: { pick: false, ban: false },
    },
    settings: structuredClone(defaultSettings),
    log: [],
    warnings: [],
    countdown: null,
    version: '0.0.0',
  };
}

export function createMockBridge(initial: Partial<AppSnapshot> = {}): MockBridge {
  let snapshot: AppSnapshot = { ...baseSnapshot(), ...initial };
  const subs = new Set<(s: AppSnapshot) => void>();
  const calls: Record<string, unknown[][]> = {};
  const rec = (name: string, args: unknown[]) => {
    (calls[name] ??= []).push(args);
  };
  return {
    calls,
    emit(s) {
      snapshot = { ...snapshot, ...s };
      for (const cb of [...subs]) cb(snapshot);
    },
    getSnapshot: () => Promise.resolve(snapshot),
    onSnapshot(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    setSettings: (p) => (rec('setSettings', [p]), Promise.resolve()),
    stopSelection: () => (rec('stopSelection', []), Promise.resolve()),
    stopLobby: () => (rec('stopLobby', []), Promise.resolve()),
    setAction: (a, on) => (rec('setAction', [a, on]), Promise.resolve()),
    cancelAccept: () => (rec('cancelAccept', []), Promise.resolve()),
    queryLcu: (p) => (rec('queryLcu', [p]), Promise.resolve({ ok: false })),
    getChampions: () => Promise.resolve([]),
    saveRuneTemplate: (t) => (rec('saveRuneTemplate', [t]), Promise.resolve({ ok: true as const })),
    deleteRuneTemplate: (k) => (rec('deleteRuneTemplate', [k]), Promise.resolve()),
    openExternal: (u) => (rec('openExternal', [u]), Promise.resolve()),
    completeOnboarding: () => (rec('completeOnboarding', []), Promise.resolve()),
  };
}
