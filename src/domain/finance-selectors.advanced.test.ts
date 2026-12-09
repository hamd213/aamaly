import { describe, it, expect } from 'vitest';
import {
  computeSalaryMonthKpis,
  computeSalaryVarianceReport,
  computePropertyFinancials,
  allocateKfhCardPayment,
  reverseCreditCardMove,
  salaryMonthForDueDate,
  computeAccountBalances,
  computeAccountReconciliation,
  buildFinancialContextForAI,
  computeCurrencyTotals,
  sumMoneyValues,
  computeSmartGoalPlans,
  isBankImportedMoneyMovement,
  isDirectBankImportedRow,
  isPersonalIncomeOrExpense,
  isOrphanedGoalPlanRow,
  removeDuplicateCardPlannerRows,
  removeOrphanedGoalPlanRows,
  getUpcomingPropertyCharges,
  buildSyncedCardFeeCommitments,
  isCardFeeRecord,
  resolveInstallmentOwnerShare,
  computeInstallmentOwnerAmounts,
  type FinanceRecord,
  type CreditCardMoveLite,
} from './finance-selectors';

describe('removeDuplicateCardPlannerRows', () => {
  it('removes duplicated card ledger entries but preserves card repayment plans, fees, and unrelated obligations', () => {
    const rows: FinanceRecord[] = [
      { id: 'legacy-card-copy', title: 'فيزا وربة', amount: '567.667', currency: 'KWD', date: '2026-11-01', sourceCardId: 'warba', related: 'credit-card-obligation:warba:legacy' },
      { id: 'plan-row', title: 'قسط سداد فيزا', amount: '100.000', currency: 'KWD', date: '2026-12-01', sourceCardId: 'warba', scheduleId: 'card-repayment-plan:warba:1', related: 'credit-card-obligation:warba:card-repayment-plan:2026-12' },
      { id: 'legacy-plan', title: 'قسط بيت التمويل', amount: '100.000', currency: 'KWD', date: '2026-12-01', related: 'credit-card-obligation:kfh:plan1' },
      { id: 'card-fee:warba:2026-12', title: 'رسوم بطاقة', amount: '25.000', currency: 'KWD', date: '2026-12-01', related: 'credit-card-obligation:warba:fees' },
      { id: 'rent', title: 'إيجار', amount: '220.000', currency: 'KWD', date: '2026-11-01', related: '' },
    ];
    expect(removeDuplicateCardPlannerRows(rows).map(row => row.id)).toEqual([
      'plan-row', 'legacy-plan', 'card-fee:warba:2026-12', 'rent',
    ]);
  });
});

describe('removeOrphanedGoalPlanRows', () => {
  it('removes orphaned goal-savings rows (by sourceGoalId, goal-plan prefix, or legacy title) while keeping active goals and manual savings', () => {
    const goals: FinanceRecord[] = [
      { id: 'goal-active', title: 'صندوق الطوارئ', amount: '2000', currency: 'KWD', date: '2026-11-01', status: 'active' },
    ];
    const rows: FinanceRecord[] = [
      { id: 'goal-plan-deleted-1', sourceGoalId: 'deleted-1', title: 'ادخار هدف: سيارة جديدة', category: 'ادخار', amount: '150', currency: 'KWD', date: '2026-11-01' },
      { id: 'goal-plan-deleted-2', title: 'ادخار هدف: رحلة', category: 'ادخار', amount: '80', currency: 'KWD', date: '2026-11-01' },
      { id: 'legacy-orphan-row', title: 'ادخار هدف: تشطيب شقة الاندلس', category: 'ادخار', amount: '250', currency: 'KWD', date: '2026-11-01' },
      { id: 'goal-plan-goal-active', sourceGoalId: 'goal-active', title: 'ادخار هدف: صندوق الطوارئ', category: 'ادخار', amount: '120', currency: 'KWD', date: '2026-11-01' },
      { id: 'manual-saving', title: 'ادخار شهري للطوارئ', category: 'ادخار', amount: '100', currency: 'KWD', date: '2026-11-01' },
      { id: 'rent-row', title: 'إيجار السكن', category: 'سكن', amount: '220', currency: 'KWD', date: '2026-11-01' },
    ];

    expect(isOrphanedGoalPlanRow(rows[0], goals)).toBe(true);
    expect(isOrphanedGoalPlanRow(rows[1], goals)).toBe(true);
    expect(isOrphanedGoalPlanRow(rows[2], goals)).toBe(true);
    expect(isOrphanedGoalPlanRow(rows[3], goals)).toBe(false);
    expect(isOrphanedGoalPlanRow(rows[4], goals)).toBe(false);
    expect(removeOrphanedGoalPlanRows(rows, goals).map(row => row.id)).toEqual([
      'goal-plan-goal-active',
      'manual-saving',
      'rent-row',
    ]);
  });
});

describe('bank-imported money movement helpers', () => {
  it('identifies SMS and PDF bank-imported movements so they do not leak into Commitments, and distinguishes direct imports from matched manual rows', () => {
    const smsImported: FinanceRecord = {
      id: 'sms-1', title: 'Al Mulla', amount: '15.000', currency: 'KWD', date: '2026-11-28',
      kind: 'expense', bankSmsFingerprint: 'warba-abc', bankSmsImported: true, details: 'خصم 15.000 KD xx010 Al Mulla',
    };
    const legacySmsImported: FinanceRecord = {
      id: 'sms-legacy', title: 'جمعية', amount: '22.500', currency: 'KWD', date: '2026-11-28',
      kind: 'expense', bankSmsFingerprint: 'warba-legacy', details: 'خصم حساب xx010 مبلغ 22.500 KD جمعية الرصيد 100 KD',
    };
    const pdfImported: FinanceRecord = {
      id: 'pdf-1', title: 'Wamd', amount: '50.000', currency: 'KWD', date: '2026-11-28',
      kind: 'expense', bankStatementFingerprint: 'warba-pdf|2026-11-28', details: 'Imported from Warba bank statement PDF',
    };
    const matchedManual: FinanceRecord = {
      id: 'manual-matched', title: 'صيانة', amount: '30.000', currency: 'KWD', date: '2026-11-28',
      kind: 'expense', bankSmsFingerprint: 'warba-def', details: 'فاتورة سباكة',
    };
    const plainManual: FinanceRecord = {
      id: 'manual-plain', title: 'إيجار', amount: '220.000', currency: 'KWD', date: '2026-11-28',
      kind: 'expense', details: 'إيجار شهري',
    };

    expect(isBankImportedMoneyMovement(smsImported)).toBe(true);
    expect(isBankImportedMoneyMovement(legacySmsImported)).toBe(true);
    expect(isBankImportedMoneyMovement(pdfImported)).toBe(true);
    expect(isBankImportedMoneyMovement(matchedManual)).toBe(true);
    expect(isBankImportedMoneyMovement(plainManual)).toBe(false);

    expect(isDirectBankImportedRow(smsImported)).toBe(true);
    expect(isDirectBankImportedRow(legacySmsImported)).toBe(true);
    expect(isDirectBankImportedRow(pdfImported)).toBe(true);
    expect(isDirectBankImportedRow(matchedManual)).toBe(false);
    expect(isDirectBankImportedRow(plainManual)).toBe(false);
  });
});

