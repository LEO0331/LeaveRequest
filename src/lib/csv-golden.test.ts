import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { LeaveRequest } from '../types';
import { importErrorsToCsv, parseCsv, requestsToCsv } from './csv';

const now = Date.parse('2026-04-13T08:00:00.000Z');
const row: LeaveRequest = {
  id: 'gold-1', userId: 'u-1', userName: 'Alice Chen', client: 'Acme Corp', leaveType: 'Personal',
  startDate: '2026-04-20T00:00:00.000Z', endDate: '2026-04-21T00:00:00.000Z', reason: 'Trip,\n"family"', durationDays: 1, status: 'Submitted',
  createdAt: '2026-04-13T08:00:00.000Z', updatedAt: '2026-04-13T08:00:00.000Z', history: []
};
const read = (name: string) => readFileSync('tests/fixtures/' + name, 'utf8');

it('matches the reviewed CSV export byte-for-byte, including formula protection', () => {
  const rows: LeaveRequest[] = [row, { ...row, id: 'gold-2', userId: 'u-2', leaveType: 'Sick', reason: ' =1+1', status: 'Rejected' }];
  const csv = requestsToCsv(rows);
  expect(csv).toBe(read('leave-export.golden.csv'));
  const parsed = parseCsv(csv, now);
  expect(parsed.errors).toEqual([]);
  expect(parsed.rows[0].reason).toBe(row.reason);
  expect(parsed.rows[1].reason).toBe("' =1+1");
  expect(requestsToCsv(parsed.rows)).toBe(csv);
});

it('matches the reviewed error-report bytes and physical record line number', () => {
  const csv = 'id,userId,leaveType,startDate,endDate,reason,status,createdAt,updatedAt\nbad,u-1,Personal,2026-04-20T00:00:00.000Z,2026-04-21T00:00:00.000Z,Trip,Unknown,2026-04-13T08:00:00.000Z,2026-04-13T08:00:00.000Z';
  const result = parseCsv(csv, now);
  expect(result.rows).toEqual([]);
  expect(importErrorsToCsv(result.errors)).toBe(read('leave-import-errors.golden.csv'));
});
