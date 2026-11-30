import { describe, expect, it } from 'vitest';
import { applyUndoEntry, appendUndoEntries, buildWorkspaceUndoEntries, mergeUndoHistory, normalizeUndoHistory } from './workspace-undo';

describe('workspace undo history', () => {
  it('builds a grouped undo entry for related changes', () => {
    const previous = { installments: [{ id: 'i1', title: 'Installment', amount: '10' }], money: [] };
    const next = { installments: [{ id: 'i1', title: 'Installment', amount: '0', updatedAt: '2026-11-24T10:00:00Z' }], money: [{ id: 'm1', title: 'Payment', amount: '10' }] };
    const entries = buildWorkspaceUndoEntries(previous, next, '2026-11-24T10:00:00Z');
    expect(entries).toHaveLength(1);
    expect(entries[0].changes).toHaveLength(2);
  });

  it('restores all related records in one undo operation', () => {
    const before = { installments: [{ id: 'i1', title: 'Installment', amount: '10' }], money: [] };
    const after = { installments: [{ id: 'i1', title: 'Installment', amount: '0' }], money: [{ id: 'm1', title: 'Payment', amount: '10' }] };
    const [entry] = buildWorkspaceUndoEntries(before, after, '2026-11-24T10:00:00Z');
    expect(applyUndoEntry(after, entry)).toEqual(before);
  });

  it('refuses to undo when a record changed again', () => {
    const before = { money: [{ id: 'm1', title: 'Payment', amount: '10' }] };
    const after = { money: [{ id: 'm1', title: 'Payment', amount: '8' }] };
    const [entry] = buildWorkspaceUndoEntries(before, after, '2026-11-24T10:00:00Z');
    const newer = { money: [{ id: 'm1', title: 'Payment', amount: '6' }] };
    expect(applyUndoEntry(newer, entry)).toBeNull();
  });

  it('bounds and merges history without duplicate entries', () => {
    const entries = [{ id: 'one', at: '2026-11-24T10:00:00Z', label: 'One', changes: [{ section: 'money', recordId: '1', before: { id: '1' }, after: { id: '1', amount: '2' } }] }];
    expect(normalizeUndoHistory(entries)).toHaveLength(1);
    expect(appendUndoEntries(entries, entries)).toHaveLength(1);
    expect(mergeUndoHistory(entries, entries)).toHaveLength(1);
  });
});