describe('selected financial regression coverage', () => {
  it('sums signed decimal money values without floating-point drift', () => {
    expect(sumMoneyValues(['0.100', '0.200', '-0.100'])).toBe(0.2);
  });

  it('sums currency totals without floating-point drift', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-a', title: 'Bank A', kind: 'bank', amount: '0.100', openingBalance: '0.100', currency: 'KWD', date: '2026-11-01' },
      { id: 'bank-b', title: 'Bank B', kind: 'cash', amount: '0.200', openingBalance: '0.200', currency: 'KWD', date: '2026-11-01' },
    ];
    expect(computeCurrencyTotals(rows).KWD).toBe(0.3);
  });

  it('calculates account balances in exact thousandths without floating-point drift', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-decimal', title: 'Decimal bank', kind: 'bank', amount: '0.100', openingBalance: '0.100', currency: 'KWD', date: '2026-11-01' },
      { id: 'income-decimal', title: 'Decimal income', kind: 'income', amount: '0.200', currency: 'KWD', date: '2026-11-02', accountId: 'bank-decimal' },
    ];
    expect(computeAccountBalances(rows)['bank-decimal']).toBe(0.3);
  });

  it('reconciles linked movements and cross-currency transfers while exposing unlinked and incomplete entries', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-kwd', title: 'KWD account', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-11-01' },
      { id: 'bank-egp', title: 'EGP account', kind: 'bank', amount: '200.000', openingBalance: '200.000', currency: 'EGP', date: '2026-11-01' },
      { id: 'salary', title: 'Salary', kind: 'income', amount: '25.000', currency: 'KWD', date: '2026-11-02', accountId: 'bank-kwd', status: 'completed' },
      { id: 'custody-out', title: 'Custody payment', kind: 'person_ledger', amount: '10.000', currency: 'KWD', date: '2026-11-03', accountId: 'bank-kwd', movementDirection: 'out', status: 'completed' },
      { id: 'transfer', title: 'KWD to EGP', kind: 'transfer', amount: '20.000', currency: 'KWD', toCurrency: 'EGP', convertedAmount: '9.000', fromAccountId: 'bank-kwd', toAccountId: 'bank-egp', date: '2026-11-04', status: 'completed' },
      { id: 'unlinked-company', title: 'Unlinked company funds', kind: 'company_funds', amount: '5.000', currency: 'KWD', date: '2026-11-05', accountId: 'missing-account', movementDirection: 'out', status: 'completed' },
      { id: 'incomplete-transfer', title: 'Incomplete FX transfer', kind: 'transfer', amount: '7.000', currency: 'KWD', toCurrency: 'EGP', fromAccountId: 'bank-kwd', toAccountId: 'bank-egp', date: '2026-11-06', status: 'completed' },
    ];

    const result = computeAccountReconciliation(rows);
    const kwd = result.accountReconciliation.find(row => row.currency === 'KWD')!;
    const egp = result.accountReconciliation.find(row => row.currency === 'EGP')!;

    expect(kwd.expected).toBeCloseTo(95, 3);
    expect(kwd.ending).toBeCloseTo(95, 3);
    expect(kwd.difference).toBe(0);
    expect(egp.expected).toBeCloseTo(209, 3);
    expect(egp.ending).toBeCloseTo(209, 3);
    expect(egp.difference).toBe(0);
    expect(result.unlinkedMoneyTotals.KWD.expense).toBeCloseTo(5, 3);
    expect(result.incompleteTransferCount).toBe(1);
  });

  it('does not post either side of an incomplete cross-currency transfer', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-kwd', title: 'KWD account', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-11-01' },
      { id: 'bank-egp', title: 'EGP account', kind: 'bank', amount: '1000.000', openingBalance: '1000.000', currency: 'EGP', date: '2026-11-01' },
      { id: 'incomplete-transfer', title: 'Incomplete transfer', kind: 'transfer', amount: '10.000', currency: 'KWD', toCurrency: 'EGP', fromAccountId: 'bank-kwd', toAccountId: 'bank-egp', date: '2026-11-02' },
    ];

    const balances = computeAccountBalances(rows);
    expect(balances['bank-kwd']).toBe(100);
    expect(balances['bank-egp']).toBe(1000);
  });

  it('excludes pending income, expenses, and transfers from posted account balances', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-one', title: 'Bank one', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-11-01' },
      { id: 'bank-two', title: 'Bank two', kind: 'bank', amount: '200.000', openingBalance: '200.000', currency: 'KWD', date: '2026-11-01' },
      { id: 'pending-expense', title: 'Pending expense', kind: 'expense', amount: '50.000', currency: 'KWD', date: '2026-11-02', accountId: 'bank-one', status: 'pending' },
      { id: 'pending-transfer', title: 'Pending transfer', kind: 'transfer', amount: '10.000', currency: 'KWD', date: '2026-11-03', fromAccountId: 'bank-one', toAccountId: 'bank-two', status: 'pending' },
      { id: 'posted-income', title: 'Posted income', kind: 'income', amount: '5.000', currency: 'KWD', date: '2026-11-04', accountId: 'bank-one', status: 'completed' },
    ];

    const balances = computeAccountBalances(rows);
    expect(balances['bank-one']).toBe(105);
    expect(balances['bank-two']).toBe(200);
  });

  it('posts cross-currency transfers using the source and received amounts in their own currencies', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-kwd', title: 'KWD account', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-11-01' },
      { id: 'bank-egp', title: 'EGP account', kind: 'bank', amount: '1000.000', openingBalance: '1000.000', currency: 'EGP', date: '2026-11-01' },
      {
        id: 'transfer-kwd-egp',
        title: 'KWD to EGP transfer',
        kind: 'transfer',
        amount: '10.000',
        currency: 'KWD',
        convertedAmount: '450.000',
        toCurrency: 'EGP',
        fromAccountId: 'bank-kwd',
        toAccountId: 'bank-egp',
        date: '2026-11-02',
      },
    ];

    const balances = computeAccountBalances(rows);
    expect(balances['bank-kwd']).toBe(90);
    expect(balances['bank-egp']).toBe(1450);
  });

  it('labels pending money movements as unposted in AI context', () => {
    const context = buildFinancialContextForAI({
      money: [
        { id: 'bank-1', title: 'Bank', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-11-01' },
        { id: 'pending-expense', title: 'Pending rent', kind: 'expense', amount: '20.000', currency: 'KWD', date: '2026-10-10', status: 'pending', accountId: 'bank-1' },
      ],
    }, { cards: [], moves: [] }, 'en', '2026-11-24', 25);
    expect(context).toContain('pending - not posted');
    expect(context).toContain('2026-10-10 [OVERDUE] | Pending rent: 20.000 KWD');
    expect(context).toContain('2026-11: +0.000 / -20.000 (-20.000)');
  });

  it('shows source and received currencies for cross-currency transfers in AI context', () => {
    const context = buildFinancialContextForAI({
      money: [
        { id: 'bank-kwd', title: 'KWD account', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-11-01' },
        { id: 'bank-egp', title: 'EGP account', kind: 'bank', amount: '1000.000', openingBalance: '1000.000', currency: 'EGP', date: '2026-11-01' },
        { id: 'transfer-kwd-egp', title: 'KWD to EGP transfer', kind: 'transfer', amount: '10.000', currency: 'KWD', convertedAmount: '450.000', toCurrency: 'EGP', fromAccountId: 'bank-kwd', toAccountId: 'bank-egp', date: '2026-11-02' },
      ],
    }, { cards: [], moves: [] }, 'en', '2026-11-24', 25);

    expect(context).toContain('10.000 KWD -> 450.00 EGP');
  });

  it('maps salary cycle months consistently (due day <= 25 shifts to previous month)', () => {
    expect(salaryMonthForDueDate('2026-12-01')).toBe('2026-11');
    expect(salaryMonthForDueDate('2026-12-25')).toBe('2026-11');
    expect(salaryMonthForDueDate('2026-12-26')).toBe('2026-12');
    expect(salaryMonthForDueDate('2027-01-10')).toBe('2026-12');
    expect(salaryMonthForDueDate('2026-12-28', 28)).toBe('2026-11');
    expect(salaryMonthForDueDate('2026-12-29', 28)).toBe('2026-12');
    expect(salaryMonthForDueDate('2026-12-31', 32)).toBe('');
  });


  it('derives unpaid property fees as one-time obligations and excludes paid fees', () => {
    const propertyRows: FinanceRecord[] = [{
      id: 'property-installment-1',
      title: 'Apartment',
      amount: '500.000',
      currency: 'KWD',
      date: '2026-11-28',
      status: 'upcoming',
      scheduleId: 'property-schedule-1',
      scheduleType: 'property',
      downPayment: '100.000',
      downPaymentDate: '2026-11-28',
      downPaymentStatus: 'upcoming',
      adminFees: '50.000',
      adminFeesDate: '2026-11-28',
      adminFeesStatus: 'upcoming',
      insuranceFee: '25.000',
      insuranceDate: '2026-11-28',
      insuranceStatus: 'paid',
      maintenanceDeposit: '30.000',
      maintenanceDate: '2026-11-28',
      maintenanceDepositStatus: 'upcoming',
    }];
    const charges = getUpcomingPropertyCharges(propertyRows);
    expect(charges.map(row => row.plannerCategory)).toEqual([
      'مقدم عقار',
      'مصاريف إدارية للعقار',
      'وديعة صيانة',
    ]);

    const plans = computeSmartGoalPlans({
      money: [{ id: 'cash-1', title: 'Cash', kind: 'cash', amount: '1000.000', openingBalance: '1000.000', currency: 'KWD', date: '2026-11-01' }],
      installments: propertyRows,
      goals: [{ id: 'goal-1', title: 'Goal', amount: '1000.000', currency: 'KWD', date: '2026-11-01', status: 'active' }],
    }, { 'cash-1': 1000 }, { cards: [], moves: [] }, '2026-11-24', 0.25, 25);
    expect(plans.deployableCash.KWD).toBe(70);
  });

  it('reserves pending unposted money expenses before calculating deployable cash', () => {
    const plans = computeSmartGoalPlans({
      money: [
        { id: 'cash-pending', title: 'Cash', kind: 'cash', amount: '1000.000', openingBalance: '1000.000', currency: 'KWD', date: '2026-11-01' },
        { id: 'pending-bill', title: 'Pending utility bill', kind: 'expense', amount: '80.000', currency: 'KWD', date: '2026-10-10', status: 'pending' },
      ],
      commitments: [],
      installments: [],
      goals: [],
    }, { 'cash-pending': 1000 }, { cards: [], moves: [] }, '2026-11-24', 0.25, 25);

    expect(plans.obligations.KWD).toBe(80);
    expect(plans.upcoming3mObligations.KWD).toBe(80);
    expect(plans.deployableCash.KWD).toBe(670);
  });

  it('reserves overdue unpaid one-time commitments, installments and property charges in current deployable cash', () => {
    const plans = computeSmartGoalPlans({
      money: [{ id: 'cash-overdue', title: 'Cash', kind: 'cash', amount: '1000.000', openingBalance: '1000.000', currency: 'KWD', date: '2026-11-01' }],
      commitments: [{
        id: 'old-commitment',
        title: 'Overdue bill',
        amount: '100.000',
        currency: 'KWD',
        date: '2026-10-12',
        status: 'upcoming',
        plannerType: 'commitment',
        recurrence: 'once',
      }],
      installments: [
        {
          id: 'old-installment',
          title: 'Overdue installment',
          amount: '50.000',
          currency: 'KWD',
          date: '2026-10-15',
          status: 'upcoming',
          scheduleType: 'other',
        },
        {
          id: 'old-property',
          title: 'Apartment',
          amount: '500.000',
          currency: 'KWD',
          date: '2027-05-28',
          status: 'upcoming',
          scheduleId: 'old-property',
          scheduleType: 'property',
          adminFees: '30.000',
          adminFeesDate: '2026-10-20',
          adminFeesStatus: 'upcoming',
        },
      ],
      goals: [],
    }, { 'cash-overdue': 1000 }, { cards: [], moves: [] }, '2026-11-24', 0.25, 25);

    expect(plans.obligations.KWD).toBe(180);
    expect(plans.upcoming3mObligations.KWD).toBe(180);
    expect(plans.deployableCash.KWD).toBe(570);
  });

  it('counts an explicit maintenance installment once instead of duplicating its property metadata', () => {
    const propertyRows: FinanceRecord[] = [
      {
        id: 'maintenance-row',
        title: 'Maintenance deposit',
        amount: '30.000',
        currency: 'KWD',
        date: '2026-11-28',
        status: 'upcoming',
        scheduleId: 'property-schedule',
        scheduleType: 'property',
        rowType: 'maintenance',
      },
      {
        id: 'regular-row',
        title: 'Apartment installment',
        amount: '500.000',
        currency: 'KWD',
        date: '2027-05-28',
        status: 'upcoming',
        scheduleId: 'property-schedule',
        scheduleType: 'property',
        rowType: 'regular',
        adminFees: '10.000',
        adminFeesDate: '2026-11-28',
        adminFeesStatus: 'upcoming',
        maintenanceDeposit: '30.000',
        maintenanceDate: '2026-11-28',
        maintenanceDepositStatus: 'upcoming',
      },
    ];

    const charges = getUpcomingPropertyCharges(propertyRows);
    expect(charges.map(row => row.plannerCategory)).toEqual(['مصاريف إدارية للعقار']);

    const plans = computeSmartGoalPlans({
      money: [{ id: 'cash-1', title: 'Cash', kind: 'cash', amount: '1000.000', openingBalance: '1000.000', currency: 'KWD', date: '2026-11-01' }],
      installments: propertyRows,
      goals: [],
    }, { 'cash-1': 1000 }, { cards: [], moves: [] }, '2026-11-24', 0.25, 25);

    // 250 reserve + 10 admin fees + 30 explicit maintenance installment.
    expect(plans.deployableCash.KWD).toBe(710);
  });

  it('prevents double counting of received salary and paid commitments in Salary KPIs', () => {
    // Bank balance ALREADY reflects received 1000 KWD salary and paid 200 KWD rent -> openingBalance = 1800 KWD
    const items: FinanceRecord[] = [
      { id: 's1', title: 'راتب أساسي', plannerType: 'income', amount: '1000', actualAmount: '1000', currency: 'KWD', date: '2026-11-28', status: 'received', accountId: 'bank-1' },
      { id: 's2', title: 'مكافأة متوقعة', plannerType: 'income', amount: '200', currency: 'KWD', date: '2026-11-29', status: 'expected' },
      { id: 'c1', title: 'إيجار مدفوع', plannerType: 'commitment', amount: '200', actualAmount: '200', currency: 'KWD', date: '2026-11-01', status: 'paid', accountId: 'bank-1' },
      { id: 'c2', title: 'قسط قادم', plannerType: 'commitment', amount: '350', currency: 'KWD', date: '2026-11-15', status: 'expected' },
    ];

    const kpis = computeSalaryMonthKpis(1800, items, 'KWD');
    // Total expected available = 1800 (current bank) + 200 (unreceived bonus) = 2000 (NOT 1800 + 1200!)
    expect(kpis.totalExpectedAvailable).toBeCloseTo(2000, 3);
    // Expected remaining = 2000 - 350 = 1650 (NOT double deducting paid rent!)
    expect(kpis.expectedRemaining).toBeCloseTo(1650, 3);
    // Actual remaining = 1800 (NOT 1800 + 1000 - 200 = 2600!)
    expect(kpis.actualRemaining).toBeCloseTo(1800, 3);
    expect(kpis.receivedIncome).toBeCloseTo(1000, 3);
    expect(kpis.paidCommitments).toBeCloseTo(200, 3);
  });


  it('allocates KFH credit card payments chronologically and atomically reverses ledger & commitments on delete', () => {
    const commitments: FinanceRecord[] = [
      { id: 'kfh-2', title: 'بيت التمويل - أصل 2/3', amount: '100.000', currency: 'KWD', date: '2026-12-15', status: 'active', related: 'credit-card-obligation:kfh-credit:plan1' },
      { id: 'kfh-1', title: 'بيت التمويل - أصل 1/3', amount: '100.000', currency: 'KWD', date: '2026-11-15', status: 'active', related: 'credit-card-obligation:kfh-credit:plan1' },
      { id: 'other-1', title: 'إيجار', amount: '300.000', currency: 'KWD', date: '2026-11-01', status: 'active', related: '' },
    ];

    const { nextCommitments, allocations } = allocateKfhCardPayment(
      commitments,
      'credit-card-obligation:kfh-credit:',
      140,
      '2026-11-10',
      'bank-1'
    );

    // kfh-1 (earlier date 2026-11-15) must be paid first, then 40 applied to kfh-2 leaving 60.000
    const row1 = nextCommitments.find(r => r.id === 'kfh-1')!;
    const row2 = nextCommitments.find(r => r.id === 'kfh-2')!;
    expect(row1.status).toBe('paid');
    expect(row2.status).toBe('active');
    expect(row2.amount).toBe('60.000');
    expect(allocations).toHaveLength(2);

    const moves: CreditCardMoveLite[] = [
      { id: 'cc-pay-1', cardId: 'kfh-credit', kind: 'payment', amount: 140, date: '2026-11-10', accountId: 'bank-1', kfhAllocations: allocations },
    ];
    const workspace: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'bank-1', title: 'بيتك', kind: 'bank', openingBalance: '500', amount: '500', currency: 'KWD', date: '2026-01-01' },
        { id: 'card-payment-cc-pay-1', sourceCardMoveId: 'cc-pay-1', sourceCardId: 'kfh-credit', title: 'سداد بيت التمويل', kind: 'expense', amount: '140.000', currency: 'KWD', date: '2026-11-10', accountId: 'bank-1' },
      ],
      commitments: nextCommitments,
    };

    // Before reversal: bank balance is 500 - 140 = 360
    expect(computeAccountBalances(workspace.money)['bank-1']).toBeCloseTo(360, 3);

    // Reverse move
    const reversed = reverseCreditCardMove(moves, workspace, 'cc-pay-1');
    expect(reversed.nextMoves).toHaveLength(0);
    expect(reversed.reversedLedger).toBe(true);
    expect(reversed.restoredCommitments).toBe(2);
    // Bank balance restored to 500
    expect(computeAccountBalances(reversed.nextWorkspaceData.money)['bank-1']).toBeCloseTo(500, 3);
    // Commitments restored to original amounts & statuses
    const restored1 = reversed.nextWorkspaceData.commitments.find(r => r.id === 'kfh-1')!;
    const restored2 = reversed.nextWorkspaceData.commitments.find(r => r.id === 'kfh-2')!;
    expect(restored1.status).toBe('active');
    expect(restored1.amount).toBe('100.000');
    expect(restored2.status).toBe('active');
    expect(restored2.amount).toBe('100.000');
  });


  it('splits partial card payments between installment principal and bank fees and restores both on reversal', () => {
    const commitments: FinanceRecord[] = [
      { id: 'kfh-split', title: 'قسط بيت التمويل', amount: '100.000', principalAmount: '90.000', feeAmount: '10.000', currency: 'KWD', date: '2026-12-01', status: 'active', related: 'credit-card-obligation:kfh-credit:plan' },
    ];
    const allocated = allocateKfhCardPayment(commitments, 'credit-card-obligation:kfh-credit:', 50, '2026-11-24', 'bank-1');
    const partial = allocated.nextCommitments[0];
    expect(partial.amount).toBe('50.000');
    expect(partial.principalAmount).toBe('45.000');
    expect(partial.feeAmount).toBe('5.000');
    const reversed = reverseCreditCardMove(
      [{ id: 'move-split', cardId: 'kfh-credit', kind: 'payment', amount: 50, date: '2026-11-24', kfhAllocations: allocated.allocations }],
      { commitments: allocated.nextCommitments, money: [] },
      'move-split'
    );
    expect(reversed.nextWorkspaceData.commitments[0].amount).toBe('100.000');
    expect(reversed.nextWorkspaceData.commitments[0].principalAmount).toBe('90.000');
    expect(reversed.nextWorkspaceData.commitments[0].feeAmount).toBe('10.000');
  });

  it('includes the down payment in property value when no area or asset valuation is available', () => {
    const summary = computePropertyFinancials(undefined, [{
      id: 'property-installment-1',
      title: 'Property installment',
      amount: '900.000',
      currency: 'KWD',
      date: '2026-11-01',
      status: 'upcoming',
      scheduleType: 'property',
      downPayment: '100.000',
      downPaymentStatus: 'paid',
    }]);

    expect(summary.propertyValue).toBe(1000);
    expect(summary.totalCost).toBe(1000);
    expect(summary.totalPaid).toBe(100);
    expect(summary.ownerLiability).toBe(900);
  });

  it('keeps explicit legacy maintenance rows separate from property installments and counts them once', () => {
    const asset: FinanceRecord = {
      id: 'property-maintenance',
      title: 'Property with maintenance row',
      amount: '1000.000',
      currency: 'KWD',
      date: '2026-11-01',
      ownershipSharePercent: '50',
      downPayment: '100.000',
      downPaymentStatus: 'paid',
      maintenanceDeposit: '100.000',
      maintenanceDepositStatus: 'upcoming',
    };
    const rows: FinanceRecord[] = [
      {
        id: 'regular-installment',
        title: 'Regular installment',
        amount: '900.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'upcoming',
        scheduleType: 'property',
      },
      {
        id: 'legacy-maintenance',
        title: 'Maintenance deposit',
        amount: '100.000',
        currency: 'KWD',
        date: '2026-11-15',
        status: 'paid',
        rowType: 'maintenance',
        scheduleType: 'property',
      },
    ];

    const summary = computePropertyFinancials(asset, rows);
    expect(summary.propertyValue).toBe(1000);
    expect(summary.installmentsTotal).toBe(900);
    expect(summary.maintenanceDeposit).toBe(100);
    expect(summary.maintenancePaid).toBe(100);
    expect(summary.totalCost).toBe(1100);
    expect(summary.totalPaid).toBe(200);
    expect(summary.totalRemaining).toBe(900);
    expect(summary.ownerLiability).toBe(450);
  });

  it('reconciles shared property ownership, maintenance deposit, down payment, and partial owner/partner payments consistently', () => {
    const asset: FinanceRecord = {
      id: 'prop-1',
      title: 'شقة الأندلس',
      amount: '1000000',
      currency: 'EGP',
      date: '2025-01-01',
      ownershipSharePercent: '50',
      area: '100',
      pricePerMeter: '10000',
      downPayment: '200000',
      downPaymentStatus: 'paid',
      maintenanceDeposit: '100000',
      maintenanceDepositStatus: 'upcoming',
    };
    const installments: FinanceRecord[] = [
      {
        id: 'inst-1',
        title: 'قسط 1',
        amount: '100000',
        currency: 'EGP',
        date: '2026-01-01',
        status: 'upcoming',
        scheduleType: 'property',
        assetId: 'prop-1',
        payments: [
          { id: 'p1', amount: '50000', payer: 'owner', date: '2026-01-01', accountId: 'acc-egp' },
          { id: 'p2', amount: '20000', payer: 'partner', date: '2026-01-02' },
        ],
      },
      {
        id: 'inst-2',
        title: 'قسط 2',
        amount: '100000',
        currency: 'EGP',
        date: '2026-06-01',
        status: 'upcoming',
        scheduleType: 'property',
        assetId: 'prop-1',
      },
    ];

    const summary = computePropertyFinancials(asset, installments);
    // Total property cost = 1,000,000 + 100,000 maintenance = 1,100,000
    expect(summary.totalCost).toBeCloseTo(1100000, 2);
    // Total paid = 200,000 DP + 70,000 partial installments = 270,000
    expect(summary.totalPaid).toBeCloseTo(270000, 2);
    expect(summary.totalRemaining).toBeCloseTo(830000, 2);
    // Owner 50% share: totalCost = 550,000; owner paid = 100,000 DP + 50,000 owner payment = 150,000
    expect(summary.ownerTotalCost).toBeCloseTo(550000, 2);
    expect(summary.ownerTotalPaid).toBeCloseTo(150000, 2);
    expect(summary.ownerLiability).toBeCloseTo(400000, 2);
  });


  it('computes smart financial goal plans with Comfortable, Balanced, and Cash-Boosted tiers', () => {
    const workspace: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'b1', title: 'بيتك', kind: 'bank', openingBalance: '2000', amount: '2000', currency: 'KWD', date: '2026-01-01' },
      ],
      salary: [
        { id: 's1', title: 'راتب', plannerType: 'income', recurrence: 'monthly', amount: '1200', currency: 'KWD', date: '2026-01-28', startDate: '2026-01-28' },
      ],
      commitments: [
        { id: 'c1', title: 'إيجار', plannerType: 'commitment', recurrence: 'monthly', amount: '400', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'due' },
      ],
      installments: [],
      goals: [
        { id: 'g1', title: 'سيارة جديدة', amount: '3000', goalSavedAmount: '600', currency: 'KWD', date: '2026-11-01', status: 'active', priority: 'essential' },
      ],
    };
    const balances = computeAccountBalances(workspace.money);
    const result = computeSmartGoalPlans(workspace, balances, { cards: [], moves: [] }, '2026-11-22');

    expect(result.surplus.KWD).toBeCloseTo(800, 3);
    // Cash = 2000, buffer = max(25% of 2000 = 500, monthly obligations = 400) = 500 -> deployable = 1500
    expect(result.deployableCash.KWD).toBeCloseTo(1500, 3);
    expect(result.plans).toHaveLength(1);
    const plan = result.plans[0];
    expect(plan.remaining).toBeCloseTo(2400, 3);
    expect(plan.options).toHaveLength(3);
    const [comfortable, balanced, boosted] = plan.options;
    expect(balanced.monthlyContribution).toBeCloseTo(800, 3);
    expect(balanced.months).toBe(3);
    expect(comfortable.monthlyContribution).toBeCloseTo(520, 3);
    expect(boosted.upfrontFromCash).toBeCloseTo(1200, 3); // capped at 50% of remaining 2400
    expect(boosted.months).toBeLessThan(balanced.months!);
  });



  it('includes an unpaid standalone property down payment when no explicit liability is recorded', () => {
    const summary = computePropertyFinancials({
      id: 'asset-down-payment',
      title: 'Property without schedule',
      amount: '1000.000',
      currency: 'KWD',
      date: '2026-01-01',
      status: 'owned',
      ownershipSharePercent: '50',
      downPayment: '200.000',
      downPaymentStatus: 'upcoming',
    }, []);

    expect(summary.totalRemaining).toBe(200);
    expect(summary.ownerLiability).toBe(100);
  });

  it('includes unpaid admin fees and insurance in shared-property liability', () => {
    const summary = computePropertyFinancials({
      id: 'asset-fees', title: 'Shared property', amount: '1000', currency: 'KWD',
      date: '2026-01-01', status: 'owned', ownershipSharePercent: '50',
      liabilityAmount: '500', adminFees: '100', adminFeesStatus: 'upcoming',
      insuranceFee: '200', insuranceStatus: 'upcoming',
    }, []);
    expect(summary.ownerLiability).toBe(400);
    expect(summary.adminFees).toBe(100);
    expect(summary.insuranceFee).toBe(200);
  });

  it('does not add already-paid property fees to the remaining liability', () => {
    const summary = computePropertyFinancials({
      id: 'asset-fees-paid', title: 'Shared property', amount: '1000', currency: 'KWD',
      date: '2026-01-01', status: 'owned', ownershipSharePercent: '50',
      liabilityAmount: '500', adminFees: '100', adminFeesStatus: 'paid',
      insuranceFee: '200', insuranceStatus: 'paid',
    }, []);
    expect(summary.ownerLiability).toBe(250);
    expect(summary.adminFeesPaid).toBe(100);
    expect(summary.insurancePaid).toBe(200);
  });

  it('computes KFH partial allocations without floating-point drift on thousandths', () => {
    const commitments: FinanceRecord[] = [
      { id: 'kfh-dec-1', title: 'KFH 1', amount: '0.300', principalAmount: '0.200', feeAmount: '0.100', currency: 'KWD', date: '2026-12-01', status: 'active', related: 'credit-card-obligation:kfh-credit:plan-dec' },
    ];
    const allocated = allocateKfhCardPayment(commitments, 'credit-card-obligation:kfh-credit:', 0.1, '2026-11-24', 'bank-1');
    expect(allocated.nextCommitments[0].amount).toBe('0.200');
  });

  it('formats AI financial context with real newlines and matches untagged property schedules by title fallback', () => {
    const context = buildFinancialContextForAI({
      wealth: [
        { id: 'asset-legacy', title: 'شقة النرجس', amount: '1000000', currency: 'EGP', date: '2025-01-01', status: 'owned', ownershipSharePercent: '100' },
      ],
      installments: [
        { id: 'inst-legacy-paid', title: 'قسط 1', related: 'شقة النرجس', amount: '800000', currency: 'EGP', date: '2026-01-01', status: 'paid', scheduleType: 'property' },
        { id: 'inst-legacy-due', title: 'قسط 2', related: 'شقة النرجس', amount: '200000', currency: 'EGP', date: '2026-12-01', status: 'upcoming', scheduleType: 'property' },
      ],
      money: [],
    }, { cards: [], moves: [] }, 'en', '2026-11-24', 25);

    expect(context).not.toContain('\\n[5A]');
    expect(context).toContain('\n[5A]');
    expect(context).toContain('Property Liabilities 200000.00 EGP | Net Assets 800000.00 EGP');
  });

  it('keeps actual paid at zero and cash-flow consistent when no budget items are checked off yet', () => {
    const items: FinanceRecord[] = [
      { id: 'sal-1', title: 'الراتب', plannerType: 'income', amount: '1290.000', currency: 'KWD', date: '2026-11-28', status: 'expected' },
      { id: 'com-1', title: 'إيجار', plannerType: 'commitment', amount: '482.073', currency: 'KWD', date: '2026-12-01', status: 'expected' },
      { id: 'com-2', title: 'التزامات شهرية', plannerType: 'commitment', amount: '1000.000', currency: 'KWD', date: '2026-12-05', status: 'expected' },
    ];

    const kpis = computeSalaryMonthKpis(361.987, items, 'KWD');
    expect(kpis.totalExpectedAvailable).toBeCloseTo(1651.987, 3);
    expect(kpis.receivedIncome).toBe(0);
    expect(kpis.paidCommitments).toBe(0);
    expect(kpis.activeCommitmentsTotal).toBeCloseTo(1482.073, 3);
    expect(kpis.expectedRemaining).toBeCloseTo(169.914, 3);
    expect(kpis.actualRemaining).toBeCloseTo(361.987, 3);
  });

  it('updates actual cash-flow accurately when income and commitments are toggled via checkmarks and handles empty actualAmount', () => {
    const items: FinanceRecord[] = [
      { id: 'sal-1', title: 'الراتب', plannerType: 'income', amount: '1290.000', actualAmount: '', currency: 'KWD', date: '2026-11-28', status: 'received' },
      { id: 'com-1', title: 'إيجار', plannerType: 'commitment', amount: '300.000', actualAmount: '300.000', currency: 'KWD', date: '2026-12-01', status: 'paid' },
      { id: 'com-2', title: 'التزامات أخرى', plannerType: 'commitment', amount: '1182.073', currency: 'KWD', date: '2026-12-05', status: 'expected' },
    ];

    const kpis = computeSalaryMonthKpis(361.987, items, 'KWD');
    expect(kpis.receivedIncome).toBeCloseTo(1290, 3);
    expect(kpis.paidCommitments).toBeCloseTo(300, 3);
    expect(kpis.expectedCommitments).toBeCloseTo(1182.073, 3);
    expect(kpis.activeCommitmentsTotal).toBeCloseTo(1482.073, 3);
    expect(kpis.totalExpectedAvailable).toBeCloseTo(1651.987, 3);
    expect(kpis.expectedRemaining).toBeCloseTo(169.914, 3);
    expect(kpis.actualRemaining).toBeCloseTo(1351.987, 3);
  });

  it('computes Planned vs. Actual Variance Report including overspending, savings, income surplus, and unplanned ledger expenses', () => {
    const items: FinanceRecord[] = [
      { id: 'sal-1', title: 'الراتب', plannerType: 'income', amount: '1290.000', actualAmount: '1340.000', currency: 'KWD', date: '2026-11-28', status: 'received' },
      { id: 'com-1', title: 'إيجار', plannerType: 'commitment', amount: '300.000', actualAmount: '300.000', currency: 'KWD', date: '2026-12-01', status: 'paid' },
      { id: 'com-2', title: 'مصاريف البيت', plannerType: 'commitment', amount: '400.000', actualAmount: '450.000', currency: 'KWD', date: '2026-12-02', status: 'paid' },
      { id: 'com-3', title: 'فواتير', plannerType: 'commitment', amount: '100.000', actualAmount: '80.000', currency: 'KWD', date: '2026-12-03', status: 'paid' },
      { id: 'com-4', title: 'قسط قادم', plannerType: 'commitment', amount: '200.000', currency: 'KWD', date: '2026-12-10', status: 'expected' },
    ];
    const unplanned: FinanceRecord[] = [
      { id: 'exp-1', title: 'صيانة طارئة', kind: 'expense', amount: '75.000', currency: 'KWD', date: '2026-11-26', status: 'completed' },
    ];

    const report = computeSalaryVarianceReport(300, items, unplanned, 'KWD');
    expect(report.plannedIncome).toBeCloseTo(1290, 3);
    expect(report.actualIncome).toBeCloseTo(1340, 3);
    expect(report.incomeVariance).toBeCloseTo(50, 3);

    expect(report.plannedCommitments).toBeCloseTo(1000, 3);
    expect(report.actualPaidCommitments).toBeCloseTo(830, 3);
    expect(report.unpaidPlannedCommitments).toBeCloseTo(200, 3);
    expect(report.unplannedLedgerExpenses).toBeCloseTo(75, 3);
    expect(report.totalActualSpending).toBeCloseTo(905, 3);
    expect(report.totalSpendingVariance).toBeCloseTo(95, 3);
    expect(report.plannedNetRemaining).toBeCloseTo(590, 3);
    expect(report.actualNetRemaining).toBeCloseTo(735, 3);
    expect(report.netVariance).toBeCloseTo(145, 3);

    expect(report.rows.find(r => r.title === 'الراتب')?.status).toBe('surplus');
    expect(report.rows.find(r => r.title === 'إيجار')?.status).toBe('matched');
    expect(report.rows.find(r => r.title === 'مصاريف البيت')?.status).toBe('overspent');
    expect(report.rows.find(r => r.title === 'فواتير')?.status).toBe('saved');
    expect(report.rows.find(r => r.title === 'قسط قادم')?.status).toBe('pending');
    expect(report.unplannedRows).toHaveLength(1);
    expect(report.unplannedRows[0].status).toBe('unplanned');
    expect(report.unplannedRows[0].variance).toBeCloseTo(-75, 3);
  });

  it('prevents Month-1 credit card fee doubling from duplicate one-time fees, stale 16.666 rows, and legacy duplicates', () => {
    const staleRows: FinanceRecord[] = [
      {
        id: 'card-fee:warba-credit:2026-11',
        title: 'مصروفات بطاقة وربة',
        amount: '16.666',
        actualAmount: '16.666',
        currency: 'KWD',
        date: '2026-11-01',
        status: 'due',
        related: 'credit-card-obligation:warba-credit:fees',
        sourceCardId: 'warba-credit',
        sourceCardFeeType: 'monthly+annual',
      },
      {
        id: 'legacy-fee-dup',
        title: 'مصروفات بطاقة وربة',
        amount: '8.333',
        currency: 'KWD',
        date: '2026-11-15',
        status: 'due',
        related: 'credit-card-obligation:warba-credit:fees',
        sourceCardId: 'warba-credit',
      },
      {
        id: 'regular-rent',
        title: 'إيجار الشقة',
        amount: '300.000',
        currency: 'KWD',
        date: '2026-11-01',
        status: 'due',
      },
    ];

    const synced = buildSyncedCardFeeCommitments(
      staleRows,
      [{
        id: 'warba-credit',
        bank: 'وربة',
        limit: 1000,
        repayment: 'capped',
        monthlyCap: 166.667,
        monthlyFee: 8.333,
        oneTimeFee: 8.33,
        oneTimeFeeDate: '2026-11-25',
        annualFee: 0,
        annualFeeMonth: 0,
        active: true,
      }],
      '2026-11'
    );

    const novFees = synced.filter(row => row.sourceCardId === 'warba-credit' && row.date.startsWith('2026-11'));
    expect(novFees).toHaveLength(1);
    expect(novFees[0].amount).toBe('8.333');
    expect(novFees[0].actualAmount).toBeUndefined();
    expect(synced.some(row => row.id === 'regular-rent')).toBe(true);
  });

  it('recognizes all credit card fee formats so Month-1 does not combine previous and next month fees', () => {
    expect(isCardFeeRecord({ id: 'card-fee:kfh:2026-11', title: 'مصروفات بطاقة بيت التمويل' })).toBe(true);
    expect(isCardFeeRecord({ id: 'plan-1:fee:0', title: 'فوائد/رسوم خطة فيزا بيت التمويل', related: 'credit-card-obligation:kfh:plan-1:fees', category: 'رسوم بطاقات ائتمانية' })).toBe(true);
    expect(isCardFeeRecord({ id: 'manual-1', title: 'مصروفات الفيزا' })).toBe(true);
    expect(isCardFeeRecord({ id: 'rent-1', title: 'إيجار الشقة', category: 'سكن' })).toBe(false);

    const plans = computeSmartGoalPlans(
      {
        money: [{ id: 'bank-1', title: 'البنك', kind: 'bank', amount: '1000.000', currency: 'KWD', date: '2026-11-01', status: 'active' }],
        commitments: [
          { id: 'card-fee:warba:2026-11', title: 'مصروفات بطاقة وربة', amount: '8.333', currency: 'KWD', date: '2026-11-01', status: 'due', plannerType: 'commitment', recurrence: 'once', sourceCardFeeType: 'monthly+annual' },
          { id: 'card-fee:warba:2026-12', title: 'مصروفات بطاقة وربة', amount: '8.333', currency: 'KWD', date: '2026-12-01', status: 'due', plannerType: 'commitment', recurrence: 'once', sourceCardFeeType: 'monthly+annual' },
        ],
        goals: [{ id: 'g-1', title: 'هدف', amount: '500.000', currency: 'KWD', date: '2026-11-01', status: 'active' }],
      },
      { 'bank-1': 1000 },
      { cards: [], moves: [] },
      '2026-11-25',
      0.25,
      25
    );
    // Only the 2026-11 card fee (8.333) should count in current-month obligations, not 2026-11 + 2026-12 (16.666)
    expect(plans.obligations.KWD).toBeCloseTo(8.333, 3);
  });

  it('scales linked installments, remaining amounts, and goal obligations by the asset ownership share (< 100%)', () => {
    const sharedAsset: FinanceRecord = {
      id: 'shared-villa',
      title: 'فيلا مشتركة',
      assetType: 'property',
      amount: '2000000',
      currency: 'EGP',
      date: '2026-01-01',
      status: 'owned',
      ownershipSharePercent: '50',
    };
    const instUnpaid: FinanceRecord = {
      id: 'shared-inst-1',
      title: 'قسط 1',
      amount: '100000',
      currency: 'EGP',
      date: '2026-11-28',
      status: 'upcoming',
      scheduleId: 'sched-shared',
      scheduleType: 'property',
      assetId: 'shared-villa',
    };
    const instOwnerPaid: FinanceRecord = {
      id: 'shared-inst-2',
      title: 'قسط 2',
      amount: '100000',
      currency: 'EGP',
      date: '2026-12-28',
      status: 'upcoming',
      scheduleId: 'sched-shared',
      scheduleType: 'property',
      assetId: 'shared-villa',
      payments: [{ id: 'p-own', amount: '50000', payer: 'owner', date: '2026-11-20' }],
    };

    const shareInfo = resolveInstallmentOwnerShare(instUnpaid, [sharedAsset]);
    expect(shareInfo.share).toBeCloseTo(0.5, 4);
    expect(shareInfo.ownershipPercent).toBe(50);

    const unpaidAmounts = computeInstallmentOwnerAmounts(instUnpaid, shareInfo.share);
    expect(unpaidAmounts.fullAmount).toBe(100000);
    expect(unpaidAmounts.ownerAmount).toBe(50000);
    expect(unpaidAmounts.ownerPaid).toBe(0);
    expect(unpaidAmounts.ownerRemaining).toBe(50000);
    expect(unpaidAmounts.isOwnerPaid).toBe(false);

    const ownerPaidAmounts = computeInstallmentOwnerAmounts(instOwnerPaid, shareInfo.share);
    expect(ownerPaidAmounts.ownerAmount).toBe(50000);
    expect(ownerPaidAmounts.ownerPaid).toBe(50000);
    expect(ownerPaidAmounts.ownerRemaining).toBe(0);
    expect(ownerPaidAmounts.isOwnerPaid).toBe(true);

    // Goal planning should only reserve the owner's 50% share (50,000 EGP) for instUnpaid, not 100,000 EGP
    const plans = computeSmartGoalPlans(
      {
        money: [{ id: 'egp-bank', title: 'بنك مصر', kind: 'bank', openingBalance: '200000', amount: '200000', currency: 'EGP', date: '2026-11-01' }],
        wealth: [sharedAsset],
        installments: [instUnpaid, instOwnerPaid],
        goals: [],
      },
      { 'egp-bank': 200000 },
      { cards: [], moves: [] },
      '2026-11-25',
      0.25,
      25
    );
    expect(plans.obligations.EGP).toBeCloseTo(50000, 2);
    expect(plans.deployableCash.EGP).toBeCloseTo(100000, 2);
  });

  it('recognizes owner-paid installments when collected tranches and payment ledger coexist', () => {
    const asset: FinanceRecord = {
      id: 'property-mixed-ledger',
      title: 'Property with mixed payment history',
      assetType: 'property',
      amount: '100',
      currency: 'EGP',
      date: '2026-01-01',
      status: 'owned',
      ownershipSharePercent: '50',
    };
    const installment: FinanceRecord = {
      id: 'mixed-paid-installment',
      title: 'Shared installment',
      amount: '100',
      currency: 'EGP',
      date: '2026-11-28',
      status: 'upcoming',
      scheduleId: 'mixed-schedule',
      scheduleType: 'property',
      assetId: asset.id,
      tranches: [
        { id: 'tranche-paid', amount: '100', date: '2026-11-28', status: 'collected' },
      ],
      // A partner payment can coexist with tranche collection records.
      payments: [{ id: 'partner-payment', amount: '50', payer: 'partner', date: '2026-11-20' }],
    };

    const ownerAmounts = computeInstallmentOwnerAmounts(installment, 0.5);
    expect(ownerAmounts.ownerAmount).toBe(50);
    expect(ownerAmounts.ownerPaid).toBe(50);
    expect(ownerAmounts.ownerRemaining).toBe(0);
    expect(ownerAmounts.isOwnerPaid).toBe(true);

    const property = computePropertyFinancials(asset, [installment]);
    expect(property.installmentsPaidTotal).toBe(100);
    expect(property.ownerPaidInstallments).toBe(50);
    expect(property.ownerLiability).toBe(0);
  });

  it('excludes zero-debt card repayment plans and uses owner remaining amounts in buildFinancialContextForAI', () => {
    const sharedAsset: FinanceRecord = {
      id: 'shared-unit',
      title: 'شقة مشتركة',
      assetType: 'property',
      amount: '1000000',
      currency: 'EGP',
      date: '2026-01-01',
      status: 'owned',
      ownershipSharePercent: '50',
    };
    const ctx = buildFinancialContextForAI(
      {
        money: [{ id: 'b1', title: 'بنك', kind: 'bank', openingBalance: '1000', amount: '1000', currency: 'KWD', date: '2026-11-01', status: 'active' }],
        wealth: [sharedAsset],
        commitments: [
          {
            id: 'card-repayment-plan:warba:1:0',
            scheduleId: 'card-repayment-plan:warba:1',
            title: 'أصل قسط فيزا وربة',
            amount: '124.996',
            currency: 'KWD',
            date: '2026-11-28',
            status: 'due',
            sourceCardId: 'warba',
            related: 'credit-card-obligation:warba:card-repayment-plan:warba:1',
          },
        ],
        installments: [
          {
            id: 'inst-shared-1',
            title: 'قسط الشقة المشتركة',
            amount: '100000',
            currency: 'EGP',
            date: '2026-11-28',
            status: 'upcoming',
            scheduleId: 'sched-unit',
            scheduleType: 'property',
            assetId: 'shared-unit',
            payments: [{ id: 'pay-1', amount: '20000', payer: 'owner', date: '2026-11-10' }],
          },
        ],
      },
      {
        cards: [{ id: 'warba', bank: 'وربة', limit: 2000, repayment: 'full', monthlyCap: 0, active: true }],
        moves: [],
      },
      'ar',
      '2026-11-25',
      25,
    );

    // Zero-debt card plan row (124.996 KWD) must be completely excluded from AI context
    expect(ctx).not.toContain('124.996');
    // Shared installment: 50% of 100,000 = 50,000, minus 20,000 already paid by owner = 30,000 EGP remaining
    expect(ctx).toContain('30000.00 EGP');
    expect(ctx).toContain('ownerRemaining=30000.00 EGP');
    expect(ctx).toContain('2026-11: +0.00 / -30000.00 (-30000.00)');
  });

  it('reproduces real 12-month KWD budget with paid recurring rent, EGP installments converted via FX, and deadline-capped goal proposal', () => {
    // Reproduces the exact user budget (تفاصيل الميزانية 2026-11..2027-10) where previously:
    // - paid recurring rent (220 KWD) was dropped -> obligations became 446.333 KWD
    // - EGP installments (105,000 EGP/mo in Nov) were isolated from KWD surplus -> fake surplus 843.667 KWD
    // - 100% of fake surplus (843.667 KWD) was proposed even though the 3,000 KWD goal by 2027-07-31 only needs 333.333 KWD/mo
    const fx = 0.005691125; // 160,000 EGP ≈ 910.580 KWD, 75,000 EGP ≈ 426.834 KWD, 30,000 EGP ≈ 170.734 KWD
    const workspace: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'bank-kw', title: 'البنك الكويتي', kind: 'bank', openingBalance: '231.493', amount: '231.493', currency: 'KWD', date: '2026-11-01', status: 'active' },
      ],
      salary: [
        { id: 'sal-main', title: 'الراتب', plannerType: 'income', recurrence: 'monthly', amount: '1290', currency: 'KWD', date: '2026-01-25', startDate: '2026-01-01', status: 'received' },
        { id: 'inc-assoc', title: 'جمعية حسام', plannerType: 'income', recurrence: 'once', amount: '160000', currency: 'EGP', date: '2027-01-25', status: 'expected' },
        // Monthly rent marked 'paid' for the latest cycle — MUST still count across all 12 months!
        { id: 'com-rent', title: 'ايجار', plannerType: 'commitment', recurrence: 'monthly', amount: '220', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'paid' },
        { id: 'com-car', title: 'قسط السياره', plannerType: 'commitment', recurrence: 'monthly', amount: '159', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'expected' },
        { id: 'com-eg', title: 'تحويل مصر', plannerType: 'commitment', recurrence: 'monthly', amount: '129', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'expected' },
        { id: 'com-home', title: 'مصاريف المنزل الكويت', plannerType: 'commitment', recurrence: 'monthly', amount: '150', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'expected' },
        { id: 'com-warba', title: 'مصروفات بطاقة بنك وربة', plannerType: 'commitment', recurrence: 'monthly', amount: '8.333', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'expected' },
        { id: 'com-kfh-fee', title: 'مصروفات بطاقة بيت التمويل', plannerType: 'commitment', recurrence: 'once', amount: '25', currency: 'KWD', date: '2027-02-01', status: 'expected', sourceCardFeeType: 'one-time' },
      ],
      installments: [
        // جمعية حسام (30,000 EGP × 3 months: Nov, Dec, Jan)
        { id: 'assoc-1', title: 'جمعية حسام', amount: '30000', currency: 'EGP', date: '2026-11-28', status: 'upcoming', scheduleType: 'association' },
        { id: 'assoc-2', title: 'جمعية حسام', amount: '30000', currency: 'EGP', date: '2026-12-28', status: 'upcoming', scheduleType: 'association' },
        { id: 'assoc-3', title: 'جمعية حسام', amount: '30000', currency: 'EGP', date: '2027-01-28', status: 'upcoming', scheduleType: 'association' },
        // قسط شقة بدر (EGP installments across 12 months)
        { id: 'badr-1', title: 'قسط شقة بدر', amount: '75000', currency: 'EGP', date: '2026-11-28', status: 'upcoming', scheduleType: 'property' },
        { id: 'badr-2', title: 'قسط شقة بدر', amount: '150000', currency: 'EGP', date: '2027-01-28', status: 'upcoming', scheduleType: 'property' },
        { id: 'badr-3', title: 'قسط شقة بدر', amount: '75000', currency: 'EGP', date: '2027-02-28', status: 'upcoming', scheduleType: 'property' },
        { id: 'badr-4', title: 'قسط شقة بدر', amount: '75000', currency: 'EGP', date: '2027-05-28', status: 'upcoming', scheduleType: 'property' },
        { id: 'badr-5', title: 'قسط شقة بدر', amount: '175000', currency: 'EGP', date: '2027-08-28', status: 'upcoming', scheduleType: 'property' },
        // قسط شقة النرجس
        { id: 'narg-1', title: 'قسط شقة النرجس', amount: '15000', currency: 'EGP', date: '2026-12-28', status: 'upcoming', scheduleType: 'property' },
        { id: 'narg-2', title: 'قسط شقة النرجس', amount: '40000', currency: 'EGP', date: '2027-03-28', status: 'upcoming', scheduleType: 'property' },
      ],
      goals: [
        {
          id: 'goal-andalus',
          title: 'تشطيب شقة الاندلس',
          amount: '3000',
          goalSavedAmount: '0',
          currency: 'KWD',
          date: '2026-11-27',
          goalDeadline: '2027-07-31',
          priority: 'essential',
          status: 'active',
        },
      ],
    };

    const result = computeSmartGoalPlans(
      workspace,
      { 'bank-kw': 231.493 },
      { cards: [], moves: [] },
      '2026-11-27',
      0.25,
      25,
      fx,
    );

    expect(result.egpConsolidatedToKwd).toBe(true);
    // 12-month avg income: (12 * 1290 + 160000 * fx) / 12 ≈ 1365.882 KWD
    expect(result.horizonIncome.KWD).toBeCloseTo(1365.882, 2);
    // 12-month avg obligations (including paid recurring rent 220 + converted EGP installments): ≈ 998.027 KWD
    expect(result.horizonObligations.KWD).toBeCloseTo(998.027, 2);
    // Real 12-month avg surplus ≈ 367.854 KWD (NOT the phantom 843.667 KWD!)
    expect(result.surplus.KWD).toBeCloseTo(367.854, 2);
    expect(result.deployableCash.KWD).toBe(0);

    expect(result.plans).toHaveLength(1);
    const plan = result.plans[0];
    expect(plan.monthsLeft).toBe(9);
    expect(plan.requiredMonthly).toBeCloseTo(333.334, 3);
    // Balanced proposal caps at requiredMonthly (333.334) instead of dumping 100% of surplus
    expect(plan.monthlyAmount).toBeCloseTo(333.334, 3);
    expect(plan.deadlineFeasible).toBe(true);
    expect(plan.shortfallMonthly).toBe(0);
    expect(plan.months).toBe(9);
    expect(plan.options[0].monthlyContribution).toBeCloseTo(216.667, 2); // comfortable (65%)
    expect(plan.options[1].monthlyContribution).toBeCloseTo(333.334, 3); // balanced (exact target pace)
    expect(plan.options[2].monthlyContribution).toBeCloseTo(367.854, 2); // accelerated (full real surplus)
    expect(plan.options[1].estimatedCompletion).toBe('2027-07');
  });

  it('redistributes leftover surplus via water-filling when one goal reaches its deadline cap and flags shortfalls honestly', () => {
    const workspace: Record<string, FinanceRecord[]> = {
      money: [],
      salary: [
        { id: 'sal', title: 'الراتب', plannerType: 'income', recurrence: 'monthly', amount: '1000', currency: 'KWD', date: '2026-01-25', startDate: '2026-01-01' },
        { id: 'rent', title: 'إيجار', plannerType: 'commitment', recurrence: 'monthly', amount: '600', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'paid' },
      ],
      goals: [
        // Needs only 100 KWD/mo (1000 / 10 months) — essential priority
        { id: 'g-small', title: 'هدف صغير', amount: '1000', currency: 'KWD', date: '2026-11-01', goalDeadline: '2027-08-31', priority: 'essential', status: 'active' },
        // Needs 350 KWD/mo (3500 / 10 months) — important priority; receives the leftover 300 KWD/mo -> 50 KWD shortfall
        { id: 'g-large', title: 'هدف كبير', amount: '3500', currency: 'KWD', date: '2026-11-01', goalDeadline: '2027-08-31', priority: 'important', status: 'active' },
      ],
    };

    const result = computeSmartGoalPlans(workspace, {}, { cards: [], moves: [] }, '2026-11-27', 0.25, 25);
    expect(result.surplus.KWD).toBeCloseTo(400, 3);
    const small = result.plans.find(p => p.goal.id === 'g-small')!;
    const large = result.plans.find(p => p.goal.id === 'g-large')!;
    expect(small.monthlyAmount).toBeCloseTo(100, 3);
    expect(small.deadlineFeasible).toBe(true);
    expect(large.monthlyAmount).toBeCloseTo(300, 3);
    expect(large.deadlineFeasible).toBe(false);
    expect(large.shortfallMonthly).toBeCloseTo(50, 3);
  });


  it('reconciles legacy KWD accounts when the currency field is missing', () => {
    const rows: FinanceRecord[] = [
      { id: 'legacy-bank', title: 'حساب قديم', kind: 'bank', openingBalance: '100.000', amount: '100.000', date: '2026-01-01', status: 'active' } as unknown as FinanceRecord,
      { id: 'legacy-income', title: 'راتب', kind: 'income', amount: '50.000', currency: 'KWD', date: '2026-11-01', status: 'completed', accountId: 'legacy-bank', accountingType: 'personal_income' },
      { id: 'legacy-expense', title: 'مشتريات', kind: 'expense', amount: '10.000', currency: 'KWD', date: '2026-11-02', status: 'completed', accountId: 'legacy-bank', accountingType: 'personal_expense' },
    ];
    expect(computeAccountBalances(rows)['legacy-bank']).toBe(140);
    const reconciliation = computeAccountReconciliation(rows);
    expect(reconciliation.accountReconciliation).toHaveLength(1);
    expect(reconciliation.accountReconciliation[0].currency).toBe('KWD');
    expect(reconciliation.accountReconciliation[0].expected).toBe(140);
    expect(reconciliation.accountReconciliation[0].ending).toBe(140);
    expect(reconciliation.accountReconciliation[0].difference).toBe(0);
    expect(reconciliation.accountReconciliation[0].accounts[0].statementDifference).toBeUndefined();
    expect(reconciliation.unlinkedMoneyTotals).toEqual({});
  });


  it('compares each account ledger against the latest imported bank statement balance', () => {
    const rows: FinanceRecord[] = [
      { id: 'stmt-bank', title: 'بنك وربة', kind: 'bank', currency: 'KWD', openingBalance: '100.000', amount: '100.000', date: '2026-01-01', status: 'active' },
      { id: 'stmt-live-income', title: 'دخل', kind: 'income', accountingType: 'personal_income', amount: '50.000', currency: 'KWD', date: '2026-11-01', status: 'completed', accountId: 'stmt-bank', accountName: 'بنك وربة' },
      { id: 'stmt-imported-expense', title: 'خصم بالكشف', kind: 'expense', accountingType: 'personal_expense', amount: '25.000', currency: 'KWD', date: '2026-11-30', status: 'completed', accountId: 'stmt-bank', accountName: 'بنك وربة', bankStatementImported: true, bankStatementBalance: 125, bankStatementId: 'batch-1', balanceEffect: 'statement_only' },
    ];
    const reconciliation = computeAccountReconciliation(rows);
    const account = reconciliation.accountReconciliation[0].accounts[0];
    expect(account.statementDate).toBe('2026-11-30');
    expect(account.statementBalance).toBe(125);
    expect(account.statementExpected).toBe(150);
    expect(account.statementDifference).toBe(25);
    expect(account.ending).toBe(150);
  });



