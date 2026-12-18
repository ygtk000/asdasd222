// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { baseSnapshot, createMockBridge } from '../bridge/mockBridge';

afterEach(cleanup);

const fresh = () => ({ settings: { ...baseSnapshot().settings, onboardingDone: false } });

async function setup(done = false) {
  const bridge = createMockBridge(done ? {} : fresh());
  render(<App bridge={bridge} />);
  await screen.findByRole('navigation', { hidden: true });
  return bridge;
}
const dialog = () => screen.queryByRole('dialog');
const next = () => fireEvent.click(screen.getByRole('button', { name: 'İleri' }));

describe('Onboarding', () => {
  it('shows when onboardingDone is false', async () => {
    await setup();
    expect(dialog()).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Ne yapar/ })).toBeTruthy();
  });

  it('is hidden when onboardingDone is true', async () => {
    await setup(true);
    expect(dialog()).toBeNull();
  });

  it('global skip completes onboarding and enables no module', async () => {
    const b = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Tanıtımı atla' }));
    expect(b.calls.completeOnboarding).toHaveLength(1);
    expect(b.calls.setSettings ?? []).toEqual([]);
    expect(await screen.findByRole('navigation')).toBeTruthy();
    expect(dialog()).toBeNull();
  });

  it('walks the steps; every step has Atla (including the risk step)', async () => {
    const b = await setup();
    const titles = [/Ne yapar/, /Risk/, /Modülleri aç/, /Hazırsın/];
    for (let i = 0; i < 4; i++) {
      expect(screen.getByRole('heading', { name: titles[i] })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Atla' })).toBeTruthy();
      if (i === 1) {
        expect(screen.getByText('Riot Games tarafından onaylanmamıştır.')).toBeTruthy();
        expect(screen.getByText(/sorumluluk sana aittir/)).toBeTruthy();
      }
      if (i < 3) next();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Bitir' }));
    expect(b.calls.completeOnboarding).toHaveLength(1);
    expect(b.calls.setSettings ?? []).toEqual([]);
  });

  it('Atla moves on one step and skipping everything enables nothing', async () => {
    const b = await setup();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Atla' }));
    expect(screen.getByRole('heading', { name: /Hazırsın/ })).toBeTruthy();
    expect(b.calls.completeOnboarding ?? []).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Atla' }));
    expect(b.calls.completeOnboarding).toHaveLength(1);
    expect(b.calls.setSettings ?? []).toEqual([]);
  });

  it('step 3 switch writes only that module', async () => {
    const b = await setup();
    next();
    next();
    const group = screen.getByRole('group', { name: 'Modüller' });
    for (const n of ['Otomatik kabul', 'Otomatik pick', 'Otomatik ban', 'Otomatik rün']) {
      expect((within(group).getByRole('switch', { name: n }) as HTMLInputElement).checked).toBe(
        false,
      );
    }
    fireEvent.click(within(group).getByRole('switch', { name: 'Otomatik ban' }));
    expect(b.calls.setSettings).toEqual([[{ ban: { enabled: true } }]]);
    const s = (await b.getSnapshot()).settings;
    expect([s.autoAccept.enabled, s.pick.enabled, s.ban.enabled, s.runes.enabled]).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(b.calls.completeOnboarding ?? []).toHaveLength(0);
  });
});
