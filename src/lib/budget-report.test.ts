import { describe, it, expect, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({}),
}));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { mkdir: vi.fn(async () => undefined), writeFile: vi.fn(async () => undefined) },
  Directory: { Documents: 'DOCUMENTS' },
}));

import { summarizeBudgetPlan, type BudgetExportLine } from './styled-export';

const line = (partial: Partial<BudgetExportLine>): BudgetExportLine => ({
  label: 'بند',
  kind: 'income-item',
  values: [],
  currency: 'KWD',
  ...partial,
});

describe('budget details report summary', () => {
  const months = ['2026-11', '2026-12'];
  const lines: BudgetExportLine[] = [
    line({ label: 'الرصيد الافتتاحي', kind: 'opening', values: [100, 350] }),
    line({ label: 'الراتب', kind: 'income-item', values: [1000, 1000] }),
    line({ label: 'راتب النادي', kind: 'income-item', values: [250, null] }),
    line({ label: 'إجمالي الدخل', kind: 'income-total', values: [1350, 1350] }),
    line({ label: 'إيجار', kind: 'expense-item', values: [220, 220] }),
    line({ label: 'قسط السيارة', kind: 'expense-item', values: [780, 780] }),
    line({ label: 'إجمالي الالتزامات', kind: 'expense-total', values: [1000, 1000] }),
    line({ label: 'صافي المتبقي', kind: 'net-total', values: [350, 350] }),
  ];

  it('derives period KPIs and monthly rows without double-counting opening', () => {
    const summary = summarizeBudgetPlan(months, lines);
    expect(summary.openingFirst).toBe(100);
    expect(summary.incomePeriod).toBe(2250);
    expect(summary.obligationsPeriod).toBe(2000);
    expect(summary.netFinal).toBe(350);
    expect(summary.monthly).toEqual([
      { month: '2026-11', opening: 100, income: 1250, obligations: 1000, net: 350 },
      { month: '2026-12', opening: 350, income: 1000, obligations: 1000, net: 350 },
    ]);
  });

  it('totals items biggest first with average and share', () => {
    const summary = summarizeBudgetPlan(months, lines);
    expect(summary.incomeItems[0]).toEqual({ label: 'الراتب', total: 2000, average: 1000, share: 89 });
    expect(summary.obligationItems[0].label).toBe('قسط السيارة');
    expect(summary.obligationItems[0].share).toBe(78);
  });
});
