import { isEgyptTransferTitle } from './installment-currency';

export interface BankAccountOption {
  id: string;
  title: string;
  currency: string;
  kind?: string;
  country?: 'EG' | 'KW';
  bankName?: string;
}

export interface TableLedgerEntry {
  id: string;
  title: string;
  amount: string;
  currency: string;
  date: string;
  status: string;
  details: string;
  related: string;
  kind: 'income' | 'expense' | 'transfer';
  category: string;
  accountId?: string;
  accountName?: string;
  fromAccountId?: string;
  fromAccount?: string;
  toAccountId?: string;
  toAccount?: string;
  toCurrency?: string;
  convertedAmount?: string;
  sourceSalaryId?: string;
  sourceSalaryMonth?: string;
  sourceEgyptItemId?: string;
  sourceEgyptMonth?: string;
  sourceHouseholdItemId?: string;
  updatedAt?: string;
}

export interface BankExpenseRemovalFilter {
  ledgerEntryId?: string;
  sourceEgyptItemId?: string;
  sourceEgyptMonth?: string;
  sourceHouseholdItemId?: string;
  /** Preserve the one ledger movement that represents the item's existing payment. */
  excludeLedgerEntryId?: string;
}

const EGYPT_BANK_HINT_RE =
  /مصر|الأهلي\s*المصري|الاهلي\s*المصري|بنك\s*مصر|\bcib\b|\bqnb\b|\bnbe\b|مصرف\s*أبو\s*ظبي\s*مصر|الاسكندرية|الإسكندرية|القاهرة|انستا\s*باي|instapay|فودافون\s*كاش|egypt/i;

export function isEgyptBankAccount(account: BankAccountOption): boolean {
  if (account.country === 'EG') return true;
  if ((account.currency || '').toUpperCase() === 'EGP') return true;
  return EGYPT_BANK_HINT_RE.test(`${account.title || ''} ${account.bankName || ''}`);
}

export function isKuwaitBankAccount(account: BankAccountOption): boolean {
  if (account.country === 'KW') return true;
  if ((account.currency || '').toUpperCase() === 'KWD') return true;
  return false;
}

/**
 * Picks the smartest default bank/cash account for a payment or transfer modal.
 */
export function pickDefaultBankAccount(
  accounts: BankAccountOption[],
  options: {
    preferredCurrency?: string;
    preferredCountry?: 'EG' | 'KW';
    preferredAccountId?: string;
    excludeAccountId?: string;
  } = {},
): BankAccountOption | null {
  const pool = accounts.filter((acc) => !options.excludeAccountId || acc.id !== options.excludeAccountId);
  if (!pool.length) return null;

  if (options.preferredAccountId) {
    const exact = pool.find((acc) => acc.id === options.preferredAccountId);
    if (exact) return exact;
  }

  const targetCur = (options.preferredCurrency || '').toUpperCase();

  if (options.preferredCountry === 'EG') {
    const egExact = pool.find((acc) => isEgyptBankAccount(acc) && (!targetCur || acc.currency.toUpperCase() === targetCur));
    if (egExact) return egExact;
    const egAny = pool.find((acc) => isEgyptBankAccount(acc));
    if (egAny) return egAny;
  }

  if (options.preferredCountry === 'KW') {
    const kwExact = pool.find((acc) => isKuwaitBankAccount(acc) && (!targetCur || acc.currency.toUpperCase() === targetCur));
    if (kwExact) return kwExact;
    const kwAny = pool.find((acc) => isKuwaitBankAccount(acc));
    if (kwAny) return kwAny;
  }

  if (targetCur) {
    const curBank = pool.find((acc) => acc.currency.toUpperCase() === targetCur && acc.kind === 'bank');
    if (curBank) return curBank;
    const curAny = pool.find((acc) => acc.currency.toUpperCase() === targetCur);
    if (curAny) return curAny;
  }

  return pool.find((acc) => acc.kind === 'bank') ?? pool[0] ?? null;
}

/**
 * Checks whether a salary planner row (or group of rows) represents the Egypt expenses / transfer item.
 */
export function isSalaryEgyptTransferRow(
  items: Array<{ id?: string; title?: string; category?: string; plannerCategory?: string }>,
  linkedEgyptSalaryIds?: string[],
): boolean {
  const linkedSet = new Set((linkedEgyptSalaryIds || []).filter(Boolean));
  return items.some((item) => {
    if (item.id && linkedSet.has(item.id)) return true;
    return isEgyptTransferTitle(item.title, item.plannerCategory || item.category);
  });
}

export function formatAmountForCurrency(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const cur = (currency || 'KWD').toUpperCase();
  if (cur === 'KWD') return safe.toFixed(3);
  if (cur === 'EGP') return String(Math.round(safe));
  return safe.toFixed(2);
}

/**
 * Builds a completed bank ledger movement (income, expense, or cross-currency transfer)
 * when a row in the Salary Planner table is confirmed as paid/received.
 */
