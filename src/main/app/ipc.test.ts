import { describe, expect, it, vi } from 'vitest';
import { IPC, type IpcMainLike, type WebContentsLike } from '../../shared/ipc';
import type { AppSnapshot } from '../../shared/state';
import type { AppService } from './appService';
import { registerIpc } from './ipc';

function setup(wc: WebContentsLike | null = null) {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const ipcMain: IpcMainLike = {
    handle: (c, l) => void handlers.set(c, l),
    removeHandler: (c) => void handlers.delete(c),
  };
  let push: (s: AppSnapshot) => void = () => undefined;
  const off = vi.fn();
  const service = {
    snapshot: vi.fn(() => ({ version: 'x' })),
    onSnapshot: vi.fn((cb: (s: AppSnapshot) => void) => {
      push = cb;
      return off;
    }),
    setSettings: vi.fn(async () => undefined),
    stopSelection: vi.fn(),
    stopLobby: vi.fn(),
    setAction: vi.fn(),
    cancelAccept: vi.fn(),
    queryLcu: vi.fn(async () => ({ ok: false })),
    saveRuneTemplate: vi.fn(async () => ({ ok: true as const })),
    deleteRuneTemplate: vi.fn(async () => undefined),
    completeOnboarding: vi.fn(async () => undefined),
  };
  const extras = {
    openExternal: vi.fn(async () => undefined),
    getChampions: vi.fn(async () => []),
  };
  const unregister = registerIpc(ipcMain, service as unknown as AppService, () => wc, extras);
  const call = (c: string, ...a: unknown[]) => handlers.get(c)!({}, ...a);
  return { handlers, service, extras, unregister, call, push: (s: AppSnapshot) => push(s), off };
}

describe('registerIpc', () => {
  it('registers every request channel and unregister removes them', () => {
    const t = setup();
    const expected = Object.values(IPC).filter((c) => c !== IPC.snapshot);
    expect([...t.handlers.keys()].sort()).toEqual([...expected].sort());
    t.unregister();
    expect(t.handlers.size).toBe(0);
    expect(t.off).toHaveBeenCalled();
  });

  it('routes valid calls to the service', async () => {
    const t = setup();
    await t.call(IPC.setAction, 'pick', true);
    expect(t.service.setAction).toHaveBeenCalledWith('pick', true);
    await t.call(IPC.stopSelection);
    await t.call(IPC.stopLobby);
    await t.call(IPC.cancelAccept);
    await t.call(IPC.completeOnboarding);
    await t.call(IPC.setSettings, { autoAccept: { enabled: true } });
    expect(t.service.setSettings).toHaveBeenCalledWith({ autoAccept: { enabled: true } });
    await t.call(IPC.queryLcu, '/lol-perks/v1/styles');
    expect(t.service.queryLcu).toHaveBeenCalledWith('/lol-perks/v1/styles');
    await t.call(IPC.deleteRuneTemplate, { championId: 1, role: 'TOP' });
    expect(t.service.deleteRuneTemplate).toHaveBeenCalledWith({ championId: 1, role: 'TOP' });
    await t.call(IPC.getChampions);
    expect(t.extras.getChampions).toHaveBeenCalled();
    await t.call(IPC.openExternal, 'https://github.com/foo/bar');
    expect(t.extras.openExternal).toHaveBeenCalledWith('https://github.com/foo/bar');
    expect(await t.call(IPC.getSnapshot)).toEqual({ version: 'x' });
  });

  it.each([
    ['nesne', 'pick', 'yes'],
    ['kötü eylem', 'hack', true],
    ['boş', undefined, undefined],
  ])('rejects invalid setAction (%s)', async (_n, a, on) => {
    const t = setup();
    await expect(t.call(IPC.setAction, a, on)).rejects.toThrow(/Geçersiz/);
    expect(t.service.setAction).not.toHaveBeenCalled();
  });

  it('rejects invalid openExternal URLs', async () => {
    const t = setup();
    for (const u of [
      'http://github.com/x',
      'https://evil.com/',
      'https://github.com.evil.com/',
      'https://user:pw@github.com/x',
      'https://github.com:8443/x',
      'javascript:alert(1)',
      'file:///etc/passwd',
      42,
      undefined,
    ])
      await expect(t.call(IPC.openExternal, u)).rejects.toThrow(/izin/);
    expect(t.extras.openExternal).not.toHaveBeenCalled();
  });

  it('lets the service reject bad settings and lcu paths without side effects', async () => {
    const t = setup();
    t.service.setSettings.mockRejectedValueOnce(new Error('Geçersiz ayar: x'));
    await expect(t.call(IPC.setSettings, { bogus: 1 })).rejects.toThrow(/Geçersiz/);
    expect(t.service.queryLcu).not.toHaveBeenCalled();
  });

  it('rejects malformed rune template calls before the service', async () => {
    const t = setup();
    await expect(t.call(IPC.saveRuneTemplate, 'x')).rejects.toThrow(/Geçersiz/);
    await expect(t.call(IPC.saveRuneTemplate, { championId: -1 })).rejects.toThrow(/Geçersiz/);
    await expect(t.call(IPC.deleteRuneTemplate, { championId: 1, role: 'X' })).rejects.toThrow(
      /Geçersiz/,
    );
    await expect(t.call(IPC.deleteRuneTemplate, null)).rejects.toThrow(/Geçersiz/);
    expect(t.service.saveRuneTemplate).not.toHaveBeenCalled();
    expect(t.service.deleteRuneTemplate).not.toHaveBeenCalled();
  });

  it('pushes snapshots to webContents, and tolerates none or destroyed', () => {
    const send = vi.fn();
    const live = setup({ send, isDestroyed: () => false });
    live.push({ version: 'v' } as AppSnapshot);
    expect(send).toHaveBeenCalledWith(IPC.snapshot, { version: 'v' });

    const none = setup(null);
    expect(() => none.push({} as AppSnapshot)).not.toThrow();

    const send2 = vi.fn();
    const dead = setup({ send: send2, isDestroyed: () => true });
    dead.push({} as AppSnapshot);
    expect(send2).not.toHaveBeenCalled();
  });
});
