import { describe, expect, it, vi } from 'vitest';
import type { AppSnapshot } from '../../shared/state';
import { CARD_SIZE, cardPosition, createAcceptCard } from './acceptCard';
import type { CardWindowLike, CardWindowOptions } from './acceptCard';

type Countdown = AppSnapshot['countdown'];

function setup(cancelledHideMs?: number) {
  const win = { showInactive: vi.fn(), hide: vi.fn(), setPosition: vi.fn() };
  const createWindow = vi.fn<(o: CardWindowOptions) => CardWindowLike>(() => win);
  let cb: ((s: AppSnapshot) => void) | null = null;
  const off = vi.fn();
  const onSnapshot = vi.fn((c: (s: AppSnapshot) => void) => {
    cb = c;
    return off;
  });
  const timers: { fn: () => void; ms: number; id: number; live: boolean }[] = [];
  const card = createAcceptCard({
    createWindow,
    onSnapshot,
    getWorkArea: () => ({ x: 0, y: 0, width: 1920, height: 1040 }),
    setTimer: (fn, ms) => {
      timers.push({ fn, ms, id: timers.length, live: true });
      return timers.length - 1;
    },
    clearTimer: (id) => {
      const t = timers[id as number];
      if (t) t.live = false;
    },
    ...(cancelledHideMs === undefined ? {} : { cancelledHideMs }),
  });
  const emit = (countdown: Countdown) => cb?.({ countdown } as AppSnapshot);
  return { win, createWindow, card, emit, off, timers };
}

describe('cardPosition', () => {
  it('places the card at the bottom-right of the work area with a margin', () => {
    expect(
      cardPosition({ x: 0, y: 0, width: 1920, height: 1040 }, { width: 360, height: 180 }),
    ).toEqual({
      x: 1920 - 360 - 16,
      y: 1040 - 180 - 16,
    });
  });
  it('respects a work-area origin (taskbar on the left/top, second monitor offset)', () => {
    expect(
      cardPosition({ x: 100, y: 40, width: 800, height: 600 }, { width: 360, height: 180 }),
    ).toEqual({
      x: 100 + 800 - 360 - 16,
      y: 40 + 600 - 180 - 16,
    });
  });
});

describe('createAcceptCard', () => {
  it('creates a non-focusable always-on-top frameless window lazily', () => {
    const { createWindow, card, emit } = setup();
    card.start();
    expect(createWindow).not.toHaveBeenCalled();
    emit({ remainingMs: 2000, cancelled: false });
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(createWindow.mock.calls[0]?.[0]).toEqual({
      width: CARD_SIZE.width,
      height: CARD_SIZE.height,
      x: 1920 - CARD_SIZE.width - 16,
      y: 1040 - CARD_SIZE.height - 16,
      frame: false,
      transparent: false,
      resizable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      alwaysOnTopLevel: 'screen-saver',
      show: false,
    });
  });

  it('shows without stealing focus on null → value, only once while counting', () => {
    const { win, card, emit } = setup();
    card.start();
    emit(null);
    expect(win.showInactive).not.toHaveBeenCalled();
    emit({ remainingMs: 2000, cancelled: false });
    emit({ remainingMs: 1500, cancelled: false });
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(win.setPosition).not.toHaveBeenCalled();
    emit(null);
    emit({ remainingMs: 2000, cancelled: false });
    expect(win.setPosition).toHaveBeenCalledWith(
      1920 - CARD_SIZE.width - 16,
      1040 - CARD_SIZE.height - 16,
    );
  });

  it('hides on value → null and re-shows on the next ready check', () => {
    const { win, createWindow, card, emit } = setup();
    card.start();
    emit({ remainingMs: 2000, cancelled: false });
    emit(null);
    expect(win.hide).toHaveBeenCalledTimes(1);
    emit({ remainingMs: 2000, cancelled: false });
    expect(win.showInactive).toHaveBeenCalledTimes(2);
    expect(createWindow).toHaveBeenCalledTimes(1);
  });

  it('hides shortly after a cancellation, and not again on the following null', () => {
    const { win, card, emit, timers } = setup(2500);
    card.start();
    emit({ remainingMs: 1000, cancelled: false });
    emit({ remainingMs: 900, cancelled: true });
    expect(win.hide).not.toHaveBeenCalled();
    expect(timers.at(-1)?.ms).toBe(2500);
    timers.at(-1)?.fn();
    expect(win.hide).toHaveBeenCalledTimes(1);
    emit(null);
    expect(win.hide).toHaveBeenCalledTimes(1);
  });

  it('cancels the pending hide timer when the countdown ends first', () => {
    const { win, card, emit, timers } = setup();
    card.start();
    emit({ remainingMs: 900, cancelled: true });
    emit(null);
    expect(timers.at(-1)?.live).toBe(false);
    expect(win.hide).toHaveBeenCalledTimes(1);
  });

  it('stop function unsubscribes and cancels timers', () => {
    const { card, off, emit, timers } = setup();
    const stop = card.start();
    emit({ remainingMs: 900, cancelled: true });
    stop();
    expect(off).toHaveBeenCalledTimes(1);
    expect(timers.at(-1)?.live).toBe(false);
  });
});
