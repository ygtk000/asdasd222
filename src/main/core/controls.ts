import type { Controls } from '../shared/module';
import type { PhaseChange } from './events';

type Action = 'pick' | 'ban' | 'runes';
type ManualAction = 'pick' | 'ban';

export function createControls(): Controls {
  let selectionStopped = false;
  let lobbyStopped = false;
  const enabled: Record<Action, boolean> = { pick: true, ban: true, runes: true };
  const manual: Record<ManualAction, boolean> = { pick: false, ban: false };
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const cb of [...listeners]) cb();
  };

  return {
    isStopped: () => selectionStopped || lobbyStopped,
    isSelectionStopped: () => selectionStopped,
    isLobbyStopped: () => lobbyStopped,
    stopSelection() {
      selectionStopped = true;
      notify();
    },
    stopLobby() {
      lobbyStopped = true;
      notify();
    },
    actionEnabled: (a) => enabled[a],
    setActionEnabled(a, on) {
      enabled[a] = on;
      notify();
    },
    markManual(a) {
      manual[a] = true;
      notify();
    },
    isManual: (a) => manual[a],
    onChange(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    handlePhase(c: PhaseChange) {
      let changed = false;
      if (c.from === 'ChampSelect') {
        selectionStopped = false;
        enabled.pick = enabled.ban = enabled.runes = true;
        manual.pick = manual.ban = false;
        changed = true;
      }
      if (c.to === 'None') {
        lobbyStopped = false;
        changed = true;
      }
      if (changed) notify();
    },
  };
}
