export type Role = 'TOP' | 'JUNGLE' | 'MIDDLE' | 'BOTTOM' | 'UTILITY';

export interface RuneTemplate {
  championId: number;
  role?: Role;
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  /** 9 ids: 4 primary + 2 secondary + 3 shards. */
  perkIds: number[];
}

export interface ChampSelectModuleSettings {
  enabled: boolean;
  lockSecondsBefore: number;
  byRole: Record<Role, number[]>;
  general: number[];
}

export interface AppSettings {
  locale: string;
  autoAccept: { enabled: boolean; delaySec: number };
  pick: ChampSelectModuleSettings;
  ban: ChampSelectModuleSettings;
  runes: { enabled: boolean; templates: RuneTemplate[] };
  general: { launchAtLogin: boolean };
  onboardingDone: boolean;
}

const emptyByRole = (): Record<Role, number[]> => ({
  TOP: [],
  JUNGLE: [],
  MIDDLE: [],
  BOTTOM: [],
  UTILITY: [],
});

export const defaultSettings: AppSettings = {
  locale: 'tr_TR',
  autoAccept: { enabled: false, delaySec: 2 },
  pick: { enabled: false, lockSecondsBefore: 10, byRole: emptyByRole(), general: [] },
  ban: { enabled: false, lockSecondsBefore: 8, byRole: emptyByRole(), general: [] },
  runes: { enabled: false, templates: [] },
  general: { launchAtLogin: false },
  onboardingDone: false,
};
