import { useEffect, useMemo, useRef, useState } from 'react';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  computeAccountBalances,
  computeCreditCardSummary,
  computeInstallmentOwnerAmounts,
  isCardFeeRecord,
  readCreditCardStore,
  removeOrphanedGoalPlanRows,
  resolveInstallmentOwnerShare,
  sumMoneyValues,
  type FinanceRecord,
} from '../../../domain/finance-selectors';
import {
  addDaysToIsoDate,
  computeEmploymentEntitlements,
  computeNextResignationMilestone,
  dateDaysBetween,
  formatServiceDurationParts,
  isValidIsoDate,
} from '../../../domain/employment';
import { EMPLOYMENT_PROFILE_KEY, KUWAIT_OFFICIAL_HOLIDAYS } from '../constants';
import { readEmploymentProfile } from '../storage';
import { addCurrency, today } from '../utils';
import type { EmploymentLeaveEntry, EmploymentProfile, Lang, RecordItem } from '../types';

export function EmploymentDecisionPlanner({
  all,
  language,
  salaryDay,
  egpToKwd,
}: {
  all: Record<string, RecordItem[]>;
  language: Lang;
  salaryDay: number;
  egpToKwd: number | null;
}) {
  const rtl = language === 'ar';
  const text = (ar: string, en: string) => (rtl ? ar : en);
  const [profile, setProfile] = useState<EmploymentProfile>(() => readEmploymentProfile());
  const [saved, setSaved] = useState(true);
  const [coreEditing, setCoreEditing] = useState(() => {
    const initial = readEmploymentProfile();
    return !(initial.serviceStartDate && (initial.basicSalary || initial.fixedAllowances));
  });
  const skipProfileWriteRef = useRef(true);
  useEffect(() => {
    const refreshFromCloud = () => {
      skipProfileWriteRef.current = true;
      setProfile(readEmploymentProfile());
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
  }, []);
  useEffect(() => {
    if (skipProfileWriteRef.current) {
      skipProfileWriteRef.current = false;
      return;
    }
    try {
      localStorage.setItem(EMPLOYMENT_PROFILE_KEY, JSON.stringify(profile));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [profile]);
  const update = <K extends keyof EmploymentProfile>(key: K, value: EmploymentProfile[K]) =>
    setProfile(prev => {
      const next: EmploymentProfile = { ...prev, [key]: value, updatedAt: new Date().toISOString() };
      if (key === 'contractType' && value === 'unlimited' && prev.terminationReason === 'expiry') {
        next.terminationReason = 'resignation';
      }
      if (key === 'vacationStart' || key === 'vacationEnd') {
        const vStart = key === 'vacationStart' ? String(value) : prev.vacationStart;
        const vEnd = key === 'vacationEnd' ? String(value) : prev.vacationEnd;
        if (isValidIsoDate(vStart) && isValidIsoDate(vEnd) && vEnd >= vStart) {
          next.vacationDays = String(dateDaysBetween(vStart, vEnd) + 1);
        }
      }
      return next;
    });
  const addVacation = () => {
    const entry: EmploymentLeaveEntry = { id: 'leave-' + Date.now(), startDate: '', endDate: '', days: '0', type: 'annual' };
    setProfile(prev => ({ ...prev, vacations: [...(prev.vacations || []), entry], updatedAt: new Date().toISOString() }));
  };
  const updateVacation = (id: string, patch: Partial<EmploymentLeaveEntry>) =>
    setProfile(prev => ({
      ...prev,
      vacations: (prev.vacations || []).map(item => {
        if (item.id !== id) return item;
        const next = { ...item, ...patch };
        if (patch.startDate !== undefined || patch.endDate !== undefined) {
          if (isValidIsoDate(next.startDate) && isValidIsoDate(next.endDate) && next.endDate >= next.startDate) {
            let count = 0;
            for (let cursor = next.startDate; cursor <= next.endDate; cursor = addDaysToIsoDate(cursor, 1)) {
              const isOfficialHoliday =
                KUWAIT_OFFICIAL_HOLIDAYS.some(holiday => {
                  const holidayDate = prev.officialHolidayOverrides?.[holiday.id] || holiday.startDate;
                  return cursor === holidayDate;
                }) ||
                (prev.vacations || []).some(
                  leave =>
                    leave.type === 'official' &&
                    isValidIsoDate(leave.startDate) &&
                    isValidIsoDate(leave.endDate) &&
                    cursor >= leave.startDate &&
                    cursor <= leave.endDate
                );
              if (new Date(cursor + 'T12:00:00Z').getUTCDay() !== 5 && !isOfficialHoliday) count += 1;
            }
            next.days = String(count);
          }
        }
        return next;
      }),
      updatedAt: new Date().toISOString(),
    }));
  const removeVacation = (id: string) =>
    setProfile(prev => ({
      ...prev,
      vacations: (prev.vacations || []).filter(item => item.id !== id),
      updatedAt: new Date().toISOString(),
    }));
  const updateOfficialHolidayDate = (id: string, date: string) =>
    setProfile(prev => ({
      ...prev,
      officialHolidayOverrides: { ...(prev.officialHolidayOverrides || {}), [id]: date },
      updatedAt: new Date().toISOString(),
    }));
  const basicSalaryAmount = Math.max(0, parseFlexibleNumber(profile.basicSalary || 0));
  const fixedAllowancesAmount = Math.max(0, parseFlexibleNumber(profile.fixedAllowances || 0));
  const wage = sumMoneyValues([basicSalaryAmount, fixedAllowancesAmount]);
  const cardSummary = computeCreditCardSummary(readCreditCardStore(), [...(all.commitments || []), ...(all.salary || [])]);
  const cash = useMemo(() => {
    const result: Record<string, number> = {};
    const moneyRows = (all.money || []).filter(row => !row.isDemo);
    const balances = computeAccountBalances(moneyRows as unknown as FinanceRecord[]);
    for (const account of moneyRows.filter(row => row.kind === 'bank' || row.kind === 'cash')) {
      addCurrency(result, account.currency || 'KWD', balances[account.id] || 0);
    }
    return result;
  }, [all.money]);
  const addProjectedCurrency = (target: Record<string, number>, currency: string, amount: number) => {
    if (currency === 'EGP' && egpToKwd && Number.isFinite(egpToKwd) && egpToKwd > 0) {
      addCurrency(target, 'KWD', amount * egpToKwd);
      return;
    }
    addCurrency(target, currency || 'KWD', amount);
  };
  const detailNum = (amount: number, digits = 3) =>
    new Intl.NumberFormat('en-KW', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  const projection = useMemo(() => {
    const income: Record<string, number> = {};
    const dueCommitments: Record<string, number> = {};
    const futureCommitments: Record<string, number> = {};
    const dueInstallments: Record<string, number> = {};
    const outstandingInstallments: Record<string, number> = {};
    const incomeDetails: { id: string; label: string; basis: string; amount: number }[] = [];
    const commitmentDetails: { id: string; label: string; basis: string; amount: number }[] = [];
    const detailAmountKwd = (currency: string, amount: number) =>
      currency === 'EGP' && egpToKwd && egpToKwd > 0 ? amount * egpToKwd : currency === 'KWD' ? amount : 0;
    const addDetail = (
      target: typeof incomeDetails,
      id: string,
      label: string,
      basis: string,
      currency: string,
      amount: number
    ) => {
      const amountKwd = detailAmountKwd(currency || 'KWD', amount);
      if (amountKwd > 0) target.push({ id, label: label || id, basis, amount: amountKwd });
    };
    const todayDate = today();
    const end = profile.scenario === 'leave' ? profile.vacationStart || profile.travelDate : profile.travelDate;
    // Include every planned income source, not only rows stored in the Salary section.
    // Pending income ledger entries are included; posted income is already reflected in cash balances.
    const incomeRows = [
      ...new Map(
        [
          ...(all.salary || []).filter(row => !row.isDemo && row.plannerType === 'income'),
          ...(all.commitments || []).filter(row => !row.isDemo && row.plannerType === 'income'),
          ...(all.installments || []).filter(row => !row.isDemo && row.plannerType === 'income'),
          ...(all.money || []).filter(
            row =>
              !row.isDemo &&
              row.kind === 'income' &&
              ['pending', 'expected', 'upcoming', 'active', 'due'].includes(row.status) &&
              !row.sourceSalaryId &&
              !row.sourceInstallmentId &&
              !row.sourceDownPaymentId &&
              !row.sourceCardMoveId
          ),
        ].map(row => [row.id, row] as const)
      ).values(),
    ];
    const salaryRows = incomeRows;
    const isSalaryRow = (row: RecordItem) =>
      /راتب|salary|wage/i.test([row.title, row.plannerCategory, row.category].filter(Boolean).join(' '));
    const leaveMonthEnd =
      profile.scenario === 'leave' && isValidIsoDate(profile.vacationStart)
        ? (() => {
            const year = Number(profile.vacationStart.slice(0, 4));
            const month = Number(profile.vacationStart.slice(5, 7));
            const last = new Date(year, month, 0).getDate();
            return year + '-' + String(month).padStart(2, '0') + '-' + String(last).padStart(2, '0');
          })()
        : end;
    for (const row of salaryRows) {
      const isSalary = isSalaryRow(row);
      const rowEnd = profile.scenario === 'leave' && isSalary ? leaveMonthEnd : end;
      const recurrence = row.recurrence || 'once';
      const start = row.startDate || row.date;
      if (
        !start ||
        start > rowEnd ||
        (row.endDate && row.endDate < todayDate) ||
        ['closed', 'disposed', 'cancelled', 'canceled'].includes(String(row.status || '').toLowerCase())
      ) {
        continue;
      }
      const dueDates: string[] = [];
      if (recurrence === 'once') {
        const oneTimeDate = row.date || start;
        if (oneTimeDate >= todayDate && oneTimeDate <= rowEnd) dueDates.push(oneTimeDate);
      } else {
        const cursor = new Date(start + 'T12:00:00');
        const stop = new Date(rowEnd + 'T12:00:00');
        let guard = 0;
        while (cursor <= stop && guard++ < 600) {
          const due = new Date(
            cursor.getFullYear(),
            cursor.getMonth(),
            Math.min(
              row.dueDay || Number(start.slice(-2)) || 1,
              new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
            )
          );
          const iso = [
            due.getFullYear(),
            String(due.getMonth() + 1).padStart(2, '0'),
            String(due.getDate()).padStart(2, '0'),
          ].join('-');
          if (iso >= todayDate && iso <= rowEnd && (!row.endDate || iso <= row.endDate)) dueDates.push(iso);
          if (recurrence === 'yearly') cursor.setFullYear(cursor.getFullYear() + 1);
          else cursor.setMonth(cursor.getMonth() + 1);
        }
      }
      const eligibleIncomeDates = dueDates.filter(due => {
        const occurrence = row.occurrences?.[due.slice(0, 7)];
        return (
          occurrence?.status !== 'received' &&
          !(recurrence === 'once' && ['received', 'paid', 'completed', 'done'].includes(String(row.status || '').toLowerCase()))
        );
      });
      eligibleIncomeDates.forEach(() =>
        addProjectedCurrency(income, row.currency || 'KWD', parseFlexibleNumber(row.amount || 0))
      );
      if (eligibleIncomeDates.length) {
        const unit = parseFlexibleNumber(row.amount || 0);
        const currency = row.currency || 'KWD';
        const unitKwd = detailAmountKwd(currency, unit);
        const fxNote = currency === 'EGP' ? text(' (محوّل من جنيه مصري)', ' (converted from EGP)') : '';
        const basis =
          recurrence === 'once'
            ? `${eligibleIncomeDates[0]} · ${detailNum(unitKwd)} KWD${fxNote}`
            : `${detailNum(unitKwd)} KWD × ${eligibleIncomeDates.length} ${recurrence === 'yearly' ? text('دفعة سنوية', 'annual payments') : text('شهر', 'months')}${fxNote}`;
        addDetail(incomeDetails, row.id, row.title, basis, currency, unit * eligibleIncomeDates.length);
      }
    }
    if (wage > 0) {
      const targetAnchor =
        profile.scenario === 'leave' ? (isValidIsoDate(profile.vacationStart) ? profile.vacationStart : end) : end;
      const targetMonth = targetAnchor.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(targetMonth)) {
        const monthCursor = new Date(todayDate.slice(0, 7) + '-01T12:00:00');
        const monthStop = new Date(targetMonth + '-01T12:00:00');
        let monthGuard = 0;
        while (monthCursor <= monthStop && monthGuard++ < 240) {
          const month = monthCursor.getFullYear() + '-' + String(monthCursor.getMonth() + 1).padStart(2, '0');
          const hasPlannedSalary = salaryRows.some(row => {
            if (!isSalaryRow(row)) return false;
            const recurrence = row.recurrence || 'once';
            const startMonth = (row.startDate || row.date || '').slice(0, 7);
            const endMonth = (row.endDate || '9999-12').slice(0, 7);
            return recurrence === 'once'
              ? (row.date || '').slice(0, 7) === month
              : recurrence === 'yearly'
                ? startMonth <= month && endMonth >= month && (row.startDate || row.date || '').slice(5, 7) === month.slice(5, 7)
                : startMonth <= month && endMonth >= month;
          });
          if (!hasPlannedSalary) {
            const year = monthCursor.getFullYear();
            const monthNumber = monthCursor.getMonth() + 1;
            const lastDay = new Date(year, monthNumber, 0).getDate();
            const payday =
              year + '-' + String(monthNumber).padStart(2, '0') + '-' + String(Math.min(salaryDay, lastDay)).padStart(2, '0');
            const paydayLimit = profile.scenario === 'leave' && month === targetMonth ? leaveMonthEnd : end;
            if (payday >= todayDate && payday <= paydayLimit) {
              addCurrency(income, 'KWD', wage);
              const detail = incomeDetails.find(item => item.id === 'projected-base-wage');
              if (detail) {
                detail.amount += wage;
                const count = Number(detail.basis.match(/×\s*(\d+)/)?.[1] || 1) + 1;
                detail.basis = `${detailNum(wage)} × ${count} ${text('شهر', 'months')}`;
              } else {
                addDetail(
                  incomeDetails,
                  'projected-base-wage',
                  text('الراتب الشهري المتوقع', 'Expected monthly salary'),
                  `${detailNum(wage)} × 1 ${text('شهر', 'months')}`,
                  'KWD',
                  wage
                );
              }
            }
          }
          monthCursor.setMonth(monthCursor.getMonth() + 1);
        }
      }
    }
    // Keep scheduled principal rows when the card summary excludes that scheduled portion; unscheduled card debt remains counted directly.
    const isCardPrincipalPlanRow = (row: RecordItem) => {
      if (isCardFeeRecord(row)) return false;
      const match = String(row.related || '').match(/^credit-card-obligation:([^:]+):(?:kfh-card-plan:|card-repayment-plan:)/);
      if (!match) return false;
      const card = cardSummary.cards.find(item => item.id === match[1]);
      return Boolean(card && card.outstanding > 0.0005 && !card.hasRepaymentPlan);
    };
    const activeGoalsForProjection = (all.goals || []).filter(row => !row.isDemo) as unknown as FinanceRecord[];
    const commitmentRows = removeOrphanedGoalPlanRows(
      [
        ...new Map(
          [
            ...(all.commitments || []).filter(row => row.plannerType !== 'income'),
            ...(all.salary || []).filter(row => row.plannerType === 'commitment'),
            ...(all.money || []).filter(
              row =>
                row.kind === 'expense' &&
                row.status === 'pending' &&
                !row.sourceSalaryId &&
                !row.sourceInstallmentId &&
                !row.sourceDownPaymentId &&
                !row.sourceCardMoveId &&
                !row.sourceEgyptItemId &&
                !row.sourceHouseholdItemId
            ),
          ]
            .filter(row => !row.isDemo && !isCardPrincipalPlanRow(row))
            .map(row => [row.id, row] as const)
        ).values(),
      ] as unknown as FinanceRecord[],
      activeGoalsForProjection
    ) as unknown as RecordItem[];
    for (const row of commitmentRows) {
      const recurrence = row.recurrence || 'once';
      const start = row.startDate || row.date;
      if (!start) continue;
      const dueDates: string[] = [];
      if (recurrence === 'once') {
        const oneTimeDate = row.date || start;
        if (oneTimeDate >= todayDate && oneTimeDate <= end) dueDates.push(oneTimeDate);
        else if (oneTimeDate > end && row.status !== 'paid') {
          addProjectedCurrency(futureCommitments, row.currency || 'KWD', parseFlexibleNumber(row.amount || 0));
        }
      } else {
        if (start > end) continue;
        const cursor = new Date(start + 'T12:00:00');
        const stop = new Date(end + 'T12:00:00');
        let guard = 0;
        while (cursor <= stop && guard++ < 600) {
          const due = new Date(
            cursor.getFullYear(),
            cursor.getMonth(),
            Math.min(
              row.dueDay || Number(start.slice(-2)) || 1,
              new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
            )
          );
          const iso = [
            due.getFullYear(),
            String(due.getMonth() + 1).padStart(2, '0'),
            String(due.getDate()).padStart(2, '0'),
          ].join('-');
          if (iso >= todayDate && (!row.endDate || iso <= row.endDate)) dueDates.push(iso);
          if (recurrence === 'yearly') cursor.setFullYear(cursor.getFullYear() + 1);
          else cursor.setMonth(cursor.getMonth() + 1);
        }
      }
      const eligibleCommitmentDates = dueDates.filter(due => {
        const occurrence = row.occurrences?.[due.slice(0, 7)];
        return !(row.status === 'paid' && recurrence === 'once') && occurrence?.status !== 'paid';
      });
      eligibleCommitmentDates.forEach(() =>
        addProjectedCurrency(dueCommitments, row.currency || 'KWD', parseFlexibleNumber(row.amount || 0))
      );
      if (eligibleCommitmentDates.length) {
        const unit = parseFlexibleNumber(row.amount || 0);
        const currency = row.currency || 'KWD';
        const unitKwd = detailAmountKwd(currency, unit);
        const fxNote = currency === 'EGP' ? text(' (محوّل من جنيه مصري)', ' (converted from EGP)') : '';
        const basis =
          recurrence === 'once'
            ? `${eligibleCommitmentDates[0]} · ${detailNum(unitKwd)} KWD${fxNote}`
            : `${detailNum(unitKwd)} KWD × ${eligibleCommitmentDates.length} ${recurrence === 'yearly' ? text('دفعة سنوية', 'annual payments') : text('شهر', 'months')}${fxNote}`;
        addDetail(commitmentDetails, row.id, row.title, basis, currency, unit * eligibleCommitmentDates.length);
      }
    }
    const wealthAssets = (all.wealth || []).filter(item => !item.isDemo) as unknown as FinanceRecord[];
    for (const row of (all.installments || []).filter(
      item => !item.isDemo && item.plannerType !== 'income' && item.status !== 'paid' && item.status !== 'completed'
    )) {
      const { share } = resolveInstallmentOwnerShare(row as unknown as FinanceRecord, wealthAssets);
      const amount = computeInstallmentOwnerAmounts(row as unknown as FinanceRecord, share).ownerRemaining;
      if (amount <= 0) continue;
      addProjectedCurrency(outstandingInstallments, row.currency || 'KWD', amount);
      if (row.date && row.date <= end) {
        addProjectedCurrency(dueInstallments, row.currency || 'KWD', amount);
        const installmentCurrency = row.currency || 'KWD';
        const installmentKwd = detailAmountKwd(installmentCurrency, amount);
        const installmentFxNote = installmentCurrency === 'EGP' ? text(' (محوّل من جنيه مصري)', ' (converted from EGP)') : '';
        addDetail(
          commitmentDetails,
          `installment-${row.id}`,
          row.title,
          `${row.date} · ${detailNum(installmentKwd)} KWD${installmentFxNote}`,
          installmentCurrency,
          amount
        );
      }
    }
    addCurrency(dueCommitments, 'KWD', cardSummary.totalDue);
    cardSummary.cards
      .filter(card => card.active && card.due > 0.0005)
      .forEach(card =>
        addDetail(
          commitmentDetails,
          'credit-card-due:' + card.id,
          text('مستحق بطاقة ', 'Card due: ') + card.bank,
          text('المستحق المباشر بعد خصم أصل الجداول النشطة', 'Direct due after active scheduled principal'),
          'KWD',
          card.due
        )
      );
    addCurrency(outstandingInstallments, 'KWD', cardSummary.totalOutstanding);
    return { income, dueCommitments, futureCommitments, dueInstallments, outstandingInstallments, incomeDetails, commitmentDetails };
  }, [
    all.money,
    all.salary,
    all.commitments,
    all.installments,
    all.wealth,
    all.goals,
    salaryDay,
    profile.scenario,
    profile.travelDate,
    profile.vacationStart,
    profile.wage,
    egpToKwd,
    cardSummary.totalDue,
    cardSummary.totalOutstanding,
  ]);
  const employmentEndDate =
    profile.scenario === 'leave' ? profile.vacationEnd || profile.vacationStart || profile.travelDate : profile.travelDate;
  const effectiveTerminationReason =
    profile.contractType === 'unlimited' && profile.terminationReason === 'expiry'
      ? 'resignation'
      : profile.terminationReason;
  const domainProfile = useMemo(
    () => ({
      serviceStartDate: profile.serviceStartDate,
      contractType: profile.contractType,
      separationType: (effectiveTerminationReason === 'employer'
        ? 'employer_termination'
        : effectiveTerminationReason === 'expiry'
          ? 'contract_expiry'
          : 'resignation') as 'resignation' | 'employer_termination' | 'contract_expiry',
      monthlyWage: String(wage),
      basicSalary: profile.basicSalary,
      fixedAllowances: profile.fixedAllowances,
      annualLeaveBalance: profile.leaveBalance,
      leaveBalanceDate: profile.leaveBalanceDate,
      vacationStart: profile.vacationStart,
      vacationEnd: profile.vacationEnd,
      vacationDays: profile.vacationDays,
      vacations: profile.vacations || [],
      noticeMonths: '3',
      noticeWorkedMonths: profile.noticeMonthsServed,
      targetEndDate: employmentEndDate,
    }),
    [profile, effectiveTerminationReason, employmentEndDate, wage]
  );
  const entitlements = useMemo(() => computeEmploymentEntitlements(domainProfile, today()), [domainProfile]);
  const durationParts = useMemo(
    () => formatServiceDurationParts(entitlements.serviceStartDate, entitlements.employmentEndDate),
    [entitlements.serviceStartDate, entitlements.employmentEndDate]
  );
  const milestoneHint = useMemo(
    () => (profile.scenario === 'termination' ? computeNextResignationMilestone(domainProfile, entitlements, today()) : null),
    [profile.scenario, domainProfile, entitlements]
  );
  const indemnityReviewRequired = entitlements.indemnityReviewRequired;
  const indemnity = entitlements.indemnity;
  const noticeDeduction = profile.scenario === 'termination' ? entitlements.noticeDeduction : 0;
  const netIndemnity = profile.scenario === 'termination' ? entitlements.netIndemnity : 0;
  const remainingLeave = entitlements.projectedLeaveDays;
  const leaveCash = entitlements.leaveEncashment;
  const totalSettlement = profile.scenario === 'termination' ? entitlements.totalEstimatedSettlement : 0;
  const visibleWarnings = entitlements.validationWarnings.filter(w => w.code !== 'invalid_wage' || wage > 0);
  const vacationDaysIgnoredHint = (profile.vacations || []).some(
    item => parseFlexibleNumber(item.days || 0) > 0 && !isValidIsoDate(item.startDate)
  );
  const projectedCash: Record<string, number> = { ...cash };
  for (const [cur, amount] of Object.entries(projection.income)) addCurrency(projectedCash, cur, amount);
  for (const [cur, amount] of Object.entries(projection.dueCommitments)) addCurrency(projectedCash, cur, -amount);
  for (const [cur, amount] of Object.entries(projection.dueInstallments)) addCurrency(projectedCash, cur, -amount);
  if (profile.scenario === 'termination') {
    addCurrency(projectedCash, 'KWD', totalSettlement);
  }
  const cashAfterCloseAll: Record<string, number> = { ...projectedCash };
  for (const cur of new Set([
    ...Object.keys(projectedCash),
    ...Object.keys(projection.outstandingInstallments),
    ...Object.keys(projection.futureCommitments),
  ])) {
    const cardOutstanding = cur === 'KWD' ? cardSummary.totalOutstanding : 0;
    const cardDue = cur === 'KWD' ? cardSummary.totalDue : 0;
    const futureInstallments = Math.max(
      0,
      sumMoneyValues([projection.outstandingInstallments[cur] || 0, -cardOutstanding, -(projection.dueInstallments[cur] || 0)])
    );
    const remainingCardDebt = Math.max(
      0,
      sumMoneyValues([cardOutstanding, -cardDue, -cardSummary.totalScheduledPrincipalOutstanding])
    );
    addCurrency(
      cashAfterCloseAll,
      cur,
      -sumMoneyValues([futureInstallments, remainingCardDebt, projection.futureCommitments[cur] || 0])
    );
  }
  const format = (amount: number, currency = 'KWD') =>
    new Intl.NumberFormat('en-KW', {
      minimumFractionDigits: currency === 'KWD' ? 3 : 2,
      maximumFractionDigits: currency === 'KWD' ? 3 : 2,
    }).format(amount) +
    ' ' +
    currency;
  const formatNum = (amount: number, digits = 3) =>
    new Intl.NumberFormat('en-KW', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  const activeCurrencies = useMemo(() => {
    const set = new Set<string>(['KWD']);
    for (const bucket of [
      cash,
      projection.income,
      projection.dueCommitments,
      projection.dueInstallments,
      projection.futureCommitments,
      projection.outstandingInstallments,
    ]) {
      for (const [cur, val] of Object.entries(bucket)) {
        if (Math.abs(val || 0) >= 0.0005) set.add(cur);
      }
    }
    return Array.from(set);
  }, [cash, projection]);
  const formatDurationLabel = () => {
    if (!entitlements.serviceStartDate) return '—';
    const { years, months, days } = durationParts;
    if (rtl) {
      const parts: string[] = [];
      if (years > 0) parts.push(years === 1 ? 'سنة' : years === 2 ? 'سنتان' : `${years} ${years <= 10 ? 'سنوات' : 'سنة'}`);
      if (months > 0) parts.push(months === 1 ? 'شهر' : months === 2 ? 'شهران' : `${months} ${months <= 10 ? 'أشهر' : 'شهراً'}`);
      if (!parts.length) parts.push(`${days} يوم`);
      return parts.join(' و ');
    }
    const parts: string[] = [];
    if (years > 0) parts.push(`${years}y`);
    if (months > 0) parts.push(`${months}m`);
    if (!parts.length) parts.push(`${days}d`);
    return parts.join(' ');
  };
  const ratioLabel = (() => {
    if (profile.scenario === 'leave') return text('الخدمة مستمرة', 'Employment continues');
    if (indemnityReviewRequired) return text('مراجعة المادة 47', 'Article 47 review');
    if (entitlements.indemnityFactor === 0) return text('0% (أقل من 3 سنوات)', '0% (under 3 yrs)');
    if (entitlements.indemnityFactor === 0.5) return text('50% (3 إلى 5 سنوات)', '50% (3–5 yrs)');
    if (Math.abs(entitlements.indemnityFactor - 2 / 3) < 0.01) return text('66.7% (5 إلى 10 سنوات)', '66.7% (5–10 yrs)');
    return text('100% (استحقاق كامل)', '100% (full)');
  })();
  const contractLabel = profile.contractType === 'fixed' ? text('محدد المدة', 'Fixed term') : text('غير محدد المدة', 'Unlimited');
  const kwdProjected = projectedCash.KWD || 0;
  const kwdAfterCloseAll = cashAfterCloseAll.KWD || 0;

  return (
    <div className="eos-page">
      <div className="eos-scenario-bar" role="tablist" aria-label={text('نوع التخطيط', 'Planning scenario')}>
        <button
          type="button"
          role="tab"
          aria-selected={profile.scenario === 'termination'}
          className={'eos-scenario-tab' + (profile.scenario === 'termination' ? ' is-active' : '')}
          onClick={() => update('scenario', 'termination')}
        >
          {text('إنهاء خدمة نهائي', 'Permanent end of service')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={profile.scenario === 'leave'}
          className={'eos-scenario-tab' + (profile.scenario === 'leave' ? ' is-active' : '')}
          onClick={() => update('scenario', 'leave')}
        >
          {text('إجازة سنوية والعودة', 'Annual leave & return')}
        </button>
      </div>

      <div className="sp-kpi-grid">
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">
            {profile.scenario === 'termination'
              ? text('صافي المستحقات التقديرية', 'Net estimated settlement')
              : text('قيمة رصيد الإجازات', 'Leave balance value')}
          </span>
          <strong className="sp-kpi-val is-bronze">
            {profile.scenario === 'termination'
              ? indemnityReviewRequired
                ? formatNum(leaveCash)
                : formatNum(totalSettlement)
              : formatNum(leaveCash)}
          </strong>
          <span className="sp-kpi-sub">
            {profile.scenario === 'termination'
              ? indemnityReviewRequired
                ? text('بدل إجازات فقط · المكافأة للمراجعة', 'Leave only · review indemnity')
                : text('مكافأة + إجازات (د.ك)', 'Indemnity + leave (KWD)')
              : text('للمرجع فقط · الخدمة مستمرة', 'Reference only · active service')}
          </span>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text('صافي السيولة المتوقعة', 'Projected net liquidity')}</span>
          <strong className={'sp-kpi-val ' + (kwdProjected < 0 ? 'is-negative' : 'is-ink')}>{formatNum(kwdProjected)}</strong>
          <span className="sp-kpi-sub">
            {text('بالدينار الكويتي حتى ', 'KWD through ')}
            {employmentEndDate || '—'}
          </span>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text('مدة الخدمة الفعلية', 'Service duration')}</span>
          <strong className="sp-kpi-val is-ink eos-kpi-text">{formatDurationLabel()}</strong>
          <span className="sp-kpi-sub">{ratioLabel}</span>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text('رصيد الإجازات المتوقع', 'Projected leave balance')}</span>
          <strong className="sp-kpi-val is-bronze">{formatNum(remainingLeave, 1)}</strong>
          <span className="sp-kpi-sub">
            {text('يوم · قيمة اليوم ', 'days · daily ')}
            {formatNum(entitlements.dailyWage)}
          </span>
        </article>
      </div>

      <section className="sp-cashflow-card" aria-label={text('ملخص القرار المالي', 'Financial decision overview')}>
        <div className="sp-cashflow-head">
          <h2>
            {profile.scenario === 'termination'
              ? text('ملخص التصفية والسيولة', 'Settlement & liquidity overview')
              : text('ملخص السيولة قبل السفر', 'Pre-travel liquidity overview')}
          </h2>
          <p className="sp-cashflow-sub">
            {profile.scenario === 'termination'
              ? text(
                  'مقارنة السيولة عند الموعد مقابل الصافي بعد إغلاق كل الأقساط والبطاقات المسجلة.',
                  'Projected cash at termination vs. net cash after closing all installments and cards.'
                )
              : text(
                  'السيولة المتاحة حتى بداية الإجازة مع راتب شهر الإجازة كمرجع.',
                  'Available liquidity through vacation start with leave-month salary reference.'
                )}
          </p>
        </div>
        <div className="sp-cashflow-rows">
          <div className="sp-cashflow-split">
            <div className="sp-cashflow-col">
              <span className="sp-cashflow-col-label">
                {profile.scenario === 'termination'
                  ? text('السيولة المتوقعة - KWD', 'Projected cash - KWD')
                  : text('الكاش المتوقع قبل السفر - KWD', 'Expected cash before travel - KWD')}
              </span>
              <strong className={'sp-cashflow-val is-bronze' + (kwdProjected < 0 ? ' is-negative' : '')}>
                {formatNum(kwdProjected)}
              </strong>
              <span className="sp-cashflow-formula">
                {profile.scenario === 'termination'
                  ? text('شامل المستحقات بعد الالتزامات المستحقة', 'Includes settlement after due bills')
                  : text('كاش حالي + دخل متوقع − التزامات مستحقة', 'Current cash + income − due bills')}
              </span>
            </div>
            <div className="sp-cashflow-col">
              <span className="sp-cashflow-col-label">
                {profile.scenario === 'termination'
                  ? text('بعد إغلاق كل الأقساط والبطاقات', 'After closing all installments & cards')
                  : text('راتب شهر الإجازة (للمرجع)', 'Leave month salary (reference)')}
              </span>
              <strong
                className={
                  'sp-cashflow-val is-ink' + (profile.scenario === 'termination' && kwdAfterCloseAll < 0 ? ' is-negative' : '')
                }
              >
                {profile.scenario === 'termination' ? formatNum(kwdAfterCloseAll) : formatNum(wage)}
              </strong>
              <span className="sp-cashflow-formula">
                {profile.scenario === 'termination'
                  ? text('بعد خصم كامل المديونيات المتبقية', 'After settling remaining balances')
                  : text('لا يُضاف مرتين على الدخل المتوقع', 'Not double-counted in income')}
              </span>
            </div>
          </div>
        </div>
        <div className="sp-cashflow-bar" aria-hidden="true" />
      </section>

      <section className="eos-card">
        <div className="eos-card-head">
          <div>
            <h3>{text('بيانات العقد والراتب', 'Contract & salary details')}</h3>
            <p>
              {saved
                ? text('محفوظة تلقائياً ومزامنة مع حسابك', 'Automatically saved & synced')
                : text('تعذر الحفظ على الجهاز', 'Could not save locally')}
            </p>
          </div>
          <button
            type="button"
            className={coreEditing ? 'eos-btn-primary' : 'eos-btn-secondary'}
            onClick={() => setCoreEditing(prev => !prev)}
          >
            {coreEditing ? text('حفظ', 'Save') : text('تعديل', 'Edit')}
          </button>
        </div>
        {!coreEditing ? (
          <div className="eos-summary-strip">
            <div className="eos-summary-item">
              <span>{text('بداية الخدمة', 'Service start')}</span>
              <strong>{profile.serviceStartDate || '—'}</strong>
            </div>
            <div className="eos-summary-item">
              <span>{text('الأجر الشهري الشامل', 'Monthly wage')}</span>
              <strong className="eos-num">{wage > 0 ? format(wage, 'KWD') : '—'}</strong>
            </div>
            <div className="eos-summary-item">
              <span>{text('الراتب الأساسي', 'Basic salary')}</span>
              <strong className="eos-num">
                {profile.basicSalary ? format(parseFlexibleNumber(profile.basicSalary), 'KWD') : '—'}
              </strong>
            </div>
            <div className="eos-summary-item">
              <span>{text('إجمالي البدلات', 'Total allowances')}</span>
              <strong className="eos-num">
                {profile.fixedAllowances ? format(parseFlexibleNumber(profile.fixedAllowances), 'KWD') : '—'}
              </strong>
            </div>
            <div className="eos-summary-item">
              <span>{text('نوع العقد', 'Contract')}</span>
              <strong>{contractLabel}</strong>
            </div>
          </div>
        ) : (
          <div className="eos-form-grid">
            <label className="eos-field">
              <span>{text('تاريخ بداية العمل', 'Employment start date')}</span>
              <input
                type="date"
                value={profile.serviceStartDate}
                onChange={e => update('serviceStartDate', e.target.value)}
              />
            </label>
            <label className="eos-field">
              <span>
                {text(
                  'الأجر الشهري الشامل (د.ك) — محسوب تلقائيًا',
                  'Total monthly remuneration (KWD) — calculated automatically'
                )}
              </span>
              <input inputMode="decimal" value={formatNum(wage)} readOnly aria-readonly="true" />
              <small>{text('مجموع الراتب الأساسي وإجمالي البدلات', 'Basic salary plus total allowances')}</small>
            </label>
            <label className="eos-field">
              <span>{text('الراتب الأساسي (د.ك)', 'Basic salary (KWD)')}</span>
              <input
                inputMode="decimal"
                value={profile.basicSalary}
                onChange={e => update('basicSalary', e.target.value)}
                placeholder="0.000"
              />
            </label>
            <label className="eos-field">
              <span>{text('إجمالي البدلات الشهرية (د.ك)', 'Total monthly allowances (KWD)')}</span>
              <input
                inputMode="decimal"
                value={profile.fixedAllowances}
                onChange={e => update('fixedAllowances', e.target.value)}
                placeholder="0.000"
              />
            </label>
            <label className="eos-field eos-field-full">
              <span>{text('نوع العقد', 'Contract type')}</span>
              <select
                value={profile.contractType}
                onChange={e => update('contractType', e.target.value as EmploymentProfile['contractType'])}
              >
                <option value="unlimited">{text('عقد غير محدد المدة', 'Unlimited contract')}</option>
                <option value="fixed">{text('عقد محدد المدة', 'Fixed-term contract')}</option>
              </select>
            </label>
          </div>
        )}
      </section>

      <section className="eos-card">
        <div className="eos-card-head">
          <div>
            <h3>
              {profile.scenario === 'termination'
                ? text('تفاصيل إنهاء الخدمة', 'Termination details')
                : text('تاريخ السفر والإجازة', 'Travel & leave dates')}
            </h3>
            <p>
              {profile.scenario === 'termination'
                ? text(
                    'عدّل التاريخ أو السبب للمقارنة الفورية بين السيناريوهات',
                    'Adjust date or reason to compare scenarios instantly'
                  )
                : text(
                    'حدد تاريخ السفر لحساب السيولة ورصيد الإجازات حتى العودة',
                    'Set travel dates to estimate cash and remaining leave'
                  )}
            </p>
          </div>
        </div>
        <div className="eos-form-grid">
          <label className="eos-field">
            <span>
              {profile.scenario === 'termination'
                ? text('تاريخ نهاية الخدمة المستهدف', 'Target end date')
                : text('تاريخ السفر', 'Travel date')}
            </span>
            <input type="date" value={profile.travelDate} onChange={e => update('travelDate', e.target.value)} />
          </label>
          {profile.scenario === 'termination' && (
            <label className="eos-field">
              <span>{text('سبب انتهاء الخدمة', 'Reason for separation')}</span>
              <select
                value={effectiveTerminationReason}
                onChange={e =>
                  update('terminationReason', e.target.value as EmploymentProfile['terminationReason'])
                }
              >
                <option value="resignation">
                  {profile.contractType === 'fixed'
                    ? text('استقالة قبل نهاية العقد', 'Early resignation')
                    : text('استقالة من جانبي', 'Employee resignation')}
                </option>
                {profile.contractType === 'fixed' && (
                  <option value="expiry">{text('انتهاء مدة العقد المحدد', 'Fixed-term expiry')}</option>
                )}
                <option value="employer">{text('إنهاء من صاحب العمل', 'Employer termination')}</option>
              </select>
            </label>
          )}
          {profile.scenario === 'termination' &&
            profile.contractType === 'unlimited' &&
            effectiveTerminationReason === 'resignation' && (
              <label className="eos-field eos-field-full">
                <span>
                  {text('أشهر مهلة الإخطار المستوفاة (المطلوب قانوناً 3 أشهر)', 'Notice months served (3 months required)')}
                </span>
                <input
                  inputMode="decimal"
                  value={profile.noticeMonthsServed}
                  onChange={e => update('noticeMonthsServed', e.target.value)}
                />
              </label>
            )}
        </div>
        {milestoneHint && milestoneHint.additionalIndemnity > 0 && (
          <div className="eos-insight">
            <p>
              {text(
                `إذا انتظرت حتى ${milestoneHint.milestoneDate} لإتمام ${milestoneHint.targetYears} سنوات (متبقي ${milestoneHint.daysRemaining} يوماً)، ترتفع نسبة الاستحقاق إلى ${milestoneHint.targetFactor === 1 ? '100%' : milestoneHint.targetFactor === 0.5 ? '50%' : '66.7%'} وتزيد مكافأتك بمقدار ${format(milestoneHint.additionalIndemnity, 'KWD')}.`,
                `Waiting until ${milestoneHint.milestoneDate} to reach ${milestoneHint.targetYears} years (${milestoneHint.daysRemaining} days left) raises your tier to ${milestoneHint.targetFactor === 1 ? '100%' : milestoneHint.targetFactor === 0.5 ? '50%' : '66.7%'} and adds ${format(milestoneHint.additionalIndemnity, 'KWD')}.`
              )}
            </p>
            <button
              type="button"
              className="eos-inline-link"
              onClick={() => update('travelDate', milestoneHint.milestoneDate)}
            >
              {text('جرّب هذا التاريخ', 'Try this date')}
            </button>
          </div>
        )}
      </section>

      <section className="eos-card">
        <div className="eos-card-head">
          <div>
            <h3>{text('رصيد الإجازات السنوية', 'Annual leave balance')}</h3>
            <p>
              {text(
                'سجل متعدد للإجازات السنوية والرسمية؛ الجمعة لا تخصم من رصيد الإجازة السنوية',
                'Multiple annual and official leave records; Fridays are excluded from annual leave deduction'
              )}
            </p>
          </div>
          <button type="button" className="eos-btn-secondary" onClick={addVacation}>
            {text('إضافة إجازة', 'Add leave')}
          </button>
        </div>
        <div className="eos-form-grid">
          <label className="eos-field">
            <span>{text('رصيد الإجازات الحالي (يوم)', 'Current leave balance (days)')}</span>
            <input
              inputMode="decimal"
              value={profile.leaveBalance}
              onChange={e => update('leaveBalance', e.target.value)}
            />
          </label>
          <label className="eos-field">
            <span>{text('تاريخ الرصيد المسجّل', 'Balance reference date')}</span>
            <input
              type="date"
              value={profile.leaveBalanceDate}
              onChange={e => update('leaveBalanceDate', e.target.value)}
            />
          </label>
        </div>
        {(profile.vacations || []).map((leave, index) => (
          <div
            className="eos-form-grid"
            key={leave.id}
            style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line, #ddd)' }}
          >
            <div
              className="eos-field eos-field-full"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <strong>
                {text('الإجازة', 'Leave')} #{index + 1}
              </strong>
              <button type="button" className="eos-inline-link" onClick={() => removeVacation(leave.id)}>
                {text('حذف السجل', 'Remove record')}
              </button>
            </div>
            <label className="eos-field">
              <span>{text('نوع الإجازة', 'Leave type')}</span>
              <select
                value={leave.type}
                onChange={e => updateVacation(leave.id, { type: e.target.value as EmploymentLeaveEntry['type'] })}
              >
                <option value="annual">{text('سنوية', 'Annual')}</option>
                <option value="official">{text('رسمية مدفوعة', 'Official paid holiday')}</option>
              </select>
            </label>
            <label className="eos-field">
              <span>{text('عدد الأيام', 'Days')}</span>
              <input
                inputMode="numeric"
                value={leave.days}
                onChange={e => updateVacation(leave.id, { days: e.target.value })}
              />
            </label>
            <label className="eos-field">
              <span>{text('تاريخ البداية', 'Start date')}</span>
              <input
                type="date"
                value={leave.startDate}
                onChange={e => updateVacation(leave.id, { startDate: e.target.value })}
              />
            </label>
            <label className="eos-field">
              <span>{text('تاريخ النهاية / العودة', 'End date / return')}</span>
              <input
                type="date"
                value={leave.endDate}
                onChange={e => updateVacation(leave.id, { endDate: e.target.value })}
              />
            </label>
          </div>
        ))}
        <div className="eos-field-full" style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line, #ddd)' }}>
          <strong>{text('جدول العطلات الرسمية في الكويت (2027–2030)', 'Kuwait official holidays (2027–2030)')}</strong>
          <p className="eos-field-hint">
            {text(
              'التواريخ الدينية تقديرية وفق التقويم المتوقع وقد تتغير بقرار رسمي أو رؤية الهلال. تُستبعد تلقائيًا من رصيد الإجازة، وتظل أيامًا مدفوعة.',
              'Religious dates are estimates and may change by official announcement or moon sighting. They are automatically excluded from annual leave balance and remain paid days.'
            )}
          </p>
          <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'start', padding: 7 }}>{text('التاريخ', 'Date')}</th>
                  <th style={{ textAlign: 'start', padding: 7 }}>{text('العطلة', 'Holiday')}</th>
                  <th style={{ textAlign: 'start', padding: 7 }}>{text('السنة', 'Year')}</th>
                </tr>
              </thead>
              <tbody>
                {KUWAIT_OFFICIAL_HOLIDAYS.map(item => (
                  <tr key={item.id} style={{ borderTop: '1px solid var(--line, #ddd)' }}>
                    <td style={{ padding: 7, whiteSpace: 'nowrap' }}>
                      <input
                        aria-label={text('تعديل تاريخ العطلة', 'Edit holiday date')}
                        type="date"
                        value={profile.officialHolidayOverrides?.[item.id] || item.startDate}
                        onChange={e => updateOfficialHolidayDate(item.id, e.target.value)}
                        style={{ maxWidth: 150 }}
                      />
                    </td>
                    <td style={{ padding: 7 }}>{item.name}</td>
                    <td style={{ padding: 7 }}>
                      {(profile.officialHolidayOverrides?.[item.id] || item.startDate).slice(0, 4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {vacationDaysIgnoredHint && (
          <p className="eos-field-hint">
            {text(
              'أدخل تاريخ بداية ونهاية كل إجازة حتى تدخل في حساب الرصيد.',
              'Enter start and end dates for each leave record so it is included in the balance calculation.'
            )}
          </p>
        )}
      </section>

      {visibleWarnings.length > 0 && (
        <div className="eos-warning-box" role="status">
          {visibleWarnings.map(w => (
            <div key={w.code}>{text(w.ar, w.en)}</div>
          ))}
        </div>
      )}

      <section className="sp-budget-section" aria-label={text('تفاصيل حساب المستحقات', 'Entitlement calculation breakdown')}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text('قانون العمل الكويتي رقم 6 لسنة 2010', 'KUWAIT LABOR LAW NO. 6 OF 2010')}</span>
            <h2>{text('تفاصيل حساب المستحقات', 'Entitlement Breakdown')}</h2>
            <span className="sp-budget-brand">{text('حساب تفصيلي بالدينار الكويتي (KWD)', 'Detailed calculation in KWD')}</span>
          </div>
        </div>
        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table eos-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text('البند', 'Component')}</th>
                  <th>{text('الأساس / المعادلة', 'Basis')}</th>
                  <th>{text('القيمة (د.ك)', 'Amount (KWD)')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="sp-row-opening">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{text('الأجر اليومي (المادة 51)', 'Daily wage (Art. 51)')}</span>
                    </span>
                  </th>
                  <td className="eos-col-basis">{formatNum(wage)} ÷ 26</td>
                  <td>{formatNum(entitlements.dailyWage)}</td>
                </tr>
                {profile.scenario === 'termination' ? (
                  <>
                    <tr className="sp-row-income-item">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('مكافأة أول 5 سنوات', 'First 5 years indemnity')}</span>
                        </span>
                      </th>
                      <td className="eos-col-basis">
                        {formatNum(entitlements.first5Years, 2)} {text('سنة × 15 يوماً', 'yrs × 15d')}
                      </td>
                      <td>{formatNum(entitlements.first5Years * 15 * entitlements.dailyWage)}</td>
                    </tr>
                    {entitlements.remainingYears > 0 && (
                      <tr className="sp-row-income-item">
                        <th className="sp-col-item">
                          <span className="sp-item-label">
                            <span>{text('مكافأة ما بعد 5 سنوات', 'Years after first 5')}</span>
                          </span>
                        </th>
                        <td className="eos-col-basis">
                          {formatNum(entitlements.remainingYears, 2)} {text('سنة × راتب كامل', 'yrs × 1 mo')}
                        </td>
                        <td>{formatNum(entitlements.remainingYears * wage)}</td>
                      </tr>
                    )}
                    {entitlements.capApplied && (
                      <tr className="sp-row-income-item">
                        <th className="sp-col-item">
                          <span className="sp-item-label">
                            <span>{text('تطبيق السقف القانوني (18 شهراً)', '18-month legal cap applied')}</span>
                          </span>
                        </th>
                        <td className="eos-col-basis">18 × {formatNum(wage)}</td>
                        <td>{formatNum(entitlements.grossIndemnity)}</td>
                      </tr>
                    )}
                    <tr className="sp-row-income-total">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('المكافأة المستحقة', 'Entitled indemnity')}</span>
                        </span>
                      </th>
                      <td className="eos-col-basis">{ratioLabel}</td>
                      <td>{indemnityReviewRequired ? text('للمراجعة', 'Review') : formatNum(indemnity)}</td>
                    </tr>
                    {noticeDeduction > 0 && (
                      <tr className="sp-row-expense-item">
                        <th className="sp-col-item">
                          <span className="sp-item-label">
                            <span>{text('خصم مهلة الإخطار غير المستوفاة', 'Unserved notice deduction')}</span>
                          </span>
                        </th>
                        <td className="eos-col-basis">
                          {formatNum(entitlements.noticeShortfallMonths, 1)} {text('شهر × الراتب', 'mo × wage')}
                        </td>
                        <td className="is-expense">−{formatNum(noticeDeduction)}</td>
                      </tr>
                    )}
                    <tr className="sp-row-income-item">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('بدل رصيد الإجازات', 'Unused annual leave cash')}</span>
                        </span>
                      </th>
                      <td className="eos-col-basis">
                        {formatNum(entitlements.leaveBalanceAtRef, 1)} + {formatNum(entitlements.accruedSinceRef, 1)}
                        {entitlements.leaveDaysUsed > 0 ? ` − ${formatNum(entitlements.leaveDaysUsed, 1)}` : ''} ={' '}
                        {formatNum(remainingLeave, 1)} {text('يوم', 'd')}
                        <small>
                          {text('قيمة اليوم للإجازات: ', 'Leave daily rate: ')}
                          {formatNum(entitlements.dailyLeaveWage)} {text('د.ك (الأساسي ÷ 26)', 'KWD (basic ÷ 26)')}
                        </small>
                      </td>
                      <td>{formatNum(leaveCash)}</td>
                    </tr>
                    <tr className="sp-row-net-total">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('صافي المستحقات التقديرية', 'Net estimated settlement')}</span>
                        </span>
                      </th>
                      <td className="eos-col-basis">
                        {indemnityReviewRequired
                          ? text('بدون مكافأة (مراجعة العقد)', 'Excl. indemnity review')
                          : text('صافي المكافأة + بدل الإجازات', 'Net indemnity + leave')}
                      </td>
                      <td>
                        {formatNum(indemnityReviewRequired ? leaveCash : sumMoneyValues([netIndemnity, leaveCash]))}
                      </td>
                    </tr>
                  </>
                ) : (
                  <>
                    <tr className="sp-row-income-item">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('رصيد الإجازات المتوقع', 'Projected leave balance')}</span>
                        </span>
                      </th>
                      <td className="eos-col-basis">
                        {formatNum(entitlements.leaveBalanceAtRef, 1)} + {formatNum(entitlements.accruedSinceRef, 1)}
                        {entitlements.leaveDaysUsed > 0 ? ` − ${formatNum(entitlements.leaveDaysUsed, 1)}` : ''} ={' '}
                        {formatNum(remainingLeave, 1)} {text('يوم', 'd')}
                      </td>
                      <td>{formatNum(leaveCash)}</td>
                    </tr>
                    <tr className="sp-row-net-total">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('مكافأة نهاية الخدمة', 'End-of-service indemnity')}</span>
                        </span>
                      </th>
                      <td className="eos-col-basis">
                        {text('الخدمة مستمرة ولا تُصرف في الإجازة', 'Not paid during active leave')}
                      </td>
                      <td>0.000</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="sp-budget-section" aria-label={text('تقدير السيولة عند الموعد', 'Projected liquidity on target date')}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text('التدفق النقدي المتوقع', 'PROJECTED LIQUIDITY')}</span>
            <h2>{text('تقدير السيولة عند الموعد', 'Liquidity at Target Date')}</h2>
            <span className="sp-budget-brand">{employmentEndDate || today()}</span>
          </div>
        </div>
        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table eos-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text('البند', 'Item')}</th>
                  {activeCurrencies.map(cur => (
                    <th key={cur}>{cur}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="sp-row-opening">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{text('الكاش الحالي في الحسابات', 'Current account cash')}</span>
                    </span>
                  </th>
                  {activeCurrencies.map(cur => (
                    <td key={cur}>{formatNum(cash[cur] || 0, cur === 'KWD' ? 3 : 2)}</td>
                  ))}
                </tr>
                <tr className="sp-row-income-item">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{text('رواتب وإيرادات متوقعة حتى الموعد', 'Expected income through date')}</span>
                    </span>
                  </th>
                  {activeCurrencies.map(cur => (
                    <td key={cur}>{formatNum(projection.income[cur] || 0, cur === 'KWD' ? 3 : 2)}</td>
                  ))}
                </tr>
                {profile.scenario === 'termination' && (
                  <tr className="sp-row-income-item">
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{text('صافي مستحقات نهاية الخدمة والإجازات', 'Net settlement & leave cash')}</span>
                      </span>
                    </th>
                    {activeCurrencies.map(cur => (
                      <td key={cur}>
                        {cur === 'KWD' ? formatNum(indemnityReviewRequired ? leaveCash : totalSettlement) : '—'}
                      </td>
                    ))}
                  </tr>
                )}
                <tr className="sp-row-expense-item">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{text('التزامات وأقساط مستحقة حتى الموعد', 'Commitments & installments due')}</span>
                    </span>
                  </th>
                  {activeCurrencies.map(cur => {
                    const dueTotal = sumMoneyValues([projection.dueCommitments[cur] || 0, projection.dueInstallments[cur] || 0]);
                    return (
                      <td key={cur} className="is-expense">
                        {dueTotal > 0 ? '−' + formatNum(dueTotal, cur === 'KWD' ? 3 : 2) : '0'}
                      </td>
                    );
                  })}
                </tr>
                <tr className="sp-row-net-total">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{text('صافي السيولة المتوقعة', 'Projected net cash')}</span>
                    </span>
                  </th>
                  {activeCurrencies.map(cur => {
                    const val = projectedCash[cur] || 0;
                    return (
                      <td key={cur} className={val < 0 ? 'is-negative' : ''}>
                        {formatNum(val, cur === 'KWD' ? 3 : 2)}
                      </td>
                    );
                  })}
                </tr>
                {profile.scenario === 'termination' && (
                  <>
                    <tr className="sp-row-expense-item">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('إجمالي الأقساط والبطاقات المتبقية', 'Remaining unpaid installments & cards')}</span>
                        </span>
                      </th>
                      {activeCurrencies.map(cur => {
                        const cardOutstanding = cur === 'KWD' ? cardSummary.totalOutstanding : 0;
                        const cardDue = cur === 'KWD' ? cardSummary.totalDue : 0;
                        const futureInstallments = Math.max(
                          0,
                          sumMoneyValues([
                            projection.outstandingInstallments[cur] || 0,
                            -cardOutstanding,
                            -(projection.dueInstallments[cur] || 0),
                          ])
                        );
                        const remainingCardDebt = Math.max(
                          0,
                          sumMoneyValues([cardOutstanding, -cardDue, -cardSummary.totalScheduledPrincipalOutstanding])
                        );
                        const closeAmount = sumMoneyValues([
                          futureInstallments,
                          remainingCardDebt,
                          projection.futureCommitments[cur] || 0,
                        ]);
                        return (
                          <td key={cur} className="is-expense">
                            {closeAmount > 0 ? '−' + formatNum(closeAmount, cur === 'KWD' ? 3 : 2) : '0'}
                          </td>
                        );
                      })}
                    </tr>
                    <tr className="sp-row-income-total">
                      <th className="sp-col-item">
                        <span className="sp-item-label">
                          <span>{text('الصافي لو أغلقت كل الأقساط والبطاقات', 'Net after closing all debt')}</span>
                        </span>
                      </th>
                      {activeCurrencies.map(cur => {
                        const val = cashAfterCloseAll[cur] || 0;
                        return (
                          <td key={cur} className={val < 0 ? 'is-negative' : ''}>
                            {formatNum(val, cur === 'KWD' ? 3 : 2)}
                          </td>
                        );
                      })}
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="sp-budget-head" style={{ marginTop: 18 }}>
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text('تفاصيل المبالغ الداخلة', 'INCOME BREAKDOWN')}</span>
            <h2>{text('تفاصيل الرواتب والإيرادات المتوقعة حتى الموعد', 'Expected salaries & income through target date')}</h2>
          </div>
        </div>
        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table eos-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text('البند', 'Item')}</th>
                  <th>{text('طريقة الحساب', 'Calculation')}</th>
                  <th>{text('الإجمالي (د.ك)', 'Total (KWD)')}</th>
                </tr>
              </thead>
              <tbody>
                {projection.incomeDetails.map(item => (
                  <tr key={item.id} className="sp-row-income-item">
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{item.label}</span>
                      </span>
                    </th>
                    <td className="eos-col-basis">{item.basis}</td>
                    <td>{detailNum(item.amount)}</td>
                  </tr>
                ))}
                <tr className="sp-row-income-total">
                  <th className="sp-col-item">{text('الإجمالي', 'Total')}</th>
                  <td className="eos-col-basis">{text('إجمالي الإيرادات المحوّلة إلى الدينار الكويتي', 'All income converted to KWD')}</td>
                  <td>{detailNum(projection.incomeDetails.reduce((sum, item) => sum + item.amount, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div className="sp-budget-head" style={{ marginTop: 18 }}>
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text('تفاصيل المبالغ الخارجة', 'COMMITMENTS BREAKDOWN')}</span>
            <h2>{text('تفاصيل الالتزامات والأقساط المستحقة حتى الموعد', 'Commitments & installments due through target date')}</h2>
          </div>
        </div>
        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table eos-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text('البند', 'Item')}</th>
                  <th>{text('طريقة الحساب', 'Calculation')}</th>
                  <th>{text('الإجمالي (د.ك)', 'Total (KWD)')}</th>
                </tr>
              </thead>
              <tbody>
                {projection.commitmentDetails.map(item => (
                  <tr key={item.id} className="sp-row-expense-item">
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{item.label}</span>
                      </span>
                    </th>
                    <td className="eos-col-basis">{item.basis}</td>
                    <td className="is-expense">{detailNum(item.amount)}</td>
                  </tr>
                ))}
                <tr className="sp-row-expense-total">
                  <th className="sp-col-item">{text('الإجمالي', 'Total')}</th>
                  <td className="eos-col-basis">{text('إجمالي الالتزامات والأقساط المستحقة', 'Total commitments & installments due')}</td>
                  <td className="is-expense">
                    {detailNum(projection.commitmentDetails.reduce((sum, item) => sum + item.amount, 0))}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <details className="eos-legal-details">
        <summary>
          {text(
            'الأساس القانوني وملاحظات الحساب (قانون العمل الكويتي رقم 6 لسنة 2010)',
            'Legal basis & calculation notes (Kuwait Labor Law No. 6 of 2010)'
          )}
        </summary>
        <p>
          {text(
            'التقدير استرشادي فقط ولا ينشئ أو يسدد أي حركة مالية. مكافأة العامل الشهري تُحسب وفق المواد 51–53 (15 يوماً عن كل سنة من أول 5 سنوات وشهر كامل عما بعدها بحد أقصى 18 شهراً، والأجر اليومي = الراتب ÷ 26). الاستقالة من عقد غير محدد المدة تستحق نصف المكافأة من 3 إلى أقل من 5 سنوات، وثلثيها من 5 إلى أقل من 10 سنوات، وكاملها من 10 سنوات فأكثر، مع مهلة إخطار 3 أشهر (المادة 44). الاستقالة قبل نهاية العقد محدد المدة تخضع للمادة 47. رصيد الإجازات تقديري بواقع 30 يوماً سنوياً بعد إتمام 6 أشهر خدمة (المادة 70). راجع عقدك وإدارة الموارد البشرية قبل الاعتماد النهائي.',
            'Estimate only: no financial transactions are created or settled. Monthly-worker indemnity follows Articles 51–53 (15 days/yr for the first 5 years and 1 month/yr thereafter, capped at 18 months; daily wage = monthly wage / 26). Resignation from an unlimited contract earns 50% (3–5 yrs), 2/3 (5–10 yrs), or 100% (10+ yrs), subject to 3 months notice (Art. 44). Early resignation from a fixed-term contract falls under Art. 47. Annual leave accrues at 30 days/yr after 6 months of service (Art. 70). Confirm final figures with HR and your contract.'
          )}
        </p>
      </details>
    </div>
  );
}
