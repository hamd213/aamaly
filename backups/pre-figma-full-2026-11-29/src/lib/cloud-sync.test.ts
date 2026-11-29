import { describe, it, expect, vi } from 'vitest';
import { collectLinkedRecordDeletionIds } from '../domain/record-relations';
import {
  parseStoredValue,
  clearUserLocalStorage,
  mergeLocalAndCloudData,
  mergeWorkspaceData,
  mergeCreditCardStores,
  mergeControlCenterData,
  resolveRealtimeData,
  STORAGE_KEYS,
  mergePrayerProgress,
  readDeletedTombstones,
  restoreLocalData,
} from './cloud-sync';

describe('cloud-sync helpers', () => {
  it('keeps deletion tombstones older than 30 days to prevent long-offline record resurrection', () => {
    const deletedAt = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
    expect(readDeletedTombstones({ 'deleted-record': deletedAt })).toEqual({ 'deleted-record': deletedAt });
  });

  it('merges chat messages and read alerts while keeping the newest exchange rate', () => {
    const merged = mergeLocalAndCloudData(
      {
        'aamaly-chat-messages': [
          { id: 'local-1', role: 'user', content: 'Local message', createdAt: '2026-11-24T11:00:00.000Z' },
          { id: 'shared-1', role: 'assistant', content: 'Updated reply', createdAt: '2026-11-24T12:00:00.000Z' },
        ],
        'aamaly-read-alerts': ['alert-local', 'alert-shared'],
        'aamaly-fx-egp-kwd-v1': { rate: 0.0012, updatedAt: '2026-11-24T09:00:00.000Z' },
      },
      {
        'aamaly-chat-messages': [
          { id: 'cloud-1', role: 'assistant', content: 'Cloud message', createdAt: '2026-11-24T10:00:00.000Z' },
          { id: 'shared-1', role: 'assistant', content: 'Older reply', createdAt: '2026-11-24T08:00:00.000Z' },
        ],
        'aamaly-read-alerts': ['alert-cloud', 'alert-shared'],
        'aamaly-fx-egp-kwd-v1': { rate: 0.0013, updatedAt: '2026-11-24T10:00:00.000Z' },
      },
    );

    const messages = merged['aamaly-chat-messages'] as Array<{ id: string; content: string }>;
    expect(messages.map(message => message.id)).toEqual(['cloud-1', 'local-1', 'shared-1']);
    expect(messages.find(message => message.id === 'shared-1')?.content).toBe('Updated reply');
    expect(merged['aamaly-read-alerts']).toEqual(['alert-cloud', 'alert-shared', 'alert-local']);
    expect(merged['aamaly-fx-egp-kwd-v1']).toEqual({ rate: 0.0013, updatedAt: '2026-11-24T10:00:00.000Z' });
    const validRate = mergeLocalAndCloudData(
      { 'aamaly-fx-egp-kwd-v1': { rate: -0.5, updatedAt: '2026-11-24T12:00:00.000Z' } },
      { 'aamaly-fx-egp-kwd-v1': { rate: 0.0013, updatedAt: '2026-11-24T10:00:00.000Z' } },
    );
    expect(validRate['aamaly-fx-egp-kwd-v1']).toEqual({ rate: 0.0013, updatedAt: '2026-11-24T10:00:00.000Z' });
  });

  it('keeps custom records with the same ID in different modules separate', () => {
    const merged = mergeControlCenterData(
      { records: { people: [{ id: 'shared-id', title: 'Person' }] } },
      { records: { suppliers: [{ id: 'shared-id', title: 'Supplier' }] } },
    );
    const records = merged.records as Record<string, Array<{ id: string; title: string }>>;
    expect(records.people).toEqual([{ id: 'shared-id', title: 'Person' }]);
    expect(records.suppliers).toEqual([{ id: 'shared-id', title: 'Supplier' }]);
  });

  it('prefers the newest control-center record and custom field across devices', () => {
    const merged = mergeControlCenterData(
      {
        records: { people: [{ id: 'person-1', title: 'Local older', updatedAt: '2026-11-24T09:00:00.000Z' }] },
        moduleFields: { people: [{ id: 'field-1', label: 'Local older', updatedAt: '2026-11-24T09:00:00.000Z' }] },
      },
      {
        records: { people: [{ id: 'person-1', title: 'Cloud newer', updatedAt: '2026-11-24T10:00:00.000Z' }] },
        moduleFields: { people: [{ id: 'field-1', label: 'Cloud newer', updatedAt: '2026-11-24T10:00:00.000Z' }] },
      },
    );

    const records = merged.records as Record<string, Array<{ title: string }>>;
    const fields = merged.moduleFields as Record<string, Array<{ label: string }>>;
    expect(records.people[0].title).toBe('Cloud newer');
    expect(fields.people[0].label).toBe('Cloud newer');
  });

  it('syncs and merges the audit log across devices without duplicate events', () => {
    expect(STORAGE_KEYS).toContain('aamaly-audit-log-v1');
    expect(STORAGE_KEYS).toContain('aamaly-prayer-data-v1');
    const local = { 'aamaly-audit-log-v1': [{ id: 'local', at: '2026-11-23T10:00:00.000Z', module: 'money', recordId: 'a1', recordLabel: 'Account', action: 'updated', changedFields: ['amount'] }] };
    const cloud = { 'aamaly-audit-log-v1': [{ id: 'cloud', at: '2026-11-23T09:00:00.000Z', module: 'people', recordId: 'p1', recordLabel: 'Supplier', action: 'created', changedFields: [] }] };
    const merged = mergeLocalAndCloudData(local, cloud);
    expect((merged['aamaly-audit-log-v1'] as Array<{ id: string }>).map(entry => entry.id)).toEqual(['cloud', 'local']);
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

  it('preserves dirty local data on sign-out but clears it when switching accounts', () => {
    const storage: Record<string, unknown> & {
      getItem: (key: string) => string | null;
      setItem: (key: string, value: string) => void;
      removeItem: (key: string) => void;
    } = {
      'aamaly-cloud-dirty-v1': '1',
      'aamaly-workspace-v1': '{"money":[{"id":"account-1"}]}',
      'aamaly-cloud-owner-id': 'user-1',
      getItem(key) { return typeof this[key] === 'string' ? this[key] as string : null; },
      setItem(key, value) { this[key] = value; },
      removeItem(key) { delete this[key]; },
    };
    vi.stubGlobal('localStorage', storage);
    try {
      expect(clearUserLocalStorage()).toBe(false);
      expect(storage['aamaly-workspace-v1']).toContain('account-1');
      expect(clearUserLocalStorage(true)).toBe(true);
      expect(Object.keys(storage).filter(key => key.startsWith('aamaly-'))).toHaveLength(0);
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

  it('prefers the newest modified credit card record across devices', () => {
    const merged = mergeCreditCardStores(
      { cards: [{ id: 'card-1', limit: 500, updatedAt: '2026-11-24T10:00:00.000Z' }], moves: [] },
      { cards: [{ id: 'card-1', limit: 700, updatedAt: '2026-11-24T11:00:00.000Z' }], moves: [] }
    );
    expect(merged.cards).toEqual([{ id: 'card-1', limit: 700, updatedAt: '2026-11-24T11:00:00.000Z' }]);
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
      'aamaly-deleted-ids-v1': { 'acc-stale': '2026-11-24T12:00:00.000Z' },
    };

    const resolved = resolveRealtimeData(local, cloud, false);
    const rows = (resolved['aamaly-workspace-v1'] as { money: Array<{ id: string }> }).money;
    expect(rows.map(row => row.id)).toEqual(['acc-cloud']);
  });

  it('merges local-only credit-card activity and control-center history after a successful upload', () => {
    const local = {
      'aamaly-credit-cards-v1': {
        cards: [{ id: 'card-local', title: 'Local card', updatedAt: '2026-11-24T12:00:00.000Z' }],
        moves: [{ id: 'move-local', cardId: 'card-local', amount: '25.000', updatedAt: '2026-11-24T12:01:00.000Z' }],
      },
      'aamaly-control-center-history-v1': [
        { id: 'history-local', at: '2026-11-24T12:02:00.000Z', snapshot: '{"version":1}' },
      ],
    };
    const cloud = {
      'aamaly-credit-cards-v1': { cards: [], moves: [] },
      'aamaly-control-center-history-v1': [],
    };
    const resolved = resolveRealtimeData(local, cloud, false);
    const cards = resolved['aamaly-credit-cards-v1'] as { cards: Array<{ id: string }>; moves: Array<{ id: string }> };
    expect(cards.cards.map(row => row.id)).toEqual(['card-local']);
    expect(cards.moves.map(row => row.id)).toEqual(['move-local']);
    expect(resolved['aamaly-control-center-history-v1']).toHaveLength(1);
  });

  it('preserves concurrent local additions and applies explicit remote deletion tombstones', () => {
    const deletedAt = '2026-11-23T12:30:00.000Z';
    const local = {
      'aamaly-workspace-v1': {
        money: [
          { id: 'acc-shared', title: 'Latest edit on this phone', updatedAt: '2026-11-23T12:00:00.000Z' },
          { id: 'acc-local-new', title: 'Added on this phone', updatedAt: '2026-11-23T12:15:00.000Z' },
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
      'aamaly-deleted-ids-v1': { 'acc-removed-remotely': deletedAt },
      'aamaly-language': 'ar',
    };
    const resolved = resolveRealtimeData(local, cloud, false);
    const rows = (resolved['aamaly-workspace-v1'] as { money: Array<{ id: string; title: string }> }).money;
    expect(rows).toEqual([
      { id: 'acc-shared', title: 'Latest edit on this phone', updatedAt: '2026-11-23T12:00:00.000Z' },
      { id: 'acc-new-cloud', title: 'New tablet record', updatedAt: '2026-11-23T11:30:00.000Z' },
      { id: 'acc-local-new', title: 'Added on this phone', updatedAt: '2026-11-23T12:15:00.000Z' },
    ]);
    expect(resolved['aamaly-language']).toBe('ar');
  });

  it('merges prayer progress by the latest per-day edit, including unchecking a prayer', () => {
    const merged = mergePrayerProgress(
      { checklists: { '2026-11-24': ['Fajr', 'Dhuhr'] }, checklistUpdatedAt: { '2026-11-24': '2026-11-24T10:00:00.000Z' }, tasbih: { '2026-11-24': 50 }, tasbihUpdatedAt: { '2026-11-24': '2026-11-24T10:00:00.000Z' } },
      { checklists: { '2026-11-24': ['Fajr'] }, checklistUpdatedAt: { '2026-11-24': '2026-11-24T11:00:00.000Z' }, tasbih: { '2026-11-24': 33 }, tasbihUpdatedAt: { '2026-11-24': '2026-11-24T11:00:00.000Z' } }
    );
    expect(merged.checklists['2026-11-24']).toEqual(['Fajr']);
    expect(merged.tasbih['2026-11-24']).toBe(33);
  });

  it('includes undo history in backups and cloud sync', () => {
    expect(STORAGE_KEYS).toContain('aamaly-undo-history-v1');
    expect(STORAGE_KEYS).toContain('aamaly-control-center-v1');
    expect(STORAGE_KEYS).toContain('aamaly-control-center-history-v1');
    const local = { 'aamaly-undo-history-v1': [{ id: 'undo-1', at: '2026-11-24T10:00:00.000Z', label: 'Payment', changes: [{ section: 'money', recordId: 'm1', before: { id: 'm1' }, after: { id: 'm1', amount: '2' } }] }] };
    const merged = mergeLocalAndCloudData(local, {});
    expect((merged['aamaly-undo-history-v1'] as Array<{ id: string }>)[0].id).toBe('undo-1');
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

  it('syncs and merges the employment decision profile preferring the newest updatedAt', () => {
    expect(STORAGE_KEYS).toContain('aamaly-employment-decision-profile-v1');
    const merged = mergeLocalAndCloudData(
      {
        'aamaly-employment-decision-profile-v1': {
          scenario: 'termination',
          wage: '1200',
          updatedAt: '2026-11-24T09:00:00.000Z',
        },
      },
      {
        'aamaly-employment-decision-profile-v1': {
          scenario: 'leave',
          wage: '1350',
          updatedAt: '2026-11-24T12:00:00.000Z',
        },
      },
    );
    expect(merged['aamaly-employment-decision-profile-v1']).toEqual({
      scenario: 'leave',
      wage: '1350',
      updatedAt: '2026-11-24T12:00:00.000Z',
    });
  });

  it('bounds deletion tombstones to the 2000 most recent entries to prevent unbounded storage growth', () => {
    const raw: Record<string, string> = {};
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 2150; i += 1) {
      raw[`rec-${i}`] = new Date(baseMs + i * 60_000).toISOString();
    }
    const bounded = readDeletedTombstones(raw);
    expect(Object.keys(bounded)).toHaveLength(2000);
    expect(bounded['rec-2149']).toBeDefined();
    expect(bounded['rec-0']).toBeUndefined();
  });

  it('merges Egypt Transfer and Household Expenses across devices using updatedAt and enforces deletion tombstones', () => {
    const deletedAt = '2026-11-27T10:00:00.000Z';
    const local = {
      'aamaly-egypt-transfer-v1': {
        months: { '2026-11': { transferAmountKwd: 300 } },
        items: [
          { id: 'egy-shared', title: 'Local newer', amountEgp: 5000, updatedAt: '2026-11-27T12:00:00.000Z' },
          { id: 'egy-local-only', title: 'Added on iPhone', amountEgp: 2000, updatedAt: '2026-11-27T11:00:00.000Z' },
        ],
        customCategories: [{ id: 'cat-local', ar: 'تعليم', en: 'Education' }],
      },
      'aamaly-household-expenses-v1': {
        months: { '2026-11': { budgetAmount: 350 } },
        items: [
          { id: 'hh-shared', name: 'Older local', amount: 12, updatedAt: '2026-11-27T08:00:00.000Z' },
          { id: 'hh-local-only', name: 'Bread', amount: 1.5, updatedAt: '2026-11-27T11:00:00.000Z' },
        ],
        groupHeaders: { 'store:local': 'بقالة محلية' },
      },
      'aamaly-deleted-ids-v1': { 'egy-deleted': deletedAt, 'hh-deleted': deletedAt },
    };
    const cloud = {
      'aamaly-egypt-transfer-v1': {
        months: { '2026-10': { transferAmountKwd: 250 } },
        items: [
          { id: 'egy-shared', title: 'Cloud older', amountEgp: 4000, updatedAt: '2026-11-27T09:00:00.000Z' },
          { id: 'egy-cloud-only', title: 'Added on Web', amountEgp: 3000, updatedAt: '2026-11-27T10:30:00.000Z' },
          { id: 'egy-deleted', title: 'Deleted item', amountEgp: 999, updatedAt: '2026-11-27T07:00:00.000Z' },
        ],
        customCategories: [{ id: 'cat-cloud', ar: 'صدقة', en: 'Charity' }],
      },
      'aamaly-household-expenses-v1': {
        months: { '2026-10': { budgetAmount: 300 } },
        items: [
          { id: 'hh-shared', name: 'Newer cloud', amount: 18, updatedAt: '2026-11-27T13:00:00.000Z' },
          { id: 'hh-deleted', name: 'Deleted receipt item', amount: 50, updatedAt: '2026-11-27T07:00:00.000Z' },
        ],
        groupHeaders: { 'store:cloud': 'سوبر ماركت' },
      },
    };

    const resolved = resolveRealtimeData(local, cloud, false);
    const egypt = resolved['aamaly-egypt-transfer-v1'] as {
      months: Record<string, unknown>;
      items: Array<{ id: string; title: string }>;
      customCategories: Array<{ id: string }>;
    };
    expect(egypt.items.map(i => i.id).sort()).toEqual(['egy-cloud-only', 'egy-local-only', 'egy-shared']);
    expect(egypt.items.find(i => i.id === 'egy-shared')?.title).toBe('Local newer');
    expect(egypt.customCategories.map(c => c.id).sort()).toEqual(['cat-cloud', 'cat-local']);
    expect(Object.keys(egypt.months).sort()).toEqual(['2026-10', '2026-11']);

    const household = resolved['aamaly-household-expenses-v1'] as {
      months: Record<string, unknown>;
      items: Array<{ id: string; name: string }>;
      groupHeaders: Record<string, string>;
    };
    expect(household.items.map(i => i.id).sort()).toEqual(['hh-local-only', 'hh-shared']);
    expect(household.items.find(i => i.id === 'hh-shared')?.name).toBe('Newer cloud');
    expect(household.groupHeaders).toEqual({ 'store:cloud': 'سوبر ماركت', 'store:local': 'بقالة محلية' });
  });

  it('resolves months and groupHeaders across all 7 two-device Realtime scenarios without losing any valid edit', () => {
    const baseHousehold = {
      months: { '2026-11': { budgetAmount: 300, currency: 'KWD' } },
      groupHeaders: { groceries: 'البقالة' },
      items: [
        { id: 'hh-1', name: 'حليب', amount: 5, updatedAt: '2026-11-27T08:00:00.000Z' },
        { id: 'hh-del', name: 'بند للحذف', amount: 10, updatedAt: '2026-11-27T08:00:00.000Z' },
      ],
    };
    const baseEgypt = {
      months: { '2026-11': { budgetKwd: 150, budgetEgp: 25000, fxRateEgpPerKwd: 166 } },
      items: [{ id: 'eg-1', title: 'إيجار', amountEgp: 4000, updatedAt: '2026-11-27T08:00:00.000Z' }],
    };

    // Scenarios 1, 2, 3: Device 2 edits budget & groupHeaders -> Realtime arrives on IDLE Device 1 (hasPendingLocalChanges = false)
    // Even with legacy un-timestamped entries, idle Device 1 must accept cloud updates instead of clobbering them!
    const cloudFromD2Legacy = {
      'aamaly-household-expenses-v1': {
        ...baseHousehold,
        months: { '2026-11': { budgetAmount: 450, currency: 'KWD' } },
        groupHeaders: { groceries: 'مشتريات البقالة المعدلة من D2' },
      },
      'aamaly-egypt-transfer-v1': {
        ...baseEgypt,
        months: { '2026-11': { budgetKwd: 180, budgetEgp: 30000, fxRateEgpPerKwd: 166 } },
      },
    };
    const idleD1 = {
      'aamaly-household-expenses-v1': baseHousehold,
      'aamaly-egypt-transfer-v1': baseEgypt,
    };

    const rtIdle = resolveRealtimeData(idleD1, cloudFromD2Legacy, false);
    const rtIdleHh = rtIdle['aamaly-household-expenses-v1'] as {
      months: Record<string, { budgetAmount: number }>;
      groupHeaders: Record<string, string>;
    };
    const rtIdleEg = rtIdle['aamaly-egypt-transfer-v1'] as {
      months: Record<string, { budgetEgp: number }>;
    };
    expect(rtIdleHh.months['2026-11'].budgetAmount).toBe(450);
    expect(rtIdleHh.groupHeaders.groceries).toBe('مشتريات البقالة المعدلة من D2');
    expect(rtIdleEg.months['2026-11'].budgetEgp).toBe(30000);

    // Scenario 4: Device 1 has UNSYNCED local edits (hasPendingLocalChanges = true) on a different month/header while D2 updated 2026-11 & groceries
    const pendingD1 = {
      'aamaly-household-expenses-v1': {
        months: {
          '2026-11': { budgetAmount: 300, currency: 'KWD', updatedAt: '2026-11-27T08:00:00.000Z' },
          '2026-12': { budgetAmount: 520, currency: 'KWD', updatedAt: '2026-11-27T10:30:00.000Z' },
        },
        groupHeaders: { groceries: 'البقالة', car: 'مصاريف السيارة D1' },
        groupHeadersUpdatedAt: { groceries: '2026-11-27T08:00:00.000Z', car: '2026-11-27T10:30:00.000Z' },
        items: baseHousehold.items,
      },
    };
    const cloudFromD2Stamped = {
      'aamaly-household-expenses-v1': {
        months: {
          '2026-11': { budgetAmount: 450, currency: 'KWD', updatedAt: '2026-11-27T10:00:00.000Z' },
        },
        groupHeaders: { groceries: 'البقالة D2' },
        groupHeadersUpdatedAt: { groceries: '2026-11-27T10:00:00.000Z' },
        items: baseHousehold.items,
      },
    };
    const rtPending = resolveRealtimeData(pendingD1, cloudFromD2Stamped, true);
    const rtPendingHh = rtPending['aamaly-household-expenses-v1'] as {
      months: Record<string, { budgetAmount: number }>;
      groupHeaders: Record<string, string>;
    };
    expect(rtPendingHh.months['2026-11'].budgetAmount).toBe(450); // D2's newer timestamp wins
    expect(rtPendingHh.months['2026-12'].budgetAmount).toBe(520); // D1's unsynced local month preserved
    expect(rtPendingHh.groupHeaders.groceries).toBe('البقالة D2'); // D2's newer header wins
    expect(rtPendingHh.groupHeaders.car).toBe('مصاريف السيارة D1'); // D1's unsynced local header preserved

    // Scenario 5: Concurrent edit of the SAME month and SAME groupHeader from both devices -> newer timestamp wins
    const d1Concurrent = {
      'aamaly-household-expenses-v1': {
        months: { '2026-11': { budgetAmount: 600, currency: 'KWD', updatedAt: '2026-11-27T11:00:00.000Z' } },
        groupHeaders: { groceries: 'تعديل D1 الأحدث' },
        groupHeadersUpdatedAt: { groceries: '2026-11-27T11:00:00.000Z' },
        items: [],
      },
    };
    const rtConcurrent = resolveRealtimeData(d1Concurrent, cloudFromD2Stamped, false);
    const rtConcurrentHh = rtConcurrent['aamaly-household-expenses-v1'] as {
      months: Record<string, { budgetAmount: number }>;
      groupHeaders: Record<string, string>;
    };
    expect(rtConcurrentHh.months['2026-11'].budgetAmount).toBe(600);
    expect(rtConcurrentHh.groupHeaders.groceries).toBe('تعديل D1 الأحدث');

    // Scenario 6: Offline disconnect -> D1 deletes hh-del offline & updates 2026-12, then reconnects and merges
    const offlineD1 = {
      'aamaly-household-expenses-v1': {
        months: {
          '2026-11': { budgetAmount: 300, currency: 'KWD', updatedAt: '2026-11-27T08:00:00.000Z' },
          '2026-12': { budgetAmount: 550, currency: 'KWD', updatedAt: '2026-11-27T11:15:00.000Z' },
        },
        groupHeaders: { groceries: 'البقالة' },
        groupHeadersUpdatedAt: { groceries: '2026-11-27T08:00:00.000Z' },
        items: [
          { id: 'hh-1', name: 'حليب', amount: 5, updatedAt: '2026-11-27T08:00:00.000Z' },
          { id: 'hh-offline-new', name: 'خبز Offline', amount: 2, updatedAt: '2026-11-27T11:15:00.000Z' },
        ],
      },
      'aamaly-deleted-ids-v1': { 'hh-del': '2026-11-27T11:10:00.000Z' },
    };
    const reconnected = mergeLocalAndCloudData(offlineD1, cloudFromD2Stamped);
    const reconHh = reconnected['aamaly-household-expenses-v1'] as {
      months: Record<string, { budgetAmount: number }>;
      groupHeaders: Record<string, string>;
      items: Array<{ id: string }>;
    };
    expect(reconHh.months['2026-11'].budgetAmount).toBe(450);
    expect(reconHh.months['2026-12'].budgetAmount).toBe(550);
    expect(reconHh.groupHeaders.groceries).toBe('البقالة D2');
    expect(reconHh.items.map(i => i.id).sort()).toEqual(['hh-1', 'hh-offline-new']); // hh-del never resurrects!

    // Scenario 7: Repeated Realtime event is strictly idempotent
    const rtRepeat1 = resolveRealtimeData(rtIdle, cloudFromD2Legacy, false);
    const rtRepeat2 = resolveRealtimeData(rtRepeat1, cloudFromD2Legacy, false);
    expect(rtRepeat1).toEqual(rtIdle);
    expect(rtRepeat2).toEqual(rtRepeat1);
  });

});