describe('credit card reporting classification', () => {
  it('does not count a linked card repayment as a second personal expense', () => {
    expect(isPersonalIncomeOrExpense({
      kind: 'expense',
      status: 'completed',
      sourceCardId: 'visa-1',
      category: 'سداد بطاقة ائتمانية',
    })).toBe(false);
    expect(isPersonalIncomeOrExpense({
      kind: 'expense',
      status: 'completed',
      sourceCardId: 'visa-1',
      category: 'مشتريات بطاقة ائتمانية',
    })).toBe(true);
  });

  it('does not classify card-ledger entries as unlinked bank/cash movements', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank', title: 'بيت التمويل', kind: 'bank', amount: '500', openingBalance: '500', currency: 'KWD', date: '2026-01-01' },
      { id: 'card-payment', title: 'سداد بيت التمويل بواسطة أمل', kind: 'person_ledger', amount: '49.590', currency: 'KWD', date: '2026-11-29', sourceCardId: 'visa-1', movementDirection: 'in', status: 'completed' },
    ];
    expect(computeAccountReconciliation(rows).unlinkedMoneyTotals).toEqual({});
  });

  it('reconciles the bank side of a credit-card repayment without treating the card as unlinked income', () => {
    const rows: FinanceRecord[] = [
      { id: 'warba', title: 'بنك وربة', kind: 'bank', amount: '100.000', openingBalance: '100.000', currency: 'KWD', date: '2026-01-01' },
      {
        id: 'card-payment-transfer',
        title: 'تحويل إلى بيت التمويل',
        kind: 'transfer',
        amount: '4.994',
        currency: 'KWD',
        date: '2026-12-04',
        status: 'completed',
        fromAccount: 'بنك وربة',
        fromAccountId: 'warba',
        toAccount: 'بطاقة ائتمانية · بيت التمويل',
        sourceCardId: 'card-1',
      },
    ];
    const reconciliation = computeAccountReconciliation(rows);
    expect(reconciliation.unlinkedMoneyTotals).toEqual({});
    expect(reconciliation.accountReconciliation[0].accounts[0].outgoingTransfers).toBeCloseTo(4.994, 3);
    expect(reconciliation.accountReconciliation[0].ending).toBeCloseTo(95.006, 3);
  });
});

  it('links legacy company transfers to the bank account named in the movement title', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-main', title: 'بيت التمويل', kind: 'bank', amount: '500.000', openingBalance: '500.000', currency: 'KWD', date: '2026-01-01' },
      { id: 'company-transfer', title: 'تحويل من بيت التمويل إلى بلو دولفن', kind: 'company_funds', accountingType: 'company_receivable', amount: '161.304', currency: 'KWD', date: '2026-12-01', status: 'completed', movementDirection: 'out', related: 'بلو دولفن' },
    ];
    expect(computeAccountBalances(rows)['bank-main']).toBeCloseTo(338.696, 3);
    expect(computeAccountReconciliation(rows).unlinkedMoneyTotals).toEqual({});
  });

  it('does not apply card-only person settlements to the similarly named bank account', () => {
    const rows: FinanceRecord[] = [
      { id: 'bank-kfh', title: 'بيت التمويل', kind: 'bank', amount: '500.000', openingBalance: '500.000', currency: 'KWD', date: '2026-01-01' },
      { id: 'card-person-payment', title: 'سداد بيت التمويل بواسطة أمل حمدي', kind: 'person_ledger', amount: '51.000', currency: 'KWD', date: '2026-11-29', status: 'completed', sourceCardId: 'kfh-visa', movementDirection: 'in' },
    ];
    expect(computeAccountBalances(rows)['bank-kfh']).toBe(500);
    expect(computeAccountReconciliation(rows).unlinkedMoneyTotals).toEqual({});
  });

});




