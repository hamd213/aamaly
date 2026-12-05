import {
  computePropertyFinancials,
  isRecordOpen,
  resolveInstallmentOwnerShare,
  salaryMonthForDueDate,
  sumMoneyValues,
  type FinanceRecord,
  type PropertyFinancialSummary,
} from './finance-selectors';
import { parseFlexibleNumber } from './money';
import {
  buildEgyptExpenseLedgerEntry,
  buildHouseholdExpenseLedgerEntry,
  buildSalaryTableLedgerEntry,
  formatAmountForCurrency,
  type BankAccountOption,
  type TableLedgerEntry,
} from './table-payment-posting';
import {
  getItemRecurrence,
  normalizeStartMonth,
  resolveEgyptItemForMonth,
  type EgyptTransferItem,
} from './egypt-transfer';
import {
  isHouseholdBudgetCandidate,
  isHouseholdCarCandidate,
  isHouseholdHomeCandidate,
  type HouseholdMonthSummary,
} from './installment-currency';

export type PropertyChargeType = 'downPayment' | 'adminFees' | 'insurance' | 'maintenanceDeposit';

export interface WorkspacePaymentSlice<T extends FinanceRecord = FinanceRecord> {
  money: T[];
  commitments: T[];
  installments: T[];
  salary: T[];
  wealth: T[];
  [key: string]: T[];
}

export interface InstallmentPaymentState {
  fullAmount: number;
  ownerShare: number;
  ownerAmount: number;
  partnerAmount: number;
  ownerPaid: number;
  partnerPaid: number;
  totalPaid: number;
  ownerRemaining: number;
  partnerRemaining: number;
  totalRemaining: number;
  isShared: boolean;
  isOwnerPaid: boolean;
  isPartnerPaid: boolean;
  isFullyPaid: boolean;
  isOwnerPartial: boolean;
  isTotalPartial: boolean;
  /**
   * Derived payment status based on actual payment records and paid/remaining amounts:
   * - 'paid': 100% of full installment is paid
   * - 'owner_paid_partner_due': shared property where user's share is paid, partner still owes
   * - 'partial': some amount paid, owner or total still has remaining balance
   * - 'overdue': unpaid and due date < todayIso
   * - 'due': unpaid and due date >= todayIso
   */
  paymentStatus: 'paid' | 'owner_paid_partner_due' | 'partial' | 'overdue' | 'due';
}

export interface PropertyCompletionState {
  ownerShare: number;
  isShared: boolean;
  ownerTotalCost: number;
  ownerTotalPaid: number;
  ownerRemaining: number;
  ownerCompletionPct: number;
  isOwnerFullyPaid: boolean;
  totalCost: number;
  totalPaid: number;
  totalRemaining: number;
  totalCompletionPct: number;
  /**
   * True ONLY when the entire property (all parties combined) has zero remaining balance.
   * For co-owned properties, remains false even when the user's share is 100% paid if partnerRemaining > 0.
   */
  isPropertyFullyPaid: boolean;
  partnerTotalCost: number;
  partnerTotalPaid: number;
  partnerRemaining: number;
}

export interface ResolvedOccurrenceState {
  plannedAmount: number;
  paidAmount: number;
  remainingAmount: number;
  isPaid: boolean;
  isPartial: boolean;
  status: 'paid' | 'received' | 'partial' | 'overdue' | 'due';
  occurrenceKey: string;
  paidDate?: string;
  accountId?: string;
  toAccountId?: string;
  ledgerEntryId?: string;
}

export interface HouseholdExpenseLike {
  id: string;
  month?: string;
  title?: string;
  merchant?: string;
  category?: string;
  amount?: number | string;
  currency?: string;
  date?: string;
  status?: 'paid' | 'planned' | string;
  settledInFull?: boolean;
  notes?: string;
  accountId?: string;
  accountName?: string;
  ledgerEntryId?: string;
  payments?: Array<{
    id?: string;
    amount: number | string;
    accountDebitAmount?: number | string;
    accountCurrency?: string;
    date?: string;
    accountId?: string;
    accountName?: string;
    ledgerEntryId?: string;
  }>;
}

export interface ProjectedCommitmentRow extends FinanceRecord {
  status: string;
  details: string;
  related: string;
  isPeriodicSchedule?: boolean;
  sourceModule?: 'commitments' | 'salary' | 'installments' | 'money' | 'egypt' | 'household';
  paidAmount?: number;
  remainingAmount?: number;
  fullInstallmentAmount?: number;
  ownerShareFraction?: number;
  isOwnerPaidPartnerDue?: boolean;
}

export interface CommitmentOccurrenceSummaryItem {
  currency?: string;
  amount: number;
  remainingAmount?: number;
  status: string;
  month: string;
}

const EPSILON = 0.0005;

function roundAmount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

