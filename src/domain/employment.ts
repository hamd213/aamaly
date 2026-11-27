import { parseFlexibleNumber } from './money';
import {
  computeInstallmentOwnerAmounts,
  getUpcomingPropertyCharges,
  isCardFeeRecord,
  isZeroDebtCardRepaymentPlanRow,
  readCreditCardStore,
  resolveInstallmentOwnerShare,
  salaryMonthForDueDate,
  sumMoneyValues,
  type CreditCardStore,
  type FinanceRecord,
} from './finance-selectors';

export type ContractType = 'unlimited' | 'fixed';
export type SeparationType = 'resignation' | 'employer_termination' | 'contract_expiry';

export interface EmploymentLeaveEntry {
  id: string;
  startDate: string;
  endDate: string;
  days: string;
  type: 'annual' | 'official';
  reason?: string;
  notes?: string;
}
export interface KuwaitOfficialHoliday {
  date: string;
  name: string;
  provisional?: boolean;
}
export const KUWAIT_OFFICIAL_HOLIDAYS: KuwaitOfficialHoliday[] = [
  { date: '2026-01-01', name: 'رأس السنة الميلادية' },
  { date: '2026-01-16', name: 'الإسراء والمعراج' },
  { date: '2026-02-25', name: 'العيد الوطني' },
  { date: '2026-02-26', name: 'عيد التحرير' },
  { date: '2026-03-20', name: 'عيد الفطر' },
  { date: '2026-03-21', name: 'عطلة عيد الفطر' },
  { date: '2026-03-22', name: 'عطلة عيد الفطر' },
  { date: '2026-05-26', name: 'وقفة عرفة' },
  { date: '2026-05-27', name: 'عيد الأضحى' },
  { date: '2026-05-28', name: 'عطلة عيد الأضحى' },
  { date: '2026-05-29', name: 'عطلة عيد الأضحى' },
  { date: '2026-06-16', name: 'رأس السنة الهجرية' },
  { date: '2026-08-27', name: 'المولد النبوي' },
  { date: '2027-01-01', name: 'رأس السنة الميلادية' },
  { date: '2027-01-06', name: 'الإسراء والمعراج', provisional: true },
  { date: '2027-02-25', name: 'العيد الوطني' },
  { date: '2027-02-26', name: 'عيد التحرير' },
  { date: '2027-03-10', name: 'عيد الفطر', provisional: true },
  { date: '2027-03-11', name: 'عطلة عيد الفطر', provisional: true },
  { date: '2027-03-12', name: 'عطلة عيد الفطر', provisional: true },
  { date: '2027-05-16', name: 'وقفة عرفة', provisional: true },
  { date: '2027-05-17', name: 'عيد الأضحى', provisional: true },
  { date: '2027-05-18', name: 'عطلة عيد الأضحى', provisional: true },
  { date: '2027-05-19', name: 'عطلة عيد الأضحى', provisional: true },
  { date: '2027-06-06', name: 'رأس السنة الهجرية', provisional: true },
  { date: '2027-08-15', name: 'المولد النبوي', provisional: true },
  { date: '2027-12-26', name: 'الإسراء والمعراج', provisional: true },
];

export interface EmploymentProfile {
  vacations?: EmploymentLeaveEntry[];
  officialHolidayDates?: string[];
  serviceStartDate: string;
  contractType: ContractType;
  separationType: SeparationType;
  monthlyWage: string;
  basicSalary: string;
  fixedAllowances: string;
  annualLeaveBalance: string;
  leaveBalanceDate: string;
  vacationStart: string;
  vacationEnd: string;
  vacationDays: string;
  noticeMonths: string;
  noticeWorkedMonths: string;
  targetEndDate: string;
  updatedAt?: string;
}

export interface EmploymentValidationWarning {
  code:
    | 'invalid_wage'
    | 'negative_leave_balance'
    | 'negative_vacation_days'
    | 'service_after_end'
    | 'vacation_end_before_start'
    | 'end_before_leave_balance_date'
    | 'notice_worked_exceeds_required'
    | 'fixed_term_early_resignation'
    | 'leave_eligibility_under_6_months'
    | 'missing_basic_salary_for_leave';
  ar: string;
  en: string;
}

