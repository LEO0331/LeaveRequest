import type { ActorRole, LeaveAuditEntry, LeaveRequest, LeaveRequestDraft, LeaveStatus, LeaveType, User, ValidationErrors } from '../types';
import { USERS, LEAVE_TYPES } from '../lib/constants';
import { calculateDurationDays, parseDate } from '../lib/date';
import { validateDraft } from '../lib/validation';

export type ActionType = 'cancel' | 'delete' | 'approve' | 'reject';
export type Operation = ActionType | 'edit';
export type LeaveCommand =
  | { kind: 'create'; draft: LeaveRequestDraft }
  | { kind: 'edit'; id: string; draft: LeaveRequestDraft }
  | { kind: ActionType; id: string }
  | { kind: 'import'; rows: readonly LeaveRequest[] };

export type CommandContext = Readonly<{ role: ActorRole; now: number; newId: () => string }>;
export type DomainError =
  | { code: 'validation'; fields: ValidationErrors }
  | { code: 'forbidden' | 'not-found' | 'conflict'; message: string };
export type CommandResult =
  | { ok: true; requests: LeaveRequest[]; selectedId: string | null; importedCount?: number; importRejections?: { index: number; reason: string }[] }
  | { ok: false; error: DomainError };

const validated = Symbol('validated-draft');
type ValidatedDraft = Readonly<{
  [validated]: true;
  user: User;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  durationDays: number;
}>;

type DraftResult = { ok: true; value: ValidatedDraft } | { ok: false; error: DomainError };

export function refineDraft(draft: LeaveRequestDraft, requests: readonly LeaveRequest[], now: number, editingId?: string, policy: 'new' | 'historical-active' | 'historical-inactive' = 'new'): DraftResult {
  const fields = validateDraft(draft, requests, editingId, now, policy);
  const user = USERS.find(entry => entry.id === draft.userId);
  const leaveType = draft.leaveType;
  if (!user || !leaveType || !LEAVE_TYPES.includes(leaveType) || Object.keys(fields).length) {
    return { ok: false, error: { code: 'validation', fields } };
  }
  return {
    ok: true,
    value: {
      [validated]: true,
      user,
      leaveType,
      startDate: new Date(parseDate(draft.startDate)).toISOString(),
      endDate: new Date(parseDate(draft.endDate)).toISOString(),
      reason: draft.reason.trim(),
      durationDays: calculateDurationDays(draft.startDate, draft.endDate)
    }
  };
}

export function canExecute(role: ActorRole, operation: Operation, status: LeaveStatus): boolean {
  const active = status === 'Submitted' || status === 'Approved';
  switch (operation) {
    case 'edit': return active && (role === 'Employee' || role === 'Manager');
    case 'approve':
    case 'reject': return role === 'Manager' && status === 'Submitted';
    case 'cancel': return role === 'Employee' && active;
    case 'delete': return role === 'Manager';
  }
}

export function appendAudit(
  record: LeaveRequest,
  action: LeaveAuditEntry['action'],
  actorRole: ActorRole,
  at: string,
  note?: string
): LeaveRequest {
  return { ...record, updatedAt: at, history: [...record.history, { action, at, actorRole, note }] };
}

function recordFromDraft(value: ValidatedDraft, id: string, at: string, role: ActorRole): LeaveRequest {
  return {
    id, userId: value.user.id, userName: value.user.name, client: value.user.client,
    leaveType: value.leaveType, startDate: value.startDate, endDate: value.endDate,
    reason: value.reason, durationDays: value.durationDays, status: 'Submitted',
    createdAt: at, updatedAt: at, history: [{ action: 'Created', at, actorRole: role }]
  };
}

const statusFor = { approve: 'Approved', reject: 'Rejected', cancel: 'Cancelled' } as const;

