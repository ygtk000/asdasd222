import { readFileSync } from 'node:fs';
import type { LcuEvent } from '../lcu/types';

interface Row {
  kind: 'event' | 'snapshot';
  uri: string;
  eventType?: LcuEvent['eventType'];
  status?: number;
  data: unknown;
}

/**
 * Reads a recorded JSONL fixture. `events` are the socket events in order; `snapshots` holds the
 * last successful (status 200) GET body recorded for each uri.
 */
export function loadFixtureEvents(path: string | URL): {
  events: LcuEvent[];
  snapshots: Map<string, unknown>;
} {
  const events: LcuEvent[] = [];
  const snapshots = new Map<string, unknown>();
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as Row;
    if (row.kind === 'event') {
      events.push({ uri: row.uri, eventType: row.eventType ?? 'Update', data: row.data });
    } else if (row.status === 200) {
      snapshots.set(row.uri, row.data);
    }
  }
  return { events, snapshots };
}
