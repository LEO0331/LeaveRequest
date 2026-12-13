import { expect, it } from 'vitest';
import fc from 'fast-check';
import type { ActorRole, LeaveRequest, LeaveRequestDraft, LeaveStatus } from '../types';
import { executeCommand } from './commands';
import type { LeaveCommand } from './commands';
import { getUsedLeaveDays } from '../lib/validation';

const now = Date.parse('2026-04-13T08:00:00Z');
const role = fc.constantFrom<ActorRole>('Employee', 'Manager');
type Kind = 'create' | 'edit' | 'approve' | 'reject' | 'cancel' | 'delete';
const step = fc.record({ kind: fc.constantFrom<Kind>('create', 'edit', 'approve', 'reject', 'cancel', 'delete'), role, slot: fc.integer({ min: 0, max: 2 }) });
type ModelRow = { status: LeaveStatus; edits: number; history: number };
const allowed: Record<LeaveStatus, Record<ActorRole, Kind[]>> = {
  Submitted: { Employee: ['edit', 'cancel'], Manager: ['edit', 'approve', 'reject', 'delete'] },
  Approved: { Employee: ['edit', 'cancel'], Manager: ['edit', 'delete'] },
  Rejected: { Employee: [], Manager: ['delete'] },
  Cancelled: { Employee: [], Manager: ['delete'] }
};

function draft(slot: number, edits: number): LeaveRequestDraft {
  const date = 20 + slot;
  return { userId: 'u-1', leaveType: 'Personal', startDate: '2026-04-' + date + 'T00:00:00Z', endDate: '2026-04-' + (date + 1) + 'T00:00:00Z', reason: 'Edit ' + edits };
}

it('matches an independent lifecycle model across generated command sequences', () => {
  fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 60 }), steps => {
    const model = new Map<string, ModelRow>();
    let actual: LeaveRequest[] = [];
    for (const [index, item] of steps.entries()) {
      const id = 'model-' + item.slot;
      const previous = model.get(id);
      const before = JSON.stringify(actual);
      const accepted = item.kind === 'create' ? !previous : !!previous && allowed[previous.status][item.role].includes(item.kind);
      let command: LeaveCommand;
      if (item.kind === 'create') command = { kind: 'create', draft: draft(item.slot, 0) };
      else if (item.kind === 'edit') command = { kind: 'edit', id, draft: draft(item.slot, (previous?.edits ?? 0) + 1) };
      else command = { kind: item.kind, id };
      const result = executeCommand(actual, command, { role: item.role, now: now + index * 1000, newId: () => id });
      expect(result.ok).toBe(accepted);
      expect(JSON.stringify(actual)).toBe(before);
      if (result.ok) {
        if (item.kind === 'create') model.set(id, { status: 'Submitted', history: 1, edits: 0 });
        else if (item.kind === 'delete') model.delete(id);
        else if (previous) {
          const nextStatus = item.kind === 'approve' ? 'Approved' : item.kind === 'reject' ? 'Rejected' : item.kind === 'cancel' ? 'Cancelled' : previous.status;
          model.set(id, { status: nextStatus, history: previous.history + 1, edits: previous.edits + (item.kind === 'edit' ? 1 : 0) });
        }
        actual = result.requests;
      }
      expect(actual.length).toBe(model.size);
      expect(new Set(actual.map(r => r.id)).size).toBe(actual.length);
      for (const row of actual) {
        const expected = model.get(row.id);
        expect(expected).toBeDefined();
        expect(row.status).toBe(expected?.status);
        expect(row.history.length).toBe(expected?.history);
        expect(row.reason).toBe('Edit ' + expected?.edits);
        expect(row.durationDays).toBe(1);
      }
      const reserved = [...model.values()].filter(row => row.status === 'Approved' || row.status === 'Submitted').length;
      expect(getUsedLeaveDays(actual, 'u-1', 'Personal')).toBe(reserved);
    }
  }), { seed: 20261214, numRuns: 150 });
});
