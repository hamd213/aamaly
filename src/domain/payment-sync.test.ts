import { describe, expect, it } from 'vitest';
import {
  computeAccountBalances,
  computeCumulativeActualCashFlow,
  computePropertyFinancials,
  computeSalaryMonthKpis,
  computeSalaryVarianceReport,
  type FinanceRecord,
} from './finance-selectors';
import {
  applyEgyptItemPayment,
  applyHouseholdExpensesToSalaryMonthItems,
  applyHouseholdItemPayment,
  applyInstallmentPayment,
  applySalaryPlannerPayment,
  buildCommitmentRecords,
  buildExternalTableCommitments,
  computeAssetPaymentSummary,
  computeCommitmentSummaryTotals,
  computeInstallmentPaymentState,
  resolveNextUnpaidCommitmentDue,
  resolveOccurrenceForDueDate,
  reverseInstallmentPayment,
  reverseSalaryPlannerPayment,
  syncPropertyChargePayment,
  type HouseholdExpenseLike,
  type WorkspacePaymentSlice,
} from './payment-sync';
import { summarizeHouseholdMonthForSalary } from './installment-currency';
import { resolveEgyptItemForMonth, type EgyptTransferItem } from './egypt-transfer';
import type { BankAccountOption } from './table-payment-posting';

const bankKwd = {
  id: 'acc-kw',
  title: 'بنك وربة',
  currency: 'KWD',
  kind: 'bank',
  country: 'KW' as const,
};

const bankEgp = {
  id: 'acc-eg',
  title: 'البنك الأهلي المصري',
  currency: 'EGP',
  kind: 'bank',
  country: 'EG' as const,
};

function makeBaseWorkspace(): WorkspacePaymentSlice<FinanceRecord> {
  return {
    money: [
      {
        id: 'acc-kw',
        title: 'بنك وربة',
        amount: '5000.000',
        openingBalance: '5000.000',
        currency: 'KWD',
        date: '2026-01-01',
        status: 'active',
        kind: 'bank',
        country: 'KW',
      },
      {
        id: 'acc-eg',
        title: 'البنك الأهلي المصري',
        amount: '200000',
        openingBalance: '200000',
        currency: 'EGP',
        date: '2026-01-01',
        status: 'active',
        kind: 'bank',
        country: 'EG',
      },
    ],
    commitments: [],
    installments: [],
    salary: [
      {
        id: 'sal-income',
        title: 'الراتب الشهري',
        amount: '1500.000',
        currency: 'KWD',
        date: '2026-11-25',
        status: 'expected',
        plannerType: 'income',
        recurrence: 'monthly',
        dueDay: 25,
      },
    ],
    wealth: [],
  };
}

