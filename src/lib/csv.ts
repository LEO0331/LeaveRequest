import { LEAVE_TYPES, USERS } from './constants';
import { calculateDurationDays, parseDate } from './date';
import { LeaveRequest } from '../types';

const CSV_HEADERS = [
  'id',
  'userId',
  'leaveType',
  'startDate',
  'endDate',
  'reason',
  'status',
  'createdAt',
  'updatedAt'
] as const;

export interface CsvImportError {
  rowNumber: number;
  reason: string;
  row: string;
}

export interface CsvParseResult {
  rows: LeaveRequest[];
  errors: CsvImportError[];
  sources: { rowNumber: number; row: string }[];
}

function escapeCsv(value: string): string {
  const safe = value.replace(/"/g, '""');
  return /[",\r\n]/.test(safe) ? `"${safe}"` : safe;
}

// Prevent CSV/Excel formula injection by neutralizing dangerous leading characters.
function sanitizeForSpreadsheet(value: string): string {
  if (/^(?:\s*[=+\-@]|[\t\r\n])/.test(value)) {
    return `'${value}`;
  }

  return value;
}

export function requestsToCsv(rows: LeaveRequest[]): string {
  const lines = [CSV_HEADERS.join(',')];

  rows.forEach((row) => {
    const record = [
      row.id,
      row.userId,
      row.leaveType,
      row.startDate,
      row.endDate,
      row.reason,
      row.status,
      row.createdAt,
      row.updatedAt
    ].map((value) => escapeCsv(sanitizeForSpreadsheet(String(value))));

    lines.push(record.join(','));
  });

  return lines.join('\n');
}

export function importErrorsToCsv(errors: CsvImportError[]): string {
  const lines = ['rowNumber,reason,rowData'];

  errors.forEach((error) => {
    lines.push(
      [
        String(error.rowNumber),
        escapeCsv(sanitizeForSpreadsheet(error.reason)),
        escapeCsv(sanitizeForSpreadsheet(error.row))
      ].join(',')
    );
  });

  return lines.join('\n');
}

export function csvTemplate(): string {
  const sampleUser = USERS[0];
  const now = new Date('2026-04-10T09:00:00.000Z').toISOString();
  const end = new Date('2026-04-11T09:00:00.000Z').toISOString();

  const sample = [
    'sample-1',
    sampleUser.id,
    'Vacation',
    now,
    end,
    'Family trip',
    'Submitted',
    new Date('2026-03-01T00:00:00.000Z').toISOString(),
    new Date('2026-03-01T00:00:00.000Z').toISOString()
  ].map((value) => escapeCsv(String(value)));

  return `${CSV_HEADERS.join(',')}\n${sample.join(',')}`;
}

type RecordSource = { columns: string[]; rowNumber: number; row: string; malformed: boolean };

function scanRecords(content: string): RecordSource[] {
  const records: RecordSource[] = [];
  let columns: string[] = [], cell = '', state: 'plain' | 'quoted' | 'closed' = 'plain';
  let line = 1, startLine = 1, start = 0, malformed = false;
  function finish(end: number) {
    const row = content.slice(start, end);
    if (row.trim()) records.push({ columns: [...columns, cell], rowNumber: startLine, row, malformed: malformed || state === 'quoted' });
    columns = []; cell = ''; state = 'plain'; malformed = false;
  }
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (state === 'quoted') {
      if (ch === '"' && content[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') state = 'closed';
      else { cell += ch; if (ch === '\n' || (ch === '\r' && content[i + 1] !== '\n')) line++; }
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      finish(i);
      if (ch === '\r' && content[i + 1] === '\n') i++;
      line++; startLine = line; start = i + 1;
    } else if (ch === ',') {
      columns.push(cell); cell = ''; state = 'plain';
    } else if (ch === '"' && state === 'plain' && !cell) {
      state = 'quoted';
    } else {
      if (ch === '"' || state === 'closed') malformed = true;
      cell += ch;
    }
  }
  finish(content.length);
  return records;
}

export function parseCsv(content: string, now = Date.now(), newId: () => string = () => crypto.randomUUID()): CsvParseResult {
  const rows: LeaveRequest[] = [], errors: CsvImportError[] = [], sources: CsvParseResult['sources'] = [];
  const records = scanRecords(content.replace(/^\uFEFF/, ''));
  const header = records.shift();
  if (!header) return { rows, errors, sources };
  const headers = header.columns.map(value => value.trim());
  const required = ['userId', 'leaveType', 'startDate', 'endDate', 'reason'];
  const missing = required.filter(value => !headers.includes(value));
  if (header.malformed || new Set(headers).size !== headers.length || missing.length) {
    errors.push({ rowNumber: header.rowNumber, row: header.row, reason: missing.length ? 'Missing required headers: ' + missing.join(', ') : 'Malformed or duplicate headers' });
    return { rows, errors, sources };
  }
  const seen = new Set<string>();
  for (const record of records) {
    const { columns, rowNumber, row, malformed } = record;
    const reject = (reason: string) => errors.push({ rowNumber, row, reason });
    const get = (name: string) => (columns[headers.indexOf(name)] ?? '').trim();
    if (malformed || columns.length !== headers.length) { reject('Malformed CSV record or incorrect column count'); continue; }
    const userId = get('userId'), user = USERS.find(entry => entry.id === userId);
    const leaveType = LEAVE_TYPES.find(type => type === get('leaveType'));
    const start = parseDate(get('startDate')), end = parseDate(get('endDate'));
    const reason = get('reason');
    const statuses = ['Submitted', 'Approved', 'Rejected', 'Cancelled'] as const;
    const status = statuses.find(value => value === (get('status') || 'Submitted'));
    const id = get('id') || newId();
    const at = new Date(now).toISOString();
    const created = parseDate(get('createdAt') || at), updated = parseDate(get('updatedAt') || get('createdAt') || at);
    if (!user) { reject('Unknown userId: ' + userId); continue; }
    if (!leaveType) { reject('Unknown leaveType: ' + get('leaveType')); continue; }
    if (!Number.isFinite(start)) { reject('Invalid startDate'); continue; }
    if (!Number.isFinite(end)) { reject('Invalid endDate'); continue; }
    if (!reason || reason.length > 50) { reject('Reason must contain 1–50 characters'); continue; }
    if (!status) { reject('Unknown status'); continue; }
    if (!Number.isFinite(created) || !Number.isFinite(updated) || created > updated) { reject('Invalid audit timestamps'); continue; }
    if (!id || seen.has(id)) { reject('Duplicate or empty request ID'); continue; }
    const startDate = new Date(start).toISOString(), endDate = new Date(end).toISOString();
    const durationDays = calculateDurationDays(startDate, endDate);
    if (durationDays <= 0) { reject('Duration must be positive and within 366 days'); continue; }
    seen.add(id);
    rows.push({ id, userId, userName: user.name, client: user.client, leaveType, startDate, endDate, reason, durationDays, status,
      createdAt: new Date(created).toISOString(), updatedAt: new Date(updated).toISOString(), history: [{ action: 'Imported', at, actorRole: 'Manager' }] });
    sources.push({ rowNumber, row });
  }
  return { rows, errors, sources };
}
