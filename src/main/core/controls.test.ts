import { describe, expect, it, vi } from 'vitest';
import { createControls } from './controls';

describe('createControls', () => {
  it('starts with nothing stopped, all actions enabled, no manual flags', () => {
    const c = createControls();
    expect(c.isStopped()).toBe(false);
    for (const a of ['pick', 'ban', 'runes'] as const) expect(c.actionEnabled(a)).toBe(true);
    expect(c.isManual('pick')).toBe(false);
    expect(c.isManual('ban')).toBe(false);
  });

  it('stopSelection and stopLobby each make isStopped true', () => {
    const a = createControls();
    a.stopSelection();
    expect(a.isStopped()).toBe(true);
    expect(a.isSelectionStopped()).toBe(true);
    expect(a.isLobbyStopped()).toBe(false);
    const b = createControls();
    b.stopLobby();
    expect(b.isStopped()).toBe(true);
  });

  it('leaving ChampSelect resets selection stop, action switches and manual flags but not lobby stop', () => {
    const c = createControls();
    c.stopSelection();
    c.stopLobby();
    c.setActionEnabled('pick', false);
    c.setActionEnabled('runes', false);
    c.markManual('ban');
    c.handlePhase({ from: 'ChampSelect', to: 'Lobby' });
    expect(c.isStopped()).toBe(true);
    c.handlePhase({ from: 'Lobby', to: 'Matchmaking' });
    expect(c.isStopped()).toBe(true);
    expect(c.actionEnabled('pick')).toBe(true);
    expect(c.actionEnabled('runes')).toBe(true);
    expect(c.isManual('ban')).toBe(false);
  });

  it('selection stop alone is cleared on leaving ChampSelect', () => {
    const c = createControls();
    c.stopSelection();
    c.handlePhase({ from: 'ChampSelect', to: 'GameStart' });
    expect(c.isStopped()).toBe(false);
  });

  it('falling to None resets lobby stop', () => {
    const c = createControls();
    c.stopLobby();
    c.handlePhase({ from: 'Lobby', to: 'None' });
    expect(c.isStopped()).toBe(false);
  });

  it('other transitions change nothing', () => {
    const c = createControls();
    c.stopSelection();
    c.markManual('pick');
    c.handlePhase({ from: 'Lobby', to: 'Matchmaking' });
    expect(c.isStopped()).toBe(true);
    expect(c.isManual('pick')).toBe(true);
  });

  it('markManual is per action', () => {
    const c = createControls();
    c.markManual('pick');
    expect(c.isManual('pick')).toBe(true);
    expect(c.isManual('ban')).toBe(false);
  });

  it('onChange fires on state changes and unsubscribes', () => {
    const c = createControls();
    const cb = vi.fn();
    const off = c.onChange(cb);
    c.stopSelection();
    c.stopLobby();
    c.setActionEnabled('ban', false);
    c.markManual('pick');
    expect(cb).toHaveBeenCalledTimes(4);
    c.handlePhase({ from: 'ChampSelect', to: 'Lobby' });
    expect(cb).toHaveBeenCalledTimes(5);
    off();
    c.stopSelection();
    expect(cb).toHaveBeenCalledTimes(5);
  });
});
