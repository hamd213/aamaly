import type { CurrencyCode } from './money';

export interface JournalLineInput {
  accountId: string;
  currency: CurrencyCode;
  debitMinor: bigint;
  creditMinor: bigint;
}

export interface JournalValidation {
  valid: boolean;
  errors: string[];
  totals: Partial<Record<CurrencyCode, { debit: bigint; credit: bigint }>>;
}

/** Validate a journal independently for each currency; currencies are never netted against each other. */
export function validateJournal(lines: readonly JournalLineInput[]): JournalValidation {
  const errors: string[] = [];
  const totals: JournalValidation['totals'] = {};

  if (lines.length < 2) errors.push('A journal entry needs at least two lines.');

  for (const [index, line] of lines.entries()) {
    if (!line.accountId.trim()) errors.push(`Line ${index + 1} has no account.`);
    if (line.debitMinor < 0n || line.creditMinor < 0n) {
      errors.push(`Line ${index + 1} cannot contain a negative debit or credit.`);
    }
    if (line.debitMinor > 0n && line.creditMinor > 0n) {
      errors.push(`Line ${index + 1} cannot have both debit and credit.`);
    }
    const bucket = totals[line.currency] ?? { debit: 0n, credit: 0n };
    bucket.debit += line.debitMinor;
    bucket.credit += line.creditMinor;
    totals[line.currency] = bucket;
  }

  for (const [currency, total] of Object.entries(totals)) {
    if (total.debit !== total.credit) errors.push(`Journal is unbalanced in ${currency}.`);
    if (total.debit === 0n || total.credit === 0n) errors.push(`Journal has no value in ${currency}.`);
  }

  return { valid: errors.length === 0, errors, totals };
}

export type TransactionKind =
  | 'income' | 'expense' | 'transfer' | 'cash_withdrawal' | 'cash_deposit'
  | 'card_purchase' | 'card_payment' | 'loan_given' | 'loan_received'
  | 'receivable_repayment' | 'payable_repayment' | 'company_expense'
  | 'bank_fee' | 'refund';

export interface PostingIntent {
  kind: TransactionKind;
  amountMinor: bigint;
  currency: CurrencyCode;
  sourceAccountId?: string;
  destinationAccountId?: string;
  categoryAccountId?: string;
  counterpartyAccountId?: string;
}

export function validatePostingIntent(intent: PostingIntent): string[] {
  const errors: string[] = [];
  if (intent.amountMinor <= 0n) errors.push('Transaction amount must be greater than zero.');

  const requiresSource = ['transfer', 'cash_withdrawal', 'cash_deposit', 'card_payment', 'receivable_repayment', 'payable_repayment', 'company_expense'].includes(intent.kind);
  const requiresDestination = ['transfer', 'cash_withdrawal', 'cash_deposit', 'loan_given', 'loan_received', 'card_purchase', 'card_payment', 'receivable_repayment', 'payable_repayment', 'company_expense'].includes(intent.kind);
  const requiresCounterparty = ['loan_given', 'loan_received', 'receivable_repayment', 'payable_repayment', 'company_expense'].includes(intent.kind);

  if (requiresSource && !intent.sourceAccountId) errors.push('A source account is required.');
  if (requiresDestination && !intent.destinationAccountId) errors.push('A destination account is required.');
  if (requiresCounterparty && !intent.counterpartyAccountId) errors.push('A counterparty is required.');
  if (intent.sourceAccountId && intent.destinationAccountId && intent.sourceAccountId === intent.destinationAccountId) {
    errors.push('Source and destination accounts must be different.');
  }
  return errors;
}
