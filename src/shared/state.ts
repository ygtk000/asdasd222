import type { ActivityEntry } from '../main/core/activityLog';
import type { AppSettings } from '../main/storage/settings';

export interface AppSnapshot {
  connection: 'disconnected' | 'connecting' | 'connected';
  phase: string;
  mode: 'custom' | 'summoners-rift' | 'other' | 'unknown';
  controls: {
    stopped: boolean;
    selectionStopped: boolean;
    lobbyStopped: boolean;
    actions: { pick: boolean; ban: boolean; runes: boolean };
    manual: { pick: boolean; ban: boolean };
  };
  settings: AppSettings;
  log: ActivityEntry[];
  warnings: string[];
  countdown: { remainingMs: number; cancelled: boolean } | null;
  version: string;
}
