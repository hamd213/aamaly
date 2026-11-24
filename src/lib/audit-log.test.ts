import { describe, expect, it } from 'vitest';
import { buildWorkspaceAuditEntries, mergeAuditLogs, normalizeAuditLog } from './audit-log';

describe('workspace audit log', () => {
  it('records created, updated and deleted rows without copying financial values', () => {
    const previous = {
      money: [
        { id: 'account-1', title: 'Main account', amount: '100.000', currency: 'KWD', status: 'active' },
        { id: 'account-2', title: 'Old account', amount: '20.000' },
      ],
    };
    const next = {
      money: [
        { id: 'account-1', title: 'Main account', amount: '150.000', currency: 'KWD', status: 'active', updatedAt: '2026-11-23T10:00:00.000Z' },
        { id: 'account-3', title: 'Savings', amount: '30.000' },
      ],
    };
    const entries = buildWorkspaceAuditEntries(previous, next, '2026-11-23T10:00:00.000Z');
    expect(entries.map(entry => [entry.recordId, entry.action])).toEqual([
      ['account-1', 'updated'],
      ['account-3', 'created'],
      ['account-2', 'deleted'],
    ]);
    expect(entries[0].changedFields).toContain('amount');
    expect(JSON.stringify(entries)).not.toContain('150.000');
    expect(JSON.stringify(entries)).not.toContain('100.000');
  });

  it('merges audit entries across devices without duplicates and keeps newest entries', () => {
    const local = [{ id: 'same', at: '2026-11-23T10:00:00.000Z', module: 'money', recordId: 'a', recordLabel: 'A', action: 'updated', changedFields: ['amount'] }];
    const cloud = [
      { id: 'older', at: '2026-11-23T09:00:00.000Z', module: 'money', recordId: 'b', recordLabel: 'B', action: 'created', changedFields: [] },
      { ...local[0], recordLabel: 'Updated label' },
    ];
    const merged = mergeAuditLogs(local, cloud);
    expect(merged.map(entry => entry.id)).toEqual(['older', 'same']);
    expect(merged[1].recordLabel).toBe('A');
  });

  it('rejects malformed audit entries', () => {
    expect(normalizeAuditLog([{ id: 'bad', at: 'not-a-date' }, null, { id: 'ok', at: '2026-11-23T10:00:00.000Z', module: 'money', recordId: '1', recordLabel: 'Account', action: 'created', changedFields: [] }])).toHaveLength(1);
  });
});
