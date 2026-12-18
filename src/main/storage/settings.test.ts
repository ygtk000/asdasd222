import { describe, expect, it } from 'vitest';
import { defaultSettings } from './settings';

describe('defaultSettings', () => {
  it('has every module disabled', () => {
    expect(defaultSettings.autoAccept.enabled).toBe(false);
    expect(defaultSettings.pick.enabled).toBe(false);
    expect(defaultSettings.ban.enabled).toBe(false);
    expect(defaultSettings.runes.enabled).toBe(false);
    expect(defaultSettings.onboardingDone).toBe(false);
    expect(defaultSettings.general.launchAtLogin).toBe(false);
  });

  it('has the specified default values', () => {
    expect(defaultSettings.locale).toBe('tr_TR');
    expect(defaultSettings.autoAccept.delaySec).toBe(2);
    expect(defaultSettings.pick.lockSecondsBefore).toBe(10);
    expect(defaultSettings.ban.lockSecondsBefore).toBe(8);
    expect(defaultSettings.pick.general).toEqual([]);
    expect(defaultSettings.runes.templates).toEqual([]);
    for (const role of ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const) {
      expect(defaultSettings.pick.byRole[role]).toEqual([]);
      expect(defaultSettings.ban.byRole[role]).toEqual([]);
    }
  });
});