function normalizeDateIso(value?: string): string {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function getLatestOccurrenceForRow(
  row: Pick<FinanceRecord, 'occurrences' | 'date'>,
  salaryDay = 25,
): { key: string; occ: NonNullable<FinanceRecord['occurrences']>[string] } | null {
  const occs = row.occurrences;
  if (!occs || typeof occs !== 'object') return null;
  const dueDate = row.date || '';
  const salMonth = dueDate ? salaryMonthForDueDate(dueDate, salaryDay) : '';
  const calMonth = dueDate.slice(0, 7);
  if (salMonth && occs[salMonth]) return { key: salMonth, occ: occs[salMonth] };
  if (calMonth && occs[calMonth]) return { key: calMonth, occ: occs[calMonth] };
  const entries = Object.entries(occs);
  if (!entries.length) return null;
  const paidEntry = entries.find(([, val]) => val?.status === 'paid' || val?.status === 'partial');
  if (paidEntry) return { key: paidEntry[0], occ: paidEntry[1] };
  return null;
}

/**
 * Derives full installment payment state strictly from actual payment records,
 * collected tranches, occurrences, and remaining amounts (never from a lone text flag).
 */
export function computeInstallmentPaymentState(
  row: Pick<FinanceRecord, 'amount' | 'status' | 'tranches' | 'payments' | 'occurrences' | 'date' | 'settledInFull'>,
  ownerShare = 1,
  todayIso?: string,
  salaryDay = 25,
): InstallmentPaymentState {
  const safeShare = Number.isFinite(ownerShare) ? Math.max(0, Math.min(1, ownerShare)) : 1;
  const isShared = safeShare < 0.9995;
  const fullAmount = row.tranches?.length
    ? sumMoneyValues(row.tranches.map((t) => t.amount || 0))
    : parseFlexibleNumber(row.amount || 0);
  const ownerAmount = sumMoneyValues([fullAmount * safeShare]);
  const partnerAmount = Math.max(0, sumMoneyValues([fullAmount, -ownerAmount]));

  const payments = row.payments ?? [];
  const tranches = row.tranches ?? [];

  const paymentOwnerPaid = sumMoneyValues(
    payments.filter((p) => (p.payer ?? 'owner') === 'owner').map((p) => p.amount || 0),
  );
  const paymentPartnerPaid = sumMoneyValues(
    payments.filter((p) => p.payer === 'partner').map((p) => p.amount || 0),
  );

  const collectedTranchesTotal = sumMoneyValues(
    tranches.filter((t) => t.status === 'collected').map((t) => t.amount || 0),
  );
  const trancheOwnerPaid = sumMoneyValues([collectedTranchesTotal * safeShare]);
  const tranchePartnerPaid = Math.max(0, sumMoneyValues([collectedTranchesTotal, -trancheOwnerPaid]));

  // Occurrence fallback ONLY when no payment ledger entries exist yet (legacy data compatibility)
  let occOwnerPaid = 0;
  if (payments.length === 0 && collectedTranchesTotal <= EPSILON) {
    const latestOcc = getLatestOccurrenceForRow(row, salaryDay);
    if (latestOcc?.occ) {
      if (latestOcc.occ.status === 'paid') {
        const parsedActual = parseFlexibleNumber(latestOcc.occ.actualAmount ?? '');
        occOwnerPaid = parsedActual > 0 ? Math.min(ownerAmount, parsedActual) : ownerAmount;
      } else if (latestOcc.occ.status === 'partial') {
        const parsedActual = parseFlexibleNumber(latestOcc.occ.actualAmount ?? '');
        occOwnerPaid = parsedActual > 0 ? Math.min(ownerAmount, parsedActual) : 0;
      }
    }
  }

  // Legacy status='paid' fallback ONLY when no explicit payment/tranche records exist
  const hasExplicitRecords = payments.length > 0 || collectedTranchesTotal > EPSILON;
  const statusOwnerPaid = !hasExplicitRecords && row.status === 'paid' ? ownerAmount : 0;
  const statusPartnerPaid = !hasExplicitRecords && row.status === 'paid' ? partnerAmount : 0;

  const ownerPaid = Math.min(
    ownerAmount,
    Math.max(paymentOwnerPaid, trancheOwnerPaid, occOwnerPaid, statusOwnerPaid),
  );
  const partnerPaid = Math.min(
    partnerAmount,
    Math.max(paymentPartnerPaid, tranchePartnerPaid, statusPartnerPaid),
  );

  const totalPaid = Math.min(fullAmount, sumMoneyValues([ownerPaid, partnerPaid]));
  const explicitlySettledInFull = Boolean(row.settledInFull) && (ownerPaid > EPSILON || fullAmount <= EPSILON);
  const ownerRemaining = explicitlySettledInFull ? 0 : Math.max(0, sumMoneyValues([ownerAmount, -ownerPaid]));
  const partnerRemaining = Math.max(0, sumMoneyValues([partnerAmount, -partnerPaid]));
  const totalRemaining = explicitlySettledInFull ? partnerRemaining : Math.max(0, sumMoneyValues([fullAmount, -totalPaid]));

  const isOwnerPaid = explicitlySettledInFull || (ownerAmount > EPSILON ? ownerRemaining <= EPSILON : row.status === 'paid');
  const isPartnerPaid = partnerAmount > EPSILON ? partnerRemaining <= EPSILON : true;
  const isFullyPaid = explicitlySettledInFull
    ? partnerRemaining <= EPSILON
    : fullAmount > EPSILON
      ? totalRemaining <= EPSILON
      : row.status === 'paid';
  const isOwnerPartial = !isOwnerPaid && ownerPaid > EPSILON;
  const isTotalPartial = !isFullyPaid && totalPaid > EPSILON;

  const today = normalizeDateIso(todayIso);
  let paymentStatus: InstallmentPaymentState['paymentStatus'];
  if (isFullyPaid) {
    paymentStatus = 'paid';
  } else if (isShared && isOwnerPaid && !isFullyPaid) {
    paymentStatus = 'owner_paid_partner_due';
  } else if (isOwnerPartial || isTotalPartial) {
    paymentStatus = 'partial';
  } else if (row.date && row.date < today) {
    paymentStatus = 'overdue';
  } else {
    paymentStatus = 'due';
  }

  return {
    fullAmount: roundAmount(fullAmount),
    ownerShare: safeShare,
    ownerAmount: roundAmount(ownerAmount),
    partnerAmount: roundAmount(partnerAmount),
    ownerPaid: roundAmount(ownerPaid),
    partnerPaid: roundAmount(partnerPaid),
    totalPaid: roundAmount(totalPaid),
    ownerRemaining: roundAmount(ownerRemaining),
    partnerRemaining: roundAmount(partnerRemaining),
    totalRemaining: roundAmount(totalRemaining),
    isShared,
    isOwnerPaid,
    isPartnerPaid,
    isFullyPaid,
    isOwnerPartial,
    isTotalPartial,
    paymentStatus,
  };
}

/**
 * Computes independent owner-share completion and whole-property completion.
 * Guarantees a co-owned property is NEVER marked fully paid when other parties still owe.
 */
export function computePropertyCompletionState(
  summary: PropertyFinancialSummary,
): PropertyCompletionState {
  const ownerShare = Number.isFinite(summary.ownerShare)
    ? Math.max(0, Math.min(1, summary.ownerShare))
    : 1;
  const isShared = ownerShare < 0.9995;

  const totalCost = Math.max(0, summary.totalCost);
  const totalPaid = Math.max(0, Math.min(totalCost, summary.totalPaid));
  const totalRemaining = Math.max(0, summary.totalRemaining);
  const totalCompletionPct = totalCost > EPSILON
    ? Math.min(100, Math.round((totalPaid / totalCost) * 100))
    : 0;

  const ownerTotalCost = Math.max(0, summary.ownerTotalCost);
  const ownerTotalPaid = Math.max(0, Math.min(ownerTotalCost, summary.ownerTotalPaid));
  const ownerRemaining = Math.max(0, summary.ownerLiability);
  const ownerCompletionPct = ownerTotalCost > EPSILON
    ? Math.min(100, Math.round((ownerTotalPaid / ownerTotalCost) * 100))
    : 0;

  const partnerTotalCost = Math.max(0, sumMoneyValues([totalCost, -ownerTotalCost]));
  const partnerTotalPaid = Math.max(0, sumMoneyValues([totalPaid, -ownerTotalPaid]));
  const partnerRemaining = Math.max(0, sumMoneyValues([totalRemaining, -ownerRemaining]));

  const isOwnerFullyPaid = ownerTotalCost > EPSILON ? ownerRemaining <= EPSILON : false;
  // Critical rule: whole property is ONLY fully paid when totalRemaining (all parties) <= EPSILON
  const isPropertyFullyPaid = totalCost > EPSILON
    ? totalRemaining <= EPSILON && partnerRemaining <= EPSILON
    : false;

  return {
    ownerShare,
    isShared,
    ownerTotalCost: roundAmount(ownerTotalCost),
    ownerTotalPaid: roundAmount(ownerTotalPaid),
    ownerRemaining: roundAmount(ownerRemaining),
    ownerCompletionPct,
    isOwnerFullyPaid,
    totalCost: roundAmount(totalCost),
    totalPaid: roundAmount(totalPaid),
    totalRemaining: roundAmount(totalRemaining),
    totalCompletionPct,
    isPropertyFullyPaid,
    partnerTotalCost: roundAmount(partnerTotalCost),
    partnerTotalPaid: roundAmount(partnerTotalPaid),
    partnerRemaining: roundAmount(partnerRemaining),
  };
}

/**
 * Resolves payment status for a record occurrence across BOTH salary-cycle month
 * and calendar month keys, eliminating divergence between Salary Planner and Commitments.
 */
export function resolveOccurrenceForDueDate(
  record: Pick<
    FinanceRecord,
    'id' | 'amount' | 'status' | 'recurrence' | 'plannerType' | 'actualAmount' | 'paidDate' | 'accountId' | 'occurrences' | 'date'
  >,
  dueDate: string,
  salaryDay = 25,
  todayIso?: string,
  moneyRows?: readonly FinanceRecord[],
): ResolvedOccurrenceState {
  const plannedAmount = Math.max(0, parseFlexibleNumber(record.amount || 0));
  const calMonth = (dueDate || record.date || '').slice(0, 7);
  const isIncome = record.plannerType === 'income';
  const salMonth = !isIncome && dueDate ? salaryMonthForDueDate(dueDate, salaryDay) : calMonth;

  const candidateKeys = Array.from(new Set([salMonth, calMonth].filter((k) => /^\d{4}-\d{2}$/.test(k))));
  let matchedKey = candidateKeys[0] || calMonth;
  let matchedOcc: NonNullable<FinanceRecord['occurrences']>[string] | undefined;

  if (record.occurrences) {
    for (const key of candidateKeys) {
      if (record.occurrences[key]) {
        matchedKey = key;
        matchedOcc = record.occurrences[key];
        break;
      }
    }
  }

  // Fallback check on linked ledger movements when occurrence was posted by ID
  let linkedMoney: FinanceRecord | undefined;
  if (!matchedOcc && moneyRows?.length && record.id) {
    linkedMoney = moneyRows.find(
      (m) =>
        m.sourceSalaryId === record.id &&
        (!m.sourceSalaryMonth || candidateKeys.includes(m.sourceSalaryMonth)),
    );
  }

  const isOnce = !record.recurrence || record.recurrence === 'once';
  const rawStatus = (
    matchedOcc?.status ||
    (linkedMoney ? (isIncome ? 'received' : 'paid') : '') ||
    (isOnce ? record.status : '') ||
    ''
  ).trim().toLowerCase();

  const isClosed = rawStatus === 'paid' || rawStatus === 'received' || rawStatus === 'completed' || rawStatus === 'done';
  const isPartialFlag = rawStatus === 'partial';

  const rawActual = matchedOcc?.actualAmount ?? (linkedMoney ? linkedMoney.amount : undefined) ?? (isOnce ? record.actualAmount : undefined);
  const parsedActual = rawActual !== undefined && rawActual !== null && String(rawActual).trim() !== ''
    ? Math.max(0, parseFlexibleNumber(rawActual))
    : 0;

  let paidAmount = 0;
  let remainingAmount = plannedAmount;
  let isPaid = false;
  let isPartial = false;

  if (isClosed) {
    isPaid = true;
    paidAmount = parsedActual > 0 ? parsedActual : plannedAmount;
    remainingAmount = 0;
  } else if (isPartialFlag && parsedActual > EPSILON) {
    paidAmount = Math.min(plannedAmount, parsedActual);
    remainingAmount = Math.max(0, sumMoneyValues([plannedAmount, -paidAmount]));
    if (remainingAmount <= EPSILON && plannedAmount > EPSILON) {
      isPaid = true;
      remainingAmount = 0;
    } else {
      isPartial = true;
    }
  } else {
    paidAmount = 0;
    remainingAmount = plannedAmount;
  }

  const today = normalizeDateIso(todayIso);
  let status: ResolvedOccurrenceState['status'];
  if (isPaid) {
    status = isIncome ? 'received' : 'paid';
  } else if (isPartial) {
    status = 'partial';
  } else if (dueDate && dueDate < today) {
    status = 'overdue';
  } else {
    status = 'due';
  }

  return {
    plannedAmount: roundAmount(plannedAmount),
    paidAmount: roundAmount(paidAmount),
    remainingAmount: roundAmount(remainingAmount),
    isPaid,
    isPartial,
    status,
    occurrenceKey: matchedKey,
    paidDate: matchedOcc?.paidDate || linkedMoney?.date || (isOnce ? record.paidDate : undefined),
    accountId: matchedOcc?.accountId || linkedMoney?.accountId || (isOnce ? record.accountId : undefined),
    toAccountId: matchedOcc?.toAccountId || linkedMoney?.toAccountId,
    ledgerEntryId: matchedOcc?.ledgerEntryId || linkedMoney?.id,
  };
}

function normalizeObligationTitle(title: string | undefined): string {
  return String(title || '').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function buildCycleDueDate(baseDate: string, dueDay: number, offset: number, recurrence: 'monthly' | 'yearly'): string {
  const [rawY, rawM, rawD] = baseDate.split('-').map(Number);
  const year = rawY || new Date().getFullYear();
  const month = rawM || 1;
  const day = dueDay >= 1 && dueDay <= 31 ? dueDay : (rawD || 1);
  const target = recurrence === 'yearly'
    ? new Date(year + offset, month - 1, 1)
    : new Date(year, month - 1 + offset, 1);
  const maxDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(day, maxDay);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Resolves the next genuinely unpaid occurrence for a commitment (one-time or recurring),
 * checking both the commitment itself and any matching salary-planner commitment record
 * across both salary-cycle month and calendar-month keys.
 * Returns `null` when the obligation has no remaining unpaid due cycle.
 */
export function resolveNextUnpaidCommitmentDue<T extends FinanceRecord>(
  row: T,
  salaryDay: number,
  todayIso: string,
  moneyRows?: readonly FinanceRecord[],
  siblingSalaryRows?: readonly FinanceRecord[],
): T | null {
  const closedStatuses = new Set(['settled', 'repaid', 'paid', 'received', 'completed', 'done', 'closed']);
  const status = String(row.status || '').trim().toLowerCase();
  if (closedStatuses.has(status)) return null;

  const isRecurring = row.recurrence === 'monthly' || row.recurrence === 'yearly';
  const normalizedTitle = normalizeObligationTitle(row.title);
  const rowCurrency = row.currency || 'KWD';
  const matchingSiblings = (siblingSalaryRows ?? []).filter((sib) => {
    if (sib.isDemo || sib.plannerType === 'income') return false;
    if (sib.id === row.id) return true;
    return (
      Boolean(normalizedTitle) &&
      normalizeObligationTitle(sib.title) === normalizedTitle &&
      (sib.currency || 'KWD') === rowCurrency
    );
  });

  const isPaidForDate = (dueDate: string) => {
    const resolved = resolveOccurrenceForDueDate(row, dueDate, salaryDay, todayIso, moneyRows);
    if (resolved.isPaid) return { isPaid: true, resolved };
    for (const sib of matchingSiblings) {
      const sibResolved = resolveOccurrenceForDueDate(sib, dueDate, salaryDay, todayIso, moneyRows);
      if (sibResolved.isPaid) {
        return { isPaid: true, resolved: sibResolved };
      }
      if (sibResolved.isPartial && !resolved.isPartial) {
        return { isPaid: false, resolved: sibResolved };
      }
    }
    return { isPaid: false, resolved };
  };

  if (!isRecurring) {
    const dueDate = String(row.date || row.startDate || '').trim();
    if (!dueDate) return null;
    const { isPaid, resolved } = isPaidForDate(dueDate);
    if (isPaid) return null;
    return {
      ...row,
      date: dueDate,
      ...(resolved.isPartial ? { amount: String(resolved.remainingAmount) } : {}),
    };
  }

  const baseDate = String(row.date || row.startDate || todayIso).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDate)) return null;
  const dueDay = Number(row.dueDay) >= 1 && Number(row.dueDay) <= 31 ? Number(row.dueDay) : Number(baseDate.slice(8, 10)) || 1;
  const endDate = row.endDate && /^\d{4}-\d{2}-\d{2}$/.test(row.endDate) ? row.endDate : '';
  const recurrence = row.recurrence === 'yearly' ? 'yearly' : 'monthly';
  const maxSteps = recurrence === 'yearly' ? 5 : 24;

  for (let step = 0; step <= maxSteps; step++) {
    const candidateDate = step === 0 ? baseDate : buildCycleDueDate(baseDate, dueDay, step, recurrence);
    if (endDate && candidateDate > endDate) return null;
    const { isPaid, resolved } = isPaidForDate(candidateDate);
    if (!isPaid) {
      return {
        ...row,
        date: candidateDate,
        ...(resolved.isPartial ? { amount: String(resolved.remainingAmount) } : {}),
      };
    }
  }

  return null;
}

function upsertMoneyEntry<T extends FinanceRecord>(
  moneyRows: T[],
  entry: TableLedgerEntry & Partial<FinanceRecord>,
  replacePredicate?: (row: T) => boolean,
): { nextMoney: T[]; removedIds: string[] } {
  const removedIds: string[] = [];
  const filtered = moneyRows.filter((row) => {
    const matchesId = row.id === entry.id;
    const matchesPredicate = replacePredicate ? replacePredicate(row) : false;
    if (matchesId || matchesPredicate) {
      if (!matchesId) removedIds.push(row.id);
      return false;
    }
    return true;
  });
  return {
    nextMoney: [entry as unknown as T, ...filtered],
    removedIds,
  };
}

export interface ApplyInstallmentPaymentParams {
  installmentId: string;
  amount: number;
  payer?: 'owner' | 'partner';
  date: string;
  account?: BankAccountOption | null;
  accountDebitAmount?: number;
  paymentId?: string;
  salaryDay?: number;
  salaryMonthOverride?: string;
  rtl?: boolean;
  paymentMethod?: string;
  notes?: string;
  settledInFull?: boolean;
}

export interface PaymentMutationResult<T extends FinanceRecord = FinanceRecord> {
  nextWorkspace: WorkspacePaymentSlice<T>;
  removedMoneyIds: string[];
  paymentId?: string;
  ledgerEntryId?: string;
}

/**
 * Atomically applies a full or partial payment to an installment record and synchronizes:
 * 1. `installments` (payments[], status derived from actual amounts, paidDate, occurrences[salaryMonth])
 * 2. `wealth` + schedule head (maintenanceDepositStatus when rowType === 'maintenance')
 * 3. `money` (idempotent bank/cash expense ledger entry linked via sourceInstallmentId & sourceInstallmentPaymentId)
 */
export function applyInstallmentPayment<T extends FinanceRecord>(
  workspace: WorkspacePaymentSlice<T>,
  params: ApplyInstallmentPaymentParams,
): PaymentMutationResult<T> {
  const row = workspace.installments.find((item) => item.id === params.installmentId);
  if (!row) {
    return { nextWorkspace: workspace, removedMoneyIds: [] };
  }

  const payer = params.payer ?? 'owner';
  const safeAmount = Math.max(0, roundAmount(Number(params.amount) || 0));
  if (safeAmount <= EPSILON && !params.settledInFull) {
    return { nextWorkspace: workspace, removedMoneyIds: [] };
  }

  const { share: ownerShare, asset } = resolveInstallmentOwnerShare(row, workspace.wealth);
  const salaryDay = params.salaryDay ?? 25;
  const dateIso = normalizeDateIso(params.date);
  const nowIso = new Date().toISOString();
  const paymentId = params.paymentId || `pay-${row.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const currency = (row.currency || 'KWD').toUpperCase();
  const formattedRowAmount = formatAmountForCurrency(safeAmount, currency);

  const existingPayments = row.payments ?? [];
  const previousPayment = existingPayments.find((payment) => payment.id === paymentId);
  const accountCurrency = (params.account?.currency || currency).toUpperCase();
  const accountDebitAmount =
    typeof params.accountDebitAmount === 'number' &&
    Number.isFinite(params.accountDebitAmount) &&
    params.accountDebitAmount > 0
      ? roundAmount(params.accountDebitAmount)
      : safeAmount;
  const nextPayment = {
    id: paymentId,
    amount: formattedRowAmount,
    payer,
    date: dateIso,
    ...(params.account?.id ? { accountId: params.account.id } : {}),
    ...(params.account?.id ? { accountCurrency } : {}),
    ...(params.account?.id ? { accountDebitAmount: formatAmountForCurrency(accountDebitAmount, accountCurrency) } : {}),
    ...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
  };

  // Idempotent upsert by paymentId — prevents duplicate records on retry/reload
  const hasSameId = existingPayments.some((p) => p.id === paymentId);
  const nextPayments = safeAmount > EPSILON
    ? hasSameId
      ? existingPayments.map((p) => (p.id === paymentId ? nextPayment : p))
      : [...existingPayments, nextPayment]
    : existingPayments;

  // Recompute derived payment state strictly from actual payments/tranches (ignore stale status flag)
  const derivedState = computeInstallmentPaymentState(
    {
      ...row,
      status: 'upcoming',
      payments: nextPayments,
      settledInFull: payer === 'owner' && params.settledInFull !== undefined ? params.settledInFull : row.settledInFull,
    },
    ownerShare,
    dateIso,
    salaryDay,
  );

  const settledOwner = Boolean(derivedState.isOwnerPaid || (params.settledInFull && payer === 'owner'));
  const settledFull = Boolean(derivedState.isFullyPaid || (params.settledInFull && derivedState.partnerRemaining <= EPSILON));

  const nextStatus = settledFull
    ? 'paid'
    : derivedState.isTotalPartial || settledOwner
      ? 'partial'
      : 'upcoming';

  const ownerTotalPaidRaw = roundAmount(
    sumMoneyValues(
      nextPayments.filter((p) => (p.payer ?? 'owner') === 'owner').map((p) => p.amount || 0),
    ),
  );
  const occKey =
    params.salaryMonthOverride ||
    salaryMonthForDueDate(row.date || dateIso, salaryDay) ||
    (row.date || dateIso).slice(0, 7);

  const ledgerEntryId =
    safeAmount > EPSILON && payer === 'owner' && params.account ? `installment-payment-ledger-${paymentId}` : undefined;

  const nextOccurrences = { ...(row.occurrences ?? {}) };
  if (payer === 'owner' && occKey) {
    if (derivedState.ownerPaid > EPSILON || settledOwner) {
      const occActual = ownerTotalPaidRaw > derivedState.ownerPaid ? ownerTotalPaidRaw : derivedState.ownerPaid;
      nextOccurrences[occKey] = {
        ...(nextOccurrences[occKey] ?? {}),
        status: settledOwner ? 'paid' : 'partial',
        actualAmount: formatAmountForCurrency(occActual, currency),
        paidDate: dateIso,
        ...(params.account?.id ? { accountId: params.account.id } : {}),
        ...(ledgerEntryId ? { ledgerEntryId } : {}),
        ...(payer === 'owner' && accountCurrency === 'KWD' && currency !== 'KWD'
          ? {
              lockedKwdAmount: (
                Math.max(0, parseFlexibleNumber(nextOccurrences[occKey]?.lockedKwdAmount || 0) -
                  (previousPayment?.accountCurrency === 'KWD'
                    ? parseFlexibleNumber(previousPayment.accountDebitAmount || 0)
                    : 0)) + accountDebitAmount
              ).toFixed(3),
              lockedFxRate: safeAmount > 0 ? safeAmount / accountDebitAmount : undefined,
            }
          : {}),
      };
    }
  }

  const nextPaidDate = derivedState.isOwnerPaid || derivedState.isFullyPaid ? dateIso : row.paidDate;
  const scheduleId = row.scheduleId || row.id;
  const isMaintenanceRow = row.rowType === 'maintenance';
  const nextMaintenanceStatus: 'paid' | 'upcoming' | undefined = isMaintenanceRow
    ? derivedState.isFullyPaid
      ? 'paid'
      : 'upcoming'
    : undefined;

  const nextInstallments = workspace.installments.map((item) => {
    if (item.id === row.id) {
      return {
        ...item,
        payments: nextPayments,
        status: nextStatus,
        paidDate: nextPaidDate,
        occurrences: nextOccurrences,
        ...(params.settledInFull && payer === 'owner'
          ? { settledInFull: true }
          : params.settledInFull === false && payer === 'owner'
            ? { settledInFull: undefined }
            : {}),
        ...(isMaintenanceRow ? { maintenanceDepositStatus: nextMaintenanceStatus } : {}),
        updatedAt: nowIso,
      } as T;
    }
    if (isMaintenanceRow && (item.scheduleId || item.id) === scheduleId) {
      return {
        ...item,
        maintenanceDepositStatus: nextMaintenanceStatus,
        updatedAt: nowIso,
      } as T;
    }
    return item;
  });

  // Sync linked wealth asset maintenance status if applicable
  const nextWealth = isMaintenanceRow && asset
    ? workspace.wealth.map((w) =>
        w.id === asset.id
          ? ({ ...w, maintenanceDepositStatus: nextMaintenanceStatus, updatedAt: nowIso } as T)
          : w,
      )
    : workspace.wealth;

  let nextMoney = workspace.money;
  let removedMoneyIds: string[] = [];

  if (payer === 'owner' && params.account && ledgerEntryId) {
    const accCurrency = (params.account.currency || currency).toUpperCase();
    const debitAmount =
      typeof params.accountDebitAmount === 'number' && Number.isFinite(params.accountDebitAmount) && params.accountDebitAmount > 0
        ? params.accountDebitAmount
        : safeAmount;
    const isRtl = params.rtl ?? true;
    const suffix = settledOwner ? '' : isRtl ? ' (دفعة جزئية)' : ' (partial)';
    const entry: TableLedgerEntry & Partial<FinanceRecord> = {
      id: ledgerEntryId,
      sourceInstallmentId: row.id,
      sourceInstallmentPaymentId: paymentId,
      title: `${row.title}${suffix}`,
      amount: formatAmountForCurrency(debitAmount, accCurrency),
      currency: accCurrency,
      date: dateIso,
      status: 'completed',
      details:
        params.notes ||
        (isRtl
          ? `دفعة سداد قسط (${formatAmountForCurrency(safeAmount, currency)} ${currency}) من ${params.account.title}`
          : `Installment payment (${formatAmountForCurrency(safeAmount, currency)} ${currency}) from ${params.account.title}`),
      related: row.related || row.title,
      kind: 'expense',
      category: row.scheduleType === 'property' ? 'أقساط عقار' : 'أقساط',
      accountId: params.account.id,
      accountName: params.account.title,
      updatedAt: nowIso,
    };

    const upserted = upsertMoneyEntry(
      nextMoney,
      entry,
      (m) =>
        (m as Record<string, unknown>).sourceInstallmentPaymentId === paymentId ||
        // Prevent duplicate ledger entries if a legacy salary-expense was created for this installment & month
        (m.sourceSalaryId === row.id && (!m.sourceSalaryMonth || m.sourceSalaryMonth === occKey)),
    );
    nextMoney = upserted.nextMoney;
    removedMoneyIds = upserted.removedIds;
  }

  return {
    nextWorkspace: {
      ...workspace,
      installments: nextInstallments,
      wealth: nextWealth,
      money: nextMoney,
    },
    removedMoneyIds,
    paymentId,
    ledgerEntryId,
  };
}

export interface ReverseInstallmentPaymentParams {
  installmentId: string;
  mode?: 'owner' | 'all' | 'payment';
  paymentId?: string;
  salaryDay?: number;
  salaryMonthOverride?: string;
}

/**
 * Atomically reverses/undoes an installment payment (single payment, owner share only, or all).
 * Preserves partner payments when reversing owner share on co-owned properties,
 * recalculates status/remaining across Installments, Wealth, Salary Planner, Commitments, and removes linked ledger entries.
 */
export function reverseInstallmentPayment<T extends FinanceRecord>(
  workspace: WorkspacePaymentSlice<T>,
  params: ReverseInstallmentPaymentParams,
): PaymentMutationResult<T> {
  const row = workspace.installments.find((item) => item.id === params.installmentId);
  if (!row) {
    return { nextWorkspace: workspace, removedMoneyIds: [] };
  }

  const mode = params.mode ?? 'owner';
  const salaryDay = params.salaryDay ?? 25;
  const nowIso = new Date().toISOString();
  const { share: ownerShare, asset } = resolveInstallmentOwnerShare(row, workspace.wealth);
  const existingPayments = row.payments ?? [];

  const removedPaymentIds = new Set<string>();
  const nextPayments = existingPayments.filter((p) => {
    const shouldRemove =
      mode === 'all' ||
      (mode === 'payment' && params.paymentId && p.id === params.paymentId) ||
      (mode === 'owner' && (p.payer ?? 'owner') === 'owner');
    if (shouldRemove) {
      removedPaymentIds.add(p.id);
      return false;
    }
    return true;
  });

  // Reset tranches when reversing full installment or sole-owner installment
  const shouldResetTranches =
    Boolean(row.tranches?.length) && (mode === 'all' || (mode === 'owner' && ownerShare >= 0.9995));
  const nextTranches = shouldResetTranches
    ? row.tranches!.map((t) => ({ ...t, status: 'expected' as const, actualDate: undefined }))
    : row.tranches;

  const derivedState = computeInstallmentPaymentState(
    { ...row, status: 'upcoming', payments: nextPayments, tranches: nextTranches, occurrences: {}, settledInFull: undefined },
    ownerShare,
    undefined,
    salaryDay,
  );

  const nextStatus = derivedState.isFullyPaid
    ? 'paid'
    : derivedState.isTotalPartial || derivedState.isOwnerPaid
      ? 'partial'
      : 'upcoming';

  const occKey =
    params.salaryMonthOverride ||
    salaryMonthForDueDate(row.date || '', salaryDay) ||
    (row.date || '').slice(0, 7);
  const calKey = (row.date || '').slice(0, 7);
  const nextOccurrences = { ...(row.occurrences ?? {}) };
  const currency = (row.currency || 'KWD').toUpperCase();

  const keysToSync = Array.from(new Set([occKey, calKey].filter(Boolean)));
  for (const key of keysToSync) {
    if (derivedState.ownerPaid <= EPSILON) {
      delete nextOccurrences[key];
    } else if (key === occKey) {
      nextOccurrences[key] = {
        ...(nextOccurrences[key] ?? {}),
        status: derivedState.isOwnerPaid ? 'paid' : 'partial',
        actualAmount: formatAmountForCurrency(derivedState.ownerPaid, currency),
      };
    }
  }
  // If ownerPaid is now 0, clear all owner-linked occurrences on this installment
  if (derivedState.ownerPaid <= EPSILON) {
    for (const key of Object.keys(nextOccurrences)) {
      delete nextOccurrences[key];
    }
  }

  const nextPaidDate = derivedState.isOwnerPaid || derivedState.isFullyPaid ? row.paidDate : undefined;
  const scheduleId = row.scheduleId || row.id;
  const isMaintenanceRow = row.rowType === 'maintenance';
  const nextMaintenanceStatus: 'paid' | 'upcoming' | undefined = isMaintenanceRow
    ? derivedState.isFullyPaid
      ? 'paid'
      : 'upcoming'
    : undefined;

  const nextInstallments = workspace.installments.map((item) => {
    if (item.id === row.id) {
      return {
        ...item,
        payments: nextPayments,
        tranches: nextTranches,
        status: nextStatus,
        paidDate: nextPaidDate,
        occurrences: nextOccurrences,
        settledInFull: undefined,
        ...(isMaintenanceRow ? { maintenanceDepositStatus: nextMaintenanceStatus } : {}),
        updatedAt: nowIso,
      } as T;
    }
    if (isMaintenanceRow && (item.scheduleId || item.id) === scheduleId) {
      return {
        ...item,
        maintenanceDepositStatus: nextMaintenanceStatus,
        updatedAt: nowIso,
      } as T;
    }
    return item;
  });

  const nextWealth = isMaintenanceRow && asset
    ? workspace.wealth.map((w) =>
        w.id === asset.id
          ? ({ ...w, maintenanceDepositStatus: nextMaintenanceStatus, updatedAt: nowIso } as T)
          : w,
      )
    : workspace.wealth;

  const removedMoneyIds: string[] = [];
  const clearAllOwnerMoney = mode !== 'payment' && derivedState.ownerPaid <= EPSILON;
  const nextMoney = workspace.money.filter((m) => {
    const mPayId = (m as Record<string, unknown>).sourceInstallmentPaymentId as string | undefined;
    const matchesRemovedPayment = Boolean(mPayId && removedPaymentIds.has(mPayId));
    const matchesAllOwner =
      clearAllOwnerMoney &&
      (m.sourceInstallmentId === row.id ||
        m.id === `installment-ledger-${row.id}` ||
        m.sourceSalaryId === row.id);
    if (matchesRemovedPayment || matchesAllOwner) {
      removedMoneyIds.push(m.id);
      return false;
    }
    return true;
  });

  return {
    nextWorkspace: {
      ...workspace,
      installments: nextInstallments,
      wealth: nextWealth,
      money: nextMoney,
    },
    removedMoneyIds,
  };
}

export interface SyncPropertyChargeParams {
  scheduleId: string;
  chargeType: PropertyChargeType;
  paid: boolean;
  date?: string;
  amount?: number;
  account?: BankAccountOption | null;
  accountDebitAmount?: number;
  month?: string;
  rtl?: boolean;
  paymentMethod?: string;
}

/**
 * Atomically marks a property charge (downPayment, adminFees, insurance, maintenanceDeposit)
 * as paid or unpaid across `installments` (all schedule rows), `wealth` (linked asset), and `money`.
 */
export function syncPropertyChargePayment<T extends FinanceRecord>(
  workspace: WorkspacePaymentSlice<T>,
  params: SyncPropertyChargeParams,
): PaymentMutationResult<T> {
  const scheduleRows = workspace.installments.filter(
    (item) => (item.scheduleId || item.id) === params.scheduleId,
  );
  if (!scheduleRows.length) {
    return { nextWorkspace: workspace, removedMoneyIds: [] };
  }

  const head = scheduleRows.find((r) => r.rowType !== 'maintenance') ?? scheduleRows[0];
  const { asset } = resolveInstallmentOwnerShare(head, workspace.wealth);
  const nowIso = new Date().toISOString();
  const dateIso = normalizeDateIso(params.date || head.date);
  const nextStatus: 'paid' | 'upcoming' = params.paid ? 'paid' : 'upcoming';

  const statusFieldMap: Record<PropertyChargeType, keyof FinanceRecord> = {
    downPayment: 'downPaymentStatus',
    adminFees: 'adminFeesStatus',
    insurance: 'insuranceStatus',
    maintenanceDeposit: 'maintenanceDepositStatus',
  };
  const statusField = statusFieldMap[params.chargeType];

  const chargeTitleMap: Record<PropertyChargeType, { ar: string; en: string }> = {
    downPayment: { ar: 'مقدم العقار', en: 'Property down payment' },
    adminFees: { ar: 'المصاريف الإدارية للعقار', en: 'Property admin fees' },
    insurance: { ar: 'تأمين العقار', en: 'Property insurance' },
    maintenanceDeposit: { ar: 'وديعة الصيانة', en: 'Maintenance deposit' },
  };

  const nextInstallments = workspace.installments.map((item) => {
    if ((item.scheduleId || item.id) !== params.scheduleId) return item;
    return {
      ...item,
      [statusField]: nextStatus,
      ...(params.chargeType === 'downPayment' && params.paymentMethod
        ? { downPaymentPaymentMethod: params.paymentMethod }
        : {}),
      updatedAt: nowIso,
    } as T;
  });

  const nextWealth = asset
    ? workspace.wealth.map((w) =>
        w.id === asset.id
          ? ({ ...w, [statusField]: nextStatus, updatedAt: nowIso } as T)
          : w,
      )
    : workspace.wealth;

  const canonicalLedgerId =
    params.chargeType === 'downPayment'
      ? `downpayment-ledger-${params.scheduleId}`
      : `property-charge-ledger-${params.chargeType}-${params.scheduleId}`;
  const planId = `property-charge-plan-${params.chargeType}-${params.scheduleId}`;
  const legacyDpPlanId = `downpayment-plan-${params.scheduleId}`;

  let nextMoney = workspace.money;
  let removedMoneyIds: string[] = [];

  if (params.paid && params.account) {
    const rawChargeAmt =
      params.amount ??
      parseFlexibleNumber(
        params.chargeType === 'downPayment'
          ? head.downPayment || asset?.downPayment || 0
          : params.chargeType === 'adminFees'
            ? head.adminFees || asset?.adminFees || 0
            : params.chargeType === 'insurance'
              ? head.insuranceFee || asset?.insuranceFee || 0
              : head.maintenanceDeposit || asset?.maintenanceDeposit || 0,
      );
    const debitAmount =
      typeof params.accountDebitAmount === 'number' && params.accountDebitAmount > 0
        ? params.accountDebitAmount
        : rawChargeAmt;
    const accCur = (params.account.currency || head.currency || 'KWD').toUpperCase();
    const isRtl = params.rtl ?? true;
    const label = isRtl ? chargeTitleMap[params.chargeType].ar : chargeTitleMap[params.chargeType].en;

    const entry: TableLedgerEntry & Partial<FinanceRecord> = {
      id: canonicalLedgerId,
      sourcePropertyChargeId: params.scheduleId,
      sourcePropertyChargeType: params.chargeType,
      ...(params.chargeType === 'downPayment' ? { sourceDownPaymentId: params.scheduleId } : {}),
      title: `${label} · ${head.title}`,
      amount: formatAmountForCurrency(debitAmount, accCur),
      currency: accCur,
      date: dateIso,
      status: 'completed',
      details: isRtl
        ? `سداد ${label} للعقار (${head.title}) من ${params.account.title}`
        : `Payment for ${label} (${head.title}) from ${params.account.title}`,
      related: head.related || head.title,
      kind: 'expense',
      category: label,
      accountId: params.account.id,
      accountName: params.account.title,
      updatedAt: nowIso,
    };

    const upserted = upsertMoneyEntry(
      nextMoney,
      entry,
      (m) =>
        m.id === canonicalLedgerId ||
        (m.sourcePropertyChargeId === params.scheduleId && m.sourcePropertyChargeType === params.chargeType) ||
        (params.chargeType === 'downPayment' && m.sourceDownPaymentId === params.scheduleId) ||
        m.sourceSalaryId === planId ||
        (params.chargeType === 'downPayment' && m.sourceSalaryId === legacyDpPlanId),
    );
    nextMoney = upserted.nextMoney;
    removedMoneyIds = upserted.removedIds;
  } else if (!params.paid) {
    nextMoney = workspace.money.filter((m) => {
      const matches =
        m.id === canonicalLedgerId ||
        (m.sourcePropertyChargeId === params.scheduleId && m.sourcePropertyChargeType === params.chargeType) ||
        (params.chargeType === 'downPayment' && m.sourceDownPaymentId === params.scheduleId) ||
        m.sourceSalaryId === planId ||
        (params.chargeType === 'downPayment' && m.sourceSalaryId === legacyDpPlanId);
      if (matches) {
        removedMoneyIds.push(m.id);
        return false;
      }
      return true;
    });
  }

  return {
    nextWorkspace: {
      ...workspace,
      installments: nextInstallments,
      wealth: nextWealth,
      money: nextMoney,
    },
    removedMoneyIds,
    ledgerEntryId: params.paid && params.account ? canonicalLedgerId : undefined,
  };
}

export interface SalaryPlannerPaymentParams {
  sourceRecord: FinanceRecord;
  month: string;
  actualAmount: number;
  /** Installment-currency amount when paying a cross-currency installment */
  installmentCurrencyAmount?: number;
  date: string;
  paymentId?: string;
  isPartial?: boolean;
  settledInFull?: boolean;
  fromAccount?: BankAccountOption | null;
  toAccount?: BankAccountOption | null;
  convertedAmount?: number | null;
  isTransfer?: boolean;
  salaryDay?: number;
  rtl?: boolean;
}

/**
 * Unified atomic payment confirmation for Salary Planner (covers installments, property charges,
 * regular salary rows, and commitments — supporting full and partial payments with zero duplicates).
 */
export function applySalaryPlannerPayment<T extends FinanceRecord>(
  workspace: WorkspacePaymentSlice<T>,
  params: SalaryPlannerPaymentParams,
): PaymentMutationResult<T> {
  const { sourceRecord, month, date, rtl = true, salaryDay = 25 } = params;
  const dateIso = normalizeDateIso(date);
  const nowIso = new Date().toISOString();

  // 1. Linked Installment -> delegate to applyInstallmentPayment (Single Source of Truth)
  if (sourceRecord.sourceInstallmentId) {
    const instRow = workspace.installments.find((r) => r.id === sourceRecord.sourceInstallmentId);
    if (instRow) {
      const rowAmount =
        typeof params.installmentCurrencyAmount === 'number' && params.installmentCurrencyAmount > 0
          ? params.installmentCurrencyAmount
          : params.actualAmount;
      const duplicatePayment = !params.paymentId
        ? (instRow.payments ?? []).find(payment =>
            payment.payer === 'owner' &&
            Math.abs(parseFlexibleNumber(payment.amount || 0) - rowAmount) <= EPSILON &&
            payment.date === dateIso &&
            (payment.accountId || '') === (params.fromAccount?.id || '')
          )
        : undefined;
      const paymentId = params.paymentId || duplicatePayment?.id || `salary-inst-${instRow.id}-${Date.now()}-${month}`;
      return applyInstallmentPayment(workspace, {
        installmentId: instRow.id,
        amount: rowAmount,
        payer: 'owner',
        date: dateIso,
        account: params.fromAccount ?? null,
        accountDebitAmount: params.actualAmount,
        paymentId,
        salaryDay,
        salaryMonthOverride: month,
        rtl,
        settledInFull: params.settledInFull,
      });
    }
  }

  // 2. Linked Property Charge / Down Payment -> delegate to syncPropertyChargePayment
  if (sourceRecord.sourcePropertyChargeId && sourceRecord.sourcePropertyChargeType) {
    return syncPropertyChargePayment(workspace, {
      scheduleId: sourceRecord.sourcePropertyChargeId,
      chargeType: sourceRecord.sourcePropertyChargeType,
      paid: true,
      date: dateIso,
      amount: params.installmentCurrencyAmount ?? params.actualAmount,
      account: params.fromAccount ?? null,
      accountDebitAmount: params.actualAmount,
      month,
      rtl,
    });
  }
  if (sourceRecord.sourceDownPaymentId) {
    return syncPropertyChargePayment(workspace, {
      scheduleId: sourceRecord.sourceDownPaymentId,
      chargeType: 'downPayment',
      paid: true,
      date: dateIso,
      amount: params.installmentCurrencyAmount ?? params.actualAmount,
      account: params.fromAccount ?? null,
      accountDebitAmount: params.actualAmount,
      month,
      rtl,
    });
  }

  // 3. Regular salary / commitment row
  const isIncome = sourceRecord.plannerType === 'income';
  const existingRow = workspace.salary.find((row) => row.id === sourceRecord.id) ?? workspace.commitments.find((row) => row.id === sourceRecord.id);
  const plannedAmount = Math.max(0, parseFlexibleNumber(existingRow?.amount ?? sourceRecord.originalAmount ?? sourceRecord.amount ?? 0));
  const rowCur = (existingRow?.currency || sourceRecord.originalCurrency || sourceRecord.currency || params.fromAccount?.currency || 'KWD').toUpperCase();
  const fromAccCur = (params.fromAccount?.currency || rowCur).toUpperCase();
  const safeDebit = Math.max(0, roundAmount(Number(params.actualAmount) || 0));
  const hasCrossCurrencyStorageAmount =
    typeof params.installmentCurrencyAmount === 'number' &&
    Number.isFinite(params.installmentCurrencyAmount) &&
    params.installmentCurrencyAmount > 0 &&
    rowCur !== fromAccCur;
  const safeActual = hasCrossCurrencyStorageAmount
    ? Math.max(0, roundAmount(params.installmentCurrencyAmount!))
    : safeDebit;
  const previousOccurrence = existingRow?.occurrences?.[month];
  const legacyPrevious: NonNullable<NonNullable<FinanceRecord['occurrences']>[string]['payments']> =
    previousOccurrence && !previousOccurrence.payments?.length && parseFlexibleNumber(previousOccurrence.actualAmount || 0) > 0
      ? [{ id: previousOccurrence.ledgerEntryId || `legacy-${sourceRecord.id}-${month}`, amount: previousOccurrence.actualAmount || '0', date: previousOccurrence.paidDate || dateIso, accountId: previousOccurrence.accountId, ledgerEntryId: previousOccurrence.ledgerEntryId }]
      : [];
  const priorPayments = previousOccurrence?.payments ?? legacyPrevious;
  const duplicatePayment = !params.paymentId
    ? priorPayments.find(payment =>
        Math.abs(parseFlexibleNumber(payment.amount || 0) - safeActual) <= EPSILON &&
        payment.date === dateIso &&
        (payment.accountId || '') === (params.fromAccount?.id || '')
      )
    : undefined;
  const paymentId = params.paymentId || duplicatePayment?.id || `salary-payment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const nextPayment: NonNullable<NonNullable<FinanceRecord['occurrences']>[string]['payments']>[number] = {
    id: paymentId,
    amount: formatAmountForCurrency(safeActual, rowCur),
    date: dateIso,
    ...(params.fromAccount?.id ? { accountId: params.fromAccount.id } : {}),
    ...(params.fromAccount?.id && rowCur !== fromAccCur
      ? { accountCurrency: fromAccCur, accountDebitAmount: formatAmountForCurrency(safeDebit, fromAccCur) }
      : {}),
  };
  const previousPayment = priorPayments.find((payment) => payment.id === paymentId);
  const paymentHistory = safeActual > EPSILON
    ? priorPayments.some(payment => payment.id === paymentId)
      ? priorPayments.map(payment => payment.id === paymentId ? nextPayment : payment)
      : [...priorPayments, nextPayment]
    : priorPayments;
  const totalPaid = roundAmount(paymentHistory.reduce((sum, payment) => sum + parseFlexibleNumber(payment.amount || 0), 0));
  const rowEps = rowCur === 'EGP' ? 0.5 : EPSILON;
  const isSettled = Boolean(params.settledInFull || totalPaid >= plannedAmount - rowEps);
  const targetStatus = isSettled ? (isIncome ? 'received' : 'paid') : 'partial';
  const formattedActual = formatAmountForCurrency(totalPaid, rowCur);
  const lockKwdFX = fromAccCur === 'KWD' && rowCur !== 'KWD' && safeDebit > EPSILON;
  const nextLockedKwdAmount = lockKwdFX
    ? (
        Math.max(
          0,
          parseFlexibleNumber(previousOccurrence?.lockedKwdAmount || 0) -
            (previousPayment?.accountCurrency === 'KWD'
              ? parseFlexibleNumber(previousPayment.accountDebitAmount || 0)
              : 0),
        ) + safeDebit
      ).toFixed(3)
    : previousOccurrence?.lockedKwdAmount;
  const nextLockedFxRate =
    lockKwdFX && safeActual > EPSILON ? safeActual / safeDebit : previousOccurrence?.lockedFxRate;

  let nextMoney = workspace.money;
  let removedMoneyIds: string[] = [];
  let ledgerEntryId: string | undefined;

  if (params.fromAccount && safeDebit > EPSILON) {
    const mode: 'income' | 'expense' | 'transfer' = params.isTransfer && params.toAccount
      ? 'transfer'
      : isIncome
        ? 'income'
        : 'expense';
    const entry = buildSalaryTableLedgerEntry({
      sourceSalaryId: sourceRecord.id,
      paymentId,
      month,
      title: sourceRecord.title,
      category: sourceRecord.plannerCategory || sourceRecord.category || '',
      mode,
      amount: safeDebit,
      date: dateIso,
      fromAccount: params.fromAccount,
      toAccount: params.toAccount ?? null,
      convertedAmount: params.convertedAmount ?? null,
      rtl,
    });
    ledgerEntryId = entry.id;
    const upserted = upsertMoneyEntry(
      nextMoney,
      entry,
      (m) =>
        m.id === entry.id,
    );
    nextMoney = upserted.nextMoney;
    removedMoneyIds = upserted.removedIds;
  }

  const updateCollection = (rows: T[]): T[] =>
    rows.map((row) => {
      if (row.id !== sourceRecord.id) return row;
      const isOnce = !row.recurrence || row.recurrence === 'once';
      const hasNewAmount = safeActual > EPSILON;
      const nextOcc = {
        ...(row.occurrences ?? {}),
        [month]: {
          status: targetStatus,
          actualAmount: formattedActual,
          payments: ledgerEntryId ? paymentHistory.map(payment => payment.id === paymentId ? { ...payment, ledgerEntryId } : payment) : paymentHistory,
          paidDate: hasNewAmount ? dateIso : previousOccurrence?.paidDate || dateIso,
          ...(nextLockedKwdAmount ? { lockedKwdAmount: nextLockedKwdAmount } : {}),
          ...(nextLockedFxRate ? { lockedFxRate: nextLockedFxRate } : {}),
          ...(hasNewAmount
            ? {
                ...(params.fromAccount?.id ? { accountId: params.fromAccount.id } : {}),
                ...(params.toAccount?.id ? { toAccountId: params.toAccount.id } : {}),
                ...(ledgerEntryId ? { ledgerEntryId } : {}),
              }
            : {
                ...(previousOccurrence?.accountId ? { accountId: previousOccurrence.accountId } : {}),
                ...(previousOccurrence?.toAccountId ? { toAccountId: previousOccurrence.toAccountId } : {}),
                ...(previousOccurrence?.ledgerEntryId ? { ledgerEntryId: previousOccurrence.ledgerEntryId } : {}),
              }),
        },
      };
      return {
        ...row,
        occurrences: nextOcc,
        ...(isOnce
          ? {
              status: targetStatus,
              actualAmount: formattedActual,
              paidDate: hasNewAmount ? dateIso : previousOccurrence?.paidDate || row.paidDate || dateIso,
              ...(hasNewAmount && params.fromAccount?.id ? { accountId: params.fromAccount.id } : {}),
            }
          : {}),
        updatedAt: nowIso,
      } as T;
    });

  return {
    nextWorkspace: {
      ...workspace,
      salary: updateCollection(workspace.salary),
      commitments: updateCollection(workspace.commitments),
      money: nextMoney,
    },
    removedMoneyIds,
    ledgerEntryId,
  };
}

/**
 * Unified atomic reversal/undo for Salary Planner (handles installments, property charges,
 * regular salary rows, and commitments, removing linked bank ledger entries cleanly).
 */
export function reverseSalaryPlannerPayment<T extends FinanceRecord>(
  workspace: WorkspacePaymentSlice<T>,
  params: { sourceRecord: FinanceRecord; month: string; salaryDay?: number },
): PaymentMutationResult<T> {
  const { sourceRecord, month, salaryDay = 25 } = params;
  const nowIso = new Date().toISOString();

  // 1. Linked Installment -> reverse owner payment via SSoT
  if (sourceRecord.sourceInstallmentId) {
    const instRow = workspace.installments.find((r) => r.id === sourceRecord.sourceInstallmentId);
    if (instRow) {
      return reverseInstallmentPayment(workspace, {
        installmentId: instRow.id,
        mode: 'owner',
        salaryDay,
        salaryMonthOverride: month,
      });
    }
  }

  // 2. Linked Property Charge / Down Payment
  if (sourceRecord.sourcePropertyChargeId && sourceRecord.sourcePropertyChargeType) {
    return syncPropertyChargePayment(workspace, {
      scheduleId: sourceRecord.sourcePropertyChargeId,
      chargeType: sourceRecord.sourcePropertyChargeType,
      paid: false,
      month,
    });
  }
  if (sourceRecord.sourceDownPaymentId) {
    return syncPropertyChargePayment(workspace, {
      scheduleId: sourceRecord.sourceDownPaymentId,
      chargeType: 'downPayment',
      paid: false,
      month,
    });
  }

  // 3. Regular salary / commitment row
  const existingRow =
    workspace.salary.find((r) => r.id === sourceRecord.id) ??
    workspace.commitments.find((r) => r.id === sourceRecord.id);
  const existingOcc = existingRow?.occurrences?.[month];
  const occLedgerId = existingOcc?.ledgerEntryId;
  const isIncome = (existingRow?.plannerType ?? sourceRecord.plannerType) === 'income';

  const revertCollection = (rows: T[]): T[] =>
    rows.map((row) => {
      if (row.id !== sourceRecord.id) return row;
      const nextOccurrences = { ...(row.occurrences ?? {}) };
      delete nextOccurrences[month];
      const isOnce = !row.recurrence || row.recurrence === 'once';
      return {
        ...row,
        occurrences: nextOccurrences,
        ...(isOnce
          ? {
              status: isIncome ? 'expected' : 'due',
              actualAmount: undefined,
              paidDate: undefined,
            }
          : {}),
        updatedAt: nowIso,
      } as T;
    });

  const occurrencePayments = existingOcc?.payments ?? [];
  const occPaymentLedgerIds = new Set(
    occurrencePayments.map((payment) => payment.ledgerEntryId).filter(Boolean) as string[],
  );
  // Legacy payment rows may have lost their source metadata/reference while retaining
  // the deterministic ledger ID generated when the payment was posted.
  const occPaymentFallbackLedgerIds = new Set(
    occurrencePayments
      .filter((payment) => Boolean(payment.id))
      .flatMap((payment) => [
        `salary-expense-${sourceRecord.id}-${month}-${payment.id}`,
        `salary-income-${sourceRecord.id}-${month}-${payment.id}`,
        `salary-transfer-${sourceRecord.id}-${month}-${payment.id}`,
      ]),
  );
  const removedMoneyIds: string[] = [];
  const nextMoney = workspace.money.filter((m) => {
    const matches =
      (occLedgerId && m.id === occLedgerId) ||
      occPaymentLedgerIds.has(m.id) ||
      occPaymentFallbackLedgerIds.has(m.id) ||
      (m.sourceSalaryId === sourceRecord.id && (!m.sourceSalaryMonth || m.sourceSalaryMonth === month));
    if (matches) {
      removedMoneyIds.push(m.id);
      return false;
    }
    return true;
  });

  return {
    nextWorkspace: {
      ...workspace,
      salary: revertCollection(workspace.salary),
      commitments: revertCollection(workspace.commitments),
      money: nextMoney,
    },
    removedMoneyIds,
  };
}

/**
 * Builds projected Commitments rows from Egypt Transfers and Household Expenses stores.
 * - Fixes the regex bug that silently dropped all Egypt items.
 * - Excludes paid one-time Egypt transfers and ALL paid Household expenses from open commitments.
 * - Keeps recurring Egypt transfers as periodic schedules so paid months show "تم الدفع" and due months show "مستحق".
 */
export function buildExternalTableCommitments(params: {
  egyptItems: readonly EgyptTransferItem[];
  householdItems: readonly HouseholdExpenseLike[];
  todayIso?: string;
}): ProjectedCommitmentRow[] {
  const todayIso = normalizeDateIso(params.todayIso);
  const currentMonth = todayIso.slice(0, 7);
  const list: ProjectedCommitmentRow[] = [];

  for (const item of params.egyptItems) {
    const recurrence = getItemRecurrence(item);
    const startMonth = normalizeStartMonth(item);
    if (!/^\d{4}-\d{2}$/.test(startMonth)) continue;

    const amt = Math.max(0, Math.round(Number(item.amountEgp) || 0));
    if (amt <= 0) continue;

    const dueDayNum = Number((item.date || '').slice(8, 10));
    const dueDay = Number.isFinite(dueDayNum) && dueDayNum >= 1 && dueDayNum <= 31 ? dueDayNum : 1;
    const dueDate = item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : `${startMonth}-${String(Math.min(28, dueDay)).padStart(2, '0')}`;

    if (recurrence === 'once') {
      const resolved = resolveEgyptItemForMonth(item, startMonth);
      // Display rule: Paid transfer does NOT reappear as a due commitment
      if (!resolved || resolved.isPaid) continue;

      list.push({
        id: `egypt-commit-${item.id}`,
        title: item.title || 'مصروف مصر',
        amount: String(Math.max(0, amt - resolved.actualEgp)),
        currency: 'EGP',
        date: dueDate,
        status: resolved.actualEgp > 0 ? 'partial' : dueDate < todayIso ? 'overdue' : 'due',
        details: item.notes || 'من جدول التحويلات ومصاريف مصر',
        related: item.recipient || 'تحويل مصر',
        category: 'تحويل لمصر',
        plannerType: 'commitment',
        plannerCategory: 'مصاريف مصر',
        recurrence: 'once',
        startDate: dueDate,
        dueDay,
        sourceEgyptItemId: item.id,
        sourceEgyptMonth: startMonth,
        sourceModule: 'egypt',
        remainingAmount: Math.max(0, amt - resolved.actualEgp),
        paidAmount: resolved.actualEgp,
      });
    } else {
      // Recurring Egypt transfer -> keep as periodic schedule with real per-month occurrences
      const mappedOccurrences: NonNullable<FinanceRecord['occurrences']> = {};
      if (item.occurrences) {
        for (const [m, occ] of Object.entries(item.occurrences)) {
          if (occ.status === 'paid' || occ.status === 'partial') {
            mappedOccurrences[m] = {
              status: occ.status,
              actualAmount: String(
                typeof occ.actualAmountEgp === 'number' && Number.isFinite(occ.actualAmountEgp)
                  ? Math.round(occ.actualAmountEgp)
                  : amt,
              ),
              paidDate: occ.paidDate,
              accountId: occ.accountId,
              ledgerEntryId: occ.ledgerEntryId,
              payments: occ.payments?.map(payment => ({
                id: payment.id,
                amount: String(payment.amountEgp),
                payer: 'owner' as const,
                date: payment.paidDate,
                ...(payment.accountId ? { accountId: payment.accountId } : {}),
                accountCurrency: payment.accountCurrency,
                accountDebitAmount: String(payment.accountDebitAmount),
              })),
            };
          }
        }
      }
      const startDate = item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        ? item.date
        : `${startMonth}-${String(Math.min(28, dueDay)).padStart(2, '0')}`;
      const endDate = item.endMonth && /^\d{4}-\d{2}$/.test(item.endMonth)
        ? `${item.endMonth}-28`
        : undefined;

      list.push({
        id: `egypt-commit-${item.id}`,
        title: item.title || 'مصروف مصر',
        amount: String(amt),
        currency: 'EGP',
        date: startDate,
        status: 'due',
        details: item.notes || 'من جدول التحويلات ومصاريف مصر',
        related: item.recipient || 'تحويل مصر',
        category: 'تحويل لمصر',
        plannerType: 'commitment',
        plannerCategory: 'مصاريف مصر',
        recurrence,
        startDate,
        endDate,
        dueDay,
        occurrences: mappedOccurrences,
        sourceEgyptItemId: item.id,
        sourceModule: 'egypt',
        isPeriodicSchedule: true,
      });
    }
  }

  for (const item of params.householdItems) {
    const amt = parseFlexibleNumber(item.amount ?? 0);
    const paidAmount = item.payments?.length
      ? Math.min(amt, sumMoneyValues(item.payments.map(payment => payment.amount)))
      : item.status === 'paid' ? amt : 0;
    // Fully paid household expenses stay in Household history and NEVER appear as open commitments
    if (item.settledInFull || item.status === 'paid' || paidAmount + EPSILON >= amt) continue;
    const remainingAmount = Math.max(0, amt - paidAmount);
    if (remainingAmount <= EPSILON) continue;
    const targetMonth = item.month && /^\d{4}-\d{2}$/.test(item.month)
      ? item.month
      : (item.date || '').slice(0, 7) || currentMonth;
    const dueDate = item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : `${targetMonth}-01`;

    list.push({
      id: `household-commit-${item.id}`,
      title: item.title || 'مصروف البيت',
      amount: String(remainingAmount),
      currency: String(item.currency || 'KWD').toUpperCase(),
      date: dueDate,
      status: paidAmount > EPSILON ? 'partial' : dueDate < todayIso ? 'overdue' : 'due',
      details: item.notes || 'من جدول مصاريف البيت',
      related: item.merchant || 'مصاريف البيت',
      category: 'مصاريف البيت',
      plannerType: 'commitment',
      plannerCategory: 'مصاريف البيت',
      recurrence: 'once',
      startDate: dueDate,
      dueDay: Number(dueDate.slice(8, 10)) || 1,
      sourceHouseholdItemId: item.id,
      sourceModule: 'household',
      remainingAmount,
      paidAmount,
    });
  }

  return list;
}

/**
 * Projects the authoritative list of Commitment records for the Commitments module,
 * enforcing every display rule cleanly from the Single Source of Truth:
 * - Fully paid one-time commitments/salary commitments are excluded from open commitments.
 * - Unpaid / partially paid one-time commitments show remaining amount only.
 * - Periodic schedules (recurring commitments, recurring salary obligations, multi-row installment schedules,
 *   recurring Egypt transfers) stay visible with paid rows marked paid, partial rows showing paid + remaining,
 *   and unpaid rows marked due/overdue.
 * - Manual expenses in `money` ONLY appear when explicitly `status === 'pending'` (never completed/active/paid).
 */
export function buildCommitmentRecords<T extends FinanceRecord>(params: {
  workspace: WorkspacePaymentSlice<T>;
  externalCommitments?: readonly ProjectedCommitmentRow[];
  salaryDay?: number;
  todayIso?: string;
}): ProjectedCommitmentRow[] {
  const { workspace, externalCommitments = [], salaryDay = 25 } = params;
  const todayIso = normalizeDateIso(params.todayIso);

  // 1. Native commitments (one-time paid excluded; partial shows remaining; recurring kept)
  const nativeCommitments: ProjectedCommitmentRow[] = [];
  for (const row of workspace.commitments) {
    if (row.isDemo) continue;
    const isRecurring = row.recurrence === 'monthly' || row.recurrence === 'yearly';
    if (isRecurring) {
      nativeCommitments.push({
        ...(row as unknown as ProjectedCommitmentRow),
        status: row.status || 'due',
        details: row.details || '',
        related: row.related || '',
        isPeriodicSchedule: true,
        sourceModule: 'commitments',
      });
    } else {
      const resolved = resolveOccurrenceForDueDate(row, row.date || '', salaryDay, todayIso, workspace.money);
      if (resolved.isPaid) continue;
      const cur = (row.currency || 'KWD').toUpperCase();
      nativeCommitments.push({
        ...(row as unknown as ProjectedCommitmentRow),
        amount: formatAmountForCurrency(resolved.remainingAmount, cur),
        status: resolved.status,
        details: row.details || '',
        related: row.related || '',
        sourceModule: 'commitments',
        paidAmount: resolved.paidAmount,
        remainingAmount: resolved.remainingAmount,
      });
    }
  }

  // 2. Salary commitments (one-time paid excluded; partial shows remaining; recurring kept)
  const salaryCommitments: ProjectedCommitmentRow[] = [];
  for (const row of workspace.salary) {
    if (row.isDemo || row.plannerType !== 'commitment') continue;
    const isRecurring = row.recurrence === 'monthly' || row.recurrence === 'yearly';
    if (isRecurring) {
      salaryCommitments.push({
        ...(row as unknown as ProjectedCommitmentRow),
        status: row.status || 'due',
        details: row.details || '',
        related: row.related || '',
        isPeriodicSchedule: true,
        sourceModule: 'salary',
      });
    } else {
      const resolved = resolveOccurrenceForDueDate(row, row.date || '', salaryDay, todayIso, workspace.money);
      if (resolved.isPaid) continue;
      const cur = (row.currency || 'KWD').toUpperCase();
      salaryCommitments.push({
        ...(row as unknown as ProjectedCommitmentRow),
        amount: formatAmountForCurrency(resolved.remainingAmount, cur),
        status: resolved.status,
        details: row.details || '',
        related: row.related || '',
        sourceModule: 'salary',
        paidAmount: resolved.paidAmount,
        remainingAmount: resolved.remainingAmount,
      });
    }
  }

  // 3. Pending manual money expenses ONLY (paid/completed/active expenses NEVER turn into commitments)
  const pendingMoneyExpenses: ProjectedCommitmentRow[] = workspace.money
    .filter((row) => !row.isDemo && row.kind === 'expense' && (row.status || '').trim().toLowerCase() === 'pending')
    .map((row) => {
      const amt = parseFlexibleNumber(row.amount || 0);
      return {
        ...(row as unknown as ProjectedCommitmentRow),
        status: row.date && row.date < todayIso ? 'overdue' : 'due',
        details: row.details || '',
        related: row.related || '',
        sourceModule: 'money' as const,
        paidAmount: 0,
        remainingAmount: amt,
      };
    });

  // 4. Installments — preserve periodic schedules with all rows (paid/partial/due);
  //    exclude fully paid single-row non-periodic installments from open commitments.
  const scheduleRowCounts = new Map<string, number>();
  for (const row of workspace.installments) {
    if (row.isDemo) continue;
    const key = row.scheduleId || row.id;
    scheduleRowCounts.set(key, (scheduleRowCounts.get(key) ?? 0) + 1);
  }

  const installmentCommitments: ProjectedCommitmentRow[] = [];
  for (const row of workspace.installments) {
    if (row.isDemo) continue;
    const scheduleKey = row.scheduleId || row.id;
    const isPeriodic = (scheduleRowCounts.get(scheduleKey) ?? 1) > 1;
    const { share: ownerShare } = resolveInstallmentOwnerShare(row, workspace.wealth);
    const state = computeInstallmentPaymentState(row, ownerShare, todayIso, salaryDay);
    const cur = (row.currency || 'KWD').toUpperCase();

    // Non-periodic one-time installment that is fully paid for owner -> do not show as open due
    if (!isPeriodic && state.isOwnerPaid) continue;

    // For periodic schedules, keep ALL rows so paid installments show "تم الدفع",
    // partial installments show paid + remaining, and unpaid show "مستحق"/"متأخر".
    const displayStatus = state.isOwnerPaid
      ? 'paid'
      : state.isOwnerPartial
        ? 'partial'
        : state.paymentStatus === 'overdue'
          ? 'overdue'
          : 'due';
    const displayAmount = state.isOwnerPaid ? state.ownerAmount : state.ownerRemaining;

    const ownerNote = state.isShared
      ? ` · حصتك ${Math.round(ownerShare * 100)}%`
      : '';
    const partnerNote = state.paymentStatus === 'owner_paid_partner_due'
      ? ` · حصة الشريك متبقية (${formatAmountForCurrency(state.partnerRemaining, cur)})`
      : '';

    installmentCommitments.push({
      ...(row as unknown as ProjectedCommitmentRow),
      id: `installment-commit-${row.id}`,
      sourceInstallmentId: row.id,
      amount: formatAmountForCurrency(displayAmount, cur),
      status: displayStatus,
      details: `${row.details || ''}${ownerNote}${partnerNote}`.trim(),
      related: row.related || row.title,
      category: row.scheduleType === 'property' ? 'أقساط عقار' : 'أقساط',
      plannerType: 'commitment',
      plannerCategory: row.scheduleType === 'property' ? 'أقساط عقار' : 'أقساط',
      recurrence: 'once',
      startDate: row.date,
      dueDay: Number((row.date || '').slice(-2)) || 1,
      isPeriodicSchedule: isPeriodic,
      sourceModule: 'installments',
      paidAmount: state.ownerPaid,
      remainingAmount: state.ownerRemaining,
      fullInstallmentAmount: state.fullAmount,
      ownerShareFraction: ownerShare,
      isOwnerPaidPartnerDue: state.paymentStatus === 'owner_paid_partner_due',
    });
  }

  return [
    ...nativeCommitments,
    ...salaryCommitments,
    ...pendingMoneyExpenses,
    ...installmentCommitments,
    ...externalCommitments,
  ];
}

/**
 * Computes Commitments banner summary totals strictly from UNPAID remaining amounts.
 * Paid items (status === 'paid' | 'received') are never included in due totals.
 */
export function computeCommitmentSummaryTotals(
  occurrences: readonly CommitmentOccurrenceSummaryItem[],
  currentMonth: string,
): {
  thisMonthByCurrency: Record<string, number>;
  futureUnpaidByCurrency: Record<string, number>;
  totalUnpaidByCurrency: Record<string, number>;
} {
  const thisMonthByCurrency: Record<string, number> = {};
  const futureUnpaidByCurrency: Record<string, number> = {};
  const totalUnpaidByCurrency: Record<string, number> = {};

  for (const item of occurrences) {
    if (!isRecordOpen({ status: item.status })) continue;
    const remaining = typeof item.remainingAmount === 'number'
      ? Math.max(0, item.remainingAmount)
      : Math.max(0, item.amount);
    if (remaining <= EPSILON) continue;
    const cur = (item.currency || 'KWD').toUpperCase();

    totalUnpaidByCurrency[cur] = sumMoneyValues([totalUnpaidByCurrency[cur] ?? 0, remaining]);
    if (item.month === currentMonth) {
      thisMonthByCurrency[cur] = sumMoneyValues([thisMonthByCurrency[cur] ?? 0, remaining]);
    } else if (item.month > currentMonth) {
      futureUnpaidByCurrency[cur] = sumMoneyValues([futureUnpaidByCurrency[cur] ?? 0, remaining]);
    }
  }

  return { thisMonthByCurrency, futureUnpaidByCurrency, totalUnpaidByCurrency };
}

/**
 * Helper to apply or reverse an Egypt Transfer payment with bank ledger sync.
 * Used both by tests and to guarantee consistent state transitions.
 */
export function applyEgyptItemPayment(params: {
  items: readonly EgyptTransferItem[];
  itemId: string;
  month: string;
  paid: boolean;
  settledInFull?: boolean;
  actualAmountEgp?: number;
  paidDate?: string;
  account?: BankAccountOption | null;
  debitAmountInAccountCurrency?: number;
  categoryLabel?: string;
  rtl?: boolean;
}): {
  nextItems: EgyptTransferItem[];
  ledgerEntry?: TableLedgerEntry;
  removeFilter?: { ledgerEntryId?: string; sourceEgyptItemId: string; sourceEgyptMonth: string };
} {
  const target = params.items.find((item) => item.id === params.itemId);
  if (!target) return { nextItems: [...params.items] };

  const recurrence = getItemRecurrence(target);
  const nowIso = new Date().toISOString();
  const existingOcc = target.occurrences?.[params.month];

  if (!params.paid) {
    const nextItems = params.items.map((item) => {
      if (item.id !== params.itemId) return item;
      const nextOcc = { ...(item.occurrences ?? {}) };
      delete nextOcc[params.month];
      return {
        ...item,
        status: recurrence === 'once' ? ('planned' as const) : item.status,
        occurrences: nextOcc,
        updatedAt: nowIso,
      };
    });
    return {
      nextItems,
      removeFilter: {
        ledgerEntryId: existingOcc?.ledgerEntryId,
        sourceEgyptItemId: params.itemId,
        sourceEgyptMonth: params.month,
      },
    };
  }

  const paidDate = normalizeDateIso(params.paidDate);
  const priorResolved = resolveEgyptItemForMonth(target, params.month);
  const defaultRemaining = Math.max(0, target.amountEgp - (priorResolved?.actualEgp || 0));
  const actualEgp = Math.max(0, Math.round(params.actualAmountEgp ?? (defaultRemaining > 0 ? defaultRemaining : target.amountEgp)));
  const existingPayments = existingOcc?.payments ?? [];
  const legacyPayment = existingOcc && !existingPayments.length && existingOcc.status === 'paid'
    ? [{
        id: `legacy-${target.id}-${params.month}`,
        amountEgp: Number(existingOcc.actualAmountEgp ?? target.amountEgp) || 0,
        accountDebitAmount: Number(existingOcc.actualAmountEgp ?? target.amountEgp) || 0,
        accountCurrency: 'EGP',
        paidDate: existingOcc.paidDate || target.date,
        accountId: existingOcc.accountId,
        accountName: existingOcc.accountName,
        ledgerEntryId: existingOcc.ledgerEntryId,
      }]
    : [];
  const priorPayments = existingPayments.length ? existingPayments : legacyPayment;
  const duplicatePayment = priorPayments.find(payment =>
    payment.amountEgp === actualEgp &&
    payment.paidDate === paidDate &&
    (payment.accountId || '') === (params.account?.id || '')
  );
  const totalPaidEstimate = priorPayments.reduce((sum, entry) => sum + entry.amountEgp, 0) + actualEgp;
  const isSingleFull = priorPayments.length === 0 && Boolean(params.settledInFull || totalPaidEstimate + 0.5 >= target.amountEgp);
  const paymentId = duplicatePayment?.id || `egypt-payment-${target.id}-${Date.now()}-${priorPayments.length + 1}`;
  let ledgerEntry: TableLedgerEntry | undefined;

  const hasPositivePayment = actualEgp > 0 || !params.settledInFull;
  if (params.account && hasPositivePayment) {
    ledgerEntry = buildEgyptExpenseLedgerEntry({
      itemId: target.id,
      ...(isSingleFull ? {} : { paymentId }),
      month: params.month,
      title: target.title,
      categoryLabel: params.categoryLabel || target.category,
      recipient: target.recipient,
      amountEgp: actualEgp,
      debitAmountInAccountCurrency: params.debitAmountInAccountCurrency ?? actualEgp,
      date: paidDate,
      account: params.account,
      rtl: params.rtl ?? true,
    });
  }

  const nextPayment = {
    id: paymentId,
    amountEgp: actualEgp,
    accountDebitAmount: params.debitAmountInAccountCurrency ?? actualEgp,
    accountCurrency: params.account?.currency || 'EGP',
    paidDate,
    ...(params.account ? { accountId: params.account.id, accountName: params.account.title } : {}),
    ...(ledgerEntry ? { ledgerEntryId: ledgerEntry.id } : {}),
  };
  const payments = !hasPositivePayment
    ? priorPayments
    : priorPayments.some(entry => entry.id === paymentId)
      ? priorPayments.map(entry => entry.id === paymentId ? nextPayment : entry)
      : [...priorPayments, nextPayment];
  const totalPaid = payments.reduce((sum, entry) => sum + entry.amountEgp, 0);
  const isFull = Boolean(params.settledInFull || totalPaid + 0.5 >= target.amountEgp);

  const nextItems = params.items.map((item) => {
    if (item.id !== params.itemId) return item;
    return {
      ...item,
      status: recurrence === 'once' ? (isFull ? ('paid' as const) : ('planned' as const)) : item.status,
      occurrences: {
        ...(item.occurrences ?? {}),
        [params.month]: {
          ...(existingOcc ?? {}),
          status: isFull ? ('paid' as const) : ('partial' as const),
          ...(isFull ? { settledInFull: Boolean(params.settledInFull || totalPaid + 0.5 >= item.amountEgp) } : {}),
          payments,
          actualAmountEgp: totalPaid,
          paidDate: hasPositivePayment ? paidDate : existingOcc?.paidDate || paidDate,
          ...(params.account && ledgerEntry
            ? {
                accountId: params.account.id,
                accountName: params.account.title,
                ledgerEntryId: ledgerEntry.id,
              }
            : {}),
        },
      },
      updatedAt: nowIso,
    };
  });

  return { nextItems, ledgerEntry };
}

/**
 * Helper to apply or reverse a Household Expense payment with bank ledger sync.
 */
export function applyHouseholdItemPayment<T extends HouseholdExpenseLike>(params: {
  items: readonly T[];
  itemId: string;
  paid: boolean;
  settledInFull?: boolean;
  paidDate?: string;
  account?: BankAccountOption | null;
  amount?: number;
  amountInAccountCurrency?: number;
  categoryLabel?: string;
  rtl?: boolean;
}): {
  nextItems: T[];
  ledgerEntry?: TableLedgerEntry;
  removeFilter?: { ledgerEntryId?: string; sourceHouseholdItemId: string };
} {
  const target = params.items.find((item) => item.id === params.itemId);
  if (!target) return { nextItems: [...params.items] };

  if (!params.paid) {
    const nextItems = params.items.map((item) =>
      item.id === params.itemId
        ? ({
            ...item,
            status: 'planned',
            settledInFull: undefined,
            payments: undefined,
            accountId: undefined,
            accountName: undefined,
            ledgerEntryId: undefined,
          } as T)
        : item,
    );
    return {
      nextItems,
      removeFilter: {
        ledgerEntryId: target.ledgerEntryId,
        sourceHouseholdItemId: params.itemId,
      },
    };
  }

  const paidDate = normalizeDateIso(params.paidDate || target.date);
  const itemAmt = parseFlexibleNumber(target.amount ?? 0);
  const priorPayments = target.payments ?? [];
  const priorPaid = priorPayments.length
    ? sumMoneyValues(priorPayments.map(p => p.amount))
    : target.status === 'paid'
      ? itemAmt
      : 0;
  const remainingAmt = Math.max(0, itemAmt - priorPaid);
  const paidItemAmount = roundAmount(
    typeof params.amount === 'number' && Number.isFinite(params.amount)
      ? Math.max(0, params.amount)
      : remainingAmt > EPSILON
        ? remainingAmt
        : itemAmt,
  );
  const debitInAccCurrency = roundAmount(
    params.amountInAccountCurrency ?? paidItemAmount,
  );
  const duplicatePayment = priorPayments.find(payment =>
    Math.abs(parseFlexibleNumber(payment.amount) - paidItemAmount) <= EPSILON &&
    payment.date === paidDate &&
    (payment.accountId || '') === (params.account?.id || '')
  );
  const isSingleFull = priorPayments.length === 0 && Boolean(params.settledInFull || paidItemAmount + EPSILON >= itemAmt);
  const paymentId = duplicatePayment?.id || `hh-payment-${target.id}-${Date.now()}-${priorPayments.length + 1}`;
  let ledgerEntry: TableLedgerEntry | undefined;
  const hasPositivePayment = paidItemAmount > EPSILON || !params.settledInFull;
  if (params.account && hasPositivePayment) {
    ledgerEntry = buildHouseholdExpenseLedgerEntry({
      itemId: target.id,
      ...(isSingleFull ? {} : { paymentId }),
      month: target.month || paidDate.slice(0, 7),
      title: target.title || 'مصروف البيت',
      categoryLabel: params.categoryLabel || target.category || 'مصاريف البيت',
      merchant: target.merchant,
      amountInAccountCurrency: debitInAccCurrency,
      date: paidDate,
      account: params.account,
      rtl: params.rtl ?? true,
    });
  }

  const payment = {
    id: paymentId,
    amount: paidItemAmount,
    accountDebitAmount: debitInAccCurrency,
    accountCurrency: params.account?.currency || String(target.currency || 'KWD').toUpperCase(),
    ...(params.account ? { accountId: params.account.id, accountName: params.account.title } : {}),
    date: paidDate,
    ...(ledgerEntry ? { ledgerEntryId: ledgerEntry.id } : {}),
  };
  const paymentHistory = !hasPositivePayment
    ? priorPayments
    : priorPayments.some(entry => entry.id === paymentId)
      ? priorPayments.map(entry => entry.id === paymentId ? payment : entry)
      : [...priorPayments, payment];
  const totalPaid = sumMoneyValues(paymentHistory.map(entry => entry.amount));
  const isFull = Boolean(params.settledInFull || totalPaid + EPSILON >= itemAmt);

  const nextItems = params.items.map((item) =>
    item.id === params.itemId
      ? ({
          ...item,
          status: isFull ? 'paid' : 'planned',
          ...(isFull && params.settledInFull ? { settledInFull: true } : { settledInFull: undefined }),
          payments: paymentHistory,
          date: hasPositivePayment ? paidDate : item.date || paidDate,
          ...(params.account && ledgerEntry
            ? {
                accountId: params.account.id,
                accountName: params.account.title,
                ledgerEntryId: ledgerEntry.id,
              }
            : {}),
        } as T)
      : item,
  );

  return { nextItems, ledgerEntry };
}

/**
 * Merges Household Expenses (`مصاريف البيت`) paid & remaining amounts for `targetMonth`
 * into the resolved Salary Planner month items without modifying account balances twice.
 */
export function applyHouseholdExpensesToSalaryMonthItems<T extends FinanceRecord>({
  monthItems,
  summary,
  targetMonth,
  currencyFilter,
}: {
  monthItems: readonly T[];
  summary: HouseholdMonthSummary | null | undefined;
  targetMonth: string;
  currencyFilter?: string;
}): T[] {
  if (currencyFilter && currencyFilter !== 'KWD') {
    return [...monthItems];
  }

  const customLinkSet =
    Array.isArray(summary?.linkedSalaryIds) && summary.linkedSalaryIds.length > 0
      ? new Set(summary.linkedSalaryIds)
      : null;

  const isCommitmentCandidate = (row: T) =>
    row.plannerType === 'commitment' && row.kind !== 'expense' && (row.currency || 'KWD').toUpperCase() === 'KWD';

  const customMatched = customLinkSet
    ? monthItems.filter(
        row =>
          isCommitmentCandidate(row) &&
          (customLinkSet.has(row.id) || Boolean(row.sourceSalaryId && customLinkSet.has(row.sourceSalaryId))),
      )
    : [];
  const fallbackMatched = monthItems.filter(
    row =>
      isCommitmentCandidate(row) &&
      isHouseholdBudgetCandidate(row.title, row.plannerCategory || row.category),
  );
  const matchedRows = customMatched.length > 0 ? customMatched : fallbackMatched;
  const managedIds = new Set(matchedRows.map(row => row.id));
  const managedMonthItems = monthItems.map(row =>
    managedIds.has(row.id) ? ({ ...row, isHouseholdManaged: true } as T) : row,
  );

  if (!summary) {
    return managedMonthItems;
  }
  const hasAnyHouseholdActivity =
    summary.totalPaidKwd > EPSILON || summary.totalUnpaidKwd > EPSILON;
  if (!hasAnyHouseholdActivity) {
    return managedMonthItems;
  }

  if (matchedRows.length === 0) {
    const plannedTotal = roundAmount(summary.totalPaidKwd + summary.totalUnpaidKwd);
    const paidTotal = roundAmount(summary.totalPaidKwd);
    const unpaidTotal = roundAmount(summary.totalUnpaidKwd);
    const status = unpaidTotal > EPSILON ? (paidTotal > EPSILON ? 'partial' : 'expected') : 'paid';
    const syntheticRow = {
      id: `household-synced-${targetMonth}`,
      title: 'مصاريف البيت',
      amount: plannedTotal.toFixed(3),
      actualAmount: paidTotal > EPSILON ? paidTotal.toFixed(3) : undefined,
      currency: 'KWD',
      date: `${targetMonth}-28`,
      startDate: `${targetMonth}-28`,
      dueDay: 28,
      status,
      details: 'مدرج تلقائياً من جدول مصاريف البيت',
      related: 'household-expenses-module',
      plannerType: 'commitment',
      plannerCategory: 'مصاريف البيت',
      recurrence: 'once',
      accountId: summary.hasBankPosted ? summary.primaryAccountId || 'household-expenses-module' : undefined,
      isSyntheticHouseholdRow: true,
      householdSyncedPaidKwd: paidTotal,
      householdSyncedUnpaidKwd: unpaidTotal,
      householdDirectPaidKwd: 0,
      householdDirectSettled: unpaidTotal <= EPSILON && paidTotal > EPSILON,
    } as unknown as T;
    return [...managedMonthItems, syntheticRow];
  }

  const carRows = matchedRows.filter(
    row =>
      isHouseholdCarCandidate(row.title, row.plannerCategory || row.category) &&
      !isHouseholdHomeCandidate(row.title, row.plannerCategory || row.category),
  );
  const homeRows = matchedRows.filter(row => !carRows.includes(row));
  const useSplitBuckets = carRows.length > 0 && homeRows.length > 0;

  type RowAllocation = {
    syncedPaid: number;
    syncedUnpaid: number;
    syncedExcess: number;
    hasBankPosted: boolean;
    primaryAccountId?: string;
  };
  const allocationById = new Map<string, RowAllocation>();

  const allocateGroup = (
    rows: T[],
    groupPaid: number,
    groupUnpaid: number,
    groupBankPosted: boolean,
    groupAccountId?: string,
  ) => {
    if (!rows.length) return;
    let remPaid = Math.max(0, groupPaid);
    let remUnpaid = Math.max(0, groupUnpaid);
    rows.forEach(row => {
      const planned = Math.max(0, parseFlexibleNumber(row.amount || 0));
      // A household summary can include spending beyond this Salary Planner row.
      // Never allocate more paid/unpaid than the row's own planned amount.
      const allocPaid = roundAmount(Math.min(remPaid, planned));
      remPaid = Math.max(0, roundAmount(remPaid - allocPaid));
      const capLeft = Math.max(0, roundAmount(planned - allocPaid));
      const allocUnpaid = roundAmount(Math.min(remUnpaid, capLeft));
      remUnpaid = Math.max(0, roundAmount(remUnpaid - allocUnpaid));
      allocationById.set(row.id, {
        syncedPaid: allocPaid,
        syncedUnpaid: allocUnpaid,
        syncedExcess: 0,
        hasBankPosted: groupBankPosted && allocPaid > EPSILON,
        primaryAccountId: groupAccountId,
      });
    });
    // Keep any amount paid above all linked Salary Planner budgets visible.
    // Attach the excess to the final matched row so it is shown exactly once.
    if (remPaid > EPSILON) {
      const lastRow = rows[rows.length - 1];
      const lastAllocation = allocationById.get(lastRow.id);
      allocationById.set(lastRow.id, {
        syncedPaid: lastAllocation?.syncedPaid ?? 0,
        syncedUnpaid: lastAllocation?.syncedUnpaid ?? 0,
        syncedExcess: roundAmount(remPaid),
        hasBankPosted: lastAllocation?.hasBankPosted ?? false,
        primaryAccountId: lastAllocation?.primaryAccountId ?? groupAccountId,
      });
    }
  };

  if (useSplitBuckets) {
    allocateGroup(homeRows, summary.homePaidKwd, summary.homeUnpaidKwd, summary.homeHasBankPosted, summary.homePrimaryAccountId);
    allocateGroup(carRows, summary.carPaidKwd, summary.carUnpaidKwd, summary.carHasBankPosted, summary.carPrimaryAccountId);
  } else {
    allocateGroup(matchedRows, summary.totalPaidKwd, summary.totalUnpaidKwd, summary.hasBankPosted, summary.primaryAccountId);
  }

  return managedMonthItems.map((row) => {
    const alloc = allocationById.get(row.id);
    if (!alloc || (alloc.syncedPaid <= EPSILON && alloc.syncedUnpaid <= EPSILON && alloc.syncedExcess <= EPSILON)) {
      return row;
    }

    const occ = row.occurrences?.[targetMonth];
    // Household candidate rows are a read-only mirror of Household Expenses.
    // Ignore legacy Salary Planner occurrence payments here: those amounts may
    // represent the same household spending and adding them to alloc.syncedPaid
    // double-counts the exact payments already recorded in the source module.
    const directSettled = false;
    const directPaid = 0;
    const combinedPaid = roundAmount(alloc.syncedPaid);
    const plannedAmt = Math.max(0, parseFlexibleNumber(row.amount || 0));

    const isSettled =
      directSettled || (combinedPaid >= plannedAmt - EPSILON && alloc.syncedUnpaid <= EPSILON);
    const nextStatus = isSettled ? 'paid' : combinedPaid > EPSILON ? 'partial' : row.status;
    const nextActual =
      combinedPaid > EPSILON
        ? combinedPaid.toFixed(3)
        : isSettled
          ? plannedAmt.toFixed(3)
          : row.actualAmount;

    return {
      ...row,
      status: nextStatus,
      actualAmount: nextActual,
      accountId:
        row.accountId ||
        occ?.accountId ||
        (alloc.hasBankPosted ? alloc.primaryAccountId || 'household-expenses-module' : undefined),
      householdSyncedPaidKwd: alloc.syncedPaid,
      householdSyncedUnpaidKwd: alloc.syncedUnpaid,
      householdSyncedExcessKwd: alloc.syncedExcess,
      householdDirectPaidKwd: directPaid,
      householdDirectSettled: directSettled,
    } as T;
  });
}

/**
 * Convenience selector combining computePropertyFinancials + computePropertyCompletionState
 * so Assets, Installment Schedules, and Dashboard always share identical numbers.
 */
export function computeAssetPaymentSummary(
  asset: FinanceRecord | undefined,
  linkedInstallments: FinanceRecord[],
): PropertyFinancialSummary & PropertyCompletionState {
  const summary = computePropertyFinancials(asset, linkedInstallments);
  const completion = computePropertyCompletionState(summary);
  return { ...summary, ...completion };
}
