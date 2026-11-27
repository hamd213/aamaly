import { describe, it, expect } from 'vitest';
import {
  addDaysToIsoDate,
  computeEmploymentEntitlements,
  computeEmploymentLeaveBreakdown,
  countEmploymentAnnualLeaveDays,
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
        basicSalary: '1300',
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

  it('calculates annual leave cash-out on basic salary only while retaining total remuneration for indemnity', () => {
    const result = computeEmploymentEntitlements(
      makeProfile({
        monthlyWage: '1300',
        basicSalary: '900',
        fixedAllowances: '400',
        annualLeaveBalance: '20',
        leaveBalanceDate: '2026-11-24',
        targetEndDate: '2026-11-24',
      }),
      '2026-11-24',
    );
    expect(result.wage).toBe(1300);
    expect(result.dailyWage).toBe(50);
    expect(result.dailyLeaveWage).toBeCloseTo(900 / 26, 6);
    expect(result.leaveEncashment).toBeCloseTo(20 * 900 / 26, 3);
  });

  it('supports multiple annual leave records, excludes Fridays, and keeps official holidays paid without deducting annual balance', () => {
    const result = computeEmploymentEntitlements(
      makeProfile({
        annualLeaveBalance: '20',
        leaveBalanceDate: '2026-11-01',
        targetEndDate: '2026-12-31',
        vacations: [
          { id: 'annual-1', type: 'annual', startDate: '2026-11-05', endDate: '2026-11-08', days: '3' },
          { id: 'official-1', type: 'official', startDate: '2026-11-25', endDate: '2026-11-26', days: '2' },
          { id: 'annual-2', type: 'annual', startDate: '2026-12-03', endDate: '2026-12-06', days: '3' },
        ],
      }),
      '2026-11-24',
    );
    // Nov 5-8 includes Friday Nov 6, so only 3 days count; Dec 3-6 includes Friday Dec 4, so only 3 count.
    expect(result.leaveDaysUsed).toBe(6);
    expect(result.projectedLeaveDays).toBeGreaterThan(14);
  });

  it('excludes Fridays and official holidays from annual leave days while keeping official holidays paid', () => {
    const holidays = ['2026-05-26', '2026-05-27', '2026-05-28', '2026-05-29'];
    expect(countEmploymentAnnualLeaveDays('2026-05-25', '2026-05-30', holidays)).toBe(2);
    const breakdown = computeEmploymentLeaveBreakdown([
      { id: 'annual', type: 'annual', startDate: '2026-05-25', endDate: '2026-05-30', days: '2' },
      { id: 'official', type: 'official', startDate: '2026-05-26', endDate: '2026-05-29', days: '4' },
    ], holidays);
    expect(breakdown[0]).toMatchObject({ totalCalendarDays: 6, fridaysExcluded: 1, officialHolidays: 4, annualLeaveDays: 2 });
    expect(breakdown[1]).toMatchObject({ totalCalendarDays: 4, officialHolidays: 4, annualLeaveDays: 0, paidDays: 4 });
    const result = computeEmploymentEntitlements(makeProfile({
      monthlyWage: '1150',
      basicSalary: '550',
      fixedAllowances: '600',
      annualLeaveBalance: '20',
      leaveBalanceDate: '2026-05-25',
      targetEndDate: '2026-05-30',
      officialHolidayDates: holidays,
      vacations: [
        { id: 'annual', type: 'annual', startDate: '2026-05-25', endDate: '2026-05-30', days: '2' },
        { id: 'official', type: 'official', startDate: '2026-05-26', endDate: '2026-05-29', days: '4' },
      ],
    }), '2026-05-30');
    expect(result.leaveDaysUsed).toBe(2);
    expect(result.dailyWage).toBeCloseTo(1150 / 26, 3);
    expect(result.dailyLeaveWage).toBeCloseTo(550 / 26, 3);
  });

  it('requires a separately recorded basic salary before valuing unused leave', () => {
    const result = computeEmploymentEntitlements(makeProfile({
      monthlyWage: '1300',
      basicSalary: '',
      fixedAllowances: '300',
      annualLeaveBalance: '10',
    }), '2026-11-24');
    expect(result.dailyLeaveWage).toBe(0);
    expect(result.leaveEncashment).toBe(0);
    expect(result.validationWarnings.some(warning => warning.code === 'missing_basic_salary_for_leave')).toBe(true);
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

  it('scales co-owned installments by ownership share, excludes linked pending expenses, and keeps card fees in calendar month', () => {
    const profile = makeProfile({
      monthlyWage: '1300',
      serviceStartDate: '2021-01-01',
      targetEndDate: '2027-02-28',
    });
    const entitlements = computeEmploymentEntitlements(profile, '2026-11-24');
    const workspace: Record<string, FinanceRecord[]> = {
      salary: [
        { id: 's1', title: 'Salary', plannerType: 'income', recurrence: 'monthly', amount: '1300', currency: 'KWD', date: '2026-01-25', startDate: '2026-01-25' },
      ],
      wealth: [
        { id: 'prop-1', title: 'Shared Villa', assetType: 'property', amount: '2000000', currency: 'EGP', date: '2026-01-01', status: 'owned', ownershipSharePercent: '50' },
      ],
      installments: [
        { id: 'inst-1', title: 'Q1', amount: '100000', currency: 'EGP', date: '2026-11-28', status: 'upcoming', scheduleId: 'sched-1', scheduleType: 'property', assetId: 'prop-1' },
      ],
      commitments: [
        { id: 'card-fee:warba:2026-12', title: 'مصروفات بطاقة وربة', amount: '10', currency: 'KWD', date: '2026-12-01', status: 'due', recurrence: 'once', sourceCardFeeType: 'monthly+annual' },
      ],
      money: [
        // Linked pending expense must NOT double-count with installment
        { id: 'e-linked', title: 'Linked pending', kind: 'expense', status: 'pending', amount: '50000', currency: 'EGP', date: '2026-11-28', sourceInstallmentId: 'inst-1' },
        // Standalone pending expense MUST count
        { id: 'e-standalone', title: 'Standalone bill', kind: 'expense', status: 'pending', amount: '40', currency: 'KWD', date: '2026-11-28' },
      ],
    };

    const proj = computeEmploymentProjection({
      all: workspace,
      profile,
      entitlements,
      todayIso: '2026-11-24',
      salaryDay: 25,
      horizonMonths: 2,
    });

    const nov = proj.months.find(m => m.month === '2026-11')!;
    const dec = proj.months.find(m => m.month === '2026-12')!;
    // Co-owned 50% of 100,000 EGP = 50,000 EGP (and linked pending 50,000 EGP is NOT double-counted)
    expect(nov.obligations.EGP).toBeCloseTo(50000, 2);
    // Standalone 40 KWD counts in Nov, while 2026-12-01 card fee stays in Dec (not shifted to Nov)
    expect(nov.obligations.KWD).toBeCloseTo(40, 3);
    expect(dec.obligations.KWD).toBeCloseTo(10, 3);
  });

  it('excludes zero-debt credit card repayment plans across all months while keeping active-debt card plans and card fees', () => {
    const profile: EmploymentProfile = {
      serviceStartDate: '2022-01-01',
      contractType: 'unlimited',
      separationType: 'resignation',
      monthlyWage: '1000',
      basicSalary: '1000',
      fixedAllowances: '0',
      annualLeaveBalance: '30',
      leaveBalanceDate: '2026-11-26',
      vacationStart: '',
      vacationEnd: '',
      vacationDays: '0',
      noticeMonths: '3',
      noticeWorkedMonths: '3',
      targetEndDate: '2027-06-30',
    };
    const entitlements = computeEmploymentEntitlements(profile, '2026-11-26');

    const zeroDebtCardPlan: FinanceRecord = {
      id: 'cc-plan-zero',
      title: 'أصل قسط فيزا NBK',
      amount: '124.996',
      currency: 'KWD',
      date: '2026-12-10',
      startDate: '2026-11-01',
      status: 'open',
      recurrence: 'monthly',
      plannerType: 'commitment',
      sourceCardId: 'card-nbk-zero',
      scheduleId: 'card-repayment-plan:card-nbk-zero',
      related: 'credit-card-obligation:card-nbk-zero:card-repayment-plan:2026-12',
    };
    const activeDebtCardPlan: FinanceRecord = {
      id: 'cc-plan-active',
      title: 'أصل قسط فيزا KFH',
      amount: '85.500',
      currency: 'KWD',
      date: '2026-12-15',
      startDate: '2026-11-01',
      status: 'open',
      recurrence: 'monthly',
      plannerType: 'commitment',
      sourceCardId: 'card-kfh-active',
      scheduleId: 'card-repayment-plan:card-kfh-active',
      related: 'credit-card-obligation:card-kfh-active:card-repayment-plan:2026-12',
    };
    const annualFee: FinanceRecord = {
      id: 'card-fee:card-nbk-zero:2026-12',
      title: 'رسوم بطاقة NBK السنوية',
      amount: '60',
      currency: 'KWD',
      date: '2026-12-01',
      status: 'open',
      recurrence: 'once',
      plannerType: 'commitment',
      sourceCardId: 'card-nbk-zero',
      sourceCardFeeType: 'monthly+annual',
      category: 'رسوم بطاقات ائتمانية',
    };

    const workspace: Record<string, FinanceRecord[]> = {
      salary: [
        { id: 'sal-1', title: 'الراتب', plannerType: 'income', amount: '1000', currency: 'KWD', recurrence: 'monthly', startDate: '2026-01-01', status: 'open', date: '2026-11-25' },
        zeroDebtCardPlan,
      ],
      commitments: [zeroDebtCardPlan, activeDebtCardPlan, annualFee],
      installments: [],
      money: [],
      wealth: [],
    };

    const cardStore = {
      cards: [
        { id: 'card-nbk-zero', bank: 'NBK Visa', limit: 1500, repayment: 'full' as const, monthlyCap: 0, active: true },
        { id: 'card-kfh-active', bank: 'KFH Visa', limit: 1000, repayment: 'capped' as const, monthlyCap: 85.5, active: true },
      ],
      moves: [
        // Active card has 400 KWD real outstanding balance; NBK has 0 outstanding balance
        { id: 'mv-1', cardId: 'card-kfh-active', kind: 'purchase' as const, amount: 400, date: '2026-11-10', note: 'Electronics' },
      ],
    };

    const proj = computeEmploymentProjection({
      all: workspace,
      profile,
      entitlements,
      todayIso: '2026-11-26',
      salaryDay: 25,
      horizonMonths: 4,
      cardStore,
    });

    expect(proj.months).toHaveLength(4);
    const byMonth = Object.fromEntries(proj.months.map(m => [m.month, m.obligations.KWD ?? 0]));
    // Every month includes ONLY the 85.500 active-debt card plan (124.996 zero-debt plan is excluded),
    // plus the 60 KWD annual fee strictly in 2026-12.
    expect(byMonth['2026-11']).toBeCloseTo(85.5, 3);
    expect(byMonth['2026-12']).toBeCloseTo(145.5, 3);
    expect(byMonth['2027-01']).toBeCloseTo(85.5, 3);
    expect(byMonth['2027-02']).toBeCloseTo(85.5, 3);
  });
});


