import { describe, expect, it } from 'vitest';
import type { ActorRole, LeaveRequest, LeaveRequestDraft, LeaveStatus } from '../types';
import { canExecute, executeCommand, refineDraft } from './commands';
import type { CommandContext, Operation } from './commands';

const now = Date.parse('2026-04-13T08:00:00Z');
const context: CommandContext = { role: 'Employee', now, newId: () => 'new-id' };
const manager: CommandContext = { ...context, role: 'Manager' };
const draft: LeaveRequestDraft = {
  userId: 'u-1', leaveType: 'Vacation', startDate: '2026-04-15T09:00:00Z',
  endDate: '2026-04-16T09:00:00Z', reason: ' Trip '
};
const record: LeaveRequest = {
  id: 'existing', userId: 'u-1', userName: 'Alice Chen', client: 'Acme Corp',
  leaveType: 'Vacation', startDate: '2026-04-20T09:00:00Z', endDate: '2026-04-21T09:00:00Z',
  reason: 'Trip', durationDays: 1, status: 'Submitted', createdAt: '2026-04-01T00:00:00Z',
  updatedAt: '2026-04-01T00:00:00Z', history: [{ action: 'Created', at: '2026-04-01T00:00:00Z', actorRole: 'Employee' }]
};

describe('leave command domain', () => {
  it('implements the full existing role/status policy table', () => {
    const statuses: LeaveStatus[] = ['Submitted', 'Approved', 'Rejected', 'Cancelled'];
    const operations: Operation[] = ['edit', 'approve', 'reject', 'cancel', 'delete'];
    const allowed: Record<ActorRole, Operation[][]> = {
      Employee: [['edit', 'cancel'], ['edit', 'cancel'], [], []],
      Manager: [['edit', 'approve', 'reject', 'delete'], ['edit', 'delete'], ['delete'], ['delete']]
    };
    for (const role of ['Employee', 'Manager'] as const) {
      statuses.forEach((status, index) => {
        for (const operation of operations) {
          expect(canExecute(role, operation, status)).toBe(allowed[role][index].includes(operation));
        }
      });
    }
  });

  it('creates a validated request using injected time and ID without mutating input', () => {
    const state = Object.freeze([record]);
    const result = executeCommand(state, { kind: 'create', draft }, context);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected success');
    expect(result.selectedId).toBe('new-id');
    expect(result.requests[0]).toMatchObject({
      id: 'new-id', reason: 'Trip', status: 'Submitted', durationDays: 1,
      createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
      history: [{ action: 'Created', at: new Date(now).toISOString(), actorRole: 'Employee' }]
    });
    expect(state).toEqual([record]);
    expect(executeCommand(state, { kind: 'create', draft }, context)).toEqual(result);
    expect(executeCommand(state, { kind: 'create', draft }, { ...context, newId: () => 'existing' })).toMatchObject({ ok: false, error: { code: 'conflict' } });
    expect(executeCommand(state, { kind: 'create', draft }, { ...context, newId: () => '' })).toMatchObject({ ok: false, error: { code: 'conflict' } });
  });

  it('rejects invalid draft fields, overlap and exhausted quota', () => {
    for (const invalid of [
      { ...draft, userId: '' }, { ...draft, userId: 'unknown' },
      { ...draft, leaveType: '' }, { ...draft, leaveType: 'Unknown' } as unknown as LeaveRequestDraft,
      { ...draft, startDate: '' }, { ...draft, startDate: 'invalid' },
      { ...draft, endDate: '' }, { ...draft, endDate: 'invalid' },
      { ...draft, reason: '' }, { ...draft, reason: 'a'.repeat(51) },
      { ...draft, startDate: '2026-04-12T08:00:00Z' },
      { ...draft, endDate: '2026-04-14T08:00:00Z' },
      { ...draft, startDate: record.startDate, endDate: record.endDate }
    ]) {
      expect(refineDraft(invalid as LeaveRequestDraft, [record], now)).toMatchObject({ ok: false, error: { code: 'validation' } });
    }
    expect(executeCommand([{ ...record, durationDays: 15 }], { kind: 'create', draft }, context)).toMatchObject({ ok: false, error: { code: 'validation', fields: { balance: expect.any(String) } } });
  });

  it('edits active records without changing identity, approval status or prior history', () => {
    const approved = { ...record, status: 'Approved' as const };
    const result = executeCommand([approved], { kind: 'edit', id: record.id, draft: { ...draft, id: 'ignored' } }, context);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected success');
    expect(result.requests[0]).toMatchObject({ id: record.id, status: 'Approved', createdAt: record.createdAt, reason: 'Trip' });
    expect(result.requests[0].history).toEqual([...record.history, { action: 'Edited', at: new Date(now).toISOString(), actorRole: 'Employee', note: undefined }]);
    expect(executeCommand([approved], { kind: 'edit', id: record.id, draft: { ...draft, reason: '' } }, context)).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(executeCommand([{ ...record, status: 'Rejected' }], { kind: 'edit', id: record.id, draft }, context)).toMatchObject({ ok: false, error: { code: 'forbidden' } });
  });

  it('enforces lifecycle policy at mutation time and prevents repeated approval', () => {
    expect(executeCommand([record], { kind: 'approve', id: record.id }, context)).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(executeCommand([], { kind: 'approve', id: record.id }, manager)).toMatchObject({ ok: false, error: { code: 'not-found' } });
    const approved = executeCommand([record], { kind: 'approve', id: record.id }, manager);
    expect(approved.ok).toBe(true);
    if (!approved.ok) throw new Error('expected success');
    expect(approved.requests[0].status).toBe('Approved');
    expect(approved.requests[0].history).toHaveLength(2);
    expect(executeCommand(approved.requests, { kind: 'approve', id: record.id }, manager)).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(executeCommand(approved.requests, { kind: 'cancel', id: record.id }, context)).toMatchObject({ ok: true, requests: [{ status: 'Cancelled' }] });
    expect(executeCommand([record], { kind: 'reject', id: record.id }, manager)).toMatchObject({ ok: true, requests: [{ status: 'Rejected' }] });
    expect(executeCommand([record], { kind: 'delete', id: record.id }, context)).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(executeCommand([record], { kind: 'delete', id: record.id }, manager)).toEqual({ ok: true, requests: [], selectedId: null });
  });

  it('validates import rows sequentially, preserves existing status and history', () => {
    const changed = { ...record, reason: 'Changed' };
    const illegal = { ...record, id: 'overlap' };
    const fresh = { ...record, id: 'another', userId: 'u-2', reason: 'New' };
    const command = { kind: 'import' as const, rows: [changed, illegal, fresh, { ...fresh, reason: 'Duplicate' }] };
    expect(executeCommand([record], command, context)).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    const result = executeCommand([record], command, manager);
    expect(result).toMatchObject({ ok: true, importedCount: 2, importRejections: [{ index: 1 }, { index: 3 }] });
    if (!result.ok) throw new Error('expected success');
    expect(result.requests[0]).toMatchObject({ reason: 'Changed', status: 'Submitted', createdAt: record.createdAt });
    expect(result.requests[0].history).toHaveLength(2);
    expect(result.requests[1].history).toEqual([{ action: 'Imported', at: new Date(now).toISOString(), actorRole: 'Manager', note: undefined }]);
    expect(record.history).toHaveLength(1);
    expect(executeCommand(result.requests, { kind: 'import', rows: [result.requests[0]] }, manager)).toMatchObject({ ok: true, importedCount: 0 });
  });

  it('rejects status changes, invalid intervals, quota overflow and terminal edits', () => {
    const approved = { ...record, status: 'Approved' as const, durationDays: 15 };
    const rows = [
      { ...record, status: 'Approved' as const },
      { ...record, id: 'negative', endDate: record.startDate },
      { ...record, id: 'overquota', startDate: draft.startDate, endDate: draft.endDate },
      { ...record, id: 'terminal', status: 'Rejected' as const, reason: 'Changed' }
    ];
    const result = executeCommand([approved, { ...record, id: 'terminal', status: 'Rejected' }], { kind: 'import', rows: [{ ...rows[0], status: 'Rejected' }, ...rows.slice(1)] }, manager);
    expect(result).toMatchObject({ ok: true, importedCount: 0, importRejections: [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }] });
  });

  it('allows historical terminal imports without reserving quota but not invalid duration', () => {
    const terminal = { ...record, id: 'old', status: 'Rejected' as const, startDate: '2026-04-06T00:00:00Z', endDate: '2026-04-07T00:00:00Z' };
    expect(executeCommand([record], { kind: 'import', rows: [terminal] }, manager)).toMatchObject({ ok: true, importedCount: 1, importRejections: [] });
    expect(executeCommand([record], { kind: 'import', rows: [{ ...terminal, endDate: terminal.startDate }] }, manager)).toMatchObject({ ok: true, importedCount: 0, importRejections: [{ index: 0 }] });
  });
});
