import { useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Banknote,
  Check,
  Download,
  FileText,
  GripVertical,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  computeSalaryMonthKpis,
  computeSalaryVarianceReport,
  getPropertyScheduleHeads,
  isBankImportedMoneyMovement,
  isCardFeeRecord,
  isManagedCardFeeRecord,
  isZeroDebtCardRepaymentPlanRow,
  readCreditCardStore,
  removeOrphanedGoalPlanRows,
  resolveInstallmentOwnerShare,
  sumMoneyValues,
  shiftYearMonth,
  type FinanceRecord,
  type SalaryVarianceRow,
} from '../../../domain/finance-selectors';
import {
  isEgyptBankAccount,
  isSalaryEgyptTransferRow,
  pickDefaultBankAccount,
  type BankAccountOption,
} from '../../../domain/table-payment-posting';
import {
  applyHouseholdExpensesToSalaryMonthItems,
  applySalaryPlannerPayment,
  computeInstallmentPaymentState,
  reverseSalaryPlannerPayment,
  type WorkspacePaymentSlice,
} from '../../../domain/payment-sync';
import {
  addDaysToIsoDate,
  EMPLOYMENT_PROFILE_STORAGE_KEY,
  isValidIsoDate,
} from '../../../domain/employment';
import {
  buildBudgetPlanExcelBlob,
  buildBudgetPlanPdfBlob,
  buildLeaveEntitlementFormPdfBlob,
  buildStyledSheetsExcelBlob,
  buildStyledTablePdfBlob,
  type StyledExcelSheetSpec,
  type StyledPdfSummaryMetric,
  type StyledPdfTableRow,
} from '../../../lib/styled-export';
import { recordDeletedIds } from '../../../lib/cloud-sync';
import { c, CREDIT_CARDS_KEY, KUWAIT_OFFICIAL_HOLIDAYS } from '../constants';
import type { CreditCardAccount, CreditCardMove, RecordItem } from '../types';
import { currencyFormat, shareOrDownloadFile, today } from '../utils';
import { readHouseholdMonthSummary, readHouseholdStoreSnapshot } from '../storage';
import type { WorkspaceController } from '../hooks/useWorkspaceController';
import { EmploymentDecisionPlanner } from '../components/EmploymentDecisionPlanner';

