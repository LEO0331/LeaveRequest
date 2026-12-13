import { describe, expect, it, vi } from 'vitest';
import { createDemoData, createStressData, decodeStored, loadLeaveRequests, saveLeaveRequests } from './storage';
import { STORAGE_KEY, LEAVE_QUOTAS } from './constants';
import { getUsedLeaveDays, hasOverlap } from './validation';

const now = Date.parse('2026-04-13T08:00:00Z');

function memoryStore(initial: string | null = null): Storage {
  const map = new Map<string, string>();
  if (initial !== null) map.set(STORAGE_KEY, initial);
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: key => map.get(key) ?? null,
    key: index => [...map.keys()][index] ?? null,
    removeItem: key => { map.delete(key); },
    setItem: (key, value) => { map.set(key, value); }
  };
}

describe('storage recovery and persistence', () => {
  it('seeds only absent storage with a valid deterministic dataset', () => {
    const store = memoryStore();
    const snapshot = loadLeaveRequests(store, now);
    expect(snapshot.kind).toBe('ready');
    expect(snapshot.requests).toHaveLength(40);
    expect(snapshot.requests).toEqual(createDemoData(now));
    expect(loadLeaveRequests(store, now + 86400000)).toEqual(snapshot);
    const active = snapshot.requests.filter(row => row.status === 'Approved' || row.status === 'Submitted');
    for (const row of active) {
      expect(hasOverlap(row, snapshot.requests, row.id)).toBe(false);
      expect(getUsedLeaveDays(snapshot.requests, row.userId, row.leaveType)).toBeLessThanOrEqual(LEAVE_QUOTAS[row.leaveType]);
      expect(row.durationDays).toBeGreaterThan(0);
    }
    const stress = createStressData(now);
    expect(stress).toHaveLength(10000);
    expect(new Set(stress.map(row => row.id)).size).toBe(10000);
    expect(stress.every(row => row.status === 'Rejected')).toBe(true);
  });

  it('preserves a valid empty store after deleting the last request', () => {
    const store = memoryStore();
    const snapshot = loadLeaveRequests(store, now);
    if (snapshot.kind !== 'ready') throw new Error('expected ready');
    expect(saveLeaveRequests([], snapshot.raw, store)).toBe('[]');
    expect(loadLeaveRequests(store, now)).toEqual({ kind: 'ready', requests: [], raw: '[]' });
  });

  it('preserves corrupt original bytes and blocks writes rather than reseeding', () => {
    const valid = createDemoData(now)[0];
    for (const raw of ['bad json', '{}', '[null]', JSON.stringify([valid, valid]), JSON.stringify([{ ...valid, durationDays: -1 }]), JSON.stringify([{ ...valid, history: [{}] }]), JSON.stringify([{ ...valid, startDate: '2026-02-30' }])]) {
      const store = memoryStore(raw);
      const loaded = loadLeaveRequests(store, now);
      expect(loaded).toMatchObject({ kind: 'blocked', requests: [], raw });
      expect(store.getItem(STORAGE_KEY)).toBe(raw);
    }
    expect(decodeStored(JSON.stringify([{ ...valid, durationDays: 0 }]))[0].durationDays).toBe(0);
  });

  it('handles inaccessible storage and failed writes without replacing committed data', () => {
    const store = memoryStore('[]');
    vi.spyOn(store, 'getItem').mockImplementationOnce(() => { throw new Error('disabled'); });
    expect(loadLeaveRequests(store, now)).toMatchObject({ kind: 'blocked', raw: null });
    vi.spyOn(store, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => saveLeaveRequests(createDemoData(now), '[]', store)).toThrow('quota');
    expect(store.getItem(STORAGE_KEY)).toBe('[]');
    const absent = memoryStore();
    vi.spyOn(absent, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(loadLeaveRequests(absent, now).kind).toBe('blocked');
    expect(absent.getItem(STORAGE_KEY)).toBeNull();
  });

  it('rejects a stale snapshot when another tab has changed the store', () => {
    const store = memoryStore('[]');
    const next = createDemoData(now);
    const raw = saveLeaveRequests(next, '[]', store);
    expect(() => saveLeaveRequests([], '[]', store)).toThrow(/another tab/);
    expect(store.getItem(STORAGE_KEY)).toBe(raw);
    expect(decodeStored(raw)).toEqual(next);
  });
});
