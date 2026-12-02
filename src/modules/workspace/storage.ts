import { parseFlexibleNumber } from '../../domain/money';
import {
  buildSyncedCardFeeCommitments,
  getActiveCardRepaymentPlanRows,
  sumMoneyValues,
  type FinanceRecord,
} from '../../domain/finance-selectors';
import {
  CARD_COMMITMENT_PREFIX,
  EMPLOYMENT_PROFILE_KEY,
  HOUSEHOLD_EXPENSES_STORAGE_KEY,
  HOUSEHOLD_VARIANCE_OVERRIDES_KEY,
  STORAGE_KEY,
} from './constants';
import { today } from './utils';
import type { CreditCardAccount, EmploymentProfile, RecordItem } from './types';

export function readAll(): Record<string, RecordItem[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacy = localStorage.getItem('aamaly-demo-entries');
      if (!legacy) return {};
      const old: unknown = JSON.parse(legacy);
      if (!Array.isArray(old)) return {};
      return {
        money: old
          .filter(
            (item): item is { id: number; title: string; amount: string; date: string; category: string } =>
              !!item && typeof item === 'object' && typeof item.title === 'string'
          )
          .map(item => ({
            id: String(item.id),
            title: item.title,
            amount: item.amount,
            currency: 'KWD',
            date: item.date,
            status: 'completed',
            details: item.category,
            related: '',
          })),
      };
    }
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

    // Older cloud snapshots may store a workspace section as a JSON-encoded
    // string (notably "money"). Decode only valid arrays so the existing
    // financial records are preserved and consumers always receive arrays.
    const normalized: Record<string, RecordItem[]> = {};
    for (const [section, rows] of Object.entries(value as Record<string, unknown>)) {
      if (Array.isArray(rows)) {
        normalized[section] = rows as RecordItem[];
        continue;
      }
      if (typeof rows === 'string') {
        try {
          const decoded: unknown = JSON.parse(rows);
          if (Array.isArray(decoded)) {
            normalized[section] = decoded as RecordItem[];
            continue;
          }
        } catch {
          // Leave malformed sections out rather than passing a non-array
          // value into workspace selectors and crashing the entire app.
        }
      }
      normalized[section] = [];
    }
    return normalized;
  } catch {
    return {};
  }
}

export const readHouseholdPaidExpensesKwd = (month: string, egpToKwd: number | null) => {
  try {
    const raw = localStorage.getItem(HOUSEHOLD_EXPENSES_STORAGE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as {
          items?: Array<{
            month?: string;
            date?: string;
            category?: string;
            status?: string;
            amount?: number | string;
            currency?: string;
            payments?: Array<{ amount?: number | string }>;
          }>;
        })
      : {};
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    return sumMoneyValues(
      items
        // Match HouseholdExpensesTracker's 28th–27th cycle classification.
        // Legacy rows may still have their original calendar month persisted.
        .filter(item => {
          const date = typeof item.date === 'string' ? item.date : '';
          const cycleMonth = /^\\d{4}-\\d{2}-\\d{2}$/.test(date)
            ? (() => {
                const [year, monthNumber, day] = date.split('-').map(Number);
                const cycleStart = new Date(year, monthNumber - 1 - (day < 28 ? 1 : 0), 1);
                return `${cycleStart.getFullYear()}-${String(cycleStart.getMonth() + 1).padStart(2, '0')}`;
              })()
            : `${String(item.month || month).slice(0, 7)}`;
          return cycleMonth === month;
        })
        .map(item => {
          const plannedAmount = parseFlexibleNumber(item.amount ?? 0);
          const payments = Array.isArray(item.payments) ? item.payments : [];
          const amount = payments.length
            ? payments.reduce((sum, payment) => sum + parseFlexibleNumber(payment.amount ?? 0), 0)
            : item.status === 'paid' ? plannedAmount : 0;
          const currency = String(item.currency || 'KWD').toUpperCase();
          if (currency === 'KWD') return amount;
          if (currency === 'EGP' && egpToKwd && egpToKwd > 0) return amount * egpToKwd;
          return 0;
        })
    );
  } catch {
    return 0;
  }
};

