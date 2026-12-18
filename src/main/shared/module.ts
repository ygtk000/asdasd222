import type { ActivityLog } from '../core/activityLog';
import type { PhaseChange } from '../core/events';
import type { ModeClass } from '../core/gameMode';
import type { LcuEvent, LcuHttp } from '../core/lcu/types';
import type { AppSettings } from '../storage/settings';

export type TimerId = unknown;

/** Implemented in Task 6. */
export interface Controls {
  isStopped(): boolean;
  actionEnabled(a: 'pick' | 'ban' | 'runes'): boolean;
  markManual(a: 'pick' | 'ban'): void;
  isManual(a: 'pick' | 'ban'): boolean;
}

export interface EngineContext {
  http(): LcuHttp | null;
  log: ActivityLog;
  settings(): AppSettings;
  now(): number;
  setTimer(fn: () => void, ms: number): TimerId;
  clearTimer(id: TimerId): void;
  onPhase(cb: (p: PhaseChange) => void): () => void;
  onEvent(uri: string | RegExp, cb: (e: LcuEvent) => void): () => void;
  mode(): ModeClass | 'unknown';
  controls?: Controls;
}

export interface ModuleManifest {
  id: string;
  title: string;
  /** Returns a stop function. */
  start(ctx: EngineContext): () => void;
}