export function SalaryPlannerSection({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    language,
    rtl,
    text,
    cfg,
    salarySubview,
    all,
    setAll,
    records,
    salaryDay,
    egpToKwd,
    usdToKwd,
    fxUpdatedAt,
    convertSalaryItemToKwd,
    planningMonth,
    availableBalances,
    accountReconciliation,
    unlinkedMoneyTotals,
    incompleteTransferCount,
    salaryLineOrder,
    draggedSalaryLine,
    setDraggedSalaryLine,
    reorderSalaryLine,
    varianceFilter,
    setVarianceFilter,
    editingVarianceKey,
    setEditingVarianceKey,
    varianceActualDraft,
    setVarianceActualDraft,
    salaryPaymentTarget,
    setSalaryPaymentTarget,
    bankAccountOptions,
    notice,
    setNotice,
    modal,
    setModal,
    editing,
    setEditing,
    salaryDraft,
    setSalaryDraft,
    openSalaryCreate,
    saveSalary,
    commitmentCategories,
    setCommitmentCategories,
    newCommitmentCategory,
    setNewCommitmentCategory,
  } = ctrl;

  const currentMonthForRange = today().slice(0, 7);
  const householdDiagnosticMonths = (() => {
    const firstMonth = tableStartMonth <= tableEndMonth ? tableStartMonth : tableEndMonth;
    const lastMonth = tableStartMonth <= tableEndMonth ? tableEndMonth : tableStartMonth;
    const months: string[] = [];
    let cursor = firstMonth;
    while (cursor <= lastMonth && months.length < 36) {
      months.push(cursor);
      cursor = shiftYearMonth(cursor, 1);
    }
    return months;
  })();
  const householdPaymentDiagnostics = (() => {
    const snapshot = readHouseholdStoreSnapshot();
    const normalizeDiagnosticDate = (value: unknown) => {
      if (typeof value !== 'string') return '';
      const match = value.trim().match(/^(\\d{4})-(\\d{2})-(\\d{2})(?=$|[T\\s])/);
      if (!match) return '';
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const parsed = new Date(Date.UTC(year, month - 1, day));
      return parsed.getUTCFullYear() === year &&
        parsed.getUTCMonth() === month - 1 &&
        parsed.getUTCDate() === day
        ? `${match[1]}-${match[2]}-${match[3]}`
        : '';
    };
    const cycleMonth = (value: string) => {
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return '';
      const [year, month, day] = value.split('-').map(Number);
      const start = new Date(year, month - 1 - (day < 28 ? 1 : 0), 1);
      return start.getFullYear() + '-' + String(start.getMonth() + 1).padStart(2, '0');
    };
    return (snapshot?.items ?? []).flatMap((rawItem, itemIndex) => {
      const item = rawItem as {
        id?: string; month?: string; date?: string; amount?: number | string;
        currency?: string; category?: string; status?: string; accountId?: string; ledgerEntryId?: string;
        title?: string; name?: string; merchant?: string; storeName?: string;
        description?: string; details?: string; receipt?: { merchant?: string };
        payments?: Array<{
          id?: string; amount?: number | string; date?: string; accountId?: string;
          ledgerEntryId?: string; accountCurrency?: string; accountDebitAmount?: number | string;
        }>;
      };
      const itemDate = normalizeDiagnosticDate(item.date);
      const itemMonth = typeof item.month === 'string' && /^\\d{4}-\\d{2}$/.test(item.month)
        ? item.month : cycleMonth(itemDate);
      const itemTitle = item.title || item.name || item.merchant || item.storeName ||
        item.receipt?.merchant || item.description || item.details || item.category || 'مصروف بدون وصف';
      const payments = Array.isArray(item.payments) ? item.payments : [];
      const rows = payments.length
        ? payments.map((payment, paymentIndex) => {
            const paymentDate = normalizeDiagnosticDate(payment?.date);
            return {
              key: String(payment?.id || item.id || itemIndex) + ':' + paymentIndex,
              itemId: item.id || '—',
              paymentId: payment?.id || '—',
              title: itemTitle,
              category: item.category || '—',
              itemDate: itemDate || '—',
              itemMonth: itemMonth || '—',
              amount: Number(String(payment?.amount ?? 0).replace(/,/g, '')) || 0,
              amountCurrency: item.currency || 'KWD',
              amountKwd: (String(payment?.accountCurrency || '').toUpperCase() === 'KWD' && Number(payment?.accountDebitAmount) > 0)
                ? Number(payment?.accountDebitAmount)
                : (String(item.currency || 'KWD').toUpperCase() === 'KWD'
                  ? (Number(String(payment?.amount ?? 0).replace(/,/g, '')) || 0)
                  : (String(item.currency || '').toUpperCase() === 'EGP' && egpToKwd
                    ? (Number(String(payment?.amount ?? 0).replace(/,/g, '')) || 0) * egpToKwd
                    : 0)),
              paymentDate: paymentDate || 'غير مسجل',
              paymentCycle: paymentDate ? cycleMonth(paymentDate) : (itemMonth || 'غير محدد'),
              dateSource: paymentDate ? 'تاريخ الدفعة' : 'دورة بند الميزانية (تاريخ الدفعة غير مسجل)',
              accountId: payment?.accountId || '—',
              ledgerEntryId: payment?.ledgerEntryId || '—',
              accountDebit: payment?.accountDebitAmount ?? '—',
              accountCurrency: payment?.accountCurrency || item.currency || 'KWD',
            };
          })
        : item.status === 'paid'
          ? [{
              key: String(item.id || itemIndex) + ':legacy',
              itemId: item.id || '—',
              paymentId: 'دفعة قديمة بلا سجل تفصيلي',
              title: itemTitle,
              category: item.category || '—',
              itemDate: itemDate || '—',
              itemMonth: itemMonth || '—',
              amount: Number(String(item.amount ?? 0).replace(/,/g, '')) || 0,
              amountCurrency: item.currency || 'KWD',
              amountKwd: String(item.currency || 'KWD').toUpperCase() === 'KWD'
                ? (Number(String(item.amount ?? 0).replace(/,/g, '')) || 0)
                : (String(item.currency || '').toUpperCase() === 'EGP' && egpToKwd
                  ? (Number(String(item.amount ?? 0).replace(/,/g, '')) || 0) * egpToKwd
                  : 0),
              paymentDate: 'غير متاح',
              paymentCycle: itemMonth || 'غير محدد',
              dateSource: 'الدورة المحفوظة للبند (لا يوجد تاريخ دفع)',
              accountId: item.accountId || '—',
              ledgerEntryId: item.ledgerEntryId || '—',
              accountDebit: '—',
              accountCurrency: item.currency || 'KWD',
            }]
          : [];
      return rows;
    }).filter(row =>
      householdDiagnosticMonths.includes(row.paymentCycle) ||
      householdDiagnosticMonths.includes(row.itemMonth) ||
      householdDiagnosticMonths.some(month => row.paymentDate.startsWith(month))
    );
  })();
  const householdDiagnosticTotals = householdDiagnosticMonths.map(month => ({
    month,
    total: householdPaymentDiagnostics
      .filter(row => row.paymentCycle === month)
      .reduce((sum, row) => sum + row.amountKwd, 0),
    count: householdPaymentDiagnostics.filter(row => row.paymentCycle === month).length,
  }));
  const [tableStartMonth, setTableStartMonth] = useState(() => shiftYearMonth(currentMonthForRange, -1));
  const [tableEndMonth, setTableEndMonth] = useState(currentMonthForRange);
  const [partialPromptTarget, setPartialPromptTarget] = useState<{
    month: string;
    candidates: RecordItem[];
    targetType: 'income' | 'commitment';
    title: string;
    currency: string;
    plannedTotal: number;
    alreadyPaid: number;
    remaining: number;
    householdSyncedPaid?: number;
    householdSyncedUnpaid?: number;
  } | null>(null);

  if (salarySubview === 'end-service') {
    return (
      <section className={'aw-workspace aw-' + cfg.accent + ' sp-salary-screen'} dir={rtl ? 'rtl' : 'ltr'}>
        <header className="sp-hero">
          <div className="sp-hero-copy">
            <span className="sp-hero-eyebrow">{text(c('تخطيط الحقوق الوظيفية', 'EMPLOYMENT ENTITLEMENTS'))}</span>
            <div className="sp-hero-title-row">
              <span className="sp-hero-icon" aria-hidden="true">
                <ShieldCheck size={20} strokeWidth={2.1} />
              </span>
              <h1>{text(c('نهاية الخدمة', 'End of service'))}</h1>
            </div>
            <p>
              {text(
                c(
                  'احسب مستحقات نهاية الخدمة ورصيد الإجازات والسيولة المتوقعة في صفحة مستقلة ومنظمة.',
                  'Estimate end-of-service benefits, annual leave balance, and projected liquidity in one focused workspace.'
                )
              )}
            </p>
          </div>
        </header>
        <EmploymentDecisionPlanner all={all} language={language} salaryDay={salaryDay} egpToKwd={egpToKwd} />
      </section>
    );
  }

  // Only pending (not-yet-posted) ledger expenses belong in the budget plan.
  // Completed expenses in `all.money` are already deducted from account balances and are surfaced
  // separately in the Planned vs. Actual Variance Report as unplanned ledger spending so they never
  // inflate "إجمالي المدفوع الفعلي" when the user has not checked off budget items.
  const ledgerExpenseItems: RecordItem[] = (all.money ?? [])
    .filter(
      row =>
        !row.isDemo &&
        row.kind === 'expense' &&
        row.status === 'pending' &&
        !row.sourceSalaryId &&
        !row.sourceInstallmentId &&
        !row.sourceDownPaymentId &&
        !row.sourceEgyptItemId &&
        !row.sourceHouseholdItemId &&
        !isBankImportedMoneyMovement(row)
    )
    .map(row => ({
      ...row,
      plannerType: 'commitment' as const,
      plannerCategory: row.category || 'مصروف',
      recurrence: 'once' as const,
      startDate: row.date,
      dueDay: Number((row.date || '').slice(-2)) || 1,
      priority: 'essential' as const,
      status: 'expected',
    }));
  const activeCardStore = readCreditCardStore();
  const activeGoalRows = (all.goals ?? []) as unknown as FinanceRecord[];
  const manualCommitmentItems = removeOrphanedGoalPlanRows(
    (all.commitments ?? []).filter(
      row => !row.isDemo && !isZeroDebtCardRepaymentPlanRow(row as unknown as FinanceRecord, activeCardStore)
    ) as unknown as FinanceRecord[],
    activeGoalRows
  ).map(row => ({
    ...(row as unknown as RecordItem),
    plannerType: 'commitment' as const,
    plannerCategory: row.category || row.plannerCategory || 'أخرى',
    recurrence: row.recurrence || 'once',
    startDate: row.startDate || row.date,
    dueDay: row.dueDay || Number((row.date || '').slice(-2)) || 1,
    priority: row.priority || 'essential',
    status: row.status === 'paid' ? 'paid' : row.status === 'partial' ? 'partial' : 'expected',
  }));
  const salaryItemsRaw = [
    ...new Map(
      [
        ...(removeOrphanedGoalPlanRows(
          records.filter(
            r => !r.isDemo && !isZeroDebtCardRepaymentPlanRow(r as unknown as FinanceRecord, activeCardStore)
          ) as unknown as FinanceRecord[],
          activeGoalRows
        ) as unknown as RecordItem[]),
        ...ledgerExpenseItems,
        ...manualCommitmentItems,
      ].map(r => [r.id, r] as const)
    ).values(),
  ]
    .map(r =>
      r.plannerType
        ? r
        : {
            ...r,
            plannerType: r.title.includes('راتب') ? ('income' as const) : ('commitment' as const),
            recurrence: 'monthly' as const,
            startDate: r.date,
            dueDay: Number(r.date.slice(-2)) || 1,
          }
    )
    .map(convertSalaryItemToKwd);

  // The employment profile is the single source of truth for salary and annual leave.
  // Legacy manually-entered salary rows remain visible until the user deletes them.
  type SalaryLeaveEntry = { id: string; startDate: string; endDate: string; days: string; type: 'annual' | 'official'; name?: string };
  let salaryLeaveEntries: SalaryLeaveEntry[] = [];
  let salaryBasicSalary = 0;
  let salaryFixedAllowances = 0;
  let salaryTotalWage = 0;
  let salaryDailyLeaveRate = 0;
  let salaryServiceStartDate = '';
  let salaryTargetEndDate = '';
  const eosSalaryItems: RecordItem[] = [];
  try {
    const raw = localStorage.getItem(EMPLOYMENT_PROFILE_STORAGE_KEY);
    const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (saved) {
      salaryBasicSalary = Math.max(0, parseFlexibleNumber(String(saved.basicSalary ?? 0)));
      salaryFixedAllowances = Math.max(0, parseFlexibleNumber(String(saved.fixedAllowances ?? 0)));
      salaryTotalWage = sumMoneyValues([salaryBasicSalary, salaryFixedAllowances]);
      salaryServiceStartDate = isValidIsoDate(String(saved.serviceStartDate || '')) ? String(saved.serviceStartDate) : '';
      salaryTargetEndDate = isValidIsoDate(String(saved.targetEndDate || '')) ? String(saved.targetEndDate) : '';
      const serviceStart = salaryServiceStartDate || today();
      const legacyStart = String(saved.vacationStart || '');
      const legacyEnd = String(saved.vacationEnd || legacyStart);
      const userLeaveEntries: SalaryLeaveEntry[] =
        Array.isArray(saved.vacations) && saved.vacations.length
          ? (saved.vacations as SalaryLeaveEntry[])
          : isValidIsoDate(legacyStart) && isValidIsoDate(legacyEnd)
            ? [{ id: 'legacy-leave', startDate: legacyStart, endDate: legacyEnd, days: String(saved.vacationDays ?? '0'), type: 'annual' }]
            : [];
      salaryLeaveEntries = [
        ...userLeaveEntries,
        ...KUWAIT_OFFICIAL_HOLIDAYS.map(item => {
          const overriddenDate =
            saved.officialHolidayOverrides && typeof saved.officialHolidayOverrides === 'object'
              ? String((saved.officialHolidayOverrides as Record<string, unknown>)[item.id] || item.startDate)
              : item.startDate;
          return { id: item.id, startDate: overriddenDate, endDate: overriddenDate, days: item.days, type: 'official' as const, name: item.name };
        }),
      ];
      if (salaryTotalWage > 0) {
        eosSalaryItems.push({
          id: 'eos-profile-monthly-income',
          title: 'الراتب الشامل من نهاية الخدمة',
          amount: salaryTotalWage.toFixed(3),
          currency: 'KWD',
          date: serviceStart,
          startDate: serviceStart,
          status: 'expected',
          details: 'مصدر تلقائي من موديول نهاية الخدمة',
          related: 'employment-profile',
          plannerType: 'income',
          plannerCategory: 'راتب',
          recurrence: 'monthly',
          dueDay: salaryDay,
          priority: 'essential',
          sourceSalaryId: 'eos-profile',
        });
      }
      // Annual leave is counted as working days: Friday is excluded; Saturday remains a workday.
      // Leave pay is advanced in the salary month immediately before the leave starts.
      salaryDailyLeaveRate = (salaryBasicSalary > 0 ? salaryBasicSalary : salaryTotalWage) / 26;
    }
  } catch {
    /* Keep the salary plan usable if the employment profile is unavailable. */
  }
  salaryItemsRaw.push(...eosSalaryItems);
  const seenSalarySignatures = new Set<string>();
  const salaryItems = salaryItemsRaw.filter(item => {
    const cardFeeOnce = item.recurrence === 'once' && isCardFeeRecord(item);
    const sig = [
      item.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase(),
      item.plannerType || 'commitment',
      item.currency,
      item.recurrence || 'once',
      item.recurrence === 'once' ? (cardFeeOnce ? (item.date || '').slice(0, 7) : item.date || '') : String(item.dueDay || 1),
      parseFlexibleNumber(item.amount || 0).toFixed(3),
    ].join('|');
    if (seenSalarySignatures.has(sig)) return false;
    seenSalarySignatures.add(sig);
    return true;
  });

  const salaryMonthForDueDate = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
    const [year, month, day] = date.split('-').map(Number);
    const target = new Date(year, month - 1 - (day <= salaryDay ? 1 : 0), 1);
    return target.getFullYear() + '-' + String(target.getMonth() + 1).padStart(2, '0');
  };
  const isDueInPlanningMonthOrOverdue = (date: string, targetMonth: string) => {
    const dueMonth = salaryMonthForDueDate(date);
    return dueMonth === targetMonth || (targetMonth === planningMonth && Boolean(dueMonth) && dueMonth < planningMonth);
  };
  const getInstallmentSalaryItems = (targetMonth: string): RecordItem[] => {
    const wealthList = (all.wealth ?? []) as unknown as FinanceRecord[];
    const todayIso = today();
    const scheduled = (all.installments ?? [])
      .filter(row => !row.isDemo)
      .flatMap(row => {
        const dueMonth = isCardFeeRecord(row) ? (row.date || '').slice(0, 7) : salaryMonthForDueDate(row.date);
        const isExactMonth = dueMonth === targetMonth;
        const isOverdueCarry = targetMonth === planningMonth && Boolean(dueMonth) && dueMonth < planningMonth;
        if (!isExactMonth && !isOverdueCarry) return [];
        const { share, ownershipPercent } = resolveInstallmentOwnerShare(row as unknown as FinanceRecord, wealthList);
        const state = computeInstallmentPaymentState(row as unknown as FinanceRecord, share, todayIso, salaryDay);
        const paidOccurrence = row.occurrences?.[targetMonth];
        // Carry over prior overdue installments ONLY while still unpaid; always show exact-month installments (paid/partial/due)
        if (!isExactMonth && state.isOwnerPaid && paidOccurrence?.status !== 'paid') return [];
        const isPaid = state.isOwnerPaid || paidOccurrence?.status === 'paid';
        const isPartial = !isPaid && (state.isOwnerPartial || paidOccurrence?.status === 'partial');
        const resolvedActual = isPaid
          ? paidOccurrence?.actualAmount || state.ownerPaid.toFixed(3)
          : isPartial
            ? state.ownerPaid > 0.0005
              ? state.ownerPaid.toFixed(3)
              : paidOccurrence?.actualAmount
            : undefined;
        const kwdPaymentsSum = (row.payments ?? [])
          .filter(
            p =>
              (p.payer ?? 'owner') === 'owner' &&
              (p.accountCurrency || '').toUpperCase() === 'KWD' &&
              parseFlexibleNumber(p.accountDebitAmount || 0) > 0
          )
          .reduce((s, p) => sumMoneyValues([s, parseFlexibleNumber(p.accountDebitAmount || 0)]), 0);
        const resolvedActualKwd =
          paidOccurrence?.lockedKwdAmount || (kwdPaymentsSum > 0.0005 ? kwdPaymentsSum.toFixed(3) : undefined);
        return [
          {
            ...row,
            sourceInstallmentId: row.id,
            amount: state.ownerAmount.toFixed(3),
            actualAmount: resolvedActual,
            actualAmountKwd: resolvedActualKwd,
            paidDate: paidOccurrence?.paidDate || (isPaid ? row.paidDate : undefined),
            accountId: paidOccurrence?.accountId || (isPaid || isPartial ? row.accountId : undefined),
            plannerType: 'commitment' as const,
            plannerCategory: row.scheduleType === 'association' ? 'جمعية' : 'قسط',
            recurrence: 'once' as const,
            startDate: row.date,
            dueDay: Number(row.date.slice(-2)) || 1,
            status: isPaid ? 'paid' : isPartial ? 'partial' : 'expected',
            details: [row.details, share < 1 ? `نصيبك ${ownershipPercent}%` : '', 'مُدرج تلقائياً من جدول الأقساط']
              .filter(Boolean)
              .join(' · '),
          },
        ];
      });
    const downPayments: RecordItem[] = getPropertyScheduleHeads(all.installments ?? [])
      .filter(row => row.scheduleId)
      .flatMap(row => {
        const date = row.downPaymentDate || row.date;
        const { share } = resolveInstallmentOwnerShare(row as unknown as FinanceRecord, wealthList);
        const amount = sumMoneyValues([parseFlexibleNumber(row.downPayment || 0) * share]);
        const paidOccurrence = row.occurrences?.['dp:' + targetMonth] ?? row.occurrences?.[targetMonth];
        const dueMonth = date ? salaryMonthForDueDate(date) : '';
        const isExactMonth = dueMonth === targetMonth;
        const isPaid = row.downPaymentStatus === 'paid' || paidOccurrence?.status === 'paid';
        if (!date || !isDueInPlanningMonthOrOverdue(date, targetMonth) || amount <= 0) return [];
        if (isPaid && !isExactMonth && paidOccurrence?.status !== 'paid') return [];
        return [
          {
            ...row,
            related: row.related || row.title,
            id: 'down-payment-plan-' + row.id,
            title: 'مقدم العقار · ' + row.title,
            amount: amount.toFixed(3),
            actualAmount: isPaid ? paidOccurrence?.actualAmount || amount.toFixed(3) : undefined,
            paidDate: paidOccurrence?.paidDate || (isPaid ? date : undefined),
            accountId: paidOccurrence?.accountId,
            date,
            plannerType: 'commitment' as const,
            plannerCategory: 'مقدم عقار',
            recurrence: 'once' as const,
            startDate: date,
            dueDay: Number(date.slice(-2)) || 1,
            status: isPaid ? 'paid' : 'expected',
            sourceDownPaymentId: row.scheduleId || row.id,
            details: 'مُدرج تلقائياً من مقدم جدول الأقساط',
          },
        ];
      });
    const propertyChargeItems: RecordItem[] = getPropertyScheduleHeads(all.installments ?? [])
      .filter(row => Boolean(row.scheduleId))
      .flatMap(headRow => {
        const scheduleId = headRow.scheduleId || headRow.id;
        const hasExplicitMaintenanceRow = (all.installments ?? []).some(
          item => (item.scheduleId || item.id) === scheduleId && item.rowType === 'maintenance'
        );
        const { share } = resolveInstallmentOwnerShare(headRow as unknown as FinanceRecord, wealthList);
        const charges = [
          {
            type: 'adminFees' as const,
            amount: headRow.adminFees,
            date: headRow.adminFeesDate || headRow.date,
            status: headRow.adminFeesStatus || 'paid',
            title: 'المصاريف الإدارية للعقار',
            category: 'مصاريف إدارية للعقار',
          },
          {
            type: 'insurance' as const,
            amount: headRow.insuranceFee,
            date: headRow.insuranceDate || headRow.date,
            status: headRow.insuranceStatus || 'upcoming',
            title: 'تأمين العقار',
            category: 'تأمين عقار',
          },
          {
            type: 'maintenanceDeposit' as const,
            amount: headRow.maintenanceDeposit,
            date: headRow.maintenanceDate || headRow.date,
            status: headRow.maintenanceDepositStatus || 'upcoming',
            title: 'وديعة الصيانة',
            category: 'وديعة صيانة',
          },
        ];
        return charges.flatMap(charge => {
          if (charge.type === 'maintenanceDeposit' && hasExplicitMaintenanceRow) return [];
          const rawAmt = parseFlexibleNumber(charge.amount || 0);
          if (rawAmt <= 0 || !charge.date || !isDueInPlanningMonthOrOverdue(charge.date, targetMonth)) return [];
          const chargeOccKey = 'charge:' + charge.type + ':' + targetMonth;
          const paidOccurrence = headRow.occurrences?.[chargeOccKey] ?? headRow.occurrences?.[targetMonth];
          const isPaid = charge.status === 'paid' || paidOccurrence?.status === 'paid';
          const isExactMonth = salaryMonthForDueDate(charge.date) === targetMonth;
          if (isPaid && !isExactMonth && paidOccurrence?.status !== 'paid') return [];
          const scaledChargeAmount = sumMoneyValues([rawAmt * share]).toFixed(3);
          return [
            {
              ...headRow,
              id: 'property-charge-plan-' + charge.type + '-' + scheduleId,
              title: charge.title + ' · ' + headRow.title,
              amount: scaledChargeAmount,
              date: charge.date,
              startDate: charge.date,
              dueDay: Number(charge.date.slice(-2)) || 1,
              plannerType: 'commitment' as const,
              plannerCategory: charge.category,
              recurrence: 'once' as const,
              sourcePropertyChargeId: scheduleId,
              sourcePropertyChargeType: charge.type,
              related: headRow.related || headRow.title,
              status: isPaid ? 'paid' : 'expected',
              actualAmount: isPaid ? paidOccurrence?.actualAmount || scaledChargeAmount : undefined,
              paidDate: paidOccurrence?.paidDate || (isPaid ? charge.date : undefined),
              accountId: paidOccurrence?.accountId,
              details: 'مُدرج تلقائياً من تفاصيل تكاليف العقار',
            },
          ];
        });
      });
    // Warba has a flexible monthly repayment, not a pre-generated fixed installment schedule.
    // Forecast the monthly cap against the rolling balance, carrying forward any extra payment.
    let warbaItems: RecordItem[] = [];
    try {
      const cardRaw = localStorage.getItem(CREDIT_CARDS_KEY);
      const cardData = cardRaw ? (JSON.parse(cardRaw) as { cards?: CreditCardAccount[]; moves?: CreditCardMove[] }) : {};
      const warba = cardData.cards?.find(card => card.id === 'warba-credit');
      if (warba && warba.active !== false && warba.repaymentScheduleCreated === true) {
        const configuredMonthlyCap = Number(warba.monthlyCap);
        const monthlyCap = Number.isFinite(configuredMonthlyCap) && configuredMonthlyCap > 0 ? configuredMonthlyCap : 166.667;
        const moves = (cardData.moves ?? [])
          .filter(move => move.cardId === 'warba-credit')
          .sort((a, b) => a.date.localeCompare(b.date));
        const currentMonth = today().slice(0, 7);
        const targetIsFuture = targetMonth >= currentMonth;
        const netBefore = (month: string) =>
          moves
            .filter(move => move.date.slice(0, 7) < month)
            .reduce((sum, move) => sum + (move.kind === 'purchase' ? move.amount : -move.amount), 0);
        const monthParts = (month: string) => {
          const monthMoves = moves.filter(move => move.date.slice(0, 7) === month);
          return {
            purchases: monthMoves.filter(move => move.kind === 'purchase').reduce((sum, move) => sum + move.amount, 0),
            payments: monthMoves.filter(move => move.kind === 'payment').reduce((sum, move) => sum + move.amount, 0),
          };
        };
        let forecastPaidAhead = 0;
        if (targetIsFuture) {
          const [cy, cm] = currentMonth.split('-').map(Number);
          const [ty, tm] = targetMonth.split('-').map(Number);
          const span = Math.max(0, (ty - cy) * 12 + tm - cm);
          for (let offset = 0; offset < span; offset++) {
            const d = new Date(cy, cm - 1 + offset, 1);
            const month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
            const parts = monthParts(month);
            const opening = Math.max(0, netBefore(month) - forecastPaidAhead);
            const required = Math.min(Math.max(0, opening + parts.purchases), monthlyCap);
            forecastPaidAhead += Math.max(0, required - parts.payments);
          }
        }
        const parts = monthParts(targetMonth);
        const opening = Math.max(0, netBefore(targetMonth) - forecastPaidAhead);
        const required = Math.min(Math.max(0, opening + parts.purchases), monthlyCap);
        const dueDate = targetMonth + '-26';
        const common = {
          currency: 'KWD',
          date: dueDate,
          status: 'expected',
          related: 'credit-card-obligation:warba-credit:flexible',
          sourceCardId: 'warba-credit',
          category: 'سداد فيزا وربة',
          plannerType: 'commitment' as const,
          plannerCategory: 'سداد بطاقة ائتمانية',
          recurrence: 'once' as const,
          startDate: dueDate,
          dueDay: 26,
          priority: 'essential' as const,
        };
        // Actual card payments already exist as linked money-ledger expenses. Only add
        // the unpaid forecast here, otherwise the same payment is deducted twice.
        warbaItems = [
          ...(required > parts.payments + 0.0005
            ? [
                {
                  ...common,
                  id: 'warba-card-expected-' + targetMonth,
                  title: 'السداد المتوقع لفيزا وربة',
                  amount: (required - parts.payments).toFixed(3),
                  details: 'المتبقي من الحد المطلوب لهذا الشهر بعد خصم السداد الفعلي',
                },
              ]
            : []),
        ];
      }
    } catch {
      /* Keep the salary projection available if card storage is unreadable. */
    }
    return [...scheduled, ...downPayments, ...propertyChargeItems, ...warbaItems].map(convertSalaryItemToKwd);
  };

  const nextMonth = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const next = new Date(year, monthNumber, 1);
    return next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0');
  };
  const occursInMonth = (r: RecordItem, targetMonth = planningMonth) => {
    const start = r.startDate || r.date;
    const end = r.endDate || '9999-12-31';
    const isCommitment = r.plannerType === 'commitment';
    const dueMonth = isCommitment && Number(r.dueDay || 1) <= salaryDay ? nextMonth(targetMonth) : targetMonth;
    const dueMonthEnd = new Date(Number(dueMonth.slice(0, 4)), Number(dueMonth.slice(5, 7)), 0).getDate();
    const dueDate = dueMonth + '-' + String(Math.min(Number(r.dueDay || 1), dueMonthEnd)).padStart(2, '0');
    if (isManagedCardFeeRecord(r) || (r.recurrence === 'once' && isCardFeeRecord(r))) {
      return (r.date || start).slice(0, 7) === targetMonth;
    }
    if (r.recurrence === 'once')
      return isCommitment
        ? (r.status !== 'paid' && isDueInPlanningMonthOrOverdue(r.date || start, targetMonth)) ||
            salaryMonthForDueDate(r.date || start) === targetMonth
        : (r.date || start).slice(0, 7) === targetMonth;
    if (dueDate < start || dueDate > end) return false;
    if (r.recurrence === 'yearly') return start.slice(5, 7) === dueMonth.slice(5, 7);
    return true;
  };

  const annualLeaveRanges = salaryLeaveEntries.filter(
    leave => leave.type === 'annual' && isValidIsoDate(leave.startDate) && isValidIsoDate(leave.endDate) && leave.endDate >= leave.startDate
  );
  const officialHolidayRanges = salaryLeaveEntries.filter(
    leave => leave.type === 'official' && isValidIsoDate(leave.startDate) && isValidIsoDate(leave.endDate) && leave.endDate >= leave.startDate
  );
  const isPaidWorkday = (isoDate: string) => new Date(isoDate + 'T12:00:00Z').getUTCDay() !== 5;
  const isOfficialHoliday = (isoDate: string) => officialHolidayRanges.some(item => isoDate >= item.startDate && isoDate <= item.endDate);
  const isAnnualLeaveWorkday = (isoDate: string) => isPaidWorkday(isoDate) && !isOfficialHoliday(isoDate);
  const countWorkdaysInRange = (startDate: string, endDate: string) => {
    let count = 0;
    for (let cursor = startDate; cursor <= endDate; cursor = addDaysToIsoDate(cursor, 1)) {
      if (isAnnualLeaveWorkday(cursor)) count++;
    }
    return count;
  };
  const countPaidWorkdaysInRange = (startDate: string, endDate: string) => {
    let count = 0;
    for (let cursor = startDate; cursor <= endDate; cursor = addDaysToIsoDate(cursor, 1)) {
      if (isPaidWorkday(cursor)) count++;
    }
    return count;
  };
  const officialPaidLeaveWorkdaysByMonth = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const monthStart = month + '-01';
    const monthEnd = month + '-' + String(lastDay).padStart(2, '0');
    const dates = new Set<string>();
    for (const holiday of officialHolidayRanges) {
      const start = holiday.startDate > monthStart ? holiday.startDate : monthStart;
      const end = holiday.endDate < monthEnd ? holiday.endDate : monthEnd;
      if (end < start) continue;
      for (let cursor = start; cursor <= end; cursor = addDaysToIsoDate(cursor, 1)) {
        if (isPaidWorkday(cursor) && annualLeaveRanges.some(leave => cursor >= leave.startDate && cursor <= leave.endDate)) dates.add(cursor);
      }
    }
    return dates.size;
  };
  const countAnnualLeaveEligibleWorkdaysInMonth = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    let count = 0;
    for (let cursor = month + '-01'; cursor <= month + '-' + String(lastDay).padStart(2, '0'); cursor = addDaysToIsoDate(cursor, 1)) {
      if (isAnnualLeaveWorkday(cursor)) count++;
    }
    return count;
  };
  const annualLeaveWorkdaysByMonth = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const monthStart = month + '-01';
    const monthEnd = month + '-' + String(lastDay).padStart(2, '0');
    const dates = new Set<string>();
    for (const leave of annualLeaveRanges) {
      const start = leave.startDate > monthStart ? leave.startDate : monthStart;
      const end = leave.endDate < monthEnd ? leave.endDate : monthEnd;
      if (end < start) continue;
      for (let cursor = start; cursor <= end; cursor = addDaysToIsoDate(cursor, 1)) {
        if (isAnnualLeaveWorkday(cursor)) dates.add(cursor);
      }
    }
    return dates.size;
  };
  const previousCalendarMonth = (month: string) => {
    const [year, monthNumber] = month.split('-').map(Number);
    const date = new Date(year, monthNumber - 2, 1);
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
  };
  const resolveSalaryMonthItems = (targetMonth: string, currencyFilter?: string): RecordItem[] => {
    const manual = salaryItems
      .filter(
        row =>
          !row.isDemo &&
          (!currencyFilter || row.currency === currencyFilter || (currencyFilter === 'KWD' && row.currency === 'USD' && usdToKwd)) &&
          occursInMonth(row, targetMonth)
      )
      .map(row => {
        const occurrence = row.occurrences?.[targetMonth];
        const legacyLedger = (all.money ?? []).find(
          entry => entry.sourceSalaryId === row.id && !entry.sourceSalaryMonth && (entry.date || '').slice(0, 7) === targetMonth
        );
        const resolvedStatus =
          occurrence?.status ??
          (legacyLedger ? (row.plannerType === 'income' ? 'received' : 'paid') : row.recurrence === 'once' ? row.status : 'expected');
        const isPosted = resolvedStatus === 'received' || resolvedStatus === 'paid' || resolvedStatus === 'partial';
        const occActualRaw = occurrence?.actualAmount;
        const occKwdDebitSum = (occurrence?.payments ?? [])
          .filter(p => (p.accountCurrency || '').toUpperCase() === 'KWD' && parseFlexibleNumber(p.accountDebitAmount || 0) > 0)
          .reduce((s, p) => sumMoneyValues([s, parseFlexibleNumber(p.accountDebitAmount || 0)]), 0);
        const resolvedLockedKwd =
          occurrence?.lockedKwdAmount || (occKwdDebitSum > 0.0005 ? occKwdDebitSum.toFixed(3) : undefined);
        const occActual =
          occActualRaw !== undefined && occActualRaw !== null && String(occActualRaw).trim() !== ''
            ? row.originalCurrency === 'EGP'
              ? resolvedLockedKwd
                ? parseFlexibleNumber(resolvedLockedKwd).toFixed(3)
                : egpToKwd
                  ? (parseFlexibleNumber(occActualRaw) * egpToKwd).toFixed(3)
                  : String(occActualRaw)
              : String(occActualRaw)
            : undefined;
        const resolvedActual =
          occActual ??
          legacyLedger?.amount ??
          (isPosted ? (row.actualAmount && String(row.actualAmount).trim() !== '' ? row.actualAmount : row.amount) : undefined);
        let adjustedRow = {
          ...row,
          status: resolvedStatus,
          actualAmount: resolvedActual,
          ...(row.originalCurrency === 'EGP'
            ? {
                originalActualAmount:
                  occActualRaw !== undefined && occActualRaw !== null && String(occActualRaw).trim() !== ''
                    ? String(occActualRaw)
                    : row.originalActualAmount,
              }
            : {}),
          paidDate: occurrence?.paidDate ?? legacyLedger?.date ?? (isPosted ? row.paidDate : undefined),
          accountId: occurrence?.accountId ?? legacyLedger?.accountId ?? (isPosted && row.recurrence === 'once' ? row.accountId : undefined),
        };
        if (row.id === 'eos-profile-monthly-income' && row.sourceSalaryId === 'eos-profile' && salaryTotalWage > 0) {
          const leaveWorkdays = annualLeaveWorkdaysByMonth(targetMonth);
          const officialLeaveWorkdays = officialPaidLeaveWorkdaysByMonth(targetMonth);
          const payableBasicDays = Math.max(0, 26 - leaveWorkdays - officialLeaveWorkdays);
          const payableBasic = salaryDailyLeaveRate * payableBasicDays;
          const payableAllowances = leaveWorkdays >= countAnnualLeaveEligibleWorkdaysInMonth(targetMonth) ? 0 : salaryFixedAllowances;
          adjustedRow = { ...adjustedRow, amount: sumMoneyValues([payableBasic, payableAllowances]).toFixed(3) };
        }
        if (row.currency === 'USD' && usdToKwd) {
          const lockedKwd = occurrence?.lockedKwdAmount;
          const convertedAmount = lockedKwd || (parseFlexibleNumber(row.amount || 0) * usdToKwd).toFixed(3);
          const convertedActual = isPosted
            ? lockedKwd || (parseFlexibleNumber(resolvedActual ?? row.amount ?? 0) * usdToKwd).toFixed(3)
            : undefined;
          return {
            ...adjustedRow,
            amount: convertedAmount,
            actualAmount: convertedActual,
            currency: 'KWD',
            originalCurrency: 'USD',
            originalAmount: row.amount,
            originalActualAmount: resolvedActual,
          };
        }
        return adjustedRow;
      });
    const advanceItems: RecordItem[] = [];
    if (!currencyFilter || currencyFilter === 'KWD') {
      for (const leave of annualLeaveRanges) {
        const advanceMonth = previousCalendarMonth(leave.startDate.slice(0, 7));
        if (advanceMonth !== targetMonth) continue;
        const leaveDays = countWorkdaysInRange(leave.startDate, leave.endDate);
        const paidLeaveDays = countPaidWorkdaysInRange(leave.startDate, leave.endDate);
        const leavePay = salaryDailyLeaveRate * paidLeaveDays;
        const salaryDate =
          advanceMonth +
          '-' +
          String(Math.min(salaryDay, new Date(Number(advanceMonth.slice(0, 4)), Number(advanceMonth.slice(5, 7)), 0).getDate())).padStart(2, '0');
        if (leavePay > 0) {
          advanceItems.push({
            id: 'eos-profile-annual-leave-pay-' + leave.id,
            title: 'مستحق الإجازة السنوية مقدمًا (' + leaveDays + ' يوم عمل)',
            amount: leavePay.toFixed(3),
            currency: 'KWD',
            date: salaryDate,
            startDate: salaryDate,
            status: 'expected',
            details: 'صرف مقدم؛ المستحق يشمل العطلات الرسمية المدفوعة، بينما لا تخصم من رصيد الإجازة السنوية',
            related: 'employment-profile-leave-' + leave.id,
            plannerType: 'income',
            plannerCategory: 'مستحق إجازة سنوية',
            recurrence: 'once',
            dueDay: Number(salaryDate.slice(-2)),
            priority: 'essential',
            sourceSalaryId: 'eos-profile',
          });
        }
        // A full month of leave receives its fixed allowance in advance with the preceding month's salary.
        const leaveMonth = leave.startDate.slice(0, 7);
        const leaveMonthAnnualWorkdays = countAnnualLeaveEligibleWorkdaysInMonth(leaveMonth);
        if (annualLeaveWorkdaysByMonth(leaveMonth) >= leaveMonthAnnualWorkdays && salaryFixedAllowances > 0) {
          advanceItems.push({
            id: 'eos-profile-leave-month-allowance-' + leaveMonth,
            title: 'بدل شهر ' + String(Number(leaveMonth.slice(5, 7))),
            amount: salaryFixedAllowances.toFixed(3),
            currency: 'KWD',
            date: salaryDate,
            startDate: salaryDate,
            status: 'expected',
            details: 'بدل الشهر الذي تغطي الإجازة جميع أيام عمله، ويُصرف مقدمًا',
            related: 'employment-profile-leave-allowance-' + leaveMonth,
            plannerType: 'income',
            plannerCategory: 'بدلات',
            recurrence: 'once',
            dueDay: Number(salaryDate.slice(-2)),
            priority: 'essential',
            sourceSalaryId: 'eos-profile',
          });
        }
      }
    }
    const scheduled = getInstallmentSalaryItems(targetMonth).filter(row => !currencyFilter || row.currency === currencyFilter);
    const householdStoreSnapshot = readHouseholdStoreSnapshot();
    const householdSummary = readHouseholdMonthSummary(targetMonth, egpToKwd, householdStoreSnapshot);
    return applyHouseholdExpensesToSalaryMonthItems({
      monthItems: [...manual, ...advanceItems, ...scheduled] as unknown as FinanceRecord[],
      summary: householdSummary,
      targetMonth,
      currencyFilter,
    }) as unknown as RecordItem[];
  };

  const monthItems = resolveSalaryMonthItems(planningMonth);
  const projectionMonths = (() => {
    const months: string[] = [];
    let cursor = tableStartMonth <= tableEndMonth ? tableStartMonth : tableEndMonth;
    const end = tableStartMonth <= tableEndMonth ? tableEndMonth : tableStartMonth;
    while (cursor <= end && months.length < 36) {
      months.push(cursor);
      cursor = shiftYearMonth(cursor, 1);
    }
    return months;
  })();
  const projectionCurrencies = ['KWD'];
  const projectionItemsByMonth = projectionMonths.map(month => resolveSalaryMonthItems(month, 'KWD'));
  const occurrenceKeyForItem = (item: RecordItem, month: string) => {
    if (item.sourceDownPaymentId) return 'dp:' + month;
    if (item.sourcePropertyChargeId && item.sourcePropertyChargeType) return 'charge:' + item.sourcePropertyChargeType + ':' + month;
    return month;
  };
  const sourceIdForItem = (item: RecordItem) =>
    item.sourceInstallmentId || item.sourceDownPaymentId || item.sourcePropertyChargeId || item.id;
  const toStorageAmount = (item: RecordItem, displayAmountKwd: number) => {
    if (item.originalCurrency === 'EGP' && egpToKwd) return (displayAmountKwd / egpToKwd).toFixed(3);
    if (item.originalCurrency === 'USD' && usdToKwd) return (displayAmountKwd / usdToKwd).toFixed(2);
    return displayAmountKwd.toFixed(3);
  };
  const effectiveRowAmount = (row: RecordItem) => {
    if (row.status === 'received' || row.status === 'paid') {
      if (row.actualAmount !== undefined && row.actualAmount !== null && String(row.actualAmount).trim() !== '') {
        return parseFlexibleNumber(row.actualAmount);
      }
    }
    return parseFlexibleNumber(row.amount || 0);
  };

  const revertCandidatesForMonth = (targetMonth: string, itemsToRevert: RecordItem[]) => {
    setAll(prev => {
      let working: WorkspacePaymentSlice = {
        money: (prev.money ?? []) as unknown as FinanceRecord[],
        commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
        installments: (prev.installments ?? []) as unknown as FinanceRecord[],
        salary: (prev.salary ?? []) as unknown as FinanceRecord[],
        wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
      };
      const allRemovedIds = new Set<string>();
      for (const item of itemsToRevert) {
        const res = reverseSalaryPlannerPayment(working, {
          sourceRecord: item as unknown as FinanceRecord,
          month: targetMonth,
          salaryDay,
        });
        working = res.nextWorkspace;
        res.removedMoneyIds.forEach(id => allRemovedIds.add(id));
        const occKey = occurrenceKeyForItem(item, targetMonth);
        if (occKey !== targetMonth) {
          const sid = sourceIdForItem(item);
          working = {
            ...working,
            installments: working.installments.map(row => {
              if (row.id !== sid && row.scheduleId !== sid) return row;
              const nextOcc = { ...(row.occurrences ?? {}) };
              delete nextOcc[occKey];
              delete nextOcc[targetMonth];
              return { ...row, occurrences: nextOcc };
            }),
          };
        }
      }
      if (allRemovedIds.size) recordDeletedIds([...allRemovedIds]);
      return {
        ...prev,
        salary: working.salary as unknown as RecordItem[],
        commitments: working.commitments as unknown as RecordItem[],
        installments: working.installments as unknown as RecordItem[],
        wealth: working.wealth as unknown as RecordItem[],
        money: working.money as unknown as RecordItem[],
      };
    });
  };

  const settleSalaryRemainingInFull = (targetMonth: string, itemsToSettle: RecordItem[]) => {
    if (itemsToSettle.some(item => item.isSyntheticHouseholdRow || item.isHouseholdManaged)) {
      setNotice(
        text(
          c(
            'مصاريف البيت تُسدد من جدول مصاريف البيت فقط، ولا يمكن إغلاقها من جدول الرواتب.',
            'Household expenses can only be settled from the Household Expenses section.'
          )
        )
      );
      return;
    }
    setAll(prev => {
      let working: WorkspacePaymentSlice = {
        money: (prev.money ?? []) as unknown as FinanceRecord[],
        commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
        installments: (prev.installments ?? []) as unknown as FinanceRecord[],
        salary: (prev.salary ?? []) as unknown as FinanceRecord[],
        wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
      };
      for (const item of itemsToSettle) {
        const isInc = item.plannerType === 'income';
        const occKey = occurrenceKeyForItem(item, targetMonth);
        const existingPaid =
          item.status === 'paid' || item.status === 'received' || item.status === 'partial'
            ? parseFlexibleNumber(item.actualAmount || 0)
            : parseFlexibleNumber(item.occurrences?.[targetMonth]?.actualAmount || 0);
        if (occKey !== targetMonth) {
          const sid = sourceIdForItem(item);
          working = {
            ...working,
            installments: working.installments.map(row => {
              if (row.id !== sid && row.scheduleId !== sid) return row;
              const prevOcc = row.occurrences?.[occKey];
              return {
                ...row,
                occurrences: {
                  ...(row.occurrences ?? {}),
                  [occKey]: {
                    ...(prevOcc ?? {}),
                    status: isInc ? 'received' : 'paid',
                    actualAmount: prevOcc?.actualAmount || toStorageAmount(item, existingPaid),
                    paidDate: prevOcc?.paidDate || item.paidDate || today(),
                  },
                },
              };
            }),
          };
          continue;
        }
        const res = applySalaryPlannerPayment(working, {
          sourceRecord: item as unknown as FinanceRecord,
          month: targetMonth,
          actualAmount: 0,
          date: item.paidDate || today(),
          isPartial: false,
          settledInFull: true,
          fromAccount: null,
          salaryDay,
          rtl,
        });
        working = res.nextWorkspace;
      }
      return {
        ...prev,
        salary: working.salary as unknown as RecordItem[],
        commitments: working.commitments as unknown as RecordItem[],
        installments: working.installments as unknown as RecordItem[],
        wealth: working.wealth as unknown as RecordItem[],
        money: working.money as unknown as RecordItem[],
      };
    });
    setNotice(
      text(
        c(
          'تم اعتماد المبلغ المدفوع بالكامل وإغلاق المتبقي دون تغيير في رصيد الحساب.',
          'Paid amount settled in full and remaining balance closed without changing account balances.'
        )
      )
    );
  };

  const openSalaryPaymentModal = (
    month: string,
    eligible: RecordItem[],
    targetType: 'income' | 'commitment',
    overrideAsClean = false
  ) => {
    if (eligible.some(item => item.isSyntheticHouseholdRow || item.isHouseholdManaged)) {
      setNotice(
        text(
          c(
            'مصاريف البيت تُسدد من جدول مصاريف البيت فقط، ولا يمكن إنشاء خصم لها من جدول الرواتب.',
            'Household expenses must be paid in Household Expenses; Salary Planner cannot post another debit.'
          )
        )
      );
      return;
    }
    let linkedEgyptIds: string[] = [];
    try {
      const rawEgypt = localStorage.getItem('aamaly-egypt-transfer-v1');
      if (rawEgypt) {
        const parsedEgypt = JSON.parse(rawEgypt) as { linkedSalaryIds?: string[] };
        if (Array.isArray(parsedEgypt.linkedSalaryIds)) linkedEgyptIds = parsedEgypt.linkedSalaryIds;
      }
    } catch {
      linkedEgyptIds = [];
    }
    const isEgyptTransfer = targetType === 'commitment' && isSalaryEgyptTransferRow(eligible, linkedEgyptIds);
    const isEgpOrigin = eligible.length > 0 && eligible.every(item => item.originalCurrency === 'EGP');
    const egpPlannedTotal = isEgpOrigin
      ? sumMoneyValues(eligible.map(item => parseFlexibleNumber(item.originalAmount || 0)))
      : 0;
    const egpAlreadyPaid =
      !isEgpOrigin || overrideAsClean
        ? 0
        : sumMoneyValues(
            eligible.map(item => {
              if (item.status === 'paid' || item.status === 'received' || item.status === 'partial') {
                const origAct = parseFlexibleNumber(item.originalActualAmount || item.occurrences?.[month]?.actualAmount || 0);
                if (origAct > 0) return origAct;
              }
              return parseFlexibleNumber(item.occurrences?.[month]?.actualAmount || 0);
            })
          );
    const remainingEgp = Math.max(0, sumMoneyValues([egpPlannedTotal, -egpAlreadyPaid]));

    const syncedPaid = overrideAsClean ? 0 : sumMoneyValues(eligible.map(item => item.householdSyncedPaidKwd ?? 0));
    const syncedUnpaid = sumMoneyValues(eligible.map(item => item.householdSyncedUnpaidKwd ?? 0));
    const totalPlanned = sumMoneyValues(eligible.map(item => parseFlexibleNumber(item.amount || 0)));
    const alreadyPaid = overrideAsClean
      ? 0
      : sumMoneyValues(
          eligible.map(item => {
            if (item.status === 'paid' || item.status === 'received' || item.status === 'partial') {
              const resolvedActual = parseFlexibleNumber(item.actualAmount || 0);
              if (resolvedActual > 0) return resolvedActual;
            }
            return parseFlexibleNumber(item.occurrences?.[month]?.actualAmount || 0);
          })
        );
    const directAlreadyPaid = Math.max(0, sumMoneyValues([alreadyPaid, -syncedPaid]));
    const remainingPlanned =
      isEgpOrigin && egpToKwd && egpToKwd > 0 && remainingEgp > 0
        ? Number((remainingEgp * egpToKwd).toFixed(3))
        : Math.max(Math.max(0, sumMoneyValues([totalPlanned, -alreadyPaid])), syncedUnpaid);
    const rowCurrency = eligible[0]?.currency || 'KWD';
    const defaultFromAccount = pickDefaultBankAccount(bankAccountOptions, {
      preferredAccountId: eligible[0]?.accountId,
      preferredCurrency: rowCurrency,
      preferredCountry: rowCurrency.toUpperCase() === 'EGP' ? 'EG' : 'KW',
    });
    const defaultToAccount = isEgyptTransfer
      ? pickDefaultBankAccount(bankAccountOptions, {
          preferredCurrency: 'EGP',
          preferredCountry: 'EG',
          excludeAccountId: defaultFromAccount?.id,
        })
      : null;
    const initialMode: 'income' | 'expense' | 'transfer' =
      targetType === 'income' ? 'income' : isEgyptTransfer ? 'transfer' : 'expense';
    const fromCur = (defaultFromAccount?.currency || rowCurrency).toUpperCase();
    const toCur = (defaultToAccount?.currency || '').toUpperCase();
    const autoConverted =
      initialMode === 'transfer' && defaultFromAccount && defaultToAccount && fromCur !== toCur && egpToKwd && egpToKwd > 0
        ? fromCur === 'KWD' && toCur === 'EGP'
          ? String(Math.round(remainingPlanned / egpToKwd))
          : fromCur === 'EGP' && toCur === 'KWD'
            ? (remainingPlanned * egpToKwd).toFixed(3)
            : ''
        : '';

    setNotice('');
    setSalaryPaymentTarget({
      month,
      candidates: eligible,
      targetType,
      title: eligible[0]?.title || text(c('بند الراتب', 'Salary item')),
      category: eligible[0]?.plannerCategory || eligible[0]?.category || (targetType === 'income' ? 'راتب' : 'التزامات'),
      currency: rowCurrency,
      isEgyptTransfer,
      mode: initialMode,
      settlementMode: 'full',
      alreadyPaid,
      directAlreadyPaid,
      householdSyncedPaid: syncedPaid,
      householdSyncedUnpaid: syncedUnpaid,
      plannedTotal: totalPlanned,
      isEgpOrigin,
      egpPlannedTotal,
      egpAlreadyPaid,
      egpSettledAmount: isEgpOrigin ? (remainingEgp > 0 ? String(Math.round(remainingEgp)) : '0') : undefined,
      amount: remainingPlanned > 0 ? remainingPlanned.toFixed(rowCurrency === 'EGP' ? 0 : 3) : '0',
      date: today(),
      fromAccountId: defaultFromAccount?.id ?? '',
      toAccountId: defaultToAccount?.id ?? '',
      convertedAmount: autoConverted,
      paymentSessionId: `sp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      overpayConfirmed: false,
    });
  };

  const toggleProjectionStatus = (month: string, candidates: RecordItem[], targetType: 'income' | 'commitment') => {
    const eligible = candidates.filter(item =>
      targetType === 'income' ? item.plannerType === 'income' : item.plannerType === 'commitment' && item.kind !== 'expense'
    );
    if (!eligible.length) return;
    if (eligible.some(item => item.isSyntheticHouseholdRow || item.isHouseholdManaged)) {
      setNotice(
        text(
          c(
            'مصاريف البيت تُدار وتُسدد من صفحة مصاريف البيت فقط، وجدول الراتب يعكس المدفوعات دون إنشاء خصم بنكي.',
            'Household expenses can only be paid in Household Expenses. Salary Planner mirrors payments without creating another bank debit.'
          )
        )
      );
      return;
    }
    const doneStatus = targetType === 'income' ? 'received' : 'paid';
    const markDone = !eligible.every(item => item.status === doneStatus);

    const syncedPaid = sumMoneyValues(eligible.map(item => item.householdSyncedPaidKwd ?? 0));
    const syncedUnpaid = sumMoneyValues(eligible.map(item => item.householdSyncedUnpaidKwd ?? 0));
    const hasDirectSalarySettlement = eligible.some(
      item => (item.householdDirectPaidKwd ?? 0) > 0.0005 || Boolean(item.householdDirectSettled)
    );

    if (!markDone) {
      if (syncedPaid > 0.0005 && !hasDirectSalarySettlement) {
        setNotice(
          text(
            c(
              'هذا البند مدفوع بالفعل من جدول مصاريف البيت — لتعديله أو إلغائه افتح صفحة مصاريف البيت.',
              'This item was already paid from the Household Expenses table — edit or undo it inside Household Expenses.'
            )
          )
        );
        return;
      }
      revertCandidatesForMonth(month, eligible);
      setNotice(
        text(
          syncedPaid > 0.0005
            ? c(
                'تم التراجع عن الدفعة المسجلة من جدول الراتب فقط، بينما تبقى مدفوعات مصاريف البيت كما هي.',
                'Reverted only the Salary Table payment while keeping Household Expenses payments intact.'
              )
            : c(
                'تم إلغاء الحالة وحذف الحركة البنكية المرتبطة وتحديث كافة الجداول.',
                'Status reverted, linked bank entry removed, and all tables synced.'
              )
        )
      );
      return;
    }

    const totalPlanned = sumMoneyValues(eligible.map(item => parseFlexibleNumber(item.amount || 0)));
    const alreadyPaid = sumMoneyValues(
      eligible.map(item => {
        if (item.status === 'paid' || item.status === 'received' || item.status === 'partial') {
          const resolvedActual = parseFlexibleNumber(item.actualAmount || 0);
          if (resolvedActual > 0) return resolvedActual;
        }
        return parseFlexibleNumber(item.occurrences?.[month]?.actualAmount || 0);
      })
    );
    const isPartiallyPaid = alreadyPaid > 0.0005 || eligible.some(item => item.status === 'partial');
    if (isPartiallyPaid) {
      const plannedRemaining = Math.max(0, sumMoneyValues([totalPlanned, -alreadyPaid]));
      setPartialPromptTarget({
        month,
        candidates: eligible,
        targetType,
        title: eligible[0]?.title || text(c('بند الراتب', 'Salary item')),
        currency: eligible[0]?.currency || 'KWD',
        plannedTotal: totalPlanned,
        alreadyPaid,
        remaining: Math.max(plannedRemaining, syncedUnpaid),
        householdSyncedPaid: syncedPaid,
        householdSyncedUnpaid: syncedUnpaid,
      });
      return;
    }

    openSalaryPaymentModal(month, eligible, targetType, false);
  };

  const confirmSalaryPayment = (event: FormEvent) => {
    event.preventDefault();
    if (!salaryPaymentTarget) return;
    const { month, candidates: rawEligible, targetType, mode, date } = salaryPaymentTarget;
    const eligible = rawEligible.filter(item => !item.isSyntheticHouseholdRow && !item.isHouseholdManaged);
    if (!eligible.length) {
      setSalaryPaymentTarget(null);
      setNotice(
        text(
          c(
            'مصاريف البيت تُدار وتُسدد من صفحة مصاريف البيت تلقائياً ولا تُدفع مرة ثانية من جدول الراتب.',
            'Household expenses are paid directly in Household Expenses and cannot be paid again here.'
          )
        )
      );
      return;
    }
    const parsedAmount = parseFlexibleNumber(salaryPaymentTarget.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setNotice(text(c('أدخل مبلغاً صحيحاً أكبر من صفر.', 'Enter a valid amount greater than zero.')));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setNotice(text(c('أدخل تاريخ العملية الفعلي.', 'Enter the actual transaction date.')));
      return;
    }

    const fromAccount = salaryPaymentTarget.fromAccountId
      ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.fromAccountId)
      : undefined;
    const toAccount =
      mode === 'transfer' && salaryPaymentTarget.toAccountId
        ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.toAccountId)
        : undefined;

    if (mode === 'transfer' && fromAccount) {
      if (!toAccount) {
        setNotice(
          text(
            c(
              'اختر البنك المستلم في مصر لإتمام حركة التحويل، أو بدّل النوع إلى «مصروف مباشر».',
              'Select the receiving Egypt bank account for the transfer, or switch mode to Direct expense.'
            )
          )
        );
        return;
      }
      if (toAccount.id === fromAccount.id) {
        setNotice(
          text(
            c(
              'حساب التحويل منه يجب أن يختلف عن الحساب المحول إليه.',
              'Source and destination accounts must be different.'
            )
          )
        );
        return;
      }
    }

    const isCrossCurrencyTransfer = Boolean(
      mode === 'transfer' && fromAccount && toAccount && fromAccount.currency.toUpperCase() !== toAccount.currency.toUpperCase()
    );
    const parsedConverted = parseFlexibleNumber(salaryPaymentTarget.convertedAmount);
    if (isCrossCurrencyTransfer && (!Number.isFinite(parsedConverted) || parsedConverted <= 0)) {
      setNotice(
        text(
          c(
            `أدخل المبلغ المستلم بعملة الحساب المحوَّل إليه (${toAccount?.currency || 'EGP'}).`,
            `Enter the received amount in the destination currency (${toAccount?.currency || 'EGP'}).`
          )
        )
      );
      return;
    }

    const itemCur = (salaryPaymentTarget.currency || 'KWD').toUpperCase();
    const enteredCur = (fromAccount?.currency || itemCur).toUpperCase();
    const isEgpCrossPayment = Boolean(salaryPaymentTarget.isEgpOrigin && enteredCur !== 'EGP');
    const parsedEgpSettled = isEgpCrossPayment
      ? parseFlexibleNumber(salaryPaymentTarget.egpSettledAmount || 0)
      : 0;
    if (isEgpCrossPayment && (!Number.isFinite(parsedEgpSettled) || parsedEgpSettled <= 0)) {
      setNotice(
        text(
          c(
            'أدخل القيمة المعتمدة بالجنيه المصري أكبر من صفر.',
            'Enter a valid settled EGP value greater than zero.'
          )
        )
      );
      return;
    }

    const plannedForValidation = salaryPaymentTarget.plannedTotal ?? sumMoneyValues(eligible.map(item => parseFlexibleNumber(item.amount || 0)));
    const paidForValidation = salaryPaymentTarget.alreadyPaid ?? 0;
    const remainingForValidation = Math.max(
      Math.max(0, sumMoneyValues([plannedForValidation, -paidForValidation])),
      salaryPaymentTarget.householdSyncedUnpaid ?? 0
    );
    const egpPlannedVal = salaryPaymentTarget.egpPlannedTotal ?? 0;
    const egpPaidVal = salaryPaymentTarget.egpAlreadyPaid ?? 0;
    const remainingEgpValidation = Math.max(0, sumMoneyValues([egpPlannedVal, -egpPaidVal]));

    const amountInKwd =
      enteredCur === 'KWD'
        ? parsedAmount
        : enteredCur === 'EGP' && egpToKwd && egpToKwd > 0
          ? Number((parsedAmount * egpToKwd).toFixed(3))
          : enteredCur === 'USD' && usdToKwd && usdToKwd > 0
            ? Number((parsedAmount * usdToKwd).toFixed(3))
            : parsedAmount;
    const amtInItemCur =
      enteredCur === itemCur
        ? parsedAmount
        : itemCur === 'KWD'
          ? amountInKwd
          : itemCur === 'EGP' && egpToKwd && egpToKwd > 0
            ? Math.round(amountInKwd / egpToKwd)
            : parsedAmount;
    const eps = isEgpCrossPayment || itemCur === 'EGP' ? 0.5 : 0.0005;
    const excessAmt = isEgpCrossPayment
      ? remainingEgpValidation > 0
        ? sumMoneyValues([parsedEgpSettled, -remainingEgpValidation])
        : 0
      : remainingForValidation > 0
        ? sumMoneyValues([amtInItemCur, -remainingForValidation])
        : 0;

    if (excessAmt > eps && !salaryPaymentTarget.overpayConfirmed) {
      setNotice(
        text(
          c(
            'المبلغ المدخل أكبر من المستحق — فعّل خيار اعتماد الزيادة للمتابعة.',
            'Entered amount exceeds due balance — check the approval box to proceed.'
          )
        )
      );
      return;
    }

    const isFullOrOverpay = excessAmt > -eps;
    const isPartialMode = isFullOrOverpay ? false : salaryPaymentTarget.settlementMode === 'partial';
    const totalPlannedWeights = sumMoneyValues(eligible.map(item => parseFlexibleNumber(item.amount || 0)));
    const totalEgpWeights = isEgpCrossPayment
      ? sumMoneyValues(eligible.map(item => parseFlexibleNumber(item.originalAmount || 0)))
      : 0;
    const useSingleTransferEntry = mode === 'transfer' && Boolean(fromAccount && toAccount);

    setAll(prev => {
      let working: WorkspacePaymentSlice = {
        money: (prev.money ?? []) as unknown as FinanceRecord[],
        commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
        installments: (prev.installments ?? []) as unknown as FinanceRecord[],
        salary: (prev.salary ?? []) as unknown as FinanceRecord[],
        wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
      };
      const existingSalaryIds = new Set(working.salary.map(row => row.id));
      const eosAnchors = eligible
        .filter(item => item.sourceSalaryId === 'eos-profile' && !existingSalaryIds.has(item.id))
        .map(item => item as unknown as FinanceRecord);
      if (eosAnchors.length) {
        working = { ...working, salary: [...working.salary, ...eosAnchors] };
      }
      const allRemovedIds = new Set<string>();

      eligible.forEach((item, idx) => {
        const itemPlanned = parseFlexibleNumber(item.amount || 0);
        const allocatedKwd =
          eligible.length === 1
            ? amountInKwd
            : idx === eligible.length - 1
              ? Math.max(
                  0,
                  amountInKwd -
                    eligible
                      .slice(0, -1)
                      .reduce(
                        (s, other) =>
                          s + (totalPlannedWeights > 0 ? Number(((parseFlexibleNumber(other.amount || 0) / totalPlannedWeights) * amountInKwd).toFixed(3)) : 0),
                        0
                      )
                )
              : totalPlannedWeights > 0
                ? Number(((itemPlanned / totalPlannedWeights) * amountInKwd).toFixed(3))
                : 0;
        const allocatedInEnteredCur =
          eligible.length === 1
            ? parsedAmount
            : totalPlannedWeights > 0
              ? Number(((itemPlanned / totalPlannedWeights) * parsedAmount).toFixed(enteredCur === 'EGP' ? 0 : 3))
              : 0;
        const allocatedEgp = isEgpCrossPayment
          ? eligible.length === 1
            ? parsedEgpSettled
            : idx === eligible.length - 1
              ? Math.max(
                  0,
                  parsedEgpSettled -
                    eligible
                      .slice(0, -1)
                      .reduce(
                        (s, other) =>
                          s +
                          (totalEgpWeights > 0
                            ? Math.round((parseFlexibleNumber(other.originalAmount || 0) / totalEgpWeights) * parsedEgpSettled)
                            : 0),
                        0
                      )
                )
              : totalEgpWeights > 0
                ? Math.round((parseFlexibleNumber(item.originalAmount || 0) / totalEgpWeights) * parsedEgpSettled)
                : 0
          : 0;
        const instCurAmount = isEgpCrossPayment
          ? allocatedEgp
          : parseFlexibleNumber(toStorageAmount(item, allocatedKwd));
        const attachBankToThisItem = !useSingleTransferEntry || idx === 0;
        const sessionPaymentId = salaryPaymentTarget.paymentSessionId
          ? eligible.length > 1
            ? `${salaryPaymentTarget.paymentSessionId}-${idx}`
            : salaryPaymentTarget.paymentSessionId
          : undefined;
        const res = applySalaryPlannerPayment(working, {
          sourceRecord: item as unknown as FinanceRecord,
          month,
          actualAmount: useSingleTransferEntry && idx === 0 ? parsedAmount : allocatedInEnteredCur,
          installmentCurrencyAmount: instCurAmount > 0 ? instCurAmount : allocatedInEnteredCur,
          date,
          paymentId: sessionPaymentId,
          isPartial: isPartialMode,
          settledInFull: !isPartialMode,
          fromAccount: attachBankToThisItem ? (fromAccount ?? null) : null,
          toAccount: attachBankToThisItem && mode === 'transfer' ? (toAccount ?? null) : null,
          convertedAmount: attachBankToThisItem && isCrossCurrencyTransfer ? parsedConverted : null,
          isTransfer: attachBankToThisItem && mode === 'transfer',
          salaryDay,
          rtl,
        });
        working = res.nextWorkspace;
        res.removedMoneyIds.forEach(id => allRemovedIds.add(id));

        // Preserve USD FX lock metadata & dp:/charge: occurrence keys when applicable
        const occKey = occurrenceKeyForItem(item, month);
        if (item.originalCurrency === 'USD' && usdToKwd) {
          const patchUsd = (rows: FinanceRecord[]) =>
            rows.map(row => {
              if (row.id !== item.id) return row;
              const prevOcc = row.occurrences?.[month];
              if (!prevOcc) return row;
              return {
                ...row,
                occurrences: {
                  ...(row.occurrences ?? {}),
                  [month]: { ...prevOcc, lockedKwdAmount: allocatedKwd.toFixed(3), lockedFxRate: usdToKwd },
                },
              };
            });
          working = { ...working, salary: patchUsd(working.salary), commitments: patchUsd(working.commitments) };
        }
        if (occKey !== month) {
          const sid = sourceIdForItem(item);
          const occStorageAmt = isEgpCrossPayment ? String(Math.round(allocatedEgp)) : toStorageAmount(item, allocatedKwd);
          working = {
            ...working,
            installments: working.installments.map(row => {
              if (row.id !== sid && row.scheduleId !== sid) return row;
              return {
                ...row,
                occurrences: {
                  ...(row.occurrences ?? {}),
                  [occKey]: {
                    status: targetType === 'income' ? 'received' : 'paid',
                    actualAmount: occStorageAmt,
                    paidDate: date,
                    ...(isEgpCrossPayment && allocatedKwd > 0
                      ? {
                          lockedKwdAmount: allocatedKwd.toFixed(3),
                          lockedFxRate: allocatedEgp > 0 ? allocatedEgp / allocatedKwd : undefined,
                        }
                      : {}),
                    ...(fromAccount?.id ? { accountId: fromAccount.id } : {}),
                    ...(res.ledgerEntryId ? { ledgerEntryId: res.ledgerEntryId } : {}),
                  },
                },
              };
            }),
          };
        }
      });

      if (allRemovedIds.size) recordDeletedIds([...allRemovedIds]);
      return {
        ...prev,
        salary: working.salary as unknown as RecordItem[],
        commitments: working.commitments as unknown as RecordItem[],
        installments: working.installments as unknown as RecordItem[],
        wealth: working.wealth as unknown as RecordItem[],
        money: working.money as unknown as RecordItem[],
      };
    });

    setSalaryPaymentTarget(null);
    if (fromAccount && (mode !== 'transfer' || Boolean(toAccount))) {
      if (mode === 'transfer' && toAccount) {
        setNotice(
          text(
            c(
              `تم تسجيل التحويل من «${fromAccount.title}» إلى «${toAccount.title}» وتحديث رصيد البنكين بنجاح.`,
              `Transfer posted from "${fromAccount.title}" to "${toAccount.title}" and both bank balances updated.`
            )
          )
        );
      } else if (mode === 'income') {
        setNotice(
          text(
            c(
              `تم تسجيل الاستلام وتثبيت حركة الإيراد داخل «${fromAccount.title}».`,
              `Receipt confirmed and income posted inside "${fromAccount.title}".`
            )
          )
        );
      } else {
        setNotice(
          text(
            c(
              `تم تسجيل السداد وتثبيت حركة المصروف داخل «${fromAccount.title}» ومزامنة الجداول المرتبطة.`,
              `Payment confirmed, expense posted inside "${fromAccount.title}", and linked tables synced.`
            )
          )
        );
      }
    } else {
      setNotice(text(c('تم تحديث حالة البند ومزامنة الجداول المرتبطة.', 'Item status updated and linked tables synced.')));
    }
  };

  const saveVarianceActualAmount = (
    month: string,
    candidates: RecordItem[],
    targetType: 'income' | 'commitment',
    rawInput: string
  ) => {
    const parsed = parseFlexibleNumber(rawInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setNotice(text(c('أدخل مبلغاً فعلياً صحيحاً (صفر أو أكثر).', 'Enter a valid actual amount (zero or greater).')));
      return;
    }
    const eligible = candidates.filter(item =>
      targetType === 'income' ? item.plannerType === 'income' : item.plannerType === 'commitment' && item.kind !== 'expense'
    );
    if (!eligible.length) return;
    if (eligible.every(item => item.isSyntheticHouseholdRow)) {
      setEditingVarianceKey(null);
      setVarianceActualDraft('');
      setNotice(
        text(
          c(
            'مصاريف البيت تُحدَّث تلقائياً من صفحة مصاريف البيت ولا يمكن تعديلها أو إعادة دفعها من هنا.',
            'Household expenses sync automatically from Household Expenses and cannot be edited here.'
          )
        )
      );
      return;
    }
    const syncedTotal = sumMoneyValues(eligible.map(item => item.householdSyncedPaidKwd ?? 0));
    if (syncedTotal > 0.0005 && parsed < syncedTotal - 0.0005) {
      setNotice(
        text(
          c(
            `المبلغ الفعلي لا يمكن أن يقل عن المدفوع بالفعل من مصاريف البيت (${syncedTotal.toFixed(3)})؛ عدّل الدفعات من صفحة مصاريف البيت.`,
            `Actual amount cannot be below the already paid Household Expenses total (${syncedTotal.toFixed(3)}); edit those in Household Expenses.`
          )
        )
      );
      return;
    }
    const effectiveDirectTarget = syncedTotal > 0.0005 ? Math.max(0, sumMoneyValues([parsed, -syncedTotal])) : parsed;
    const totalPlanned = sumMoneyValues(eligible.map(item => item.amount || 0));
    setAll(prev => {
      let working: WorkspacePaymentSlice = {
        money: (prev.money ?? []) as unknown as FinanceRecord[],
        commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
        installments: (prev.installments ?? []) as unknown as FinanceRecord[],
        salary: (prev.salary ?? []) as unknown as FinanceRecord[],
        wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
      };
      const allRemovedIds = new Set<string>();
      eligible.forEach((item, idx) => {
        if (effectiveDirectTarget <= 0.0005) {
          const res = reverseSalaryPlannerPayment(working, {
            sourceRecord: item as unknown as FinanceRecord,
            month,
            salaryDay,
          });
          working = res.nextWorkspace;
          res.removedMoneyIds.forEach(id => allRemovedIds.add(id));
          if (syncedTotal > 0.0005 && parsed >= totalPlanned - 0.0005) {
            const settleRes = applySalaryPlannerPayment(working, {
              sourceRecord: item as unknown as FinanceRecord,
              month,
              actualAmount: 0,
              date: item.paidDate || today(),
              isPartial: false,
              settledInFull: true,
              fromAccount: null,
              salaryDay,
              rtl,
            });
            working = settleRes.nextWorkspace;
          }
          return;
        }
        if (syncedTotal > 0.0005) {
          const revRes = reverseSalaryPlannerPayment(working, {
            sourceRecord: item as unknown as FinanceRecord,
            month,
            salaryDay,
          });
          working = revRes.nextWorkspace;
          revRes.removedMoneyIds.forEach(id => allRemovedIds.add(id));
        }
        const itemPlanned = parseFlexibleNumber(item.amount || 0);
        const allocatedKwd =
          eligible.length === 1
            ? effectiveDirectTarget
            : idx === eligible.length - 1
              ? Math.max(
                  0,
                  effectiveDirectTarget -
                    eligible
                      .slice(0, -1)
                      .reduce(
                        (s, other) =>
                          s + (totalPlanned > 0 ? Number(((parseFlexibleNumber(other.amount || 0) / totalPlanned) * effectiveDirectTarget).toFixed(3)) : 0),
                        0
                      )
                )
              : totalPlanned > 0
                ? Number(((itemPlanned / totalPlanned) * effectiveDirectTarget).toFixed(3))
                : 0;
        const existingAccount = item.accountId ? (bankAccountOptions.find(acc => acc.id === item.accountId) ?? null) : null;
        const storageAmt = parseFlexibleNumber(toStorageAmount(item, allocatedKwd));
        const res = applySalaryPlannerPayment(working, {
          sourceRecord: item as unknown as FinanceRecord,
          month,
          actualAmount: allocatedKwd,
          installmentCurrencyAmount: storageAmt > 0 ? storageAmt : allocatedKwd,
          date: item.paidDate || today(),
          isPartial: parsed < totalPlanned - 0.0005,
          settledInFull: parsed >= totalPlanned - 0.0005,
          fromAccount: existingAccount,
          salaryDay,
          rtl,
        });
        working = res.nextWorkspace;
        res.removedMoneyIds.forEach(id => allRemovedIds.add(id));
      });
      if (allRemovedIds.size) recordDeletedIds([...allRemovedIds]);
      return {
        ...prev,
        salary: working.salary as unknown as RecordItem[],
        commitments: working.commitments as unknown as RecordItem[],
        installments: working.installments as unknown as RecordItem[],
        wealth: working.wealth as unknown as RecordItem[],
        money: working.money as unknown as RecordItem[],
      };
    });
    setEditingVarianceKey(null);
    setVarianceActualDraft('');
    setNotice('');
  };

  const salaryDetailKey = (item: RecordItem) => {
    const normalize = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    const cardPlan = String(item.related || '').match(
      /^credit-card-obligation:([^:]+):((?:kfh-card-plan:[^:]+)|(?:card-repayment-plan:[^:]+:[^:]+))/
    );
    if (cardPlan) return ['credit-card-plan', cardPlan[1], cardPlan[2], item.currency, item.plannerType || 'commitment'].join('|');
    if (item.scheduleId && !item.sourceDownPaymentId)
      return ['installment-schedule', item.scheduleId, item.currency, item.plannerType || 'commitment'].join('|');
    const title = normalize(item.title)
      .replace(/^أصل قسط فيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
      .replace(/^فائدة بنكية لفيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
      .replace(/^بيت التمويل\s*-\s*(?:أصل|رسوم)\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل');
    return [title, item.currency, item.plannerType || 'commitment'].join('|');
  };

  const deleteManualIncome = (detailKey: string) => {
    const ids = new Set(
      salaryItems
        .filter(item => item.plannerType === 'income' && item.sourceSalaryId !== 'eos-profile' && salaryDetailKey(item) === detailKey)
        .map(item => item.id)
    );
    if (!ids.size) return;
    if (!window.confirm(text(c('هل تريد حذف بند الدخل المحدد نهائياً من خطة الراتب؟', 'Delete this income item permanently from the salary plan?'))))
      return;
    setAll(prev => ({
      ...prev,
      salary: (prev.salary || []).filter(item => !ids.has(item.id)),
      money: (prev.money || []).filter(item => !item.sourceSalaryId || !ids.has(item.sourceSalaryId)),
    }));
    setNotice(
      text(
        c(
          'تم حذف بند الدخل. الراتب والبدلات والإجازات التلقائية من موديول نهاية الخدمة ستظل موجودة.',
          'Income item deleted. Automatic salary, allowances, and leave items from End of Service remain.'
        )
      )
    );
  };

  const cardNamesById: Record<string, string> = {};
  try {
    const cardRaw = localStorage.getItem(CREDIT_CARDS_KEY);
    const cardData = cardRaw ? (JSON.parse(cardRaw) as { cards?: CreditCardAccount[] }) : {};
    for (const card of cardData.cards ?? []) cardNamesById[card.id] = card.bank?.trim() || card.id;
  } catch {
    /* Keep the saved obligation title as a fallback. */
  }
  const projectionDetailGroups = [
    ...new Map(
      projectionItemsByMonth.flat().map(item => {
        const key = salaryDetailKey(item);
        const cardPlanMatch = String(item.related || '').match(/^credit-card-obligation:([^:]+):card-repayment-plan:/);
        const isCardRepaymentPlan = Boolean(cardPlanMatch);
        const isInstallmentSchedule = Boolean(item.scheduleId && !item.sourceDownPaymentId && !isCardRepaymentPlan);
        const scheduleHead = isInstallmentSchedule ? (all.installments ?? []).find(row => row.scheduleId === item.scheduleId) : undefined;
        const linkedAsset = scheduleHead?.assetId ? (all.wealth ?? []).find(asset => asset.id === scheduleHead.assetId) : undefined;
        const rawScheduleTitle = (
          (scheduleHead?.scheduleType === 'property' ? linkedAsset?.title : '') ||
          scheduleHead?.related ||
          scheduleHead?.title ||
          item.related ||
          item.title
        )
          .replace(/^(?:القسط|قسط)\s+\d+\s*[–\-·:]\s*/i, '')
          .replace(/^القسط\s+[^–-]+[–-]\s*/i, '')
          .replace(/\s*[–\-·]\s*\d+\s*م²?\s*$/i, '')
          .trim();
        const legacyKfhCardPlan = String(item.related || '').match(/^credit-card-obligation:([^:]+):(kfh-card-plan:[^:]+)/);
        const cardName = cardPlanMatch
          ? cardNamesById[cardPlanMatch[1]] ||
            item.title
              .trim()
              .replace(/^أصل قسط فيزا\s*/, '')
              .replace(/^فوائد\/رسوم خطة فيزا\s*/, '')
              .trim()
          : '';
        const title = isInstallmentSchedule
          ? /^(قسط|أقساط|جمعية|مقدم|وديعة|installment|association)/i.test(rawScheduleTitle)
            ? rawScheduleTitle
            : scheduleHead?.scheduleType === 'association'
              ? text(c('جمعية ', 'Association: ')) + rawScheduleTitle
              : text(c('قسط ', 'Installment: ')) + rawScheduleTitle
          : isCardRepaymentPlan
            ? text(c('سداد فيزا ', 'Card repayment: ')) + cardName
            : legacyKfhCardPlan
              ? text(c('سداد فيزا بيت التمويل', 'KFH card repayment'))
              : item.title
                  .trim()
                  .replace(/^أصل قسط فيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
                  .replace(/^فائدة بنكية لفيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
                  .replace(/^بيت التمويل\s*-\s*(?:أصل|رسوم)\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل');
        const plannerType = item.plannerType === 'income' ? ('income' as const) : ('commitment' as const);
        return [
          key,
          {
            key,
            title,
            plannerType,
            category: item.plannerCategory || (plannerType === 'income' ? text(c('دخل', 'Income')) : text(c('التزام', 'Commitment'))),
            currency: item.currency,
            isEmploymentPayroll: item.sourceSalaryId === 'eos-profile',
          },
        ] as const;
      })
    ).values(),
  ];

  const reconciliationProblems = accountReconciliation.filter(item => Math.abs(item.difference) > 0.001);
  const unlinkedCurrencyCount = Object.keys(unlinkedMoneyTotals).length;

  const projectionRows = projectionCurrencies.map(currency => {
    // The salary table starts from the account's configured opening balances,
    // not today's live balances. All projected monthly income/commitments are
    // then rolled forward exactly once from the first displayed month.
    let opening = (all.money ?? [])
      .filter(account => !account.isDemo && (account.kind === 'bank' || account.kind === 'cash') && account.currency === currency)
      .reduce((sum, account) => {
        const storedOpening = account.openingBalance;
        const accountOpening =
          storedOpening === undefined || storedOpening === null ||
          (typeof storedOpening === 'string' && storedOpening.trim() === '')
            ? account.amount ?? 0
            : storedOpening;
        return sum + parseFlexibleNumber(accountOpening);
      }, 0);
    const months = projectionMonths.map((month, idx) => {
      const items = currency === 'KWD' ? projectionItemsByMonth[idx] : resolveSalaryMonthItems(month, currency);
      const income = items.filter(row => row.plannerType === 'income').reduce((sum, row) => sum + effectiveRowAmount(row), 0);
      const expenses = items.filter(row => row.plannerType === 'commitment').reduce((sum, row) => sum + effectiveRowAmount(row), 0);
      const closing = opening + income - expenses;
      const result = { month, opening, income, expenses, closing };
      opening = closing;
      return result;
    });
    return { currency, months };
  });

  const commitmentSortRank = (label: string, category: string) => {
    const hay = `${label} ${category}`.toLocaleLowerCase();
    if (/تحويل|transfer/.test(hay)) return 99;
    if (/إيجار|ايجار|rent/.test(hay)) return 10;
    if (/جمعي|association/.test(hay)) return 20;
    if (/سيار|مركب|car|vehicle/.test(hay)) return 30;
    if (/شقة|شقه|عقار|فيلا|قسط|مقدم|وديعة|property|installment/.test(hay)) return 40;
    if (/مصاريف|البيت|سكن|أسرة|اسرة|غذاء|مرافق|household|living/.test(hay)) return 50;
    return 60;
  };
  const projectionTableLines = projectionRows.flatMap(row => {
    const buildDetailLines = (targetType: 'income' | 'commitment') => {
      const eligibleGroups = projectionDetailGroups.filter(
        group => group.currency === row.currency && group.plannerType === targetType && !(targetType === 'income' && group.isEmploymentPayroll)
      );
      const ordinaryLines = eligibleGroups
        .map(group => ({
          key: 'detail-' + group.key,
          label: group.title,
          detail: group.category,
          kind: targetType === 'income' ? ('income-item' as const) : ('expense-item' as const),
          values: row.months.map((_, index) => {
            const matching = projectionItemsByMonth[index].filter(candidate => salaryDetailKey(candidate) === group.key);
            if (!matching.length) return null;
            const total = matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0);
            return Math.abs(total) < 0.0005 ? null : total;
          }),
        }))
        .filter(line => line.values.some(val => val !== null && Math.abs(val) >= 0.0005))
        .sort((a, b) =>
          targetType === 'commitment'
            ? commitmentSortRank(a.label, a.detail) - commitmentSortRank(b.label, b.detail) || a.label.localeCompare(b.label, 'ar')
            : a.label.localeCompare(b.label, 'ar')
        );
      if (targetType !== 'income' || !projectionDetailGroups.some(group => group.currency === row.currency && group.isEmploymentPayroll))
        return ordinaryLines;
      const payrollLine = {
        key: 'detail-eos-profile-payroll',
        label: text(c('الرواتب', 'Payroll')),
        detail: text(c('الراتب والبدلات ومستحق الإجازة', 'Salary, allowances and annual leave pay')),
        kind: 'income-item' as const,
        values: row.months.map((_, index) => {
          const matching = projectionItemsByMonth[index].filter(
            candidate =>
              candidate.currency === row.currency && candidate.plannerType === 'income' && candidate.sourceSalaryId === 'eos-profile'
          );
          if (!matching.length) return null;
          const total = matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0);
          return Math.abs(total) < 0.0005 ? null : total;
        }),
      };
      return [...ordinaryLines, ...(payrollLine.values.some(value => value !== null) ? [payrollLine] : [])];
    };
    const incomeDetailLines = buildDetailLines('income');
    const commitmentDetailLines = buildDetailLines('commitment');
    return [
      { key: 'opening-' + row.currency, label: text(c('الرصيد الافتتاحي', 'Opening balance')), detail: '', kind: 'opening' as const, values: row.months.map(item => item.opening) },
      ...incomeDetailLines,
      { key: 'income-' + row.currency, label: text(c('إجمالي الدخل', 'Total income')), detail: '', kind: 'income-total' as const, values: row.months.map(item => item.opening + item.income) },
      ...commitmentDetailLines,
      { key: 'expenses-' + row.currency, label: text(c('إجمالي الالتزامات', 'Total commitments')), detail: '', kind: 'expense-total' as const, values: row.months.map(item => item.expenses) },
      { key: 'closing-' + row.currency, label: text(c('صافي المتبقي', 'Net remaining')), detail: '', kind: 'net-total' as const, values: row.months.map(item => item.closing) },
    ].map(line => ({ ...line, currency: row.currency }));
  });
  const orderedProjectionTableLines = (() => {
    const rank = new Map(salaryLineOrder.map((key, index) => [key, index]));
    const currencyOrder = new Map(projectionRows.map((row, index) => [row.currency, index]));
    const priority = (line: (typeof projectionTableLines)[number]) => {
      switch (line.kind) {
        case 'opening': return 0;
        case 'income-item': return 1;
        case 'income-total': return 2;
        case 'expense-item': return 3;
        case 'expense-total': return 4;
        case 'net-total': return 5;
      }
    };
    return projectionTableLines.slice().sort((a, b) => {
      const ca = currencyOrder.get(a.currency) ?? 0;
      const cb = currencyOrder.get(b.currency) ?? 0;
      if (ca !== cb) return ca - cb;
      const pa = priority(a), pb = priority(b);
      if (pa !== pb) return pa - pb;
      if (pa !== 1 && pa !== 3) return 0;
      const ai = rank.get(a.key), bi = rank.get(b.key);
      if (ai === undefined && bi === undefined) return 0;
      if (ai === undefined) return 1;
      if (bi === undefined) return -1;
      return ai - bi;
    });
  })();

  const currencies = [...new Set(monthItems.map(r => r.currency))];
  const openingBalanceForMonth = (cur: string) => {
    const projected = projectionRows.find(row => row.currency === cur)?.months.find(m => m.month === planningMonth);
    if (projected) return projected.opening;
    return sumMoneyValues(
      (all.money ?? [])
        .filter(account => !account.isDemo && (account.kind === 'bank' || account.kind === 'cash') && account.currency === cur)
        .map(account => availableBalances[account.id] ?? 0)
    );
  };
  const postedDeltaForPlanningMonth = (cur: string) =>
    (all.money ?? [])
      .filter(move => {
        if (move.isDemo || move.status === 'pending' || move.currency !== cur) return false;
        const salaryMonth = move.sourceSalaryMonth || (move.date || '').slice(0, 7);
        const paymentId = String((move as RecordItem & { sourceInstallmentPaymentId?: string }).sourceInstallmentPaymentId || '');
        const installmentSalaryMonth = paymentId.startsWith('salary-inst-') ? paymentId.slice(-7) : '';
        return (
          (Boolean(move.sourceSalaryId) && salaryMonth === planningMonth) ||
          (Boolean(move.sourceInstallmentId) && /^salary-inst-.+-\d{4}-\d{2}$/.test(paymentId) && installmentSalaryMonth === planningMonth)
        );
      })
      .reduce((sum, move) => {
        const amount = parseFlexibleNumber(move.amount || 0);
        return sum + (move.kind === 'income' ? amount : move.kind === 'expense' ? -amount : 0);
      }, 0);
  const kpiOpeningBalanceForMonth = (cur: string) => {
    const projected = projectionRows.find(row => row.currency === cur)?.months.find(m => m.month === planningMonth);
    if (projected) return sumMoneyValues([projected.opening, postedDeltaForPlanningMonth(cur)]);
    return openingBalanceForMonth(cur);
  };
  // Live available liquidity: current posted balances in cash/bank accounts,
  // plus posted movements from the previous and selected planning months that
  // are not linked to an account (linked movements are already in account balances).
  const actualAvailableNowFor = (cur: string) => {
    const accounts = (all.money ?? []).filter(
      account => !account.isDemo && (account.kind === 'bank' || account.kind === 'cash') && account.currency === cur
    );
    const accountBalance = sumMoneyValues(
      accounts.map(account =>
        availableBalances[account.id] ??
        parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0)
      )
    );
    const accountIds = new Set(accounts.map(account => account.id));
    const accountNames = new Set(accounts.map(account => (account.title || '').trim().toLocaleLowerCase()));
    const previousMonth = previousCalendarMonth(planningMonth);
    const unlinkedActualDelta = (all.money ?? [])
      .filter(move => {
        if (
          move.isDemo ||
          move.status === 'pending' ||
          move.balanceEffect === 'statement_only' ||
          move.currency !== cur ||
          ![previousMonth, planningMonth].includes(move.sourceSalaryMonth || (move.date || '').slice(0, 7))
        ) return false;
        if (!['income', 'expense', 'person_ledger', 'company_funds', 'custody', 'unclassified'].includes(String(move.kind || ''))) return false;
        const linked = move.accountId
          ? accountIds.has(move.accountId)
          : accountNames.has((move.accountName ?? move.related ?? '').trim().toLocaleLowerCase());
        return !linked;
      })
      .reduce((sum, move) => {
        const amount = parseFlexibleNumber(move.amount || 0);
        const inflow = move.kind === 'income'
          ? true
          : move.kind === 'expense'
            ? false
            : move.movementDirection === 'in';
        return sum + (inflow ? amount : -amount);
      }, 0);
    return sumMoneyValues([accountBalance, unlinkedActualDelta]);
  };
  const salaryKpisFor = (cur: string) =>
    computeSalaryMonthKpis(kpiOpeningBalanceForMonth(cur), monthItems as unknown as FinanceRecord[], cur);
  const cardIdsInMonthPlan = new Set(monthItems.map(item => item.sourceCardId).filter(Boolean));
  const unplannedLedgerExpenses: RecordItem[] = (all.money ?? [])
    .filter(
      row =>
        !row.isDemo &&
        row.kind === 'expense' &&
        row.status !== 'pending' &&
        !row.sourceSalaryId &&
        !row.sourceInstallmentId &&
        !row.sourceDownPaymentId &&
        !row.sourceEgyptItemId &&
        !row.sourceHouseholdItemId &&
        !isBankImportedMoneyMovement(row) &&
        !(row.sourceCardMoveId && row.sourceCardId && cardIdsInMonthPlan.has(row.sourceCardId)) &&
        salaryMonthForDueDate(row.date || '') === planningMonth
    )
    .map(convertSalaryItemToKwd);
  const detailMetaByKey = new Map(projectionDetailGroups.map(group => [group.key, group] as const));
  const varianceKeyMeta = (item: FinanceRecord) => {
    const rec = item as unknown as RecordItem;
    const key = salaryDetailKey(rec);
    const group = detailMetaByKey.get(key);
    return {
      key,
      title: group?.title || rec.title,
      category:
        group?.category ||
        rec.plannerCategory ||
        rec.category ||
        (rec.plannerType === 'income' ? text(c('دخل', 'Income')) : text(c('التزام', 'Commitment'))),
    };
  };
  const varianceCurrency = currencies[0] || 'KWD';
  const varianceReport = computeSalaryVarianceReport(
    openingBalanceForMonth(varianceCurrency),
    monthItems as unknown as FinanceRecord[],
    unplannedLedgerExpenses as unknown as FinanceRecord[],
    varianceCurrency,
    varianceKeyMeta
  );
  const money = (amount: number, cur: string) =>
    cur === 'KWD' ? new Intl.NumberFormat('en-KW', { maximumFractionDigits: 3 }).format(amount) : currencyFormat(String(amount), cur, language);
  const plannerAmount = (amount: number, cur: string) => {
    const formatted =
      cur === 'KWD'
        ? new Intl.NumberFormat('en-KW', { maximumFractionDigits: 3 }).format(Math.abs(amount))
        : currencyFormat(String(Math.abs(amount)), cur, language);
    return amount < 0 ? '(' + formatted + ')' : formatted;
  };
  const budgetNote = text(
    c(
      'الأقساط تُحسب تلقائياً من جداولها. الاستحقاق حتى يوم 25 يُحمّل على راتب الشهر السابق، وما بعد يوم 25 على راتب نفس الشهر.',
      'Installments are imported automatically from their schedules. Due dates through the 25th are assigned to the previous salary month.'
    )
  );
  const exportPlannerExcel = async () => {
    try {
      const blob = await buildBudgetPlanExcelBlob({
        title: text(c('تفاصيل الميزانية — خطة الراتب الشهرية', 'Budget Details — Monthly Salary Plan')),
        subtitle: planningMonth + ' · ' + text(c('بالدينار الكويتي (KWD)', 'In Kuwaiti Dinars (KWD)')),
        itemHeader: text(c('البند', 'Item')),
        months: projectionMonths,
        lines: orderedProjectionTableLines.flatMap(line => {
          const baseLine = { label: line.label, kind: line.kind, values: line.values, currency: line.currency };
          if (line.key !== 'detail-eos-profile-payroll') return [baseLine];
          const payrollItems = [
            ...new Map(
              projectionItemsByMonth
                .flat()
                .filter(item => item.sourceSalaryId === 'eos-profile' && item.plannerType === 'income')
                .map(item => [item.id, item] as const)
            ).values(),
          ];
          const detailLines = payrollItems
            .map(item => ({
              label: '  • ' + item.title,
              kind: 'income-item' as const,
              currency: line.currency,
              values: projectionMonths.map((_, index) => {
                const matching = projectionItemsByMonth[index].filter(
                  candidate => candidate.id === item.id && candidate.plannerType === 'income'
                );
                return matching.length ? matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0) : null;
              }),
            }))
            .filter(detail => detail.values.some(value => value !== null && Math.abs(value) >= 0.0005));
          return [baseLine, ...detailLines];
        }),
        note: budgetNote,
        rtl,
      });
      await shareOrDownloadFile(blob, 'aamaly-salary-plan-' + planningMonth + '.xlsx', 'Aamaly monthly salary plan');
    } catch {
      setNotice(text(c('تعذر إنشاء ملف Excel. حاول مرة أخرى.', 'Could not create the Excel workbook. Please try again.')));
    }
  };
  const exportPlannerPdf = async () => {
    const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
    if (previewWindow) previewWindow.opener = null;
    try {
      const blob = await buildBudgetPlanPdfBlob({
        kicker: text(c('التسويات والتاريخ', 'SETTLEMENTS & TIMELINE')),
        title: text(c('تفاصيل الميزانية', 'Budget Details')),
        currencyLabel: text(c('بالدينار الكويتي (KWD)', 'In Kuwaiti Dinars (KWD)')),
        planningMonth,
        itemHeader: text(c('البند', 'Item')),
        months: projectionMonths,
        lines: orderedProjectionTableLines.flatMap(line => {
          const baseLine = { label: line.label, kind: line.kind, values: line.values, currency: line.currency };
          if (line.key !== 'detail-eos-profile-payroll') return [baseLine];
          const payrollItems = [
            ...new Map(
              projectionItemsByMonth
                .flat()
                .filter(item => item.sourceSalaryId === 'eos-profile' && item.plannerType === 'income')
                .map(item => [item.id, item] as const)
            ).values(),
          ];
          const detailLines = payrollItems
            .map(item => ({
              label: '  • ' + item.title,
              kind: 'income-item' as const,
              currency: line.currency,
              values: projectionMonths.map((_, index) => {
                const matching = projectionItemsByMonth[index]
                  .filter(candidate => candidate.id === item.id && candidate.plannerType === 'income')
                  .filter(candidate => !((candidate.status === 'received' || candidate.status === 'paid') && candidate.accountId));
                return matching.length ? matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0) : null;
              }),
            }))
            .filter(detail => detail.values.some(value => value !== null && Math.abs(value) >= 0.0005));
          return [baseLine, ...detailLines];
        }),
        formatValue: plannerAmount,
        note: budgetNote,
        rtl,
      });
      await shareOrDownloadFile(blob, 'aamaly-salary-plan-' + planningMonth + '.pdf', 'Aamaly monthly salary plan', previewWindow);
    } catch {
      if (previewWindow && !previewWindow.closed) previewWindow.close();
      setNotice(text(c('تعذر إنشاء ملف PDF. حاول مرة أخرى.', 'Could not create the PDF file. Please try again.')));
    }
  };
  const exportLeaveEntitlementPdf = async (selectedMonth: string) => {
    const annualLeaves = annualLeaveRanges.filter(item => previousCalendarMonth(item.startDate.slice(0, 7)) === selectedMonth);
    if (!annualLeaves.length) return;
    const officialLeaves = salaryLeaveEntries.filter(
      item => item.type === 'official' && isValidIsoDate(item.startDate) && isValidIsoDate(item.endDate)
    );
    const dates: string[] = [];
    for (const leave of annualLeaves) {
      for (let cursor = leave.startDate; cursor <= leave.endDate; cursor = addDaysToIsoDate(cursor, 1)) dates.push(cursor);
    }
    const uniqueDates = [...new Set(dates)].sort();
    const fridays = uniqueDates.filter(date => new Date(date + 'T12:00:00Z').getUTCDay() === 5);
    const officialHolidayDates = uniqueDates.filter(date => officialLeaves.some(item => date >= item.startDate && date <= item.endDate));
    const paidOfficialHolidayDates = officialHolidayDates.filter(date => new Date(date + 'T12:00:00Z').getUTCDay() !== 5);
    const countedDates = uniqueDates.filter(
      date =>
        new Date(date + 'T12:00:00Z').getUTCDay() !== 5 && !officialLeaves.some(item => date >= item.startDate && date <= item.endDate)
    );
    const leaveStartMonth = annualLeaves[0]?.startDate.slice(0, 7) || selectedMonth;
    const paidLeaveDays = countedDates.length + paidOfficialHolidayDates.length;
    const dailyRate = (salaryBasicSalary > 0 ? salaryBasicSalary : salaryTotalWage) / 26;
    const leavePayThisMonth = dailyRate * paidLeaveDays;
    const leaveMonthAnnualWorkdays = countAnnualLeaveEligibleWorkdaysInMonth(leaveStartMonth);
    const fullMonthAllowanceAdvance =
      annualLeaveWorkdaysByMonth(leaveStartMonth) >= leaveMonthAnnualWorkdays && salaryFixedAllowances > 0 ? salaryFixedAllowances : 0;
    const leaveMonthLastDay = new Date(Number(leaveStartMonth.slice(0, 4)), Number(leaveStartMonth.slice(5, 7)), 0).getDate();
    const leaveMonthStartIso = `${leaveStartMonth}-01`;
    const leaveMonthEndIso = `${leaveStartMonth}-${String(leaveMonthLastDay).padStart(2, '0')}`;
    const fmt = (value: number) =>
      new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value) + ' د.ك';
    const leavePeriods = annualLeaves.map(item => `${item.startDate} إلى ${item.endDate}`).join('، ');
    const holidayDetails = officialHolidayDates.map(date => {
      const holiday = officialLeaves.find(item => date >= item.startDate && date <= item.endDate);
      const weekday = new Intl.DateTimeFormat('ar-KW', { weekday: 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
      return `${holiday?.name || 'عطلة رسمية'} (${weekday} ${date})`;
    });
    const firstLeaveDate = uniqueDates[0] || annualLeaves[0]?.startDate || '';
    const lastLeaveDate = uniqueDates[uniqueDates.length - 1] || annualLeaves[0]?.endDate || '';
    const reasonLine = `استحقاق إجازة سنوية مصروفة مقدمًا لشهر ${selectedMonth} — الفترة: ${leavePeriods}`;
    const notesLines = [
      `معدل اليوم (الأساسي ÷ 26): ${fmt(dailyRate)} · التقويم: ${uniqueDates.length} يوم · الجمعة المستبعدة: ${fridays.length} · العطلات الرسمية: ${officialHolidayDates.length} · المخصوم من الرصيد: ${countedDates.length} يوم · المدفوع: ${paidLeaveDays} يوم`,
      holidayDetails.length
        ? `العطلات الرسمية خلال الإجازة (لا تُخصم من الرصيد وتُصرف مدفوعة): ${holidayDetails.join(' · ')}`
        : 'أيام الجمعة والعطلات الرسمية لا تُخصم من رصيد الإجازة السنوية، وتبقى العطلات الرسمية مدفوعة ضمن المستحق.',
    ];

    const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
    if (previewWindow) previewWindow.opener = null;
    try {
      const blob = await buildLeaveEntitlementFormPdfBlob({
        brandLabel: 'أعمالي | AAMALY',
        formTitle: 'استمارة استحقاق',
        departmentSubtitle: 'شؤون الأفراد',
        headerDepartment: 'الحسابات والمالية',
        issueDate: today(),
        employeeName: 'محمد حمدي',
        jobTitle: 'مدير حسابات',
        departmentSection: 'الحسابات والمالية · شركة بلو دولفن',
        serviceStartDate: salaryServiceStartDate,
        serviceEndDate: salaryTargetEndDate,
        monthlyWage: salaryTotalWage,
        basicSalary: salaryBasicSalary,
        housingAllowance: null,
        transportAllowance: null,
        otherAllowances: salaryFixedAllowances > 0 ? salaryFixedAllowances : null,
        reasonLine,
        notesLines,
        entitlementRows: [
          { label: 'راتب عن المدة' },
          { label: 'بدل سيارة' },
          { label: 'بدل إضافي' },
          fullMonthAllowanceAdvance > 0
            ? {
                label: 'بدلات أخرى',
                fromDate: leaveMonthStartIso,
                toDate: leaveMonthEndIso,
                daysLabel: 'بدل شهر ' + String(Number(leaveStartMonth.slice(5, 7))),
                amountKwd: fullMonthAllowanceAdvance,
                highlight: true,
              }
            : { label: 'بدلات أخرى' },
          {
            label: 'بدل إجازة',
            fromDate: firstLeaveDate,
            toDate: lastLeaveDate,
            daysLabel: paidOfficialHolidayDates.length > 0 ? `${paidLeaveDays} يوم (${countedDates.length} رصيد)` : `${paidLeaveDays} يوم`,
            amountKwd: leavePayThisMonth,
            highlight: true,
          },
          { label: 'بدل إنذار' },
          { label: 'مكافأة نهاية الخدمة' },
          { label: 'الادخار' },
        ],
        rtl: true,
      });
      await shareOrDownloadFile(blob, 'aamaly-leave-entitlement-' + selectedMonth + '.pdf', 'Aamaly annual leave entitlement PDF', previewWindow);
    } catch {
      if (previewWindow && !previewWindow.closed) previewWindow.close();
      setNotice(text(c('تعذر إنشاء استمارة PDF. حاول مرة أخرى.', 'Could not create the leave entitlement PDF. Please try again.')));
    }
  };
  const formatPlanningMonthLabel = (ym: string) => {
    const [yStr, mStr] = ym.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    if (!y || !m) return ym;
    return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
  };
  const cashflowCurrencies = currencies.length ? currencies : ['KWD'];
  const varianceStatusMeta = (row: SalaryVarianceRow) => {
    switch (row.status) {
      case 'matched': return { label: text(c('مطابق', 'On plan')), tone: 'is-good' };
      case 'saved': return { label: text(c('وفر', 'Under budget')), tone: 'is-good' };
      case 'surplus': return { label: text(c('زيادة دخل', 'Above plan')), tone: 'is-good' };
      case 'overspent': return { label: text(c('تجاوز', 'Overspent')), tone: 'is-bad' };
      case 'shortfall': return { label: text(c('نقص دخل', 'Shortfall')), tone: 'is-bad' };
      case 'unplanned': return { label: text(c('خارج الخطة', 'Unplanned')), tone: 'is-bad' };
      default:
        return {
          label: row.plannerType === 'income' ? text(c('لم يُستلم', 'Not received')) : text(c('غير مدفوع', 'Unpaid')),
          tone: 'is-muted',
        };
    }
  };
  const formatSignedVariance = (val: number, cur: string) => {
    if (Math.abs(val) < 0.0005) return '0';
    return (val > 0 ? '+' : '−') + money(Math.abs(val), cur);
  };
  const projectionRowOrderMap = new Map(
    orderedProjectionTableLines
      .filter(line => line.kind === 'income-item' || line.kind === 'expense-item')
      .map((line, idx) => [line.key.replace(/^detail-/, ''), idx] as const)
  );
  const allVarianceRows = [...varianceReport.rows, ...varianceReport.unplannedRows].sort((a, b) => {
    if (a.plannerType !== b.plannerType) return a.plannerType === 'income' ? -1 : 1;
    if (Boolean(a.isUnplanned) !== Boolean(b.isUnplanned)) return a.isUnplanned ? 1 : -1;
    const ai = projectionRowOrderMap.get(a.key);
    const bi = projectionRowOrderMap.get(b.key);
    if (ai !== undefined && bi !== undefined) return ai - bi;
    if (ai !== undefined) return -1;
    if (bi !== undefined) return 1;
    return a.title.localeCompare(b.title, 'ar');
  });
  const filteredVarianceRows = allVarianceRows.filter(row => {
    if (varianceFilter === 'income') return row.plannerType === 'income';
    if (varianceFilter === 'commitment') return row.plannerType === 'commitment';
    if (varianceFilter === 'variance') return row.isUnplanned || (row.isPosted && Math.abs(row.variance) >= 0.0005) || !row.isPosted;
    return true;
  });
  const exportVarianceExcel = async () => {
    try {
      const headers = [
        text(c('البند', 'Item')),
        text(c('النوع', 'Type')),
        text(c('التصنيف', 'Category')),
        text(c('المفروض (المخطط)', 'Planned')),
        text(c('الفعلي', 'Actual')),
        text(c('الفرق (الانحراف)', 'Variance')),
        text(c('الحالة', 'Status')),
      ];
      const rows = allVarianceRows.map(row => [
        row.title,
        row.isUnplanned
          ? text(c('مصروف خارج الخطة', 'Unplanned expense'))
          : row.plannerType === 'income'
            ? text(c('دخل', 'Income'))
            : text(c('التزام', 'Commitment')),
        row.category,
        Number(row.plannedAmount.toFixed(3)),
        Number(row.actualAmount.toFixed(3)),
        Number(row.variance.toFixed(3)),
        varianceStatusMeta(row).label,
      ]);
      const sheets: StyledExcelSheetSpec[] = [
        {
          name: text(c('المخطط مقابل الفعلي', 'Planned vs Actual')),
          title: text(c('تقرير الفرق بين المخطط والفعلي — ', 'Planned vs. Actual Variance Report — ')) + planningMonth,
          subtitle: `${formatPlanningMonthLabel(planningMonth)} · ${varianceReport.currency}`,
          headers,
          rows,
          totalsRow: [
            text(c('إجمالي المصروفات والالتزامات', 'Total commitments & spending')),
            '',
            '',
            Number(varianceReport.plannedCommitments.toFixed(3)),
            Number(varianceReport.totalActualSpending.toFixed(3)),
            Number(varianceReport.totalSpendingVariance.toFixed(3)),
            varianceReport.totalSpendingVariance >= 0 ? text(c('ضمن الميزانية', 'Within budget')) : text(c('تجاوز الميزانية', 'Over budget')),
          ],
          statusColIndex: 6,
        },
      ];
      const blob = await buildStyledSheetsExcelBlob({ sheets, rtl });
      await shareOrDownloadFile(blob, 'aamaly-variance-report-' + planningMonth + '.xlsx', 'Aamaly Planned vs Actual Variance Report');
    } catch {
      setNotice(text(c('تعذر إنشاء تقرير Excel. حاول مرة أخرى.', 'Could not create the Excel report. Please try again.')));
    }
  };
  const exportVariancePdf = async () => {
    const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
    if (previewWindow) previewWindow.opener = null;
    try {
      const cur = varianceReport.currency;
      const summaryMetrics: StyledPdfSummaryMetric[] = [
        {
          label: text(c('الدخل (المخطط / المستلم)', 'Income (Planned / Received)')),
          value: `${money(varianceReport.plannedIncome, cur)} / ${money(varianceReport.actualIncome, cur)}`,
          tone: varianceReport.incomeVariance >= 0 ? 'green' : 'bronze',
        },
        { label: text(c('الالتزامات المخططة', 'Planned commitments')), value: money(varianceReport.plannedCommitments, cur), tone: 'bronze' },
        { label: text(c('إجمالي المصروف الفعلي', 'Total actual spending')), value: money(varianceReport.totalActualSpending, cur), tone: 'ink' },
        {
          label: text(c('الفرق عن المخطط', 'Spending variance')),
          value: formatSignedVariance(varianceReport.totalSpendingVariance, cur),
          tone: varianceReport.totalSpendingVariance >= 0 ? 'green' : 'red',
        },
      ];
      const headers = [
        text(c('البند', 'Item')),
        text(c('التصنيف', 'Category')),
        text(c('المفروض (المخطط)', 'Planned')),
        text(c('الفعلي', 'Actual')),
        text(c('الفرق', 'Variance')),
        text(c('الحالة', 'Status')),
      ];
      const pdfRows: StyledPdfTableRow[] = [];
      const incomeRows = varianceReport.rows.filter(r => r.plannerType === 'income');
      const commitmentRows = varianceReport.rows.filter(r => r.plannerType === 'commitment');
      if (incomeRows.length) {
        pdfRows.push({ kind: 'section', cells: [text(c('بنود الدخل', 'Income items'))] });
        incomeRows.forEach(row =>
          pdfRows.push({
            cells: [row.title, row.category, money(row.plannedAmount, cur), money(row.actualAmount, cur), formatSignedVariance(row.variance, cur), varianceStatusMeta(row).label],
          })
        );
      }
      if (commitmentRows.length) {
        pdfRows.push({ kind: 'section', cells: [text(c('الالتزامات والمصروفات المخططة', 'Planned commitments'))] });
        commitmentRows.forEach(row =>
          pdfRows.push({
            cells: [row.title, row.category, money(row.plannedAmount, cur), money(row.actualAmount, cur), formatSignedVariance(row.variance, cur), varianceStatusMeta(row).label],
          })
        );
      }
      if (varianceReport.unplannedRows.length) {
        pdfRows.push({ kind: 'section', cells: [text(c('مصروفات إضافية من السجل المالي (خارج الخطة)', 'Additional ledger expenses (outside plan)'))] });
        varianceReport.unplannedRows.forEach(row =>
          pdfRows.push({
            cells: [row.title, row.category, '0', money(row.actualAmount, cur), formatSignedVariance(row.variance, cur), varianceStatusMeta(row).label],
          })
        );
      }
      pdfRows.push({
        kind: 'total',
        cells: [
          text(c('إجمالي الصرف مقارنة بالمخطط', 'Total spending vs. planned')),
          '',
          money(varianceReport.plannedCommitments, cur),
          money(varianceReport.totalActualSpending, cur),
          formatSignedVariance(varianceReport.totalSpendingVariance, cur),
          varianceReport.totalSpendingVariance >= 0 ? text(c('ضمن الخطة', 'Within plan')) : text(c('تجاوز', 'Over plan')),
        ],
      });
      const blob = await buildStyledTablePdfBlob({
        title: text(c('تقرير الفرق بين المخطط والفعلي', 'Planned vs. Actual Variance Report')),
        subtitle: `${formatPlanningMonthLabel(planningMonth)} (${planningMonth}) · ${cur}`,
        summaryMetrics,
        headers,
        rows: pdfRows,
        statusColIndex: 5,
        rtl,
      });
      await shareOrDownloadFile(blob, 'aamaly-variance-report-' + planningMonth + '.pdf', 'Aamaly Planned vs Actual Variance Report', previewWindow);
    } catch {
      if (previewWindow && !previewWindow.closed) previewWindow.close();
      setNotice(text(c('تعذر إنشاء تقرير PDF. حاول مرة أخرى.', 'Could not create the PDF report. Please try again.')));
    }
  };

  return (
    <section className={'aw-workspace aw-' + cfg.accent + ' sp-salary-screen sp-salary-planner-screen'} dir={rtl ? 'rtl' : 'ltr'}>
      <section className="sp-household-diagnostic" style={{ margin: '12px 0 18px', padding: '14px', border: '1px solid var(--aw-border, #d7d0d4)', borderRadius: '12px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '16px' }}>
            {text(c('تفاصيل مدفوعات المنزل — الفترة المختارة', 'Household payment details — selected period'))}
          </h2>
          <span style={{ fontSize: '12px', opacity: 0.75 }}>{householdDiagnosticMonths.join(' · ')}</span>
        </div>
        <p style={{ margin: '8px 0 12px', fontSize: '12px', opacity: 0.8 }}>
          {text(c('جدول ظاهر للقراءة فقط؛ يعرض مصدر كل دفعة وتاريخها ودورة الراتب والحساب ومرجع حركة البنك. لا يتم تعديل المصروفات أو الحركات البنكية من هنا.', 'Read-only table showing each payment source, date, salary cycle, account and bank-ledger reference. No household expenses or bank entries are changed here.'))}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
          {householdDiagnosticTotals.map(entry => (
            <div key={entry.month} style={{ padding: '8px 10px', border: '1px solid var(--aw-border, #d7d0d4)', borderRadius: '9px', minWidth: '130px' }}>
              <div style={{ fontSize: '11px', opacity: 0.75 }}>{entry.month} · {text(c('عدد الدفعات', 'Payments'))}: {entry.count}</div>
              <strong>{entry.total.toFixed(3)} KWD</strong>
            </div>
          ))}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: '1420px', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead><tr>
              {[
                c('المصروف / المحل', 'Expense / merchant'), c('التصنيف', 'Category'),
                c('مبلغ الدفعة', 'Payment amount'), c('تاريخ المصروف', 'Expense date'),
                c('شهر الميزانية', 'Budget month'), c('تاريخ الدفع', 'Payment date'),
                c('دورة الراتب', 'Salary cycle'), c('أساس التصنيف', 'Attribution basis'),
                c('الحساب', 'Account ID'), c('مرجع حركة البنك', 'Bank ledger reference'),
                c('خصم الحساب', 'Account debit'), c('معرّف البند', 'Item ID'),
                c('معرّف الدفعة', 'Payment ID'),
              ].map((label, index) => <th key={index} style={{ textAlign: 'start', padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)', whiteSpace: 'nowrap' }}>{text(label)}</th>)}
            </tr></thead>
            <tbody>
              {householdPaymentDiagnostics.length ? householdPaymentDiagnostics.map(row => (
                <tr key={row.key}>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.title}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.category}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)', whiteSpace: 'nowrap' }}>{row.amount.toFixed(3)} {row.amountCurrency}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.itemDate}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.itemMonth}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.paymentDate}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.paymentCycle}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.dateSource}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.accountId}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.ledgerEntryId}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)', whiteSpace: 'nowrap' }}>{String(row.accountDebit)} {row.accountCurrency}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.itemId}</td>
                  <td style={{ padding: '7px', borderBottom: '1px solid var(--aw-border, #d7d0d4)' }}>{row.paymentId}</td>
                </tr>
              )) : <tr><td colSpan={13} style={{ padding: '10px' }}>{text(c('لا توجد دفعات منزل مسجلة في هاتين الدورتين.', 'No household payments recorded in these two salary cycles.'))}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <header className="sp-hero">
        <div className="sp-hero-copy">
          <span className="sp-hero-eyebrow">{text(c('إدارة الدخل والتدفقات', 'INCOME & CASH FLOW'))}</span>
          <div className="sp-hero-title-row">
            <span className="sp-hero-icon" aria-hidden="true">
              <Banknote size={20} strokeWidth={2.1} />
            </span>
            <h1>{text(cfg.title)}</h1>
          </div>
          <p>
            {text(
              c(
                'سجّل الدخل هنا، وأضف الالتزامات من موديول الالتزامات لتظهر تلقائياً في خطة الراتب.',
                'Add income here. Create commitments in the Commitments module and they will appear automatically in the salary plan.'
              )
            )}
          </p>
        </div>
        <div className="sp-hero-cta-wrap">
          <button type="button" className="sp-hero-cta" onClick={() => openSalaryCreate('income')}>
            <Plus size={17} strokeWidth={2.6} />
            <span>{text(c('إضافة دخل', 'Add income'))}</span>
          </button>
        </div>
      </header>

      <p className="sp-fx-caption sp-salary-fx-caption">
        {egpToKwd
          ? text(c('سعر الصرف: 1 جنيه = ', 'Exchange rate: 1 EGP = ')) + egpToKwd.toFixed(6) + ' KWD' + (fxUpdatedAt ? ' · ' + fxUpdatedAt : '')
          : text(c('جارٍ تحميل سعر الصرف؛ ستظهر الأقساط بعد وصول السعر.', 'Loading exchange rate; installments will appear after the rate loads.'))}
      </p>

      <div className="sp-kpi-grid sp-salary-kpi-grid">
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('المتاح الفعلي الآن', 'Actual available now'))}</span>
          <strong className="sp-kpi-val is-bronze">
            {cashflowCurrencies.map(cur => money(actualAvailableNowFor(cur), cur)).join(' · ')}
          </strong>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('الدخل المتوقع خلال الشهر', 'Expected income this month'))}</span>
          <strong className="sp-kpi-val is-ink">
            {cashflowCurrencies.map(cur => {
              const kpi = salaryKpisFor(cur);
              return money(sumMoneyValues([kpi.receivedIncome, kpi.unreceivedIncome]), cur);
            }).join(' · ')}
          </strong>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('المصروفات المتوقعة خلال الشهر', 'Expected expenses this month'))}</span>
          <strong className="sp-kpi-val is-bronze">
            {cashflowCurrencies.map(cur => {
              const kpi = salaryKpisFor(cur);
              return money(sumMoneyValues([kpi.paidCommitments, kpi.expectedCommitments]), cur);
            }).join(' · ')}
          </strong>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('الصافي المتوقع بنهاية الشهر', 'Expected balance at month end'))}</span>
          <strong className="sp-kpi-val is-ink">
            {cashflowCurrencies.map(cur => {
              const kpi = salaryKpisFor(cur);
              return money(sumMoneyValues([actualAvailableNowFor(cur), kpi.unreceivedIncome, -kpi.expectedCommitments]), cur);
            }).join(' · ')}
          </strong>
        </article>
      </div>

      <section className="sp-cashflow-card" aria-label={text(c('ملخص التدفق النقدي', 'Cash-flow overview'))}>
        <div className="sp-cashflow-head">
          <h2>{text(c('ملخص التدفق النقدي', 'Cash-flow overview'))}</h2>
          <p className="sp-cashflow-sub">{text(c('كل عملة مستقلة ولا يتم جمع عملات مختلفة.', 'Currencies are kept separate.'))}</p>
        </div>
        <div className="sp-cashflow-rows">
          {cashflowCurrencies.map(cur => {
            const kpi = salaryKpisFor(cur);
            const actualAvailable = actualAvailableNowFor(cur);
            const expectedRemaining = sumMoneyValues([actualAvailable, kpi.unreceivedIncome, -kpi.expectedCommitments]);
            return (
              <div key={cur} className="sp-cashflow-split">
                <div className="sp-cashflow-col">
                  <span className="sp-cashflow-col-label">
                    {text(c('الصافي المتوقع بنهاية الشهر - ', 'Expected balance at month end - '))}
                    {cur}
                  </span>
                  <strong className={'sp-cashflow-val is-bronze' + (expectedRemaining < 0 ? ' is-negative' : '')}>
                    {money(expectedRemaining, cur)}
                  </strong>
                  <span className="sp-cashflow-formula">
                    {text(c('المتاح ', 'Available '))}
                    {money(actualAvailable, cur)} + {text(c('الدخل المتبقي ', 'Remaining income '))}
                    {money(kpi.unreceivedIncome, cur)} − {text(c('المصروفات المتبقية ', 'Remaining expenses '))}
                    {money(kpi.expectedCommitments, cur)}
                  </span>
                </div>
                <div className="sp-cashflow-col">
                  <span className="sp-cashflow-col-label">
                    {text(c('المتاح الفعلي الآن', 'Actual available now'))}
                  </span>
                  <strong className={'sp-cashflow-val is-ink' + (actualAvailable < 0 ? ' is-negative' : '')}>
                    {money(actualAvailable, cur)}
                  </strong>
                  <span className="sp-cashflow-formula">
                    {text(c('رصيد الحسابات الفعلي + صافي الحركات غير المرتبطة بالحساب خلال الشهر السابق والحالي.', 'Live account balances + net unlinked posted movements in the previous and current months.'))}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="sp-cashflow-bar" aria-hidden="true" />
      </section>

      <section className="sp-budget-section" aria-label={text(c('تفاصيل الميزانية', 'Budget details'))}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text(c('التسويات والتاريخ', 'SETTLEMENTS & TIMELINE'))}</span>
            <h2>{text(c('تفاصيل الميزانية', 'Budget Details'))}</h2>
            <span className="sp-budget-brand">AAMALY - YOUR LIFE IN BALANCE</span>
          </div>
          <div className="sp-budget-tools">
            <span className="sp-budget-currency">{text(c('بالدينار الكويتي (KWD)', 'In Kuwaiti Dinars (KWD)'))}</span>
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={exportPlannerPdf}>
                <FileText size={14} />
                <span>PDF</span>
              </button>
              <button type="button" className="sp-export-btn" onClick={exportPlannerExcel}>
                <Download size={14} />
                <span>Excel</span>
              </button>
            </div>
            <div className="tr-month-range-filters sp-budget-range-filters" aria-label={text(c('تصفية نطاق الشهور', 'Filter month range'))}>
              <label>{text(c('من', 'From'))} <input className="sp-budget-month-input" type="month" value={tableStartMonth} onChange={e => setTableStartMonth(e.target.value)} /></label>
              <label>{text(c('إلى', 'To'))} <input className="sp-budget-month-input" type="month" value={tableEndMonth} onChange={e => setTableEndMonth(e.target.value)} /></label>
            </div>
          </div>
        </div>
        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text(c('البند', 'Item'))}</th>
                  {projectionMonths.map(month => (
                    <th key={month}>{month}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orderedProjectionTableLines.map(line => {
                  const fixedTotal =
                    line.kind === 'opening' || line.kind === 'income-total' || line.kind === 'expense-total' || line.kind === 'net-total';
                  return (
                    <tr
                      key={line.key}
                      data-salary-line-key={line.key}
                      onDragOver={event => {
                        if (draggedSalaryLine && !fixedTotal) event.preventDefault();
                      }}
                      onDrop={() => {
                        if (!fixedTotal) reorderSalaryLine(line.key);
                      }}
                      className={'sp-row-' + line.kind + (draggedSalaryLine === line.key ? ' is-dragging' : '')}
                    >
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{line.label}</span>
                          {line.kind === 'income-item' &&
                            projectionItemsByMonth.some(mItems =>
                              mItems.some(
                                item =>
                                  item.plannerType === 'income' &&
                                  item.sourceSalaryId !== 'eos-profile' &&
                                  salaryDetailKey(item) === line.key.replace(/^detail-/, '')
                              )
                            ) && (
                              <button
                                type="button"
                                className="sp-inline-act"
                                title={text(c('حذف بند الدخل', 'Delete income item'))}
                                aria-label={text(c('حذف بند الدخل', 'Delete income item'))}
                                onClick={event => {
                                  event.stopPropagation();
                                  deleteManualIncome(line.key.replace(/^detail-/, ''));
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          {!fixedTotal && (
                            <span
                              className="sp-row-order-tools"
                              title={text(c('اسحب وأفلت لإعادة الترتيب', 'Drag and drop to reorder'))}
                              aria-label={text(c('اسحب وأفلت لإعادة الترتيب', 'Drag and drop to reorder'))}
                              draggable
                              onDragStart={event => {
                                event.stopPropagation();
                                setDraggedSalaryLine(line.key);
                              }}
                              onDragEnd={() => setDraggedSalaryLine(null)}
                              onTouchStart={event => {
                                event.preventDefault();
                                setDraggedSalaryLine(line.key);
                              }}
                              onTouchEnd={event => {
                                const touch = event.changedTouches[0];
                                const target = touch
                                  ? document.elementFromPoint(touch.clientX, touch.clientY)?.closest('tr[data-salary-line-key]')
                                  : null;
                                const targetKey = target?.getAttribute('data-salary-line-key');
                                if (targetKey) reorderSalaryLine(targetKey);
                                else setDraggedSalaryLine(null);
                              }}
                            >
                              <GripVertical size={16} />
                            </span>
                          )}
                          {line.kind === 'income-total' && (
                            <span className="sp-row-badge is-plus" aria-hidden="true">
                              +
                            </span>
                          )}
                          {line.kind === 'expense-total' && (
                            <span className="sp-row-badge is-minus" aria-hidden="true">
                              −
                            </span>
                          )}
                        </span>
                      </th>
                      {line.values.map((value, index) => {
                        const isExpenseLine = line.kind === 'expense-item' || line.kind === 'expense-total';
                        const formattedVal = value === null ? '—' : plannerAmount(isExpenseLine ? -Math.abs(value) : value, line.currency);
                        if (value !== null && (line.kind === 'income-item' || line.kind === 'expense-item')) {
                          const matching =
                            line.key === 'detail-eos-profile-payroll'
                              ? projectionItemsByMonth[index].filter(
                                  candidate => candidate.sourceSalaryId === 'eos-profile' && candidate.plannerType === 'income'
                                )
                              : projectionItemsByMonth[index].filter(
                                  candidate => salaryDetailKey(candidate) === line.key.replace(/^detail-/, '')
                                );
                          const interactive =
                            line.kind === 'income-item'
                              ? matching.filter(candidate => candidate.plannerType === 'income')
                              : matching.filter(candidate => candidate.plannerType === 'commitment' && candidate.kind !== 'expense');
                          if (interactive.length > 0) {
                            const doneStatus = line.kind === 'income-item' ? 'received' : 'paid';
                            const isDone = interactive.every(candidate => candidate.status === doneStatus);
                            const isPartial = !isDone && interactive.some(candidate => candidate.status === 'partial' || candidate.status === doneStatus);
                            const plannedSum = sumMoneyValues(interactive.map(candidate => candidate.amount || 0));
                            const paidSum = sumMoneyValues(
                              interactive.map(candidate => {
                                if (candidate.status === doneStatus) return effectiveRowAmount(candidate);
                                if (candidate.status === 'partial') return parseFlexibleNumber(candidate.actualAmount || 0);
                                return 0;
                              })
                            );
                            const syncedUnpaidSum = sumMoneyValues(
                              interactive.map(candidate => candidate.householdSyncedUnpaidKwd ?? 0)
                            );
                            const remainingSum = isDone
                              ? 0
                              : Math.max(Math.max(0, sumMoneyValues([plannedSum, -paidSum])), syncedUnpaidSum);
                            const isIncome = line.kind === 'income-item';
                            const cellNumeric = (isDone || isPartial) && paidSum > 0.0005 ? paidSum : value;
                            const cellDisplayVal = cellNumeric === null ? '—' : plannerAmount(isExpenseLine ? -Math.abs(cellNumeric) : cellNumeric, line.currency);
                            return (
                              <td
                                key={projectionMonths[index]}
                                className={[
                                  'sp-tap-cell',
                                  typeof value === 'number' && value < 0 ? 'is-negative' : '',
                                  isExpenseLine ? 'is-expense' : '',
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                                  <button
                                    type="button"
                                    className={'sp-cell-tap-btn' + (isDone ? ' is-paid' : isPartial ? ' is-partial' : '')}
                                    aria-pressed={isDone}
                                    aria-label={text(
                                      isDone
                                        ? isIncome
                                          ? c('إلغاء تحديد المستلم فعلياً', 'Undo actual receipt')
                                          : c('إلغاء تحديد المدفوع فعلياً', 'Undo actual payment')
                                        : isIncome
                                          ? c('تحديد كمستلم فعلياً', 'Mark as actually received')
                                          : c('تحديد كمدفوع فعلياً', 'Mark as actually paid')
                                    )}
                                    title={text(
                                      isDone
                                        ? isIncome
                                          ? c('تم الاستلام — اضغط لإلغاء التحديد', 'Received — tap to undo')
                                          : c('مدفوع فعلياً — اضغط لإلغاء التحديد', 'Paid — tap to undo')
                                        : isPartial
                                          ? c('مدفوع جزئياً — اضغط لدفع الباقي أو البدء من جديد', 'Partially paid — tap to pay remaining or reset')
                                          : isIncome
                                            ? c('اضغط لتحديده كمستلم فعلياً', 'Tap to mark as received')
                                            : c('اضغط لتحديده كمدفوع فعلياً', 'Tap to mark as paid')
                                    )}
                                    onClick={event => {
                                      event.stopPropagation();
                                      toggleProjectionStatus(projectionMonths[index], matching, isIncome ? 'income' : 'commitment');
                                    }}
                                  >
                                    <span className="sp-cell-val">{cellDisplayVal}</span>
                                    {matching.some(candidate => candidate.originalCurrency === 'USD') && (
                                      <span className="sp-fx-caption">
                                        {currencyFormat(
                                          String(
                                            matching.reduce(
                                              (sum, candidate) =>
                                                sum + parseFlexibleNumber(candidate.originalActualAmount || candidate.originalAmount || '0'),
                                              0
                                            )
                                          ),
                                          'USD',
                                          language
                                        )}{' '}
                                        {'≈'}
                                      </span>
                                    )}
                                    <span className="sp-cell-state">
                                      {isDone
                                        ? text(isIncome ? c('مستلم ✓', 'Received ✓') : c('مدفوع ✓', 'Paid ✓'))
                                        : isPartial
                                          ? text(isIncome ? c('مستلم', 'Received') : c('مدفوع', 'Paid'))
                                          : text(c('متوقع', 'Planned'))}
                                    </span>
                                    {isPartial && remainingSum > 0.0005 && (
                                      <span className="sp-cell-rem">
                                        {text(c('متبقي ', 'Remaining '))}
                                        {money(remainingSum, line.currency)} {line.currency === 'KWD' ? text(c('د.ك', 'KWD')) : line.currency}
                                      </span>
                                    )}
                                  </button>
                                  {isIncome &&
                                    matching.some(
                                      candidate =>
                                        candidate.sourceSalaryId === 'eos-profile' && candidate.title === 'الراتب الشامل من نهاية الخدمة'
                                    ) &&
                                    annualLeaveRanges.some(
                                      leave => previousCalendarMonth(leave.startDate.slice(0, 7)) === projectionMonths[index]
                                    ) && (
                                      <button
                                        type="button"
                                        className="sp-inline-act"
                                        title={text(c('إنشاء استمارة الإجازة PDF', 'Generate leave entitlement PDF'))}
                                        aria-label={text(c('إنشاء استمارة الإجازة PDF', 'Generate leave entitlement PDF'))}
                                        onClick={event => {
                                          event.stopPropagation();
                                          void exportLeaveEntitlementPdf(projectionMonths[index]);
                                        }}
                                      >
                                        <FileText size={14} />
                                      </button>
                                    )}
                                </div>
                              </td>
                            );
                          }
                        }
                        return (
                          <td
                            key={projectionMonths[index]}
                            className={[
                              typeof value === 'number' && value < 0 ? 'is-negative' : '',
                              isExpenseLine ? 'is-expense' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          >
                            {formattedVal}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sp-budget-note">
          {text(
            c(
              'الأقساط تُحسب تلقائياً من جداولها. الاستحقاق حتى يوم 25 يُحمّل على راتب الشهر السابق، وما بعد يوم 25 على راتب نفس الشهر. اضغط ضغطة واحدة مباشرة على خلية أي مبلغ لتحديد الدخل كمستلم أو الالتزام كمدفوع فعلياً.',
              'Installments are imported automatically from their schedules. Due dates through the 25th are assigned to the previous salary month. Tap directly on any amount cell once to mark it as received or paid.'
            )
          )}
        </p>
      </section>

      <section className="sp-budget-section sp-variance-section" aria-label={text(c('تقرير الفرق بين المخطط والفعلي', 'Planned vs. Actual Variance Report'))}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text(c('تحليل الأداء المالي', 'BUDGET VARIANCE'))}</span>
            <h2>{text(c('المخطط مقابل الفعلي', 'Planned vs. Actual'))}</h2>
            <span className="sp-budget-brand">
              {formatPlanningMonthLabel(planningMonth)} · {planningMonth}
            </span>
          </div>
          <div className="sp-budget-tools">
            <span className="sp-budget-currency">{varianceReport.currency}</span>
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={exportVariancePdf}>
                <FileText size={14} />
                <span>PDF</span>
              </button>
              <button type="button" className="sp-export-btn" onClick={exportVarianceExcel}>
                <Download size={14} />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

        <div className="sp-variance-summary">
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('الدخل (المستلم / المفروض)', 'Income (Actual / Planned)'))}</span>
            <strong className="sp-variance-metric-val">
              {money(varianceReport.actualIncome, varianceReport.currency)}
              <small> / {money(varianceReport.plannedIncome, varianceReport.currency)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.incomeVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('الفرق: ', 'Diff: '))}
              {formatSignedVariance(varianceReport.incomeVariance, varianceReport.currency)}
            </span>
          </article>
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('الالتزامات المخططة', 'Planned commitments'))}</span>
            <strong className="sp-variance-metric-val">
              {money(varianceReport.actualPaidCommitments, varianceReport.currency)}
              <small> / {money(varianceReport.plannedCommitments, varianceReport.currency)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.commitmentVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('وفر/متبقي: ', 'Saved/Left: '))}
              {formatSignedVariance(varianceReport.commitmentVariance, varianceReport.currency)}
            </span>
          </article>
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('الصرف الفعلي', 'Actual spending'))}</span>
            <strong className="sp-variance-metric-val">{money(varianceReport.totalActualSpending, varianceReport.currency)}</strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.totalSpendingVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('الفرق: ', 'Diff: '))}
              {formatSignedVariance(varianceReport.totalSpendingVariance, varianceReport.currency)}
              {varianceReport.unplannedLedgerExpenses > 0 && (
                <small className="sp-variance-unplanned-note">
                  {text(c('خارج الخطة: ', 'Unplanned: '))}
                  {money(varianceReport.unplannedLedgerExpenses, varianceReport.currency)}
                </small>
              )}
            </span>
          </article>
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('صافي المتبقي', 'Net remaining'))}</span>
            <strong className={'sp-variance-metric-val' + (varianceReport.actualNetRemaining < 0 ? ' is-negative' : '')}>
              {money(varianceReport.actualNetRemaining, varianceReport.currency)}
              <small> / {money(varianceReport.plannedNetRemaining, varianceReport.currency)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.netVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('الفرق: ', 'Diff: '))}
              {formatSignedVariance(varianceReport.netVariance, varianceReport.currency)}
            </span>
          </article>
        </div>

        <div className="sp-variance-filters" role="tablist" aria-label={text(c('تصفية بنود التقرير', 'Filter variance report'))}>
          {(
            [
              ['all', text(c('الكل', 'All'))],
              ['income', text(c('الدخل', 'Income'))],
              ['commitment', text(c('الالتزامات', 'Commitments'))],
              ['variance', text(c('الفروقات فقط', 'Variances'))],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={varianceFilter === key}
              className={'sp-variance-filter-btn' + (varianceFilter === key ? ' is-active' : '')}
              onClick={() => setVarianceFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table sp-variance-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text(c('البند', 'Item'))}</th>
                  <th>{text(c('المفروض', 'Planned'))}</th>
                  <th>{text(c('الفعلي', 'Actual'))}</th>
                  <th>{text(c('الفرق', 'Diff'))}</th>
                  <th className="sp-col-status">{text(c('الحالة', 'Status'))}</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const incomeVarianceRows = filteredVarianceRows.filter(row => row.plannerType === 'income');
                  const expenseVarianceRows = filteredVarianceRows.filter(row => row.plannerType !== 'income');
                  const renderVarianceRow = (row: (typeof filteredVarianceRows)[number]) => {
                    const statusMeta = varianceStatusMeta(row);
                    const matchingMonthItems = row.isUnplanned
                      ? []
                      : monthItems.filter(candidate => salaryDetailKey(candidate) === row.key);
                    const isEditingThis = editingVarianceKey === row.key;
                    const isExpenseRow = row.plannerType !== 'income';
                    const diffTone = !row.isPosted
                      ? ''
                      : Math.abs(row.variance) < 0.0005
                        ? ''
                        : row.variance > 0
                          ? 'is-positive'
                          : 'is-negative';
                    return (
                      <tr
                        key={row.key}
                        className={(isExpenseRow ? 'sp-row-expense-item' : 'sp-row-income-item') + (row.isUnplanned ? ' sp-variance-row-unplanned' : '')}
                      >
                        <th className="sp-col-item">
                          <span className="sp-item-label">
                            <span>{row.title}</span>
                          </span>
                        </th>
                        <td className={isExpenseRow ? 'is-expense' : ''}>
                          {row.isUnplanned ? '0' : plannerAmount(isExpenseRow ? -Math.abs(row.plannedAmount) : row.plannedAmount, row.currency)}
                        </td>
                        <td className={isExpenseRow ? 'is-expense' : ''}>
                          {isEditingThis ? (
                            <div className="sp-variance-inline-edit">
                              <input
                                type="text"
                                inputMode="decimal"
                                autoFocus
                                value={varianceActualDraft}
                                onChange={e => setVarianceActualDraft(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveVarianceActualAmount(planningMonth, matchingMonthItems, row.plannerType, varianceActualDraft);
                                  } else if (e.key === 'Escape') {
                                    setEditingVarianceKey(null);
                                    setVarianceActualDraft('');
                                  }
                                }}
                                aria-label={text(c('المبلغ الفعلي', 'Actual amount'))}
                              />
                              <button
                                type="button"
                                className="sp-inline-act is-save"
                                aria-label={text(c('حفظ', 'Save'))}
                                onClick={() =>
                                  saveVarianceActualAmount(planningMonth, matchingMonthItems, row.plannerType, varianceActualDraft)
                                }
                              >
                                <Check size={12} />
                              </button>
                              <button
                                type="button"
                                className="sp-inline-act"
                                aria-label={text(c('إلغاء', 'Cancel'))}
                                onClick={() => {
                                  setEditingVarianceKey(null);
                                  setVarianceActualDraft('');
                                }}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <div className="sp-variance-tap-wrap">
                              {!row.isUnplanned ? (() => {
                                const doneStat = row.plannerType === 'income' ? 'received' : 'paid';
                                const isFullyDone = matchingMonthItems.length > 0
                                  ? matchingMonthItems.every(candidate => candidate.status === doneStat)
                                  : row.isPosted && row.variance <= 0.0005;
                                const isPartialRow = !isFullyDone && (row.actualAmount > 0 || matchingMonthItems.some(candidate => candidate.status === 'partial'));
                                const syncedUnpaidRow = sumMoneyValues(
                                  matchingMonthItems.map(candidate => candidate.householdSyncedUnpaidKwd ?? 0)
                                );
                                const remainingRowAmt = isFullyDone
                                  ? 0
                                  : Math.max(Math.max(0, sumMoneyValues([row.plannedAmount, -row.actualAmount])), syncedUnpaidRow);
                                return (
                                <button
                                  type="button"
                                  className={'sp-cell-tap-btn sp-cell-tap-compact' + (isFullyDone ? ' is-paid' : isPartialRow ? ' is-partial' : '')}
                                  aria-pressed={isFullyDone}
                                  onClick={event => {
                                    event.stopPropagation();
                                    toggleProjectionStatus(planningMonth, matchingMonthItems, row.plannerType);
                                  }}
                                >
                                  <span className="sp-cell-val">
                                    {row.actualAmount > 0
                                      ? plannerAmount(isExpenseRow ? -Math.abs(row.actualAmount) : row.actualAmount, row.currency)
                                      : '0'}
                                  </span>
                                  <span className="sp-cell-state">
                                    {isFullyDone
                                      ? text(row.plannerType === 'income' ? c('مستلم ✓', 'Received ✓') : c('مدفوع ✓', 'Paid ✓'))
                                      : isPartialRow
                                        ? text(row.plannerType === 'income' ? c('مستلم', 'Received') : c('مدفوع', 'Paid'))
                                        : text(c('متوقع', 'Planned'))}
                                  </span>
                                  {isPartialRow && remainingRowAmt > 0.0005 && (
                                    <span className="sp-cell-rem">
                                      {text(c('متبقي ', 'Remaining '))}
                                      {money(remainingRowAmt, row.currency)} {row.currency === 'KWD' ? text(c('د.ك', 'KWD')) : row.currency}
                                    </span>
                                  )}
                                </button>
                                );
                              })() : (
                                <span>
                                  {row.actualAmount > 0
                                    ? plannerAmount(isExpenseRow ? -Math.abs(row.actualAmount) : row.actualAmount, row.currency)
                                    : '0'}
                                </span>
                              )}
                              {!row.isUnplanned && !matchingMonthItems.every(candidate => candidate.isSyntheticHouseholdRow) && (
                                <button
                                  type="button"
                                  className="sp-variance-edit-btn"
                                  title={text(c('تعديل المبلغ الفعلي', 'Edit actual amount'))}
                                  aria-label={text(c('تعديل المبلغ الفعلي', 'Edit actual amount'))}
                                  onClick={event => {
                                    event.stopPropagation();
                                    setEditingVarianceKey(row.key);
                                    setVarianceActualDraft(
                                      String(row.isPosted ? row.actualAmount : row.plannedAmount)
                                    );
                                  }}
                                >
                                  <Pencil size={13} />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className={diffTone}>{formatSignedVariance(row.variance, row.currency)}</td>
                        <td className="sp-col-status">
                          <span className={'sp-variance-pill ' + statusMeta.tone}>{statusMeta.label}</span>
                        </td>
                      </tr>
                    );
                  };

                  if (!filteredVarianceRows.length) {
                    return (
                      <tr>
                        <td colSpan={5} className="sp-variance-empty">
                          {text(c('لا توجد بنود مطابقة للتصفية الحالية في هذا الشهر.', 'No items match the current filter for this month.'))}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <>
                      {varianceFilter === 'all' && (
                        <tr className="sp-row-opening">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('الرصيد الافتتاحي', 'Opening balance'))}</span>
                            </span>
                          </th>
                          <td>{plannerAmount(varianceReport.openingBalance, varianceReport.currency)}</td>
                          <td>{plannerAmount(varianceReport.openingBalance, varianceReport.currency)}</td>
                          <td>0</td>
                          <td className="sp-col-status">
                            <span className="sp-variance-pill is-muted">{text(c('افتتاحي', 'Opening'))}</span>
                          </td>
                        </tr>
                      )}
                      {incomeVarianceRows.map(renderVarianceRow)}
                      {incomeVarianceRows.length > 0 && (
                        <tr className="sp-row-income-total">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('إجمالي الدخل', 'Total income'))}</span>
                              <span className="sp-row-badge is-plus" aria-hidden="true">
                                +
                              </span>
                            </span>
                          </th>
                          <td>{plannerAmount(varianceReport.plannedIncome, varianceReport.currency)}</td>
                          <td>{plannerAmount(varianceReport.actualIncome, varianceReport.currency)}</td>
                          <td className={varianceReport.incomeVariance < 0 ? 'is-negative' : 'is-positive'}>
                            {formatSignedVariance(varianceReport.incomeVariance, varianceReport.currency)}
                          </td>
                          <td className="sp-col-status">
                            <span className={'sp-variance-pill ' + (varianceReport.incomeVariance >= 0 ? 'is-good' : 'is-bad')}>
                              {varianceReport.incomeVariance >= 0 ? text(c('مكتمل', 'On target')) : text(c('متبقي', 'Shortfall'))}
                            </span>
                          </td>
                        </tr>
                      )}
                      {expenseVarianceRows.map(renderVarianceRow)}
                      {expenseVarianceRows.length > 0 && (
                        <tr className="sp-row-expense-total">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('إجمالي الالتزامات', 'Total commitments'))}</span>
                              <span className="sp-row-badge is-minus" aria-hidden="true">
                                −
                              </span>
                            </span>
                          </th>
                          <td className="is-expense">
                            {plannerAmount(-Math.abs(varianceReport.plannedCommitments), varianceReport.currency)}
                          </td>
                          <td className="is-expense">
                            {plannerAmount(-Math.abs(varianceReport.totalActualSpending), varianceReport.currency)}
                          </td>
                          <td className={varianceReport.totalSpendingVariance < 0 ? 'is-negative' : 'is-positive'}>
                            {formatSignedVariance(varianceReport.totalSpendingVariance, varianceReport.currency)}
                          </td>
                          <td className="sp-col-status">
                            <span className={'sp-variance-pill ' + (varianceReport.totalSpendingVariance >= 0 ? 'is-good' : 'is-bad')}>
                              {varianceReport.totalSpendingVariance >= 0 ? text(c('ضمن الخطة', 'Within plan')) : text(c('تجاوز', 'Over plan'))}
                            </span>
                          </td>
                        </tr>
                      )}
                      {allVarianceRows.length > 0 && (
                        <tr className="sp-row-net-total">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('صافي المتبقي', 'Net remaining'))}</span>
                            </span>
                          </th>
                          <td>{plannerAmount(varianceReport.plannedNetRemaining, varianceReport.currency)}</td>
                          <td className={varianceReport.actualNetRemaining < 0 ? 'is-negative' : ''}>
                            {plannerAmount(varianceReport.actualNetRemaining, varianceReport.currency)}
                          </td>
                          <td className={varianceReport.netVariance < 0 ? 'is-negative' : 'is-positive'}>
                            {formatSignedVariance(varianceReport.netVariance, varianceReport.currency)}
                          </td>
                          <td className="sp-col-status">
                            {varianceReport.netVariance >= 0 ? text(c('أفضل', 'Better')) : text(c('أقل', 'Below'))}
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sp-budget-note">
          {text(
            c(
              'اضغط على أيقونة التعديل بجانب المبلغ الفعلي لإدخال القيمة الحقيقية ومقارنتها مباشرة بالمخطط.',
              'Tap the edit icon next to any actual amount to enter the exact value and compare it against your plan.'
            )
          )}
        </p>
      </section>

      <div className="aw-panel">
        <div className="aw-panel-heading">
          <h2>{text(c('مطابقة الحسابات مع السجل المالي', 'Accounts & ledger reconciliation'))}</h2>
          <span className="aw-footnote">{text(c('مراجعة تلقائية حسب العملة', 'Automatic check by currency'))}</span>
        </div>
        {reconciliationProblems.length === 0 && unlinkedCurrencyCount === 0 && incompleteTransferCount === 0 ? (
          <p>{accountReconciliation.length ? text(c('تمت مطابقة الرصيد الافتتاحي مع الحركات المسجلة المرتبطة بكل حساب، والتحويلات المكتملة.', 'Opening balances reconcile with linked ledger movements and completed transfers.')) : text(c('لا توجد حسابات بنكية أو نقدية لإجراء المطابقة.', 'No bank or cash accounts are available to reconcile.'))}</p>
        ) : (
          <>
            <p className="aw-notice" role="alert">
              {text(
                c(
                  'يوجد اختلاف أو حركات غير مرتبطة بحساب. لا تعدّل الرصيد لإخفاء الفرق؛ راجع مصدره أولاً.',
                  'A balance difference or unlinked transaction was found. Do not change balances to hide it; review the source first.'
                )
              )}
            </p>
            {reconciliationProblems.map(item => (
              <div className="aw-report-list" key={item.currency}>
                <div>
                  <span>
                    <strong>{item.currency}</strong>
                    <small>
                      {text(c('الرصيد المتوقع من الحركات', 'Expected from ledger'))}: {money(item.expected, item.currency)} ·{' '}
                      {text(c('الرصيد الفعلي', 'Actual account balance'))}: {money(item.ending, item.currency)}
                    </small>
                  </span>
                  <strong>
                    {text(c('الفرق: ', 'Difference: '))}
                    {money(item.difference, item.currency)}
                  </strong>
                </div>
              </div>
            ))}
            {unlinkedCurrencyCount > 0 && (
              <div className="aw-report-list">
                {Object.entries(unlinkedMoneyTotals).map(([currency, values]) => (
                  <div key={currency}>
                    <span>
                      <strong>{currency}</strong>
                      <small>
                        {text(c('دخل غير مربوط: ', 'Unlinked income: '))}
                        {money(values.income, currency)} · {text(c('مصروف غير مربوط: ', 'Unlinked expenses: '))}
                        {money(values.expense, currency)}
                      </small>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {incompleteTransferCount > 0 && (
              <p className="aw-notice" role="alert">
                {text(c('توجد تحويلات بين عملات مختلفة بدون مبلغ مستلم محدد؛ لم يتم احتساب طرفيها في أرصدة الحسابات حتى تكتمل بيانات التحويل. عدد التحويلات: ', 'Cross-currency transfers are missing their received amounts, so neither side is posted to account balances until completed. Transfers: '))}
                {incompleteTransferCount}
              </p>
            )}
            <p className="aw-footnote">
              {text(
                c(
                  'خطوات الحل: راجع الرصيد الافتتاحي لكل حساب، اربط الحركات بالحساب الصحيح، تحقق من التحويلات بين الحسابات، وابحث عن راتب أو قسط مكرر أو قيد ناقص.',
                  'Suggested checks: verify each account opening balance, link transactions to the correct account, review transfers, and look for duplicated salary/installment entries or missing postings.'
                )
              )}
            </p>
          </>
        )}
      </div>

      {notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}

      {modal && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget) {
              setModal(false);
              setEditing(null);
            }
          }}
        >
          <form className="aw-modal" onSubmit={saveSalary} dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{text(c('تفاصيل التخطيط المالي', 'FINANCIAL PLAN ITEM'))}</span>
                <h2>{text(c(editing ? 'تعديل بند' : 'إضافة بند جديد', editing ? 'Edit item' : 'Add new item'))}</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModal(false);
                  setEditing(null);
                }}
              >
                <X size={20} />
              </button>
            </header>
            <label>
              {text(c('نوع البند', 'Item type'))}
              <select
                value={salaryDraft.plannerType}
                disabled={!!editing}
                onChange={e =>
                  setSalaryDraft({
                    ...salaryDraft,
                    plannerType: e.target.value as 'income' | 'commitment',
                    status: 'expected',
                    accountId: '',
                    actualAmount: '',
                  })
                }
              >
                <option value="income">{text(c('دخل متوقع', 'Expected income'))}</option>
                <option value="commitment">{text(c('التزام متوقع', 'Expected commitment'))}</option>
              </select>
            </label>
            <label>
              {text(c('اسم البند', 'Item name'))}
              <input
                required
                value={salaryDraft.title}
                onChange={e => setSalaryDraft({ ...salaryDraft, title: e.target.value })}
                placeholder={text(c('مثال: الراتب الأساسي / إيجار / قسط السيارة', 'e.g. Salary / Rent / Car installment'))}
              />
            </label>
            <div className="aw-form-grid">
              <label>
                {text(c('القيمة', 'Amount'))}
                <input
                  required
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={salaryDraft.amount}
                  onChange={e => setSalaryDraft({ ...salaryDraft, amount: e.target.value })}
                />
              </label>
              <label>
                {text(c('العملة', 'Currency'))}
                <select
                  value={salaryDraft.currency}
                  onChange={e => setSalaryDraft({ ...salaryDraft, currency: e.target.value, accountId: '' })}
                >
                  {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {text(c('التصنيف', 'Category'))}
                <select value={salaryDraft.category} onChange={e => setSalaryDraft({ ...salaryDraft, category: e.target.value })}>
                  {(salaryDraft.plannerType === 'commitment' ? commitmentCategories : ['راتب', 'بدلات', 'أخرى']).map(x => (
                    <option key={x} value={x}>
                      {text(c(x, x))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {text(c('هل البند متكرر؟', 'Does this item repeat?'))}
                <select
                  value={salaryDraft.recurrence}
                  onChange={e => setSalaryDraft({ ...salaryDraft, recurrence: e.target.value as 'monthly' | 'yearly' | 'once' })}
                >
                  <option value="once">{text(c('لا، مرة واحدة', 'No, one time'))}</option>
                  <option value="monthly">{text(c('نعم، شهرياً', 'Yes, monthly'))}</option>
                  <option value="yearly">{text(c('نعم، سنوياً', 'Yes, yearly'))}</option>
                </select>
              </label>
            </div>
            {salaryDraft.plannerType === 'commitment' && (
              <div className="aw-panel">
                <div className="aw-panel-heading">
                  <h3>{text(c('إدارة تصنيفات الالتزامات', 'Manage commitment categories'))}</h3>
                </div>
                <div className="aw-form-grid">
                  <input
                    value={newCommitmentCategory}
                    onChange={e => setNewCommitmentCategory(e.target.value)}
                    placeholder={text(c('اسم التصنيف الجديد', 'New category name'))}
                  />
                  <button
                    type="button"
                    className="aw-secondary"
                    onClick={() => {
                      const name = newCommitmentCategory.trim();
                      if (!name) return;
                      if (commitmentCategories.some(item => item.toLocaleLowerCase() === name.toLocaleLowerCase())) {
                        setNotice(text(c('هذا التصنيف موجود بالفعل.', 'This category already exists.')));
                        return;
                      }
                      setCommitmentCategories(prev => [...prev, name]);
                      setSalaryDraft(prev => ({ ...prev, category: name }));
                      setNewCommitmentCategory('');
                      setNotice('');
                    }}
                  >
                    <Plus size={15} />
                    {text(c('إضافة تصنيف', 'Add category'))}
                  </button>
                </div>
                <div className="aw-record-actions">
                  {commitmentCategories.map(category => (
                    <span key={category} className="aw-status">
                      {category}
                      <button
                        type="button"
                        aria-label={text(c('حذف تصنيف ', 'Delete category ')) + category}
                        onClick={() => {
                          if (commitmentCategories.length === 1) {
                            setNotice(text(c('يجب الاحتفاظ بتصنيف واحد على الأقل.', 'Keep at least one category.')));
                            return;
                          }
                          setCommitmentCategories(prev => prev.filter(item => item !== category));
                          if (salaryDraft.category === category) setSalaryDraft(prev => ({ ...prev, category: 'أخرى' }));
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  ))}
                </div>
                <p className="aw-footnote">
                  {text(
                    c(
                      'حذف التصنيف لا يحذف الالتزامات القديمة المسجلة به؛ يزيله فقط من قائمة الاختيار الجديدة.',
                      'Deleting a category does not delete existing commitments; it only removes it from future selections.'
                    )
                  )}
                </p>
              </div>
            )}
            <div className="aw-form-grid">
              <label>
                {text(c('تاريخ البداية / الاستحقاق', 'Start / due date'))}
                <input
                  type="date"
                  value={salaryDraft.recurrence === 'once' ? salaryDraft.date : salaryDraft.startDate}
                  onChange={e =>
                    setSalaryDraft({
                      ...salaryDraft,
                      date: e.target.value,
                      startDate: e.target.value,
                      dueDay: String(Number(e.target.value.slice(-2)) || 1),
                    })
                  }
                />
              </label>
              <label>
                {text(c('يوم الاستحقاق من الشهر', 'Day of month'))}
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={salaryDraft.dueDay}
                  onChange={e => setSalaryDraft({ ...salaryDraft, dueDay: e.target.value })}
                  disabled={salaryDraft.recurrence === 'once'}
                />
              </label>
            </div>
            {salaryDraft.recurrence !== 'once' && (
              <label>
                {text(c('ينتهي التكرار في (اتركه فارغاً لو مستمر)', 'Repeat until (leave blank to continue)'))}
                <input type="date" value={salaryDraft.endDate} onChange={e => setSalaryDraft({ ...salaryDraft, endDate: e.target.value })} />
              </label>
            )}
            <div className="aw-form-grid">
              <label>
                {text(c('الأولوية', 'Priority'))}
                <select
                  value={salaryDraft.priority}
                  onChange={e => setSalaryDraft({ ...salaryDraft, priority: e.target.value as 'essential' | 'important' | 'flexible' })}
                >
                  <option value="essential">{text(c('أساسي', 'Essential'))}</option>
                  <option value="important">{text(c('مهم', 'Important'))}</option>
                  <option value="flexible">{text(c('مرن / قابل للتأجيل', 'Flexible'))}</option>
                </select>
              </label>
              <label>
                {text(c('الحالة', 'Status'))}
                <select value={salaryDraft.status} onChange={e => setSalaryDraft({ ...salaryDraft, status: e.target.value })}>
                  {salaryDraft.plannerType === 'income' ? (
                    <option value="received">{text(c('تم الاستلام', 'Received'))}</option>
                  ) : (
                    <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                  )}
                  <option value="expected">{text(c('متوقع / غير مدفوع', 'Expected / unpaid'))}</option>
                </select>
              </label>
            </div>
            {salaryDraft.status === 'paid' || salaryDraft.status === 'received' ? (
              <label>
                {text(c('تاريخ الاستلام / الدفع الفعلي', 'Actual received / payment date'))}
                <input type="date" value={salaryDraft.paidDate} onChange={e => setSalaryDraft({ ...salaryDraft, paidDate: e.target.value })} />
              </label>
            ) : null}
            {((salaryDraft.plannerType === 'income' && salaryDraft.status === 'received') ||
              (salaryDraft.plannerType === 'commitment' && salaryDraft.status === 'paid')) && (
              <label>
                {text(
                  c(
                    salaryDraft.plannerType === 'income' ? 'قيمة الدخل المستلمة فعلياً' : 'قيمة السداد الفعلية',
                    salaryDraft.plannerType === 'income' ? 'Actual amount received' : 'Actual amount paid'
                  )
                )}
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  value={salaryDraft.actualAmount}
                  onChange={e => setSalaryDraft({ ...salaryDraft, actualAmount: e.target.value })}
                  placeholder={salaryDraft.amount}
                />
              </label>
            )}
            {((salaryDraft.plannerType === 'income' && salaryDraft.status === 'received') ||
              (salaryDraft.plannerType === 'commitment' && salaryDraft.status === 'paid')) && (
              <label>
                {text(
                  c(
                    salaryDraft.plannerType === 'income' ? 'استلام في حساب / كاش' : 'السداد من حساب / كاش',
                    salaryDraft.plannerType === 'income' ? 'Deposit into bank / cash' : 'Pay from bank / cash'
                  )
                )}
                <select required value={salaryDraft.accountId ?? ''} onChange={e => setSalaryDraft({ ...salaryDraft, accountId: e.target.value })}>
                  <option value="">{text(c('اختر الحساب', 'Select account'))}</option>
                  {(all.money ?? [])
                    .filter(item => (item.kind === 'bank' || item.kind === 'cash') && item.currency === salaryDraft.currency)
                    .map(item => (
                      <option key={item.id} value={item.id}>
                        {item.title} · {item.currency}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              {text(c('مرتبط بـ (اختياري)', 'Related to (optional)'))}
              <input
                value={salaryDraft.related}
                onChange={e => setSalaryDraft({ ...salaryDraft, related: e.target.value })}
                placeholder={text(c('اسم العقار أو الجهة أو الحساب', 'Property, entity, or account'))}
              />
            </label>
            <label>
              {text(c('تفاصيل وملاحظات', 'Details & notes'))}
              <textarea rows={3} value={salaryDraft.details} onChange={e => setSalaryDraft({ ...salaryDraft, details: e.target.value })} />
            </label>
            {notice && (
              <p className="aw-notice" role="alert">
                {notice}
              </p>
            )}
            <footer>
              <button
                type="button"
                className="aw-secondary"
                onClick={() => {
                  setModal(false);
                  setEditing(null);
                }}
              >
                {text(c('إلغاء', 'Cancel'))}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                {text(c('حفظ', 'Save'))}
              </button>
            </footer>
          </form>
        </div>
      )}

      {salaryPaymentTarget &&
        (() => {
          const fromAcc = salaryPaymentTarget.fromAccountId
            ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.fromAccountId)
            : undefined;
          const toAcc = salaryPaymentTarget.toAccountId
            ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.toAccountId)
            : undefined;
          const destinationOptions = bankAccountOptions
            .filter(acc => acc.id !== salaryPaymentTarget.fromAccountId)
            .sort((a, b) => (isEgyptBankAccount(a) ? 0 : 1) - (isEgyptBankAccount(b) ? 0 : 1));
          const isTransfer = salaryPaymentTarget.mode === 'transfer';
          const isIncome = salaryPaymentTarget.targetType === 'income';
          const needsConverted = Boolean(
            isTransfer && fromAcc && toAcc && fromAcc.currency.toUpperCase() !== toAcc.currency.toUpperCase()
          );
          const computeAutoConverted = (amtStr: string, nextFrom?: BankAccountOption, nextTo?: BankAccountOption) => {
            const val = parseFlexibleNumber(amtStr);
            if (!nextFrom || !nextTo || !Number.isFinite(val) || val <= 0 || !egpToKwd || egpToKwd <= 0) return '';
            const fc = nextFrom.currency.toUpperCase();
            const tc = nextTo.currency.toUpperCase();
            if (fc === 'KWD' && tc === 'EGP') return String(Math.round(val / egpToKwd));
            if (fc === 'EGP' && tc === 'KWD') return (val * egpToKwd).toFixed(3);
            return '';
          };
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setSalaryPaymentTarget(null);
              }}
            >
              <form className="aw-modal" onSubmit={confirmSalaryPayment} dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">
                      {isIncome
                        ? text(c('تأكيد استلام الدخل', 'CONFIRM INCOME RECEIPT'))
                        : isTransfer
                          ? text(c('تحويل لمصر — تثبيت حركة بنكية', 'EGYPT BANK TRANSFER'))
                          : text(c('تأكيد السداد — مدفوع منين؟', 'CONFIRM PAYMENT SOURCE'))}
                    </span>
                    <h2>
                      {isIncome
                        ? text(c('مستلم في أي حساب؟', 'Deposit into which account?'))
                        : isTransfer
                          ? text(c('تحويل لبنك في مصر أولاً', 'Transfer to an Egypt bank first'))
                          : text(c('مدفوع منين؟', 'Paid from which account?'))}{' '}
                      — {salaryPaymentTarget.title}
                    </h2>
                  </div>
                  <button type="button" onClick={() => setSalaryPaymentTarget(null)} aria-label={text(c('إغلاق', 'Close'))}>
                    <X size={20} />
                  </button>
                </header>

                {!isIncome && (
                  <label>
                    {text(c('نوع الحركة في البنك', 'Bank transaction type'))}
                    <select
                      value={salaryPaymentTarget.mode}
                      onChange={e => {
                        const nextMode = e.target.value as 'expense' | 'transfer';
                        const nextTo =
                          nextMode === 'transfer'
                            ? (toAcc ??
                              pickDefaultBankAccount(bankAccountOptions, {
                                preferredCurrency: 'EGP',
                                preferredCountry: 'EG',
                                excludeAccountId: salaryPaymentTarget.fromAccountId,
                              }))
                            : undefined;
                        setSalaryPaymentTarget({
                          ...salaryPaymentTarget,
                          mode: nextMode,
                          toAccountId: nextTo?.id ?? '',
                          convertedAmount:
                            nextMode === 'transfer'
                              ? computeAutoConverted(salaryPaymentTarget.amount, fromAcc, nextTo ?? undefined)
                              : '',
                        });
                      }}
                    >
                      <option value="transfer">
                        {text(
                          c(
                            'تحويل إلى بنك آخر (مثال: تحويل لمصر قبل الصرف من جدول مصر)',
                            'Transfer to another bank (e.g. transfer to Egypt bank first)'
                          )
                        )}
                      </option>
                      <option value="expense">{text(c('مصروف مباشر من البنك / الكاش', 'Direct expense from bank / cash'))}</option>
                    </select>
                  </label>
                )}

                <label>
                  {isIncome
                    ? text(c('الحساب المستلم فيه', 'Receiving bank / cash account'))
                    : isTransfer
                      ? text(c('تحويل من حساب (بنك الكويت)', 'Transfer from account (Kuwait bank)'))
                      : text(c('مدفوع من حساب / كاش', 'Paid from bank / cash account'))}
                  <select
                    value={salaryPaymentTarget.fromAccountId}
                    onChange={e => {
                      const nextFromId = e.target.value;
                      const nextFrom = bankAccountOptions.find(acc => acc.id === nextFromId);
                      let nextToId = salaryPaymentTarget.toAccountId;
                      if (nextToId === nextFromId) {
                        const altTo = pickDefaultBankAccount(bankAccountOptions, {
                          preferredCurrency: 'EGP',
                          preferredCountry: 'EG',
                          excludeAccountId: nextFromId,
                        });
                        nextToId = altTo?.id ?? '';
                      }
                      const nextTo = bankAccountOptions.find(acc => acc.id === nextToId);
                      setSalaryPaymentTarget({
                        ...salaryPaymentTarget,
                        fromAccountId: nextFromId,
                        toAccountId: nextToId,
                        convertedAmount: isTransfer ? computeAutoConverted(salaryPaymentTarget.amount, nextFrom, nextTo) : '',
                      });
                    }}
                  >
                    {bankAccountOptions.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.title} · {acc.currency} ({acc.kind === 'cash' ? text(c('كاش', 'Cash')) : text(c('بنك', 'Bank'))})
                        {acc.country === 'EG' ? (rtl ? ' (مصر)' : ' (Egypt)') : acc.country === 'KW' ? (rtl ? ' (الكويت)' : ' (Kuwait)') : ''}
                      </option>
                    ))}
                    <option value="">
                      {text(c('بدون ربط بحساب (تحديث جدول الرواتب فقط)', 'No account link (update table only)'))}
                    </option>
                  </select>
                </label>

                {(() => {
                  const itemCur = (salaryPaymentTarget.currency || 'KWD').toUpperCase();
                  const fromCurUpper = (fromAcc?.currency || itemCur).toUpperCase();
                  const isEgpCrossPayment = Boolean(salaryPaymentTarget.isEgpOrigin && fromCurUpper !== 'EGP');
                  const remBefore = Math.max(0, sumMoneyValues([salaryPaymentTarget.plannedTotal ?? 0, -(salaryPaymentTarget.alreadyPaid ?? 0)]));
                  const remEgpBefore = isEgpCrossPayment
                    ? Math.max(0, sumMoneyValues([salaryPaymentTarget.egpPlannedTotal ?? 0, -(salaryPaymentTarget.egpAlreadyPaid ?? 0)]))
                    : 0;
                  const toItemCur = (num: number): number => {
                    if (!Number.isFinite(num) || num <= 0) return 0;
                    if (fromCurUpper === itemCur) return num;
                    if (itemCur === 'KWD') {
                      if (fromCurUpper === 'EGP' && egpToKwd && egpToKwd > 0) return Number((num * egpToKwd).toFixed(3));
                      if (fromCurUpper === 'USD' && usdToKwd && usdToKwd > 0) return Number((num * usdToKwd).toFixed(3));
                    }
                    if (itemCur === 'EGP' && fromCurUpper === 'KWD' && egpToKwd && egpToKwd > 0) {
                      return Math.round(num / egpToKwd);
                    }
                    return num;
                  };
                  const numEntered = parseFlexibleNumber(salaryPaymentTarget.amount || 0);
                  const parsedEgpInput = isEgpCrossPayment ? parseFlexibleNumber(salaryPaymentTarget.egpSettledAmount || 0) : 0;
                  const enteredInItemCur = toItemCur(numEntered);
                  const eps = isEgpCrossPayment || itemCur === 'EGP' ? 0.5 : 0.0005;
                  const excessInItemCur = isEgpCrossPayment
                    ? remEgpBefore > 0
                      ? sumMoneyValues([parsedEgpInput, -remEgpBefore])
                      : 0
                    : remBefore > 0
                      ? sumMoneyValues([enteredInItemCur, -remBefore])
                      : 0;
                  const isOverpay = excessInItemCur > eps;
                  const underpayAmt = isEgpCrossPayment
                    ? remEgpBefore > 0
                      ? sumMoneyValues([remEgpBefore, -parsedEgpInput])
                      : 0
                    : remBefore > 0
                      ? sumMoneyValues([remBefore, -enteredInItemCur])
                      : 0;
                  const isUnderpay = !isOverpay && (isEgpCrossPayment ? parsedEgpInput > 0 : numEntered > 0) && underpayAmt > eps;
                  const displayCur = isEgpCrossPayment ? 'EGP' : itemCur;
                  const paidBefore = isEgpCrossPayment ? (salaryPaymentTarget.egpAlreadyPaid ?? 0) : (salaryPaymentTarget.alreadyPaid ?? 0);
                  const afterRemaining =
                    (salaryPaymentTarget.settlementMode ?? 'full') === 'full' || isOverpay
                      ? 0
                      : isEgpCrossPayment
                        ? Math.max(0, sumMoneyValues([remEgpBefore, -parsedEgpInput]))
                        : Math.max(0, sumMoneyValues([remBefore, -enteredInItemCur]));
                  const curLabel = displayCur === 'KWD' ? text(c('د.ك', 'KWD')) : displayCur === 'EGP' ? text(c('ج.م', 'EGP')) : displayCur;
                  const impliedEgpPerKwd =
                    isEgpCrossPayment && numEntered > 0 && parsedEgpInput > 0
                      ? fromCurUpper === 'KWD'
                        ? parsedEgpInput / numEntered
                        : fromCurUpper === 'USD' && usdToKwd && usdToKwd > 0
                          ? parsedEgpInput / (numEntered * usdToKwd)
                          : null
                      : null;

                  return (
                    <>
                      {!isUnderpay && (
                        <div className="tr-settlement-field">
                          <span className="tr-settlement-label">{text(c('حالة السداد', 'Payment status'))}</span>
                          <div className="tr-settlement-toggle" role="radiogroup" aria-label={text(c('حالة السداد', 'Payment status'))}>
                            <button
                              type="button"
                              className={'tr-settlement-btn' + ((salaryPaymentTarget.settlementMode ?? 'full') === 'full' ? ' is-active' : '')}
                              onClick={() => {
                                const nextAmt = remBefore > 0 ? remBefore.toFixed(itemCur === 'EGP' ? 0 : 3) : salaryPaymentTarget.amount;
                                const nextEgp = remEgpBefore > 0 ? String(Math.round(remEgpBefore)) : salaryPaymentTarget.egpSettledAmount;
                                setNotice('');
                                setSalaryPaymentTarget({
                                  ...salaryPaymentTarget,
                                  settlementMode: 'full',
                                  amount: isEgpCrossPayment && numEntered > 0 ? salaryPaymentTarget.amount : nextAmt,
                                  ...(isEgpCrossPayment ? { egpSettledAmount: nextEgp } : {}),
                                  overpayConfirmed: false,
                                  convertedAmount: isTransfer ? computeAutoConverted(isEgpCrossPayment && numEntered > 0 ? salaryPaymentTarget.amount : nextAmt, fromAcc, toAcc) || salaryPaymentTarget.convertedAmount : '',
                                });
                              }}
                            >
                              {text(isIncome ? c('مستلم كليًا', 'Received in full') : c('مدفوع كليًا', 'Paid in full'))}
                            </button>
                            <button
                              type="button"
                              className={'tr-settlement-btn is-partial' + (salaryPaymentTarget.settlementMode === 'partial' ? ' is-active' : '')}
                              onClick={() => setSalaryPaymentTarget({ ...salaryPaymentTarget, settlementMode: 'partial' })}
                            >
                              {text(c('مدفوع جزئيًا', 'Partial payment'))}
                            </button>
                          </div>
                        </div>
                      )}

                      {isTransfer && salaryPaymentTarget.fromAccountId && (
                        <label>
                          {text(c('إلى حساب (بنك في مصر)', 'To account (Egypt bank)'))}
                          <select
                            required
                            value={salaryPaymentTarget.toAccountId}
                            onChange={e => {
                              const nextToId = e.target.value;
                              const nextTo = bankAccountOptions.find(acc => acc.id === nextToId);
                              setSalaryPaymentTarget({
                                ...salaryPaymentTarget,
                                toAccountId: nextToId,
                                convertedAmount: computeAutoConverted(salaryPaymentTarget.amount, fromAcc, nextTo),
                              });
                            }}
                          >
                            <option value="">{text(c('اختر البنك المحوَّل إليه (في مصر)', 'Select destination bank (Egypt)'))}</option>
                            {destinationOptions.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                {acc.title} · {acc.currency} ({acc.kind === 'cash' ? text(c('كاش', 'Cash')) : text(c('بنك', 'Bank'))})
                                {isEgyptBankAccount(acc) ? (rtl ? ' (مصر)' : ' (Egypt)') : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                      {isTransfer && salaryPaymentTarget.fromAccountId && destinationOptions.length === 0 && (
                        <p className="aw-notice" role="status">
                          {text(
                            c(
                              'لا يوجد حساب بنكي آخر في مصر للتحويل إليه بعد. أضف حساب البنك المصري من قسم الحسابات، أو غيّر نوع الحركة أعلاه إلى «مصروف مباشر».',
                              'No second bank account in Egypt found yet. Add your Egypt bank in Accounts, or switch the type above to Direct expense.'
                            )
                          )}
                        </p>
                      )}

                      <div className="aw-form-grid">
                        <label>
                          {text(
                            isEgpCrossPayment
                              ? c(
                                  `المبلغ المخصوم من الحساب (${fromAcc?.currency || 'KWD'})`,
                                  `Amount paid from account (${fromAcc?.currency || 'KWD'})`
                                )
                              : c(
                                  `المبلغ الفعلي (${fromAcc?.currency || salaryPaymentTarget.currency})`,
                                  `Actual amount (${fromAcc?.currency || salaryPaymentTarget.currency})`
                                )
                          )}
                          <input
                            required
                            type="text"
                            inputMode="decimal"
                            value={salaryPaymentTarget.amount}
                            onChange={e => {
                              const val = e.target.value;
                              const numVal = parseFlexibleNumber(val);
                              const itemVal = toItemCur(numVal);
                              const nextMode: 'full' | 'partial' = isEgpCrossPayment
                                ? salaryPaymentTarget.settlementMode ?? 'full'
                                : numVal > 0 && remBefore > 0 && itemVal + eps < remBefore
                                  ? 'partial'
                                  : numVal > 0 && (remBefore <= 0 || itemVal + eps >= remBefore)
                                    ? 'full'
                                    : salaryPaymentTarget.settlementMode ?? 'full';
                              setNotice('');
                              setSalaryPaymentTarget({
                                ...salaryPaymentTarget,
                                amount: val,
                                settlementMode: nextMode,
                                overpayConfirmed: false,
                                convertedAmount: isTransfer
                                  ? computeAutoConverted(val, fromAcc, toAcc) || salaryPaymentTarget.convertedAmount
                                  : '',
                              });
                            }}
                          />
                        </label>
                        {isEgpCrossPayment && (
                          <label>
                            {text(c('القيمة المعتمدة بالجنيه المصري (ج.م)', 'Settled value in EGP'))}
                            <input
                              required
                              type="text"
                              inputMode="decimal"
                              value={salaryPaymentTarget.egpSettledAmount ?? ''}
                              onChange={e => {
                                const val = e.target.value;
                                const numEgp = parseFlexibleNumber(val);
                                const nextMode: 'full' | 'partial' =
                                  numEgp > 0 && remEgpBefore > 0 && numEgp + 0.5 < remEgpBefore
                                    ? 'partial'
                                    : numEgp > 0 && (remEgpBefore <= 0 || numEgp + 0.5 >= remEgpBefore)
                                      ? 'full'
                                      : salaryPaymentTarget.settlementMode ?? 'full';
                                setNotice('');
                                setSalaryPaymentTarget({
                                  ...salaryPaymentTarget,
                                  egpSettledAmount: val,
                                  settlementMode: nextMode,
                                  overpayConfirmed: false,
                                });
                              }}
                            />
                          </label>
                        )}
                        <label>
                          {text(c('التاريخ الفعلي', 'Actual date'))}
                          <input
                            required
                            type="date"
                            value={salaryPaymentTarget.date}
                            onChange={e => setSalaryPaymentTarget({ ...salaryPaymentTarget, date: e.target.value })}
                          />
                        </label>
                      </div>

                      {isEgpCrossPayment && impliedEgpPerKwd && Number.isFinite(impliedEgpPerKwd) && (
                        <p className="aw-footnote" style={{ marginTop: 4, color: '#0f766e', fontWeight: 700 }}>
                          {text(
                            c(
                              `سعر الصرف وقت الدفع: 1 د.ك = ${impliedEgpPerKwd.toFixed(2)} ج.م — سيتم اعتماد سداد ${money(parsedEgpInput, 'EGP')} ج.م وفق سعر الدفع وخصم ${money(numEntered, fromCurUpper)} ${fromCurUpper === 'KWD' ? 'د.ك' : fromCurUpper} فقط من الحساب.`,
                              `Payment-day FX rate: 1 KWD = ${impliedEgpPerKwd.toFixed(2)} EGP — settles ${money(parsedEgpInput, 'EGP')} EGP while debiting ${money(numEntered, fromCurUpper)} ${fromCurUpper}.`
                            )
                          )}
                        </p>
                      )}

                      {isUnderpay && (
                        <div className="tr-underpay-box" role="group" aria-label={text(c('تحديد مصير الباقي', 'Handle remaining balance'))}>
                          <p className="tr-underpay-title">
                            {text(
                              isIncome
                                ? c(
                                    `المبلغ أقل من المتوقع (الفرق ${money(underpayAmt, displayCur)} ${curLabel}) — هل سيتم استلام الباقي لاحقاً؟`,
                                    `Amount is less than expected (${money(underpayAmt, displayCur)} ${curLabel} short) — will you receive the remaining later?`
                                  )
                                : c(
                                    `المبلغ أقل من المتوقع (الفرق ${money(underpayAmt, displayCur)} ${curLabel}) — هل هندفع الباقي لاحقاً؟`,
                                    `Amount is less than expected (${money(underpayAmt, displayCur)} ${curLabel} short) — will you pay the remaining later?`
                                  )
                            )}
                          </p>
                          <div className="tr-underpay-actions">
                            <button
                              type="button"
                              className={'tr-underpay-btn is-keep' + (salaryPaymentTarget.settlementMode === 'partial' ? ' is-active' : '')}
                              onClick={() => {
                                setNotice('');
                                setSalaryPaymentTarget({ ...salaryPaymentTarget, settlementMode: 'partial' });
                              }}
                            >
                              {text(
                                isIncome
                                  ? c(`نعم، سيُستلم الباقي (متبقي ${money(underpayAmt, displayCur)} ${curLabel})`, `Yes, keep ${money(underpayAmt, displayCur)} ${curLabel} remaining`)
                                  : c(`نعم، هندفع الباقي (متبقي ${money(underpayAmt, displayCur)} ${curLabel})`, `Yes, keep ${money(underpayAmt, displayCur)} ${curLabel} remaining`)
                              )}
                            </button>
                            <button
                              type="button"
                              className={'tr-underpay-btn is-close' + ((salaryPaymentTarget.settlementMode ?? 'full') === 'full' ? ' is-active' : '')}
                              onClick={() => {
                                setNotice('');
                                setSalaryPaymentTarget({
                                  ...salaryPaymentTarget,
                                  settlementMode: 'full',
                                  overpayConfirmed: false,
                                });
                              }}
                            >
                              {text(
                                isIncome
                                  ? c('لا، خلاص اعتماد المستلم بالكامل (بدون متبقي)', 'No, settle received amount in full (no remaining)')
                                  : c('لا، خلاص مش هندفع الباقي — اعتماد المدفوع بالكامل', 'No, will not pay remaining — settle paid in full')
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {(paidBefore > 0 || salaryPaymentTarget.settlementMode === 'partial' || isUnderpay) && (
                        <div className="tr-settlement-preview">
                          <span>
                            {text(c('المدفوع سابقاً: ', 'Paid so far: '))}
                            {money(paidBefore, displayCur)} {curLabel}
                          </span>
                          <span>
                            {text(c('المتبقي بعد الدفعة: ', 'Remaining after payment: '))}
                            {money(afterRemaining, displayCur)} {curLabel}
                          </span>
                          {(salaryPaymentTarget.householdSyncedPaid ?? 0) > 0.0005 && !isEgpCrossPayment && (
                            <span style={{ color: '#0f766e', fontWeight: 600 }}>
                              {text(
                                c(
                                  `منها ${money(salaryPaymentTarget.householdSyncedPaid ?? 0, displayCur)} ${curLabel} مسددة مسبقاً من مصاريف البيت ولن تُخصم مرة ثانية`,
                                  `Includes ${money(salaryPaymentTarget.householdSyncedPaid ?? 0, displayCur)} ${curLabel} already paid in Household Expenses (will not double-debit)`
                                )
                              )}
                            </span>
                          )}
                        </div>
                      )}

                      {isOverpay && (
                        <div className="tr-overpay-warning" role="alert">
                          <p>
                            {text(
                              c(
                                `تنبيه: المبلغ المدخل أكبر من المستحق بـ ${money(excessInItemCur, displayCur)} ${curLabel}. يمكنك اعتماده وسيتم خصمه بالكامل من الحساب وإغلاق البند.`,
                                `Warning: Entered amount exceeds due balance by ${money(excessInItemCur, displayCur)} ${curLabel}. You can approve it to post the full amount and close the item.`
                              )
                            )}
                          </p>
                          <label className="tr-overpay-check">
                            <input
                              type="checkbox"
                              checked={Boolean(salaryPaymentTarget.overpayConfirmed)}
                              onChange={e => {
                                setNotice('');
                                setSalaryPaymentTarget({ ...salaryPaymentTarget, overpayConfirmed: e.target.checked });
                              }}
                            />
                            <span>
                              {text(c('أعتمد تسجيل المبلغ الأكبر وتثبيت الحركة', 'I approve posting the higher amount'))}
                            </span>
                          </label>
                        </div>
                      )}

                      {needsConverted && toAcc && (
                        <label>
                          {text(
                            c(
                              `المبلغ الواصل إلى «${toAcc.title}» بعملة (${toAcc.currency})`,
                              `Amount credited to "${toAcc.title}" in (${toAcc.currency})`
                            )
                          )}
                          <input
                            required
                            type="text"
                            inputMode="decimal"
                            value={salaryPaymentTarget.convertedAmount}
                            onChange={e => setSalaryPaymentTarget({ ...salaryPaymentTarget, convertedAmount: e.target.value })}
                            placeholder={toAcc.currency === 'EGP' ? '0' : '0.000'}
                          />
                        </label>
                      )}

                      <p className="aw-footnote">
                        {!fromAcc
                          ? text(
                              c(
                                'لم تختر حساباً؛ سيتم تحديث حالة جدول الرواتب فقط دون تسجيل حركة بنكية.',
                                'No account selected; only the salary table status will be updated without a bank transaction.'
                              )
                            )
                          : isTransfer && toAcc
                            ? text(
                                c(
                                  `سيتم تثبيت حركة تحويل بنكي من «${fromAcc.title}» إلى «${toAcc.title}» أولاً، ثم عند الضغط على «مدفوع» داخل جدول مصر سيتم خصم المدفوعات من بنك مصر.`,
                                  `A bank transfer from "${fromAcc.title}" to "${toAcc.title}" will be posted first; then marking items Paid inside the Egypt table will deduct payments from the Egypt bank.`
                                )
                              )
                            : isIncome
                              ? text(
                                  c(
                                    `سيتم تثبيت حركة إيراد وإضافة المبلغ تلقائياً إلى رصيد «${fromAcc.title}».`,
                                    `An income transaction will be posted and added to "${fromAcc.title}" automatically.`
                                  )
                                )
                              : text(
                                  c(
                                    `سيتم تثبيت حركة مصروف وخصم المبلغ تلقائياً من رصيد «${fromAcc.title}».`,
                                    `An expense transaction will be posted and deducted from "${fromAcc.title}" automatically.`
                                  )
                                )}
                      </p>

                      {notice && (
                        <p className="aw-notice" role="alert">
                          {notice}
                        </p>
                      )}
                      <footer>
                        {(salaryPaymentTarget.directAlreadyPaid ?? (salaryPaymentTarget.alreadyPaid ?? 0)) > 0.0005 && (
                          <button
                            type="button"
                            className="aw-secondary"
                            onClick={() => {
                              revertCandidatesForMonth(salaryPaymentTarget.month, salaryPaymentTarget.candidates);
                              setSalaryPaymentTarget(null);
                              setNotice(
                                text(
                                  (salaryPaymentTarget.householdSyncedPaid ?? 0) > 0.0005
                                    ? c(
                                        'تم التراجع عن الدفعات المسجلة من جدول الراتب فقط، بينما تبقى مدفوعات مصاريف البيت كما هي.',
                                        'Reverted only Salary Table payments while keeping Household Expenses payments intact.'
                                      )
                                    : c(
                                        'تم التراجع عن الدفعات السابقة وحذف قيودها من البنك/الكاش.',
                                        'Previous payments reverted and bank/cash entries removed.'
                                      )
                                )
                              );
                            }}
                          >
                            {text(c('تراجع عن الدفعات السابقة', 'Undo prior payments'))}
                          </button>
                        )}
                        <button type="button" className="aw-secondary" onClick={() => setSalaryPaymentTarget(null)}>
                          {text(c('إلغاء', 'Cancel'))}
                        </button>
                        <button type="submit" className="aw-primary">
                          <Check size={16} />
                          {isOverpay
                            ? text(c('اعتماد المبلغ الأكبر وتثبيت الحركة', 'Approve excess & post payment'))
                            : isUnderpay && (salaryPaymentTarget.settlementMode ?? 'full') === 'full'
                              ? text(isIncome ? c('اعتماد المستلم بالكامل وتثبيت الحركة', 'Settle received in full') : c('اعتماد المدفوع بالكامل وتثبيت الحركة', 'Settle paid in full'))
                              : isTransfer
                                ? text(c('تأكيد التحويل وتثبيت الحركة', 'Confirm & post transfer'))
                                : isIncome
                                  ? text(c('تأكيد الاستلام وتثبيت الحركة', 'Confirm & post receipt'))
                                  : text(c('تأكيد السداد وتثبيت الحركة', 'Confirm & post payment'))}
                        </button>
                      </footer>
                    </>
                  );
                })()}
              </form>
            </div>
          );
        })()}

      {partialPromptTarget &&
        (() => {
          const curLabel = partialPromptTarget.currency === 'KWD' ? text(c('د.ك', 'KWD')) : partialPromptTarget.currency;
          const isInc = partialPromptTarget.targetType === 'income';
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setPartialPromptTarget(null);
              }}
            >
              <div className="aw-modal" role="dialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">{text(c('سداد جزئي قائم', 'PARTIAL PAYMENT'))}</span>
                    <h2>
                      {text(isInc ? c('هل تريد استلام الباقي؟', 'Receive remaining balance?') : c('هل تريد دفع الباقي؟', 'Pay the remaining balance?'))}{' '}
                      — {partialPromptTarget.title}
                    </h2>
                  </div>
                  <button type="button" onClick={() => setPartialPromptTarget(null)} aria-label={text(c('إغلاق', 'Close'))}>
                    <X size={20} />
                  </button>
                </header>
                <div className="tr-partial-summary">
                  <div>
                    <span>{text(c('المبلغ الأساسي', 'Original amount'))}</span>
                    <strong>
                      {money(partialPromptTarget.plannedTotal, partialPromptTarget.currency)} {curLabel}
                    </strong>
                  </div>
                  <div>
                    <span>{text(isInc ? c('المستلم سابقاً', 'Received so far') : c('المدفوع سابقاً', 'Paid so far'))}</span>
                    <strong>
                      {money(partialPromptTarget.alreadyPaid, partialPromptTarget.currency)} {curLabel}
                    </strong>
                  </div>
                  <div>
                    <span>{text(c('متبقي', 'Remaining'))}</span>
                    <strong className="is-warn">
                      {money(partialPromptTarget.remaining, partialPromptTarget.currency)} {curLabel}
                    </strong>
                  </div>
                </div>
                {(partialPromptTarget.householdSyncedPaid ?? 0) > 0.0005 && (
                  <p className="aw-footnote" style={{ marginTop: 8, color: '#0f766e', fontWeight: 600 }}>
                    {text(
                      c(
                        `مبلغ ${money(partialPromptTarget.householdSyncedPaid ?? 0, partialPromptTarget.currency)} ${curLabel} مدفوع بالفعل من جدول مصاريف البيت ولن يُخصم مرة أخرى؛ يمكنك فقط دفع المتبقي (${money(partialPromptTarget.remaining, partialPromptTarget.currency)} ${curLabel}) أو اعتماده بالكامل.`,
                        `${money(partialPromptTarget.householdSyncedPaid ?? 0, partialPromptTarget.currency)} ${curLabel} was already paid from Household Expenses and will not be double-charged; you can pay only the remaining ${money(partialPromptTarget.remaining, partialPromptTarget.currency)} ${curLabel} or settle it in full.`
                      )
                    )}
                  </p>
                )}
                <div className="tr-partial-actions">
                  <button
                    type="button"
                    className="aw-primary"
                    onClick={() => {
                      const target = partialPromptTarget;
                      setPartialPromptTarget(null);
                      openSalaryPaymentModal(target.month, target.candidates, target.targetType, false);
                    }}
                  >
                    <Check size={16} />
                    <span>{text(isInc ? c('نعم، استلام الباقي', 'Yes, receive remaining') : c('نعم، دفع الباقي', 'Yes, pay remaining'))}</span>
                  </button>
                  <button
                    type="button"
                    className="aw-secondary"
                    onClick={() => {
                      const target = partialPromptTarget;
                      setPartialPromptTarget(null);
                      settleSalaryRemainingInFull(target.month, target.candidates);
                    }}
                  >
                    <Check size={16} />
                    <span>
                      {text(
                        isInc
                          ? c('لا، خلاص اعتماد المستلم بالكامل (بدون متبقي)', 'No, settle received in full (close remaining)')
                          : c('لا، خلاص مش هندفع الباقي — اعتماد المدفوع بالكامل', 'No, will not pay remaining — settle paid in full')
                      )}
                    </span>
                  </button>
                  {(partialPromptTarget.householdSyncedPaid ?? 0) <= 0.0005 && (
                    <button
                      type="button"
                      className="aw-secondary"
                      onClick={() => {
                        const target = partialPromptTarget;
                        setPartialPromptTarget(null);
                        revertCandidatesForMonth(target.month, target.candidates);
                        const cleanCandidates = target.candidates.map(item => {
                          const nextOcc = { ...(item.occurrences ?? {}) };
                          delete nextOcc[target.month];
                          return {
                            ...item,
                            status: target.targetType === 'income' ? 'expected' : 'due',
                            actualAmount: '',
                            paidDate: '',
                            ledgerEntryId: undefined,
                            occurrences: nextOcc,
                          };
                        });
                        openSalaryPaymentModal(target.month, cleanCandidates, target.targetType, true);
                      }}
                    >
                      <span>
                        {text(
                          isInc
                            ? c('لا، جعله غير مستلم وإدخاله من الأول', 'No, reset as unreceived & enter from start')
                            : c('لا، جعله غير مدفوع والدفع من الأول', 'No, reset as unpaid & pay from scratch')
                        )}
                      </span>
                    </button>
                  )}
                  <button type="button" className="aw-secondary" onClick={() => setPartialPromptTarget(null)}>
                    {text(c('إلغاء', 'Cancel'))}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </section>
  );
}
