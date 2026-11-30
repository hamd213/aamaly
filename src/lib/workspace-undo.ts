export const UNDO_HISTORY_KEY = 'aamaly-undo-history-v1';
const MAX_UNDO_ENTRIES = 40;
const MAX_UNDO_BYTES = 1_500_000;

export type UndoChange = {
  section: string;
  recordId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

export type UndoEntry = {
  id: string;
  at: string;
  label: string;
  changes: UndoChange[];
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

const comparable = (value: Record<string, unknown>) => {
  const { updatedAt: _updatedAt, ...rest } = value;
  return JSON.stringify(rest);
};

export function normalizeUndoHistory(value: unknown): UndoEntry[] {
  const rows = Array.isArray(value) ? value : asRecord(value)?.entries;
  if (!Array.isArray(rows)) return [];
  return rows.filter((item): item is UndoEntry => {
    const row = asRecord(item);
    return !!row && typeof row.id === 'string' && typeof row.at === 'string' &&
      typeof row.label === 'string' && Array.isArray(row.changes) &&
      row.changes.length > 0 && row.changes.every(change => {
        const parsed = asRecord(change);
        return !!parsed && typeof parsed.section === 'string' &&
          typeof parsed.recordId === 'string' &&
          (parsed.before === undefined || !!asRecord(parsed.before)) &&
          (parsed.after === undefined || !!asRecord(parsed.after));
      });
  }).slice(0, MAX_UNDO_ENTRIES);
}

export function readUndoHistory(): UndoEntry[] {
  try {
    const raw = localStorage.getItem(UNDO_HISTORY_KEY);
    return normalizeUndoHistory(raw ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
}

export function appendUndoEntries(current: unknown, incoming: UndoEntry[]): UndoEntry[] {
  const merged = new Map<string, UndoEntry>();
  for (const entry of [...normalizeUndoHistory(current), ...incoming]) merged.set(entry.id, entry);
  let result = [...merged.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_UNDO_ENTRIES);
  while (result.length && JSON.stringify(result).length > MAX_UNDO_BYTES) result = result.slice(0, -1);
  return result;
}

export function mergeUndoHistory(local: unknown, cloud: unknown): UndoEntry[] {
  return appendUndoEntries(local, normalizeUndoHistory(cloud));
}

export function removeUndoEntry(entries: unknown, id: string): UndoEntry[] {
  return normalizeUndoHistory(entries).filter(entry => entry.id !== id);
}

export function buildWorkspaceUndoEntries(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
  at = new Date().toISOString()
): UndoEntry[] {
  const changes: UndoChange[] = [];
  const sections = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const section of sections) {
    const beforeRows = Array.isArray(previous[section]) ? previous[section] as unknown[] : [];
    const afterRows = Array.isArray(next[section]) ? next[section] as unknown[] : [];
    const beforeById = new Map(beforeRows.map(asRecord).filter((row): row is Record<string, unknown> => !!row && typeof row.id === 'string').map(row => [String(row.id), row]));
    const afterById = new Map(afterRows.map(asRecord).filter((row): row is Record<string, unknown> => !!row && typeof row.id === 'string').map(row => [String(row.id), row]));
    const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
    for (const recordId of ids) {
      const before = beforeById.get(recordId);
      const after = afterById.get(recordId);
      if (before?.isDemo || after?.isDemo) continue;
      if (before && after && comparable(before) === comparable(after)) continue;
      changes.push({ section, recordId, before: before ? { ...before } : undefined, after: after ? { ...after } : undefined });
    }
  }
  if (!changes.length) return [];
  const first = changes[0];
  const sample = first.after ?? first.before ?? {};
  const title = typeof sample.title === 'string' && sample.title.trim() ? sample.title.trim() : first.recordId;
  const label = changes.length === 1
    ? title
    : title + ' +' + String(changes.length - 1);
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : at + ':' + changes.map(change => change.section + '/' + change.recordId).join('|');
  return [{ id, at, label, changes }];
}

export function applyUndoEntry(
  workspace: Record<string, unknown>,
  entry: UndoEntry
): Record<string, unknown> | null {
  for (const change of entry.changes) {
    const rows = Array.isArray(workspace[change.section]) ? workspace[change.section] as unknown[] : [];
    const current = rows.map(asRecord).find(row => row && row.id === change.recordId) ?? null;
    if (change.after) {
      if (!current || comparable(current) !== comparable(change.after)) return null;
    } else if (current) {
      return null;
    }
  }
  const result = { ...workspace };
  for (const change of entry.changes) {
    const rows = Array.isArray(result[change.section]) ? result[change.section] as unknown[] : [];
    const remaining = rows.filter(row => asRecord(row)?.id !== change.recordId);
    if (change.before) remaining.unshift({ ...change.before });
    result[change.section] = remaining;
  }
  return result;
}
