import WebSocket from 'ws';
import type { LcuCredentials, LcuEvent, LcuSocket } from './types';

const LOOPBACK = '127.0.0.1';

function parseEvent(raw: string): LcuEvent | null {
  if (raw === '') return null;
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(msg) || msg[0] !== 8 || msg[1] !== 'OnJsonApiEvent') return null;
  const payload: unknown = msg[2];
  if (typeof payload !== 'object' || payload === null) return null;
  const { uri, eventType, data } = payload as Record<string, unknown>;
  if (typeof uri !== 'string') return null;
  if (eventType !== 'Create' && eventType !== 'Update' && eventType !== 'Delete') return null;
  return { uri, eventType, data };
}

export function connectLcuSocket(creds: LcuCredentials): Promise<LcuSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`wss://${LOOPBACK}:${creds.port}/`, {
      // Riot'un self-signed sertifikası: yalnızca loopback'e bağlanılır.
      rejectUnauthorized: false,
      headers: {
        Authorization: `Basic ${Buffer.from(`riot:${creds.token}`).toString('base64')}`,
      },
    });
    const eventListeners = new Set<(e: LcuEvent) => void>();
    const closeListeners: (() => void)[] = [];
    let opened = false;

    ws.on('message', (data) => {
      const event = parseEvent(data.toString());
      if (event === null) return;
      for (const cb of [...eventListeners]) cb(event);
    });
    ws.on('open', () => {
      opened = true;
      ws.send(JSON.stringify([5, 'OnJsonApiEvent']));
      resolve({
        onEvent(cb) {
          eventListeners.add(cb);
          return () => {
            eventListeners.delete(cb);
          };
        },
        onClose(cb) {
          closeListeners.push(cb);
        },
        close() {
          ws.close();
        },
      });
    });
    ws.on('error', (err) => {
      if (!opened) reject(err);
    });
    ws.on('close', () => {
      if (!opened) return;
      for (const cb of closeListeners) cb();
    });
  });
}
