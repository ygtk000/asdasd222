// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RuneTemplate } from '../../../main/storage/settings';
import type { ChampionInfo } from '../../../shared/ipc';
import { App } from '../App';
import { baseSnapshot, createMockBridge } from '../bridge/mockBridge';
import type { MockBridge } from '../bridge/mockBridge';

afterEach(cleanup);

const ch = (id: number, name: string): ChampionInfo => ({ id, name, iconUrl: `x/${id}.png` });
const CHAMPS = [ch(1, 'Irelia'), ch(3, 'Ahri'), ch(4, 'Zed')];

const AHRI: RuneTemplate = {
  championId: 3,
  role: 'MIDDLE',
  name: 'Ahri orta',
  primaryStyleId: 8400,
  subStyleId: 8000,
  perkIds: [8437, 8446, 8444, 8453, 9101, 8014, 5005, 5010, 5013],
};

async function openPage(
  opts: {
    templates?: RuneTemplate[];
    styles?: unknown[] | null;
    perks?: unknown[] | null;
    warnings?: string[];
  } = {},
): Promise<MockBridge> {
  const settings = baseSnapshot().settings;
  settings.runes.templates = opts.templates ?? [];
  const bridge = createMockBridge(
    { settings, warnings: opts.warnings ?? [] },
    {
      champions: CHAMPS,
      owned: [1, 3, 4],
      ...(opts.styles !== undefined && { styles: opts.styles }),
      ...(opts.perks !== undefined && { perks: opts.perks }),
    },
  );
  render(<App bridge={bridge} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Rünler' }));
  await screen.findByRole('heading', { name: 'Rünler' });
  return bridge;
}

const group = (name: string) => screen.getByRole('group', { name });
const PERK_NAMES: Record<number, string> = {
  8437: 'Hortlağın Pençesi',
  8439: 'Artçı Sarsıntı',
  8446: 'Yıkım',
  8444: 'Kemik Zırhı',
  8453: 'Dirilme',
  9101: 'Aşırı Şifa',
  9111: 'Zafer',
  9104: 'Efsane: Tempo',
  8014: 'Son Nefes',
  5005: 'Saldırı Hızı',
  5010: 'Hareket Hızı',
  5013: 'Dayanıklılık ve Direnç',
};
const pick = (g: string, id: number) =>
  fireEvent.click(within(group(g)).getByRole('button', { name: PERK_NAMES[id] ?? String(id) }));

async function openEditor() {
  const btn = (await screen.findByRole('button', { name: 'Yeni şablon' })) as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
  fireEvent.click(await screen.findByRole('button', { name: 'Ahri ekle' }));
}

function fillAll() {
  pick('Anahtar taş', 8437);
  pick('Ana rün 1', 8446);
  pick('Ana rün 2', 8444);
  pick('Ana rün 3', 8453);
  pick('İkincil sıra 1', 9101);
  pick('İkincil sıra 3', 8014);
  pick('Parça 1', 5005);
  pick('Parça 2', 5010);
  pick('Parça 3', 5013);
}
const saveBtn = () => screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;

describe('Runes page editor', () => {
  it('saves a valid selection with 9 ids: 4 primary, 2 secondary, 3 shards', async () => {
    const b = await openPage();
    await openEditor();
    fillAll();
    expect(saveBtn().disabled).toBe(false);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(b.calls.saveRuneTemplate).toHaveLength(1));
    expect(b.calls.saveRuneTemplate![0]).toEqual([
      {
        championId: 3,
        name: 'Ahri',
        primaryStyleId: 8400,
        subStyleId: 8000,
        perkIds: [8437, 8446, 8444, 8453, 9101, 8014, 5005, 5010, 5013],
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull());
  });

  it('sends the chosen role and custom name', async () => {
    const b = await openPage();
    await openEditor();
    fillAll();
    fireEvent.change(screen.getByLabelText('Rol (isteğe bağlı)'), { target: { value: 'MIDDLE' } });
    fireEvent.change(screen.getByLabelText('Şablon adı'), { target: { value: 'Benim' } });
    fireEvent.click(saveBtn());
    await waitFor(() => expect(b.calls.saveRuneTemplate).toHaveLength(1));
    expect(b.calls.saveRuneTemplate![0]![0]).toMatchObject({ role: 'MIDDLE', name: 'Benim' });
  });

  it('shows perk names on chips (stat mods too) with the description as tooltip', async () => {
    await openPage();
    await openEditor();
    const keystone = within(group('Anahtar taş')).getByRole('button', {
      name: 'Hortlağın Pençesi',
    });
    expect(keystone.getAttribute('title')).toBeTruthy();
    expect(within(group('Parça 1')).getByRole('button', { name: 'Saldırı Hızı' })).toBeTruthy();
    expect(within(group('Parça 1')).queryByRole('button', { name: '5005' })).toBeNull();
  });

  it('falls back to ids when the perks query fails and editing still works', async () => {
    const b = await openPage({ perks: null });
    await openEditor();
    expect(within(group('Anahtar taş')).getByRole('button', { name: '8437' })).toBeTruthy();
    const fb = (g: string, id: number) =>
      fireEvent.click(within(group(g)).getByRole('button', { name: String(id) }));
    fb('Anahtar taş', 8437);
    fb('Ana rün 1', 8446);
    fb('Ana rün 2', 8444);
    fb('Ana rün 3', 8453);
    fb('İkincil sıra 1', 9101);
    fb('İkincil sıra 3', 8014);
    fb('Parça 1', 5005);
    fb('Parça 2', 5010);
    fb('Parça 3', 5013);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(b.calls.saveRuneTemplate).toHaveLength(1));
  });

  it('blocks two secondary runes from the same slot', async () => {
    await openPage();
    await openEditor();
    pick('İkincil sıra 1', 9101);
    const other = within(group('İkincil sıra 1')).getByRole('button', {
      name: PERK_NAMES[9111]!,
    }) as HTMLButtonElement;
    expect(other.disabled).toBe(true);
    pick('İkincil sıra 2', 9104);
    // two chosen: the third slot is closed too
    const third = within(group('İkincil sıra 3')).getByRole('button', {
      name: PERK_NAMES[8014]!,
    }) as HTMLButtonElement;
    expect(third.disabled).toBe(true);
    // deselecting frees the slot again
    pick('İkincil sıra 1', 9101);
    expect(
      (
        within(group('İkincil sıra 3')).getByRole('button', {
          name: PERK_NAMES[8014]!,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it('does not allow the primary tree as the secondary tree', async () => {
    await openPage();
    await openEditor();
    const sub = screen.getByLabelText('İkincil ağaç') as HTMLSelectElement;
    const opt = within(sub).getByRole('option', { name: 'Azim' }) as HTMLOptionElement;
    expect(opt.disabled).toBe(true);
    // moving the primary tree onto the current secondary resets the secondary
    fireEvent.change(screen.getByLabelText('Ana ağaç'), { target: { value: '8000' } });
    expect(sub.value).not.toBe('8000');
    expect(
      (within(sub).getByRole('option', { name: 'Hassasiyet' }) as HTMLOptionElement).disabled,
    ).toBe(true);
  });

  it('keeps save disabled while any slot is missing', async () => {
    await openPage();
    await openEditor();
    expect(saveBtn().disabled).toBe(true);
    pick('Anahtar taş', 8437);
    pick('Ana rün 1', 8446);
    pick('Ana rün 2', 8444);
    pick('Ana rün 3', 8453);
    pick('İkincil sıra 1', 9101);
    pick('İkincil sıra 3', 8014);
    pick('Parça 1', 5005);
    pick('Parça 2', 5010);
    expect(saveBtn().disabled).toBe(true);
    pick('Parça 3', 5013);
    expect(saveBtn().disabled).toBe(false);
  });

  it('shows server errors in Turkish and keeps the editor open', async () => {
    const b = await openPage();
    b.saveRuneTemplate = () =>
      Promise.resolve({ ok: false as const, errors: ['Anahtar taş ana stilde yok'] });
    await openEditor();
    fillAll();
    fireEvent.click(saveBtn());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Anahtar taş ana stilde yok');
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeTruthy();
  });

  it('disables editing with an info message when styles are unavailable; list stays', async () => {
    await openPage({ templates: [AHRI], styles: null });
    expect(await screen.findByText('Rün editörü için istemciye bağlı olmalısın')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Yeni şablon' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Ahri orta şablonunu düzenle' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByText('Ahri orta')).toBeTruthy();
    expect(screen.getByText('Orta')).toBeTruthy();
  });

  it('deletes a template with its key', async () => {
    const b = await openPage({ templates: [AHRI] });
    fireEvent.click(await screen.findByRole('button', { name: 'Ahri orta şablonunu sil' }));
    expect(b.calls.deleteRuneTemplate).toEqual([[{ championId: 3, role: 'MIDDLE' }]]);
    await waitFor(() => expect(screen.queryByText('Ahri orta')).toBeNull());
  });

  it('edits an existing template: prefilled, key locked, saves the same key', async () => {
    const b = await openPage({ templates: [AHRI] });
    const btn = (await screen.findByRole('button', {
      name: 'Ahri orta şablonunu düzenle',
    })) as HTMLButtonElement;
    await waitFor(() => expect(btn.disabled).toBe(false));
    fireEvent.click(btn);
    expect(saveBtn().disabled).toBe(false);
    pick('Anahtar taş', 8439);
    fireEvent.click(saveBtn());
    await waitFor(() => expect(b.calls.saveRuneTemplate).toHaveLength(1));
    expect(b.calls.saveRuneTemplate![0]).toEqual([
      { ...AHRI, perkIds: [8439, 8446, 8444, 8453, 9101, 8014, 5005, 5010, 5013] },
    ]);
  });

  it('shows the slot-full warning prominently', async () => {
    await openPage({
      warnings: ['Rün slotu dolu, bir sayfa silersen otomatik rün çalışır', 'Başka uyarı'],
    });
    const w = await screen.findByRole('alert');
    expect(w.textContent).toContain('Rün slotu dolu');
    expect(screen.queryByText('Başka uyarı')).toBeNull();
  });

  it('the enable switch writes runes.enabled and the explanation is shown', async () => {
    const b = await openPage();
    expect(screen.getByText(/mevcut sayfalarına dokunulmaz/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('switch', { name: 'Otomatik rün açık' }));
    expect(b.calls.setSettings).toEqual([[{ runes: { enabled: true } }]]);
  });
});
