// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createMockBridge } from './mockBridge';
import { useChampions } from './useChampions';

const champs = [
  { id: 1, name: 'A', iconUrl: 'a' },
  { id: 2, name: 'B', iconUrl: 'b' },
];

describe('useChampions', () => {
  it('collects only owned champions', async () => {
    const b = createMockBridge({}, { champions: champs, owned: [2] });
    const { result } = renderHook(() => useChampions(b));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.champions).toEqual(champs);
    expect([...(result.current.ownedIds ?? [])]).toEqual([2]);
  });

  it('ownedIds is null when the LCU query fails (client offline)', async () => {
    const b = createMockBridge({}, { champions: champs, owned: null });
    const { result } = renderHook(() => useChampions(b));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ownedIds).toBeNull();
  });

  it('ownedIds is null for a malformed answer', async () => {
    const b = createMockBridge({}, { champions: champs });
    b.queryLcu = () => Promise.resolve({ ok: true, data: 'nope' });
    const { result } = renderHook(() => useChampions(b));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ownedIds).toBeNull();
  });
});
