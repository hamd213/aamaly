import { describe, it, expect } from 'vitest';
import {
  computeAccountBalances,
  computeAccountBalanceList,
  computeSmartGoalPlans,
  computeCurrencyTotals,
  computeMonthlyCashFlow,
  computeCreditCardSummary,
  buildFinancialContextForAI,
  type FinanceRecord,
  type CreditCardStore,
} from './finance-selectors';

describe('finance-selectors', () => {
  it('uses the legacy account amount as the opening balance when openingBalance is blank', () => {
    const accounts: FinanceRecord[] = [
      {
        id: 'legacy-bank',
        title: 'Legacy bank',
        kind: 'bank',
        amount: '500.250',
        openingBalance: '',
        currency: 'KWD',
        date: '2026-01-01',
      },
      {
        id: 'zero-opening-bank',
        title: 'Zero opening bank',
        kind: 'bank',
        amount: '500.250',
        openingBalance: '0',
        currency: 'KWD',
        date: '2026-01-01',
      },
    ];

    const summaries = computeAccountBalanceList(accounts);
    expect(summaries[0].opening).toBe(500.25);
    expect(summaries[0].balance).toBe(500.25);
    expect(summaries[1].opening).toBe(0);
    expect(summaries[1].balance).toBe(0);
  });

  it('computes accurate bank/cash balances with openingBalance, income, expenses, Arabic numerals, and transfers', () => {
    const moneyRows: FinanceRecord[] = [
      {
        id: 'acc-1',
        title: 'حساب بيتك',
        kind: 'bank',
        openingBalance: '1000',
        amount: '500', // openingBalance must take priority over amount
        currency: 'KWD',
        date: '2026-01-01',
      },
      {
        id: 'acc-2',
        title: 'نقدي كويتي',
        kind: 'cash',
        amount: '٢٠٠', // Arabic-Indic numerals fallback when openingBalance is omitted
        currency: 'KWD',
        date: '2026-01-01',
      },
      {
        id: 'acc-egp',
        title: 'بنك مصر',
        kind: 'bank',
        openingBalance: '10000',
        amount: '10000',
        currency: 'EGP',
        date: '2026-01-01',
      },
      {
        id: 'inc-1',
        title: 'راتب',
        kind: 'income',
        amount: '1290',
        currency: 'KWD',
        date: '2026-11-01',
        accountId: 'acc-1',
      },
      {
        id: 'exp-1',
        title: 'إيجار',
        kind: 'expense',
        amount: '350.5',
        currency: 'KWD',
        date: '2026-11-02',
        related: 'حساب بيتك', // legacy related fallback
      },
      {
        id: 'trf-1',
        title: 'سحب نقدي',
        kind: 'transfer',
        amount: '150',
        currency: 'KWD',
        date: '2026-11-03',
        fromAccountId: 'acc-1',
        toAccountId: 'acc-2',
      },
      {
        id: 'demo-row',
        title: 'تجريبي',
        kind: 'income',
        amount: '99999',
        currency: 'KWD',
        date: '2026-11-04',
        accountId: 'acc-1',
        isDemo: true,
      },
      {
        id: 'wrong-cur-exp',
        title: 'مصروف بعملة أخرى',
        kind: 'expense',
        amount: '5000',
        currency: 'EGP',
        date: '2026-11-05',
        accountId: 'acc-1', // EGP expense should not deduct from KWD account
      },
    ];

    const balances = computeAccountBalances(moneyRows);
    // acc-1: 1000 + 1290 - 350.5 - 150 = 1789.5
    expect(balances['acc-1']).toBeCloseTo(1789.5, 3);
    // acc-2: 200 + 150 = 350
    expect(balances['acc-2']).toBeCloseTo(350, 3);
    // acc-egp: 10000 untouched
    expect(balances['acc-egp']).toBeCloseTo(10000, 2);

    // Transfer must conserve total money across KWD accounts: (1000 + 200) + 1290 - 350.5 = 2139.5
    const totals = computeCurrencyTotals(moneyRows);
    expect(totals.KWD).toBeCloseTo(2139.5, 3);
    expect(totals.EGP).toBeCloseTo(10000, 2);
  });

  it('computes monthly cash flow and expense categories by currency', () => {
    const moneyRows: FinanceRecord[] = [
      { id: '1', title: 'راتب', kind: 'income', amount: '1290', currency: 'KWD', date: '2026-11-01' },
      { id: '2', title: 'سوبرماركت', kind: 'expense', amount: '120', currency: 'KWD', date: '2026-11-04', category: 'طعام' },
      { id: '3', title: 'مطعم', kind: 'expense', amount: '30', currency: 'KWD', date: '2026-11-08', category: 'طعام' },
      { id: '4', title: 'بنزين', kind: 'expense', amount: '20', currency: 'KWD', date: '2026-11-10', category: 'مواصلات' },
      { id: '5', title: 'تحويل', kind: 'transfer', amount: '100', currency: 'KWD', date: '2026-11-12' },
      { id: '6', title: 'شهر سابق', kind: 'expense', amount: '500', currency: 'KWD', date: '2026-10-15', category: 'سكن' },
    ];

    const cf = computeMonthlyCashFlow(moneyRows, '2026-11');
    expect(cf.byCurrency.KWD.income).toBeCloseTo(1290, 3);
    expect(cf.byCurrency.KWD.expense).toBeCloseTo(170, 3);
    expect(cf.byCurrency.KWD.net).toBeCloseTo(1120, 3);
    expect(cf.expenseByCategory.KWD['طعام']).toBeCloseTo(150, 3);
    expect(cf.expenseByCategory.KWD['مواصلات']).toBeCloseTo(20, 3);
    expect(cf.expenseByCategory.KWD['سكن']).toBeUndefined();
  });

  it('computes full direct credit card due after excluding active scheduled principal', () => {
    const store: CreditCardStore = {
      cards: [
        { id: 'warba', bank: 'بنك وربة', limit: 2000, repayment: 'capped', monthlyCap: 50, active: true },
        { id: 'kfh', bank: 'بيت التمويل الكويتي', limit: 400, repayment: 'full', monthlyCap: 0, active: true },
      ],
      moves: [
        { id: 'm1', cardId: 'warba', kind: 'purchase', amount: 2000, date: '2026-11-01' },
        { id: 'm2', cardId: 'kfh', kind: 'purchase', amount: 400, date: '2026-11-06' },
      ],
    };

    const summary = computeCreditCardSummary(store);
    const warba = summary.cards.find(c => c.id === 'warba')!;
    const kfh = summary.cards.find(c => c.id === 'kfh')!;

    expect(warba.outstanding).toBeCloseTo(2000, 3);
    expect(warba.available).toBeCloseTo(0, 3);
    expect(warba.due).toBeCloseTo(2000, 3);

    expect(kfh.outstanding).toBeCloseTo(400, 3);
    expect(kfh.available).toBeCloseTo(0, 3);
    expect(kfh.due).toBeCloseTo(400, 3);

    // totalOutstanding and totalDue include the two active cards only
    expect(summary.totalOutstanding).toBeCloseTo(2400, 3);
    expect(summary.totalDue).toBeCloseTo(2400, 3);
    expect(summary.totalScheduledPrincipalOutstanding).toBeCloseTo(0, 3);
    expect(summary.totalUnscheduledOutstanding).toBeCloseTo(2400, 3);

    // The repayment schedule was deleted, so no scheduled principal is deducted from either card.
    const withoutPlan = computeCreditCardSummary(store, []);
    expect(withoutPlan.totalScheduledPrincipalOutstanding).toBeCloseTo(0, 3);
    expect(withoutPlan.cards.find(c => c.id === 'kfh')!.due).toBeCloseTo(400, 3);
  });

  it('uses the full unscheduled balance for capped cards while excluding active plan principal', () => {
    const store: CreditCardStore = {
      cards: [
        { id: 'warba', bank: 'بنك وربة', limit: 1000, repayment: 'capped', monthlyCap: 50, active: true },
        { id: 'kfh', bank: 'بيت التمويل', limit: 1000, repayment: 'capped', monthlyCap: 100, active: true },
      ],
      moves: [
        { id: 'w-purchase', cardId: 'warba', kind: 'purchase', amount: 500, date: '2026-11-01' },
        { id: 'k-purchase', cardId: 'kfh', kind: 'purchase', amount: 400, date: '2026-11-01' },
      ],
    };
    const plans: FinanceRecord[] = [
      { id: 'card-repayment-plan:warba:1:0', scheduleId: 'card-repayment-plan:warba:1', title: 'أصل قسط وربة', amount: '332.333', principalAmount: '332.333', currency: 'KWD', date: '2026-12-01', status: 'due', sourceCardId: 'warba', related: 'credit-card-obligation:warba:card-repayment-plan:warba:1' },
    ];
    const summary = computeCreditCardSummary(store, plans);
    expect(summary.cards.find(card => card.id === 'warba')!.due).toBeCloseTo(167.667, 3);
    expect(summary.cards.find(card => card.id === 'kfh')!.outstanding).toBeCloseTo(400, 3);
    expect(summary.cards.find(card => card.id === 'kfh')!.due).toBeCloseTo(400, 3);
  });

  it('uses the owner share and owner-paid amounts in AI net-worth calculations', () => {
    const snapshot = buildFinancialContextForAI({
      wealth: [{
        id: 'shared-home', title: 'Shared home', amount: '1000000', currency: 'EGP', date: '2026-01-01',
        ownershipSharePercent: '50', status: 'active',
      }],
      installments: [{
        id: 'home-installment', title: 'Home installment', amount: '50000', currency: 'EGP',
        date: '2026-12-01', status: 'upcoming', scheduleType: 'property', assetId: 'shared-home',
        area: '100', pricePerMeter: '10000', maintenanceDeposit: '50000',
        downPayment: '100000', downPaymentStatus: 'paid',
        payments: [
          { id: 'owner-payment', amount: '20000', payer: 'owner', date: '2026-11-01' },
          { id: 'partner-payment', amount: '30000', payer: 'partner', date: '2026-11-02' },
        ],
      }],
    }, { cards: [], moves: [] }, 'ar');

    expect(snapshot).toContain('500000.00 EGP');
    // Owner liability: (1,000,000 + 50,000) x 50% - (100,000 x 50%) - 20,000 = 455,000.
    expect(snapshot).toContain('455000.00 EGP');
  });

  it('builds a grounded, bounded financial snapshot for the AI assistant', () => {
    const workspaceData: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'a1', title: 'بيتك', kind: 'bank', openingBalance: '2500', amount: '2500', currency: 'KWD', date: '2026-01-01' },
        { id: 'm1', title: 'راتب نوفمبر', kind: 'income', amount: '1290', currency: 'KWD', date: '2026-11-24', accountId: 'a1' },
      ],
      commitments: [
        { id: 'c1', title: 'قسط السيارة', amount: '140', currency: 'KWD', date: '2020-01-01', status: 'upcoming' },
      ],
      installments: [
        {
          id: 'i1',
          title: 'قسط شقة',
          amount: '50000',
          currency: 'EGP',
          date: '2026-12-01',
          status: 'upcoming',
          scheduleType: 'property',
          assetId: 'w1',
          area: '100',
          pricePerMeter: '10000',
          maintenanceDeposit: '50000',
          downPayment: '100000',
          downPaymentStatus: 'paid',
        },
      ],
      salary: [
        { id: 's1', title: 'الراتب الأساسي', plannerType: 'income', recurrence: 'monthly', amount: '1290', currency: 'KWD', date: '2026-11-01' },
      ],
      wealth: [
        { id: 'w1', title: 'شقة سكنية', amount: '1000000', currency: 'EGP', date: '2025-01-01', status: 'active' },
      ],
      goals: [
        { id: 'g1', title: 'صندوق طوارئ', amount: '5000', currency: 'KWD', date: '2027-01-01' },
      ],
    };

    const cardStore: CreditCardStore = {
      cards: [{ id: 'kfh', bank: 'بيت التمويل الكويتي', limit: 400, repayment: 'full', monthlyCap: 0, active: true }],
      moves: [{ id: 'cm1', cardId: 'kfh', kind: 'purchase', amount: 120, date: '2026-11-10' }],
    };

    const snapshot = buildFinancialContextForAI(workspaceData, cardStore, 'ar');
    expect(snapshot.length).toBeLessThanOrEqual(5500);
    expect(snapshot).toContain('3790.000 KWD');
    expect(snapshot).toContain('بيت التمويل الكويتي');
    expect(snapshot).toContain('قسط السيارة');
    expect(snapshot).toContain('[متأخر]');
    // Property liability: 1,000,000 + 50,000 maintenance - 100,000 paid DP = 950,000 EGP
    expect(snapshot).toContain('950000.00 EGP');
    expect(snapshot).toContain('صندوق طوارئ');
    expect(snapshot).toContain('[0] منهجية قراءة اللقطة:');
    expect(snapshot).toContain('[1ب] مطابقة الأرصدة والحركات غير المرتبطة:');
    expect(snapshot).toContain('رصيد غير مغطى بخطة سداد');
    expect(snapshot).toContain('ولا يُخصم من كل شهر في التوقع');
  });

  it('keeps the emergency reserve and upcoming obligations separate before calculating deployable cash', () => {
    const plan = computeSmartGoalPlans(
      {
        money: [{ id: 'cash-1', title: 'Bank', kind: 'bank', amount: '1000', currency: 'KWD', date: '2026-01-01' }],
        commitments: [
          { id: 'rent', title: 'Rent', amount: '300', currency: 'KWD', date: '2026-11-30', status: 'upcoming', plannerType: 'commitment', recurrence: 'once' },
          { id: 'car', title: 'Car', amount: '200', currency: 'KWD', date: '2026-12-30', status: 'upcoming', plannerType: 'commitment', recurrence: 'once' },
        ],
        goals: [],
        installments: [],
        salary: [],
      },
      { 'cash-1': 1000 },
      { cards: [], moves: [] },
      '2026-11-24',
      0.25
    );

    // KWD 250 emergency reserve + KWD 500 obligations due over the next three months.
    expect(plan.deployableCash.KWD).toBeCloseTo(250, 3);
  });

});