export function buildSalaryTableLedgerEntry(params: {
  sourceSalaryId: string;
  paymentId?: string;
  month: string;
  title: string;
  category: string;
  mode: 'income' | 'expense' | 'transfer';
  amount: number;
  date: string;
  fromAccount: BankAccountOption;
  toAccount?: BankAccountOption | null;
  convertedAmount?: number | null;
  rtl: boolean;
}): TableLedgerEntry {
  const nowIso = new Date().toISOString();
  const safeAmount = Math.max(0, params.amount);

  if (params.mode === 'transfer' && params.toAccount) {
    const fromCur = (params.fromAccount.currency || 'KWD').toUpperCase();
    const toCur = (params.toAccount.currency || fromCur).toUpperCase();
    const isCrossCurrency = fromCur !== toCur;
    const destAmount = isCrossCurrency
      ? Math.max(0, Number(params.convertedAmount ?? 0))
      : safeAmount;

    return {
      id: params.paymentId ? `salary-transfer-${params.sourceSalaryId}-${params.month}-${params.paymentId}` : `salary-transfer-${params.sourceSalaryId}-${params.month}`,
      sourceSalaryId: params.sourceSalaryId,
      sourceSalaryMonth: params.month,
      title: params.title,
      amount: formatAmountForCurrency(safeAmount, fromCur),
      currency: fromCur,
      date: params.date,
      status: 'completed',
      details: params.rtl
        ? `تحويل تلقائي من ${params.fromAccount.title} إلى ${params.toAccount.title} من جدول الرواتب (${params.month}).`
        : `Automatic transfer from ${params.fromAccount.title} to ${params.toAccount.title} posted from Salary Planner (${params.month}).`,
      related: params.title,
      kind: 'transfer',
      category: params.category || (params.rtl ? 'تحويل لمصر' : 'Egypt transfer'),
      fromAccountId: params.fromAccount.id,
      fromAccount: params.fromAccount.title,
      toAccountId: params.toAccount.id,
      toAccount: params.toAccount.title,
      toCurrency: toCur,
      ...(isCrossCurrency && destAmount > 0
        ? { convertedAmount: formatAmountForCurrency(destAmount, toCur) }
        : {}),
      updatedAt: nowIso,
    };
  }

  const cur = (params.fromAccount.currency || 'KWD').toUpperCase();
  const kind: 'income' | 'expense' = params.mode === 'income' ? 'income' : 'expense';
  return {
    id: params.paymentId ? `salary-${kind}-${params.sourceSalaryId}-${params.month}-${params.paymentId}` : `salary-${kind}-${params.sourceSalaryId}-${params.month}`,
    sourceSalaryId: params.sourceSalaryId,
    sourceSalaryMonth: params.month,
    title: params.title,
    amount: formatAmountForCurrency(safeAmount, cur),
    currency: cur,
    date: params.date,
    status: 'completed',
    details:
      kind === 'income'
        ? params.rtl
          ? `إيراد تم تسجيله تلقائياً من جدول الرواتب (${params.month}).`
          : `Income posted automatically from Salary Planner (${params.month}).`
        : params.rtl
          ? `مصروف تم تسجيله تلقائياً من جدول الرواتب (${params.month}).`
          : `Expense posted automatically from Salary Planner (${params.month}).`,
    related: params.title,
    kind,
    category: params.category || (kind === 'income' ? 'راتب' : 'التزامات'),
    accountId: params.fromAccount.id,
    accountName: params.fromAccount.title,
    updatedAt: nowIso,
  };
}

/**
 * Builds a completed expense movement in the chosen Egypt (or other) bank account
 * when an item in the Egypt Expenses table is marked as paid.
 */
export function buildEgyptExpenseLedgerEntry(params: {
  itemId: string;
  paymentId?: string;
  month: string;
  title: string;
  categoryLabel: string;
  recipient?: string;
  amountEgp: number;
  debitAmountInAccountCurrency: number;
  date: string;
  account: BankAccountOption;
  rtl: boolean;
}): TableLedgerEntry {
  const cur = (params.account.currency || 'EGP').toUpperCase();
  const amountVal = cur === 'EGP' ? params.amountEgp : params.debitAmountInAccountCurrency;
  const recipientSuffix = params.recipient?.trim() ? ` · ${params.recipient.trim()}` : '';
  return {
    id: params.paymentId ? `egypt-expense-${params.itemId}-${params.month}-${params.paymentId}` : `egypt-expense-${params.itemId}-${params.month}`,
    sourceEgyptItemId: params.itemId,
    sourceEgyptMonth: params.month,
    title: params.title,
    amount: formatAmountForCurrency(amountVal, cur),
    currency: cur,
    date: params.date,
    status: 'completed',
    details: params.rtl
      ? `سداد مصروف من جدول مصر (${params.month})${recipientSuffix}`
      : `Payment posted from Egypt expenses table (${params.month})${recipientSuffix}`,
    related: params.recipient?.trim() || params.title,
    kind: 'expense',
    category: params.categoryLabel || (params.rtl ? 'مصاريف مصر' : 'Egypt expenses'),
    accountId: params.account.id,
    accountName: params.account.title,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Builds a completed expense movement in the chosen bank/cash account
 * when an item in the Household Expenses table is marked as paid.
 */
export function buildHouseholdExpenseLedgerEntry(params: {
  itemId: string;
  paymentId?: string;
  month: string;
  title: string;
  categoryLabel: string;
  merchant?: string;
  amountInAccountCurrency: number;
  date: string;
  account: BankAccountOption;
  rtl: boolean;
}): TableLedgerEntry {
  const cur = (params.account.currency || 'KWD').toUpperCase();
  const merchantSuffix = params.merchant?.trim() ? ` · ${params.merchant.trim()}` : '';
  return {
    id: params.paymentId ? `household-expense-${params.itemId}-${params.paymentId}` : `household-expense-${params.itemId}`,
    sourceHouseholdItemId: params.itemId,
    title: params.title,
    amount: formatAmountForCurrency(params.amountInAccountCurrency, cur),
    currency: cur,
    date: params.date,
    status: 'completed',
    details: params.rtl
      ? `سداد مصروف من جدول مصاريف البيت (${params.month})${merchantSuffix}`
      : `Payment posted from Household expenses table (${params.month})${merchantSuffix}`,
    related: params.merchant?.trim() || params.title,
    kind: 'expense',
    category: params.categoryLabel || (params.rtl ? 'مصاريف البيت' : 'Household expenses'),
    accountId: params.account.id,
    accountName: params.account.title,
    updatedAt: new Date().toISOString(),
  };
}
