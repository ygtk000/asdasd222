import { describe, expect, it, vi } from 'vitest';
import { buildTrayMenu } from './tray';
import {
  CSP,
  createLaunchAtLoginSync,
  createWindowManager,
  withCspHeader,
  type ManagedWindow,
} from './windowManager';

function setup() {
  let onClose: ((e: { preventDefault(): void }) => void) | null = null;
  const win = {
    show: vi.fn(),
    hide: vi.fn(),
    focus: vi.fn(),
    restore: vi.fn(),
    isMinimized: vi.fn(() => false),
    onClose: vi.fn((cb: (e: { preventDefault(): void }) => void) => {
      onClose = cb;
    }),
  } satisfies ManagedWindow;
  const quitApp = vi.fn();
  const wm = createWindowManager({ window: win, quitApp });
  const close = () => {
    const e = { preventDefault: vi.fn() };
    onClose?.(e);
    return e;
  };
  return { win, wm, quitApp, close };
}

describe('windowManager', () => {
  it('hides instead of closing', () => {
    const { win, close } = setup();
    const e = close();
    expect(e.preventDefault).toHaveBeenCalled();
    expect(win.hide).toHaveBeenCalled();
  });

  it('really closes after quit()', () => {
    const { win, wm, quitApp, close } = setup();
    wm.quit();
    expect(quitApp).toHaveBeenCalled();
    const e = close();
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(win.hide).not.toHaveBeenCalled();
  });

  it('markQuitting (before-quit) lets close through without calling quitApp', () => {
    const { wm, quitApp, close } = setup();
    wm.markQuitting();
    expect(close().preventDefault).not.toHaveBeenCalled();
    expect(quitApp).not.toHaveBeenCalled();
  });

  it('show() shows and focuses, restoring a minimized window', () => {
    const { win, wm } = setup();
    win.isMinimized.mockReturnValue(true);
    wm.show();
    expect(win.restore).toHaveBeenCalled();
    expect(win.show).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
  });

  it('second instance shows the window', () => {
    const { win, wm } = setup();
    wm.onSecondInstance();
    expect(win.show).toHaveBeenCalled();
  });

  it('tray menu: Göster shows the window, Çık quits, lobby stop stops lobby', () => {
    const { win, wm, quitApp } = setup();
    const stopLobby = vi.fn();
    const tpl = buildTrayMenu({ show: wm.show, stopLobby, quit: wm.quit });
    expect(tpl.map((i) => i.label).filter(Boolean)).toEqual(['Göster', 'Bu lobiyi durdur', 'Çık']);
    tpl[0]?.click?.();
    expect(win.show).toHaveBeenCalled();
    tpl.find((i) => i.label === 'Bu lobiyi durdur')?.click?.();
    expect(stopLobby).toHaveBeenCalled();
    tpl.find((i) => i.label === 'Çık')?.click?.();
    expect(quitApp).toHaveBeenCalled();
  });
});

describe('createLaunchAtLoginSync', () => {
  it('calls setter only when the value changes', () => {
    const set = vi.fn();
    const sync = createLaunchAtLoginSync(set);
    sync(false);
    sync(false);
    sync(true);
    sync(true);
    sync(false);
    expect(set.mock.calls).toEqual([[true], [false]]);
  });

  it('applies a true initial value', () => {
    const set = vi.fn();
    createLaunchAtLoginSync(set)(true);
    expect(set).toHaveBeenCalledWith(true);
  });
});

describe('withCspHeader', () => {
  it('adds the CSP and keeps other headers', () => {
    const out = withCspHeader({ 'X-A': ['1'] });
    expect(out['Content-Security-Policy']).toEqual([CSP]);
    expect(out['X-A']).toEqual(['1']);
  });

  it('replaces an existing CSP regardless of case', () => {
    const out = withCspHeader({ 'content-security-policy': ['x'] });
    expect(Object.keys(out).filter((k) => /content-security-policy/i.test(k))).toHaveLength(1);
    expect(out['Content-Security-Policy']).toEqual([CSP]);
  });

  it('matches the required policy', () => {
    expect(CSP).toBe(
      "default-src 'self'; img-src 'self' https://ddragon.leagueoflegends.com data:",
    );
  });
});
