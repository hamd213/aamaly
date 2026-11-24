export type AuditAction = 'created' | 'updated' | 'deleted';

export type AuditEntry = {
  id: string;
  at: string;
  module: string;
  recordId: string;
  recordLabel: string;
  action: AuditAction;
  changedFields: string[];
};

export const AUDIT_LOG_KEY = 'aamaly-audit-log-v1';
export const MAX_AUDIT_ENTRIES = 250;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const recordLabel = (record: Record<string, unknown>, id: string): string => {
  for (const key of ['title', 'name', 'label', 'accountName', 'bank', 'note', 'kind']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120);
  }
  return id.slice(0, 48);
};

const changedKeys = (before: Record<string, unknown>, after: Record<string, unknown>): string[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => key !== 'updatedAt' && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .slice(0, 16);

const makeId = (): string => {
  try { return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'audit-' + Date.now() + '-' + Math.random().toString(36).slice(2); }
  catch { return 'audit-' + Date.now() + '-' + Math.random().toString(36).slice(2); }
};

/** Creates metadata-only audit entries. It never copies balances, amounts, notes or other field values. */
export function buildWorkspaceAuditEntries(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  at = new Date().toISOString()
): AuditEntry[] {
  const entries: AuditEntry[] = [];
  const modules = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const module of modules) {
    const beforeRows = Array.isArray(previous[module]) ? previous[module] as unknown[] : [];
    const afterRows = Array.isArray(next[module]) ? next[module] as unknown[] : [];
    const before = new Map(beforeRows.filter(isRecord).filter(row => typeof row.id === 'string').map(row => [row.id as string, row]));
    const after = new Map(afterRows.filter(isRecord).filter(row => typeof row.id === 'string').map(row => [row.id as string, row]));
    for (const [id, row] of after) {
      const old = before.get(id);
      if (!old) {
        entries.push({ id: makeId(), at, module, recordId: id, recordLabel: recordLabel(row, id), action: 'created', changedFields: [] });
        continue;
      }
      const fields = changedKeys(old, row);
      if (fields.length) entries.push({ id: makeId(), at, module, recordId: id, recordLabel: recordLabel(row, id), action: 'updated', changedFields: fields });
    }
    for (const [id, row] of before) {
      if (!after.has(id)) entries.push({ id: makeId(), at, module, recordId: id, recordLabel: recordLabel(row, id), action: 'deleted', changedFields: [] });
    }
  }
  return entries;
}

export function normalizeAuditLog(value: unknown): AuditEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is AuditEntry =>
    isRecord(item) &&
    typeof item.id === 'string' &&
    typeof item.at === 'string' &&
    Number.isFinite(Date.parse(item.at)) &&
    typeof item.module === 'string' &&
    typeof item.recordId === 'string' &&
    typeof item.recordLabel === 'string' &&
    ['created', 'updated', 'deleted'].includes(String(item.action)) &&
    Array.isArray(item.changedFields) &&
    item.changedFields.every(field => typeof field === 'string')
  ).slice(-MAX_AUDIT_ENTRIES);
}

export function mergeAuditLogs(local: unknown, cloud: unknown): AuditEntry[] {
  const byId = new Map<string, AuditEntry>();
  for (const entry of [...normalizeAuditLog(cloud), ...normalizeAuditLog(local)]) byId.set(entry.id, entry);
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-MAX_AUDIT_ENTRIES);
}

export function appendAuditEntries(existing: unknown, added: AuditEntry[]): AuditEntry[] {
  return mergeAuditLogs(added, existing);
}

export function readAuditLog(): AuditEntry[] {
  try {
    const raw = localStorage.getItem(AUDIT_LOG_KEY);
    return raw ? normalizeAuditLog(JSON.parse(raw)) : [];
  } catch { return []; }
}
