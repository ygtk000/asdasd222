import type { GamePhase, PhaseChange, TypedEmitter } from './events';

export type { GamePhase, PhaseChange };

export function createPhaseTracker(emitter: TypedEmitter<{ phase: PhaseChange }>): {
  handleGameflowPhase(raw: unknown): void;
  current(): GamePhase;
} {
  let current: GamePhase = 'None';
  return {
    handleGameflowPhase(raw) {
      if (typeof raw !== 'string' || raw === current) return;
      const from = current;
      current = raw;
      emitter.emit('phase', { from, to: raw });
    },
    current: () => current,
  };
}
