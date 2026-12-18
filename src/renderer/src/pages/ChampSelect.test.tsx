// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChampionInfo } from '../../../shared/ipc';
import { App } from '../App';
import { normalizeSearch } from '../components/ChampionPicker';
import { createMockBridge } from '../bridge/mockBridge';
import type { MockBridge } from '../bridge/mockBridge';
import { baseSnapshot } from '../bridge/mockBridge';

afterEach(cleanup);

const ch = (id: number, name: string): ChampionInfo => ({ id, name, iconUrl: `x/${id}.png` });
const CHAMPS = [ch(1, 'Irelia'), ch(2, 'İlaoi'), ch(3, 'Ahri'), ch(4, 'Zed'), ch(5, 'Yone')];

async function openPage(
  opts: { owned?: number[] | null; pick?: number[]; ban?: number[] } = {},
): Promise<MockBridge> {
  const settings = baseSnapshot().settings;
  settings.pick.byRole.TOP = opts.pick ?? [];
  settings.ban.general = opts.ban ?? [];
  const bridge = createMockBridge(
    { settings },
    { champions: CHAMPS, owned: opts.owned === undefined ? [1, 2, 3, 5] : opts.owned },
  );
  render(<App bridge={bridge} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Şampiyon Seçimi' }));
  await screen.findByRole('tab', { name: 'Üst' });
  return bridge;
}

describe('normalizeSearch', () => {
  it('folds Turkish dotted/dotless i and diacritics', () => {
    expect(normalizeSearch('İLAOİ')).toBe(normalizeSearch('ilaoi'));
    expect(normalizeSearch('Irelia')).toBe(normalizeSearch('ırelia'));
    expect(normalizeSearch('Kaï')).toBe('kai');
  });
});

describe('ChampSelect page', () => {
  it('adds a champion to the role list with the right patch', async () => {
    const b = await openPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ahri ekle' }));
    expect(b.calls.setSettings).toEqual([[{ pick: { byRole: { TOP: [3] } } }]]);
    expect(await screen.findByRole('button', { name: 'Ahri listeden çıkar' })).toBeTruthy();
  });

  it('does not add a duplicate', async () => {
    const b = await openPage({ pick: [3] });
    const btn = (await screen.findByRole('button', { name: 'Ahri ekle' })) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(b.calls.setSettings).toBeUndefined();
  });

  it('removes a champion', async () => {
    const b = await openPage({ pick: [3, 5] });
    fireEvent.click(await screen.findByRole('button', { name: 'Ahri listeden çıkar' }));
    expect(b.calls.setSettings).toEqual([[{ pick: { byRole: { TOP: [5] } } }]]);
  });

  it('reorders with up/down and disables the edges', async () => {
    const b = await openPage({ pick: [3, 5, 1] });
    const first = (await screen.findByRole('button', {
      name: 'Ahri yukarı taşı',
    })) as HTMLButtonElement;
    expect(first.disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Irelia aşağı taşı' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Yone yukarı taşı' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ahri aşağı taşı' }));
    expect(b.calls.setSettings).toEqual([
      [{ pick: { byRole: { TOP: [5, 3, 1] } } }],
      [{ pick: { byRole: { TOP: [5, 1, 3] } } }],
    ]);
  });

  it('search ignores Turkish letter case and dots (i / İ)', async () => {
    await openPage();
    const box = await screen.findByRole('searchbox', { name: 'Şampiyon ara' });
    fireEvent.change(box, { target: { value: 'ilaoi' } });
    expect(screen.getByRole('button', { name: 'İlaoi ekle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ahri ekle' })).toBeNull();
    fireEvent.change(box, { target: { value: 'IRELİA' } });
    expect(screen.getByRole('button', { name: 'Irelia ekle' })).toBeTruthy();
    fireEvent.change(box, { target: { value: 'yok böyle' } });
    expect(screen.getByText('Eşleşen şampiyon yok.')).toBeTruthy();
  });

  it('warns next to a champion that is not owned', async () => {
    await openPage({ pick: [4, 3] });
    const list = await screen.findByRole('list', { name: 'Sıralı liste' });
    const items = within(list).getAllByRole('listitem');
    expect(within(items[0]!).getByText('Sahip değilsin: atlanacak')).toBeTruthy();
    expect(within(items[1]!).queryByText('Sahip değilsin: atlanacak')).toBeNull();
  });

  it('shows no warning but an info line when the owned list is unknown', async () => {
    await openPage({ owned: null, pick: [4] });
    await screen.findByRole('list', { name: 'Sıralı liste' });
    expect(screen.queryByText('Sahip değilsin: atlanacak')).toBeNull();
    expect(screen.getByText(/sahip olunan şampiyonlar bilinmiyor/)).toBeTruthy();
  });

  it('shows the empty-list note', async () => {
    await openPage();
    expect(await screen.findByText('Bu rolde hiçbir şey yapılmaz.')).toBeTruthy();
  });

  it('notes the general fallback when only the role list is empty', async () => {
    const b = await openPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Genel yedek' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Zed ekle' }));
    expect(b.calls.setSettings).toEqual([[{ pick: { general: [4] } }]]);
    fireEvent.click(screen.getByRole('tab', { name: 'Orman' }));
    expect(await screen.findByText(/genel yedek listesi kullanılır/)).toBeTruthy();
  });

  it('ban tab edits the ban module', async () => {
    const b = await openPage({ ban: [4] });
    fireEvent.click(screen.getByRole('tab', { name: 'Ban' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Genel yedek' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yone ekle' }));
    expect(b.calls.setSettings).toEqual([[{ ban: { general: [4, 5] } }]]);
  });

  it('enable switch writes pick.enabled / ban.enabled', async () => {
    const b = await openPage();
    fireEvent.click(await screen.findByRole('switch', { name: 'Otomatik pick açık' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Ban' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Otomatik ban açık' }));
    expect(b.calls.setSettings).toEqual([
      [{ pick: { enabled: true } }],
      [{ ban: { enabled: true } }],
    ]);
  });

  it('lock seconds accepts 1–60 and rejects out-of-range input with an error', async () => {
    const b = await openPage();
    const input = (await screen.findByLabelText('Kilitlemeden önce (sn)')) as HTMLInputElement;
    expect(input.value).toBe('10');
    fireEvent.change(input, { target: { value: '25' } });
    expect(b.calls.setSettings).toEqual([[{ pick: { lockSecondsBefore: 25 } }]]);
    for (const bad of ['0', '61', '', '2.5', '-3']) {
      fireEvent.change(input, { target: { value: bad } });
      expect(screen.getByRole('alert').textContent).toBe('1 ile 60 arasında bir tam sayı gir.');
      expect(input.getAttribute('aria-invalid')).toBe('true');
    }
    expect(b.calls.setSettings).toHaveLength(1);
    fireEvent.change(input, { target: { value: '60' } });
    expect(b.calls.setSettings).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
