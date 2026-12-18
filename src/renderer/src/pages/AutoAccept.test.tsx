// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { createMockBridge } from '../bridge/mockBridge';
import { CardApp } from '../card/Card';

afterEach(cleanup);

async function openPage() {
  const bridge = createMockBridge();
  render(<App bridge={bridge} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Otomatik Kabul' }));
  return bridge;
}

describe('AutoAccept page', () => {
  it('toggle writes autoAccept.enabled', async () => {
    const b = await openPage();
    const sw = screen.getByRole('switch', { name: 'Maçı otomatik kabul et' }) as HTMLInputElement;
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    expect(b.calls.setSettings).toEqual([[{ autoAccept: { enabled: true } }]]);
  });

  it('slider is bounded 1–5 and writes delaySec', async () => {
    const b = await openPage();
    const r = screen.getByLabelText('Kabul gecikmesi') as HTMLInputElement;
    expect([r.min, r.max, r.value]).toEqual(['1', '5', '2']);
    fireEvent.change(r, { target: { value: '4' } });
    fireEvent.change(r, { target: { value: '9' } });
    expect(b.calls.setSettings).toEqual([
      [{ autoAccept: { delaySec: 4 } }],
      [{ autoAccept: { delaySec: 5 } }],
    ]);
  });

  it('explains it does not work in custom games', async () => {
    await openPage();
    expect(screen.getByText('Özel oyunlarda çalışmaz.')).toBeTruthy();
  });

  it('shows the current value from the snapshot', async () => {
    const b = createMockBridge();
    render(<App bridge={b} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Otomatik Kabul' }));
    b.emit({
      settings: { ...(await b.getSnapshot()).settings, autoAccept: { enabled: true, delaySec: 4 } },
    });
    expect(await screen.findByText('4 sn')).toBeTruthy();
  });
});

describe('Card', () => {
  it('renders nothing visible while there is no countdown', () => {
    const b = createMockBridge();
    render(<CardApp bridge={b} />);
    expect(screen.queryByRole('button', { name: 'İptal' })).toBeNull();
  });

  it('shows remaining time and cancel calls cancelAccept', async () => {
    const b = createMockBridge({ countdown: { remainingMs: 1200, cancelled: false } });
    render(<CardApp bridge={b} />);
    expect(await screen.findByText('2 sn')).toBeTruthy();
    expect(screen.getByText('Maç bulundu')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    expect(b.calls.cancelAccept).toHaveLength(1);
  });

  it('updates with snapshots and shows the cancelled message without the button', async () => {
    const b = createMockBridge({ countdown: { remainingMs: 2000, cancelled: false } });
    render(<CardApp bridge={b} />);
    await screen.findByText('2 sn');
    b.emit({ countdown: { remainingMs: 1000, cancelled: false } });
    expect(await screen.findByText('1 sn')).toBeTruthy();
    b.emit({ countdown: { remainingMs: 800, cancelled: true } });
    expect(await screen.findByText('İptal edildi, elle kabul edebilirsin')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'İptal' })).toBeNull();
  });
});
