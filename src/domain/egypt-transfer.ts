import { shiftYearMonth } from './finance-selectors';

export type EgyptTransferRecurrence = 'monthly' | 'yearly' | 'once';

export interface EgyptTransferCategoryDef {
  id: string;
  ar: string;
  en: string;
  isCustom?: boolean;
}

export interface EgyptTransferPayment {
  id: string;
  amountEgp: number;
  accountDebitAmount: number;
  accountCurrency: string;
  paidDate: string;
  accountId?: string;
  accountName?: string;
  ledgerEntryId?: string;
}

export interface EgyptTransferOccurrence {
  status: 'paid' | 'partial' | 'planned';
  settledInFull?: boolean;
  payments?: EgyptTransferPayment[];
  actualAmountEgp?: number;
  paidDate?: string;
  accountId?: string;
  accountName?: string;
  ledgerEntryId?: string;
}

export interface EgyptTransferItem {
  id: string;
  month: string; // legacy start month YYYY-MM
  title: string;
  recipient: string;
  category: string;
  amountEgp: number; // expected / planned EGP per occurrence
  amountKwd?: number;
  date: string;
  /** Explicit 28th-to-27th budget cycle month for one-time items. */
  budgetMonth?: string;
  recurrence?: EgyptTransferRecurrence;
  startMonth?: string; // YYYY-MM
  endMonth?: string; // optional YYYY-MM
  status: 'paid' | 'planned';
  occurrences?: Record<string, EgyptTransferOccurrence>;
  notes?: string;
  updatedAt?: string;
}

export interface ResolvedEgyptTransferRow {
  item: EgyptTransferItem;
  month: string;
  recurrence: EgyptTransferRecurrence;
  plannedEgp: number;
  actualEgp: number;
  remainingEgp: number;
  isPaid: boolean;
  isPartial: boolean;
  /** Positive = saved vs plan, Negative = overspent vs plan, 0 = unpaid or exact match */
  varianceEgp: number;
  paidDate?: string;
  accountId?: string;
  accountName?: string;
  ledgerEntryId?: string;
}

export const DEFAULT_EGYPT_CATEGORIES: EgyptTransferCategoryDef[] = [
  { id: 'family', ar: 'مصروف الأهل والأسرة', en: 'Family support' },
  { id: 'installments', ar: 'أقساط وجمعيات مصر', en: 'Installments & savings circles' },
  { id: 'bills', ar: 'فواتير وكهرباء وإنترنت', en: 'Bills & utilities' },
  { id: 'education', ar: 'تعليم ومدارس', en: 'Education' },
  { id: 'health', ar: 'صحة وعلاج', en: 'Health & medical' },
  { id: 'maintenance', ar: 'صيانة وشقة مصر', en: 'Property & maintenance' },
  { id: 'savings', ar: 'ادخار واستثمار في مصر', en: 'Savings & investment' },
  { id: 'other', ar: 'بنود أخرى', en: 'Other' },
];

export function egyptCycleMonthForDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const [year, month, day] = date.split('-').map(Number);
  const calendarMonth = `${year}-${String(month).padStart(2, '0')}`;
  // Match Household Expenses: a cycle runs from the 28th through the 27th;
  // dates before the 28th belong to the cycle that began in the previous month.
  return day < 28 ? shiftYearMonth(calendarMonth, -1) : calendarMonth;
}

export function normalizeStartMonth(
  item: Pick<EgyptTransferItem, 'startMonth' | 'month' | 'date' | 'budgetMonth' | 'recurrence'>,
): string {
  if (item.budgetMonth && /^\d{4}-\d{2}$/.test(item.budgetMonth)) return item.budgetMonth;
  // An explicit startMonth is a schedule choice and takes precedence.
  if (item.startMonth && /^\d{4}-\d{2}$/.test(item.startMonth)) return item.startMonth;
  // Items explicitly marked as one-time use the same 28th-to-27th budget
  // cycle as Household Expenses, even when their legacy month stores the
  // calendar month of the transaction. budgetMonth above remains the override.
  if (item.recurrence === 'once') {
    const cycleMonth = egyptCycleMonthForDate(item.date || '');
    if (cycleMonth) return cycleMonth;
  }
  // Older records without an explicit recurrence retain their legacy month.
  if (item.month && /^\d{4}-\d{2}$/.test(item.month)) return item.month;
  if (item.date && /^\d{4}-\d{2}/.test(item.date)) return item.date.slice(0, 7);
  return '';
}

