import { describe, expect, it, vi } from 'vitest';
import { createActivityLog } from './activityLog';

describe('createActivityLog', () => {
  it('stores entries with a timestamp', () => {
    const log = createActivityLog();
    log.add({ module: 'm', level: 'info', message: 'hi' });
    const [e] = log.list();
    expect(e).toMatchObject({ module: 'm', level: 'info', message: 'hi' });
    expect(typeof e?.t).toBe('number');
  });

  it('drops the oldest entry when the 301st is added', () => {
    const log = createActivityLog();
    for (let i = 1; i <= 301; i++) log.add({ module: 'm', level: 'info', message: `${i}` });
    expect(log.list()).toHaveLength(300);
    expect(log.list()[0]?.message).toBe('2');
    expect(log.list()[299]?.message).toBe('301');
  });

  it('notifies subscribers until unsubscribed', () => {
    const log = createActivityLog();
    const cb = vi.fn();
    const off = log.onAdd(cb);
    log.add({ module: 'm', level: 'warn', message: 'a' });
    off();
    log.add({ module: 'm', level: 'warn', message: 'b' });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});