describe('payment-sync Single Source of Truth', () => {
  it('locks the actual KWD debit for a foreign-currency installment payment', () => {
    const ws = makeBaseWorkspace();
    ws.installments = [{
      id: 'inst-egp-1',
      title: 'جمعية حسام',
      amount: '30000.000',
      currency: 'EGP',
      date: '2026-11-26',
      status: 'upcoming',
      scheduleType: 'association',
    }];

    const result = applyInstallmentPayment(ws, {
      installmentId: 'inst-egp-1',
      amount: 30000,
      date: '2026-11-26',
      account: { ...bankKwd, currency: 'KWD' },
      accountDebitAmount: 174,
      paymentId: 'pay-egp-174',
      salaryDay: 25,
    });

    const paid = result.nextWorkspace.installments[0];
    expect(paid.occurrences?.['2026-11']?.actualAmount).toBe('30000');
    expect(paid.occurrences?.['2026-11']?.lockedKwdAmount).toBe('174.000');
    expect(paid.occurrences?.['2026-11']?.lockedFxRate).toBeCloseTo(30000 / 174, 8);
    expect(paid.payments?.[0]?.accountCurrency).toBe('KWD');
    expect(paid.payments?.[0]?.accountDebitAmount).toBe('174.000');
    expect(result.nextWorkspace.money[0].amount).toBe('174.000');
  });

  it('1. Full installment payment syncs installment, schedule, commitments, salary occurrence, and bank balance', () => {
    const ws = makeBaseWorkspace();
    ws.installments = [
      {
        id: 'inst-1',
        scheduleId: 'sched-car',
        title: 'قسط سيارة #1',
        related: 'سيارة تويوتا',
        amount: '200.000',
        currency: 'KWD',
        date: '2026-12-05',
        status: 'upcoming',
        scheduleType: 'other',
      },
      {
        id: 'inst-2',
        scheduleId: 'sched-car',
        title: 'قسط سيارة #2',
        related: 'سيارة تويوتا',
        amount: '200.000',
        currency: 'KWD',
        date: '2027-01-05',
        status: 'upcoming',
        scheduleType: 'other',
      },
    ];

    const res = applyInstallmentPayment(ws, {
      installmentId: 'inst-1',
      amount: 200,
      date: '2026-11-30',
      account: bankKwd,
      paymentId: 'pay-full-1',
      salaryDay: 25,
    });

    const updatedInst1 = res.nextWorkspace.installments.find((r) => r.id === 'inst-1')!;
    const state1 = computeInstallmentPaymentState(updatedInst1, 1, '2026-11-30');
    expect(state1.isFullyPaid).toBe(true);
    expect(state1.ownerPaid).toBe(200);
    expect(state1.ownerRemaining).toBe(0);
    expect(state1.paymentStatus).toBe('paid');
    expect(updatedInst1.status).toBe('paid');
    // Salary cycle for 2026-12-05 (dueDay <= 25) is 2026-11
    expect(updatedInst1.occurrences?.['2026-11']?.status).toBe('paid');

    // Bank balance deducted cleanly once
    const balances = computeAccountBalances(res.nextWorkspace.money);
    expect(balances['acc-kw']).toBe(4800);

    // Periodic schedule remains visible in Commitments: #1 paid, #2 due
    const commitments = buildCommitmentRecords({
      workspace: res.nextWorkspace,
      todayIso: '2026-11-30',
    });
    const c1 = commitments.find((c) => c.sourceInstallmentId === 'inst-1')!;
    const c2 = commitments.find((c) => c.sourceInstallmentId === 'inst-2')!;
    expect(c1.status).toBe('paid');
    expect(c1.remainingAmount).toBe(0);
    expect(c2.status).toBe('due');
    expect(c2.remainingAmount).toBe(200);

    // Commitments summary totals exclude paid installment
    const totals = computeCommitmentSummaryTotals(
      commitments.map((c) => ({
        currency: c.currency,
        amount: Number(c.amount),
        remainingAmount: c.remainingAmount,
        status: c.status,
        month: c.date.slice(0, 7),
      })),
      '2026-12',
    );
    expect(totals.thisMonthByCurrency['KWD'] ?? 0).toBe(0);
    expect(totals.futureUnpaidByCurrency['KWD']).toBe(200);
  });

  it('2. Partial installment payment tracks paid + remaining across Installments, Commitments, and Salary KPIs', () => {
    const ws = makeBaseWorkspace();
    ws.installments = [
      {
        id: 'inst-part-1',
        scheduleId: 'sched-part',
        title: 'قسط جهاز #1',
        amount: '300.000',
        currency: 'KWD',
        date: '2026-12-10',
        status: 'upcoming',
      },
      {
        id: 'inst-part-2',
        scheduleId: 'sched-part',
        title: 'قسط جهاز #2',
        amount: '300.000',
        currency: 'KWD',
        date: '2027-01-10',
        status: 'upcoming',
      },
    ];

    const res = applyInstallmentPayment(ws, {
      installmentId: 'inst-part-1',
      amount: 120,
      date: '2026-11-30',
      account: bankKwd,
      paymentId: 'pay-part-a',
      salaryDay: 25,
    });

    const row = res.nextWorkspace.installments.find((r) => r.id === 'inst-part-1')!;
    const state = computeInstallmentPaymentState(row, 1, '2026-11-30');
    expect(state.isOwnerPaid).toBe(false);
    expect(state.isOwnerPartial).toBe(true);
    expect(state.ownerPaid).toBe(120);
    expect(state.ownerRemaining).toBe(180);
    expect(state.paymentStatus).toBe('partial');
    expect(row.status).toBe('partial');
    expect(row.occurrences?.['2026-11']?.status).toBe('partial');
    expect(row.occurrences?.['2026-11']?.actualAmount).toBe('120.000');

    // Commitments displays remaining amount only (180) and partial status
    const commitments = buildCommitmentRecords({
      workspace: res.nextWorkspace,
      todayIso: '2026-11-30',
    });
    const c1 = commitments.find((c) => c.sourceInstallmentId === 'inst-part-1')!;
    expect(c1.status).toBe('partial');
    expect(c1.paidAmount).toBe(120);
    expect(c1.remainingAmount).toBe(180);
    expect(c1.amount).toBe('180.000');

    // Salary KPIs split paid (120) vs remaining expected (180)
    const kpis = computeSalaryMonthKpis(
      4880,
      [
        {
          id: 'inst-part-1',
          title: 'قسط جهاز #1',
          amount: '300.000',
          actualAmount: '120.000',
          currency: 'KWD',
          date: '2026-12-10',
          status: 'partial',
          plannerType: 'commitment',
          accountId: 'acc-kw',
        },
      ],
      'KWD',
    );
    expect(kpis.paidCommitments).toBe(120);
    expect(kpis.expectedCommitments).toBe(180);

    // Paying the remaining 180 completes the installment cleanly
    const res2 = applyInstallmentPayment(res.nextWorkspace, {
      installmentId: 'inst-part-1',
      amount: 180,
      date: '2026-12-01',
      account: bankKwd,
      paymentId: 'pay-part-b',
      salaryDay: 25,
    });
    const finalRow = res2.nextWorkspace.installments.find((r) => r.id === 'inst-part-1')!;
    const finalState = computeInstallmentPaymentState(finalRow, 1, '2026-12-01');
    expect(finalState.isFullyPaid).toBe(true);
    expect(finalState.ownerPaid).toBe(300);
    expect(finalState.ownerRemaining).toBe(0);
    expect(computeAccountBalances(res2.nextWorkspace.money)['acc-kw']).toBe(4700);
  });

  it('3. Multiple installments paid in one periodic schedule keeps schedule visible with accurate paid/due rows', () => {
    let ws = makeBaseWorkspace();
    ws.installments = [1, 2, 3, 4].map((n) => ({
      id: `assoc-${n}`,
      scheduleId: 'sched-assoc',
      title: `جمعية #${n}`,
      related: 'جمعية العائلة',
      amount: '100.000',
      currency: 'KWD',
      date: `2026-${String(8 + n).padStart(2, '0')}-01`,
      status: 'upcoming',
      scheduleType: 'association',
    }));

    ws = applyInstallmentPayment(ws, { installmentId: 'assoc-1', amount: 100, date: '2026-09-01', account: bankKwd, paymentId: 'p1' }).nextWorkspace;
    ws = applyInstallmentPayment(ws, { installmentId: 'assoc-2', amount: 100, date: '2026-10-01', account: bankKwd, paymentId: 'p2' }).nextWorkspace;
    ws = applyInstallmentPayment(ws, { installmentId: 'assoc-3', amount: 40, date: '2026-11-01', account: bankKwd, paymentId: 'p3' }).nextWorkspace;

    const commitments = buildCommitmentRecords({ workspace: ws, todayIso: '2026-11-15' });
    const assocCommitments = commitments.filter((c) => c.scheduleId === 'sched-assoc');
    expect(assocCommitments).toHaveLength(4);
    expect(assocCommitments.map((c) => c.status)).toEqual(['paid', 'paid', 'partial', 'due']);
    expect(assocCommitments[2].paidAmount).toBe(40);
    expect(assocCommitments[2].remainingAmount).toBe(60);

    const totals = computeCommitmentSummaryTotals(
      assocCommitments.map((c) => ({
        currency: c.currency,
        amount: Number(c.amount),
        remainingAmount: c.remainingAmount,
        status: c.status,
        month: c.date.slice(0, 7),
      })),
      '2026-11',
    );
    expect(totals.totalUnpaidByCurrency['KWD']).toBe(160);
    expect(computeAccountBalances(ws.money)['acc-kw']).toBe(4760);
  });

  it('4. Property installment payment reflects in Wealth & Commitments, and shared property never marks whole property paid while partner owes', () => {
    const ws = makeBaseWorkspace();
    ws.wealth = [
      {
        id: 'asset-apt',
        title: 'شقة التجمع الخامس',
        amount: '100000',
        currency: 'EGP',
        date: '2026-01-01',
        status: 'owned',
        assetType: 'property',
        ownershipSharePercent: '50',
        partnerName: 'أحمد',
        downPayment: '20000',
        downPaymentStatus: 'paid',
      },
    ];
    ws.installments = [
      {
        id: 'prop-inst-1',
        scheduleId: 'sched-apt',
        assetId: 'asset-apt',
        title: 'قسط شقة #1',
        related: 'شقة التجمع الخامس',
        amount: '40000',
        currency: 'EGP',
        date: '2026-12-01',
        status: 'upcoming',
        scheduleType: 'property',
        downPayment: '20000',
        downPaymentStatus: 'paid',
      },
      {
        id: 'prop-inst-2',
        scheduleId: 'sched-apt',
        assetId: 'asset-apt',
        title: 'قسط شقة #2',
        related: 'شقة التجمع الخامس',
        amount: '40000',
        currency: 'EGP',
        date: '2027-03-01',
        status: 'upcoming',
        scheduleType: 'property',
        downPayment: '20000',
        downPaymentStatus: 'paid',
      },
    ];

    // User pays their 50% share (20,000 EGP) of BOTH installments, while partner pays nothing yet
    let next = applyInstallmentPayment(ws, {
      installmentId: 'prop-inst-1',
      amount: 20000,
      payer: 'owner',
      date: '2026-11-30',
      account: bankEgp,
      paymentId: 'apt-owner-1',
    }).nextWorkspace;
    next = applyInstallmentPayment(next, {
      installmentId: 'prop-inst-2',
      amount: 20000,
      payer: 'owner',
      date: '2026-11-30',
      account: bankEgp,
      paymentId: 'apt-owner-2',
    }).nextWorkspace;

    const inst1 = next.installments.find((r) => r.id === 'prop-inst-1')!;
    const inst1State = computeInstallmentPaymentState(inst1, 0.5, '2026-11-30');
    expect(inst1State.isOwnerPaid).toBe(true);
    expect(inst1State.ownerPaid).toBe(20000);
    expect(inst1State.ownerRemaining).toBe(0);
    expect(inst1State.partnerRemaining).toBe(20000);
    expect(inst1State.isFullyPaid).toBe(false);
    expect(inst1State.paymentStatus).toBe('owner_paid_partner_due');
    expect(inst1.status).toBe('partial'); // NOT 'paid' because partner still owes!

    // Check Wealth / Asset summary
    const assetSummary = computeAssetPaymentSummary(next.wealth[0], next.installments);
    expect(assetSummary.isShared).toBe(true);
    expect(assetSummary.ownerTotalCost).toBe(50000);
    expect(assetSummary.ownerTotalPaid).toBe(50000); // 10k down + 40k owner installments
    expect(assetSummary.ownerRemaining).toBe(0);
    expect(assetSummary.isOwnerFullyPaid).toBe(true);
    expect(assetSummary.ownerCompletionPct).toBe(100);
    // CRITICAL RULE: Whole property is NOT fully paid because partner still owes 40,000 EGP
    expect(assetSummary.totalPaid).toBe(60000); // 20k down + 40k owner installments
    expect(assetSummary.totalRemaining).toBe(40000);
    expect(assetSummary.partnerRemaining).toBe(40000);
    expect(assetSummary.totalCompletionPct).toBe(60);
    expect(assetSummary.isPropertyFullyPaid).toBe(false);

    // Check Commitments reflects owner's paid status cleanly
    const commitments = buildCommitmentRecords({ workspace: next, todayIso: '2026-11-30' });
    expect(commitments.filter((c) => c.scheduleId === 'sched-apt').every((c) => c.status === 'paid')).toBe(true);
    expect(commitments.filter((c) => c.scheduleId === 'sched-apt').every((c) => c.isOwnerPaidPartnerDue === true)).toBe(true);

    // Now partner pays their share -> whole property becomes 100% settled
    next = applyInstallmentPayment(next, {
      installmentId: 'prop-inst-1',
      amount: 20000,
      payer: 'partner',
      date: '2026-12-01',
      paymentId: 'apt-partner-1',
    }).nextWorkspace;
    next = applyInstallmentPayment(next, {
      installmentId: 'prop-inst-2',
      amount: 20000,
      payer: 'partner',
      date: '2026-12-01',
      paymentId: 'apt-partner-2',
    }).nextWorkspace;

    const settledSummary = computeAssetPaymentSummary(next.wealth[0], next.installments);
    expect(settledSummary.isPropertyFullyPaid).toBe(true);
    expect(settledSummary.totalRemaining).toBe(0);
    expect(settledSummary.partnerRemaining).toBe(0);
    expect(settledSummary.totalCompletionPct).toBe(100);
    // Owner's bank balance was NOT charged for partner's payment
    expect(computeAccountBalances(next.money)['acc-eg']).toBe(160000);
  });

  it('5. Egypt transfer marked paid syncs with bank ledger & Commitments (fixes regex bug, hides paid one-time, keeps recurring schedule)', () => {
    const items: EgyptTransferItem[] = [
      {
        id: 'egy-once',
        month: '2026-11',
        startMonth: '2026-11',
        title: 'تحويل صيانة شقة مصر',
        recipient: 'المهندس',
        category: 'maintenance',
        amountEgp: 15000,
        date: '2026-11-20',
        recurrence: 'once',
        status: 'planned',
        occurrences: {},
      },
      {
        id: 'egy-monthly',
        month: '2026-11',
        startMonth: '2026-11',
        title: 'مصروف الأهل',
        recipient: 'الوالدة',
        category: 'family',
        amountEgp: 10000,
        date: '2026-11-05',
        recurrence: 'monthly',
        status: 'planned',
        occurrences: {},
      },
    ];

    // Before payment: BOTH appear in external commitments (previously regex bug dropped ALL Egypt items!)
    const beforeExt = buildExternalTableCommitments({ egyptItems: items, householdItems: [], todayIso: '2026-11-15' });
    expect(beforeExt.map((r) => r.sourceEgyptItemId)).toEqual(['egy-once', 'egy-monthly']);

    // Pay one-time transfer AND pay November occurrence of monthly transfer
    const payOnce = applyEgyptItemPayment({
      items,
      itemId: 'egy-once',
      month: '2026-11',
      paid: true,
      paidDate: '2026-11-18',
      account: bankEgp,
    });
    const payMonthlyNov = applyEgyptItemPayment({
      items: payOnce.nextItems,
      itemId: 'egy-monthly',
      month: '2026-11',
      paid: true,
      paidDate: '2026-11-05',
      account: bankEgp,
    });

    expect(payOnce.ledgerEntry?.sourceEgyptItemId).toBe('egy-once');
    expect(payMonthlyNov.ledgerEntry?.sourceEgyptItemId).toBe('egy-monthly');

    const afterExt = buildExternalTableCommitments({
      egyptItems: payMonthlyNov.nextItems,
      householdItems: [],
      todayIso: '2026-11-15',
    });
    // One-time paid transfer MUST NOT reappear as an open commitment
    expect(afterExt.find((r) => r.sourceEgyptItemId === 'egy-once')).toBeUndefined();
    // Recurring transfer stays in periodic schedule with Nov paid and Dec due
    const recurringRow = afterExt.find((r) => r.sourceEgyptItemId === 'egy-monthly')!;
    expect(recurringRow).toBeDefined();
    expect(recurringRow.recurrence).toBe('monthly');
    expect(recurringRow.occurrences?.['2026-11']?.status).toBe('paid');
    expect(recurringRow.occurrences?.['2026-12']).toBeUndefined();
  });

  it('6. Household expense marked paid stays in Household history, never appears as open commitment, and completed money expenses never turn into commitments', () => {
    const householdItems: HouseholdExpenseLike[] = [
      { id: 'hh-1', month: '2026-11', title: 'مشتريات الجمعية', amount: 45, currency: 'KWD', date: '2026-11-10', status: 'planned' },
      { id: 'hh-2', month: '2026-11', title: 'فاتورة كهرباء البيت', amount: 25, currency: 'KWD', date: '2026-11-28', status: 'planned' },
    ];

    const paidRes = applyHouseholdItemPayment({
      items: householdItems,
      itemId: 'hh-1',
      paid: true,
      paidDate: '2026-11-10',
      account: bankKwd,
    });

    // Item remains in household history as paid
    const hh1 = paidRes.nextItems.find((i) => i.id === 'hh-1')!;
    expect(hh1.status).toBe('paid');
    expect(hh1.ledgerEntryId).toBe('household-expense-hh-1');
    expect(paidRes.ledgerEntry?.sourceHouseholdItemId).toBe('hh-1');

    // External commitments excludes paid hh-1 and keeps unpaid hh-2
    const ext = buildExternalTableCommitments({
      egyptItems: [],
      householdItems: paidRes.nextItems,
      todayIso: '2026-11-15',
    });
    expect(ext.map((r) => r.sourceHouseholdItemId)).toEqual(['hh-2']);

    // Also verify manual active/completed expenses in `money` NEVER become commitments; only `pending` does
    const ws = makeBaseWorkspace();
    ws.money.push(
      {
        id: 'exp-active',
        title: 'غداء مطعم',
        amount: '15.000',
        currency: 'KWD',
        date: '2026-11-12',
        status: 'active',
        kind: 'expense',
        accountId: 'acc-kw',
      },
      {
        id: 'exp-completed',
        title: 'بنزين سيارة',
        amount: '10.000',
        currency: 'KWD',
        date: '2026-11-13',
        status: 'completed',
        kind: 'expense',
        accountId: 'acc-kw',
      },
      {
        id: 'exp-pending',
        title: 'فاتورة مؤجلة',
        amount: '30.000',
        currency: 'KWD',
        date: '2026-11-20',
        status: 'pending',
        kind: 'expense',
      },
    );
    const commitments = buildCommitmentRecords({ workspace: ws, externalCommitments: ext, todayIso: '2026-11-15' });
    expect(commitments.find((c) => c.id === 'exp-active')).toBeUndefined();
    expect(commitments.find((c) => c.id === 'exp-completed')).toBeUndefined();
    expect(commitments.find((c) => c.id === 'exp-pending')).toBeDefined();
  });

  it('7. Salary commitment paid syncs to Commitments (even when dueDay <= 25 shifts salaryMonth) & property charge syncs to Wealth', () => {
    const ws = makeBaseWorkspace();
    ws.salary.push(
      {
        id: 'sal-once-bill',
        title: 'تجديد تأمين السيارة',
        amount: '85.000',
        currency: 'KWD',
        date: '2026-12-05', // dueDay 5 -> salaryMonth 2026-11!
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'once',
        dueDay: 5,
      },
      {
        id: 'sal-monthly-rent',
        title: 'إيجار الشقة',
        amount: '400.000',
        currency: 'KWD',
        date: '2026-11-01',
        startDate: '2026-11-01',
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'monthly',
        dueDay: 1, // Dec 1 rent is paid from Nov salary cycle (2026-11)
      },
    );
    ws.wealth = [
      {
        id: 'asset-villa',
        title: 'فيلا الساحل',
        amount: '500000',
        currency: 'EGP',
        date: '2026-01-01',
        status: 'owned',
        assetType: 'property',
        adminFees: '25000',
        adminFeesStatus: 'upcoming',
      },
    ];
    ws.installments = [
      {
        id: 'villa-inst-1',
        scheduleId: 'sched-villa',
        assetId: 'asset-villa',
        title: 'فيلا الساحل #1',
        amount: '100000',
        currency: 'EGP',
        date: '2027-01-01',
        status: 'upcoming',
        scheduleType: 'property',
        adminFees: '25000',
        adminFeesDate: '2026-12-01',
        adminFeesStatus: 'upcoming',
      },
    ];

    // Pay one-time salary commitment in Salary Planner (month = 2026-11)
    let next = applySalaryPlannerPayment(ws, {
      sourceRecord: ws.salary[1],
      month: '2026-11',
      actualAmount: 85,
      date: '2026-11-26',
      fromAccount: bankKwd,
      salaryDay: 25,
    }).nextWorkspace;

    // Pay Dec 1 rent in Salary Planner (month = 2026-11)
    next = applySalaryPlannerPayment(next, {
      sourceRecord: next.salary[2],
      month: '2026-11',
      actualAmount: 400,
      date: '2026-11-26',
      fromAccount: bankKwd,
      salaryDay: 25,
    }).nextWorkspace;

    // Pay property adminFees via Salary Planner
    next = applySalaryPlannerPayment(next, {
      sourceRecord: {
        id: 'property-charge-plan-adminFees-sched-villa',
        sourcePropertyChargeId: 'sched-villa',
        sourcePropertyChargeType: 'adminFees',
        title: 'المصاريف الإدارية · فيلا الساحل',
        amount: '25000',
        currency: 'EGP',
        date: '2026-12-01',
        plannerType: 'commitment',
      },
      month: '2026-11',
      actualAmount: 25000,
      date: '2026-11-26',
      fromAccount: bankEgp,
      salaryDay: 25,
    }).nextWorkspace;

    // One-time salary commitment stays in Salary table as paid, but is EXCLUDED from open Commitments
    const salOnce = next.salary.find((r) => r.id === 'sal-once-bill')!;
    expect(salOnce.status).toBe('paid');
    const commitments = buildCommitmentRecords({ workspace: next, salaryDay: 25, todayIso: '2026-11-30' });
    expect(commitments.find((c) => c.id === 'sal-once-bill')).toBeUndefined();

    // Recurring rent resolves Dec 1 occurrence as PAID via salary-cycle month 2026-11!
    const rentRow = commitments.find((c) => c.id === 'sal-monthly-rent')!;
    const dec1Occ = resolveOccurrenceForDueDate(rentRow, '2026-12-01', 25, '2026-11-30', next.money);
    expect(dec1Occ.isPaid).toBe(true);
    expect(dec1Occ.remainingAmount).toBe(0);
    // Jan 1 rent is still due
    const jan1Occ = resolveOccurrenceForDueDate(rentRow, '2027-01-01', 25, '2026-11-30', next.money);
    expect(jan1Occ.isPaid).toBe(false);
    expect(jan1Occ.remainingAmount).toBe(400);

    // Property adminFees synced to BOTH Installments and Wealth!
    expect(next.installments[0].adminFeesStatus).toBe('paid');
    expect(next.wealth[0].adminFeesStatus).toBe('paid');
    const villaSummary = computePropertyFinancials(next.wealth[0], next.installments);
    expect(villaSummary.adminFeesPaid).toBe(25000);
  });

  it('8. Payment states persist identically across JSON serialization / reload round-trip', () => {
    const ws = makeBaseWorkspace();
    ws.installments = [
      {
        id: 'persist-1',
        scheduleId: 'sched-persist',
        title: 'قسط مستمر #1',
        amount: '500.000',
        currency: 'KWD',
        date: '2026-12-05',
        status: 'upcoming',
      },
      {
        id: 'persist-2',
        scheduleId: 'sched-persist',
        title: 'قسط مستمر #2',
        amount: '500.000',
        currency: 'KWD',
        date: '2027-01-05',
        status: 'upcoming',
      },
    ];

    const paid = applyInstallmentPayment(ws, {
      installmentId: 'persist-1',
      amount: 200,
      date: '2026-11-30',
      account: bankKwd,
      paymentId: 'persist-pay-1',
    }).nextWorkspace;

    // Simulate localStorage save + app reload
    const serialized = JSON.stringify(paid);
    const reloaded = JSON.parse(serialized) as WorkspacePaymentSlice<FinanceRecord>;

    const beforeState = computeInstallmentPaymentState(paid.installments[0], 1, '2026-11-30');
    const afterState = computeInstallmentPaymentState(reloaded.installments[0], 1, '2026-11-30');
    expect(afterState).toEqual(beforeState);
    expect(computeAccountBalances(reloaded.money)).toEqual(computeAccountBalances(paid.money));
    expect(buildCommitmentRecords({ workspace: reloaded, todayIso: '2026-11-30' })).toEqual(
      buildCommitmentRecords({ workspace: paid, todayIso: '2026-11-30' }),
    );
  });

  it('9. Idempotency prevents duplicate payment records and duplicate ledger entries on retries/updates', () => {
    const ws = makeBaseWorkspace();
    ws.installments = [
      {
        id: 'idem-inst',
        scheduleId: 'sched-idem',
        title: 'قسط متكرر',
        amount: '150.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'upcoming',
      },
    ];

    // Apply same Salary Planner payment twice (simulating double click / refresh / variance edit)
    const first = applySalaryPlannerPayment(ws, {
      sourceRecord: {
        id: 'idem-inst',
        sourceInstallmentId: 'idem-inst',
        title: 'قسط متكرر',
        amount: '150.000',
        currency: 'KWD',
        date: '2026-12-01',
        plannerType: 'commitment',
      },
      month: '2026-11',
      actualAmount: 150,
      installmentCurrencyAmount: 150,
      date: '2026-11-28',
      fromAccount: bankKwd,
    });
    const second = applySalaryPlannerPayment(first.nextWorkspace, {
      sourceRecord: {
        id: 'idem-inst',
        sourceInstallmentId: 'idem-inst',
        title: 'قسط متكرر',
        amount: '150.000',
        currency: 'KWD',
        date: '2026-12-01',
        plannerType: 'commitment',
      },
      month: '2026-11',
      actualAmount: 150,
      installmentCurrencyAmount: 150,
      date: '2026-11-28',
      fromAccount: bankKwd,
    });

    expect(second.nextWorkspace.installments[0].payments).toHaveLength(1);
    const ledgerRows = second.nextWorkspace.money.filter((m) => m.sourceInstallmentId === 'idem-inst');
    expect(ledgerRows).toHaveLength(1);
    expect(computeAccountBalances(second.nextWorkspace.money)['acc-kw']).toBe(4850);
  });

  it('10. Undo / reversal recalculates remaining & statuses across all modules while preserving partner payments', () => {
    const ws = makeBaseWorkspace();
    ws.wealth = [
      {
        id: 'asset-co',
        title: 'شقة مشتركة',
        amount: '100000',
        currency: 'EGP',
        date: '2026-01-01',
        status: 'owned',
        assetType: 'property',
        ownershipSharePercent: '50',
        partnerName: 'كريم',
      },
    ];
    ws.installments = [
      {
        id: 'co-inst-1',
        scheduleId: 'sched-co',
        assetId: 'asset-co',
        title: 'قسط شقة مشتركة #1',
        amount: '20000',
        currency: 'EGP',
        date: '2026-12-01',
        status: 'upcoming',
        scheduleType: 'property',
      },
    ];

    // Both owner and partner pay their 10,000 EGP shares
    let next = applyInstallmentPayment(ws, {
      installmentId: 'co-inst-1',
      amount: 10000,
      payer: 'owner',
      date: '2026-11-28',
      account: bankEgp,
      paymentId: 'co-owner-p1',
    }).nextWorkspace;
    next = applyInstallmentPayment(next, {
      installmentId: 'co-inst-1',
      amount: 10000,
      payer: 'partner',
      date: '2026-11-29',
      paymentId: 'co-partner-p1',
    }).nextWorkspace;

    expect(next.installments[0].status).toBe('paid');
    expect(computeAccountBalances(next.money)['acc-eg']).toBe(190000);

    // Undo OWNER payment only -> partner payment MUST be preserved!
    const reversed = reverseInstallmentPayment(next, {
      installmentId: 'co-inst-1',
      mode: 'owner',
      salaryDay: 25,
    });

    const afterInst = reversed.nextWorkspace.installments[0];
    const afterState = computeInstallmentPaymentState(afterInst, 0.5, '2026-11-30');
    expect(afterState.ownerPaid).toBe(0);
    expect(afterState.ownerRemaining).toBe(10000);
    expect(afterState.partnerPaid).toBe(10000);
    expect(afterState.partnerRemaining).toBe(0);
    expect(afterState.isFullyPaid).toBe(false);
    expect(afterInst.status).toBe('partial');
    expect(afterInst.occurrences?.['2026-11']).toBeUndefined();
    expect(reversed.removedMoneyIds).toContain('installment-payment-ledger-co-owner-p1');
    // Bank balance restored to full 200,000 EGP
    expect(computeAccountBalances(reversed.nextWorkspace.money)['acc-eg']).toBe(200000);

    // Also test Salary Planner reversal of a commitment & property charge
    const salWs = makeBaseWorkspace();
    salWs.commitments = [
      {
        id: 'com-rev',
        title: 'اشتراك نادي',
        amount: '50.000',
        currency: 'KWD',
        date: '2026-12-05',
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'once',
      },
    ];
    const paidSal = applySalaryPlannerPayment(salWs, {
      sourceRecord: salWs.commitments[0],
      month: '2026-11',
      actualAmount: 50,
      date: '2026-11-28',
      fromAccount: bankKwd,
    });
    expect(paidSal.nextWorkspace.commitments[0].status).toBe('paid');
    expect(computeAccountBalances(paidSal.nextWorkspace.money)['acc-kw']).toBe(4950);

    const undoneSal = reverseSalaryPlannerPayment(paidSal.nextWorkspace, {
      sourceRecord: paidSal.nextWorkspace.commitments[0],
      month: '2026-11',
    });
    expect(undoneSal.nextWorkspace.commitments[0].status).toBe('due');
    expect(undoneSal.nextWorkspace.commitments[0].occurrences?.['2026-11']).toBeUndefined();
    expect(undoneSal.removedMoneyIds).toHaveLength(1);
    expect(computeAccountBalances(undoneSal.nextWorkspace.money)['acc-kw']).toBe(5000);

    // Also verify Variance report reflects partial vs reversed accurately
    const variance = computeSalaryVarianceReport(
      5000,
      [
        {
          id: 'com-rev',
          title: 'اشتراك نادي',
          amount: '50.000',
          currency: 'KWD',
          date: '2026-12-05',
          status: 'due',
          plannerType: 'commitment',
        },
      ],
      [],
      'KWD',
    );
    expect(variance.actualPaidCommitments).toBe(0);
    expect(variance.unpaidPlannedCommitments).toBe(50);

    // Verify property charge reversal updates both installments & wealth
    const chargeWs = makeBaseWorkspace();
    chargeWs.wealth = [{ id: 'w1', title: 'أرض', amount: '1000', currency: 'KWD', date: '2026-01-01', status: 'owned', insuranceFee: '100', insuranceStatus: 'upcoming' }];
    chargeWs.installments = [{ id: 'i1', scheduleId: 's1', assetId: 'w1', title: 'أرض #1', amount: '900', currency: 'KWD', date: '2026-12-01', status: 'upcoming', scheduleType: 'property', insuranceFee: '100', insuranceStatus: 'upcoming' }];
    const chargePaid = syncPropertyChargePayment(chargeWs, { scheduleId: 's1', chargeType: 'insurance', paid: true, date: '2026-11-28', amount: 100, account: bankKwd });
    expect(chargePaid.nextWorkspace.wealth[0].insuranceStatus).toBe('paid');
    expect(computeAccountBalances(chargePaid.nextWorkspace.money)['acc-kw']).toBe(4900);
    const chargeUndone = syncPropertyChargePayment(chargePaid.nextWorkspace, { scheduleId: 's1', chargeType: 'insurance', paid: false });
    expect(chargeUndone.nextWorkspace.wealth[0].insuranceStatus).toBe('upcoming');
    expect(chargeUndone.nextWorkspace.installments[0].insuranceStatus).toBe('upcoming');
    expect(chargeUndone.removedMoneyIds).toHaveLength(1);
    expect(computeAccountBalances(chargeUndone.nextWorkspace.money)['acc-kw']).toBe(5000);

    // Verify Egypt & Household reversals remove bank linkage cleanly
    const egyItems: EgyptTransferItem[] = [{ id: 'e1', month: '2026-11', startMonth: '2026-11', title: 'تحويل', recipient: 'أخ', category: 'family', amountEgp: 5000, date: '2026-11-10', recurrence: 'once', status: 'planned' }];
    const egyPaid = applyEgyptItemPayment({ items: egyItems, itemId: 'e1', month: '2026-11', paid: true, account: bankEgp });
    const egyUndone = applyEgyptItemPayment({ items: egyPaid.nextItems, itemId: 'e1', month: '2026-11', paid: false });
    expect(egyUndone.nextItems[0].status).toBe('planned');
    expect(egyUndone.removeFilter?.sourceEgyptItemId).toBe('e1');

    const hhPaid = applyHouseholdItemPayment({ items: [{ id: 'h1', month: '2026-11', title: 'ماء', amount: 10, currency: 'KWD', status: 'planned' }], itemId: 'h1', paid: true, account: bankKwd });
    const hhUndone = applyHouseholdItemPayment({ items: hhPaid.nextItems, itemId: 'h1', paid: false });
    expect(hhUndone.nextItems[0].status).toBe('planned');
    expect(hhUndone.removeFilter?.sourceHouseholdItemId).toBe('h1');
  });

  it('11. Supports split partial-to-full payments across Bank and Cash for Salary, Egypt, and Household with exact balances', () => {
    const cashKwd: BankAccountOption = { id: 'cash-kw', title: 'كاش الكويت', currency: 'KWD', kind: 'cash', country: 'KW' };
    const cashEgp: BankAccountOption = { id: 'cash-eg', title: 'كاش مصر', currency: 'EGP', kind: 'cash', country: 'EG' };
    const ws = makeBaseWorkspace();
    ws.money.push(
      { id: 'cash-kw', title: 'كاش الكويت', kind: 'cash', currency: 'KWD', amount: '500.000', date: '2026-01-01', status: 'active' },
      { id: 'cash-eg', title: 'كاش مصر', kind: 'cash', currency: 'EGP', amount: '50000', date: '2026-01-01', status: 'active' },
    );
    ws.commitments = [
      {
        id: 'sal-rent',
        title: 'إيجار شهري',
        amount: '300.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'once',
      },
    ];

    // 1) Salary partial payment via Bank (120 KWD) then remainder via Cash (180 KWD)
    const salPart1 = applySalaryPlannerPayment(ws, {
      sourceRecord: ws.commitments[0],
      month: '2026-11',
      actualAmount: 120,
      date: '2026-11-26',
      isPartial: true,
      fromAccount: bankKwd,
    });
    expect(salPart1.nextWorkspace.commitments[0].status).toBe('partial');
    expect(salPart1.nextWorkspace.commitments[0].actualAmount).toBe('120.000');
    const balSalPart1 = computeAccountBalances(salPart1.nextWorkspace.money);
    expect(balSalPart1['acc-kw']).toBe(4880);
    expect(balSalPart1['cash-kw']).toBe(500);

    const salPart2 = applySalaryPlannerPayment(salPart1.nextWorkspace, {
      sourceRecord: salPart1.nextWorkspace.commitments[0],
      month: '2026-11',
      actualAmount: 180,
      date: '2026-11-27',
      isPartial: false,
      settledInFull: true,
      fromAccount: cashKwd,
    });
    expect(salPart2.nextWorkspace.commitments[0].status).toBe('paid');
    expect(salPart2.nextWorkspace.commitments[0].actualAmount).toBe('300.000');
    const balSalPart2 = computeAccountBalances(salPart2.nextWorkspace.money);
    expect(balSalPart2['acc-kw']).toBe(4880);
    expect(balSalPart2['cash-kw']).toBe(320);

    const salRev = reverseSalaryPlannerPayment(salPart2.nextWorkspace, {
      sourceRecord: salPart2.nextWorkspace.commitments[0],
      month: '2026-11',
    });
    expect(salRev.removedMoneyIds).toHaveLength(2);
    const balSalRev = computeAccountBalances(salRev.nextWorkspace.money);
    expect(balSalRev['acc-kw']).toBe(5000);
    expect(balSalRev['cash-kw']).toBe(500);

    // 2) Egypt expense partial payment via Bank EGP (4000) then Cash EGP (6000)
    const egyptList: EgyptTransferItem[] = [
      { id: 'egy-split', month: '2026-11', startMonth: '2026-11', title: 'مصروف الأهل', recipient: 'الوالد', category: 'family', amountEgp: 10000, date: '2026-11-05', recurrence: 'once', status: 'planned' },
    ];
    const egyPart1 = applyEgyptItemPayment({
      items: egyptList,
      itemId: 'egy-split',
      month: '2026-11',
      paid: true,
      actualAmountEgp: 4000,
      paidDate: '2026-11-05',
      account: bankEgp,
    });
    const resolvedEgy1 = resolveEgyptItemForMonth(egyPart1.nextItems[0], '2026-11');
    expect(resolvedEgy1?.isPaid).toBe(false);
    expect(resolvedEgy1?.isPartial).toBe(true);
    expect(resolvedEgy1?.actualEgp).toBe(4000);
    expect(resolvedEgy1?.remainingEgp).toBe(6000);

    const extPart1 = buildExternalTableCommitments({ egyptItems: egyPart1.nextItems, householdItems: [], todayIso: '2026-11-10' });
    expect(extPart1[0]?.status).toBe('partial');
    expect(extPart1[0]?.remainingAmount).toBe(6000);

    const egyPart2 = applyEgyptItemPayment({
      items: egyPart1.nextItems,
      itemId: 'egy-split',
      month: '2026-11',
      paid: true,
      settledInFull: true,
      actualAmountEgp: 6000,
      paidDate: '2026-11-08',
      account: cashEgp,
    });
    const resolvedEgy2 = resolveEgyptItemForMonth(egyPart2.nextItems[0], '2026-11');
    expect(resolvedEgy2?.isPaid).toBe(true);
    expect(resolvedEgy2?.isPartial).toBe(false);
    expect(resolvedEgy2?.actualEgp).toBe(10000);
    expect(resolvedEgy2?.remainingEgp).toBe(0);

    const balEgy = computeAccountBalances([
      ...ws.money,
      egyPart1.ledgerEntry! as unknown as FinanceRecord,
      egyPart2.ledgerEntry! as unknown as FinanceRecord,
    ]);
    expect(balEgy['acc-eg']).toBe(196000);
    expect(balEgy['cash-eg']).toBe(44000);

    // 3) Household expense partial payment via Cash KWD (15) then Bank KWD (25)
    const hhItems: HouseholdExpenseLike[] = [{ id: 'hh-split', month: '2026-11', title: 'مقاضي الشهر', amount: 40, currency: 'KWD', status: 'planned' }];
    const hhPart1 = applyHouseholdItemPayment({
      items: hhItems,
      itemId: 'hh-split',
      paid: true,
      amount: 15,
      paidDate: '2026-11-06',
      account: cashKwd,
    });
    expect(hhPart1.nextItems[0].status).toBe('planned');
    expect(hhPart1.nextItems[0].amount).toBe(40);
    expect(hhPart1.nextItems[0].payments).toHaveLength(1);
    const hhExt1 = buildExternalTableCommitments({ egyptItems: [], householdItems: hhPart1.nextItems, todayIso: '2026-11-10' });
    expect(hhExt1[0]?.status).toBe('partial');
    expect(hhExt1[0]?.remainingAmount).toBe(25);

    const hhPart2 = applyHouseholdItemPayment({
      items: hhPart1.nextItems,
      itemId: 'hh-split',
      paid: true,
      settledInFull: true,
      amount: 25,
      paidDate: '2026-11-09',
      account: bankKwd,
    });
    expect(hhPart2.nextItems[0].status).toBe('paid');
    expect(hhPart2.nextItems[0].amount).toBe(40);
    expect(hhPart2.nextItems[0].payments).toHaveLength(2);
    const hhExt2 = buildExternalTableCommitments({ egyptItems: [], householdItems: hhPart2.nextItems, todayIso: '2026-11-10' });
    expect(hhExt2).toHaveLength(0);

    const balHh = computeAccountBalances([
      ...ws.money,
      hhPart1.ledgerEntry! as unknown as FinanceRecord,
      hhPart2.ledgerEntry! as unknown as FinanceRecord,
    ]);
    expect(balHh['cash-kw']).toBe(485);
    expect(balHh['acc-kw']).toBe(4975);
  });

  it('12. Supports same-day split payments with distinct paymentIds and overpayments across Salary, Egypt, and Household', () => {
    const cashKwd: BankAccountOption = { id: 'cash-kw', title: 'كاش الكويت', currency: 'KWD', kind: 'cash', country: 'KW' };
    const ws = makeBaseWorkspace();
    ws.money.push({ id: 'cash-kw', title: 'كاش الكويت', kind: 'cash', currency: 'KWD', amount: '500.000', date: '2026-01-01', status: 'active' });
    ws.commitments = [
      {
        id: 'sal-rent-220',
        title: 'إيجار',
        amount: '220.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'monthly',
      },
    ];

    // 1) Rent 220: pay 210 on Bank then pay remainder 10 on same day on same account with distinct paymentIds
    const salSplit1 = applySalaryPlannerPayment(ws, {
      sourceRecord: ws.commitments[0],
      month: '2026-11',
      actualAmount: 210,
      date: '2026-12-01',
      paymentId: 'sp-session-1',
      isPartial: true,
      settledInFull: false,
      fromAccount: bankKwd,
    });
    const occSplit1 = salSplit1.nextWorkspace.commitments[0].occurrences?.['2026-11'];
    expect(occSplit1?.status).toBe('partial');
    expect(occSplit1?.actualAmount).toBe('210.000');

    const salSplit2 = applySalaryPlannerPayment(salSplit1.nextWorkspace, {
      sourceRecord: salSplit1.nextWorkspace.commitments[0],
      month: '2026-11',
      actualAmount: 10,
      date: '2026-12-01',
      paymentId: 'sp-session-2',
      isPartial: false,
      settledInFull: true,
      fromAccount: bankKwd,
    });
    const occSplit2 = salSplit2.nextWorkspace.commitments[0].occurrences?.['2026-11'];
    expect(occSplit2?.status).toBe('paid');
    expect(occSplit2?.actualAmount).toBe('220.000');
    expect(occSplit2?.payments).toHaveLength(2);
    expect(computeAccountBalances(salSplit2.nextWorkspace.money)['acc-kw']).toBe(4780);

    // 2) Overpayment on Salary (planned 220, paid 250 from Cash) -> paid = 250, status = 'paid', Cash -250, KPI reflects 250 paid & 0 remaining
    const salOver = applySalaryPlannerPayment(ws, {
      sourceRecord: ws.commitments[0],
      month: '2026-11',
      actualAmount: 250,
      date: '2026-12-01',
      paymentId: 'sp-overpay-1',
      isPartial: false,
      settledInFull: true,
      fromAccount: cashKwd,
    });
    const occOver = salOver.nextWorkspace.commitments[0].occurrences?.['2026-11'];
    expect(occOver?.status).toBe('paid');
    expect(occOver?.actualAmount).toBe('250.000');
    expect(computeAccountBalances(salOver.nextWorkspace.money)['cash-kw']).toBe(250);
    const resolvedForKpi: FinanceRecord = {
      ...salOver.nextWorkspace.commitments[0],
      status: occOver?.status || 'due',
      actualAmount: occOver?.actualAmount,
    };
    const kpiOver = computeSalaryMonthKpis(250, [resolvedForKpi], 'KWD');
    expect(kpiOver.paidCommitments).toBe(250);
    expect(kpiOver.expectedCommitments).toBe(0);

    // 3) Overpayment on Egypt & Household retains exact overpaid ledger deduction & remaining = 0
    const egyOver = applyEgyptItemPayment({
      items: [{ id: 'egy-over', month: '2026-11', startMonth: '2026-11', title: 'صيانة', recipient: 'فني', category: 'maintenance', amountEgp: 5000, date: '2026-11-10', recurrence: 'once', status: 'planned' }],
      itemId: 'egy-over',
      month: '2026-11',
      paid: true,
      settledInFull: true,
      actualAmountEgp: 6200,
      paidDate: '2026-11-10',
      account: bankEgp,
    });
    const resEgyOver = resolveEgyptItemForMonth(egyOver.nextItems[0], '2026-11');
    expect(resEgyOver?.isPaid).toBe(true);
    expect(resEgyOver?.actualEgp).toBe(6200);
    expect(resEgyOver?.remainingEgp).toBe(0);
    expect(computeAccountBalances([...ws.money, egyOver.ledgerEntry! as unknown as FinanceRecord])['acc-eg']).toBe(193800);

    const hhItemsOver: HouseholdExpenseLike[] = [{ id: 'hh-over', month: '2026-11', title: 'إصلاح', amount: 100, currency: 'KWD', status: 'planned' }];
    const hhOver = applyHouseholdItemPayment({
      items: hhItemsOver,
      itemId: 'hh-over',
      paid: true,
      settledInFull: true,
      amount: 135,
      paidDate: '2026-11-10',
      account: cashKwd,
    });
    expect(hhOver.nextItems[0].status).toBe('paid');
    expect(hhOver.nextItems[0].payments?.[0]?.amount).toBe(135);
    expect(computeAccountBalances([...ws.money, hhOver.ledgerEntry! as unknown as FinanceRecord])['cash-kw']).toBe(365);
  });

  it('13. Settles underpaid items in full (on initial pay OR closing partial) without altering Bank/Cash balances', () => {
    const ws = makeBaseWorkspace();
    ws.commitments = [
      {
        id: 'sal-under-1',
        title: 'اشتراك صيانة',
        amount: '220.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'once',
      },
      {
        id: 'sal-under-2',
        title: 'فاتورة إنترنت',
        amount: '100.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'due',
        plannerType: 'commitment',
        recurrence: 'once',
      },
    ];
    ws.installments = [
      {
        id: 'inst-under',
        scheduleId: 'sched-under',
        title: 'قسط جهاز',
        amount: '300.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'upcoming',
      },
    ];

    // 1a) Initial underpay settled directly in full: 210 out of 220 -> status 'paid', actualAmount '210.000', bank -210
    const salDirect = applySalaryPlannerPayment(ws, {
      sourceRecord: ws.commitments[0],
      month: '2026-11',
      actualAmount: 210,
      date: '2026-12-01',
      paymentId: 'sal-direct-close',
      isPartial: false,
      settledInFull: true,
      fromAccount: bankKwd,
    });
    expect(salDirect.nextWorkspace.commitments[0].status).toBe('paid');
    expect(salDirect.nextWorkspace.commitments[0].actualAmount).toBe('210.000');
    expect(computeAccountBalances(salDirect.nextWorkspace.money)['acc-kw']).toBe(4790);

    // 1b) Partial first (80/100) then close remaining without paying extra -> status 'paid', actual stays '80.000', bank unchanged
    const salPartial = applySalaryPlannerPayment(salDirect.nextWorkspace, {
      sourceRecord: salDirect.nextWorkspace.commitments[1],
      month: '2026-11',
      actualAmount: 80,
      date: '2026-12-01',
      paymentId: 'sal-part-open',
      isPartial: true,
      settledInFull: false,
      fromAccount: bankKwd,
    });
    expect(salPartial.nextWorkspace.commitments[1].status).toBe('partial');
    expect(computeAccountBalances(salPartial.nextWorkspace.money)['acc-kw']).toBe(4710);

    const salClosed = applySalaryPlannerPayment(salPartial.nextWorkspace, {
      sourceRecord: salPartial.nextWorkspace.commitments[1],
      month: '2026-11',
      actualAmount: 0,
      date: '2026-12-05',
      isPartial: false,
      settledInFull: true,
      fromAccount: null,
    });
    expect(salClosed.nextWorkspace.commitments[1].status).toBe('paid');
    expect(salClosed.nextWorkspace.commitments[1].actualAmount).toBe('80.000');
    expect(salClosed.nextWorkspace.commitments[1].occurrences?.['2026-11']?.payments).toHaveLength(1);
    expect(computeAccountBalances(salClosed.nextWorkspace.money)['acc-kw']).toBe(4710);

    // 2) Installment partial (200/300) closed later without extra payment -> status 'paid', bank unchanged
    const instPartial = applyInstallmentPayment(salClosed.nextWorkspace, {
      installmentId: 'inst-under',
      amount: 200,
      date: '2026-12-01',
      account: bankKwd,
      paymentId: 'inst-part-1',
    });
    expect(instPartial.nextWorkspace.installments[0].status).toBe('partial');
    expect(computeAccountBalances(instPartial.nextWorkspace.money)['acc-kw']).toBe(4510);

    const instClosed = applySalaryPlannerPayment(instPartial.nextWorkspace, {
      sourceRecord: {
        id: 'inst-under',
        sourceInstallmentId: 'inst-under',
        title: 'قسط جهاز',
        amount: '300.000',
        currency: 'KWD',
        date: '2026-12-01',
        plannerType: 'commitment',
      },
      month: '2026-11',
      actualAmount: 0,
      date: '2026-12-05',
      isPartial: false,
      settledInFull: true,
      fromAccount: null,
    });
    expect(instClosed.nextWorkspace.installments[0].status).toBe('paid');
    expect(instClosed.nextWorkspace.installments[0].payments).toHaveLength(1);
    expect(computeAccountBalances(instClosed.nextWorkspace.money)['acc-kw']).toBe(4510);

    // 3) Egypt partial (4000/10000) settled in full without extra ledger entry
    const egyPart = applyEgyptItemPayment({
      items: [{ id: 'egy-under', month: '2026-11', startMonth: '2026-11', title: 'علاج', recipient: 'الوالد', category: 'health', amountEgp: 10000, date: '2026-11-10', recurrence: 'once', status: 'planned' }],
      itemId: 'egy-under',
      month: '2026-11',
      paid: true,
      settledInFull: false,
      actualAmountEgp: 4000,
      paidDate: '2026-11-10',
      account: bankEgp,
    });
    const egyClosed = applyEgyptItemPayment({
      items: egyPart.nextItems,
      itemId: 'egy-under',
      month: '2026-11',
      paid: true,
      settledInFull: true,
      actualAmountEgp: 0,
      paidDate: '2026-11-12',
      account: null,
    });
    const resolvedEgy = resolveEgyptItemForMonth(egyClosed.nextItems[0], '2026-11');
    expect(resolvedEgy?.isPaid).toBe(true);
    expect(resolvedEgy?.actualEgp).toBe(4000);
    expect(resolvedEgy?.remainingEgp).toBe(0);
    expect(egyClosed.nextItems[0].occurrences?.['2026-11']?.payments).toHaveLength(1);
    expect(egyClosed.ledgerEntry).toBeUndefined();

    // 4) Household partial (15/40) settled in full without extra payment
    const hhUnderItems: HouseholdExpenseLike[] = [{ id: 'hh-under', month: '2026-11', title: 'طلبية', amount: 40, currency: 'KWD', status: 'planned' }];
    const hhPart = applyHouseholdItemPayment({
      items: hhUnderItems,
      itemId: 'hh-under',
      paid: true,
      settledInFull: false,
      amount: 15,
      paidDate: '2026-11-10',
      account: bankKwd,
    });
    const hhClosed = applyHouseholdItemPayment({
      items: hhPart.nextItems,
      itemId: 'hh-under',
      paid: true,
      settledInFull: true,
      amount: 0,
      paidDate: '2026-11-12',
      account: null,
    });
    expect(hhClosed.nextItems[0].status).toBe('paid');
    expect(hhClosed.nextItems[0].settledInFull).toBe(true);
    expect(hhClosed.nextItems[0].payments).toHaveLength(1);
    expect(hhClosed.ledgerEntry).toBeUndefined();
  });

  it('settles EGP installments and commitments at actual payment-day FX rate without leaving phantom EGP balance', () => {
    const ws = makeBaseWorkspace();
    ws.installments = [
      {
        id: 'badr-apt-1',
        scheduleId: 'sched-badr',
        title: 'قسط شقة بدر',
        amount: '75000',
        currency: 'EGP',
        date: '2026-12-01',
        status: 'upcoming',
        scheduleType: 'property',
      },
    ];
    ws.commitments = [
      {
        id: 'egp-manual-commit',
        title: 'التزام مصري شهري',
        amount: '17500',
        currency: 'EGP',
        date: '2026-12-01',
        status: 'expected',
        plannerType: 'commitment',
        recurrence: 'once',
      },
    ];

    // User expected 431 KWD on Salary Planner, actually paid 429.500 KWD from Kuwait bank to cover full 75,000 EGP
    const res = applySalaryPlannerPayment(ws, {
      sourceRecord: {
        id: 'badr-apt-1',
        sourceInstallmentId: 'badr-apt-1',
        title: 'قسط شقة بدر',
        amount: '431.000',
        currency: 'KWD',
        originalCurrency: 'EGP',
        originalAmount: '75000',
        date: '2026-12-01',
        plannerType: 'commitment',
      },
      month: '2026-11',
      actualAmount: 429.5,
      installmentCurrencyAmount: 75000,
      date: '2026-12-01',
      paymentId: 'badr-pay-fx',
      isPartial: false,
      settledInFull: true,
      fromAccount: bankKwd,
      salaryDay: 25,
    });

    const paidInst = res.nextWorkspace.installments[0];
    const aptState = computeInstallmentPaymentState(paidInst, 1, '2026-12-01', 25);
    expect(paidInst.status).toBe('paid');
    expect(aptState.ownerPaid).toBe(75000);
    expect(aptState.ownerRemaining).toBe(0);
    expect(aptState.isFullyPaid).toBe(true);
    expect(paidInst.occurrences?.['2026-11']?.lockedKwdAmount).toBe('429.500');
    expect(paidInst.occurrences?.['2026-11']?.lockedFxRate).toBeCloseTo(75000 / 429.5, 6);
    expect(computeAccountBalances(res.nextWorkspace.money)['acc-kw']).toBe(5000 - 429.5);

    // Also verify settling a previously short-FX-recorded installment (74786 / 75000) via settledInFull leaves 0 remaining
    const partialWs = makeBaseWorkspace();
    partialWs.installments = [
      {
        id: 'badr-legacy',
        title: 'قسط شقة بدر سابق',
        amount: '75000',
        currency: 'EGP',
        date: '2026-12-01',
        status: 'partial',
        payments: [
          {
            id: 'legacy-p1',
            amount: '74786',
            payer: 'owner',
            date: '2026-12-01',
            accountId: 'acc-kw',
            accountCurrency: 'KWD',
            accountDebitAmount: '429.500',
          },
        ],
      },
    ];
    const closedLegacy = applyInstallmentPayment(partialWs, {
      installmentId: 'badr-legacy',
      amount: 0,
      date: '2026-12-01',
      settledInFull: true,
    });
    const closedState = computeInstallmentPaymentState(closedLegacy.nextWorkspace.installments[0], 1, '2026-12-01', 25);
    expect(closedLegacy.nextWorkspace.installments[0].status).toBe('paid');
    expect(closedState.ownerRemaining).toBe(0);
    expect(closedState.totalRemaining).toBe(0);
    expect(closedState.isFullyPaid).toBe(true);

    // Regular EGP commitment settled with KWD at payment-day FX rate (e.g. 99 KWD for 17,500 EGP)
    const commitRes = applySalaryPlannerPayment(res.nextWorkspace, {
      sourceRecord: {
        id: 'egp-manual-commit',
        title: 'التزام مصري شهري',
        amount: '100.000',
        currency: 'KWD',
        originalCurrency: 'EGP',
        originalAmount: '17500',
        date: '2026-12-01',
        plannerType: 'commitment',
      },
      month: '2026-12',
      actualAmount: 99,
      installmentCurrencyAmount: 17500,
      date: '2026-12-01',
      paymentId: 'egp-commit-pay',
      isPartial: false,
      settledInFull: true,
      fromAccount: bankKwd,
      salaryDay: 25,
    });
    const paidCommit = commitRes.nextWorkspace.commitments[0];
    expect(paidCommit.status).toBe('paid');
    expect(paidCommit.actualAmount).toBe('17500');
    expect(paidCommit.occurrences?.['2026-12']?.lockedKwdAmount).toBe('99.000');
    expect(computeAccountBalances(commitRes.nextWorkspace.money)['acc-kw']).toBe(5000 - 429.5 - 99);
  });

  it('27. resolveNextUnpaidCommitmentDue skips paid 1/12 recurring rent (salary-cycle or sibling) and advances to 1/1', () => {
    const rentCommitment: FinanceRecord = {
      id: 'rent-1',
      title: 'ايجار',
      amount: '220',
      currency: 'KWD',
      date: '2026-12-01',
      startDate: '2026-12-01',
      dueDay: 1,
      recurrence: 'monthly',
      status: 'expected',
      plannerType: 'commitment',
      occurrences: {
        '2026-11': { status: 'paid', actualAmount: '220.000', paidDate: '2026-12-01' },
      },
    };

    const nextDue = resolveNextUnpaidCommitmentDue(rentCommitment, 25, '2026-12-01', []);
    expect(nextDue).not.toBeNull();
    expect(nextDue?.date).toBe('2027-01-01');

    // Also hides 1/12 when payment was recorded on a sibling salary row instead of the commitment row
    const unpaidCommitCopy: FinanceRecord = { ...rentCommitment, occurrences: {} };
    const siblingSalaryCyclePaid: FinanceRecord = {
      id: 'salary-rent-row',
      title: 'ايجار',
      amount: '220',
      currency: 'KWD',
      date: '2026-12-01',
      recurrence: 'monthly',
      plannerType: 'commitment',
      occurrences: {
        '2026-11': { status: 'paid', actualAmount: '220.000', paidDate: '2026-12-01' },
      },
    };
    expect(resolveNextUnpaidCommitmentDue(unpaidCommitCopy, 25, '2026-12-01', [], [siblingSalaryCyclePaid])?.date).toBe('2027-01-01');

    const siblingCalKeyPaid: FinanceRecord = {
      ...siblingSalaryCyclePaid,
      occurrences: {
        '2026-12': { status: 'paid', actualAmount: '220.000', paidDate: '2026-12-01' },
      },
    };
    const nextAfterCalKey = resolveNextUnpaidCommitmentDue(unpaidCommitCopy, 25, '2026-12-01', [], [siblingCalKeyPaid]);
    expect(nextAfterCalKey?.date).not.toBe('2026-12-01');
    expect(nextAfterCalKey?.date).toBe('2027-02-01');

    // Paid one-time commitment returns null
    const oncePaid: FinanceRecord = {
      id: 'once-1',
      title: 'رسوم',
      amount: '50',
      currency: 'KWD',
      date: '2026-12-01',
      recurrence: 'once',
      status: 'expected',
      occurrences: { '2026-11': { status: 'paid', actualAmount: '50.000' } },
    };
    expect(resolveNextUnpaidCommitmentDue(oncePaid, 25, '2026-12-01', [])).toBeNull();
  });

  it('28. computeCumulativeActualCashFlow sums past months plus current month actuals and excludes pending & future months', () => {
    const moneyRows: FinanceRecord[] = [
      { id: 'm1', title: 'راتب أكتوبر', amount: '1290', currency: 'KWD', date: '2026-10-25', status: 'completed', kind: 'income' },
      { id: 'm2', title: 'إيجار نوفمبر', amount: '220', currency: 'KWD', date: '2026-11-01', status: 'completed', kind: 'expense' },
      { id: 'm3', title: 'راتب ديسمبر', amount: '1290', currency: 'KWD', date: '2026-12-01', status: 'completed', kind: 'income' },
      { id: 'm4', title: 'مصاريف ديسمبر', amount: '80', currency: 'KWD', date: '2026-12-01', status: 'completed', kind: 'expense' },
      { id: 'm5', title: 'مصروف معلق', amount: '500', currency: 'KWD', date: '2026-12-01', status: 'pending', kind: 'expense' },
      { id: 'm6', title: 'مستقبلي يناير', amount: '1000', currency: 'KWD', date: '2027-01-05', status: 'completed', kind: 'income' },
      { id: 'm7', title: 'مصروف مصر', amount: '5000', currency: 'EGP', date: '2026-11-15', status: 'completed', kind: 'expense' },
    ];

    const res = computeCumulativeActualCashFlow(moneyRows, '2026-12-01');
    expect(res.byCurrency.KWD.income).toBe(2580);
    expect(res.byCurrency.KWD.expense).toBe(300);
    expect(res.byCurrency.EGP.expense).toBe(5000);
  });

  it('29. summarizeHouseholdMonthForSalary and applyHouseholdExpensesToSalaryMonthItems sync paid & unpaid amounts without double-deducting KPIs or duplicating variance rows', () => {
    const store = {
      items: [
        {
          id: 'hh-1',
          month: '2026-12',
          category: 'groceries',
          status: 'paid',
          amount: 96.765,
          currency: 'KWD',
          date: '2026-12-01',
          accountId: 'acc-kw',
          ledgerEntryId: 'hh-ledger-1',
          payments: [
            {
              amount: 96.765,
              accountDebitAmount: 96.765,
              accountCurrency: 'KWD',
              accountId: 'acc-kw',
              ledgerEntryId: 'hh-ledger-1',
            },
          ],
        },
        {
          id: 'hh-2',
          month: '2026-12',
          category: 'produce',
          status: 'planned',
          amount: 20,
          currency: 'KWD',
          date: '2026-12-02',
        },
      ],
    };

    const summary = summarizeHouseholdMonthForSalary({ store, month: '2026-11', egpToKwd: 0.0063 });
    expect(summary.totalPaidKwd).toBe(96.765);
    expect(summary.totalUnpaidKwd).toBe(20);
    expect(summary.hasBankPosted).toBe(true);
    expect(summary.primaryAccountId).toBe('acc-kw');

    const baseSalaryRows: FinanceRecord[] = [
      {
        id: 'sal-income',
        title: 'الراتب',
        amount: '1500.000',
        currency: 'KWD',
        date: '2026-11-28',
        status: 'received',
        actualAmount: '1500.000',
        accountId: 'acc-kw',
        plannerType: 'income',
      },
      {
        id: 'hh-plan-row',
        title: 'مصاريف المنزل الكويت',
        amount: '150.000',
        currency: 'KWD',
        date: '2026-11-28',
        status: 'expected',
        plannerType: 'commitment',
        plannerCategory: 'معيشة',
        recurrence: 'monthly',
      },
    ];

    const synced = applyHouseholdExpensesToSalaryMonthItems({
      monthItems: baseSalaryRows,
      summary,
      targetMonth: '2026-11',
      currencyFilter: 'KWD',
    });

    expect(synced).toHaveLength(2);
    const householdRow = synced.find((r) => r.id === 'hh-plan-row')!;
    expect(householdRow.isHouseholdManaged).toBe(true);
    expect(householdRow.status).toBe('partial');
    expect(householdRow.actualAmount).toBe('96.765');
    expect(householdRow.accountId).toBe('acc-kw');
    expect(householdRow.householdSyncedPaidKwd).toBe(96.765);
    expect(householdRow.householdSyncedUnpaidKwd).toBe(20);

    // Bank balance already deducted 96.765 (1500 - 96.765 = 1403.235).
    // KPI must count ONLY remaining 53.235, giving exact 1500 - 150 = 1350.000 (zero double deduction).
    const kpi = computeSalaryMonthKpis(1403.235, synced, 'KWD');
    expect(kpi.paidCommitments).toBe(96.765);
    expect(kpi.expectedCommitments).toBe(53.235);
    expect(kpi.unpostedPaidCommitments).toBe(0);
    expect(kpi.expectedRemaining).toBe(1350);

    // Variance report includes ONLY مصاريف المنزل الكويت and no duplicate household-expenses-module row
    const variance = computeSalaryVarianceReport(0, synced, [], 'KWD');
    expect(variance.rows.filter((r) => r.plannerType === 'commitment')).toHaveLength(1);
    expect(variance.rows.find((r) => r.plannerType === 'commitment')?.title).toBe('مصاريف المنزل الكويت');
    expect(variance.rows.find((r) => r.plannerType === 'commitment')?.actualAmount).toBe(96.765);
    expect(variance.actualPaidCommitments).toBe(96.765);

    // The remaining 53.235 is paid in Household Expenses, while another unrelated
    // household item remains unpaid. That unrelated 20 must not keep this 150 row partial.
    const completedHouseholdSummary = summarizeHouseholdMonthForSalary({
      store: {
        items: [
          {
            id: 'hh-1',
            month: '2026-11',
            category: 'groceries',
            status: 'paid',
            amount: 150,
            currency: 'KWD',
            date: '2026-12-01',
            accountId: 'acc-kw',
            ledgerEntryId: 'hh-ledger-1',
            payments: [
              {
                amount: 96.765,
                accountDebitAmount: 96.765,
                accountCurrency: 'KWD',
                accountId: 'acc-kw',
                ledgerEntryId: 'hh-ledger-1',
              },
              {
                amount: 53.235,
                accountDebitAmount: 53.235,
                accountCurrency: 'KWD',
                accountId: 'acc-kw',
                ledgerEntryId: 'hh-ledger-2',
              },
            ],
          },
          {
            id: 'hh-2',
            month: '2026-11',
            category: 'produce',
            status: 'planned',
            amount: 20,
            currency: 'KWD',
            date: '2026-12-02',
          },
        ],
      },
      month: '2026-11',
      egpToKwd: 0.0063,
    });
    expect(completedHouseholdSummary.totalPaidKwd).toBe(150);
    expect(completedHouseholdSummary.totalUnpaidKwd).toBe(20);

    const reSyncedAfterHouseholdPayment = applyHouseholdExpensesToSalaryMonthItems({
      monthItems: synced,
      summary: completedHouseholdSummary,
      targetMonth: '2026-11',
      currencyFilter: 'KWD',
    });
    const fullyPaidHouseholdRow = reSyncedAfterHouseholdPayment.find((r) => r.id === 'hh-plan-row')!;
    expect(fullyPaidHouseholdRow.status).toBe('paid');
    expect(fullyPaidHouseholdRow.actualAmount).toBe('150.000');
    expect(fullyPaidHouseholdRow.householdSyncedPaidKwd).toBe(150);
    expect(fullyPaidHouseholdRow.householdSyncedUnpaidKwd).toBe(0);

    const overBudgetHouseholdSummary = summarizeHouseholdMonthForSalary({
      store: {
        items: [{
          id: 'hh-over-budget',
          month: '2026-11',
          category: 'groceries',
          status: 'paid',
          amount: 180,
          currency: 'KWD',
          date: '2026-12-01',
          accountId: 'acc-kw',
          ledgerEntryId: 'hh-over-budget-ledger',
          payments: [{
            amount: 180,
            accountDebitAmount: 180,
            accountCurrency: 'KWD',
            accountId: 'acc-kw',
            ledgerEntryId: 'hh-over-budget-ledger',
          }],
        }],
      },
      month: '2026-11',
      egpToKwd: 0.0063,
    });
    const overBudgetSynced = applyHouseholdExpensesToSalaryMonthItems({
      monthItems: baseSalaryRows,
      summary: overBudgetHouseholdSummary,
      targetMonth: '2026-11',
      currencyFilter: 'KWD',
    });
    const overBudgetRow = overBudgetSynced.find((r) => r.id === 'hh-plan-row')!;
    expect(overBudgetRow.status).toBe('paid');
    expect(overBudgetRow.actualAmount).toBe('150.000');
    expect(overBudgetRow.householdSyncedPaidKwd).toBe(150);
    expect(overBudgetRow.householdSyncedExcessKwd).toBe(30);
  });

  it('matches Household Expenses paid totals instead of bank debit amounts', () => {
    const summary = summarizeHouseholdMonthForSalary({
      store: {
        items: [
          {
            id: 'hh-fully-paid',
            month: '2026-12',
            category: 'groceries',
            status: 'paid',
            amount: 10,
            currency: 'KWD',
            date: '2026-12-01',
            payments: [{
              amount: 7.205,
              accountDebitAmount: 12.795,
              accountCurrency: 'KWD',
              accountId: 'acc-kw',
              ledgerEntryId: 'hh-paid-ledger',
            }],
          },
          {
            id: 'hh-partial',
            month: '2026-12',
            category: 'produce',
            status: 'planned',
            amount: 20,
            currency: 'KWD',
            date: '2026-12-02',
            payments: [{
              amount: 5,
              accountDebitAmount: 8.5,
              accountCurrency: 'KWD',
              accountId: 'acc-kw',
              ledgerEntryId: 'hh-partial-ledger',
            }],
          },
        ],
      },
      month: '2026-11',
    });

    // HouseholdExpensesTracker counts the full item amount when status='paid',
    // and payment tranche amounts for items that are not fully paid.
    // Bank debit values are not the expense total shown in its dashboard.
    expect(summary.totalPaidKwd).toBe(15);
    expect(summary.homePaidKwd).toBe(15);
    expect(summary.totalUnpaidKwd).toBe(15);
    expect(summary.hasBankPosted).toBe(true);
  });

  it('mirrors Household Expenses item-cycle totals for early payments and Dec 1 expenses', () => {
    const store = {
      items: [
        {
          id: 'hh-early-payment',
          month: '2026-11',
          category: 'other',
          status: 'paid',
          amount: 1,
          currency: 'KWD',
          date: '2026-11-29',
          payments: [{
            id: 'hh-pay-early',
            amount: 1,
            date: '2026-11-26',
            accountDebitAmount: 1,
            accountCurrency: 'KWD',
            accountId: 'acc-kw',
            ledgerEntryId: 'hh-ledger-early',
          }],
        },
        {
          id: 'hh-december-calendar-month',
          month: '2026-12',
          category: 'other',
          status: 'paid',
          amount: 3.855,
          currency: 'KWD',
          date: '2026-12-01',
          payments: [{
            id: 'hh-pay-december-first',
            amount: 3.855,
            date: '2026-12-01',
            accountDebitAmount: 3.855,
            accountCurrency: 'KWD',
            accountId: 'acc-kw',
            ledgerEntryId: 'hh-ledger-december-first',
          }],
        },
      ],
    };

    const november = summarizeHouseholdMonthForSalary({ store, month: '2026-11' });
    const october = summarizeHouseholdMonthForSalary({ store, month: '2026-10' });
    const december = summarizeHouseholdMonthForSalary({ store, month: '2026-12' });

    // The expense item's date defines the 28th-to-27th cycle. The stored
    // calendar month and payment date must not split the Household table total.
    expect(november.totalPaidKwd).toBe(4.855);
    expect(november.homePaidKwd).toBe(4.855);
    expect(november.hasBankPosted).toBe(true);
    expect(october.totalPaidKwd).toBe(0);
    expect(december.totalPaidKwd).toBe(0);
  });

  it('ignores legacy Salary Planner payments when household expenses already provide the paid total', () => {
    const summary = summarizeHouseholdMonthForSalary({
      store: {
        items: [{
          id: 'hh-source',
          month: '2026-11',
          category: 'groceries',
          status: 'paid',
          amount: 92.91,
          currency: 'KWD',
          payments: [{ id: 'hh-pay-1', amount: 92.91, date: '2026-11-29' }],
        }],
      },
      month: '2026-11',
    });

    const legacySalaryRow: FinanceRecord = {
      id: 'household-plan',
      title: 'مصاريف المنزل الكويت',
      amount: '150.000',
      currency: 'KWD',
      date: '2026-11-28',
      status: 'partial',
      actualAmount: '92.910',
      plannerType: 'commitment',
      plannerCategory: 'سكن',
      recurrence: 'monthly',
      occurrences: {
        '2026-11': {
          status: 'partial',
          actualAmount: '92.910',
          payments: [{ id: 'old-salary-payment', amount: '92.910', date: '2026-11-29' }],
        },
      },
    };

    const synced = applyHouseholdExpensesToSalaryMonthItems({
      monthItems: [legacySalaryRow],
      summary,
      targetMonth: '2026-11',
      currencyFilter: 'KWD',
    });

    expect(synced[0].actualAmount).toBe('92.910');
    expect(synced[0].householdSyncedPaidKwd).toBe(92.91);
    expect(synced[0].householdDirectPaidKwd).toBe(0);
    expect(synced[0].status).toBe('partial');
  });

  it('30. applyHouseholdExpensesToSalaryMonthItems adds synthetic read-only row when no household budget line exists', () => {
    const summary = summarizeHouseholdMonthForSalary({
      store: {
        items: [
          { id: 'h1', month: '2026-12', status: 'paid', amount: 45, currency: 'KWD', accountId: 'acc-kw' },
          { id: 'h2', month: '2026-12', status: 'planned', amount: 15, currency: 'KWD' },
        ],
      },
      month: '2026-12',
    });
    const monthRows: FinanceRecord[] = [
      {
        id: 'rent',
        title: 'إيجار',
        amount: '220.000',
        currency: 'KWD',
        date: '2026-12-01',
        status: 'expected',
        plannerType: 'commitment',
      },
    ];
    const synced = applyHouseholdExpensesToSalaryMonthItems({
      monthItems: monthRows,
      summary,
      targetMonth: '2026-12',
    });

    expect(synced).toHaveLength(2);
    const syn = synced[1];
    expect(syn.isSyntheticHouseholdRow).toBe(true);
    expect(syn.amount).toBe('60.000');
    expect(syn.actualAmount).toBe('45.000');
    expect(syn.status).toBe('partial');
    expect(syn.householdSyncedPaidKwd).toBe(45);
    expect(syn.householdSyncedUnpaidKwd).toBe(15);
  });
  it('keeps all payment tranches in the expense item cycle to mirror Household Expenses', () => {
    const store = {
      items: [
        {
          id: 'hh-split-payment',
          month: '2026-11',
          category: 'groceries',
          status: 'paid',
          amount: 100,
          currency: 'KWD',
          date: '2026-12-02',
          payments: [
            { id: 'cash-before-cycle', amount: 40, date: '2026-11-27' },
            { id: 'cash-cycle-start', amount: 20, date: '2026-11-28' },
            { id: 'bank-cycle-payment', amount: 40, date: '2026-12-02', accountCurrency: 'KWD', accountDebitAmount: 40, accountId: 'bank-kw', ledgerEntryId: 'ledger-1' },
          ],
        },
      ],
    };

    const octoberCycle = summarizeHouseholdMonthForSalary({ store, month: '2026-10' });
    expect(octoberCycle.totalPaidKwd).toBe(0);
    expect(octoberCycle.hasBankPosted).toBe(false);

    const novemberCycle = summarizeHouseholdMonthForSalary({ store, month: '2026-11' });
    expect(novemberCycle.totalPaidKwd).toBe(100);
    expect(novemberCycle.hasBankPosted).toBe(true);
    expect(novemberCycle.primaryAccountId).toBe('bank-kw');
  });

  it('keeps cash-only household payments in the salary mirror without reporting a bank debit', () => {
    const summary = summarizeHouseholdMonthForSalary({
      store: {
        items: [{
          id: 'hh-cash-only',
          month: '2026-11',
          category: 'groceries',
          status: 'paid',
          amount: 25,
          currency: 'KWD',
          date: '2026-11-29',
          payments: [{ id: 'cash-1', amount: 25, date: '2026-11-29', accountCurrency: 'KWD' }],
        }],
      },
      month: '2026-11',
    });
    expect(summary.totalPaidKwd).toBe(25);
    expect(summary.hasBankPosted).toBe(false);
  });

  it('marks linked household budget rows as read-only even before the first household payment', () => {
    const summary = summarizeHouseholdMonthForSalary({ store: { items: [] }, month: '2026-11' });
    const salaryRow: FinanceRecord = {
      id: 'household-budget-row',
      title: 'مصاريف المنزل الكويت',
      amount: '150.000',
      currency: 'KWD',
      date: '2026-11-28',
      status: 'expected',
      plannerType: 'commitment',
      plannerCategory: 'مصاريف البيت',
      recurrence: 'monthly',
    };

    const synced = applyHouseholdExpensesToSalaryMonthItems({
      monthItems: [salaryRow],
      summary,
      targetMonth: '2026-11',
      currencyFilter: 'KWD',
    });

    expect(synced[0].isHouseholdManaged).toBe(true);
    expect(synced[0].status).toBe('expected');
  });



  it('reversing a recurring commitment removes its payment occurrence and linked bank debit while preserving the obligation and other months', () => {
    const ws = makeBaseWorkspace();
    const novemberLedgerId = 'salary-expense-home-commitment-2026-11-home-payment-92';
    const decemberLedgerId = 'salary-expense-home-commitment-2026-12-home-payment-dec';
    const commitment: FinanceRecord = {
      id: 'home-commitment',
      title: 'مصاريف المنزل الكويت',
      amount: '150.000',
      currency: 'KWD',
      date: '2026-11-28',
      status: 'active',
      plannerType: 'commitment',
      recurrence: 'monthly',
      occurrences: {
        '2026-11': {
          status: 'partial',
          actualAmount: '92.910',
          paidDate: '2026-11-29',
          accountId: 'acc-kw',
          ledgerEntryId: novemberLedgerId,
          payments: [{
            id: 'home-payment-92',
            amount: '92.910',
            date: '2026-11-29',
            accountId: 'acc-kw',
            ledgerEntryId: novemberLedgerId,
          }],
        },
        '2026-12': {
          status: 'paid',
          actualAmount: '150.000',
          paidDate: '2026-12-29',
          accountId: 'acc-kw',
          ledgerEntryId: decemberLedgerId,
          payments: [{
            id: 'home-payment-dec',
            amount: '150.000',
            date: '2026-12-29',
            accountId: 'acc-kw',
            ledgerEntryId: decemberLedgerId,
          }],
        },
      },
    };
    ws.commitments = [commitment];
    ws.money.push(
      {
        id: novemberLedgerId,
        sourceSalaryId: commitment.id,
        sourceSalaryMonth: '2026-11',
        title: commitment.title,
        amount: '92.910',
        currency: 'KWD',
        date: '2026-11-29',
        status: 'completed',
        kind: 'expense',
        accountId: 'acc-kw',
      },
      {
        id: decemberLedgerId,
        sourceSalaryId: commitment.id,
        sourceSalaryMonth: '2026-12',
        title: commitment.title,
        amount: '150.000',
        currency: 'KWD',
        date: '2026-12-29',
        status: 'completed',
        kind: 'expense',
        accountId: 'acc-kw',
      },
    );

    const reversed = reverseSalaryPlannerPayment(ws, {
      sourceRecord: commitment,
      month: '2026-11',
    });
    const savedCommitment = reversed.nextWorkspace.commitments[0];

    expect(savedCommitment.amount).toBe('150.000');
    expect(savedCommitment.occurrences?.['2026-11']).toBeUndefined();
    expect(savedCommitment.occurrences?.['2026-12']?.actualAmount).toBe('150.000');
    expect(reversed.nextWorkspace.money.some((row) => row.id === novemberLedgerId)).toBe(false);
    expect(reversed.nextWorkspace.money.some((row) => row.id === decemberLedgerId)).toBe(true);
    expect(reversed.removedMoneyIds).toContain(novemberLedgerId);
  });

  it('reverses a legacy commitment payment by its deterministic ledger ID when source metadata is missing', () => {
    const ws = makeBaseWorkspace();
    const paymentId = 'legacy-home-payment';
    const ledgerId = `salary-expense-legacy-home-commitment-2026-11-${paymentId}`;
    const commitment: FinanceRecord = {
      id: 'legacy-home-commitment',
      title: 'مصاريف المنزل الكويت',
      amount: '150.000',
      currency: 'KWD',
      date: '2026-11-28',
      status: 'active',
      plannerType: 'commitment',
      recurrence: 'monthly',
      occurrences: {
        '2026-11': {
          status: 'partial',
          actualAmount: '92.910',
          payments: [{
            id: paymentId,
            amount: '92.910',
            date: '2026-11-29',
          }],
        },
      },
    };
    ws.commitments = [commitment];
    ws.money.push({
      id: ledgerId,
      title: commitment.title,
      amount: '92.910',
      currency: 'KWD',
      date: '2026-11-29',
      status: 'completed',
      kind: 'expense',
      accountId: 'acc-kw',
    });

    const reversed = reverseSalaryPlannerPayment(ws, {
      sourceRecord: commitment,
      month: '2026-11',
    });

    expect(reversed.nextWorkspace.commitments[0].amount).toBe('150.000');
    expect(reversed.nextWorkspace.commitments[0].occurrences?.['2026-11']).toBeUndefined();
    expect(reversed.nextWorkspace.money.some((row) => row.id === ledgerId)).toBe(false);
    expect(reversed.removedMoneyIds).toContain(ledgerId);
  });
});
