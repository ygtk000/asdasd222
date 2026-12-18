// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { createMockBridge } from './bridge/mockBridge';
import type { AppSnapshot } from '../../shared/state';
import { strings } from './strings';

afterEach(cleanup);

async function setup(init: Partial<AppSnapshot> = {}) {
  const bridge = createMockBridge(init);
  render(<App bridge={bridge} />);
  await screen.findByRole('navigation');
  return bridge;
}

describe('StatusBar', () => {
  it.each([
    ['disconnected', 'İstemci kapalı'],
    ['connecting', 'Bağlanıyor'],
    ['connected', 'Bağlı'],
  ] as const)('connection %s', async (connection, text) => {
    await setup({ connection });
    expect(
      within(screen.getByRole('region', { name: strings.status.barLabel })).getByText(text),
    ).toBeTruthy();
  });

  it.each([
    ['Lobby', 'Lobi'],
    ['Matchmaking', 'Eşleşme aranıyor'],
    ['ReadyCheck', 'Maç bulundu'],
    ['ChampSelect', 'Şampiyon seçimi'],
    ['InProgress', 'Oyunda'],
    ['EndOfGame', 'Oyun sonu'],
    ['Weird', 'Weird'],
  ])('phase %s', async (phase, text) => {
    await setup({ phase });
    expect(
      within(screen.getByRole('region', { name: strings.status.barLabel })).getByText(text),
    ).toBeTruthy();
  });

  it('stop selection only enabled in ChampSelect and calls stopSelection', async () => {
    const b = await setup({ phase: 'Lobby' });
    const btn = screen.getByRole('button', { name: 'Bu seçimi durdur' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    b.emit({ phase: 'ChampSelect' });
    await waitFor(() => expect(btn.disabled).toBe(false));
    fireEvent.click(btn);
    expect(b.calls.stopSelection).toHaveLength(1);
  });

  it('stop lobby calls stopLobby', async () => {
    const b = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Bu lobiyi durdur' }));
    expect(b.calls.stopLobby).toHaveLength(1);
  });

  it('switches call setAction and are disabled outside ChampSelect', async () => {
    const b = await setup({ phase: 'ChampSelect' });
    fireEvent.click(screen.getByRole('switch', { name: 'Ban' }));
    expect(b.calls.setAction).toEqual([['ban', false]]);
    b.emit({ phase: 'Lobby' });
    await waitFor(() =>
      expect((screen.getByRole('switch', { name: 'Pick' }) as HTMLInputElement).disabled).toBe(
        true,
      ),
    );
  });

  it('shows custom-mode note and stopped badges', async () => {
    await setup({
      mode: 'custom',
      controls: {
        stopped: true,
        selectionStopped: true,
        lobbyStopped: true,
        actions: { pick: true, ban: true, runes: true },
        manual: { pick: false, ban: false },
      },
    });
    expect(screen.getByText('Özel oyun: uygulama pasif')).toBeTruthy();
    expect(screen.getByText('Bu seçim durduruldu')).toBeTruthy();
    expect(screen.getByText('Bu lobi durduruldu')).toBeTruthy();
  });
});

describe('navigation', () => {
  it('each sidebar entry switches page and the status bar stays visible', async () => {
    await setup();
    const nav = screen.getByRole('navigation');
    for (const label of Object.values(strings.nav)) {
      fireEvent.click(within(nav).getByRole('button', { name: label }));
      expect(screen.getByRole('heading', { level: 1, name: label })).toBeTruthy();
      expect(within(nav).getByRole('button', { name: label }).getAttribute('aria-current')).toBe(
        'page',
      );
      expect(screen.getByRole('region', { name: strings.status.barLabel })).toBeTruthy();
    }
  });
});

describe('Dashboard', () => {
  it('shows module state, last 5 events, warnings', async () => {
    const log = Array.from({ length: 7 }, (_, i) => ({
      t: 1000 * i,
      module: 'm',
      level: 'info' as const,
      message: `olay ${i}`,
    }));
    const b = createMockBridge({ log, warnings: ['Dikkat!'] });
    render(<App bridge={b} />);
    await screen.findByRole('navigation');
    expect(screen.getByText('Dikkat!')).toBeTruthy();
    const items = within(screen.getByTestId('recent-list')).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[0]?.textContent).toContain('olay 6');
    expect(screen.getAllByText('Kapalı').length).toBe(4);
  });
});

describe('ActivityLog', () => {
  it('lists newest first and copies plain text', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    await setup({
      log: [
        { t: 1000, module: 'accept', level: 'info', message: 'ilk' },
        { t: 2000, module: 'pick', level: 'error', message: 'son' },
      ],
    });
    fireEvent.click(
      within(screen.getByRole('navigation')).getByRole('button', { name: 'Etkinlik Günlüğü' }),
    );
    const rows = within(screen.getByTestId('log-list')).getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('son');
    expect(rows[0]?.textContent).toContain('Hata');
    expect(rows[1]?.textContent).toContain('ilk');
    fireEvent.click(screen.getByRole('button', { name: 'Kopyala' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text.split('\n')).toHaveLength(2);
    expect(text.split('\n')[0]).toContain('[error] pick: son');
    await screen.findByText('Kopyalandı');
  });
});

describe('bridge resolution', () => {
  it('shows an error screen without window.api outside dev/mock', () => {
    vi.stubEnv('DEV', false);
    render(<App />);
    expect(screen.getByRole('alert').textContent).toContain('köprüsü bulunamadı');
    vi.unstubAllEnvs();
  });
});
