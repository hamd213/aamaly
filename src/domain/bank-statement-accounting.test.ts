import { describe, expect, it } from 'vitest';
import {
  applyStatementImport,
  buildStatementReviewRows,
  computeAccountingLedgers,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  findMatchingCategory,
  findMatchingEntity,
  getBankAccountStatementRows,
  namesReferToSameEntity,
  type StatementReviewRow,
  type StatementRowClassification,
} from './bank-statement-accounting';
import {
  computeAccountBalances,
  computeMonthlyCashFlow,
  sumMoneyValues,
  type FinanceRecord,
} from './finance-selectors';
import { parseWarbaStatementPages, type WarbaStatement, type WarbaStatementTransaction } from './warba-statement';

function makeTx(
  date: string,
  description: string,
  direction: 'debit' | 'credit',
  amount: number,
  balance: number,
  fingerprint: string,
): WarbaStatementTransaction {
  return {
    date,
    description,
    direction,
    amount,
    debit: direction === 'debit' ? amount : 0,
    credit: direction === 'credit' ? amount : 0,
    balance,
    fingerprint,
  };
}

function makeStatement(params: {
  accountNumber: string;
  currency: string;
  fromDate: string;
  toDate: string;
  openingBalance: number;
  closingBalance: number;
  transactions: WarbaStatementTransaction[];
}): WarbaStatement {
  const totalDebit = params.transactions.reduce((sum, tx) => sum + tx.debit, 0);
  const totalCredit = params.transactions.reduce((sum, tx) => sum + tx.credit, 0);
  const difference = Number((params.closingBalance - (params.openingBalance + totalCredit - totalDebit)).toFixed(3));
  return {
    ...params,
    totalDebit,
    totalCredit,
    reconciled: Math.abs(difference) < 0.005,
    difference,
  };
}

function makeMandatoryTestStatement(): WarbaStatement {
  return makeStatement({
    currency: 'KWD',
    accountNumber: '000012345678',
    fromDate: '2026-11-01',
    toDate: '2026-11-30',
    openingBalance: 2000,
    closingBalance: 3050,
    transactions: [
      makeTx('2026-11-05', 'سوبرماركت الجمعية التعاونية', 'debit', 50, 1950, 'stmt-tx-1-personal-expense-50'),
      makeTx('2026-11-06', 'مكافأة استشارات شخصية', 'credit', 100, 2050, 'stmt-tx-2-personal-income-100'),
      makeTx('2026-11-08', 'إيداع أمانة من أحمد محمد', 'credit', 500, 2550, 'stmt-tx-3-custody-in-500'),
      makeTx('2026-11-10', 'رد جزء من أمانة أحمد محمد', 'debit', 200, 2350, 'stmt-tx-4-custody-out-200'),
      makeTx('2026-11-12', 'تحويل عهدة تشغيلية شركة النور', 'credit', 1000, 3350, 'stmt-tx-5-company-in-1000'),
      makeTx('2026-11-15', 'تحويل داخلي إلى بنك بيت التمويل', 'debit', 300, 3050, 'stmt-tx-6-internal-transfer-300'),
    ],
  });
}

