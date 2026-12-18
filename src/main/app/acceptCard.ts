import type { AppSnapshot } from '../../shared/state';
import type { TimerId } from '../shared/module';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const CARD_SIZE = { width: 360, height: 180 } as const;
const MARGIN = 16;
const DEFAULT_CANCELLED_HIDE_MS = 2500;

/** Bottom-right corner of the work area (taskbar excluded), inset by a margin. */
export function cardPosition(
  workArea: Rect,
  size: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: workArea.x + workArea.width - size.width - MARGIN,
    y: workArea.y + workArea.height - size.height - MARGIN,
  };
}

/** Plain options, mapped to BrowserWindow options by the Electron-side factory. */
export interface CardWindowOptions {
  width: number;
  height: number;
  x: number;
  y: number;
  frame: false;
  transparent: false;
  resizable: false;
  skipTaskbar: true;
  focusable: false;
  alwaysOnTop: true;
  alwaysOnTopLevel: 'screen-saver';
  show: false;
}

export interface CardWindowLike {
  showInactive(): void;
  hide(): void;
  setPosition(x: number, y: number): void;
}

export interface AcceptCardDeps {
  createWindow: (opts: CardWindowOptions) => CardWindowLike;
  /** Snapshot source (AppService.onSnapshot); the countdown transitions are derived from it. */
  onSnapshot: (cb: (s: AppSnapshot) => void) => () => void;
  getWorkArea: () => Rect;
  setTimer?: (fn: () => void, ms: number) => TimerId;
  clearTimer?: (id: TimerId) => void;
  /** How long the "cancelled" message stays before the card hides. */
  cancelledHideMs?: number;
}

export function createAcceptCard(deps: AcceptCardDeps): { start(): () => void } {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as NodeJS.Timeout));
  const hideMs = deps.cancelledHideMs ?? DEFAULT_CANCELLED_HIDE_MS;

  return {
    start() {
      let win: CardWindowLike | null = null;
      let visible = false;
      let hideTimer: TimerId | null = null;

      const clearHideTimer = () => {
        if (hideTimer !== null) clearTimer(hideTimer);
        hideTimer = null;
      };
      const hide = () => {
        clearHideTimer();
        if (!visible) return;
        visible = false;
        win?.hide();
      };
      const show = () => {
        const { x, y } = cardPosition(deps.getWorkArea(), CARD_SIZE);
        if (win) win.setPosition(x, y);
        else win = deps.createWindow({ ...windowBase, x, y });
        visible = true;
        win.showInactive();
      };

      const off = deps.onSnapshot((s) => {
        const c = s.countdown;
        if (c === null) return hide();
        if (!visible) show();
        if (c.cancelled && hideTimer === null) hideTimer = setTimer(hide, hideMs);
      });
      return () => {
        off();
        clearHideTimer();
      };
    },
  };
}

const windowBase = {
  width: CARD_SIZE.width,
  height: CARD_SIZE.height,
  frame: false,
  transparent: false,
  resizable: false,
  skipTaskbar: true,
  focusable: false,
  alwaysOnTop: true,
  alwaysOnTopLevel: 'screen-saver',
  show: false,
} as const;
