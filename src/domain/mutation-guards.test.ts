import { expect, it } from 'vitest';
import { createDemoData, saveLeaveRequests } from '../lib/storage';
import { hasOverlap, validateDraft } from '../lib/validation';

const now = Date.parse('2026-04-13T08:00:00Z');
const row = { ...createDemoData(now)[0], id: 'r', leaveType: 'Personal' as const, startDate: '2026-04-20T00:00:00Z', endDate: '2026-04-21T00:00:00Z', durationDays: 6, status: 'Submitted' as const };

it('rejects true overlap but permits either adjacent boundary and disjoint periods', () => {
  const period = (startDate: string, endDate: string) => ({ ...row, startDate, endDate });
  expect(hasOverlap(period('2026-04-19T00:00:00Z', row.startDate), [row])).toBe(false);
  expect(hasOverlap(period(row.endDate, '2026-04-22T00:00:00Z'), [row])).toBe(false);
  expect(hasOverlap(period('2026-04-18T00:00:00Z', '2026-04-19T00:00:00Z'), [row])).toBe(false);
  expect(hasOverlap(period(row.startDate, row.endDate), [row])).toBe(true);
});

it('accepts exact remaining quota and rejects even one additional hundredth', () => {
  const draft = { ...row, startDate: '2026-04-22T00:00:00Z', endDate: '2026-04-23T00:00:00Z' };
  expect(validateDraft(draft, [row], undefined, now)).toEqual({});
  expect(validateDraft(draft, [{ ...row, durationDays: 6.01 }], undefined, now).balance).toMatch(/Insufficient balance/);
});

it('compares expected storage bytes before any write', () => {
  localStorage.setItem('leave-requests-v1', '[]');
  try {
    expect(() => saveLeaveRequests([row], 'stale')).toThrow(/another tab/);
    expect(localStorage.getItem('leave-requests-v1')).toBe('[]');
    const raw = saveLeaveRequests([row], '[]');
    expect(localStorage.getItem('leave-requests-v1')).toBe(raw);
  } finally {
    localStorage.removeItem('leave-requests-v1');
  }
});