export interface EmploymentEntitlementSummary {
  wage: number;
  dailyWage: number;
  dailyLeaveWage: number;
  serviceStartDate: string;
  employmentEndDate: string;
  serviceDays: number;
  serviceYears: number;
  first5Years: number;
  remainingYears: number;
  grossIndemnityRaw: number;
  grossIndemnity: number;
  capApplied: boolean;
  indemnityReviewRequired: boolean;
  indemnityFactor: number;
  indemnity: number;
  noticeRequiredMonths: number;
  noticeWorkedMonths: number;
  noticeShortfallMonths: number;
  noticeDeduction: number;
  netIndemnity: number;
  leaveBalanceAtRef: number;
  accruedSinceRef: number;
  leaveDaysUsed: number;
  projectedLeaveDays: number;
  leaveEncashment: number;
  totalEstimatedSettlement: number;
  validationWarnings: EmploymentValidationWarning[];
}

export interface EmploymentProjectionMonth {
  month: string;
  income: Record<string, number>;
  obligations: Record<string, number>;
  net: Record<string, number>;
}

export interface EmploymentProjection {
  leaveMonth: string;
  leaveMonthSalary: number;
  vacationDays: number;
  months: EmploymentProjectionMonth[];
  totals: {
    income: Record<string, number>;
    obligations: Record<string, number>;
  };
}

