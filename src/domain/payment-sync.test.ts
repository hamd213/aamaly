import { describe, expect, it } from 'vitest';
import {
  computeAccountBalances,
  computePropertyFinancials,
  computeSalaryMonthKpis,
  computeSalaryVarianceReport,
  type FinanceRecord,
} from './finance-selectors';
import {
  applyEgyptItemPayment,
  applyHouseholdItemPayment,
  applyInstallmentPayment,
  applySalaryPlannerPayment,
  buildCommitmentRecords,
  buildExternalTableCommitments,
  computeAssetPaymentSummary,
  computeCommitmentSummaryTotals,
  computeInstallmentPaymentState,
  resolveOccurrenceForDueDate,
  reverseInstallmentPayment,
  reverseSalaryPlannerPayment,
  syncPropertyChargePayment,
  type HouseholdExpenseLike,
  type WorkspacePaymentSlice,
} from './payment-sync';
import type { EgyptTransferItem } from './egypt-transfer';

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
    expect(paid.occurrences?.['2026-11']?.actualAmount).toBe('30000.000');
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
});
