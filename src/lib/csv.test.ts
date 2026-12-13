import { describe, expect, it } from 'vitest';
import { csvTemplate, importErrorsToCsv, parseCsv, requestsToCsv } from './csv';
import { LeaveRequest } from '../types';

describe('csv helpers', () => {
  it('parses valid rows and reports invalid rows', () => {
    const content = [
      'id,userId,leaveType,startDate,endDate,reason,status,createdAt,updatedAt',
      'r-1,u-1,Vacation,2026-04-10T08:00:00.000Z,2026-04-11T08:00:00.000Z,Trip,Submitted,2026-03-01T00:00:00.000Z,2026-03-01T00:00:00.000Z',
      'r-2,unknown,Sick,2026-04-10T08:00:00.000Z,2026-04-11T08:00:00.000Z,Sick leave,Submitted,2026-03-01T00:00:00.000Z,2026-03-01T00:00:00.000Z',
      'r-3,u-1,Vacation,invalid-date,2026-04-11T08:00:00.000Z,Bad date,Submitted,2026-03-01T00:00:00.000Z,2026-03-01T00:00:00.000Z'
    ].join('\n');

    const result = parseCsv(content);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].id).toBe('r-1');
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0].rowNumber).toBe(3);
    expect(result.errors[1].reason).toContain('Invalid startDate');
  });

  it('reports missing required headers', () => {
    const content = ['id,userId,leaveType,startDate,endDate', 'r-1,u-1,Vacation,2026-04-10,2026-04-11'].join('\n');
    const result = parseCsv(content);

    expect(result.rows).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].reason).toContain('Missing required headers');
  });

  it('exports import errors as csv', () => {
    const csv = importErrorsToCsv([
      { rowNumber: 2, reason: 'Unknown userId: bad', row: 'raw,line' }
    ]);

    expect(csv).toContain('rowNumber,reason,rowData');
    expect(csv).toContain('2,Unknown userId: bad,"raw,line"');
  });

  it('sanitizes formula-like values in csv export', () => {
    const rows: LeaveRequest[] = [
      {
        id: 'r-1',
        userId: 'u-1',
        userName: 'Alice Chen',
        client: 'Acme Corp',
        leaveType: 'Vacation',
        startDate: '2026-04-10T08:00:00.000Z',
        endDate: '2026-04-11T08:00:00.000Z',
        reason: '=cmd',
        durationDays: 1,
        status: 'Submitted',
        createdAt: '2026-03-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
        history: []
      }
    ];

    const csv = requestsToCsv(rows);
    expect(csv).toContain("'=cmd");
  });

  it('generates a usable template with headers and one sample row', () => {
    const template = csvTemplate();
    const lines = template.split('\n');
    expect(lines[0]).toContain('id,userId,leaveType,startDate,endDate,reason,status,createdAt,updatedAt');
    expect(lines).toHaveLength(2);
  });

  it('rejects unknown status instead of silently changing it', () => {
    const content = [
      'id,userId,leaveType,startDate,endDate,reason,status,createdAt,updatedAt',
      'r-10,u-1,Vacation,2026-04-10T08:00:00.000Z,2026-04-11T08:00:00.000Z,Trip,UnknownStatus,2026-03-01T00:00:00.000Z,2026-03-01T00:00:00.000Z'
    ].join('\n');

    const result = parseCsv(content);
    expect(result.rows).toHaveLength(0);
    expect(result.errors[0].reason).toContain('Unknown status');
  });

  it('sanitizes dangerous values in error csv export', () => {
    const csv = importErrorsToCsv([
      { rowNumber: 4, reason: '=BAD()', row: '+row,data' }
    ]);

    expect(csv).toContain("'=BAD()");
    expect(csv).toContain("'+row,data");
  });
});

describe('record-oriented CSV', () => {
  const header = 'id,userId,leaveType,startDate,endDate,reason,status,createdAt,updatedAt';
  const at = Date.parse('2026-04-13T00:00:00Z');
  const row = (id: string, reason: string, status = 'Submitted') =>
    [id, 'u-1', 'Vacation', '2026-04-15T09:00:00Z', '2026-04-16T09:00:00Z', reason, status, '', ''].join(',');

  it('accepts BOM, CRLF, quoted commas/newlines and escaped quotes; tracks physical lines', () => {
    const content = '\uFEFF' + header + '\r\n' + row('a', '"Trip,\r\n""family"""') + '\r\n' + row('b', 'Other');
    const result = parseCsv(content, at);
    expect(result.errors).toEqual([]);
    expect(result.rows.map(r => r.reason)).toEqual(['Trip,\r\n"family"', 'Other']);
    expect(result.sources.map(s => s.rowNumber)).toEqual([2, 4]);
    expect(parseCsv(requestsToCsv(result.rows), at).rows.map(r => r.reason)).toEqual(result.rows.map(r => r.reason));
  });

  it('rejects malformed quoting, duplicate headers, invalid dates and duplicate IDs', () => {
    const result = parseCsv([header, row('a', 'Okay'), row('a', 'Duplicate'), row('b', 'bad"quote'), row('c', 'x'.repeat(51)), row('d', 'Fine').replace('2026-04-15', '2026-02-30'), row('e', 'Fine').replace('2026-04-16', '2026-04-14'), row('f', '"unfinished')].join('\n'), at);
    expect(result.rows).toHaveLength(1);
    expect(result.errors.map(e => e.rowNumber)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(parseCsv(header + ',id\n' + row('a', 'Okay') + ',a', at).errors[0].reason).toMatch(/duplicate/i);
  });

  it('defaults missing status and injected ID/time, and neutralizes leading whitespace formulas', () => {
    const result = parseCsv(header + '\n' + row('', 'Okay', ''), at, () => 'fixed-id');
    expect(result.rows[0]).toMatchObject({ id: 'fixed-id', status: 'Submitted', createdAt: new Date(at).toISOString() });
    expect(requestsToCsv([{ ...result.rows[0], reason: ' =1+1' }])).toContain("' =1+1");
  });
});