export const EMPLOYMENT_PROFILE_STORAGE_KEY = 'aamaly-employment-decision-profile-v1';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value?: string): boolean {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function roundKwd(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function dateDaysBetween(start: string, end: string): number {
  if (!isValidIsoDate(start) || !isValidIsoDate(end)) return 0;
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.round((endUtc - startUtc) / 86_400_000));
}

export interface EmploymentLeaveBreakdown {
  id: string;
  type: 'annual' | 'official';
  totalCalendarDays: number;
  fridaysExcluded: number;
  officialHolidays: number;
  annualLeaveDays: number;
  paidDays: number;
  officialHolidayNames: string[];
}
export function computeEmploymentLeaveBreakdown(
  vacations: EmploymentLeaveEntry[],
  officialHolidayDates: string[] = KUWAIT_OFFICIAL_HOLIDAYS.map(item => item.date),
): EmploymentLeaveBreakdown[] {
  const holidaySet = new Set(officialHolidayDates.filter(isValidIsoDate));
  const explicitOfficialDates = new Set<string>();
  vacations.filter(item => item.type === 'official' && isValidIsoDate(item.startDate) && isValidIsoDate(item.endDate) && item.endDate >= item.startDate)
    .forEach(item => {
      const days = dateDaysBetween(item.startDate, item.endDate) + 1;
      for (let offset = 0; offset < days; offset++) explicitOfficialDates.add(addDaysToIsoDate(item.startDate, offset));
    });
  const countedAnnualDays = new Set<string>();
  return vacations.map(item => {
    if (!isValidIsoDate(item.startDate) || !isValidIsoDate(item.endDate) || item.endDate < item.startDate) {
      return { id: item.id, type: item.type, totalCalendarDays: 0, fridaysExcluded: 0, officialHolidays: 0, annualLeaveDays: 0, paidDays: 0, officialHolidayNames: [] };
    }
    const totalCalendarDays = dateDaysBetween(item.startDate, item.endDate) + 1;
    let fridaysExcluded = 0;
    let officialHolidays = 0;
    let annualLeaveDays = 0;
    let paidDays = 0;
    const officialHolidayNames: string[] = [];
    for (let offset = 0; offset < totalCalendarDays; offset++) {
      const date = addDaysToIsoDate(item.startDate, offset);
      const friday = new Date(date + 'T12:00:00Z').getUTCDay() === 5;
      const official = holidaySet.has(date) || explicitOfficialDates.has(date);
      if (friday) fridaysExcluded++;
      if (official) {
        officialHolidays++;
        const holidayEntry = KUWAIT_OFFICIAL_HOLIDAYS.find(holiday => holiday.date === date);
        const holidayName = holidayEntry ? holidayEntry.name + (holidayEntry.provisional ? ' (تقديري)' : '') : 'عطلة رسمية مدفوعة';
        if (!officialHolidayNames.includes(holidayName)) officialHolidayNames.push(holidayName);
      }
      if (item.type === 'annual' && !friday && !official && !countedAnnualDays.has(date)) {
        countedAnnualDays.add(date);
        annualLeaveDays++;
      }
      if (!friday || official || item.type === 'official') paidDays++;
    }
    if (item.type === 'official') officialHolidays = totalCalendarDays;
    return { id: item.id, type: item.type, totalCalendarDays, fridaysExcluded, officialHolidays, annualLeaveDays, paidDays, officialHolidayNames };
  });
}
export function countEmploymentAnnualLeaveDays(
  startDate: string,
  endDate: string,
  officialHolidayDates: string[] = KUWAIT_OFFICIAL_HOLIDAYS.map(item => item.date),
): number {
  return computeEmploymentLeaveBreakdown([{ id: 'count', startDate, endDate, days: '0', type: 'annual' }], officialHolidayDates)[0]?.annualLeaveDays || 0;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  return [
    dt.getUTCFullYear(),
    String(dt.getUTCMonth() + 1).padStart(2, '0'),
    String(dt.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

export interface ServiceDurationParts {
  years: number;
  months: number;
  days: number;
}

export function formatServiceDurationParts(startIso: string, endIso: string): ServiceDurationParts {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso) || endIso < startIso) {
    return { years: 0, months: 0, days: 0 };
  }
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  let years = ey - sy;
  let months = em - sm;
  let days = ed - sd;
  if (days < 0) {
    const prevMonthLastDay = new Date(Date.UTC(ey, em - 1, 0)).getUTCDate();
    days += prevMonthLastDay;
    months -= 1;
  }
  if (months < 0) {
    months += 12;
    years -= 1;
  }
  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
  };
}

export interface ResignationMilestoneHint {
  targetYears: 3 | 5 | 10;
  targetFactor: number;
  milestoneDate: string;
  daysRemaining: number;
  projectedIndemnity: number;
  additionalIndemnity: number;
}

/**
 * For an unlimited contract with employee resignation below 10 years of service,
 * computes the next Kuwait Labor Law Art. 53 tier (3yr = 50%, 5yr = 2/3, 10yr = 100%)
 * and how much additional indemnity is unlocked by waiting until that date.
 */
export function computeNextResignationMilestone(
  profile: EmploymentProfile,
  entitlements: EmploymentEntitlementSummary,
  todayIso: string,
): ResignationMilestoneHint | null {
  if (
    profile.contractType !== 'unlimited' ||
    profile.separationType !== 'resignation' ||
    entitlements.wage <= 0 ||
    !isValidIsoDate(entitlements.serviceStartDate)
  ) {
    return null;
  }

  let targetYears: 3 | 5 | 10 | null = null;
  let targetFactor = 1;
  if (entitlements.serviceYears < 3) {
    targetYears = 3;
    targetFactor = 0.5;
  } else if (entitlements.serviceYears < 5) {
    targetYears = 5;
    targetFactor = 2 / 3;
  } else if (entitlements.serviceYears < 10) {
    targetYears = 10;
    targetFactor = 1;
  } else {
    return null;
  }

  const [sy, sm, sd] = entitlements.serviceStartDate.split('-').map(Number);
  const targetYear = sy + targetYears;
  const maxDayInTargetMonth = new Date(Date.UTC(targetYear, sm, 0)).getUTCDate();
  const clampedDay = Math.min(sd, maxDayInTargetMonth);
  const milestoneDate = `${targetYear}-${String(sm).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  const daysRemaining = dateDaysBetween(entitlements.employmentEndDate, milestoneDate);
  if (daysRemaining <= 0) return null;

  const atMilestone = computeEmploymentEntitlements(
    { ...profile, targetEndDate: milestoneDate },
    todayIso,
  );
  const additionalIndemnity = roundKwd(Math.max(0, atMilestone.indemnity - entitlements.indemnity));

  return {
    targetYears,
    targetFactor,
    milestoneDate,
    daysRemaining,
    projectedIndemnity: atMilestone.indemnity,
    additionalIndemnity,
  };
}

export function createDefaultEmploymentProfile(
  todayIso: string,
  detectedMonthlySalary: number,
): EmploymentProfile {
  return {
    serviceStartDate: '2021-01-01',
    contractType: 'unlimited',
    separationType: 'resignation',
    monthlyWage: detectedMonthlySalary ? String(detectedMonthlySalary) : '1290',
    basicSalary: '',
    fixedAllowances: '',
    annualLeaveBalance: '30',
    leaveBalanceDate: todayIso,
    vacationStart: '',
    vacationEnd: '',
    vacationDays: '0',
    noticeMonths: '3',
    noticeWorkedMonths: '3',
    targetEndDate: todayIso,
  };
}

/**
 * Kuwait Private Sector Labor Law No. 6 of 2010:
 * - Art. 51 (monthly-paid worker): 15 days' wage per year for first 5 years + 1 full month's wage per year thereafter,
 *   capped at 1.5 years (18 months) total remuneration. Daily wage = monthlyWage / 26.
 * - Art. 53 (resignation on unlimited contract):
 *     < 3 years: 0
 *     3 to < 5 years: 1/2
 *     5 to < 10 years: 2/3
 *     >= 10 years: 1 (full)
 * - Art. 44 (notice period): 3 months for monthly-paid workers on unlimited contracts; unworked notice may be offset.
 * - Art. 70 (annual leave): 30 days per year, eligible after 6 months of continuous service, encashed at dailyWage = monthlyWage / 26.
 */
export function computeEmploymentEntitlements(
  profile: EmploymentProfile,
  todayIso: string,
): EmploymentEntitlementSummary {
  const warnings: EmploymentValidationWarning[] = [];

  const basic = parseFlexibleNumber(profile.basicSalary || 0);
  const allowances = parseFlexibleNumber(profile.fixedAllowances || 0);
  const explicitWage = parseFlexibleNumber(profile.monthlyWage || 0);
  const rawWage = explicitWage > 0 ? explicitWage : sumMoneyValues([basic, allowances]);
  const wage = Number.isFinite(rawWage) && rawWage > 0 ? roundKwd(rawWage) : 0;
  if (rawWage <= 0 || !Number.isFinite(rawWage)) {
    warnings.push({
      code: 'invalid_wage',
      ar: 'أدخل الأجر الشهري الشامل بقيمة أكبر من صفر لحساب المستحقات.',
      en: 'Enter a positive monthly remuneration to calculate entitlements.',
    });
  }

  const dailyWage = wage / 26;
  // Leave pay and leave encashment use basic salary only; allowances remain separate.
  const basicSalary = Math.max(0, parseFlexibleNumber(profile.basicSalary || 0));
  const dailyLeaveWage = basicSalary / 26;
  const employmentEndDate = isValidIsoDate(profile.targetEndDate) ? profile.targetEndDate : todayIso;
  const serviceStartDate = isValidIsoDate(profile.serviceStartDate) ? profile.serviceStartDate : '';

  if (serviceStartDate && employmentEndDate && serviceStartDate > employmentEndDate) {
    warnings.push({
      code: 'service_after_end',
      ar: 'تاريخ بداية الخدمة بعد تاريخ نهاية الخدمة المستهدف. راجع التواريخ.',
      en: 'Service start date is after the target end date. Check your dates.',
    });
  }

  if (
    isValidIsoDate(profile.vacationStart) &&
    isValidIsoDate(profile.vacationEnd) &&
    profile.vacationEnd < profile.vacationStart
  ) {
    warnings.push({
      code: 'vacation_end_before_start',
      ar: 'تاريخ نهاية الإجازة قبل تاريخ بدايتها.',
      en: 'Leave end date is earlier than the leave start date.',
    });
  }

  for (const leave of profile.vacations || []) {
    if (isValidIsoDate(leave.startDate) && isValidIsoDate(leave.endDate) && leave.endDate < leave.startDate) {
      warnings.push({
        code: 'vacation_end_before_start',
        ar: 'تاريخ نهاية إحدى الإجازات قبل تاريخ بدايتها.',
        en: 'One leave record ends before its start date.',
      });
      break;
    }
  }

  if (
    isValidIsoDate(profile.leaveBalanceDate) &&
    employmentEndDate &&
    employmentEndDate < profile.leaveBalanceDate
  ) {
    warnings.push({
      code: 'end_before_leave_balance_date',
      ar: 'تاريخ نهاية الخدمة أقدم من تاريخ رصيد الإجازات المسجّل.',
      en: 'Target end date is earlier than the leave balance reference date.',
    });
  }

  const serviceDays = serviceStartDate ? dateDaysBetween(serviceStartDate, employmentEndDate) : 0;
  const serviceYears = serviceDays / 365.25;
  const first5Years = Math.min(5, serviceYears);
  const remainingYears = Math.max(0, serviceYears - 5);

  const grossIndemnityRaw = roundKwd(first5Years * 15 * dailyWage + remainingYears * wage);
  const indemnityCap = roundKwd(18 * wage);
  const capApplied = wage > 0 && grossIndemnityRaw > indemnityCap;
  const grossIndemnity = capApplied ? indemnityCap : grossIndemnityRaw;

  let indemnityFactor = 1;
  let indemnityReviewRequired = false;
  if (profile.separationType === 'resignation' && profile.contractType === 'unlimited') {
    if (serviceYears < 3) indemnityFactor = 0;
    else if (serviceYears < 5) indemnityFactor = 0.5;
    else if (serviceYears < 10) indemnityFactor = 2 / 3;
    else indemnityFactor = 1;
  } else if (profile.separationType === 'resignation' && profile.contractType === 'fixed') {
    indemnityFactor = 0;
    indemnityReviewRequired = true;
    warnings.push({
      code: 'fixed_term_early_resignation',
      ar: 'الاستقالة قبل انتهاء العقد محدد المدة تخضع للمادة 47 وقد يترتب عليها تعويض للطرف الآخر.',
      en: 'Resigning before a fixed-term contract expires is governed by Article 47 and may carry compensation obligations.',
    });
  }

  const indemnity = roundKwd(grossIndemnity * indemnityFactor);

  const noticeRequiredRaw = parseFlexibleNumber(profile.noticeMonths || 0);
  const noticeWorkedRaw = parseFlexibleNumber(profile.noticeWorkedMonths || 0);
  const noticeRequiredMonths = Math.max(0, Number.isFinite(noticeRequiredRaw) ? noticeRequiredRaw : 0);
  const noticeWorkedMonths = Math.max(0, Number.isFinite(noticeWorkedRaw) ? noticeWorkedRaw : 0);

  if (noticeWorkedMonths > noticeRequiredMonths && noticeRequiredMonths > 0) {
    warnings.push({
      code: 'notice_worked_exceeds_required',
      ar: 'أشهر الإشعار الفعلية تتجاوز فترة الإشعار المطلوبة؛ تم احتساب الخصم بصفر.',
      en: 'Worked notice months exceed the required notice period; notice deduction is set to zero.',
    });
  }

  const noticeShortfallMonths =
    profile.contractType === 'unlimited' && profile.separationType === 'resignation'
      ? Math.max(0, noticeRequiredMonths - noticeWorkedMonths)
      : 0;
  const noticeDeduction = roundKwd(noticeShortfallMonths * wage);
  const netIndemnity = roundKwd(Math.max(0, sumMoneyValues([indemnity, -noticeDeduction])));

  const rawLeaveBalance = parseFlexibleNumber(profile.annualLeaveBalance || 0);
  if (rawLeaveBalance < 0) {
    warnings.push({
      code: 'negative_leave_balance',
      ar: 'رصيد الإجازات السنوية لا يمكن أن يكون سالباً.',
      en: 'Annual leave balance cannot be negative.',
    });
  }
  const leaveBalanceAtRef = Math.max(0, Number.isFinite(rawLeaveBalance) ? rawLeaveBalance : 0);

  const leaveEntries = Array.isArray(profile.vacations) ? profile.vacations : [];
  const legacyVacationDays = parseFlexibleNumber(profile.vacationDays || 0);
  const rawVacationDays = leaveEntries.length
    ? leaveEntries.filter(item => item.type === 'annual').reduce((sum, item) => sum + Math.max(0, parseFlexibleNumber(item.days || 0)), 0)
    : legacyVacationDays;
  if (rawVacationDays < 0) {
    warnings.push({
      code: 'negative_vacation_days',
      ar: 'أيام الإجازة المخططة لا يمكن أن تكون سالبة.',
      en: 'Planned leave days cannot be negative.',
    });
  }
  const plannedVacationDays = Math.max(0, Number.isFinite(rawVacationDays) ? rawVacationDays : 0);

  const daysSinceRef = isValidIsoDate(profile.leaveBalanceDate)
    ? dateDaysBetween(profile.leaveBalanceDate, employmentEndDate)
    : 0;
  const accruedSinceRef = (daysSinceRef / 365.25) * 30;

  const officialHolidayDates = profile.officialHolidayDates?.length
    ? profile.officialHolidayDates
    : KUWAIT_OFFICIAL_HOLIDAYS.map(item => item.date);
  const leaveEntriesForWindow = leaveEntries.map(item => ({
    ...item,
    startDate: isValidIsoDate(profile.leaveBalanceDate) && item.startDate < profile.leaveBalanceDate ? profile.leaveBalanceDate : item.startDate,
    endDate: isValidIsoDate(item.endDate) && item.endDate > employmentEndDate ? employmentEndDate : item.endDate,
  }));
  const leaveBreakdown = computeEmploymentLeaveBreakdown(leaveEntriesForWindow, officialHolidayDates);
  if ((leaveBalanceAtRef > 0 || leaveEntries.some(item => item.type === 'annual')) && basicSalary <= 0) {
    warnings.push({
      code: 'missing_basic_salary_for_leave',
      ar: 'أدخل الراتب الأساسي بشكل مستقل لحساب مستحقات الإجازة؛ لن تُستخدم البدلات ضمن أساس الحساب.',
      en: 'Enter basic salary separately to calculate leave entitlement; allowances are not used as the leave-pay basis.',
    });
  }
  const leaveDaysUsed = leaveEntries.length
    ? leaveEntries.reduce((sum, item, index) => {
        const windowEntry = leaveEntriesForWindow[index];
        if (item.type !== 'annual' || !isValidIsoDate(windowEntry.startDate) || !isValidIsoDate(windowEntry.endDate) || windowEntry.endDate < windowEntry.startDate) return sum;
        if (item.startDate > employmentEndDate || (isValidIsoDate(profile.leaveBalanceDate) && item.endDate < profile.leaveBalanceDate)) return sum;
        const effectiveDays = leaveBreakdown[index]?.annualLeaveDays || 0;
        return sum + Math.min(Math.max(0, parseFlexibleNumber(item.days || 0)), effectiveDays);
      }, 0)
    : (() => {
        const hasValidVacationStart = isValidIsoDate(profile.vacationStart);
        const leaveFallsInWindow = hasValidVacationStart &&
          profile.vacationStart <= employmentEndDate &&
          (!isValidIsoDate(profile.leaveBalanceDate) || profile.vacationStart >= profile.leaveBalanceDate);
        return leaveFallsInWindow ? plannedVacationDays : 0;
      })();
  const projectedLeaveDays = Math.max(0, leaveBalanceAtRef + accruedSinceRef - leaveDaysUsed);

  if (serviceStartDate && serviceDays > 0 && serviceDays < 180) {
    warnings.push({
      code: 'leave_eligibility_under_6_months',
      ar: 'وفق المادة 70 لا يستحق العامل إجازته السنوية الأولى إلا بعد إتمام 6 أشهر من الخدمة.',
      en: 'Under Article 70, first-year annual leave eligibility starts after completing 6 months of service.',
    });
  }

  const leaveEncashment = roundKwd(projectedLeaveDays * dailyLeaveWage);
  const totalEstimatedSettlement = roundKwd(sumMoneyValues([netIndemnity, leaveEncashment]));

  return {
    wage,
    dailyWage,
    dailyLeaveWage,
    serviceStartDate,
    employmentEndDate,
    serviceDays,
    serviceYears,
    first5Years,
    remainingYears,
    grossIndemnityRaw,
    grossIndemnity,
    capApplied,
    indemnityReviewRequired,
    indemnityFactor,
    indemnity,
    noticeRequiredMonths,
    noticeWorkedMonths,
    noticeShortfallMonths,
    noticeDeduction,
    netIndemnity,
    leaveBalanceAtRef,
    accruedSinceRef,
    leaveDaysUsed,
    projectedLeaveDays,
    leaveEncashment,
    totalEstimatedSettlement,
    validationWarnings: warnings,
  };
}

export function computeEmploymentProjection(params: {
  all: Record<string, FinanceRecord[]>;
  profile: EmploymentProfile;
  entitlements: EmploymentEntitlementSummary;
  todayIso: string;
  salaryDay: number;
  horizonMonths?: number;
  cardStore?: CreditCardStore;
}): EmploymentProjection {
  const { all, profile, entitlements, todayIso, salaryDay, horizonMonths = 4, cardStore } = params;
  const startMonth = todayIso.slice(0, 7);
  const [startYear, startMo] = startMonth.split('-').map(Number);

  const months = Array.from({ length: horizonMonths }, (_, offset) => {
    const dt = new Date(startYear, startMo - 1 + offset, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  });

  const addCurrency = (bucket: Record<string, number>, currency: string, amount: number) => {
    if (!Number.isFinite(amount) || Math.abs(amount) < 0.0005) return;
    bucket[currency] = sumMoneyValues([bucket[currency] ?? 0, amount]);
  };

  const endMonth = entitlements.employmentEndDate.slice(0, 7);
  const primaryVacation = (profile.vacations || []).find(item =>
    item.type === 'annual' && isValidIsoDate(item.startDate) && isValidIsoDate(item.endDate) && item.endDate >= item.startDate
  );
  const leaveMonth = primaryVacation
    ? primaryVacation.startDate.slice(0, 7)
    : (isValidIsoDate(profile.vacationStart) ? profile.vacationStart.slice(0, 7) : '');
  const vacationDays = Math.max(0, parseFlexibleNumber(primaryVacation?.days || profile.vacationDays || 0));
  const leaveMonthSalary = leaveMonth && leaveMonth <= endMonth ? entitlements.wage : 0;
  const plannedLeavePay = primaryVacation && leaveMonth && leaveMonth <= endMonth
    ? roundKwd(vacationDays * entitlements.dailyLeaveWage)
    : 0;

  const recurringIncome = (all.salary ?? []).filter(
    row => !row.isDemo && row.plannerType === 'income',
  );
  const resolvedCardStore = cardStore ?? readCreditCardStore();
  const isExcludedZeroDebtPlan = (row: FinanceRecord) =>
    isZeroDebtCardRepaymentPlanRow(row, resolvedCardStore);
  const recurringCommitments = [
    ...(all.salary ?? []).filter(
      row => !row.isDemo && row.plannerType === 'commitment' && !isExcludedZeroDebtPlan(row),
    ),
    ...(all.commitments ?? []).filter(
      row => !row.isDemo && !isExcludedZeroDebtPlan(row),
    ),
  ];
  const activeAssets = (all.wealth ?? []).filter(row => !row.isDemo && row.status !== 'disposed');
  const propertyCharges = getUpcomingPropertyCharges(all.installments ?? []);
  const pendingExpenses = (all.money ?? []).filter(
    row =>
      !row.isDemo &&
      row.kind === 'expense' &&
      row.status === 'pending' &&
      !row.sourceSalaryId &&
      !row.sourceInstallmentId &&
      !row.sourceDownPaymentId &&
      !row.sourcePropertyChargeId &&
      !row.sourceCardMoveId,
  );

  const monthRows: EmploymentProjectionMonth[] = months.map(month => {
    const income: Record<string, number> = {};
    const obligations: Record<string, number> = {};

    if (!endMonth || month <= endMonth) {
      if (recurringIncome.length) {
        for (const row of recurringIncome) {
          const cur = row.currency || 'KWD';
          const amt = parseFlexibleNumber(row.amount || 0);
          const start = (row.startDate || row.date || '').slice(0, 7);
          const end = (row.endDate || '9999-12').slice(0, 7);
          if (row.recurrence === 'once') {
            if ((row.date || '').slice(0, 7) === month) addCurrency(income, cur, amt);
          } else if (month >= start && month <= end) {
            if (row.recurrence !== 'yearly' || start.slice(5, 7) === month.slice(5, 7)) {
              addCurrency(income, cur, amt);
            }
          }
        }
      } else if (entitlements.wage > 0) {
        addCurrency(income, 'KWD', entitlements.wage);
      }
    }

    if (leaveMonth && month === leaveMonth && plannedLeavePay > 0) {
      addCurrency(income, 'KWD', plannedLeavePay);
    }
    if (endMonth && month === endMonth) {
      addCurrency(income, 'KWD', entitlements.totalEstimatedSettlement);
    }

    const seen = new Set<string>();
    for (const row of recurringCommitments) {
      const cur = row.currency || 'KWD';
      const amt = parseFlexibleNumber(row.amount || 0);
      if (amt <= 0) continue;
      const key = `${row.title.trim().toLocaleLowerCase()}|${cur}|${amt.toFixed(3)}|${row.recurrence || 'once'}|${row.date || row.dueDay || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const start = (row.startDate || row.date || '').slice(0, 7);
      const end = (row.endDate || '9999-12').slice(0, 7);
      if ((row.recurrence || 'once') === 'once') {
        const dueMonth = isCardFeeRecord(row)
          ? (row.date || '').slice(0, 7)
          : salaryMonthForDueDate(row.date || '', salaryDay);
        if (row.status !== 'paid' && dueMonth === month) {
          addCurrency(obligations, cur, amt);
        }
      } else if (month >= start && month <= end) {
        if (row.recurrence !== 'yearly' || start.slice(5, 7) === month.slice(5, 7)) {
          addCurrency(obligations, cur, amt);
        }
      }
    }

    for (const row of all.installments ?? []) {
      if (row.isDemo || row.status === 'paid') continue;
      if (salaryMonthForDueDate(row.date || '', salaryDay) !== month) continue;
      const cur = row.currency || 'KWD';
      const { share: ownerShare } = resolveInstallmentOwnerShare(row, activeAssets);
      const { ownerRemaining } = computeInstallmentOwnerAmounts(row, ownerShare);
      if (ownerRemaining > 0) addCurrency(obligations, cur, ownerRemaining);
    }

    for (const charge of propertyCharges) {
      if (salaryMonthForDueDate(charge.date || '', salaryDay) === month) {
        const { share: ownerShare } = resolveInstallmentOwnerShare(charge, activeAssets);
        const ownerCharge = sumMoneyValues([parseFlexibleNumber(charge.amount || 0) * ownerShare]);
        if (ownerCharge > 0) addCurrency(obligations, charge.currency || 'KWD', ownerCharge);
      }
    }

    for (const expense of pendingExpenses) {
      if (salaryMonthForDueDate(expense.date || '', salaryDay) === month) {
        addCurrency(obligations, expense.currency || 'KWD', parseFlexibleNumber(expense.amount || 0));
      }
    }

    const currencies = new Set([...Object.keys(income), ...Object.keys(obligations)]);
    const net: Record<string, number> = {};
    for (const cur of currencies) {
      net[cur] = sumMoneyValues([income[cur] ?? 0, -(obligations[cur] ?? 0)]);
    }

    return { month, income, obligations, net };
  });

  const totals = monthRows.reduce(
    (acc, row) => {
      for (const [cur, val] of Object.entries(row.income)) addCurrency(acc.income, cur, val);
      for (const [cur, val] of Object.entries(row.obligations)) addCurrency(acc.obligations, cur, val);
      return acc;
    },
    { income: {} as Record<string, number>, obligations: {} as Record<string, number> },
  );

  return {
    leaveMonth,
    leaveMonthSalary,
    vacationDays,
    months: monthRows,
    totals,
  };
}