export function getItemRecurrence(item: Pick<EgyptTransferItem, 'recurrence'>): EgyptTransferRecurrence {
  if (item.recurrence === 'monthly' || item.recurrence === 'yearly' || item.recurrence === 'once') {
    return item.recurrence;
  }
  return 'once';
}

export function egyptItemOccursInMonth(item: EgyptTransferItem, targetMonth: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(targetMonth)) return false;
  const start = normalizeStartMonth(item);
  if (!start) return false;
  const recurrence = getItemRecurrence(item);

  if (recurrence === 'once') {
    return targetMonth === start;
  }
  if (targetMonth < start) return false;
  if (item.endMonth && /^\d{4}-\d{2}$/.test(item.endMonth) && targetMonth > item.endMonth) {
    return false;
  }
  if (recurrence === 'yearly') {
    return targetMonth.slice(5, 7) === start.slice(5, 7);
  }
  return true;
}

export function resolveEgyptItemForMonth(item: EgyptTransferItem, targetMonth: string): ResolvedEgyptTransferRow | null {
  if (!egyptItemOccursInMonth(item, targetMonth)) return null;

  const recurrence = getItemRecurrence(item);
  const plannedEgp = Math.max(0, Math.round(Number(item.amountEgp) || 0));
  const occ = item.occurrences?.[targetMonth];

  let isPaid = false;
  let actualEgp = 0;
  let paidDate: string | undefined;

  if (occ) {
    if (Array.isArray(occ.payments) && occ.payments.length) {
      actualEgp = Math.round(occ.payments.reduce((sum, payment) => sum + Math.max(0, Number(payment.amountEgp) || 0), 0));
      isPaid = Boolean(occ.settledInFull || occ.status === 'paid' || actualEgp + 0.5 >= plannedEgp);
      paidDate = occ.payments[occ.payments.length - 1]?.paidDate || occ.paidDate;
    } else {
      isPaid = occ.status === 'paid' || Boolean(occ.settledInFull);
      if (isPaid || occ.status === 'partial') {
        const hasCustomActual =
          typeof occ.actualAmountEgp === 'number' && Number.isFinite(occ.actualAmountEgp) && occ.actualAmountEgp >= 0;
        actualEgp = hasCustomActual ? Math.round(occ.actualAmountEgp!) : isPaid ? plannedEgp : 0;
        paidDate = occ.paidDate;
      }
    }
  } else if (recurrence === 'once' && item.status === 'paid') {
    isPaid = true;
    actualEgp = plannedEgp;
    paidDate = item.date;
  }

  const remainingEgp = isPaid ? 0 : Math.max(0, plannedEgp - actualEgp);
  const isPartial = !isPaid && actualEgp > 0;
  const varianceEgp = actualEgp > 0 ? plannedEgp - actualEgp : 0;

  return {
    item,
    month: targetMonth,
    recurrence,
    plannedEgp,
    actualEgp,
    remainingEgp,
    isPaid,
    isPartial,
    varianceEgp,
    paidDate,
    accountId: occ?.accountId,
    accountName: occ?.accountName,
    ledgerEntryId: occ?.ledgerEntryId,
  };
}

export function buildEgyptProjectionMonths(startMonth: string, count = 12): string[] {
  return Array.from({ length: count }, (_, idx) => shiftYearMonth(startMonth, idx));
}

export function createCustomEgyptCategory(
  label: string,
  existing: EgyptTransferCategoryDef[],
): EgyptTransferCategoryDef | null {
  const clean = label.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const lower = clean.toLocaleLowerCase();
  const duplicate = existing.some(
    (cat) => cat.ar.trim().toLocaleLowerCase() === lower || cat.en.trim().toLocaleLowerCase() === lower,
  );
  if (duplicate) return null;
  const slug = clean
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return {
    id: `custom-${slug || 'cat'}-${Date.now().toString(36)}`,
    ar: clean,
    en: clean,
    isCustom: true,
  };
}
