import { describe, it, expect } from 'vitest';
import {
  addDaysToIsoDate,
  computeEmploymentEntitlements,
  computeEmploymentProjection,
  computeNextResignationMilestone,
  createDefaultEmploymentProfile,
  dateDaysBetween,
  EMPLOYMENT_PROFILE_STORAGE_KEY,
  formatServiceDurationParts,
  isValidIsoDate,
  roundKwd,
  type EmploymentProfile,
} from './employment';
import type { FinanceRecord } from './finance-selectors';

function makeProfile(overrides: Partial<EmploymentProfile> = {}): EmploymentProfile {
  return {
    ...createDefaultEmploymentProfile('2026-11-24', 1300),
    serviceStartDate: '2021-11-24',
    targetEndDate: '2026-11-24',
    monthlyWage: '1300',
    annualLeaveBalance: '20',
    leaveBalanceDate: '2026-11-24',
    vacationStart: '',
    vacationEnd: '',
    vacationDays: '0',
    noticeMonths: '3',
    noticeWorkedMonths: '3',
    ...overrides,
  };
}

describe('Kuwait Labor Law No. 6 of 2010 employment engine', () => {
  it('validates ISO calendar dates strictly including leap years', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
    expect(dateDaysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(dateDaysBetween('2026-02-01', '2026-01-01')).toBe(0);
    expect(addDaysToIsoDate('2026-01-30', 5)).toBe('2026-02-04');
    expect(EMPLOYMENT_PROFILE_STORAGE_KEY).toBe('aamaly-employment-decision-profile-v1');
  });

  it('applies Article 53 resignation tiers across 0, <3, 3..<5, 5..<10, and >=10 year boundaries', () => {
    // 1300 / 26 = 50 KWD/day; 15 days/yr = 750 KWD/yr for first 5 years
    const under3 = computeEmploymentEntitlements(
      makeProfile({ serviceStartDate: '2024-01-01', targetEndDate: '2026-11-24', separationType: 'resignation' }),
      '2026-11-24',
    );
    expect(under3.serviceYears).toBeLessThan(3);
    expect(under3.indemnityFactor).toBe(0);
    expect(under3.indemnity).toBe(0);

    const exact3to5 = computeEmploymentEntitlements(
      makeProfile({ serviceStartDate: '2022-11-24', targetEndDate: '2026-11-24', separationType: 'resignation' }),
      '2026-11-24',
    );
    expect(exact3to5.serviceYears).toBeGreaterThanOrEqual(3);
    expect(exact3to5.serviceYears).toBeLessThan(5);
    expect(exact3to5.indemnityFactor).toBe(0.5);
    expect(exact3to5.indemnity).toBeCloseTo(roundKwd(exact3to5.grossIndemnity * 0.5), 3);

    const tier5to10 = computeEmploymentEntitlements(
      makeProfile({ serviceStartDate: '2019-11-24', targetEndDate: '2026-11-24', separationType: 'resignation' }),
      '2026-11-24',
    );
    expect(tier5to10.serviceYears).toBeGreaterThanOrEqual(5);
    expect(tier5to10.serviceYears).toBeLessThan(10);
    expect(tier5to10.indemnityFactor).toBeCloseTo(2 / 3, 6);
    expect(tier5to10.indemnity).toBeCloseTo(roundKwd(tier5to10.grossIndemnity * (2 / 3)), 3);

    const tenPlus = computeEmploymentEntitlements(
      makeProfile({ serviceStartDate: '2016-01-01', targetEndDate: '2026-11-24', separationType: 'resignation' }),
      '2026-11-24',
    );
    expect(tenPlus.serviceYears).toBeGreaterThanOrEqual(10);
    expect(tenPlus.indemnityFactor).toBe(1);
    expect(tenPlus.indemnity).toBe(tenPlus.grossIndemnity);
  });

  it('caps gross indemnity at 18 months remuneration under Article 51', () => {
    const longService = computeEmploymentEntitlements(
      makeProfile({
        serviceStartDate: '2000-01-01',
        targetEndDate: '2026-01-01',
        separationType: 'employer_termination',
        monthlyWage: '1000',
      }),
      '2026-01-01',
    );
    expect(longService.capApplied).toBe(true);
    expect(longService.grossIndemnity).toBe(18000);
    expect(longService.indemnity).toBe(18000);
  });

  it('grants full indemnity on employer termination or fixed-term expiry, and flags Article 47 review on fixed-term resignation', () => {
    const expiry = computeEmploymentEntitlements(
      makeProfile({
        contractType: 'fixed',
        separationType: 'contract_expiry',
        serviceStartDate: '2024-11-24',
        targetEndDate: '2026-11-24',
      }),
      '2026-11-24',
    );
    expect(expiry.indemnityFactor).toBe(1);
    expect(expiry.indemnityReviewRequired).toBe(false);
    expect(expiry.indemnity).toBeGreaterThan(0);

    const earlyResignation = computeEmploymentEntitlements(
      makeProfile({
        contractType: 'fixed',
        separationType: 'resignation',
        serviceStartDate: '2024-11-24',
        targetEndDate: '2026-11-24',
      }),
      '2026-11-24',
    );
    expect(earlyResignation.indemnityReviewRequired).toBe(true);
    expect(earlyResignation.indemnityFactor).toBe(0);
    expect(earlyResignation.indemnity).toBe(0);
    expect(earlyResignation.validationWarnings.some(w => w.code === 'fixed_term_early_resignation')).toBe(true);
  });

  it('computes Article 44 unworked notice shortfall deduction and supports Arabic-Indic numerals', () => {
    const result = computeEmploymentEntitlements(
      makeProfile({
        serviceStartDate: '2016-01-01',
        targetEndDate: '2026-11-24',
        monthlyWage: '١٣٠٠',
        separationType: 'resignation',
        contractType: 'unlimited',
        noticeMonths: '٣',
        noticeWorkedMonths: '١',
      }),
      '2026-11-24',
    );
    expect(result.wage).toBe(1300);
    expect(result.noticeShortfallMonths).toBe(2);
    expect(result.noticeDeduction).toBe(2600);
    expect(result.netIndemnity).toBeCloseTo(roundKwd(result.indemnity - 2600), 3);
  });

  it('computes Article 70 annual leave accrual, deduction, encashment, and under-6-month eligibility warning', () => {
    const leaveRes = computeEmploymentEntitlements(
      makeProfile({
        monthlyWage: '1300', // dailyWage = 50 KWD
        annualLeaveBalance: '20',
        leaveBalanceDate: '2026-11-24',
        vacationStart: '2026-11-24',
        vacationEnd: '2026-12-04',
        vacationDays: '5',
        targetEndDate: '2026-11-24',
      }),
      '2026-11-24',
    );
    expect(leaveRes.leaveDaysUsed).toBe(5);
    expect(leaveRes.projectedLeaveDays).toBeCloseTo(15, 3);
    expect(leaveRes.leaveEncashment).toBe(750);

    const underSixMonths = computeEmploymentEntitlements(
      makeProfile({
        serviceStartDate: '2026-09-01',
        targetEndDate: '2026-11-24',
      }),
      '2026-11-24',
    );
    expect(underSixMonths.validationWarnings.some(w => w.code === 'leave_eligibility_under_6_months')).toBe(true);
  });

  it('emits structured validation warnings for reversed dates and negative inputs', () => {
    const invalid = computeEmploymentEntitlements(
      makeProfile({
        serviceStartDate: '2027-01-01',
        targetEndDate: '2026-11-24',
        vacationStart: '2026-12-10',
        vacationEnd: '2026-12-01',
        annualLeaveBalance: '-5',
        vacationDays: '-2',
        noticeMonths: '3',
        noticeWorkedMonths: '4',
      }),
      '2026-11-24',
    );
    const codes = invalid.validationWarnings.map(w => w.code);
    expect(codes).toContain('service_after_end');
    expect(codes).toContain('vacation_end_before_start');
    expect(codes).toContain('negative_leave_balance');
    expect(codes).toContain('negative_vacation_days');
    expect(codes).toContain('notice_worked_exceeds_required');
  });

  it('projects monthly cash flows with salaryDay and excludes empty vacationStart leave salary', () => {
    const profile = makeProfile({
      monthlyWage: '1300',
      serviceStartDate: '2021-01-01',
      targetEndDate: '2026-12-31',
      vacationStart: '',
    });
    const entitlements = computeEmploymentEntitlements(profile, '2026-11-24');
    const workspace: Record<string, FinanceRecord[]> = {
      salary: [
        { id: 's1', title: 'Salary', plannerType: 'income', recurrence: 'monthly', amount: '1300', currency: 'KWD', date: '2026-01-25', startDate: '2026-01-25' },
      ],
      commitments: [
        { id: 'c1', title: 'Rent', plannerType: 'commitment', recurrence: 'monthly', amount: '350', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01' },
      ],
      money: [
        { id: 'e1', title: 'Pending bill', kind: 'expense', status: 'pending', amount: '50', currency: 'KWD', date: '2026-12-10' },
      ],
      installments: [],
    };
    const proj = computeEmploymentProjection({
      all: workspace,
      profile,
      entitlements,
      todayIso: '2026-11-24',
      salaryDay: 25,
      horizonMonths: 3,
    });
    // Empty vacationStart must NOT report leaveMonthSalary
    expect(proj.leaveMonth).toBe('');
    expect(proj.leaveMonthSalary).toBe(0);
    // Pending bill on 2026-12-10 (day <= 25) lands in salary month 2026-11
    const nov = proj.months.find(m => m.month === '2026-11')!;
    expect(nov.obligations.KWD).toBeCloseTo(400, 3);
    // Target end month 2026-12 includes estimated settlement
    const dec = proj.months.find(m => m.month === '2026-12')!;
    expect(dec.income.KWD).toBeCloseTo(1300 + entitlements.totalEstimatedSettlement, 3);
  });

  it('formats calendar service duration parts accurately and computes next Article 53 resignation milestone', () => {
    expect(formatServiceDurationParts('2021-01-15', '2026-04-20')).toEqual({ years: 5, months: 3, days: 5 });
    expect(formatServiceDurationParts('2026-05-01', '2026-04-01')).toEqual({ years: 0, months: 0, days: 0 });

    const profile = makeProfile({
      serviceStartDate: '2022-01-01',
      targetEndDate: '2026-06-01',
      contractType: 'unlimited',
      separationType: 'resignation',
      monthlyWage: '1300',
    });
    const entitlements = computeEmploymentEntitlements(profile, '2026-06-01');
    const milestone = computeNextResignationMilestone(profile, entitlements, '2026-06-01');
    expect(milestone).not.toBeNull();
    expect(milestone!.targetYears).toBe(5);
    expect(milestone!.milestoneDate).toBe('2027-01-01');
    expect(milestone!.additionalIndemnity).toBeGreaterThan(0);

    // No milestone when employer terminates (already 100%)
    const employerProfile = makeProfile({ ...profile, separationType: 'employer_termination' });
    const employerEnt = computeEmploymentEntitlements(employerProfile, '2026-06-01');
    expect(computeNextResignationMilestone(employerProfile, employerEnt, '2026-06-01')).toBeNull();
  });
});
