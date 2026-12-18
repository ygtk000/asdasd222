export interface ActivityEntryInput {
  module: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface ActivityEntry extends ActivityEntryInput {
  t: number;
}

export type ActivityLog = ReturnType<typeof createActivityLog>;

export function createActivityLog(max = 300): {
  add(entry: ActivityEntryInput): void;
  list(): readonly ActivityEntry[];
  onAdd(cb: (entry: ActivityEntry) => void): () => void;
} {
  const entries: ActivityEntry[] = [];
  const subscribers = new Set<(entry: ActivityEntry) => void>();
  return {
    add(entry) {
      const full: ActivityEntry = { ...entry, t: Date.now() };
      entries.push(full);
      if (entries.length > max) entries.splice(0, entries.length - max);
      for (const cb of [...subscribers]) cb(full);
    },
    list: () => entries,
    onAdd(cb) {
      subscribers.add(cb);
      return () => {
        subscribers.delete(cb);
      };
    },
  };
}
