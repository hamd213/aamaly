export interface GroupableHouseholdItem {
  id: string;
  name: string;
  date: string;
  merchant?: string;
  notes?: string;
  source: 'manual' | 'receipt';
}

export type HouseholdGroupKind = 'receipt' | 'merchant';

export type HouseholdDisplayRow<T extends GroupableHouseholdItem> =
  | { type: 'item'; item: T }
  | {
      type: 'group';
      kind: HouseholdGroupKind;
      key: string;
      title: string;
      dateLabel: string;
      items: T[];
    };

/**
 * Normalizes merchant / store names for grouping so minor spacing, casing,
 * or common Arabic letter variations (أ/إ/آ -> ا, ة -> ه, ى -> ي) match cleanly.
 */
export function normalizeMerchantGroupKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export function resolveDefaultGroupTitle(
  merchant: string | undefined,
  kind: HouseholdGroupKind,
  rtl: boolean,
): string {
  const cleaned = (merchant || '').trim();
  if (cleaned) {
    if (cleaned.toLowerCase().includes('lulu')) {
      return rtl ? 'لولو هايبر ماركت' : 'Lulu Hypermarket';
    }
    return cleaned;
  }
  return kind === 'receipt'
    ? rtl
      ? 'فاتورة مشتريات'
      : 'Shopping receipt'
    : rtl
      ? 'مجموعة مصروفات'
      : 'Expense group';
}

export function getReceiptGroupKey(item: Pick<GroupableHouseholdItem, 'date' | 'merchant' | 'notes'>): string {
  const normMerchant = normalizeMerchantGroupKey(item.merchant) || 'untitled';
  const normNotes = (item.notes || '').trim();
  return `receipt|${item.date || ''}|${normMerchant}|${normNotes}`;
}

export function getMerchantGroupKey(merchant: string | undefined): string {
  return `merchant|${normalizeMerchantGroupKey(merchant)}`;
}

function formatGroupDateLabel(items: GroupableHouseholdItem[]): string {
  const dates = Array.from(
    new Set(
      items
        .map((item) => (item.date || '').trim())
        .filter(Boolean),
    ),
  ).sort();
  if (dates.length === 0) return '—';
  if (dates.length === 1) return dates[0];
  return dates[dates.length - 1];
}

/**
 * Builds table display rows for Household Expenses:
 * - Scanned receipts (`source === 'receipt'`) are grouped per receipt (date + merchant + notes).
 * - Manual items whose normalized `merchant` appears 2+ times (e.g. "البقالة") are automatically
 *   grouped under a collapsible header for that merchant.
 * - Custom titles from `groupHeaders` always take precedence over default labels.
 */
export function buildHouseholdDisplayRows<T extends GroupableHouseholdItem>(
  items: T[],
  options: {
    rtl: boolean;
    groupHeaders?: Record<string, string>;
  },
): HouseholdDisplayRow<T>[] {
  const { rtl, groupHeaders = {} } = options;

  const manualMerchantCounts = new Map<string, number>();
  for (const item of items) {
    if (item.source === 'receipt') continue;
    const norm = normalizeMerchantGroupKey(item.merchant);
    if (!norm) continue;
    manualMerchantCounts.set(norm, (manualMerchantCounts.get(norm) ?? 0) + 1);
  }

  const groupBuckets = new Map<string, { kind: HouseholdGroupKind; items: T[] }>();
  const rows: HouseholdDisplayRow<T>[] = [];

  for (const item of items) {
    if (item.source === 'receipt') {
      const key = getReceiptGroupKey(item);
      const existing = groupBuckets.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        const bucket = { kind: 'receipt' as const, items: [item] };
        groupBuckets.set(key, bucket);
        rows.push({
          type: 'group',
          kind: 'receipt',
          key,
          title: '',
          dateLabel: '',
          items: bucket.items,
        });
      }
      continue;
    }

    const normMerchant = normalizeMerchantGroupKey(item.merchant);
    if (normMerchant && (manualMerchantCounts.get(normMerchant) ?? 0) >= 2) {
      const key = getMerchantGroupKey(item.merchant);
      const existing = groupBuckets.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        const bucket = { kind: 'merchant' as const, items: [item] };
        groupBuckets.set(key, bucket);
        rows.push({
          type: 'group',
          kind: 'merchant',
          key,
          title: '',
          dateLabel: '',
          items: bucket.items,
        });
      }
      continue;
    }

    rows.push({ type: 'item', item });
  }

  return rows.map((row) => {
    if (row.type === 'item') return row;
    const customTitle = (groupHeaders[row.key] || '').trim();
    const first = row.items[0];
    return {
      ...row,
      title: customTitle || resolveDefaultGroupTitle(first?.merchant, row.kind, rtl),
      dateLabel: formatGroupDateLabel(row.items),
    };
  });
}

/**
 * Applies a user-chosen header rename to a group's items and custom groupHeaders map.
 * Updates every item's `merchant` in the group so exports, filters, and future additions stay in sync,
 * and returns the updated key so expanded state can follow the renamed group seamlessly.
 */
export function renameHouseholdGroup<T extends GroupableHouseholdItem>(params: {
  allItems: T[];
  groupItemIds: readonly string[];
  oldGroupKey: string;
  kind: HouseholdGroupKind;
  newTitle: string;
  groupHeaders?: Record<string, string>;
}): {
  items: T[];
  groupHeaders: Record<string, string>;
  newGroupKey: string;
} {
  const trimmedTitle = params.newTitle.trim();
  const idSet = new Set(params.groupItemIds);
  const nextHeaders: Record<string, string> = { ...(params.groupHeaders ?? {}) };

  if (!trimmedTitle || idSet.size === 0) {
    return {
      items: params.allItems,
      groupHeaders: nextHeaders,
      newGroupKey: params.oldGroupKey,
    };
  }

  let sampleUpdated: T | null = null;
  const nextItems = params.allItems.map((item) => {
    if (!idSet.has(item.id)) return item;
    const updated = { ...item, merchant: trimmedTitle };
    if (!sampleUpdated) sampleUpdated = updated;
    return updated;
  });

  const newGroupKey = sampleUpdated
    ? params.kind === 'receipt'
      ? getReceiptGroupKey(sampleUpdated)
      : getMerchantGroupKey(trimmedTitle)
    : params.oldGroupKey;

  if (params.oldGroupKey !== newGroupKey) {
    delete nextHeaders[params.oldGroupKey];
  }
  nextHeaders[newGroupKey] = trimmedTitle;

  return {
    items: nextItems,
    groupHeaders: nextHeaders,
    newGroupKey,
  };
}