export const readHouseholdVarianceOverrides = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(HOUSEHOLD_VARIANCE_OVERRIDES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Object.fromEntries(
          Object.entries(parsed).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0
          )
        )
      : {};
  } catch {
    return {};
  }
};

export const defaultEmploymentProfile = (): EmploymentProfile => ({
  scenario: 'termination',
  travelDate: today(),
  serviceStartDate: '',
  wage: '',
  basicSalary: '',
  fixedAllowances: '',
  contractType: 'unlimited',
  terminationReason: 'resignation',
  noticeMonthsServed: '3',
  leaveBalance: '0',
  leaveBalanceDate: today(),
  vacationStart: '',
  vacationEnd: '',
  vacationDays: '0',
  vacations: [],
  officialHolidayOverrides: {},
});

export const readEmploymentProfile = (): EmploymentProfile => {
  try {
    const saved = localStorage.getItem(EMPLOYMENT_PROFILE_KEY);
    if (!saved) return defaultEmploymentProfile();
    const parsed = JSON.parse(saved) as Partial<EmploymentProfile>;
    const legacy = parsed.vacations?.length
      ? parsed.vacations
      : parsed.vacationStart || parsed.vacationEnd || parseFlexibleNumber(parsed.vacationDays || 0) > 0
        ? [
            {
              id: 'legacy-leave',
              startDate: parsed.vacationStart || '',
              endDate: parsed.vacationEnd || '',
              days: parsed.vacationDays || '0',
              type: 'annual' as const,
            },
          ]
        : [];
    return {
      ...defaultEmploymentProfile(),
      ...parsed,
      basicSalary: parsed.basicSalary || '',
      fixedAllowances: parsed.fixedAllowances || '',
      vacations: legacy,
    };
  } catch {
    return defaultEmploymentProfile();
  }
};

export function readActiveCardPlanRows(cardId: string): FinanceRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const data = raw ? (JSON.parse(raw) as Record<string, FinanceRecord[]>) : {};
    return getActiveCardRepaymentPlanRows(cardId, [...(data.commitments || []), ...(data.salary || [])]);
  } catch {
    return [];
  }
}

export function updateCardCommitments(cardId: string, closeFuture = false) {
  if (!closeFuture) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, RecordItem[]>) : {};
    const rows = Array.isArray(all.commitments) ? all.commitments : [];
    const todayDate = today();
    // Closing a card stops only its future recurring/one-time fee forecasts.
    // Repayment installments and other card-linked debt obligations must remain intact.
    all.commitments = rows.filter(
      row =>
        !(
          row.sourceCardId === cardId &&
          (row.sourceCardFeeType === 'monthly+annual' || row.sourceCardFeeType === 'one-time') &&
          row.date > todayDate &&
          row.status !== 'completed' &&
          row.status !== 'paid'
        )
    );
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new Event('aamaly-workspace-updated'));
  } catch {
    /* Keep card data usable if the obligations store is unavailable. */
  }
}

export function syncCardFeeCommitments(cards: CreditCardAccount[]) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, RecordItem[]>) : {};
    const rows = Array.isArray(all.commitments) ? all.commitments : [];
    const currentMonth = today().slice(0, 7);
    const nextRows = buildSyncedCardFeeCommitments(
      rows as unknown as FinanceRecord[],
      cards,
      currentMonth,
      CARD_COMMITMENT_PREFIX
    ) as unknown as RecordItem[];
    if (JSON.stringify(rows) !== JSON.stringify(nextRows)) {
      all.commitments = nextRows;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    }
  } catch {
    /* Fee forecasts must never block credit card usage. */
  }
}
