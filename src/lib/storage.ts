import { LEAVE_TYPES, STORAGE_KEY, USERS } from './constants';
import { calculateDurationDays, DAY_MS, parseDate } from './date';
import type { LeaveAuditEntry, LeaveRequest } from '../types';

export type StoreSnapshot =
  | { kind: 'ready'; requests: LeaveRequest[]; raw: string }
  | { kind: 'blocked'; requests: LeaveRequest[]; raw: string | null; message: string };

export function createDemoData(now: number): LeaveRequest[] {
  const at = new Date(now).toISOString();
  const rows: LeaveRequest[] = [];
  for (const [index, user] of USERS.entries()) {
    for (const [slot, leaveType] of LEAVE_TYPES.entries()) {
      let day = Math.floor(now / DAY_MS) * DAY_MS + (2 + slot * 7) * DAY_MS;
      while (calculateDurationDays(new Date(day).toISOString(), new Date(day + DAY_MS).toISOString()) !== 1) day += DAY_MS;
      const status = slot === 0 ? 'Submitted' : slot === 1 ? 'Approved' : slot === 2 ? 'Rejected' : 'Cancelled';
      const history: LeaveAuditEntry[] = [{ action: 'Created', at, actorRole: 'Employee' }];
      if (status !== 'Submitted') history.push({ action: status, at, actorRole: status === 'Cancelled' ? 'Employee' : 'Manager' });
      rows.push({ id: 'demo-' + index + '-' + slot, userId: user.id, userName: user.name, client: user.client, leaveType,
        startDate: new Date(day).toISOString(), endDate: new Date(day + DAY_MS).toISOString(), reason: 'Demo leave request',
        durationDays: 1, status, createdAt: at, updatedAt: at, history });
    }
  }
  return rows;
}

// Explicit opt-in performance fixture; never seeded into normal browser storage.
export function createStressData(now: number, count = 10000): LeaveRequest[] {
  const demo = createDemoData(now);
  return Array.from({ length: count }, (_, index) => {
    const row = demo[index % demo.length];
    return { ...row, id: 'stress-' + index, status: 'Rejected', history: [
      { action: 'Created', at: row.createdAt, actorRole: 'Employee' },
      { action: 'Rejected', at: row.createdAt, actorRole: 'Manager' }
    ] };
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(parseDate(value));
}

function isAudit(value: unknown): value is LeaveAuditEntry {
  return isObject(value) && ['Created', 'Edited', 'Approved', 'Rejected', 'Cancelled', 'Deleted', 'Imported'].some(action => action === value.action)
    && isDate(value.at) && (value.actorRole === 'Employee' || value.actorRole === 'Manager')
    && (value.note === undefined || typeof value.note === 'string');
}

// Structural compatibility for previously stored demo rows: legacy zero-day
// records are preserved, not silently rewritten. New commands require >0.
function isRecord(value: unknown): value is LeaveRequest {
  return isObject(value) && typeof value.id === 'string' && Boolean(value.id.trim())
    && typeof value.userId === 'string' && USERS.some(user => user.id === value.userId)
    && typeof value.userName === 'string' && typeof value.client === 'string'
    && LEAVE_TYPES.some(type => type === value.leaveType)
    && typeof value.reason === 'string' && value.reason.trim().length > 0 && value.reason.length <= 50
    && typeof value.durationDays === 'number' && Number.isFinite(value.durationDays) && value.durationDays >= 0
    && isDate(value.startDate) && isDate(value.endDate) && parseDate(value.endDate) > parseDate(value.startDate)
    && isDate(value.createdAt) && isDate(value.updatedAt) && parseDate(value.createdAt) <= parseDate(value.updatedAt)
    && ['Submitted', 'Approved', 'Rejected', 'Cancelled'].some(status => status === value.status)
    && Array.isArray(value.history) && value.history.every(isAudit);
}

export function decodeStored(raw: string): LeaveRequest[] {
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error('Invalid saved request records');
  if (new Set(value.map(row => row.id)).size !== value.length) throw new Error('Duplicate saved request IDs');
  return value;
}

export function loadLeaveRequests(store?: Storage, now = Date.now()): StoreSnapshot {
  let raw: string | null = null;
  try {
    const target = store ?? localStorage;
    raw = target.getItem(STORAGE_KEY);
    if (raw !== null) return { kind: 'ready', requests: decodeStored(raw), raw };
    const requests = createDemoData(now);
    const seededRaw = JSON.stringify(requests);
    target.setItem(STORAGE_KEY, seededRaw);
    return { kind: 'ready', requests, raw: seededRaw };
  } catch {
    return { kind: 'blocked', requests: [], raw, message: 'Saved data could not be read or initialized. Writes are blocked; export the original data if available and reload after recovery.' };
  }
}

export function saveLeaveRequests(requests: LeaveRequest[], expectedRaw: string, store?: Storage): string {
  const target = store ?? localStorage;
  if (target.getItem(STORAGE_KEY) !== expectedRaw) throw new Error('Saved data changed in another tab. Reload before editing.');
  const raw = JSON.stringify(requests);
  target.setItem(STORAGE_KEY, raw);
  return raw;
}
