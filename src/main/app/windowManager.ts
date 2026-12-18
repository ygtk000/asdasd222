/** Electron-free window behaviour: close hides to tray unless quitting. */
export interface ManagedWindow {
  show(): void;
  hide(): void;
  focus(): void;
  restore(): void;
  isMinimized(): boolean;
  /** Registers the (single) `close` interceptor. */
  onClose(cb: (e: { preventDefault(): void }) => void): void;
}

export interface WindowManagerDeps {
  window: ManagedWindow;
  /** Asks the app to quit (app.quit). */
  quitApp: () => void;
}

export interface WindowManager {
  show(): void;
  /** Tray "Çık": mark quitting, then ask the app to quit. */
  quit(): void;
  /** `before-quit`: mark quitting without re-requesting a quit. */
  markQuitting(): void;
  isQuitting(): boolean;
  onSecondInstance(): void;
}

export function createWindowManager(deps: WindowManagerDeps): WindowManager {
  const { window: win } = deps;
  let quitting = false;

  win.onClose((e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });

  const show = (): void => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  return {
    show,
    quit() {
      quitting = true;
      deps.quitApp();
    },
    markQuitting() {
      quitting = true;
    },
    isQuitting: () => quitting,
    onSecondInstance: show,
  };
}

/** Calls `set` on the first sync and whenever the value changes, never otherwise. */
export function createLaunchAtLoginSync(set: (openAtLogin: boolean) => void): (v: boolean) => void {
  let last = false; // default is off; the first sync only acts when it differs
  return (v) => {
    if (v === last) return;
    last = v;
    set(v);
  };
}

export const CSP = "default-src 'self'; img-src 'self' https://ddragon.leagueoflegends.com data:";

/** Response headers with exactly one Content-Security-Policy (any existing one is replaced). */
export function withCspHeader(
  headers: Record<string, string[]> | undefined,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (k.toLowerCase() !== 'content-security-policy') out[k] = v;
  }
  out['Content-Security-Policy'] = [CSP];
  return out;
}
