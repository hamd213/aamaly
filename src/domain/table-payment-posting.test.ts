import { describe, expect, it } from 'vitest';
import {
  buildEgyptExpenseLedgerEntry,
  buildHouseholdExpenseLedgerEntry,
  buildSalaryTableLedgerEntry,
  isSalaryEgyptTransferRow,
  pickDefaultBankAccount,
  type BankAccountOption,
} from './table-payment-posting';
import { computeAccountBalances, computeSalaryMonthKpis, type FinanceRecord } from './finance-selectors';

const KUWAIT_BANK: BankAccountOption = {
  id: 'acc-kw-1',
  title: 'بيت التمويل الكويتي',
  currency: 'KWD',
  kind: 'bank',
  country: 'KW',
};

const EGYPT_BANK: BankAccountOption = {
  id: 'acc-eg-1',
  title: 'البنك الأهلي المصري',
  currency: 'EGP',
  kind: 'bank',
  country: 'EG',
};

const ACCOUNTS: BankAccountOption[] = [KUWAIT_BANK, EGYPT_BANK];

describe('table-payment-posting', () => {
  it('detects Egypt transfer / Egypt expenses rows in Salary Planner without false positives', () => {
    expect(isSalaryEgyptTransferRow([{ id: 's1', title: 'مصاريف مصر', category: 'التزامات' }])).toBe(true);
    expect(isSalaryEgyptTransferRow([{ id: 's2', title: 'تحويل لمصر', category: 'أخرى' }])).toBe(true);
    expect(isSalaryEgyptTransferRow([{ id: 's3', title: 'مصروفات البيت', category: 'أسرة' }])).toBe(false);
    expect(isSalaryEgyptTransferRow([{ id: 's4', title: 'بند مخصص', category: 'أخرى' }], ['s4'])).toBe(true);
  });

  it('picks smart default bank accounts by country and currency', () => {
    expect(pickDefaultBankAccount(ACCOUNTS, { preferredCurrency: 'EGP', preferredCountry: 'EG' })?.id).toBe('acc-eg-1');
    expect(pickDefaultBankAccount(ACCOUNTS, { preferredCurrency: 'KWD', preferredCountry: 'KW' })?.id).toBe('acc-kw-1');
    expect(pickDefaultBankAccount(ACCOUNTS, { excludeAccountId: 'acc-kw-1', preferredCountry: 'EG' })?.id).toBe('acc-eg-1');
  });

  it('posts a cross-currency Kuwait -> Egypt bank transfer when Egypt expenses row is paid in Salary Planner, then deducts Egypt bank when paid in Egypt table', () => {
    const kwdAccountRecord: FinanceRecord = {
      id: 'acc-kw-1',
      title: 'بيت التمويل الكويتي',
      amount: '1000',
      openingBalance: '1000',
      currency: 'KWD',
      date: '2026-01-01',
      kind: 'bank',
      country: 'KW',
      status: 'active',
    };
    const egpAccountRecord: FinanceRecord = {
      id: 'acc-eg-1',
      title: 'البنك الأهلي المصري',
      amount: '5000',
      openingBalance: '5000',
      currency: 'EGP',
      date: '2026-01-01',
      kind: 'bank',
      country: 'EG',
      status: 'active',
    };

    // Step 1: Mark "مصاريف مصر" paid in Salary Planner -> posts transfer of 200 KWD -> 32,000 EGP
    const transferEntry = buildSalaryTableLedgerEntry({
      sourceSalaryId: 'sal-egypt-1',
      month: '2026-05',
      title: 'مصاريف مصر',
      category: 'تحويل لمصر',
      mode: 'transfer',
      amount: 200,
      date: '2026-05-01',
      fromAccount: KUWAIT_BANK,
      toAccount: EGYPT_BANK,
      convertedAmount: 32000,
      rtl: true,
    });

    expect(transferEntry.kind).toBe('transfer');
    expect(transferEntry.fromAccountId).toBe('acc-kw-1');
    expect(transferEntry.toAccountId).toBe('acc-eg-1');
    expect(transferEntry.amount).toBe('200.000');
    expect(transferEntry.convertedAmount).toBe('32000');

    const balancesAfterTransfer = computeAccountBalances([
      kwdAccountRecord,
      egpAccountRecord,
      transferEntry as unknown as FinanceRecord,
    ]);
    expect(balancesAfterTransfer['acc-kw-1']).toBe(800);
    expect(balancesAfterTransfer['acc-eg-1']).toBe(37000);

    // Verify zero double-counting in Salary Planner KPIs when occurrence carries accountId
    const kpis = computeSalaryMonthKpis(
      balancesAfterTransfer['acc-kw-1'],
      [
        {
          id: 'sal-egypt-1',
          title: 'مصاريف مصر',
          amount: '200',
          actualAmount: '200',
          currency: 'KWD',
          date: '2026-05-01',
          plannerType: 'commitment',
          status: 'paid',
          accountId: 'acc-kw-1',
        },
      ],
      'KWD',
    );
    expect(kpis.paidCommitments).toBe(200);
    expect(kpis.expectedRemaining).toBe(800);

    // Step 2: Mark an item paid inside Egypt Table -> posts EGP expense from Egypt bank
    const egyptExpense = buildEgyptExpenseLedgerEntry({
      itemId: 'eg-item-1',
      month: '2026-05',
      title: 'مصروف الأهل الشهري',
      categoryLabel: 'مصروف الأهل والأسرة',
      recipient: 'الوالدة',
      amountEgp: 10000,
      debitAmountInAccountCurrency: 10000,
      date: '2026-05-03',
      account: EGYPT_BANK,
      rtl: true,
    });

    expect(egyptExpense.kind).toBe('expense');
    expect(egyptExpense.accountId).toBe('acc-eg-1');
    expect(egyptExpense.sourceEgyptItemId).toBe('eg-item-1');
    expect(egyptExpense.amount).toBe('10000');

    const balancesAfterEgyptPayment = computeAccountBalances([
      kwdAccountRecord,
      egpAccountRecord,
      transferEntry as unknown as FinanceRecord,
      egyptExpense as unknown as FinanceRecord,
    ]);
    expect(balancesAfterEgyptPayment['acc-kw-1']).toBe(800);
    expect(balancesAfterEgyptPayment['acc-eg-1']).toBe(27000);
  });

  it('posts normal salary income/expense and household expense movements to selected bank accounts', () => {
    const incomeEntry = buildSalaryTableLedgerEntry({
      sourceSalaryId: 'sal-inc-1',
      month: '2026-05',
      title: 'الراتب الشهري',
      category: 'راتب',
      mode: 'income',
      amount: 1500,
      date: '2026-05-25',
      fromAccount: KUWAIT_BANK,
      rtl: true,
    });
    expect(incomeEntry.kind).toBe('income');
    expect(incomeEntry.accountId).toBe('acc-kw-1');
    expect(incomeEntry.amount).toBe('1500.000');

    const expenseEntry = buildSalaryTableLedgerEntry({
      sourceSalaryId: 'sal-rent-1',
      month: '2026-05',
      title: 'إيجار الشقة',
      category: 'سكن',
      mode: 'expense',
      amount: 350,
      date: '2026-05-01',
      fromAccount: KUWAIT_BANK,
      rtl: true,
    });
    expect(expenseEntry.kind).toBe('expense');
    expect(expenseEntry.accountId).toBe('acc-kw-1');
    expect(expenseEntry.amount).toBe('350.000');

    const householdEntry = buildHouseholdExpenseLedgerEntry({
      itemId: 'hh-1',
      month: '2026-05',
      title: 'مقاضي الجمعية',
      categoryLabel: 'البقالة والسوبرماركت',
      merchant: 'جمعية الجهراء',
      amountInAccountCurrency: 42.5,
      date: '2026-05-04',
      account: KUWAIT_BANK,
      rtl: true,
    });
    expect(householdEntry.kind).toBe('expense');
    expect(householdEntry.sourceHouseholdItemId).toBe('hh-1');
    expect(householdEntry.amount).toBe('42.500');
  });
});
