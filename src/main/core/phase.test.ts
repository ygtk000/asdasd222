import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TypedEmitter } from './events';
import { createPhaseTracker } from './phase';
import type { PhaseChange } from './phase';

type Events = { phase: PhaseChange };

function setup() {
  const emitter = new TypedEmitter<Events>();
  const changes: PhaseChange[] = [];
  emitter.on('phase', (c) => changes.push(c));
  return { emitter, changes, tracker: createPhaseTracker(emitter) };
}

describe('createPhaseTracker', () => {
  it('replays the fixture phase rows into the expected transitions', () => {
    const { changes, tracker } = setup();
    const url = new URL('./testing/fixtures/practice-champ-select.jsonl', import.meta.url);
    const rows = readFileSync(url, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { uri: string; data: unknown });
    for (const row of rows) {
      if (row.uri === '/lol-gameflow/v1/gameflow-phase') tracker.handleGameflowPhase(row.data);
    }
    expect(changes).toEqual([
      { from: 'None', to: 'Lobby' },
      { from: 'Lobby', to: 'Matchmaking' },
      { from: 'Matchmaking', to: 'ReadyCheck' },
      { from: 'ReadyCheck', to: 'ChampSelect' },
      { from: 'ChampSelect', to: 'Lobby' },
      { from: 'Lobby', to: 'None' },
    ]);
    expect(tracker.current()).toBe('None');
  });

  it('does not emit on a repeated phase', () => {
    const { changes, tracker } = setup();
    tracker.handleGameflowPhase('Lobby');
    tracker.handleGameflowPhase('Lobby');
    expect(changes).toHaveLength(1);
  });

  it('ignores non-string payloads', () => {
    const { changes, tracker } = setup();
    tracker.handleGameflowPhase(null);
    tracker.handleGameflowPhase(3);
    tracker.handleGameflowPhase({ a: 1 });
    expect(changes).toEqual([]);
    expect(tracker.current()).toBe('None');
  });

  it('a throwing listener does not block the next one and is reported', () => {
    const onError = vi.fn();
    const emitter = new TypedEmitter<Events>(onError);
    const second = vi.fn();
    emitter.on('phase', () => {
      throw new Error('boom');
    });
    emitter.on('phase', second);
    createPhaseTracker(emitter).handleGameflowPhase('Lobby');
    expect(second).toHaveBeenCalledWith({ from: 'None', to: 'Lobby' });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe stops delivery', () => {
    const emitter = new TypedEmitter<Events>();
    const cb = vi.fn();
    const off = emitter.on('phase', cb);
    off();
    emitter.emit('phase', { from: 'None', to: 'Lobby' });
    expect(cb).not.toHaveBeenCalled();
  });
});
