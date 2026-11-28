import { describe, expect, it } from 'vitest';
import { parseWarbaStatementPages } from './warba-statement';
describe('parseWarbaStatementPages', () => {
  it('parses Warba balances and transactions and reconciles the statement', () => {
    const pages = [
      'Warba Bank Statement 28-11-2026\nFrom 01-11-2026\nTo 28-11-2026\nAccount No. 1400864010\nOpening Balance: 1,112.148\nClosing Balance: 449.693\nTotal Debit: 5,562.955\nTotal Credit: 4,900.500\nCurrency: KWD\n28-11-2026 - 250.000 449.693\nWamd Instant Payment Service\n101WAMD263321876\n28-11-2026 159.000 - 199.693\n203RTES233040026\n',
      '01-11-2026 205.500 - 906.648\nMANEA RASHED SALEM ALHUSNI\nTotal 5,562.955 4,900.500\nPage 2 of 2',
    ];
    const parsed = parseWarbaStatementPages(pages);
    expect(parsed).not.toBeNull();
    expect(parsed).toMatchObject({ accountNumber: '1400864010', openingBalance: 1112.148, closingBalance: 449.693, totalDebit: 5562.955, totalCredit: 4900.5, currency: 'KWD', reconciled: true });
    expect(parsed?.transactions).toHaveLength(3);
    expect(parsed?.transactions[0]).toMatchObject({ date: '2026-11-28', debit: 0, credit: 250, balance: 449.693 });
  });
});
