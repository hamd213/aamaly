import { describe, it, expect, vi } from 'vitest';
import { collectLinkedRecordDeletionIds } from '../domain/record-relations';
import {
  parseStoredValue,
  mergeLocalAndCloudData,
  mergeWorkspaceData,
  mergeCreditCardStores,
  resolveRealtimeData,
  STORAGE_KEYS,
  mergeControlCenterData,
  mergeControlCenterHistory,
  restoreLocalData,
} from './cloud-sync';

describe('cloud-sync helpers', () => {
  it('syncs and merges the audit log across devices without duplicate events', () => {
    expect(STORAGE_KEYS).toContain('aamaly-audit-log-v1');
    expect(STORAGE_KEYS).toContain('aamaly-prayer-data-v1');
    const local = { 'aamaly-audit-log-v1': [{ id: 'local', at: '2026-11-23T10:00:00.000Z', module: 'money', recordId: 'a1', recordLabel: 'Account', action: 'updated', changedFields: ['amount'] }] };
    const cloud = { 'aamaly-audit-log-v1': [{ id: 'cloud', at: '2026-11-23T09:00:00.000Z', module: 'people', recordId: 'p1', recordLabel: 'Supplier', action: 'created', changedFields: [] }] };
    const merged = mergeLocalAndCloudData(local, cloud);
    expect((merged['aamaly-audit-log-v1'] as Array<{ id: string }>).map(entry => entry.id)).toEqual(['cloud', 'local']);
  });

  it('includes Control Center configuration and undo history in cloud sync', () => {
    expect(STORAGE_KEYS).toContain('aamaly-control-center-v1');
    expect(STORAGE_KEYS).toContain('aamaly-control-center-history-v1');
    const local = {
      'aamaly-control-center-v1': { sections: [{ id: 'section-1', name: 'Assets' }] },
      'aamaly-control-center-history-v1': [{ id: 'change-1', snapshot: '{"sections":[]}' }],
    };
    const merged = mergeLocalAndCloudData(local, {});
    expect(merged['aamaly-control-center-v1']).toEqual({
      sections: [{ id: 'section-1', name: 'Assets' }],
      records: {},
      moduleFields: {},
    });
    expect(merged['aamaly-control-center-history-v1']).toEqual(local['aamaly-control-center-history-v1']);
  });

  it('merges Control Center records across devices and resolves a moved record without duplicates', () => {
    const merged = mergeControlCenterData(
      {
        sections: [{ id: 's1', name: 'Renamed section' }, { id: 's3', name: 'Local section' }],
        records: {
          s2: [{ id: 'r1', title: 'Moved locally' }, { id: 'r3', title: 'Local record' }],
        },
        moduleFields: { money: [{ id: 'f1', label: 'Updated label' }, { id: 'f2', label: 'New field' }] },
        home: { hiddenCards: ['wealth'], order: ['people'], showBalances: false },
      },
      {
        sections: [{ id: 's1', name: 'Old section' }, { id: 's2', name: 'Other section' }],
        records: {
          s1: [{ id: 'r1', title: 'Old location' }, { id: 'r2', title: 'Cloud record' }],
        },
        moduleFields: { money: [{ id: 'f1', label: 'Old label' }] },
        home: { hiddenCards: [], order: ['finance'], showBalances: true },
      }
    );

    const sections = merged.sections as Array<{ id: string; name: string }>;
    expect(sections.find(section => section.id === 's1')?.name).toBe('Renamed section');
    expect(sections.map(section => section.id)).toEqual(['s1', 's2', 's3']);
    const records = merged.records as Record<string, Array<{ id: string; title: string }>>;
    expect(records.s1.map(record => record.id)).toEqual(['r2']);
    expect(records.s2.map(record => record.id)).toEqual(['r1', 'r3']);
    expect(records.s2.find(record => record.id === 'r1')?.title).toBe('Moved locally');
    const fields = (merged.moduleFields as Record<string, Array<{ id: string; label: string }>>).money;
    expect(fields.map(field => field.id)).toEqual(['f1', 'f2']);
    expect(fields.find(field => field.id === 'f1')?.label).toBe('Updated label');
    expect(merged.home).toEqual({ hiddenCards: ['wealth'], order: ['people'], showBalances: false });
  });

  it('merges Control Center restore points from both devices in time order', () => {
    const merged = mergeControlCenterHistory(
      [{ id: 'local-change', at: '2026-11-23T10:00:00.000Z', snapshot: '{"local":true}' }],
      [{ id: 'cloud-change', at: '2026-11-23T09:00:00.000Z', snapshot: '{"cloud":true}' }]
    ) as Array<{ id: string }>;
    expect(merged.map(entry => entry.id)).toEqual(['cloud-change', 'local-change']);
  });

  it('removes stale synced keys from an authoritative cloud snapshot without touching device metadata', () => {
    const values = new Map<string, string>([
      ['aamaly-language', '"en"'],
      ['aamaly-dashboard-order-v1', '["old"]'],
      ['aamaly-cloud-owner-id', 'user-1'],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)); },
      removeItem: (key: string) => { values.delete(key); },
    });
    try {
      restoreLocalData({ 'aamaly-language': 'ar' });
      expect(values.get('aamaly-language')).toBe('"ar"');
      expect(values.has('aamaly-dashboard-order-v1')).toBe(false);
      expect(values.get('aamaly-cloud-owner-id')).toBe('user-1');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('parses both JSON-encoded and legacy raw string values for aamaly-finance-last-tab', () => {
    expect(parseStoredValue('aamaly-finance-last-tab', '"money"')).toBe('money');
    expect(parseStoredValue('aamaly-finance-last-tab', 'money')).toBe('money');
    expect(parseStoredValue('aamaly-language', '"ar"')).toBe('ar');
    expect(parseStoredValue('aamaly-workspace-v1', '{invalid')).toBeUndefined();
  });

  it('prevents deleted records from resurrecting across devices using deletion tombstones', () => {
    const nowIso = new Date().toISOString();
    const localData = {
      'aamaly-workspace-v1': {
        money: [{ id: 'acc-1', title: 'Local Bank' }],
      },
      'aamaly-deleted-ids-v1': {
        'acc-deleted': nowIso,
        'cc-move-deleted': nowIso,
      },
      'aamaly-credit-cards-v1': {
        cards: [{ id: 'c1', bank: 'Bank A' }],
        moves: [{ id: 'cc-move-1', cardId: 'c1', amount: 50 }],
      },
    };
    const cloudData = {
      'aamaly-workspace-v1': {
        money: [
          { id: 'acc-1', title: 'Cloud Bank Old' },
          { id: 'acc-deleted', title: 'Deleted Elsewhere' },
          { id: 'acc-cloud-new', title: 'Added on Phone' },
        ],
      },
      'aamaly-credit-cards-v1': {
        cards: [{ id: 'c1', bank: 'Bank A' }],
        moves: [
          { id: 'cc-move-1', cardId: 'c1', amount: 50 },
          { id: 'cc-move-deleted', cardId: 'c1', amount: 99 },
        ],
      },
    };

    const merged = mergeLocalAndCloudData(localData, cloudData);
    const mergedMoney = (merged['aamaly-workspace-v1'] as { money: Array<{ id: string; title: string }> }).money;
    expect(mergedMoney.map(r => r.id)).toEqual(['acc-1', 'acc-cloud-new']);
    expect(mergedMoney.find(r => r.id === 'acc-1')?.title).toBe('Local Bank');

    const mergedCards = merged['aamaly-credit-cards-v1'] as { cards: unknown[]; moves: Array<{ id: string }> };
    expect(mergedCards.moves.map(m => m.id)).toEqual(['cc-move-1']);
  });

  it('prefers the most recently edited workspace record when two devices changed the same record', () => {
    const merged = mergeWorkspaceData(
      { money: [{ id: 'account-1', title: 'Phone edit', updatedAt: '2026-11-23T10:00:00.000Z' }] },
      { money: [
        { id: 'account-1', title: 'Tablet newer edit', updatedAt: '2026-11-23T11:00:00.000Z' },
        { id: 'account-2', title: 'Cloud-only account', updatedAt: '2026-11-23T09:00:00.000Z' },
      ] },
    );
    expect(merged.money).toEqual([
      { id: 'account-1', title: 'Tablet newer edit', updatedAt: '2026-11-23T11:00:00.000Z' },
      { id: 'account-2', title: 'Cloud-only account', updatedAt: '2026-11-23T09:00:00.000Z' },
    ]);
  });

  it('propagates deletion tombstones for source records and their linked ledger rows', () => {
    const ledgerRows = [
      { id: 'salary-ledger-1', sourceSalaryId: 'salary-1' },
      { id: 'installment-ledger-1', sourceInstallmentId: 'installment-1' },
      { id: 'downpayment-ledger-1', sourceDownPaymentId: 'installment-1' },
      { id: 'unrelated-ledger', sourceInstallmentId: 'installment-2' },
    ];
    const deletedIds = collectLinkedRecordDeletionIds({
      ledgerRows,
      salaryIds: ['salary-1'],
      installmentIds: ['installment-1'],
    });
    const tombstones = Object.fromEntries(deletedIds.map(id => [id, new Date().toISOString()]));
    const merged = mergeWorkspaceData(
      { salary: [{ id: 'salary-1' }], installments: [{ id: 'installment-1' }], money: ledgerRows },
      { salary: [{ id: 'salary-1' }], installments: [{ id: 'installment-1' }], money: ledgerRows },
      tombstones,
    );
    expect(merged.salary).toEqual([]);
    expect(merged.installments).toEqual([]);
    expect((merged.money as Array<{ id: string }>).map(row => row.id)).toEqual(['unrelated-ledger']);
  });

  it('merges workspace and credit card stores cleanly without tombstones', () => {
    const ws = mergeWorkspaceData(
      { goals: [{ id: 'g1', title: 'Goal 1 Updated' }] },
      { goals: [{ id: 'g1', title: 'Goal 1' }, { id: 'g2', title: 'Goal 2' }] }
    );
    expect((ws.goals as Array<{ id: string }>).map(g => g.id)).toEqual(['g1', 'g2']);

    const cc = mergeCreditCardStores(
      { cards: [{ id: 'c2', bank: 'New Card' }], moves: [] },
      { cards: [{ id: 'c1', bank: 'Old Card' }], moves: [{ id: 'm1', cardId: 'c1' }] }
    );
    expect((cc.cards as Array<{ id: string }>).map(c => c.id)).toEqual(['c1', 'c2']);
    expect((cc.moves as Array<{ id: string }>).map(m => m.id)).toEqual(['m1']);
  });
  it('preserves unsynced local edits while accepting new cloud rows during realtime updates', () => {
    const local = {
      'aamaly-workspace-v1': {
        money: [{ id: 'acc-1', title: 'Local unsynced edit' }],
      },
    };
    const cloud = {
      'aamaly-workspace-v1': {
        money: [
          { id: 'acc-1', title: 'Older cloud value' },
          { id: 'acc-2', title: 'Added on another device' },
        ],
      },
    };

    const resolved = resolveRealtimeData(local, cloud, true);
    const rows = (resolved['aamaly-workspace-v1'] as { money: Array<{ id: string; title: string }> }).money;
    expect(rows).toEqual([
      { id: 'acc-1', title: 'Local unsynced edit' },
      { id: 'acc-2', title: 'Added on another device' },
    ]);
  });

  it('uses the cloud snapshot as authoritative when there are no pending local edits', () => {
    const local = {
      'aamaly-workspace-v1': {
        money: [{ id: 'acc-stale', title: 'Stale local-only row' }],
      },
    };
    const cloud = {
      'aamaly-workspace-v1': {
        money: [{ id: 'acc-cloud', title: 'Current cloud row' }],
      },
    };

    const resolved = resolveRealtimeData(local, cloud, false);
    const rows = (resolved['aamaly-workspace-v1'] as { money: Array<{ id: string }> }).money;
    expect(rows.map(row => row.id)).toEqual(['acc-cloud']);
  });

  it('reconciles a concurrent newer record edit without restoring local-only deleted rows', () => {
    const local = {
      'aamaly-workspace-v1': {
        money: [
          { id: 'acc-shared', title: 'Latest edit on this phone', updatedAt: '2026-11-23T12:00:00.000Z' },
          { id: 'acc-removed-remotely', title: 'Deleted on tablet', updatedAt: '2026-11-23T09:00:00.000Z' },
        ],
      },
      'aamaly-language': 'en',
    };
    const cloud = {
      'aamaly-workspace-v1': {
        money: [
          { id: 'acc-shared', title: 'Older tablet snapshot', updatedAt: '2026-11-23T11:00:00.000Z' },
          { id: 'acc-new-cloud', title: 'New tablet record', updatedAt: '2026-11-23T11:30:00.000Z' },
        ],
      },
      'aamaly-language': 'ar',
    };
    const resolved = resolveRealtimeData(local, cloud, false);
    const rows = (resolved['aamaly-workspace-v1'] as { money: Array<{ id: string; title: string }> }).money;
    expect(rows).toEqual([
      { id: 'acc-shared', title: 'Latest edit on this phone', updatedAt: '2026-11-23T12:00:00.000Z' },
      { id: 'acc-new-cloud', title: 'New tablet record', updatedAt: '2026-11-23T11:30:00.000Z' },
    ]);
    expect(resolved['aamaly-language']).toBe('ar');
  });

  it('keeps local deletion tombstones when applying an otherwise authoritative cloud snapshot', () => {
    const nowIso = new Date().toISOString();
    const local = {
      'aamaly-deleted-ids-v1': { 'acc-deleted': nowIso },
    };
    const cloud = {
      'aamaly-workspace-v1': {
        money: [
          { id: 'acc-deleted', title: 'Must stay deleted' },
          { id: 'acc-live', title: 'Keep this row' },
        ],
      },
    };

    const resolved = resolveRealtimeData(local, cloud, false);
    const rows = (resolved['aamaly-workspace-v1'] as { money: Array<{ id: string }> }).money;
    expect(rows.map(row => row.id)).toEqual(['acc-live']);
    expect((resolved['aamaly-deleted-ids-v1'] as Record<string, string>)['acc-deleted']).toBe(nowIso);
  });

});
