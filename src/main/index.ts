import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import { createAcceptCard, type CardWindowOptions } from './app/acceptCard';
import { createAppService, createSettingsHolder } from './app/appService';
import { createDataDragon } from './app/dataDragon';
import { registerIpc } from './app/ipc';
import { createLcuQuery } from './app/lcuQuery';
import { buildTrayMenu } from './app/tray';
import { TRAY_ICON_DATA_URL } from './app/trayIcon';
import { createLaunchAtLoginSync, createWindowManager, withCspHeader } from './app/windowManager';
import { createActivityLog } from './core/activityLog';
import { createConnectionManager } from './core/connection';
import { discoverCredentials } from './core/lcu/credentials';
import { createLcuHttp } from './core/lcu/http';
import { connectLcuSocket } from './core/lcu/socket';
import { createEngine } from './engine';
import { autoAcceptModule } from './modules/auto-accept';
import { createJsonStore } from './storage/jsonStore';
import { defaultSettings, type AppSettings } from './storage/settings';

const execFileAsync = promisify(execFile);
const isDev = !app.isPackaged && process.env['ELECTRON_RENDERER_URL'] !== undefined;

const webPreferences = {
  preload: join(import.meta.dirname, '../preload/index.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
} as const;

function hardenWebContents(win: BrowserWindow): void {
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function loadRenderer(win: BrowserWindow, page: 'index.html' | 'src/card/index.html'): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) void win.loadURL(`${devUrl}/${page === 'index.html' ? '' : page}`);
  else void win.loadFile(join(import.meta.dirname, '../renderer', page));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void main();
}

async function main(): Promise<void> {
  // Tray app: closing windows must not quit.
  app.on('window-all-closed', () => {});
  await app.whenReady();

  const mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    show: false,
    webPreferences,
  });
  hardenWebContents(mainWindow);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  loadRenderer(mainWindow, 'index.html');

  const wm = createWindowManager({
    window: {
      show: () => mainWindow.show(),
      hide: () => mainWindow.hide(),
      focus: () => mainWindow.focus(),
      restore: () => mainWindow.restore(),
      isMinimized: () => mainWindow.isMinimized(),
      onClose: (cb) => mainWindow.on('close', cb),
    },
    quitApp: () => app.quit(),
  });
  app.on('second-instance', () => wm.onSecondInstance());
  app.on('before-quit', () => wm.markQuitting());

  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({ responseHeaders: withCspHeader(details.responseHeaders) });
    });
  }

  // Composition
  const userData = app.getPath('userData');
  const store = createJsonStore<AppSettings>({
    dir: userData,
    name: 'settings',
    version: 1,
    defaults: defaultSettings,
  });
  const holder = createSettingsHolder();
  const log = createActivityLog(); // shared by connection and engine so the UI shows both
  const connection = createConnectionManager({
    discover: () =>
      discoverCredentials(
        async (command, args) =>
          (
            await execFileAsync(command, [...args], {
              windowsHide: true,
              timeout: 8000,
              maxBuffer: 4 * 1024 * 1024,
            })
          ).stdout,
        () => {},
      ),
    makeHttp: createLcuHttp,
    connectSocket: connectLcuSocket,
    log,
  });
  const engine = createEngine({ connection, settings: holder.get, log });
  const service = createAppService({
    engine,
    store,
    connection,
    settings: holder,
    autoAccept: () => autoAcceptModule.api,
    version: app.getVersion(),
  });

  const ownedQuery = createLcuQuery(() => connection.http());
  const dataDragon = createDataDragon({
    fetchJson: async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as unknown;
    },
    dir: join(userData, 'ddragon'),
    locale: () => holder.get().locale,
    ownedFallback: async () => {
      const r = await ownedQuery('/lol-champions/v1/owned-champions-minimal');
      if (!r.ok || !Array.isArray(r.data)) return null;
      return (r.data as { id?: unknown; name?: unknown }[]).flatMap((c) =>
        typeof c.id === 'number' && typeof c.name === 'string' ? [{ id: c.id, name: c.name }] : [],
      );
    },
  });

  registerIpc(ipcMain, service, () => mainWindow.webContents, {
    openExternal: (url) => shell.openExternal(url),
    getChampions: () => dataDragon.getChampions(),
  });

  // Accept countdown card
  createAcceptCard({
    onSnapshot: (cb) => service.onSnapshot(cb),
    getWorkArea: () => screen.getPrimaryDisplay().workArea,
    createWindow: (opts: CardWindowOptions) => {
      const { alwaysOnTopLevel, ...rest } = opts;
      const win = new BrowserWindow({ ...rest, webPreferences });
      win.setAlwaysOnTop(true, alwaysOnTopLevel);
      hardenWebContents(win);
      loadRenderer(win, 'src/card/index.html');
      return win;
    },
  }).start();

  // Windows login item: only when the setting changes
  const syncLogin = createLaunchAtLoginSync((openAtLogin) =>
    app.setLoginItemSettings({ openAtLogin }),
  );
  service.onSnapshot((s) => syncLogin(s.settings.general.launchAtLogin));

  // Tray
  const tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL));
  tray.setToolTip('LoL Yardımcısı');
  tray.setContextMenu(
    Menu.buildFromTemplate(
      buildTrayMenu({ show: wm.show, stopLobby: () => service.stopLobby(), quit: wm.quit }),
    ),
  );
  tray.on('click', () => wm.show());

  // Crash guard: log, never crash
  const report = (kind: string, err: unknown): void => {
    engine.log.add({
      module: 'uygulama',
      level: 'error',
      message: `${kind}: ${err instanceof Error ? err.message : String(err)}`,
    });
  };
  process.on('uncaughtException', (err) => report('Beklenmeyen hata', err));
  process.on('unhandledRejection', (reason) => report('Yakalanmamış söz reddi', reason));

  await service.init();
  syncLogin(holder.get().general.launchAtLogin);
}
