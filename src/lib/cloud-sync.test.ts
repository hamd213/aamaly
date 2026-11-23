import { describe, it, expect } from 'vitest';
import {
  parseStoredValue,
  mergeLocalAndCloudData,
  mergeWorkspaceData,
  mergeCreditCardStores,
  resolveRealtimeData,
  STORAGE_KEYS,
} from './cloud-sync';

describe('cloud-sync helpers', () => {
  it('includes Control Center configuration and undo history in cloud sync', () => {
    expect(STORAGE_KEYS).toContain('aamaly-control-center-v1');
    expect(STORAGE_KEYS).toContain('aamaly-control-center-history-v1');
    const local = {
      'aamaly-control-center-v1': { sections: [{ id: 'section-1', name: 'Assets' }] },
      'aamaly-control-center-history-v1': [{ id: 'change-1', snapshot: '{"sections":[]}' }],
    };
    const merged = mergeLocalAndCloudData(local, {});
    expect(merged['aamaly-control-center-v1']).toEqual(local['aamaly-control-center-v1']);
    expect(merged['aamaly-control-center-history-v1']).toEqual(local['aamaly-control-center-history-v1']);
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
