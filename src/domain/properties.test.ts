import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { LeaveRequest, LeaveStatus } from '../types';
import { COMPANY_HOLIDAYS } from '../lib/constants';
import { calculateDurationDays } from '../lib/date';
import { getUsedLeaveDays, hasOverlap, validateDraft } from '../lib/validation';
import { parseCsv, requestsToCsv } from '../lib/csv';
import { createDemoData, decodeStored } from '../lib/storage';

const now = Date.parse('2026-04-13T08:00:00Z');
const base = createDemoData(now)[0];
const hour = 3600000;
const origin = Date.parse('2026-01-01T00:00:00Z');
const iso = (offset: number) => new Date(origin + offset * hour).toISOString();
const status = fc.constantFrom<LeaveStatus>('Submitted', 'Approved', 'Rejected', 'Cancelled');
const options = { seed: 20261213, numRuns: 200 };

describe('seeded properties', () => {
  it('matches an independent hourly UTC calendar oracle', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 8759 }), fc.integer({ min: 1, max: 720 }), (start, length) => {
      let eligible = 0;
      for (let offset = start; offset < start + length; offset++) {
        const date = new Date(origin + offset * hour);
        if ([1, 2, 3, 4, 5].includes(date.getUTCDay()) && !COMPANY_HOLIDAYS.includes(date.toISOString().slice(0, 10))) eligible++;
      }
      expect(calculateDurationDays(iso(start), iso(start + length))).toBe(Math.floor(eligible * 100 / 24) / 100);
    }), options);
  });

  it('matches half-open interval intersection, including adjacency and inactive records', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 48 }), fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 48 }), status, fc.boolean(), (a, lengthA, b, lengthB, state, sameUser) => {
      const left = { ...base, id: 'left', startDate: iso(a), endDate: iso(a + lengthA) };
      const right = { ...base, id: 'right', userId: sameUser ? base.userId : 'u-2', startDate: iso(b), endDate: iso(b + lengthB), status: state };
      const intersects = Math.max(a, b) < Math.min(a + lengthA, b + lengthB);
      expect(hasOverlap(left, [right])).toBe(sameUser && (state === 'Submitted' || state === 'Approved') && intersects);
      expect(hasOverlap(left, [right], right.id)).toBe(false);
      const activeRight = { ...right, status: 'Submitted' as const };
      expect(hasOverlap(left, [activeRight])).toBe(hasOverlap(activeRight, [{ ...left, status: 'Submitted' }]));
    }), options);
  });

  it('conserves balance in integer hundredths and excludes terminal or edited records', () => {
    const entry = fc.record({ units: fc.integer({ min: 0, max: 1500 }), status, sameUser: fc.boolean(), sameType: fc.boolean() });
    fc.assert(fc.property(fc.array(entry, { maxLength: 40 }), (entries) => {
      const rows = entries.map((value, i): LeaveRequest => ({ ...base, id: String(i), durationDays: value.units / 100, status: value.status, userId: value.sameUser ? base.userId : 'u-2', leaveType: value.sameType ? base.leaveType : 'Vacation' }));
      const units = entries.reduce((sum, v) => sum + (v.sameUser && v.sameType && ['Submitted', 'Approved'].includes(v.status) ? v.units : 0), 0);
      expect(getUsedLeaveDays(rows, base.userId, base.leaveType)).toBe(units / 100);
      const first = entries[0];
      const excluded = first && first.sameUser && first.sameType && ['Submitted', 'Approved'].includes(first.status) ? first.units : 0;
      expect(getUsedLeaveDays(rows, base.userId, base.leaveType, '0')).toBe((units - excluded) / 100);
    }), options);
  });

  it('round-trips safe CSV strings with commas, quotes, CRLF and Unicode', () => {
    const text = fc.array(fc.constantFrom('a', ',', '"', '\r', '\n', '界', '😀', ' ', '=', '+'), { maxLength: 20 }).map(parts => 'A' + parts.join('') + 'Z');
    fc.assert(fc.property(text, status, (reason, state) => {
      const row = { ...base, reason, status: state };
      const csv = requestsToCsv([row]);
      const parsed = parseCsv(csv, now, () => 'unexpected-id');
      expect(parsed.errors).toEqual([]);
      expect(parsed.rows[0]).toMatchObject({ id: row.id, reason, status: state, startDate: row.startDate, endDate: row.endDate, durationDays: row.durationDays });
      expect(requestsToCsv(parsed.rows)).toBe(csv);
      expect(decodeStored(JSON.stringify([row]))).toEqual([row]);
    }), options);
  });

  it('fuzzes malformed CSV without uncaught errors and preserves row/source correspondence', () => {
    const chunk = fc.array(fc.constantFrom('a', ',', '"', '\r', '\n', '界', ' ', '\uFEFF', '=', '\t'), { maxLength: 150 }).map(parts => parts.join(''));
    fc.assert(fc.property(chunk, (body) => {
      const header = 'id,userId,leaveType,startDate,endDate,reason,status';
      const result = parseCsv(header + '\n' + body, now, () => 'fixed-id');
      expect(result.rows.length).toBe(result.sources.length);
      expect(new Set(result.rows.map(r => r.id)).size).toBe(result.rows.length);
      for (const row of result.rows) {
        expect(validateDraft(row, [], undefined, now, 'historical-inactive')).toEqual({});
      }
      for (const error of result.errors) expect(error.rowNumber).toBeGreaterThan(0);
    }), options);
  });
});
