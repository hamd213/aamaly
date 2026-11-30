import { describe, expect, it } from 'vitest';
import {
  buildHouseholdDisplayRows,
  normalizeMerchantGroupKey,
  renameHouseholdGroup,
  type GroupableHouseholdItem,
} from './household-groups';

describe('household-groups', () => {
  it('normalizes Arabic variants and spacing for merchant grouping', () => {
    expect(normalizeMerchantGroupKey(' البقالة ')).toBe('البقاله');
    expect(normalizeMerchantGroupKey('البقاله')).toBe('البقاله');
    expect(normalizeMerchantGroupKey('أحمد  ماركت')).toBe('احمد ماركت');
    expect(normalizeMerchantGroupKey('احمد ماركت')).toBe('احمد ماركت');
  });

  it('groups repeated manual merchants (e.g. البقالة) under a shared header while keeping singletons flat', () => {
    const items: GroupableHouseholdItem[] = [
      { id: '1', name: 'ساندوتشات', date: '2026-11-26', merchant: 'حماده', source: 'manual' },
      { id: '2', name: 'تغيير تاير السيارة', date: '2026-11-26', merchant: 'الجهراء', source: 'manual' },
      { id: '3', name: 'خبز', date: '2026-11-25', merchant: 'البقالة', source: 'manual' },
      { id: '4', name: 'مياه', date: '2026-11-24', merchant: 'البقاله ', source: 'manual' },
      { id: '5', name: 'أرز', date: '2026-11-22', merchant: 'Lulu Hypermarket', source: 'receipt' },
      { id: '6', name: 'زيت', date: '2026-11-22', merchant: 'Lulu Hypermarket', source: 'receipt' },
    ];

    const rows = buildHouseholdDisplayRows(items, { rtl: true });
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ type: 'item', item: { id: '1' } });
    expect(rows[1]).toMatchObject({ type: 'item', item: { id: '2' } });
    expect(rows[2]).toMatchObject({
      type: 'group',
      kind: 'merchant',
      title: 'البقالة',
      dateLabel: '2026-11-25',
    });
    if (rows[2].type === 'group') {
      expect(rows[2].items.map((item) => item.id)).toEqual(['3', '4']);
    }
    expect(rows[3]).toMatchObject({
      type: 'group',
      kind: 'receipt',
      title: 'لولو هايبر ماركت',
      dateLabel: '2026-11-22',
    });
    if (rows[3].type === 'group') {
      expect(rows[3].items.map((item) => item.id)).toEqual(['5', '6']);
    }
  });

  it('renames receipt and merchant group headers cleanly and overrides default labels', () => {
    const items: GroupableHouseholdItem[] = [
      { id: 'r1', name: 'صنف 1', date: '2026-11-25', merchant: 'جارى التنفيذ', source: 'receipt' },
      { id: 'r2', name: 'صنف 2', date: '2026-11-25', merchant: 'جارى التنفيذ', source: 'receipt' },
      { id: 'm1', name: 'خبز', date: '2026-11-25', merchant: 'البقالة', source: 'manual' },
      { id: 'm2', name: 'مياه', date: '2026-11-24', merchant: 'البقالة', source: 'manual' },
    ];

    const initialRows = buildHouseholdDisplayRows(items, { rtl: true });
    const receiptRow = initialRows.find((r) => r.type === 'group' && r.kind === 'receipt');
    expect(receiptRow?.type).toBe('group');
    if (!receiptRow || receiptRow.type !== 'group') return;

    const renamedReceipt = renameHouseholdGroup({
      allItems: items,
      groupItemIds: receiptRow.items.map((i) => i.id),
      oldGroupKey: receiptRow.key,
      kind: 'receipt',
      newTitle: 'جمعية الجهراء',
    });

    const afterReceiptRename = buildHouseholdDisplayRows(renamedReceipt.items, {
      rtl: true,
      groupHeaders: renamedReceipt.groupHeaders,
    });
    const updatedReceiptRow = afterReceiptRename.find((r) => r.type === 'group' && r.kind === 'receipt');
    expect(updatedReceiptRow?.type).toBe('group');
    if (updatedReceiptRow && updatedReceiptRow.type === 'group') {
      expect(updatedReceiptRow.title).toBe('جمعية الجهراء');
      expect(updatedReceiptRow.key).toBe(renamedReceipt.newGroupKey);
      expect(updatedReceiptRow.items.every((i) => i.merchant === 'جمعية الجهراء')).toBe(true);
    }

    const merchantRow = afterReceiptRename.find((r) => r.type === 'group' && r.kind === 'merchant');
    expect(merchantRow?.type).toBe('group');
    if (!merchantRow || merchantRow.type !== 'group') return;

    const renamedMerchant = renameHouseholdGroup({
      allItems: renamedReceipt.items,
      groupItemIds: merchantRow.items.map((i) => i.id),
      oldGroupKey: merchantRow.key,
      kind: 'merchant',
      newTitle: 'بقالة الشارع',
      groupHeaders: renamedReceipt.groupHeaders,
    });

    const finalRows = buildHouseholdDisplayRows(renamedMerchant.items, {
      rtl: true,
      groupHeaders: renamedMerchant.groupHeaders,
    });
    const updatedMerchantRow = finalRows.find((r) => r.type === 'group' && r.kind === 'merchant');
    expect(updatedMerchantRow?.type).toBe('group');
    if (updatedMerchantRow && updatedMerchantRow.type === 'group') {
      expect(updatedMerchantRow.title).toBe('بقالة الشارع');
      expect(updatedMerchantRow.items).toHaveLength(2);
    }
  });
});
