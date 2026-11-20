import { describe, expect, it } from 'vitest';
import { validateJournal, validatePostingIntent } from './ledger';

describe('journal validation', () => {
  it('balances debits and credits per currency', () => {
    const result = validateJournal([
      { accountId: 'cash', currency: 'KWD', debitMinor: 1000n, creditMinor: 0n },
      { accountId: 'income', currency: 'KWD', debitMinor: 0n, creditMinor: 1000n },
    ]);
    expect(result.valid).toBe(true);
  });

  it('does not net different currencies against each other', () => {
    const result = validateJournal([
      { accountId: 'cash', currency: 'KWD', debitMinor: 1000n, creditMinor: 0n },
      { accountId: 'income', currency: 'USD', debitMinor: 0n, creditMinor: 1000n },
    ]);
    expect(result.valid).toBe(false);
  });

  it('rejects a line with both debit and credit', () => {
    const result = validateJournal([
      { accountId: 'a', currency: 'KWD', debitMinor: 100n, creditMinor: 100n },
      { accountId: 'b', currency: 'KWD', debitMinor: 0n, creditMinor: 0n },
    ]);
    expect(result.valid).toBe(false);
  });
});

describe('posting intent validation', () => {
  it('requires a counterparty for a loan', () => {
    const errors = validatePostingIntent({
      kind: 'loan_given', amountMinor: 1000n, currency: 'KWD',
      sourceAccountId: 'bank', destinationAccountId: 'receivable',
    });
    expect(errors).toContain('A counterparty is required.');
  });

  it('does not allow a transfer to the same account', () => {
    const errors = validatePostingIntent({
      kind: 'transfer', amountMinor: 1000n, currency: 'KWD',
      sourceAccountId: 'bank', destinationAccountId: 'bank',
    });
    expect(errors).toContain('Source and destination accounts must be different.');
  });
});
