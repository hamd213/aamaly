import type { CurrencyCode } from './money';

export type InstallmentStatus = 'upcoming' | 'paid' | 'overdue' | 'skipped';

export interface Installment {
  id: string;
  canonicalId: string;
  dueDate: string;
  amountMinor: bigint;
  currency: CurrencyCode;
  status: InstallmentStatus;
  paidDate?: string;
  propertyId?: string;
  salaryCycleStart?: string;
}

export interface InstallmentSchedule {
  id: string;
  ownerType: 'property' | 'commitment';
  ownerId: string;
  installments: Installment[];
}

function parseDate(date: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must use YYYY-MM-DD.');
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('Invalid calendar date.');
  }
  return parsed;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The salary cycle begins on the configured payday; earlier due dates belong to the previous cycle. */
export function salaryCycleStart(dueDate: string, salaryDay: number): string {
  const due = parseDate(dueDate);
  if (!Number.isInteger(salaryDay) || salaryDay < 1 || salaryDay > 31) {
    throw new Error('Salary day must be between 1 and 31.');
  }

  const year = due.getUTCFullYear();
  const month = due.getUTCMonth();
  const currentStart = new Date(Date.UTC(year, month, Math.min(salaryDay, daysInMonth(year, month))));
  // A due date on payday belongs to the previous cycle, matching the planner's <= payday rule.
  if (due > currentStart) return isoDate(currentStart);

  const previousMonth = new Date(Date.UTC(year, month - 1, 1));
  const previousYear = previousMonth.getUTCFullYear();
  const previousMonthIndex = previousMonth.getUTCMonth();
  return isoDate(new Date(Date.UTC(
    previousYear,
    previousMonthIndex,
    Math.min(salaryDay, daysInMonth(previousYear, previousMonthIndex)),
  )));
}

/** Generate a fixed-count schedule; the last installment absorbs any remainder. */
export function buildInstallments(input: {
  totalMinor: bigint;
  regularMinor: bigint;
  count: number;
  firstDueDate: string;
  frequencyMonths: number;
  currency: CurrencyCode;
  idPrefix: string;
  propertyId?: string;
}): Installment[] {
  const { totalMinor, regularMinor, count, firstDueDate, frequencyMonths, currency, idPrefix, propertyId } = input;
  const first = parseDate(firstDueDate);
  if (totalMinor <= 0n || regularMinor <= 0n) throw new Error('Installment amounts must be positive.');
  if (!Number.isInteger(count) || count < 1) throw new Error('Installment count must be positive.');
  if (!Number.isInteger(frequencyMonths) || frequencyMonths < 1) throw new Error('Frequency must be at least one month.');
  if (regularMinor * BigInt(count - 1) >= totalMinor) throw new Error('Regular installments leave no positive final installment.');

  return Array.from({ length: count }, (_, index) => {
    const monthIndex = first.getUTCMonth() + index * frequencyMonths;
    const year = first.getUTCFullYear() + Math.floor(monthIndex / 12);
    const month = monthIndex % 12;
    const day = Math.min(first.getUTCDate(), daysInMonth(year, month));
    const dueDate = isoDate(new Date(Date.UTC(year, month, day)));
    const amountMinor = index === count - 1
      ? totalMinor - regularMinor * BigInt(count - 1)
      : regularMinor;
    const id = `${idPrefix}-${index + 1}`;
    return {
      id,
      canonicalId: id,
      dueDate,
      amountMinor,
      currency,
      status: 'upcoming' as const,
      ...(propertyId ? { propertyId } : {}),
    };
  });
}

/** Collapse mirrored property/general views by canonical installment identity. */
export function uniqueInstallments(schedules: readonly InstallmentSchedule[]): Installment[] {
  const byCanonicalId = new Map<string, Installment>();
  for (const schedule of schedules) {
    for (const installment of schedule.installments) {
      const existing = byCanonicalId.get(installment.canonicalId);
      if (!existing) {
        byCanonicalId.set(installment.canonicalId, installment);
        continue;
      }
      const sameValue = existing.dueDate === installment.dueDate
        && existing.amountMinor === installment.amountMinor
        && existing.currency === installment.currency;
      if (!sameValue) throw new Error(`Conflicting duplicate installment: ${installment.canonicalId}`);
    }
  }
  return [...byCanonicalId.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
