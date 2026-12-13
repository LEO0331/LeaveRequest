import { COMPANY_HOLIDAYS } from './constants';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 366;

// ISO dates and datetime-local values share an explicit UTC calendar.
export function parseDate(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match) return NaN;
  const [, year, month, day, hour, minute, second, zone] = match;
  const midnight = new Date(year + '-' + month + '-' + day + 'T00:00:00Z');
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== year + '-' + month + '-' + day) return NaN;
  if (Number(hour || 0) > 23 || Number(minute || 0) > 59 || Number(second || 0) > 59) return NaN;
  return Date.parse(hour ? value + (zone ? '' : 'Z') : value + 'T00:00:00Z');
}

export function floorTwoDecimals(value: number): number {
  return Math.floor(value * 100) / 100;
}

export function calculateDurationDays(startIso: string, endIso: string): number {
  const start = parseDate(startIso);
  const end = parseDate(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  if (end <= start) return floorTwoDecimals((end - start) / DAY_MS);
  if (end - start > MAX_RANGE_DAYS * DAY_MS) return 0;
  let includedMs = 0;
  let cursor = start;
  while (cursor < end) {
    const dayStart = Math.floor(cursor / DAY_MS) * DAY_MS;
    const segmentEnd = Math.min(dayStart + DAY_MS, end);
    const date = new Date(dayStart);
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6 && !COMPANY_HOLIDAYS.includes(date.toISOString().slice(0, 10))) {
      includedMs += segmentEnd - cursor;
    }
    cursor = segmentEnd;
  }
  return floorTwoDecimals(includedMs / DAY_MS);
}

export function toInputDateTime(iso: string): string {
  const time = parseDate(iso);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 16) : '';
}

export function formatDateTime(iso: string): string {
  const time = parseDate(iso);
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'Invalid date';
}