describe('Bank Statement Accounting Engine — Mandatory Scenario & Rules', () => {
  it('passes the mandatory 6-transaction scenario with strict accounting separation and zero duplicates on re-import', () => {
    const bankA: FinanceRecord = {
      id: 'acc-bank-a',
      title: 'بنك وربة',
      kind: 'bank',
      currency: 'KWD',
      date: '2026-01-01',
      openingBalance: '2500.000',
      amount: '2500.000',
      accountNumber: '5678',
      bankName: 'وربة',
      country: 'KW',
      status: 'active',
    };
    const bankB: FinanceRecord = {
      id: 'acc-bank-b',
      title: 'بيت التمويل الكويتي',
      kind: 'bank',
      currency: 'KWD',
      date: '2026-01-01',
      openingBalance: '1000.000',
      amount: '1000.000',
      accountNumber: '9911',
      bankName: 'بيت التمويل',
      country: 'KW',
      status: 'active',
    };
    const existingExpenseBeforeImport: FinanceRecord = {
      id: 'pre-exp-1',
      title: 'وقود',
      kind: 'expense',
      accountingType: 'personal_expense',
      category: 'وقود ومواصلات',
      currency: 'KWD',
      amount: '20.000',
      date: '2026-11-02',
      status: 'completed',
      accountId: bankA.id,
      accountName: bankA.title,
    };

    const existingMoneyRows = [bankA, bankB, existingExpenseBeforeImport];
    const balancesBeforeImport = computeAccountBalances(existingMoneyRows);
    expect(balancesBeforeImport[bankA.id]).toBe(2480);
    expect(balancesBeforeImport[bankB.id]).toBe(1000);

    const statement = makeMandatoryTestStatement();

    // 1. Build review rows — unclear rows must default to 'unclassified', never auto-guessed
    const initialReviewRows = buildStatementReviewRows({
      statement,
      targetAccount: bankA,
      existingMoneyRows,
    });
    expect(initialReviewRows).toHaveLength(6);
    expect(initialReviewRows.every(r => r.matchStatus === 'new')).toBe(true);
    expect(initialReviewRows.every(r => r.classification.accountingType === 'unclassified')).toBe(true);

    // 2. User explicitly classifies all 6 rows in the review screen
    const classifiedReviewRows: StatementReviewRow[] = [
      {
        ...initialReviewRows[0],
        classification: { accountingType: 'personal_expense', category: 'مشتريات منزلية' },
      },
      {
        ...initialReviewRows[1],
        classification: { accountingType: 'personal_income', category: 'بدلات' },
      },
      {
        ...initialReviewRows[2],
        classification: { accountingType: 'custody', counterpartyName: 'أحمد محمد' },
      },
      {
        ...initialReviewRows[3],
        // Intentionally omit hamza to verify deduplication links both custody movements to the same person
        classification: { accountingType: 'custody', counterpartyName: 'احمد محمد' },
      },
      {
        ...initialReviewRows[4],
        classification: { accountingType: 'company', counterpartyName: 'شركة النور' },
      },
      {
        ...initialReviewRows[5],
        classification: { accountingType: 'internal_transfer', transferAccountId: bankB.id },
      },
    ];

    const firstImport = applyStatementImport({
      statement,
      selectedAccountId: bankA.id,
      reviewRows: classifiedReviewRows,
      existingMoneyRows,
      existingPeopleRows: [],
      expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
      incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
    });

    expect(firstImport.error).toBeUndefined();
    expect(firstImport.addedCount).toBe(6);
    expect(firstImport.skippedDuplicateCount).toBe(0);
    expect(firstImport.accountCreated).toBe(false);
    // Only 2 entities created (أحمد محمد once + شركة النور once — no duplicate person for 'احمد محمد')
    expect(firstImport.createdEntitiesCount).toBe(2);
    expect(firstImport.nextPeopleRows).toHaveLength(2);

    // Verify Rule 1.7: Existing bank account current live balance is NOT altered automatically by PDF import
    const balancesAfterImport = computeAccountBalances(firstImport.nextMoneyRows);
    expect(balancesAfterImport[bankA.id]).toBe(balancesBeforeImport[bankA.id]);
    expect(balancesAfterImport[bankB.id]).toBe(balancesBeforeImport[bankB.id]);

    // Verify all 6 imported transactions appear in Bank A's bank statement (+ 1 pre-existing = 7 total)
    const bankAStatement = getBankAccountStatementRows(firstImport.nextMoneyRows, bankA);
    expect(bankAStatement).toHaveLength(7);
    const importedInBankA = bankAStatement.filter(row => row.bankStatementImported);
    expect(importedInBankA).toHaveLength(6);

    // Verify the internal transfer also appears in Bank B's statement
    const bankBStatement = getBankAccountStatementRows(firstImport.nextMoneyRows, bankB);
    expect(bankBStatement).toHaveLength(1);
    expect(bankBStatement[0].kind).toBe('transfer');
    expect(bankBStatement[0].amount).toBe('300.000');

    // Verify accounting separation via computeAccountingLedgers & computeMonthlyCashFlow
    const ledgers = computeAccountingLedgers(firstImport.nextMoneyRows, firstImport.nextPeopleRows);
    const monthlyCashFlow = computeMonthlyCashFlow(firstImport.nextMoneyRows, '2026-11');

    // Personal expenses increased by 50 ONLY (20 pre-existing + 50 imported = 70)
    expect(ledgers.personalByCurrency.KWD.expense).toBe(70);
    expect(monthlyCashFlow.byCurrency.KWD.expense).toBe(70);

    // Personal income increased by 100 ONLY (custody 500 and company 1000 MUST NOT enter personal income)
    expect(ledgers.personalByCurrency.KWD.income).toBe(100);
    expect(monthlyCashFlow.byCurrency.KWD.income).toBe(100);
    expect(ledgers.personalByCurrency.KWD.net).toBe(30);

    // Custody ledger for أحمد محمد: received 500, returned 200, remaining owed = 300
    expect(ledgers.custodyLedgers).toHaveLength(1);
    expect(ledgers.custodyLedgers[0].counterpartyName).toBe('أحمد محمد');
    expect(ledgers.custodyLedgers[0].received).toBe(500);
    expect(ledgers.custodyLedgers[0].returnedOrSpent).toBe(200);
    expect(ledgers.custodyLedgers[0].remainingBalance).toBe(300);
    expect(ledgers.custodyLiabilityByCurrency.KWD).toBe(300);

    // Company ledger for شركة النور: inflows 1000, outflows 0, balance 1000
    expect(ledgers.companyLedgers).toHaveLength(1);
    expect(ledgers.companyLedgers[0].counterpartyName).toBe('شركة النور');
    expect(ledgers.companyLedgers[0].inflows).toBe(1000);
    expect(ledgers.companyLedgers[0].outflows).toBe(0);
    expect(ledgers.companyLedgers[0].balance).toBe(1000);
    expect(ledgers.companyHeldByCurrency.KWD).toBe(1000);

    // Non-personal cash (300 custody + 1000 company = 1300) is isolated from Personal Net Worth
    expect(ledgers.nonPersonalCashByCurrency.KWD).toBe(1300);
    const totalBankCashKwd = sumMoneyValues([balancesAfterImport[bankA.id], balancesAfterImport[bankB.id]]);
    const personalNetWorthKwd = sumMoneyValues([totalBankCashKwd, -ledgers.nonPersonalCashByCurrency.KWD]);
    expect(personalNetWorthKwd).toBe(2180); // 3480 bank cash - 1300 non-personal funds

    // 3. Re-upload the exact same PDF statement — MUST add 0 duplicates
    const secondReviewRows = buildStatementReviewRows({
      statement,
      targetAccount: bankA,
      existingMoneyRows: firstImport.nextMoneyRows,
      memory: firstImport.nextMemory,
    });
    expect(secondReviewRows.every(r => r.matchStatus === 'duplicate_imported')).toBe(true);

    const secondImport = applyStatementImport({
      statement,
      selectedAccountId: bankA.id,
      reviewRows: secondReviewRows,
      existingMoneyRows: firstImport.nextMoneyRows,
      existingPeopleRows: firstImport.nextPeopleRows,
      expenseCategories: firstImport.nextExpenseCategories,
      incomeCategories: firstImport.nextIncomeCategories,
      memory: firstImport.nextMemory,
    });
    expect(secondImport.addedCount).toBe(0);
    expect(secondImport.skippedDuplicateCount).toBe(6);
    expect(secondImport.nextMoneyRows).toHaveLength(firstImport.nextMoneyRows.length);
  });


  it('tracks person and company receivables, payables, and advances separately', () => {
    const bank: FinanceRecord = { id: 'bank-ca', title: 'بنك وربة', kind: 'bank', currency: 'KWD', date: '2026-01-01', amount: '1000.000', openingBalance: '1000.000', accountNumber: '5678', status: 'active' };
    const statement = makeStatement({
      currency: 'KWD', accountNumber: '5678', fromDate: '2026-11-01', toDate: '2026-11-30', openingBalance: 1000, closingBalance: 1360,
      transactions: [
        makeTx('2026-11-01', 'مبلغ مستحق لي عند أحمد', 'debit', 400, 600, 'ca-pr-out'),
        makeTx('2026-11-02', 'تحصيل من أحمد', 'credit', 150, 750, 'ca-pr-in'),
        makeTx('2026-11-03', 'أموال أحمد عندي', 'credit', 600, 1350, 'ca-pp-in'),
        makeTx('2026-11-04', 'رد جزء لأحمد', 'debit', 250, 1100, 'ca-pp-out'),
        makeTx('2026-11-05', 'دفعت للشركة', 'debit', 100, 1000, 'ca-cr-out'),
        makeTx('2026-11-06', 'الشركة سددت لي', 'credit', 60, 1060, 'ca-cr-in'),
        makeTx('2026-11-07', 'عهدة من الشركة', 'credit', 500, 1560, 'ca-adv-in'),
        makeTx('2026-11-08', 'رد عهدة للشركة', 'debit', 200, 1360, 'ca-adv-out'),
      ],
    });
    const initial = buildStatementReviewRows({ statement, targetAccount: bank, existingMoneyRows: [bank] });
    const classifications: StatementRowClassification[] = [
      { accountingType: 'person_receivable', counterpartyName: 'أحمد' },
      { accountingType: 'person_receivable', counterpartyName: 'أحمد' },
      { accountingType: 'person_payable', counterpartyName: 'أحمد' },
      { accountingType: 'person_payable', counterpartyName: 'أحمد' },
      { accountingType: 'company_receivable', counterpartyName: 'الشركة' },
      { accountingType: 'company_receivable', counterpartyName: 'الشركة' },
      { accountingType: 'company_advance', counterpartyName: 'الشركة' },
      { accountingType: 'company_advance', counterpartyName: 'الشركة' },
    ];
    const imported = applyStatementImport({
      statement, selectedAccountId: bank.id,
      reviewRows: initial.map((row, index) => ({ ...row, classification: classifications[index] })),
      existingMoneyRows: [bank], existingPeopleRows: [],
      expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES], incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
    });
    const ledgers = computeAccountingLedgers(imported.nextMoneyRows, imported.nextPeopleRows);
    expect(ledgers.personalByCurrency.KWD).toBeUndefined();
    expect(ledgers.personReceivablesByCurrency.KWD).toBe(250);
    expect(ledgers.personPayablesByCurrency.KWD).toBe(350);
    expect(ledgers.companyReceivablesByCurrency.KWD).toBe(40);
    expect(ledgers.companyAdvancesByCurrency.KWD).toBe(300);
    expect(ledgers.personalReceivablesByCurrency.KWD).toBe(290);
    expect(ledgers.personalPayablesByCurrency.KWD).toBe(350);
    expect(imported.nextPeopleRows).toHaveLength(2);
    expect(imported.nextMoneyRows.filter(row => row.bankStatementImported)).toHaveLength(8);
  });

  it('deduplicates similar Arabic/English person, company, and category names accurately', () => {
    expect(namesReferToSameEntity('أحمد سالم', 'احمد سالم')).toBe(true);
    expect(namesReferToSameEntity('شركة النور للتجارة', 'النور للتجاره')).toBe(true);
    expect(namesReferToSameEntity('أحمد سالم', 'محمد سالم')).toBe(false);

    const existingEntities: FinanceRecord[] = [
      { id: 'p1', title: 'أحمد سالم', amount: '', currency: 'KWD', date: '2026-01-01', entityType: 'person' },
      { id: 'c1', title: 'شركة الخليج', amount: '', currency: 'KWD', date: '2026-01-01', entityType: 'company' },
    ];
    expect(findMatchingEntity(existingEntities, 'احمد سالم', 'person')?.id).toBe('p1');
    expect(findMatchingEntity(existingEntities, 'الخليج', 'company')?.id).toBe('c1');
    expect(findMatchingCategory(['سكن', 'مواصلات'], 'السكن')).toBe('سكن');
  });

  it('uses composite matching (never amount-only) when checking manual entries', () => {
    const bankA: FinanceRecord = {
      id: 'acc-1',
      title: 'بنك وربة',
      kind: 'bank',
      currency: 'KWD',
      date: '2026-01-01',
      amount: '500.000',
      openingBalance: '500.000',
      accountNumber: '1122',
    };
    const manualDifferentDesc: FinanceRecord = {
      id: 'man-1',
      title: 'صيدلية الشفاء',
      kind: 'expense',
      currency: 'KWD',
      amount: '50.000',
      date: '2026-11-05',
      status: 'completed',
      accountId: bankA.id,
      accountName: bankA.title,
    };
    const manualSameDesc: FinanceRecord = {
      id: 'man-2',
      title: 'مطعم النخيل',
      kind: 'expense',
      currency: 'KWD',
      amount: '15.000',
      date: '2026-11-06',
      status: 'completed',
      accountId: bankA.id,
      accountName: bankA.title,
    };
    const statement = makeStatement({
      currency: 'KWD',
      accountNumber: '00001122',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      openingBalance: 500,
      closingBalance: 435,
      transactions: [
        makeTx('2026-11-05', 'سوبرماركت الجمعية', 'debit', 50, 450, 'fp-diff-desc'),
        makeTx('2026-11-06', 'مطعم النخيل فرع حولي', 'debit', 15, 435, 'fp-same-desc'),
      ],
    });

    const review = buildStatementReviewRows({
      statement,
      targetAccount: bankA,
      existingMoneyRows: [bankA, manualDifferentDesc, manualSameDesc],
    });
    // Row 0 has same amount (50) & date, but completely different description -> MUST NOT match
    expect(review[0].matchStatus).toBe('new');
    // Row 1 has same account + currency + direction + amount + date + overlapping description -> matches existing
    expect(review[1].matchStatus).toBe('matched_existing');
    expect(review[1].matchedRecordId).toBe(manualSameDesc.id);
  });

  it('creates a new bank account if missing and only fills missing metadata for an existing account without overwriting', () => {
    const stmt = makeStatement({
      currency: 'EGP',
      accountNumber: '0099887766',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      openingBalance: 10000,
      closingBalance: 12500,
      transactions: [
        makeTx('2026-11-10', 'إيداع نقدي', 'credit', 2500, 12500, 'fp-egp-1'),
      ],
    });

    // Case A: Account does not exist -> creates it with closing balance as initial balance
    const reviewNew = buildStatementReviewRows({ statement: stmt, existingMoneyRows: [] });
    const resNew = applyStatementImport({
      statement: stmt,
      reviewRows: reviewNew,
      existingMoneyRows: [],
      existingPeopleRows: [],
      expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
      incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
    });
    expect(resNew.accountCreated).toBe(true);
    const createdAcc = resNew.nextMoneyRows.find(r => r.id === resNew.accountId);
    expect(createdAcc?.currency).toBe('EGP');
    expect(createdAcc?.openingBalance).toBe('12500.00');
    expect(createdAcc?.accountNumber).toBe('7766');

    // Case B: Account exists with custom title and missing country -> keeps custom title & balance, fills missing metadata only
    const existingAcc: FinanceRecord = {
      id: 'acc-egp-existing',
      title: 'حسابي الشخصي بالمصري',
      kind: 'bank',
      currency: 'EGP',
      date: '2026-01-01',
      openingBalance: '18000.00',
      amount: '18000.00',
      accountNumber: '7766',
      status: 'active',
    };
    const reviewExisting = buildStatementReviewRows({
      statement: stmt,
      targetAccount: existingAcc,
      existingMoneyRows: [existingAcc],
    });
    const resExisting = applyStatementImport({
      statement: stmt,
      selectedAccountId: existingAcc.id,
      reviewRows: reviewExisting,
      existingMoneyRows: [existingAcc],
      existingPeopleRows: [],
      expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
      incomeCategories: [...DEFAULT_INCOME_CATEGORIES],
    });
    expect(resExisting.accountCreated).toBe(false);
    expect(resExisting.accountUpdated).toBe(true);
    const patchedAcc = resExisting.nextMoneyRows.find(r => r.id === existingAcc.id);
    expect(patchedAcc?.title).toBe('حسابي الشخصي بالمصري');
    expect(patchedAcc?.openingBalance).toBe('18000.00');
    expect(patchedAcc?.country).toBe('EG');
    expect(computeAccountBalances(resExisting.nextMoneyRows)[existingAcc.id]).toBe(18000);
  });

  it('parses 2-decimal bank statements cleanly alongside 3-decimal KWD statements', () => {
    const egpPage = [
      'Account Statement',
      'Account Number 100020003344',
      'Currency EGP',
      'Period From 01/11/2026 To 30/11/2026',
      'Opening Balance 10,000.00',
      'Closing Balance 9,500.00',
      'Total Debit 500.00',
      'Total Credit 0.00',
      '05/11/2026 POS Purchase Carrefour 500.00 - 9,500.00',
    ].join('\n');
    const parsed = parseWarbaStatementPages([egpPage]);
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.currency).toBe('EGP');
    expect(parsed.openingBalance).toBe(10000);
    expect(parsed.closingBalance).toBe(9500);
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.transactions[0].amount).toBe(500);
    expect(parsed.transactions[0].direction).toBe('debit');
  });


  it('calculates independent company balance as net inflows less outflows', () => {
    const rows: FinanceRecord[] = [
      { id: 'company-in', title: 'سلفة من بلو دولفن', amount: '400.000', currency: 'KWD', date: '2026-11-26', status: 'completed', kind: 'company_funds', accountingType: 'company_advance', movementDirection: 'in', counterpartyId: 'blue-dolphin', counterpartyName: 'بلو دولفن' },
      { id: 'company-out', title: 'تحويل إلى بلو دولفن', amount: '390.904', currency: 'KWD', date: '2026-12-01', status: 'completed', kind: 'company_funds', accountingType: 'company_receivable', movementDirection: 'out', counterpartyId: 'blue-dolphin', counterpartyName: 'بلو دولفن' },
    ];
    const ledgers = computeAccountingLedgers(rows);
    expect(ledgers.companyLedgers).toHaveLength(1);
    expect(ledgers.companyLedgers[0].inflows).toBe(400);
    expect(ledgers.companyLedgers[0].outflows).toBe(390.904);
    expect(ledgers.companyLedgers[0].balance).toBeCloseTo(9.096, 3);
    expect(ledgers.companyLedgers[0].receivableBalance).toBe(390.904);
    expect(ledgers.companyLedgers[0].advanceBalance).toBe(400);
  });

});
