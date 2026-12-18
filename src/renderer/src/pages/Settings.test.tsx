// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { createMockBridge } from '../bridge/mockBridge';
import { openGithubLink } from './Settings';

afterEach(cleanup);

async function openPage(version?: string) {
  const bridge = createMockBridge(version ? { version } : {});
  render(<App bridge={bridge} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ayarlar' }));
  return bridge;
}

describe('Settings page', () => {
  it('locale select offers tr_TR and en_US and writes locale', async () => {
    const b = await openPage();
    const sel = screen.getByLabelText('Dil') as HTMLSelectElement;
    expect(sel.value).toBe('tr_TR');
    expect([...sel.options].map((o) => o.value)).toEqual(['tr_TR', 'en_US']);
    fireEvent.change(sel, { target: { value: 'en_US' } });
    expect(b.calls.setSettings).toEqual([[{ locale: 'en_US' }]]);
  });

  it('launch at login switch writes general.launchAtLogin', async () => {
    const b = await openPage();
    const sw = screen.getByRole('switch', { name: 'Windows ile başlat' }) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    expect(b.calls.setSettings).toEqual([[{ general: { launchAtLogin: true } }]]);
  });

  it('mentions minimizing to tray', async () => {
    await openPage();
    expect(screen.getByText(/tepsiye küçülür/)).toBeTruthy();
  });

  it('module shortcuts navigate to module pages', async () => {
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: 'Rün ayarlarına git' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Rünler' })).toBeTruthy();
  });

  it('About shows version, risk text and the not-endorsed line', async () => {
    await openPage('1.2.3');
    expect(screen.getByText(/1\.2\.3/)).toBeTruthy();
    expect(screen.getByText(/Bu uygulama Riot Games ile ilişkili değildir/)).toBeTruthy();
    expect(screen.getByText(/hesabınla ilgili sorumluluk sana aittir/)).toBeTruthy();
    expect(screen.getByText('Riot Games tarafından onaylanmamıştır.')).toBeTruthy();
  });

  it('repo button opens the github link via openExternal', async () => {
    const b = await openPage();
    fireEvent.click(screen.getByRole('button', { name: 'Depoyu aç (GitHub)' }));
    expect(b.calls.openExternal).toEqual([['https://github.com/ygtk000/asdasd222']]);
  });

  it('openGithubLink refuses anything but https://github.com/', () => {
    const b = createMockBridge();
    openGithubLink(b, 'http://github.com/x');
    openGithubLink(b, 'https://evil.example/https://github.com/');
    openGithubLink(b, 'https://github.com.evil.com/x');
    expect(b.calls.openExternal ?? []).toEqual([]);
    openGithubLink(b, 'https://github.com/a/b');
    expect(b.calls.openExternal).toEqual([['https://github.com/a/b']]);
  });
});
