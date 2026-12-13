import { describe, expect, it } from 'vitest';
import { calculateDurationDays, floorTwoDecimals, parseDate, toInputDateTime, formatDateTime } from './date';

describe('date helpers', () => {
  it('floors to two decimals', () => {
    expect(floorTwoDecimals(4.376)).toBe(4.37);
    expect(floorTwoDecimals(1.239)).toBe(1.23);
  });

  it('returns 0 for missing dates', () => {
    expect(calculateDurationDays('', '')).toBe(0);
  });

  it('returns negative duration when end is before start', () => {
    const start = '2026-04-05T08:00:00.000Z';
    const end = '2026-04-04T08:00:00.000Z';

    expect(calculateDurationDays(start, end)).toBe(-1);
  });
});

describe('UTC company calendar', () => {
  it('interprets local inputs as UTC and rejects invalid normalized dates', () => {
    expect(parseDate('2026-04-15T09:00')).toBe(Date.parse('2026-04-15T09:00:00Z'));
    expect(parseDate('2026-04-15T17:00+08:00')).toBe(Date.parse('2026-04-15T09:00:00Z'));
    expect(parseDate('2026-04-15')).toBe(Date.parse('2026-04-15T00:00:00Z'));
    for (const input of ['2026-02-30', '2026-04-15T24:00', '2026-04-15T09:60', '2026-04-15T09:00:60', 'garbage']) expect(parseDate(input)).toBeNaN();
    expect(toInputDateTime('2026-04-15T17:00+08:00')).toBe('2026-04-15T09:00');
    expect(toInputDateTime('bad')).toBe('');
    expect(formatDateTime('2026-04-15T09:00Z')).toBe('2026-04-15 09:00 UTC');
    expect(formatDateTime('bad')).toBe('Invalid date');
  });

  it('excludes holidays and weekends, including the DST fall-back weekend', () => {
    expect(calculateDurationDays('2026-04-02T12:00Z', '2026-04-06T12:00Z')).toBe(1);
    expect(calculateDurationDays('2026-10-30T12:00Z', '2026-11-02T12:00Z')).toBe(1);
    expect(calculateDurationDays('2026-01-01', '2026-01-02')).toBe(0);
    expect(calculateDurationDays('2026-01-01', '2030-01-01')).toBe(0);
    expect(calculateDurationDays('2026-04-15T09:00', '2026-04-15T10:00')).toBe(0.04);
  });
});