export function executeCommand(requests: readonly LeaveRequest[], command: LeaveCommand, context: CommandContext): CommandResult {
  const { role, now } = context;
  const at = new Date(now).toISOString();
  if (command.kind === 'import') {
    if (role !== 'Manager') return { ok: false, error: { code: 'forbidden', message: 'Only managers may import requests.' } };
    const map = new Map(requests.map(row => [row.id, row]));
    const seen = new Set<string>();
    const importRejections: { index: number; reason: string }[] = [];
    let importedCount = 0;
    for (const [index, row] of command.rows.entries()) {
      const previous = map.get(row.id);
      const reject = (reason: string) => importRejections.push({ index, reason });
      if (!row.id.trim() || seen.has(row.id)) { reject('Duplicate or empty request ID'); continue; }
      seen.add(row.id);
      if (!['Submitted', 'Approved', 'Rejected', 'Cancelled'].includes(row.status)) { reject('Unknown status'); continue; }
      if (previous && previous.status !== row.status) { reject('CSV cannot change existing status; use a lifecycle action'); continue; }
      if (!Number.isFinite(parseDate(row.createdAt)) || !Number.isFinite(parseDate(row.updatedAt)) || parseDate(row.createdAt) > parseDate(row.updatedAt) || parseDate(row.createdAt) > now || (previous && parseDate(previous.createdAt) > now)) { reject('Invalid audit timestamps'); continue; }
      const active = row.status === 'Submitted' || row.status === 'Approved';
      const result = refineDraft(row, [...map.values()], now, previous?.id, active ? 'historical-active' : 'historical-inactive');
      if (!result.ok) { reject(result.error.code === 'validation' ? Object.values(result.error.fields).join('; ') : result.error.message); continue; }
      const candidate = { ...recordFromDraft(result.value, row.id, at, role), status: row.status, createdAt: previous?.createdAt ?? new Date(parseDate(row.createdAt)).toISOString() };
      if (previous && ['userId', 'leaveType', 'startDate', 'endDate', 'reason', 'durationDays'].every(key => previous[key as keyof LeaveRequest] === candidate[key as keyof LeaveRequest])) continue;
      if (previous && !active) { reject('Terminal requests cannot be edited'); continue; }
      map.set(row.id, appendAudit({ ...candidate, history: previous?.history ?? [] }, 'Imported', role, at, previous ? 'Row updated from CSV import' : undefined));
      importedCount++;
    }
    return { ok: true, requests: [...map.values()], selectedId: null, importedCount, importRejections };
  }
  if (command.kind === 'create') {
    if (role !== 'Employee' && role !== 'Manager') return { ok: false, error: { code: 'forbidden', message: 'Invalid role.' } };
    const result = refineDraft(command.draft, requests, now);
    if (!result.ok) return result;
    const id = context.newId();
    if (!id || requests.some(row => row.id === id)) return { ok: false, error: { code: 'conflict', message: 'Request ID already exists or is invalid.' } };
    return { ok: true, requests: [recordFromDraft(result.value, id, at, role), ...requests], selectedId: id };
  }
  const previous = requests.find(row => row.id === command.id);
  if (!previous) return { ok: false, error: { code: 'not-found', message: 'Request no longer exists.' } };
  if (!canExecute(role, command.kind, previous.status)) {
    return { ok: false, error: { code: 'forbidden', message: 'Action is not allowed for the current role and request status.' } };
  }
  if (command.kind === 'delete') {
    // Existing demo policy: hard deletion also removes local history.
    return { ok: true, requests: requests.filter(row => row.id !== command.id), selectedId: null };
  }
  let next: LeaveRequest;
  if (command.kind === 'edit') {
    const result = refineDraft(command.draft, requests, now, previous.id);
    if (!result.ok) return result;
    next = appendAudit({
      ...recordFromDraft(result.value, previous.id, at, role),
      status: previous.status, createdAt: previous.createdAt, history: previous.history
    }, 'Edited', role, at);
  } else {
    // Submitted requests already reserve quota. Approval does not reserve twice.
    const status = statusFor[command.kind];
    next = appendAudit({ ...previous, status }, status, role, at);
  }
  return { ok: true, requests: requests.map(row => row.id === previous.id ? next : row), selectedId: previous.id };
}
