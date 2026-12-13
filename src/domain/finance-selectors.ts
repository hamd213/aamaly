import { parseFlexibleNumber } from './money';

function localIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface FinanceRecord {
  id: string;
  title: string;
  amount: string;
  currency: string;
  date: string;
  openingBalance?: string;
  bankName?: string;
  accountNumber?: string;
  country?: 'EG' | 'KW';
  paymentMethod?: string;
  status?: string;
  details?: string;
  related?: string;
  isDemo?: boolean;
  kind?: string;
  category?: string;
  accountId?: string;
  accountName?: string;
  fromAccount?: string;
  toAccount?: string;
  fromAccountId?: string;
  toAccountId?: string;
  toCurrency?: string;
  convertedAmount?: string;
  transferFee?: string;
  scheduleId?: string;
  principalAmount?: string;
  feeAmount?: string;
  scheduleType?: 'property' | 'association' | 'other';
  rowType?: 'regular' | 'annual' | 'maintenance';
  assetId?: string;
  area?: string;
  pricePerMeter?: string;
  downPayment?: string;
  downPaymentDate?: string;
  downPaymentStatus?: 'paid' | 'upcoming';
  maintenanceDeposit?: string;
  maintenanceDate?: string;
  maintenanceDepositStatus?: 'paid' | 'upcoming';
  adminFees?: string;
  adminFeesDate?: string;
  adminFeesStatus?: 'paid' | 'upcoming';
  insuranceFee?: string;
  insuranceDate?: string;
  insuranceStatus?: 'paid' | 'upcoming';
  ownershipSharePercent?: string;
  assetType?: 'property' | 'vehicle' | 'gold' | 'investment' | 'other';
  partnerName?: string;
  liabilityAmount?: string;
  plannerType?: 'income' | 'commitment';
  plannerCategory?: string;
  recurrence?: 'monthly' | 'yearly' | 'once';
  startDate?: string;
  endDate?: string;
  dueDay?: number;
  priority?: 'essential' | 'important' | 'flexible';
  paidDate?: string;
  actualAmount?: string;
  goalSavedAmount?: string;
  goalDeadline?: string;
  sourceGoalId?: string;
  sourceSalaryId?: string;
  sourceSalaryMonth?: string;
  sourceInstallmentId?: string;
  sourceInstallmentPaymentId?: string;
  sourceDownPaymentId?: string;
  sourceEgyptItemId?: string;
  sourceEgyptMonth?: string;
  sourceHouseholdItemId?: string;
  householdSyncedExcessKwd?: number;
  occurrences?: Record<
    string,
    {
      status: string;
      actualAmount?: string;
      paidDate?: string;
      accountId?: string;
      toAccountId?: string;
      ledgerEntryId?: string;
      lockedKwdAmount?: string;
      lockedFxRate?: number;
      payments?: { id: string; amount: string; date: string; payer?: 'owner' | 'partner'; accountId?: string; ledgerEntryId?: string; accountCurrency?: string; accountDebitAmount?: string }[];
    }
  >;
  tranches?: { id: string; amount: string; date: string; status: 'expected' | 'collected'; actualDate?: string }[];
  payments?: {
    id: string;
    amount: string;
    payer: 'owner' | 'partner';
    date: string;
    accountId?: string;
    accountCurrency?: string;
    accountDebitAmount?: string;
  }[];
  settledInFull?: boolean;
  originalAmount?: string;
  originalCurrency?: string;
  originalActualAmount?: string;
  sourceCardMoveId?: string;
  sourceCardId?: string;
  sourceCardFeeType?: 'monthly+annual' | 'one-time';
  sourcePropertyChargeId?: string;
  sourcePropertyChargeType?: 'downPayment' | 'adminFees' | 'insurance' | 'maintenanceDeposit';
  bankSmsFingerprint?: string;
  bankSmsImported?: boolean;
  bankStatementFingerprint?: string;
  bankStatementImported?: boolean;
  accountingType?: 'personal_expense' | 'personal_income' | 'person' | 'company' | 'custody' | 'person_receivable' | 'person_payable' | 'company_receivable' | 'company_advance' | 'internal_transfer' | 'unclassified';
  movementDirection?: 'in' | 'out';
  counterpartyId?: string;
  counterpartyName?: string;
  counterpartyType?: 'person' | 'company' | 'custody';
  entityType?: 'person' | 'company';
  bankStatementBalance?: number;
  bankStatementId?: string;
  balanceEffect?: 'live' | 'statement_only';
  isSyntheticHouseholdRow?: boolean;
  isHouseholdManaged?: boolean;
  householdSyncedPaidKwd?: number;
  householdSyncedUnpaidKwd?: number;
  householdDirectPaidKwd?: number;
  householdDirectSettled?: boolean;
}

export interface CreditCardAccountLite {
  id: string;
  bank: string;
  limit: number;
  repayment: 'full' | 'capped';
  monthlyCap: number;
  monthlyFee?: number;
  annualFee?: number;
  annualFeeMonth?: number;
  oneTimeFee?: number;
  oneTimeFeeDate?: string;
  active?: boolean;
}

export interface KfhCommitmentAllocation {
  commitmentId: string;
  previousStatus: string;
  previousAmount: string;
  previousActualAmount?: string;
  previousPaidDate?: string;
  previousAccountId?: string;
  previousPrincipalAmount?: string;
  previousFeeAmount?: string;
  appliedAmount: number;
  appliedPrincipalAmount?: number;
  appliedFeeAmount?: number;
}

export interface CreditCardMoveLite {
  id: string;
  cardId: string;
  kind: 'purchase' | 'payment' | 'cash_advance' | 'transfer_in';
  amount: number;
  date: string;
  note?: string;
  updatedAt?: string;
  accountId?: string;
  counterpartyName?: string;
  counterpartyId?: string;
  transferPairId?: string;
  kfhAllocations?: KfhCommitmentAllocation[];
}

export interface CreditCardStore {
  cards: CreditCardAccountLite[];
  moves: CreditCardMoveLite[];
}

export interface AccountBalanceItem {
  id: string;
  title: string;
  kind: string;
  currency: string;
  opening: number;
  balance: number;
}

export interface PropertyFinancialSummary {
  propertyValue: number;
  downPayment: number;
  downPaymentPaid: number;
  maintenanceDeposit: number;
  maintenancePaid: number;
  adminFees: number;
  adminFeesPaid: number;
  insuranceFee: number;
  insurancePaid: number;
  hasExplicitMaintenanceRow: boolean;
  installmentsTotal: number;
  installmentsPaidTotal: number;
  totalCost: number;
  totalPaid: number;
  totalRemaining: number;
  ownerShare: number;
  ownerPaidInstallments: number;
  ownerTotalCost: number;
  ownerTotalPaid: number;
  ownerLiability: number;
}

export interface SalaryMonthKpis {
  openingBalance: number;
  expectedIncomeTotal: number;
  unreceivedIncome: number;
  receivedIncome: number;
  unpostedReceivedIncome: number;
  expectedCommitments: number;
  plannedCommitmentsTotal: number;
  activeCommitmentsTotal: number;
  paidCommitments: number;
  unpostedPaidCommitments: number;
  totalExpectedAvailable: number;
  expectedRemaining: number;
  actualRemaining: number;
}

export interface SalaryVarianceRow {
  key: string;
  title: string;
  category: string;
  plannerType: 'income' | 'commitment';
  currency: string;
  plannedAmount: number;
  actualAmount: number;
  /**
   * Income: actual - planned (+ means received more than planned, - means shortfall/unreceived).
   * Commitment: planned - actual (+ means saved or still unpaid, - means overspent).
   */
  variance: number;
  status: 'matched' | 'saved' | 'overspent' | 'surplus' | 'shortfall' | 'pending' | 'unplanned';
  isPosted: boolean;
  isUnplanned?: boolean;
}

export interface SalaryVarianceSummary {
  currency: string;
  openingBalance: number;
  plannedIncome: number;
  actualIncome: number;
  incomeVariance: number;
  plannedCommitments: number;
  actualPaidCommitments: number;
  unpaidPlannedCommitments: number;
  unplannedLedgerExpenses: number;
  totalActualSpending: number;
  commitmentVariance: number;
  totalSpendingVariance: number;
  plannedNetRemaining: number;
  actualNetRemaining: number;
  netVariance: number;
  rows: SalaryVarianceRow[];
  unplannedRows: SalaryVarianceRow[];
}

export interface SmartGoalOption {
  tier: 'comfortable' | 'balanced' | 'cash_boosted';
  upfrontFromCash: number;
  monthlyContribution: number;
  months: number | null;
  estimatedCompletion: string | null;
}

export interface SmartGoalPlan {
  goal: FinanceRecord;
  currency: string;
  target: number;
  saved: number;
  remaining: number;
  monthlyAmount: number;
  months: number | null;
  completion: Date | null;
  monthsLeft: number | null;
  requiredMonthly: number;
  shortfallMonthly: number;
  deadlineFeasible: boolean;
  options: SmartGoalOption[];
  adoptedCommitmentId: string | null;
}

const CLOSED_STATUSES = new Set(['paid', 'received', 'done', 'completed', 'closed', 'collected', 'disposed']);

export function isRecordOpen(row: { status?: string }): boolean {
  return !CLOSED_STATUSES.has((row.status ?? '').trim().toLowerCase());
}

/**
 * Shared salary-cycle mapping:
 * Due dates on or before the 25th belong to the previous salary month;
 * due dates after the 25th belong to the same calendar month.
 */
export function salaryMonthForDueDate(date: string, salaryDay = 25): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(salaryDay) || salaryDay < 1 || salaryDay > 31) return '';
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(year, month - 1 - (day <= salaryDay ? 1 : 0), 1);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Identifies credit card fee / card expense records (generated card fees, repayment plan fees,
 * or manually recorded credit-card fee obligations) whose due date represents the calendar month
 * of the fee rather than a day-of-month shifted onto the previous salary cycle.
 */
export function isCardFeeRecord(row: Pick<FinanceRecord, 'id' | 'title' | 'related' | 'category' | 'plannerCategory' | 'sourceCardFeeType'>): boolean {
  if (row.sourceCardFeeType === 'monthly+annual' || row.sourceCardFeeType === 'one-time') return true;
  if (String(row.id || '').startsWith('card-fee:')) return true;
  if (/^credit-card-obligation:[^:]+:(?:fees|.*:fees)$/.test(String(row.related || ''))) return true;
  if (row.category === 'رسوم بطاقات ائتمانية') return true;
  if (row.plannerCategory === 'مصروفات بطاقة' || row.plannerCategory === 'رسوم خطة بطاقة') return true;
  const normalizedTitle = String(row.title || '').trim();
  return /^(?:مصروفات|رسوم|فوائد\/رسوم)\s*(?:بطاق[ةه]|فيزا|الفيزا|خطة\s*فيزا)/i.test(normalizedTitle);
}

/**
 * Identifies auto-managed monthly/annual/one-time card fee rows owned by `syncCardFeeCommitments`.
 */
export function isManagedCardFeeRecord(row: Pick<FinanceRecord, 'id' | 'related' | 'sourceCardFeeType'>): boolean {
  return (
    row.sourceCardFeeType === 'monthly+annual' ||
    row.sourceCardFeeType === 'one-time' ||
    String(row.id || '').startsWith('card-fee:') ||
    /^credit-card-obligation:[^:]+:fees$/.test(String(row.related || ''))
  );
}

/**
 * Rebuilds the 12-month recurring/annual/one-time fee commitment rows for active credit cards,
 * deduplicating any one-time fee that repeats the monthly fee in the same month and preventing
 * duplicate rows for the same card and calendar month.
 */
/**
 * Removes legacy card-debt copies from planner sections. The card ledger is the source of truth
 * for purchases, payments, limits and balances. Explicit repayment schedules and generated fees
 * stay in the planner because they represent separate dated cash obligations.
 */
export function removeDuplicateCardPlannerRows<T extends FinanceRecord>(rows: T[]): T[] {
  return rows.filter(row => {
    if (isManagedCardFeeRecord(row)) return true;
    const related = String(row.related || '');
    const scheduleId = String(row.scheduleId || '');
    const linkedToCard = Boolean(row.sourceCardId) || /^credit-card-obligation:[^:]+:/i.test(related);
    if (!linkedToCard) return true;
    const isRepaymentPlan =
      related.includes(':card-repayment-plan:') ||
      related.includes(':kfh-card-plan:') ||
      /:plan[^:]*$/i.test(related) ||
      scheduleId.startsWith('card-repayment-plan:') ||
      scheduleId.startsWith('kfh-card-plan:');
    return isRepaymentPlan;
  });
}

const GOAL_PLAN_TITLE_PREFIX_RE = /^(?:ادخار هدف|goal savings)\s*:\s*/i;

/**
 * Returns true when a commitment/salary planner row represents an adopted goal
 * savings plan whose parent goal no longer exists in `goals`.
 */
export function isOrphanedGoalPlanRow(
  row: FinanceRecord,
  goals: readonly FinanceRecord[],
): boolean {
  const activeGoals = goals.filter(goal => !goal.isDemo);
  const activeGoalIds = new Set(activeGoals.map(goal => String(goal.id)));
  const activeGoalTitles = new Set(
    activeGoals.map(goal => String(goal.title || '').trim().toLowerCase()).filter(Boolean),
  );

  if (row.sourceGoalId) {
    return !activeGoalIds.has(String(row.sourceGoalId));
  }

  const rowId = String(row.id || '');
  if (rowId.startsWith('goal-plan-')) {
    const inferredGoalId = rowId.slice('goal-plan-'.length);
    return !activeGoalIds.has(inferredGoalId);
  }

  const title = String(row.title || '').trim();
  if (GOAL_PLAN_TITLE_PREFIX_RE.test(title)) {
    const isSavingsCategory =
      !row.category && !row.plannerCategory
        ? true
        : row.category === 'ادخار' || row.plannerCategory === 'ادخار';
    if (isSavingsCategory) {
      const goalTitle = title.replace(GOAL_PLAN_TITLE_PREFIX_RE, '').trim().toLowerCase();
      if (goalTitle && !activeGoalTitles.has(goalTitle)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Removes orphaned goal-savings plan rows from `commitments` or `salary` when
 * their parent goal has been deleted, while keeping active goal plans and
 * unrelated manual savings commitments intact.
 */
export function removeOrphanedGoalPlanRows<T extends FinanceRecord>(
  rows: T[],
  goals: readonly FinanceRecord[],
): T[] {
  return rows.filter(row => !isOrphanedGoalPlanRow(row, goals));
}

const LEGACY_WARBA_SMS_DETAILS_RE = /(?:خصم|شراء|سحب|دفع|إيداع|ايداع|ومض|\bxx\d{3,}\b|\bKD\b|د\.ك)/i;

/**
 * Returns true when a `money` ledger row originates from or is linked to a bank
 * SMS paste or bank PDF statement import. Such movements belong to the bank
 * account ledger and must not automatically appear in Commitments or double-count
 * against Household Expenses in the Salary Variance report.
 */
export function isBankImportedMoneyMovement(row: {
  bankSmsFingerprint?: string;
  bankSmsImported?: boolean;
  bankStatementFingerprint?: string;
  bankStatementImported?: boolean;
  details?: string;
}): boolean {
  return Boolean(
    row.bankSmsImported ||
    row.bankStatementImported ||
    row.bankSmsFingerprint ||
    row.bankStatementFingerprint ||
    row.details === 'Imported from Warba bank statement PDF',
  );
}

/**
 * Distinguishes transactions created directly by bank SMS / PDF statement import
 * (including older SMS rows saved before `bankSmsImported` was added) from
 * pre-existing manual ledger entries that were merely matched to a bank message.
 */
export function isDirectBankImportedRow(row: {
  bankSmsFingerprint?: string;
  bankSmsImported?: boolean;
  bankStatementFingerprint?: string;
  bankStatementImported?: boolean;
  details?: string;
}): boolean {
  if (row.bankSmsImported || row.bankStatementImported) return true;
  if (row.details === 'Imported from Warba bank statement PDF') return true;
  if (row.bankSmsFingerprint && row.bankSmsImported !== false) {
    return LEGACY_WARBA_SMS_DETAILS_RE.test(String(row.details || ''));
  }
  return false;
}

/**
 * Single source of truth for whether a `money` ledger row represents personal
 * income or a personal expense. Explicitly excludes company funds, custody
 * (third-party trusts), person ledger dealings, internal transfers, and
 * unclassified statement rows so they never pollute personal reports.
 */
export function isPersonalIncomeOrExpense(row: {
  isDemo?: boolean;
  status?: string;
  kind?: string;
  accountingType?: FinanceRecord['accountingType'];
  sourceCardId?: string;
  category?: string;
}): boolean {
  if (row.isDemo || row.status === 'pending') return false;
  // A card repayment is a liability settlement and bank cash outflow, not a second personal expense.
  if (row.sourceCardId && (row.category === 'سداد بطاقة ائتمانية' || row.category === 'Credit card repayment')) return false;
  if (row.accountingType) {
    return row.accountingType === 'personal_income' || row.accountingType === 'personal_expense';
  }
  return row.kind === 'income' || row.kind === 'expense';
}

export function buildSyncedCardFeeCommitments<T extends FinanceRecord>(
  rows: T[],
  cards: CreditCardAccountLite[],
  currentMonth: string,
  cardCommitmentPrefix = 'credit-card-obligation:'
): T[] {
  const existingFees = rows.filter(row => isManagedCardFeeRecord(row));
  const existingById = new Map(existingFees.map(row => [row.id, row]));
  const keepPast = existingFees.filter(
    row => (row.date || '') < currentMonth + '-01' || row.status === 'paid' || row.status === 'completed'
  );
  const generated: T[] = [];

  for (const card of cards.filter(item => item.active !== false)) {
    const monthly = Math.max(0, Number(card.monthlyFee) || 0);
    const annual = Math.max(0, Number(card.annualFee) || 0);
    const oneTime = Math.max(0, Number(card.oneTimeFee) || 0);
    const oneTimeMonth = (card.oneTimeFeeDate || '').slice(0, 7);

    for (let offset = 0; offset < 12; offset++) {
      const month = shiftYearMonth(currentMonth, offset);
      const annualDue = annual > 0 && Number(month.slice(5, 7)) === Number(card.annualFeeMonth);
      const oneTimeDue = oneTime > 0 && month === oneTimeMonth;
      // A one-time fee that repeats the monthly fee amount in the same month (including minor
      // decimal rounding like 8.33 vs 8.333) is treated as the same charge, not added twice.
      const oneTimeIsDuplicateMonthly = oneTimeDue && monthly > 0 && Math.abs(oneTime - monthly) < 0.01;
      const amount = monthly + (annualDue ? annual : 0) + (oneTimeDue && !oneTimeIsDuplicateMonthly ? oneTime : 0);
      if (amount <= 0) continue;

      const id = 'card-fee:' + card.id + ':' + month;
      const previous = existingById.get(id);
      const isAlreadySettled = previous?.status === 'paid' || previous?.status === 'completed';
      generated.push({
        ...(previous || {}),
        id,
        title: 'مصروفات بطاقة ' + card.bank,
        amount: amount.toFixed(3),
        currency: 'KWD',
        date: month + '-01',
        status: previous?.status || 'due',
        actualAmount: isAlreadySettled ? previous?.actualAmount : undefined,
        paidDate: isAlreadySettled ? previous?.paidDate : undefined,
        accountId: isAlreadySettled ? previous?.accountId : undefined,
        details: [
          monthly > 0 ? 'مصروفات شهرية ' + monthly.toFixed(3) : '',
          annualDue ? 'مصروفات سنوية ' + annual.toFixed(3) : '',
          oneTimeDue && !oneTimeIsDuplicateMonthly ? 'مصروفات دفعة واحدة ' + oneTime.toFixed(3) : '',
        ].filter(Boolean).join(' + '),
        related: cardCommitmentPrefix + card.id + ':fees',
        category: 'رسوم بطاقات ائتمانية',
        plannerType: 'commitment',
        plannerCategory: 'مصروفات بطاقة',
        recurrence: 'once',
        startDate: month + '-01',
        endDate: month + '-01',
        dueDay: 1,
        priority: 'important',
        sourceCardId: card.id,
        sourceCardFeeType: 'monthly+annual',
      } as T);
    }

    if (oneTime > 0 && oneTimeMonth && oneTimeMonth < currentMonth) {
      const id = 'card-fee:' + card.id + ':' + oneTimeMonth;
      if (!existingById.has(id)) {
        generated.push({
          id,
          title: 'مصروفات بطاقة ' + card.bank,
          amount: oneTime.toFixed(3),
          currency: 'KWD',
          date: oneTimeMonth + '-01',
          status: 'due',
          details: 'مصروفات دفعة واحدة ' + oneTime.toFixed(3),
          related: cardCommitmentPrefix + card.id + ':fees',
          category: 'رسوم بطاقات ائتمانية',
          plannerType: 'commitment',
          plannerCategory: 'مصروفات بطاقة',
          recurrence: 'once',
          startDate: oneTimeMonth + '-01',
          endDate: oneTimeMonth + '-01',
          dueDay: 1,
          priority: 'important',
          sourceCardId: card.id,
          sourceCardFeeType: 'one-time',
        } as T);
      }
    }
  }

  const generatedIds = new Set(generated.map(row => row.id));
  const generatedCardMonthKeys = new Set(
    generated.map(row => `${row.sourceCardId || ''}|${(row.date || '').slice(0, 7)}`)
  );
  const seenPastCardMonths = new Set<string>();
  const uniqueKeepPast = keepPast.filter(row => {
    if (generatedIds.has(row.id)) return false;
    const cmKey = `${row.sourceCardId || ''}|${(row.date || '').slice(0, 7)}`;
    if (row.sourceCardId && (generatedCardMonthKeys.has(cmKey) || seenPastCardMonths.has(cmKey))) {
      return false;
    }
    if (row.sourceCardId) seenPastCardMonths.add(cmKey);
    return true;
  });

  return [
    ...rows.filter(row => !isManagedCardFeeRecord(row)),
    ...uniqueKeepPast,
    ...generated,
  ];
}

/**
 * Build one-time obligations from property costs that are not yet paid.
 * The first row in each schedule is the canonical source for shared property charges.
 */
export function getPropertyScheduleHeads(installmentRows: readonly FinanceRecord[]): FinanceRecord[] {
  const heads = new Map<string, FinanceRecord>();
  for (const row of installmentRows) {
    if (row.isDemo || row.scheduleType !== 'property') continue;
    const scheduleId = row.scheduleId || row.id;
    const current = heads.get(scheduleId);
    // Explicit maintenance rows are detail rows, never the canonical property schedule head.
    if (!current || (current.rowType === 'maintenance' && row.rowType !== 'maintenance')) {
      heads.set(scheduleId, row);
    }
  }
  return [...heads.values()];
}

export function getUpcomingPropertyCharges(
  installmentRows: readonly FinanceRecord[],
): FinanceRecord[] {
  const scheduleHeads = getPropertyScheduleHeads(installmentRows);
  return scheduleHeads.flatMap(row => {
    const scheduleId = row.scheduleId || row.id;
    const hasExplicitMaintenanceRow = installmentRows.some(item =>
      (item.scheduleId || item.id) === scheduleId && item.rowType === 'maintenance'
    );
    const charges = [
      { type: 'downPayment' as const, amount: row.downPayment, date: row.downPaymentDate || row.date, status: row.downPaymentStatus || 'upcoming', title: 'مقدم العقار', category: 'مقدم عقار' },
      { type: 'adminFees' as const, amount: row.adminFees, date: row.adminFeesDate || row.date, status: row.adminFeesStatus || 'paid', title: 'المصاريف الإدارية للعقار', category: 'مصاريف إدارية للعقار' },
      { type: 'insurance' as const, amount: row.insuranceFee, date: row.insuranceDate || row.date, status: row.insuranceStatus || 'upcoming', title: 'تأمين العقار', category: 'تأمين عقار' },
      { type: 'maintenanceDeposit' as const, amount: row.maintenanceDeposit, date: row.maintenanceDate || row.date, status: row.maintenanceDepositStatus || 'upcoming', title: 'وديعة الصيانة', category: 'وديعة صيانة' },
    ];
    return charges
      .filter(charge =>
        !(charge.type === 'maintenanceDeposit' && hasExplicitMaintenanceRow) &&
        charge.status !== 'paid' &&
        parseFlexibleNumber(charge.amount || 0) > 0 &&
        Boolean(charge.date)
      )
      .map(charge => ({
        ...row,
        id: 'property-charge-plan-' + charge.type + '-' + scheduleId,
        sourcePropertyChargeId: scheduleId,
        sourcePropertyChargeType: charge.type,
        title: charge.title + ' · ' + row.title,
        amount: parseFlexibleNumber(charge.amount || 0).toFixed(3),
        date: charge.date,
        plannerType: 'commitment' as const,
        plannerCategory: charge.category,
        recurrence: 'once' as const,
        startDate: charge.date,
        dueDay: Number(charge.date.slice(-2)) || 1,
        status: 'upcoming',
      }));
  });
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [year, month] = ym.split('-').map(Number);
  const target = new Date(year, month - 1 + deltaMonths, 1);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Convert a decimal amount to thousandths using decimal text, avoiding repeated
 * IEEE-754 additions in account balance calculations. The app stores monetary
 * values to at most three fractional digits across supported currencies.
 */
export function sumMoneyValues(values: readonly (string | number)[]): number {
  return Number(values.reduce((sum, value) => sum + toMilliUnits(value), 0n)) / 1000;
}

function getAccountOpeningBalanceValue(account: FinanceRecord): string | number {
  const stored = account.openingBalance;
  return stored === undefined || stored === null || (typeof stored === 'string' && stored.trim() === '')
    ? account.amount ?? 0
    : stored;
}

function toMilliUnits(value: string | number): bigint {
  const raw = String(value ?? 0).trim()
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[،,٬]/g, '')
    .replace(/٫/g, '.');
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return BigInt(Math.round(parseFlexibleNumber(value) * 1000));
  const [, sign, whole, fraction = ''] = match;
  let units = BigInt(whole) * 1000n + BigInt((fraction + '000').slice(0, 3));
  if (fraction.length > 3 && Number(fraction[3]) >= 5) units += 1n;
  return sign === '-' ? -units : units;
}

/**
 * Single source of truth for bank and cash account balances.
 * Includes openingBalance ?? amount, posted income (+), expenses (-), and transfers using source and received amounts in their own currencies,
 * matching by accountId / fromAccountId / toAccountId with case-insensitive accountName / related fallback.
 */
export function computeAccountBalances(moneyRows: FinanceRecord[]): Record<string, number> {
  const rows = (moneyRows ?? []).filter(row => !row.isDemo);
  const accounts = rows.filter(row => row.kind === 'bank' || row.kind === 'cash');
  const result: Record<string, number> = {};

  const normalizeCurrency = (value: unknown) => String(value || 'KWD').toUpperCase();
  for (const account of accounts) {
    const accountName = (account.title ?? '').trim().toLocaleLowerCase();
    const opening = toMilliUnits(getAccountOpeningBalanceValue(account));
    let delta = 0n;

    for (const row of rows) {
      if (row.balanceEffect === 'statement_only') continue;
      // Card-only ledger movements change the credit-card liability, not a bank account.
      // Bank-funded card repayments are transfers and must still reduce their source bank account,
      // even when they are linked to a card via sourceCardId rather than accountId.
      if (row.sourceCardId && !row.accountId && row.kind !== 'transfer') continue;
      if (row.kind === 'income' || row.kind === 'expense' || row.kind === 'person_ledger' || row.kind === 'company_funds' || row.kind === 'custody' || row.kind === 'unclassified') {
        if (row.status === 'pending' || normalizeCurrency(row.currency) !== normalizeCurrency(account.currency)) continue;
        const matches = (row.accountId === account.id) ||
          [row.accountName, row.related, row.bankName, row.title].filter(Boolean).join(' ').trim().toLocaleLowerCase().includes(accountName);
        if (!matches) continue;
        const amount = toMilliUnits(row.amount || 0);
        const isInflow = row.kind === 'income'
          ? true
          : row.kind === 'expense'
            ? false
            : row.movementDirection === 'in';
        delta += isInflow ? amount : -amount;
      } else if (row.kind === 'transfer') {
        if (row.status === 'pending' || (row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) && !row.convertedAmount)) continue;
        const isSource = row.fromAccountId
          ? row.fromAccountId === account.id
          : (row.fromAccount ?? '').trim().toLocaleLowerCase() === accountName;
        const isDest = row.toAccountId
          ? row.toAccountId === account.id
          : (row.toAccount ?? '').trim().toLocaleLowerCase() === accountName;
        if (isSource === isDest) continue;
        if (isSource && normalizeCurrency(row.currency) !== normalizeCurrency(account.currency)) continue;
        if (isDest && normalizeCurrency(row.toCurrency || row.currency) !== normalizeCurrency(account.currency)) continue;
        const amount = toMilliUnits(isSource
          ? sumMoneyValues([row.amount || 0, row.transferFee || 0])
          : row.convertedAmount || row.amount || 0);
        delta += isSource ? -amount : amount;
      }
    }

    result[account.id] = Number(opening + delta) / 1000;
  }

  return result;
}

export interface AccountReconciliationAccount {
  id: string;
  title: string;
  opening: number;
  linkedIncome: number;
  linkedExpense: number;
  outgoingTransfers: number;
  incomingTransfers: number;
  expected: number;
  ending: number;
  difference: number;
  statementDate?: string;
  statementBalance?: number;
  statementExpected?: number;
  statementDifference?: number;
}

export interface AccountReconciliationItem {
  currency: string;
  accounts: AccountReconciliationAccount[];
  opening: number;
  linkedIncome: number;
  linkedExpense: number;
  outgoingTransfers: number;
  incomingTransfers: number;
  expected: number;
  ending: number;
  difference: number;
  accountCount: number;
}

export interface AccountReconciliationResult {
  accountReconciliation: AccountReconciliationItem[];
  unlinkedMoneyTotals: Record<string, { income: number; expense: number }>;
  incompleteTransferCount: number;
}

/**
 * Reconciles each bank/cash currency using the exact movement eligibility and
 * account-matching rules used by computeAccountBalances. Unlinked movements and
 * incomplete cross-currency transfers are reported separately, never silently
 * included in an account's expected balance.
 */
export function computeAccountReconciliation(moneyRows: FinanceRecord[]): AccountReconciliationResult {
  const rows = (moneyRows ?? []).filter(row => !row.isDemo);
  const accounts = rows.filter(row => row.kind === 'bank' || row.kind === 'cash');
  const balances = computeAccountBalances(rows);
  const balanceMovementKinds = new Set(['income', 'expense', 'person_ledger', 'company_funds', 'custody', 'unclassified']);
  const posted = (row: FinanceRecord) => row.status !== 'pending' && row.balanceEffect !== 'statement_only';
  const normalize = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase();
  const normalizeCurrency = (value: unknown) => String(value || 'KWD').toUpperCase();
  const matchesNamedAccount = (account: FinanceRecord, id: string | undefined, name: string | undefined, currency: string | undefined) => {
    if (normalizeCurrency(account.currency) !== normalizeCurrency(currency)) return false;
    return account.id === id || Boolean(normalize(name) && normalize(name).includes(normalize(account.title)));
  };
  const unlinkedMoneyTotals: Record<string, { income: number; expense: number }> = {};
  const addUnlinked = (currency: string, direction: 'income' | 'expense', amount: string | number) => {
    if (!unlinkedMoneyTotals[currency]) unlinkedMoneyTotals[currency] = { income: 0, expense: 0 };
    unlinkedMoneyTotals[currency][direction] = sumMoneyValues([
      unlinkedMoneyTotals[currency][direction],
      parseFlexibleNumber(amount || 0),
    ]);
  };
  const movements = rows.filter(row => balanceMovementKinds.has(String(row.kind || '')) && posted(row));
  const transfers = rows.filter(row => row.kind === 'transfer' && posted(row));
  let incompleteTransferCount = 0;

  for (const row of movements) {
    // Card-originated movements are linked to the credit-card ledger, not an ordinary bank/cash account.
    if (row.sourceCardId) continue;
    const hasAccount = accounts.some(account =>
      matchesNamedAccount(account, row.accountId, [row.accountName, row.related, row.bankName, row.title].filter(Boolean).join(' '), row.currency)
    );
    if (!hasAccount) {
      const direction = row.kind === 'income'
        ? 'income'
        : row.kind === 'expense'
          ? 'expense'
          : row.movementDirection === 'in'
            ? 'income'
            : 'expense';
      addUnlinked(normalizeCurrency(row.currency), direction, row.amount || 0);
    }
  }

  for (const row of transfers) {
    const sourceCurrency = normalizeCurrency(row.currency);
    const destinationCurrency = normalizeCurrency(row.toCurrency || row.currency);
    const isCrossCurrency = Boolean(row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency));
    if (isCrossCurrency && !row.convertedAmount) {
      incompleteTransferCount += 1;
      continue;
    }
    const sourceMatches = accounts.some(account =>
      matchesNamedAccount(account, row.fromAccountId, row.fromAccount, row.currency)
    );
    const destinationMatches = accounts.some(account =>
      matchesNamedAccount(account, row.toAccountId, row.toAccount, row.toCurrency || row.currency)
    );
    if (!sourceMatches) addUnlinked(sourceCurrency, 'expense', row.amount || 0);
    // A bank-funded credit-card repayment is intentionally directed to the card liability ledger,
    // not to a bank/cash account. Its source account is still reconciled as an outgoing transfer;
    // do not misreport the card destination as unlinked income.
    if (!destinationMatches && !row.sourceCardId) {
      addUnlinked(destinationCurrency, 'income', isCrossCurrency ? row.convertedAmount || 0 : row.amount || 0);
    }
  }

  const currencies = [...new Set(accounts.map(account => normalizeCurrency(account.currency)))];
  const accountReconciliation = currencies.map(currency => {
    const currencyAccounts = accounts.filter(account => normalizeCurrency(account.currency) === currency);
    const openingValues = currencyAccounts.map(account => getAccountOpeningBalanceValue(account));
    const opening = sumMoneyValues(openingValues);
    const ending = sumMoneyValues(currencyAccounts.map(account => balances[account.id] ?? 0));
    const linked = movements.filter(row =>
      !row.sourceCardId &&
      normalizeCurrency(row.currency) === currency &&
      currencyAccounts.some(account => matchesNamedAccount(account, row.accountId, [row.accountName, row.related, row.bankName, row.title].filter(Boolean).join(' '), row.currency))
    );
    const incomeRows = linked.filter(row =>
      row.kind === 'income' || (row.kind !== 'expense' && row.movementDirection === 'in')
    );
    const expenseRows = linked.filter(row =>
      row.kind === 'expense' || (row.kind !== 'income' && row.movementDirection === 'out') ||
      (row.kind !== 'income' && row.kind !== 'expense' && row.movementDirection !== 'in')
    );
    const outgoingTransferRows = transfers.filter(row =>
      normalizeCurrency(row.currency) === currency &&
      !(row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) && !row.convertedAmount) &&
      currencyAccounts.some(account => matchesNamedAccount(account, row.fromAccountId, row.fromAccount, row.currency))
    );
    const incomingTransferRows = transfers.filter(row =>
      normalizeCurrency(row.toCurrency || row.currency) === currency &&
      !(row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) && !row.convertedAmount) &&
      currencyAccounts.some(account => matchesNamedAccount(account, row.toAccountId, row.toAccount, row.toCurrency || row.currency))
    );
    const linkedIncome = sumMoneyValues(incomeRows.map(row => row.amount || 0));
    const linkedExpense = sumMoneyValues(expenseRows.map(row => row.amount || 0));
    const outgoingTransfers = sumMoneyValues(outgoingTransferRows.map(row => sumMoneyValues([row.amount || 0, row.transferFee || 0])));
    const incomingTransfers = sumMoneyValues(incomingTransferRows.map(row =>
      row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) ? row.convertedAmount || 0 : row.amount || 0
    ));
    const expected = sumMoneyValues([
      ...openingValues,
      linkedIncome,
      incomingTransfers,
      -linkedExpense,
      -outgoingTransfers,
    ]);
    const accountDetails: AccountReconciliationAccount[] = currencyAccounts.map(account => {
      const accountOpening = getAccountOpeningBalanceValue(account);
      const accountMovements = movements.filter(row =>
        !(row.sourceCardId && !row.accountId && !row.accountName && !row.bankName) &&
        normalizeCurrency(row.currency) === currency &&
        matchesNamedAccount(account, row.accountId, row.accountName ?? row.related, row.currency)
      );
      const accountIncome = sumMoneyValues(accountMovements.filter(row =>
        row.kind === 'income' || (row.kind !== 'expense' && row.movementDirection === 'in')
      ).map(row => row.amount || 0));
      const accountExpense = sumMoneyValues(accountMovements.filter(row =>
        row.kind === 'expense' || (row.kind !== 'income' && row.movementDirection === 'out') ||
        (row.kind !== 'income' && row.kind !== 'expense' && row.movementDirection !== 'in')
      ).map(row => row.amount || 0));
      const accountOutgoingTransfers = sumMoneyValues(transfers.filter(row =>
        normalizeCurrency(row.currency) === currency &&
        !(row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) && !row.convertedAmount) &&
        matchesNamedAccount(account, row.fromAccountId, row.fromAccount, row.currency)
      ).map(row => sumMoneyValues([row.amount || 0, row.transferFee || 0])));
      const accountIncomingTransfers = sumMoneyValues(transfers.filter(row =>
        normalizeCurrency(row.toCurrency || row.currency) === currency &&
        !(row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) && !row.convertedAmount) &&
        matchesNamedAccount(account, row.toAccountId, row.toAccount, row.toCurrency || row.currency)
      ).map(row => row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency)
        ? row.convertedAmount || 0
        : row.amount || 0));
      const accountExpected = sumMoneyValues([
        accountOpening,
        accountIncome,
        accountIncomingTransfers,
        -accountExpense,
        -accountOutgoingTransfers,
      ]);
      const accountEnding = balances[account.id] ?? 0;
      const accountName = normalize(account.title);
      const statementRows = rows.filter(row =>
        Number.isFinite(Number(row.bankStatementBalance)) &&
        row.bankStatementBalance !== undefined &&
        normalizeCurrency(row.currency) === currency &&
        (row.accountId ? row.accountId === account.id : normalize([row.accountName, row.related, row.bankName, row.title].filter(Boolean).join(' ')).includes(accountName)) &&
        Boolean(row.date)
      ).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      const latestStatement = statementRows[0];
      let statementExpected: number | undefined;
      let statementDifference: number | undefined;
      if (latestStatement?.date) {
        let statementDelta = 0n;
        for (const row of rows) {
          if (!row.date || row.date > latestStatement.date || row.status === 'pending' || row.balanceEffect === 'statement_only') continue;
          if (balanceMovementKinds.has(String(row.kind || '')) &&
              normalizeCurrency(row.currency) === currency &&
              matchesNamedAccount(account, row.accountId, row.accountName ?? row.related, row.currency)) {
            const amount = toMilliUnits(row.amount || 0);
            const isInflow = row.kind === 'income'
              ? true
              : row.kind === 'expense'
                ? false
                : row.movementDirection === 'in';
            statementDelta += isInflow ? amount : -amount;
          } else if (row.kind === 'transfer') {
            if (row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency) && !row.convertedAmount) continue;
            const isSource = row.fromAccountId
              ? row.fromAccountId === account.id
              : normalize(row.fromAccount) === accountName;
            const isDestination = row.toAccountId
              ? row.toAccountId === account.id
              : normalize(row.toAccount) === accountName;
            if (isSource && normalizeCurrency(row.currency) === currency) statementDelta -= toMilliUnits(row.amount || 0);
            if (isDestination && normalizeCurrency(row.toCurrency || row.currency) === currency) {
              statementDelta += toMilliUnits(row.toCurrency && normalizeCurrency(row.toCurrency) !== normalizeCurrency(row.currency)
                ? row.convertedAmount || 0
                : row.amount || 0);
            }
          }
        }
        statementExpected = Number(toMilliUnits(accountOpening) + statementDelta) / 1000;
        statementDifference = sumMoneyValues([statementExpected, -Number(latestStatement.bankStatementBalance)]);
      }
      return {
        id: account.id,
        title: account.title || account.id,
        opening: parseFlexibleNumber(accountOpening),
        linkedIncome: accountIncome,
        linkedExpense: accountExpense,
        outgoingTransfers: accountOutgoingTransfers,
        incomingTransfers: accountIncomingTransfers,
        expected: accountExpected,
        ending: accountEnding,
        difference: sumMoneyValues([accountEnding, -accountExpected]),
        statementDate: latestStatement?.date,
        statementBalance: latestStatement ? Number(latestStatement.bankStatementBalance) : undefined,
        statementExpected,
        statementDifference,
      };
    });
    return {
      currency,
      accounts: accountDetails,
      opening,
      linkedIncome,
      linkedExpense,
      outgoingTransfers,
      incomingTransfers,
      expected,
      ending,
      difference: sumMoneyValues([ending, -expected]),
      accountCount: currencyAccounts.length,
    };
  });

  return { accountReconciliation, unlinkedMoneyTotals, incompleteTransferCount };
}

export function computeAccountBalanceList(moneyRows: FinanceRecord[]): AccountBalanceItem[] {
  const balances = computeAccountBalances(moneyRows);
  return (moneyRows ?? [])
    .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
    .map(account => ({
      id: account.id,
      title: account.title,
      kind: account.kind || 'bank',
      currency: account.currency || 'KWD',
      opening: parseFlexibleNumber(getAccountOpeningBalanceValue(account)),
      balance: balances[account.id] ?? 0,
    }));
}

export function computeCurrencyTotals(moneyRows: FinanceRecord[]): Record<string, number> {
  const totals = new Map<string, bigint>();
  for (const item of computeAccountBalanceList(moneyRows)) {
    totals.set(item.currency, (totals.get(item.currency) ?? 0n) + toMilliUnits(item.balance));
  }
  return Object.fromEntries([...totals.entries()].map(([currency, amount]) => [currency, Number(amount) / 1000]));
}

export function computeMonthlyCashFlow(moneyRows: FinanceRecord[], targetMonth?: string) {
  const month = targetMonth || localIsoDate().slice(0, 7);
  const byCurrency: Record<string, { income: number; expense: number; net: number }> = {};
  const expenseByCategory: Record<string, Record<string, number>> = {};

  for (const row of moneyRows ?? []) {
    if (!isPersonalIncomeOrExpense(row)) continue;
    if ((row.date ?? '').slice(0, 7) !== month) continue;
    const amt = row.amount || '0';
    if (parseFlexibleNumber(amt) <= 0) continue;
    const cur = row.currency || 'KWD';
    if (!byCurrency[cur]) byCurrency[cur] = { income: 0, expense: 0, net: 0 };
    const isPersonalIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
    if (isPersonalIncome) {
      byCurrency[cur].income = sumMoneyValues([byCurrency[cur].income, amt]);
    } else {
      byCurrency[cur].expense = sumMoneyValues([byCurrency[cur].expense, amt]);
      const cat = (row.category || row.plannerCategory || 'غير مصنف').trim();
      if (!expenseByCategory[cur]) expenseByCategory[cur] = {};
      expenseByCategory[cur][cat] = sumMoneyValues([expenseByCategory[cur][cat] ?? 0, amt]);
    }
    byCurrency[cur].net = sumMoneyValues([byCurrency[cur].income, -byCurrency[cur].expense]);
  }

  return { month, byCurrency, expenseByCategory };
}

/**
 * Sums actual (non-pending) personal income and expenses across all past months
 * plus the current month, excluding future-month entries.
 */
export function computeCumulativeActualCashFlow(moneyRows: FinanceRecord[], todayIso?: string) {
  const cutoffMonth = (todayIso || localIsoDate()).slice(0, 7);
  const byCurrency: Record<string, { income: number; expense: number; net: number }> = {};

  for (const row of moneyRows ?? []) {
    if (!isPersonalIncomeOrExpense(row)) continue;
    const rowMonth = (row.date ?? '').slice(0, 7);
    if (rowMonth && rowMonth > cutoffMonth) continue;
    const amt = row.amount || '0';
    if (parseFlexibleNumber(amt) <= 0) continue;
    const cur = row.currency || 'KWD';
    if (!byCurrency[cur]) byCurrency[cur] = { income: 0, expense: 0, net: 0 };
    const isPersonalIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
    if (isPersonalIncome) {
      byCurrency[cur].income = sumMoneyValues([byCurrency[cur].income, amt]);
    } else {
      byCurrency[cur].expense = sumMoneyValues([byCurrency[cur].expense, amt]);
    }
    byCurrency[cur].net = sumMoneyValues([byCurrency[cur].income, -byCurrency[cur].expense]);
  }

  return { cutoffMonth, byCurrency };
}

/**
 * Single source of truth for property cost, paid totals, remaining balance, and owner-share liability.
 * Prevents divergence between Wealth cards, Installment details, PDF/Excel exports, and AI snapshots.
 */
export function computePropertyFinancials(
  asset: FinanceRecord | undefined,
  linkedRows: FinanceRecord[]
): PropertyFinancialSummary {
  const regularRows = linkedRows.filter(row => row.rowType !== 'maintenance');
  const maintenanceRows = linkedRows.filter(row => row.rowType === 'maintenance');
  const head = regularRows[0] ?? linkedRows[0];
  const ownerShare = Math.max(0, Math.min(100, parseFlexibleNumber(asset?.ownershipSharePercent ?? '100'))) / 100;

  const installmentsTotal = sumMoneyValues(regularRows.flatMap(row =>
    row.tranches?.length ? row.tranches.map(tranche => tranche.amount || 0) : [row.amount || 0]));
  const installmentsPaidTotal = sumMoneyValues(regularRows.map(row => {
    const paymentPaid = sumMoneyValues((row.payments ?? []).map(payment => payment.amount || 0));
    const tranchePaid = sumMoneyValues((row.tranches ?? []).filter(tranche => tranche.status === 'collected').map(tranche => tranche.amount || 0));
    const statusPaid = row.status === 'paid' ? parseFlexibleNumber(row.amount || 0) : 0;
    return Math.min(row.tranches?.length ? sumMoneyValues(row.tranches.map(tranche => tranche.amount || 0)) : parseFlexibleNumber(row.amount || 0), Math.max(paymentPaid, tranchePaid, statusPaid));
  }));

  const area = parseFlexibleNumber(head?.area || asset?.area || 0);
  const pricePerMeter = parseFlexibleNumber(head?.pricePerMeter || asset?.pricePerMeter || 0);
  const computedAreaValue = area > 0 && pricePerMeter > 0 ? sumMoneyValues([area * pricePerMeter]) : 0;
  const downPayment = parseFlexibleNumber(head?.downPayment || asset?.downPayment || 0);
  const propertyValue = computedAreaValue || parseFlexibleNumber(asset?.amount || 0) || sumMoneyValues([installmentsTotal, downPayment]);

  const hasExplicitMaintenanceRow = maintenanceRows.length > 0;
  const rawMaintenanceDeposit = parseFlexibleNumber(head?.maintenanceDeposit || asset?.maintenanceDeposit || 0);
  const explicitMaintenanceTotal = sumMoneyValues(maintenanceRows.flatMap(row =>
    row.tranches?.length ? row.tranches.map(tranche => tranche.amount || 0) : [row.amount || 0]));
  const maintenanceDeposit = hasExplicitMaintenanceRow
    ? (explicitMaintenanceTotal || rawMaintenanceDeposit)
    : rawMaintenanceDeposit;
  const maintenanceIsPaid = !hasExplicitMaintenanceRow &&
    (head?.maintenanceDepositStatus === 'paid' || asset?.maintenanceDepositStatus === 'paid');
  const maintenancePaid = hasExplicitMaintenanceRow
    ? sumMoneyValues(maintenanceRows.map(row => {
        const cap = row.tranches?.length ? sumMoneyValues(row.tranches.map(tranche => tranche.amount || 0)) : parseFlexibleNumber(row.amount || 0);
        const paymentsPaid = sumMoneyValues((row.payments ?? []).map(payment => payment.amount || 0));
        const tranchesPaid = sumMoneyValues((row.tranches ?? []).filter(tranche => tranche.status === 'collected').map(tranche => tranche.amount || 0));
        const statusPaid = row.status === 'paid' ? cap : 0;
        return Math.min(cap, Math.max(paymentsPaid, tranchesPaid, statusPaid));
      }))
    : maintenanceIsPaid ? maintenanceDeposit : 0;
  const maintenanceOwnerPaid = hasExplicitMaintenanceRow
    ? sumMoneyValues(maintenanceRows.map(row => computeInstallmentOwnerAmounts(row, ownerShare).ownerPaid))
    : sumMoneyValues([maintenancePaid * ownerShare]);

  const downPaymentIsPaid = head?.downPaymentStatus === 'paid' || asset?.downPaymentStatus === 'paid';
  const downPaymentPaid = downPaymentIsPaid ? downPayment : 0;
  const adminFees = parseFlexibleNumber(head?.adminFees || asset?.adminFees || 0);
  const adminFeesStatus = head?.adminFeesStatus || asset?.adminFeesStatus;
  const adminFeesPaid = adminFeesStatus === 'upcoming' ? 0 : adminFees;
  const insuranceFee = parseFlexibleNumber(head?.insuranceFee || asset?.insuranceFee || 0);
  const insurancePaid = (head?.insuranceStatus === 'paid' || asset?.insuranceStatus === 'paid') ? insuranceFee : 0;
  const baseLiability = parseFlexibleNumber(asset?.liabilityAmount || 0);
  const unpaidDownPayment = Math.max(0, sumMoneyValues([downPayment, -downPaymentPaid]));
  const unpaidMaintenance = Math.max(0, sumMoneyValues([maintenanceDeposit, -maintenancePaid]));
  const unpaidAdminFees = Math.max(0, sumMoneyValues([adminFees, -adminFeesPaid]));
  const unpaidInsurance = Math.max(0, sumMoneyValues([insuranceFee, -insurancePaid]));
  // When there is no linked schedule, liabilityAmount is the authoritative remaining
  // principal. If it is absent, retain an unpaid standalone down payment as a liability.
  const standalonePrincipalLiability = baseLiability > 0 ? baseLiability : unpaidDownPayment;
  const totalCost = linkedRows.length > 0
    ? sumMoneyValues([propertyValue, maintenanceDeposit, adminFees, insuranceFee])
    : sumMoneyValues([standalonePrincipalLiability, unpaidMaintenance, unpaidAdminFees, unpaidInsurance]);
  const totalPaid = sumMoneyValues([downPaymentPaid, maintenancePaid, installmentsPaidTotal, adminFeesPaid, insurancePaid]);
  const totalRemaining = linkedRows.length > 0
    ? Math.max(0, sumMoneyValues([totalCost, -totalPaid]))
    : Math.max(0, totalCost);

  const ownerPaidInstallments = sumMoneyValues(regularRows.map(row => {
    const rowAmounts = computeInstallmentOwnerAmounts(row, ownerShare);
    return rowAmounts.ownerPaid;
  }));

  const ownerTotalCost = sumMoneyValues([totalCost * ownerShare]);
  const ownerTotalPaid = sumMoneyValues([
    downPaymentPaid * ownerShare,
    maintenanceOwnerPaid,
    adminFeesPaid * ownerShare,
    insurancePaid * ownerShare,
    ownerPaidInstallments,
  ]);
  const ownerLiability = linkedRows.length > 0
    ? Math.max(0, sumMoneyValues([ownerTotalCost, -ownerTotalPaid]))
    : Math.max(0, sumMoneyValues([(standalonePrincipalLiability + unpaidMaintenance + unpaidAdminFees + unpaidInsurance) * ownerShare]));

  return {
    propertyValue,
    downPayment,
    downPaymentPaid,
    maintenanceDeposit,
    maintenancePaid,
    adminFees,
    adminFeesPaid,
    insuranceFee,
    insurancePaid,
    hasExplicitMaintenanceRow,
    installmentsTotal,
    installmentsPaidTotal,
    totalCost,
    totalPaid,
    totalRemaining,
    ownerShare,
    ownerPaidInstallments,
    ownerTotalCost,
    ownerTotalPaid,
    ownerLiability,
  };
}

/**
 * Resolves the user's ownership share fraction (0..1) for an installment or property charge
 * linked to an asset in `wealth`. Returns 1 when unlinked or 100% owned.
 */
export function resolveInstallmentOwnerShare(
  row: Pick<FinanceRecord, 'assetId' | 'scheduleType' | 'related' | 'title'>,
  wealthAssets: readonly FinanceRecord[] | undefined
): { share: number; ownershipPercent: number; asset?: FinanceRecord } {
  if (!wealthAssets?.length) return { share: 1, ownershipPercent: 100 };
  let asset = row.assetId ? wealthAssets.find(a => a.id === row.assetId) : undefined;
  if (!asset && row.scheduleType === 'property') {
    const key = (row.related || row.title || '').trim().toLocaleLowerCase();
    if (key) {
      asset = wealthAssets.find(a => !a.isDemo && a.title.trim().toLocaleLowerCase() === key);
    }
  }
  if (!asset) return { share: 1, ownershipPercent: 100 };
  const rawPct = parseFlexibleNumber(asset.ownershipSharePercent ?? '100');
  const ownershipPercent = Number.isFinite(rawPct) && rawPct > 0 ? Math.min(100, rawPct) : 100;
  return { share: ownershipPercent / 100, ownershipPercent, asset };
}

/**
 * Computes the owner's share of a single installment row (full amount, owner share, owner paid, owner remaining).
 */
export function computeInstallmentOwnerAmounts(
  row: Pick<FinanceRecord, 'amount' | 'status' | 'tranches' | 'payments'>,
  ownerShare: number
): {
  fullAmount: number;
  ownerAmount: number;
  ownerPaid: number;
  ownerRemaining: number;
  isOwnerPaid: boolean;
} {
  const safeShare = Number.isFinite(ownerShare) ? Math.max(0, Math.min(1, ownerShare)) : 1;
  const fullAmount = row.tranches?.length
    ? sumMoneyValues(row.tranches.map(tranche => tranche.amount || 0))
    : parseFlexibleNumber(row.amount || 0);
  const ownerAmount = sumMoneyValues([fullAmount * safeShare]);

  // Payments and collected tranches are two representations of the same real-world
  // collection. Use the strongest confirmed owner-paid signal instead of ignoring
  // tranche collection whenever a partial-payment ledger also exists.
  const paymentOwnerPaid = sumMoneyValues(
    (row.payments ?? [])
      .filter(payment => (payment.payer ?? 'owner') === 'owner')
      .map(payment => payment.amount || 0)
  );
  const trancheOwnerPaid = sumMoneyValues([
    sumMoneyValues((row.tranches ?? []).filter(tranche => tranche.status === 'collected').map(tranche => tranche.amount || 0)) * safeShare,
  ]);
  const statusOwnerPaid = row.status === 'paid' ? ownerAmount : 0;
  const ownerPaid = Math.min(ownerAmount, Math.max(paymentOwnerPaid, trancheOwnerPaid, statusOwnerPaid));

  const ownerRemaining = Math.max(0, sumMoneyValues([ownerAmount, -ownerPaid]));
  const isOwnerPaid = ownerAmount > 0 ? ownerRemaining <= 0.0005 : row.status === 'paid';
  return { fullAmount, ownerAmount, ownerPaid, ownerRemaining, isOwnerPaid };
}

const effectiveActualValue = (record: FinanceRecord): string | number => {
  if (record.actualAmount !== undefined && record.actualAmount !== null && String(record.actualAmount).trim() !== '') {
    return record.actualAmount;
  }
  return record.amount ?? 0;
};

/**
 * Computes Salary & Planning KPIs without double-counting already-posted bank/cash movements.
 * Since `openingBalance` is already the current bank/cash balance (which includes all posted income & expense rows
 * that carry an `accountId`), only unreceived income and unposted actuals are added/subtracted.
 */
export function computeSalaryMonthKpis(
  openingBalance: number,
  monthItems: FinanceRecord[],
  currency: string
): SalaryMonthKpis {
  const curItems = monthItems.filter(r => (r.currency || 'KWD') === currency);
  const incomeItems = curItems.filter(r => r.plannerType === 'income');
  const commitmentItems = curItems.filter(r => r.plannerType === 'commitment');

  const expectedIncomeTotal = sumMoneyValues(incomeItems.map(r => r.amount || 0));
  const receivedIncome = sumMoneyValues(incomeItems.map(r => {
    if (r.status === 'received') return effectiveActualValue(r);
    if (r.status === 'partial') return parseFlexibleNumber(r.actualAmount || 0);
    return 0;
  }));
  const unreceivedIncome = sumMoneyValues(incomeItems.map(r => {
    if (r.status === 'received') return 0;
    if (r.status === 'partial') {
      return Math.max(0, sumMoneyValues([parseFlexibleNumber(r.amount || 0), -parseFlexibleNumber(r.actualAmount || 0)]));
    }
    return parseFlexibleNumber(r.amount || 0);
  }));
  const unpostedReceivedIncome = sumMoneyValues(incomeItems.map(r => {
    if (r.accountId) return 0;
    if (r.status === 'received') return effectiveActualValue(r);
    if (r.status === 'partial') return parseFlexibleNumber(r.actualAmount || 0);
    return 0;
  }));

  const plannedCommitmentsTotal = sumMoneyValues(commitmentItems.map(r => r.amount || 0));
  const expectedCommitments = sumMoneyValues(commitmentItems.map(r => {
    if (r.status === 'paid') return 0;
    if (r.status === 'partial') {
      return Math.max(0, sumMoneyValues([parseFlexibleNumber(r.amount || 0), -parseFlexibleNumber(r.actualAmount || 0)]));
    }
    return parseFlexibleNumber(r.amount || 0);
  }));
  const paidCommitments = sumMoneyValues(commitmentItems.map(r => {
    if (r.status === 'paid') return effectiveActualValue(r);
    if (r.status === 'partial') return parseFlexibleNumber(r.actualAmount || 0);
    return 0;
  }));
  const unpostedPaidCommitments = sumMoneyValues(commitmentItems.map(r => {
    if (r.accountId) return 0;
    if (r.status === 'paid') return effectiveActualValue(r);
    if (r.status === 'partial') return parseFlexibleNumber(r.actualAmount || 0);
    return 0;
  }));

  const activeCommitmentsTotal = sumMoneyValues([expectedCommitments, unpostedPaidCommitments]);
  const totalExpectedAvailable = sumMoneyValues([openingBalance, unreceivedIncome, unpostedReceivedIncome]);
  const expectedRemaining = sumMoneyValues([totalExpectedAvailable, -activeCommitmentsTotal]);
  const actualRemaining = sumMoneyValues([openingBalance, unpostedReceivedIncome, -unpostedPaidCommitments]);

  return {
    openingBalance,
    expectedIncomeTotal,
    unreceivedIncome,
    receivedIncome,
    unpostedReceivedIncome,
    expectedCommitments,
    plannedCommitmentsTotal,
    activeCommitmentsTotal,
    paidCommitments,
    unpostedPaidCommitments,
    totalExpectedAvailable,
    expectedRemaining,
    actualRemaining,
  };
}

/**
 * Computes a Planned vs. Actual Variance Report for a single planning month and currency.
 * Groups planned budget rows by key (optional keyFn) and optionally includes unplanned ledger expenses
 * recorded outside the budget plan so the user can compare planned targets against actual spending.
 */
export function computeSalaryVarianceReport(
  openingBalance: number,
  monthItems: FinanceRecord[],
  unplannedExpenses: FinanceRecord[],
  currency: string,
  keyFn?: (item: FinanceRecord) => { key: string; title: string; category: string }
): SalaryVarianceSummary {
  const kpis = computeSalaryMonthKpis(openingBalance, monthItems, currency);
  const curItems = monthItems.filter(r => (r.currency || 'KWD') === currency);
  const curUnplanned = unplannedExpenses.filter(r => (r.currency || 'KWD') === currency);

  const grouped = new Map<string, {
    key: string;
    title: string;
    category: string;
    plannerType: 'income' | 'commitment';
    planned: number;
    actual: number;
    postedCount: number;
    totalCount: number;
  }>();

  for (const item of curItems) {
    const plannerType: 'income' | 'commitment' = item.plannerType === 'income' ? 'income' : 'commitment';
    const meta = keyFn
      ? keyFn(item)
      : {
          key: `${plannerType}|${item.title.trim().toLocaleLowerCase()}|${currency}`,
          title: item.title,
          category: item.plannerCategory || item.category || (plannerType === 'income' ? 'دخل' : 'التزام'),
        };
    const existing = grouped.get(meta.key) ?? {
      key: meta.key,
      title: meta.title,
      category: meta.category,
      plannerType,
      planned: 0,
      actual: 0,
      postedCount: 0,
      totalCount: 0,
    };
    const isPosted = plannerType === 'income'
      ? (item.status === 'received' || item.status === 'partial')
      : (item.status === 'paid' || item.status === 'partial');
    existing.planned = sumMoneyValues([existing.planned, item.amount || 0]);
    if (isPosted) {
      const postedAmt = item.status === 'partial'
        ? parseFlexibleNumber(item.actualAmount || 0)
        : effectiveActualValue(item);
      existing.actual = sumMoneyValues([existing.actual, postedAmt]);
      existing.postedCount += 1;
    }
    existing.totalCount += 1;
    grouped.set(meta.key, existing);
  }

  const rows: SalaryVarianceRow[] = [...grouped.values()].map(entry => {
    const isPosted = entry.postedCount > 0;
    const variance = entry.plannerType === 'income'
      ? sumMoneyValues([entry.actual, -entry.planned])
      : sumMoneyValues([entry.planned, -entry.actual]);

    let status: SalaryVarianceRow['status'];
    if (!isPosted) {
      status = 'pending';
    } else if (Math.abs(variance) < 0.0005) {
      status = 'matched';
    } else if (entry.plannerType === 'income') {
      status = variance > 0 ? 'surplus' : 'shortfall';
    } else {
      status = variance > 0 ? 'saved' : 'overspent';
    }

    return {
      key: entry.key,
      title: entry.title,
      category: entry.category,
      plannerType: entry.plannerType,
      currency,
      plannedAmount: entry.planned,
      actualAmount: entry.actual,
      variance,
      status,
      isPosted,
    };
  });

  // Sort income items first, then commitments
  rows.sort((a, b) => {
    if (a.plannerType !== b.plannerType) return a.plannerType === 'income' ? -1 : 1;
    return a.title.localeCompare(b.title, 'ar');
  });

  const unplannedRows: SalaryVarianceRow[] = curUnplanned.map(item => {
    const amount = parseFlexibleNumber(item.amount || 0);
    return {
      key: `unplanned-${item.id}`,
      title: item.title,
      category: item.category || item.plannerCategory || 'مصروف خارج الخطة',
      plannerType: 'commitment',
      currency,
      plannedAmount: 0,
      actualAmount: amount,
      variance: -amount,
      status: 'unplanned',
      isPosted: true,
      isUnplanned: true,
    };
  });

  const plannedIncome = kpis.expectedIncomeTotal;
  const actualIncome = kpis.receivedIncome;
  const incomeVariance = sumMoneyValues([actualIncome, -plannedIncome]);

  const plannedCommitments = kpis.plannedCommitmentsTotal;
  const actualPaidCommitments = kpis.paidCommitments;
  const unpaidPlannedCommitments = kpis.expectedCommitments;
  const unplannedLedgerExpenses = sumMoneyValues(unplannedRows.map(r => r.actualAmount));
  const totalActualSpending = sumMoneyValues([actualPaidCommitments, unplannedLedgerExpenses]);
  const commitmentVariance = sumMoneyValues([plannedCommitments, -actualPaidCommitments]);
  const totalSpendingVariance = sumMoneyValues([plannedCommitments, -totalActualSpending]);

  // The salary projection opening balance is normalized by reversing posted salary-linked
  // movements from live account balances. Both planned and actual net remaining use that
  // same pre-month opening balance so posted or partial payments never double-count or drift.
  const plannedNetRemaining = sumMoneyValues([openingBalance, plannedIncome, -plannedCommitments]);
  const actualNetRemaining = sumMoneyValues([openingBalance, actualIncome, -totalActualSpending]);
  const netVariance = sumMoneyValues([actualNetRemaining, -plannedNetRemaining]);

  return {
    currency,
    openingBalance,
    plannedIncome,
    actualIncome,
    incomeVariance,
    plannedCommitments,
    actualPaidCommitments,
    unpaidPlannedCommitments,
    unplannedLedgerExpenses,
    totalActualSpending,
    commitmentVariance,
    totalSpendingVariance,
    plannedNetRemaining,
    actualNetRemaining,
    netVariance,
    rows,
    unplannedRows,
  };
}

/**
 * Chronologically allocates a credit card repayment against unpaid KFH card obligations
 * and returns reversible allocation snapshots so deleting the repayment restores commitments atomically.
 */
export function allocateKfhCardPayment<T extends FinanceRecord>(
  commitments: T[],
  cardPrefix: string,
  paymentAmount: number,
  paymentDate: string,
  fundingAccountId: string
): { nextCommitments: T[]; allocations: KfhCommitmentAllocation[] } {
  const unpaidCandidates = commitments
    .filter(row => row.related?.startsWith(cardPrefix) && row.status !== 'paid' && parseFlexibleNumber(row.amount || 0) > 0)
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || Number(!a.id.includes(':principal:')) - Number(!b.id.includes(':principal:')) || a.id.localeCompare(b.id));

  let remaining = sumMoneyValues([paymentAmount]);
  const updates = new Map<string, Partial<FinanceRecord>>();
  const allocations: KfhCommitmentAllocation[] = [];

  for (const row of unpaidCandidates) {
    if (remaining <= 0.0001) break;
    const due = parseFlexibleNumber(row.amount || 0);
    if (due <= 0) continue;
    const applied = Math.min(due, remaining);
    remaining = Math.max(0, sumMoneyValues([remaining, -applied]));
    const left = Math.max(0, sumMoneyValues([due, -applied]));
    const hasBreakdown = row.principalAmount !== undefined || row.feeAmount !== undefined;
    const principal = parseFlexibleNumber(row.principalAmount ?? due);
    const fee = parseFlexibleNumber(row.feeAmount ?? Math.max(0, sumMoneyValues([due, -principal])));
    const partsTotal = sumMoneyValues([principal, fee]);
    const appliedPrincipal = hasBreakdown && partsTotal > 0 ? Number((applied * principal / partsTotal).toFixed(3)) : undefined;
    const appliedFee = hasBreakdown ? sumMoneyValues([applied, -(appliedPrincipal ?? 0)]) : undefined;
    allocations.push({
      commitmentId: row.id,
      previousStatus: row.status || 'active',
      previousAmount: row.amount,
      previousActualAmount: row.actualAmount,
      previousPaidDate: row.paidDate,
      previousAccountId: row.accountId,
      ...(hasBreakdown ? { previousPrincipalAmount: row.principalAmount, previousFeeAmount: row.feeAmount, appliedPrincipalAmount: appliedPrincipal, appliedFeeAmount: appliedFee } : {}),
      appliedAmount: Number(applied.toFixed(3)),
    });
    const breakdownPatch = hasBreakdown
      ? left <= 0.0005
        ? { principalAmount: '0.000', feeAmount: '0.000' }
        : {
            principalAmount: Math.max(0, sumMoneyValues([principal, -(appliedPrincipal ?? 0)])).toFixed(3),
            feeAmount: Math.max(0, sumMoneyValues([fee, -(appliedFee ?? 0)])).toFixed(3),
          }
      : {};
    updates.set(
      row.id,
      left <= 0.0005
        ? { status: 'paid', actualAmount: due.toFixed(3), paidDate: paymentDate, accountId: fundingAccountId, ...breakdownPatch }
        : { amount: left.toFixed(3), status: 'active', ...breakdownPatch }
    );
  }

  const nextCommitments = commitments.map(row => {
    const patch = updates.get(row.id);
    return patch ? ({ ...row, ...patch } as T) : row;
  });

  return { nextCommitments, allocations };
}

/**
 * Atomically reverses a credit card move:
 * - Removes the move from `moves`
 * - Removes its linked ledger movement (`card-payment-${moveId}` or any row with `sourceCardMoveId === moveId`) from `money`
 * - Restores any KFH commitments modified by this payment via its saved `kfhAllocations`
 */
export function reverseCreditCardMove<M extends CreditCardMoveLite, R extends FinanceRecord>(
  moves: M[],
  workspaceData: Record<string, R[]>,
  moveId: string
): { nextMoves: M[]; nextWorkspaceData: Record<string, R[]>; reversedLedger: boolean; restoredCommitments: number } {
  const target = moves.find(m => m.id === moveId);
  const pairedId = target?.transferPairId || moveId;
  const nextMoves = moves.filter(m => m.id !== moveId && m.id !== pairedId && m.transferPairId !== moveId && m.transferPairId !== pairedId);
  if (!target) {
    return { nextMoves, nextWorkspaceData: workspaceData, reversedLedger: false, restoredCommitments: 0 };
  }

  const prevMoney = Array.isArray(workspaceData.money) ? workspaceData.money : [];
  const nextMoney = prevMoney.filter(row => row.id !== `card-payment-${moveId}` && row.sourceCardMoveId !== moveId);
  const reversedLedger = nextMoney.length !== prevMoney.length;

  const allocations = Array.isArray(target.kfhAllocations) ? target.kfhAllocations : [];
  let restoredCommitments = 0;
  const prevCommitments = Array.isArray(workspaceData.commitments) ? workspaceData.commitments : [];
  let nextCommitments = prevCommitments;

  if (allocations.length > 0) {
    const byId = new Map(allocations.map(a => [a.commitmentId, a] as const));
    nextCommitments = prevCommitments.map(row => {
      const snap = byId.get(row.id);
      if (!snap) return row;
      restoredCommitments += 1;
      return {
        ...row,
        status: snap.previousStatus,
        amount: snap.previousAmount,
        actualAmount: snap.previousActualAmount,
        paidDate: snap.previousPaidDate,
        accountId: snap.previousAccountId,
        ...(snap.previousPrincipalAmount !== undefined ? { principalAmount: snap.previousPrincipalAmount } : {}),
        ...(snap.previousFeeAmount !== undefined ? { feeAmount: snap.previousFeeAmount } : {}),
      };
    });
  }

  return {
    nextMoves,
    nextWorkspaceData: {
      ...workspaceData,
      money: nextMoney,
      commitments: nextCommitments,
    },
    reversedLedger,
    restoredCommitments,
  };
}

export function readCreditCardStore(): CreditCardStore {
  try {
    const raw = localStorage.getItem('aamaly-credit-cards-v1');
    if (!raw) return { cards: [], moves: [] };
    const parsed = JSON.parse(raw) as Partial<CreditCardStore>;
    return {
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      moves: Array.isArray(parsed.moves) ? parsed.moves : [],
    };
  } catch {
    return { cards: [], moves: [] };
  }
}

export function getActiveCardRepaymentPlanRows(cardId: string, rows: FinanceRecord[] = []): FinanceRecord[] {
  const cardPrefix = `credit-card-obligation:${cardId}:`;
  const uniqueRows = new Map<string, FinanceRecord>();
  rows.forEach(row => uniqueRows.set(row.id, row));
  return [...uniqueRows.values()].filter(row => {
    if (row.status === 'paid' || row.status === 'completed' || isCardFeeRecord(row)) return false;
    const related = String(row.related || '');
    const scheduleId = String(row.scheduleId || '');
    const linkedToCard = row.sourceCardId === cardId || related.startsWith(cardPrefix);
    const isCardPlan =
      related.includes(':card-repayment-plan:') ||
      related.includes(':kfh-card-plan:') ||
      scheduleId.startsWith('card-repayment-plan:') ||
      scheduleId.startsWith('kfh-card-plan:');
    return linkedToCard && isCardPlan;
  });
}

export function computeCreditCardSummary(store: CreditCardStore, repaymentPlanRows: FinanceRecord[] = []) {
  const cards = (store.cards ?? []).map(card => {
    const netMoves = sumMoneyValues(
      (store.moves ?? [])
        .filter(m => m.cardId === card.id)
        .map(m => (m.kind === 'payment' || m.kind === 'transfer_in' ? -m.amount : m.amount))
    );
    const outstanding = Math.max(0, netMoves);
    const available = Math.max(0, sumMoneyValues([card.limit, -outstanding]));
    const activePlanRows = getActiveCardRepaymentPlanRows(card.id, repaymentPlanRows);
    const scheduledPrincipalOutstanding = Math.min(
      outstanding,
      sumMoneyValues(activePlanRows.map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0)))
    );
    // Direct card due is the full outstanding balance not already covered by
    // an active repayment schedule. monthlyCap is a planning preference, not
    // a reduction of the amount currently owed to the bank.
    const isKfhCard = /kfh|بيت التمويل/i.test(card.bank);
    const due = (card.id === 'warba-credit' || (card.repayment === 'full' && !isKfhCard))
      ? outstanding
      : Math.max(0, outstanding - scheduledPrincipalOutstanding);
    return {
      id: card.id,
      bank: card.bank,
      active: card.active !== false,
      limit: card.limit,
      outstanding,
      available,
      hasRepaymentPlan: activePlanRows.length > 0,
      scheduledPrincipalOutstanding,
      due,
    };
  });
  const totalOutstanding = sumMoneyValues(cards.map(c => c.outstanding));
  const totalScheduledPrincipalOutstanding = sumMoneyValues(cards.map(c => c.scheduledPrincipalOutstanding));
  const totalDue = sumMoneyValues(cards.filter(c => c.active).map(c => c.due));
  const totalUnscheduledOutstanding = Math.max(0, totalOutstanding - totalScheduledPrincipalOutstanding);
  return { cards, totalOutstanding, totalDue, totalScheduledPrincipalOutstanding, totalUnscheduledOutstanding };
}

const CARD_REPAYMENT_PLAN_RELATED_RE = /^credit-card-obligation:([^:]+):(?:card-repayment-plan:|kfh-card-plan:)/;

/**
 * Returns true when an unpaid credit-card principal repayment-plan commitment belongs to a
 * credit card whose actual current outstanding (used) balance is zero.
 * Card fees (monthly/annual/one-time) are excluded and remain active regardless of usage.
 */
export function isZeroDebtCardRepaymentPlanRow(
  row: Pick<FinanceRecord, 'id' | 'title' | 'status' | 'related' | 'category' | 'plannerCategory' | 'sourceCardId' | 'sourceCardFeeType' | 'scheduleId'>,
  cardStore: CreditCardStore
): boolean {
  if (row.status === 'paid' || row.status === 'completed') return false;
  if (isCardFeeRecord(row)) return false;

  const related = String(row.related || '');
  const relatedMatch = related.match(CARD_REPAYMENT_PLAN_RELATED_RE);
  const scheduleId = String(row.scheduleId || '');
  const isPlanSchedule =
    Boolean(relatedMatch) ||
    scheduleId.startsWith('card-repayment-plan:') ||
    scheduleId.startsWith('kfh-card-plan:') ||
    (Boolean(row.sourceCardId) &&
      (row.category === 'سداد أصل بطاقات ائتمانية' ||
        row.plannerCategory === 'أصل سداد بطاقة ائتمانية' ||
        row.plannerCategory === 'سداد بطاقة ائتمانية' ||
        /^أصل قسط فيزا|^السداد المتوقع لفيزا/.test(String(row.title || '').trim())));

  if (!isPlanSchedule) return false;

  const cardId = row.sourceCardId || relatedMatch?.[1] || '';
  if (!cardId) return false;

  const summary = computeCreditCardSummary(cardStore);
  const card = summary.cards.find(item => item.id === cardId);
  if (!card) return false;
  return card.outstanding <= 0.0005;
}

/**
 * Smart financial goal planner using real cash balances + future obligations/installments/credit cards.
 * Generates 3 actionable plans per goal (Comfortable, Balanced, Cash-Boosted) without mutating records.
 */
export function computeSmartGoalPlans(
  all: Record<string, FinanceRecord[]>,
  availableBalances: Record<string, number>,
  cardStore: CreditCardStore = { cards: [], moves: [] },
  todayIso?: string,
  emergencyReserveRatio = 0.25,
  salaryDay = 25,
  egpToKwd?: number | null
) {
  const refDate = todayIso || localIsoDate();
  const month = refDate.slice(0, 7);
  const fxRate = typeof egpToKwd === 'number' && Number.isFinite(egpToKwd) && egpToKwd > 0 ? egpToKwd : null;
  const horizonMonthsCount = 12;
  const horizonMonths = Array.from({ length: horizonMonthsCount }, (_, idx) => shiftYearMonth(month, idx));
  const monthsWindow = [month, shiftYearMonth(month, 1), shiftYearMonth(month, 2)];

  const isPermanentlyClosedRecurring = (row: { status?: string }) =>
    ['closed', 'disposed', 'cancelled', 'canceled'].includes((row.status ?? '').trim().toLowerCase());

  const monthlyFor = (row: FinanceRecord, targetMonth: string, mode: 'snapshot' | 'horizon' = 'snapshot') => {
    const recurrence = row.recurrence || 'once';
    const start = (row.startDate || row.date || '').slice(0, 7);
    const end = (row.endDate || '').slice(0, 7);
    if (recurrence === 'once') {
      if (isCardFeeRecord(row)) {
        const feeMonth = (row.date || row.startDate || '').slice(0, 7);
        return feeMonth === targetMonth ? parseFlexibleNumber(row.actualAmount || row.amount || 0) : 0;
      }
      const dueMonth = row.plannerType === 'commitment' && row.date
        ? salaryMonthForDueDate(row.date, salaryDay)
        : (row.date || row.startDate || '').slice(0, 7);
      const effectiveMonth = row.plannerType === 'commitment' && dueMonth && dueMonth < month ? month : dueMonth;
      return effectiveMonth === targetMonth ? parseFlexibleNumber(row.actualAmount || row.amount || 0) : 0;
    }
    if (start && start > targetMonth) return 0;
    if (end && end < targetMonth) return 0;
    const amount = parseFlexibleNumber(row.amount || 0);
    if (recurrence === 'yearly') {
      if (mode === 'horizon' && start.length >= 7) {
        return start.slice(5, 7) === targetMonth.slice(5, 7) ? amount : 0;
      }
      return amount / 12;
    }
    return amount;
  };

  const add = (map: Record<string, number>, currency: string, value: number) => {
    if (!Number.isFinite(value) || value <= 0) return;
    map[currency] = sumMoneyValues([map[currency] || 0, value]);
  };

  const dedupeRecords = (rows: FinanceRecord[], fallbackType: 'income' | 'commitment'): FinanceRecord[] => {
    const byId = new Map<string, FinanceRecord>();
    rows.forEach(row => byId.set(row.id, row));
    const seen = new Set<string>();
    const out: FinanceRecord[] = [];
    for (const row of byId.values()) {
      const rec = row.recurrence || 'once';
      const pType = row.plannerType || fallbackType;
      const cardFeeOnce = rec === 'once' && isCardFeeRecord(row);
      const sig = [
        String(row.title || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase(),
        pType,
        row.currency || 'KWD',
        rec,
        rec === 'once' ? (cardFeeOnce ? (row.date || '').slice(0, 7) : (row.date || '')) : String(row.dueDay || 1),
        parseFlexibleNumber(row.amount || 0).toFixed(3),
      ].join('|');
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(row);
    }
    return out;
  };

  const normalizedSalaryRows = (all.salary || [])
    .filter(row => !row.isDemo)
    .map(row =>
      row.plannerType
        ? row
        : {
            ...row,
            plannerType: String(row.title || '').includes('راتب') ? ('income' as const) : ('commitment' as const),
            recurrence: row.recurrence || ('monthly' as const),
            startDate: row.startDate || row.date,
          }
    );

  const salaryIncomeRows = dedupeRecords(
    normalizedSalaryRows.filter(row => row.plannerType === 'income'),
    'income'
  );

  const rawCommitmentRows = [
    ...(all.commitments || []).filter(row => !row.isDemo).map(row => ({ ...row, plannerType: 'commitment' as const })),
    ...normalizedSalaryRows.filter(row => row.plannerType === 'commitment'),
  ].filter(row => !row.isDemo && !row.sourceGoalId && !isZeroDebtCardRepaymentPlanRow(row, cardStore));

  const commitmentRows = dedupeRecords(rawCommitmentRows, 'commitment');

  // Determine whether EGP budget items are funded from KWD income (same consolidation rule as Salary Plan / Budget Details).
  const hasKwdIncome = salaryIncomeRows.some(row => {
    const rec = row.recurrence || 'once';
    if (rec === 'once' && !isRecordOpen(row)) return false;
    if (rec !== 'once' && isPermanentlyClosedRecurring(row)) return false;
    return (row.currency || 'KWD') === 'KWD' && horizonMonths.some(m => monthlyFor(row, m, 'horizon') > 0);
  });
  const hasEgpRecurringIncome = salaryIncomeRows.some(row => {
    const rec = row.recurrence || 'once';
    if (rec === 'once' || isPermanentlyClosedRecurring(row)) return false;
    return (row.currency || 'KWD') === 'EGP' && horizonMonths.some(m => monthlyFor(row, m, 'horizon') > 0);
  });
  const consolidateEgpToKwd = Boolean(fxRate && hasKwdIncome && !hasEgpRecurringIncome);
  const toBudgetCurrency = (cur: string, amount: number): { currency: string; amount: number } => {
    if (consolidateEgpToKwd && cur === 'EGP' && fxRate) {
      return { currency: 'KWD', amount: sumMoneyValues([amount * fxRate]) };
    }
    return { currency: cur, amount };
  };

  const income: Record<string, number> = {};
  const obligations: Record<string, number> = {};
  const recurringObligations: Record<string, number> = {};
  const upcoming3mObligations: Record<string, number> = {};
  const upcomingOneTimeObligations: Record<string, number> = {};

  const horizonIncomeTotals: Record<string, number> = {};
  const horizonObligationTotals: Record<string, number> = {};
  let hasConvertedEgpItems = false;

  const addBudget = (
    map: Record<string, number>,
    rawCur: string,
    rawAmount: number,
    allowConsolidate = false
  ) => {
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) return;
    const mapped = allowConsolidate ? toBudgetCurrency(rawCur, rawAmount) : { currency: rawCur, amount: rawAmount };
    if (allowConsolidate && rawCur === 'EGP' && mapped.currency === 'KWD') {
      hasConvertedEgpItems = true;
    }
    add(map, mapped.currency, mapped.amount);
  };

  salaryIncomeRows.forEach(row => {
    const rec = row.recurrence || 'once';
    if (rec === 'once' && !isRecordOpen(row)) return;
    if (rec !== 'once' && isPermanentlyClosedRecurring(row)) return;
    const cur = row.currency || 'KWD';
    addBudget(income, cur, monthlyFor(row, month, 'snapshot'), consolidateEgpToKwd);
    for (const m of horizonMonths) {
      addBudget(horizonIncomeTotals, cur, monthlyFor(row, m, 'horizon'), consolidateEgpToKwd);
    }
  });

  const wealthAssets = (all.wealth || []).filter(asset => !asset.isDemo);
  const propertyChargeRows = getUpcomingPropertyCharges(all.installments || []);
  propertyChargeRows.forEach(row => {
    const rawDueMonth = salaryMonthForDueDate(row.date || '', salaryDay) || (row.date || '').slice(0, 7);
    const dueMonth = rawDueMonth && rawDueMonth < month ? month : rawDueMonth;
    const cur = row.currency || 'KWD';
    const { share } = resolveInstallmentOwnerShare(row, wealthAssets);
    const amount = sumMoneyValues([parseFlexibleNumber(row.amount || 0) * share]);
    if (dueMonth === month) addBudget(obligations, cur, amount, consolidateEgpToKwd);
    if (monthsWindow.includes(dueMonth)) {
      addBudget(upcoming3mObligations, cur, amount, consolidateEgpToKwd);
      addBudget(upcomingOneTimeObligations, cur, amount, consolidateEgpToKwd);
    }
    if (horizonMonths.includes(dueMonth)) {
      addBudget(horizonObligationTotals, cur, amount, consolidateEgpToKwd);
    }
  });

  // Pending money expenses are not deducted from account balances yet, so reserve
  // them as one-time obligations rather than treating them as already paid.
  (all.money || [])
    .filter(row => !row.isDemo && row.kind === 'expense' && row.status === 'pending' &&
      !row.sourceSalaryId && !row.sourceInstallmentId && !row.sourceDownPaymentId &&
      !row.sourcePropertyChargeId && !row.sourceCardMoveId &&
      !row.sourceEgyptItemId && !row.sourceHouseholdItemId)
    .forEach(row => {
      const rawDueMonth = salaryMonthForDueDate(row.date || '', salaryDay) || (row.date || '').slice(0, 7);
      const dueMonth = rawDueMonth && rawDueMonth < month ? month : rawDueMonth;
      const cur = row.currency || 'KWD';
      const amount = parseFlexibleNumber(row.amount || 0);
      if (dueMonth === month) addBudget(obligations, cur, amount, consolidateEgpToKwd);
      if (monthsWindow.includes(dueMonth)) {
        addBudget(upcoming3mObligations, cur, amount, consolidateEgpToKwd);
        addBudget(upcomingOneTimeObligations, cur, amount, consolidateEgpToKwd);
      }
      if (horizonMonths.includes(dueMonth)) {
        addBudget(horizonObligationTotals, cur, amount, consolidateEgpToKwd);
      }
    });

  commitmentRows.forEach(row => {
    const recurrence = row.recurrence || 'once';
    // Recurring monthly/yearly commitments remain active across future months even when the
    // latest occurrence was marked paid; only one-time items stop once marked paid/completed.
    if (recurrence === 'once' && !isRecordOpen(row)) return;
    if (recurrence !== 'once' && isPermanentlyClosedRecurring(row)) return;
    const cur = row.currency || 'KWD';
    const currentAmount = monthlyFor(row, month, 'snapshot');
    addBudget(obligations, cur, currentAmount, consolidateEgpToKwd);
    if (recurrence === 'once') {
      // One-off commitments are protected separately from the recurring monthly buffer,
      // including items due in the current month.
      addBudget(upcomingOneTimeObligations, cur, currentAmount, consolidateEgpToKwd);
    } else {
      addBudget(recurringObligations, cur, currentAmount, consolidateEgpToKwd);
    }
    for (const m of monthsWindow) {
      addBudget(upcoming3mObligations, cur, monthlyFor(row, m, 'snapshot'), consolidateEgpToKwd);
      if (m !== month && recurrence === 'once') {
        addBudget(upcomingOneTimeObligations, cur, monthlyFor(row, m, 'snapshot'), consolidateEgpToKwd);
      }
    }
    for (const m of horizonMonths) {
      addBudget(horizonObligationTotals, cur, monthlyFor(row, m, 'horizon'), consolidateEgpToKwd);
    }
  });

  (all.installments || []).filter(row => !row.isDemo && row.status !== 'paid').forEach(row => {
    const { share } = resolveInstallmentOwnerShare(row, wealthAssets);
    const rem = computeInstallmentOwnerAmounts(row, share).ownerRemaining;
    if (rem <= 0) return;
    const cur = row.currency || 'KWD';
    const rawDueMonth = salaryMonthForDueDate(row.date || '', salaryDay) || (row.date || '').slice(0, 7);
    const dueMonth = rawDueMonth && rawDueMonth < month ? month : rawDueMonth;
    if (dueMonth === month) addBudget(obligations, cur, rem, consolidateEgpToKwd);
    if (monthsWindow.includes(dueMonth)) {
      addBudget(upcoming3mObligations, cur, rem, consolidateEgpToKwd);
      addBudget(upcomingOneTimeObligations, cur, rem, consolidateEgpToKwd);
    }
    if (horizonMonths.includes(dueMonth)) {
      addBudget(horizonObligationTotals, cur, rem, consolidateEgpToKwd);
    }
  });

  // Include active credit card monthly dues in KWD obligations (capped by remaining outstanding debt over the horizon)
  const cardSummary = computeCreditCardSummary(cardStore, [...(all.commitments || []), ...(all.salary || [])]);
  if (cardSummary.totalDue > 0) {
    add(obligations, 'KWD', cardSummary.totalDue);
    add(recurringObligations, 'KWD', cardSummary.totalDue);
    add(upcoming3mObligations, 'KWD', Math.min(cardSummary.totalOutstanding, cardSummary.totalDue * 3));
    add(horizonObligationTotals, 'KWD', Math.min(cardSummary.totalOutstanding, cardSummary.totalDue * horizonMonthsCount));
  }

  const roundCur = (val: number, cur: string) => Number(val.toFixed(cur === 'KWD' ? 3 : 2));

  const horizonCurrencies = Array.from(
    new Set([
      ...Object.keys(income),
      ...Object.keys(obligations),
      ...Object.keys(horizonIncomeTotals),
      ...Object.keys(horizonObligationTotals),
    ])
  );

  const horizonIncome: Record<string, number> = {};
  const horizonObligations: Record<string, number> = {};
  const surplusByCurrency: Record<string, number> = {};
  for (const cur of horizonCurrencies) {
    const avgInc = roundCur((horizonIncomeTotals[cur] || 0) / horizonMonthsCount, cur);
    const avgObl = roundCur((horizonObligationTotals[cur] || 0) / horizonMonthsCount, cur);
    if (avgInc > 0) horizonIncome[cur] = avgInc;
    if (avgObl > 0) horizonObligations[cur] = avgObl;
    surplusByCurrency[cur] = Math.max(0, roundCur(sumMoneyValues([avgInc, -avgObl]), cur));
  }

  const cash: Record<string, number> = {};
  (all.money || [])
    .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
    .forEach(account => {
      const cur = account.currency || 'KWD';
      cash[cur] = sumMoneyValues([cash[cur] || 0, availableBalances[account.id] || 0]);
    });

  const deployableCash: Record<string, number> = {};
  for (const cur of Object.keys(cash)) {
    const reserve = Math.max(0, sumMoneyValues([(cash[cur] || 0) * emergencyReserveRatio]));
    // Compare the emergency reserve with recurring monthly obligations only.
    // Protect one-time commitments and installments separately, including current-month due items.
    const recurringBuffer = Math.max(reserve, Math.max(0, recurringObligations[cur] || 0));
    const bufferNeeded = sumMoneyValues([recurringBuffer, Math.max(0, upcomingOneTimeObligations[cur] || 0)]);
    deployableCash[cur] = Math.max(0, sumMoneyValues([cash[cur] || 0, -bufferNeeded]));
  }

  const activeGoals = (all.goals || []).filter(goal => !goal.isDemo && goal.status === 'active');
  const [curYear, curMon] = month.split('-').map(Number);

  const computeMonthsLeft = (deadlineRaw?: string): number | null => {
    const dl = String(deadlineRaw || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dl)) return null;
    const [dlY, dlM] = dl.slice(0, 7).split('-').map(Number);
    if (!Number.isFinite(dlY) || !Number.isFinite(dlM)) return null;
    return Math.max(1, (dlY - curYear) * 12 + (dlM - curMon) + 1);
  };

  interface GoalMeta {
    goal: FinanceRecord;
    currency: string;
    fundingCurrency: string;
    toFundingRate: number;
    target: number;
    saved: number;
    remaining: number;
    monthsLeft: number | null;
    requiredMonthly: number;
    weight: number;
    balancedCapInFunding: number;
    remainingInFunding: number;
  }

  const ceilCur = (val: number, cur: string) => {
    const scale = cur === 'KWD' ? 1000 : 100;
    return Math.ceil(val * scale - 1e-9) / scale;
  };

  const goalMetas: GoalMeta[] = activeGoals.map(goal => {
    const currency = goal.currency || 'KWD';
    const target = parseFlexibleNumber(goal.amount || 0);
    const saved = parseFlexibleNumber(goal.goalSavedAmount || 0);
    const remaining = Math.max(0, sumMoneyValues([target, -saved]));
    const monthsLeft = computeMonthsLeft(goal.goalDeadline);
    const requiredMonthly = remaining > 0 && monthsLeft ? ceilCur(remaining / monthsLeft, currency) : 0;
    const baseWeight = goal.priority === 'essential' ? 3 : goal.priority === 'flexible' ? 1 : 2;
    const urgencyBoost = monthsLeft !== null ? (monthsLeft <= 6 ? 1.5 : monthsLeft <= 12 ? 1.25 : 1) : 1;
    const weight = baseWeight * urgencyBoost;

    const fundedFromKwd = Boolean(
      consolidateEgpToKwd &&
      fxRate &&
      currency === 'EGP' &&
      (surplusByCurrency.EGP || 0) <= 0 &&
      (surplusByCurrency.KWD || 0) > 0
    );
    const fundingCurrency = fundedFromKwd ? 'KWD' : currency;
    const toFundingRate = fundedFromKwd && fxRate ? fxRate : 1;
    const remainingInFunding = remaining * toFundingRate;
    const balancedCapInFunding = monthsLeft && requiredMonthly > 0
      ? Math.min(remainingInFunding, requiredMonthly * toFundingRate)
      : remainingInFunding;

    return {
      goal,
      currency,
      fundingCurrency,
      toFundingRate,
      target,
      saved,
      remaining,
      monthsLeft,
      requiredMonthly,
      weight,
      balancedCapInFunding,
      remainingInFunding,
    };
  });

  // Water-filling surplus allocation per funding currency:
  // Respects priority & deadline urgency while preventing a goal with a feasible deadline from
  // hogging surplus beyond its required monthly target.
  const balancedFundingAlloc = new Map<string, number>();
  const maxFundingShare = new Map<string, number>();
  const fundingCurrencies = Array.from(new Set(goalMetas.map(g => g.fundingCurrency)));

  for (const fCur of fundingCurrencies) {
    const group = goalMetas.filter(g => g.fundingCurrency === fCur && g.remainingInFunding > 0);
    const totalSurplus = surplusByCurrency[fCur] || 0;
    const totalWeightAll = group.reduce((sum, g) => sum + g.weight, 0);
    for (const g of group) {
      maxFundingShare.set(g.goal.id, totalWeightAll > 0 ? totalSurplus * (g.weight / totalWeightAll) : 0);
    }

    let unallocated = totalSurplus;
    let open = [...group];
    const settled = new Map<string, number>();

    while (open.length > 0 && unallocated > 0.0005) {
      const openWeight = open.reduce((sum, g) => sum + g.weight, 0);
      if (openWeight <= 0) break;
      let clampedAny = false;
      const nextOpen: GoalMeta[] = [];
      for (const g of open) {
        const current = settled.get(g.goal.id) || 0;
        const share = unallocated * (g.weight / openWeight);
        const capRemaining = Math.max(0, g.balancedCapInFunding - current);
        if (share >= capRemaining - 0.0001) {
          settled.set(g.goal.id, current + capRemaining);
          unallocated = Math.max(0, unallocated - capRemaining);
          clampedAny = true;
        } else {
          nextOpen.push(g);
        }
      }
      if (!clampedAny) {
        for (const g of open) {
          const current = settled.get(g.goal.id) || 0;
          const share = unallocated * (g.weight / openWeight);
          settled.set(g.goal.id, current + share);
        }
        unallocated = 0;
        break;
      }
      open = nextOpen;
    }

    for (const g of group) {
      balancedFundingAlloc.set(g.goal.id, settled.get(g.goal.id) || 0);
    }
  }

  const cashWeightsByCurrency: Record<string, number> = {};
  goalMetas.forEach(g => {
    cashWeightsByCurrency[g.currency] = (cashWeightsByCurrency[g.currency] || 0) + g.weight;
  });

  const adoptedByGoalId = new Map<string, string>();
  (all.commitments || []).filter(r => !r.isDemo && r.sourceGoalId).forEach(r => {
    if (r.sourceGoalId) adoptedByGoalId.set(r.sourceGoalId, r.id);
  });

  const plans: SmartGoalPlan[] = goalMetas.map(meta => {
    const { goal, currency, target, saved, remaining, monthsLeft, requiredMonthly, toFundingRate } = meta;
    const allocatedInFunding = balancedFundingAlloc.get(goal.id) || 0;
    const maxShareInFunding = maxFundingShare.get(goal.id) || 0;
    const balancedMonthly = roundCur(Math.min(remaining, allocatedInFunding / toFundingRate), currency);
    const comfortableMonthly = roundCur(Math.min(remaining, balancedMonthly * 0.65), currency);

    const freeCash = deployableCash[currency] || 0;
    const cashShareFactor = cashWeightsByCurrency[currency] ? meta.weight / cashWeightsByCurrency[currency] : 0;
    const upfrontFromCash = roundCur(Math.min(remaining * 0.5, freeCash * cashShareFactor), currency);
    const afterCashRemaining = Math.max(0, remaining - upfrontFromCash);
    const fullShareMonthly = maxShareInFunding / toFundingRate;
    const boostedMonthly = roundCur(
      afterCashRemaining > 0
        ? Math.min(afterCashRemaining, Math.max(balancedMonthly, fullShareMonthly))
        : 0,
      currency
    );

    const makeOption = (
      tier: SmartGoalOption['tier'],
      upfront: number,
      monthly: number
    ): SmartGoalOption => {
      const remAfterUpfront = Math.max(0, remaining - upfront);
      const months = remAfterUpfront <= 0.0005 ? 0 : monthly > 0 ? Math.ceil(remAfterUpfront / monthly) : null;
      const completionYm = months !== null ? shiftYearMonth(month, Math.max(0, months - 1)) : null;
      return {
        tier,
        upfrontFromCash: upfront,
        monthlyContribution: monthly,
        months,
        estimatedCompletion: completionYm,
      };
    };

    const months = remaining <= 0.0005 ? 0 : balancedMonthly > 0 ? Math.ceil(remaining / balancedMonthly) : null;
    const completionYm = months !== null ? shiftYearMonth(month, Math.max(0, months - 1)) : null;
    const completion = completionYm
      ? new Date(Number(completionYm.slice(0, 4)), Number(completionYm.slice(5, 7)) - 1, 1)
      : null;
    const shortfallMonthly = monthsLeft && remaining > 0
      ? roundCur(Math.max(0, requiredMonthly - balancedMonthly), currency)
      : 0;
    const deadlineFeasible = !monthsLeft || remaining <= 0.0005 || shortfallMonthly < 0.005;

    return {
      goal,
      currency,
      target,
      saved,
      remaining,
      monthlyAmount: balancedMonthly,
      months,
      completion,
      monthsLeft,
      requiredMonthly,
      shortfallMonthly,
      deadlineFeasible,
      options: [
        makeOption('comfortable', 0, comfortableMonthly),
        makeOption('balanced', 0, balancedMonthly),
        makeOption('cash_boosted', upfrontFromCash, boostedMonthly),
      ],
      adoptedCommitmentId: adoptedByGoalId.get(goal.id) ?? null,
    };
  });

  return {
    month,
    horizonMonths: horizonMonthsCount,
    egpConsolidatedToKwd: consolidateEgpToKwd && hasConvertedEgpItems,
    income,
    obligations,
    horizonIncome,
    horizonObligations,
    upcoming3mObligations,
    cash,
    deployableCash,
    surplus: surplusByCurrency,
    plans,
  };
}

function fmtNum(value: number, currency: string): string {
  const digits = currency === 'KWD' ? 3 : 2;
  return `${value.toFixed(digits)} ${currency}`;
}

/**
 * Builds a complete, grounded, size-bounded financial snapshot for the AI assistant.
 * Covers accounts, currency totals, current vs previous month cash flow & categories,
 * recent transactions/transfers, credit cards, open commitments & installments,
 * salary items + 3-month cash-flow projections, wealth/net worth, and goals.
 */
export function buildFinancialContextForAI(
  workspaceData: Record<string, FinanceRecord[]>,
  cardStore: CreditCardStore,
  language: 'ar' | 'en',
  referenceDate?: string,
  salaryDay = 25
): string {
  const ar = language === 'ar';
  const real = (sec: string) => (workspaceData[sec] ?? []).filter(r => !r.isDemo);
  const allMoneyRows = real('money');
  const moneyRows = allMoneyRows.filter(row => row.status !== 'pending');
  const accounts = computeAccountBalanceList(moneyRows);
  const currencyTotals = computeCurrencyTotals(moneyRows);
  const todayStr = referenceDate || localIsoDate();
  const currentMonth = todayStr.slice(0, 7);
  const prevMonth = shiftYearMonth(currentMonth, -1);
  const cashFlow = computeMonthlyCashFlow(moneyRows, currentMonth);
  const prevCashFlow = computeMonthlyCashFlow(moneyRows, prevMonth);
  const cardSummary = computeCreditCardSummary(cardStore, [...(workspaceData.commitments || []), ...(workspaceData.salary || [])]);
  const accountReconciliation = computeAccountReconciliation(moneyRows);

  const lines: string[] = [];
  lines.push(ar
    ? `لقطة مالية موثّقة من تطبيق أعمالي بتاريخ ${todayStr} (الشهر الحالي: ${currentMonth}):`
    : `Verified Aamaly financial snapshot as of ${todayStr} (current month: ${currentMonth}):`);

  lines.push(ar
    ? '\n[0] منهجية قراءة اللقطة: الأرصدة الحالية من الحسابات البنكية/النقدية؛ التدفق النقدي في [2] حركات فعلية مرحّلة خلال الشهر فقط ويستبعد المعلّق؛ خطة الدخل المتوقع في [6] منفصلة عن الدخل الفعلي؛ أحدث الحركات في [3] عينة من آخر 7 حركات وليست إجمالي الشهر؛ لا تجمع العملات المختلفة ولا تعتبر التحويل بين حسابات المستخدم مصروفًا شخصيًا.'
    : '\n[0] Snapshot methodology: balances are current bank/cash balances; [2] is posted actual ledger activity for the month and excludes pending rows; planned income is separate in [6]; [3] shows only the latest 7 movements and is not a monthly total; never combine currencies or treat an internal transfer as personal spending.');

  // 1. Currency Totals & Per-Account Balances
  const totalEntries = Object.entries(currencyTotals);
  lines.push(ar ? '\n[1] إجمالي الأرصدة المتاحة حسب العملة:' : '\n[1] Total Available Balances by Currency:');
  if (totalEntries.length) {
    lines.push(totalEntries.map(([cur, val]) => `- ${fmtNum(val, cur)}`).join('\n'));
  } else {
    lines.push(ar ? '- لا توجد حسابات مسجلة.' : '- No accounts recorded.');
  }
  if (accounts.length) {
    lines.push(ar ? 'تفصيل الحسابات:' : 'Accounts breakdown:');
    for (const acc of accounts.slice(0, 12)) {
      lines.push(`- ${acc.title} (${acc.kind}): ${fmtNum(acc.balance, acc.currency)}`);
    }
  }

  // 1B. Account reconciliation and unlinked movements
  lines.push(ar
    ? '\n[1ب] مطابقة الأرصدة والحركات غير المرتبطة: الفرق = الرصيد الحالي - الرصيد المحسوب من الافتتاحي والحركات المرتبطة.'
    : '\n[1B] Account reconciliation and unlinked movements: difference = current balance - balance reconstructed from opening balance and linked movements.');
  for (const item of accountReconciliation.accountReconciliation) {
    lines.push(`- ${item.currency}: افتتاحي ${fmtNum(item.opening, item.currency)} | دخل مرتبط ${fmtNum(item.linkedIncome, item.currency)} | مصروف مرتبط ${fmtNum(item.linkedExpense, item.currency)} | تحويلات داخلة ${fmtNum(item.incomingTransfers, item.currency)} | تحويلات خارجة ${fmtNum(item.outgoingTransfers, item.currency)} | رصيد محسوب ${fmtNum(item.expected, item.currency)} | رصيد حالي ${fmtNum(item.ending, item.currency)} | فرق ${fmtNum(item.difference, item.currency)}`);
  }
  for (const [cur, totals] of Object.entries(accountReconciliation.unlinkedMoneyTotals)) {
    if (totals.income > 0 || totals.expense > 0) {
      lines.push(ar
        ? `- ${cur}: حركات غير مرتبطة بحساب مسجل (غير داخلة في رصيد الحساب): دخل ${fmtNum(totals.income, cur)} | مصروف ${fmtNum(totals.expense, cur)}`
        : `- ${cur}: movements not linked to a recorded account (not included in account balances): income ${fmtNum(totals.income, cur)} | expense ${fmtNum(totals.expense, cur)}`);
    }
  }
  if (accountReconciliation.incompleteTransferCount > 0) {
    lines.push(ar
      ? `- تنبيه: ${accountReconciliation.incompleteTransferCount} تحويلًا بين عملتين بلا مبلغ وجهة مؤكد؛ لا يمكن تسويته بدقة.`
      : `- Warning: ${accountReconciliation.incompleteTransferCount} cross-currency transfer(s) lack a confirmed destination amount and cannot be reconciled exactly.`);
  }

  // 2. Current Month vs Previous Month Cash Flow & Expense Categories
  lines.push(ar
    ? `\n[2] التدفق النقدي للشهر ${currentMonth} ومقارنته مع ${prevMonth}:`
    : `\n[2] Cash Flow for ${currentMonth} vs ${prevMonth}:`);
  const allCfCurrencies = Array.from(new Set([...Object.keys(cashFlow.byCurrency), ...Object.keys(prevCashFlow.byCurrency)]));
  if (allCfCurrencies.length) {
    for (const cur of allCfCurrencies) {
      const curTotals = cashFlow.byCurrency[cur] ?? { income: 0, expense: 0, net: 0 };
      const prevTotals = prevCashFlow.byCurrency[cur];
      let comparison = '';
      if (prevTotals) {
        const expDiff = curTotals.expense - prevTotals.expense;
        const pct = prevTotals.expense > 0 ? ` (${expDiff >= 0 ? '+' : ''}${((expDiff / prevTotals.expense) * 100).toFixed(1)}%)` : '';
        comparison = ar
          ? ` | الشهر السابق (${prevMonth}): مصروف ${fmtNum(prevTotals.expense, cur)}، فرق المصروف ${expDiff >= 0 ? '+' : ''}${fmtNum(expDiff, cur)}${pct}`
          : ` | Prev (${prevMonth}): Expense ${fmtNum(prevTotals.expense, cur)}, delta ${expDiff >= 0 ? '+' : ''}${fmtNum(expDiff, cur)}${pct}`;
      }
      lines.push(ar
        ? `- ${cur}: دخل ${fmtNum(curTotals.income, cur)} | مصروف ${fmtNum(curTotals.expense, cur)} | صافي ${fmtNum(curTotals.net, cur)}${comparison}`
        : `- ${cur}: Income ${fmtNum(curTotals.income, cur)} | Expense ${fmtNum(curTotals.expense, cur)} | Net ${fmtNum(curTotals.net, cur)}${comparison}`);
      const cats = Object.entries(cashFlow.expenseByCategory[cur] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
      if (cats.length) {
        lines.push((ar ? '  أبرز فئات المصروف: ' : '  Top expense categories: ') + cats.map(([k, v]) => `${k}: ${fmtNum(v, cur)}`).join('، '));
      }
    }
  } else {
    lines.push(ar ? '- لا توجد حركات دخل أو مصروف مسجلة في الشهر الحالي أو السابق.' : '- No income or expense transactions recorded for current or previous month.');
  }

  // 2B. Non-personal Custody (Third-Party Trusts) & Company Funds held in accounts
  const custodyTotalsByCur: Record<string, number> = {};
  const companyTotalsByCur: Record<string, number> = {};
  for (const row of moneyRows) {
    const amt = parseFlexibleNumber(row.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const cur = (row.currency || 'KWD').toUpperCase();
    const dir = row.movementDirection ?? (row.kind === 'income' ? 'in' : 'out');
    const signed = dir === 'in' ? amt : -amt;
    if (row.accountingType === 'custody' || row.kind === 'custody') {
      custodyTotalsByCur[cur] = sumMoneyValues([custodyTotalsByCur[cur] ?? 0, signed]);
    } else if (row.accountingType === 'company' || row.kind === 'company_funds') {
      companyTotalsByCur[cur] = sumMoneyValues([companyTotalsByCur[cur] ?? 0, signed]);
    }
  }
  const custodyEntries = Object.entries(custodyTotalsByCur).filter(([, v]) => Math.abs(v) > 0.0005);
  const companyEntries = Object.entries(companyTotalsByCur).filter(([, v]) => Math.abs(v) > 0.0005);
  if (custodyEntries.length || companyEntries.length) {
    lines.push(ar
      ? '\n[2ب] أرصدة غير شخصية (مستبعدة من الدخل والمصروف وصافي الثروة الشخصية):'
      : '\n[2B] Non-Personal Balances (excluded from personal income, expenses & net worth):');
    if (custodyEntries.length) {
      lines.push((ar ? '- أمانات وأموال للغير (التزام للغير): ' : '- Third-party custody liabilities: ') +
        custodyEntries.map(([cur, v]) => fmtNum(v, cur)).join(' · '));
    }
    if (companyEntries.length) {
      lines.push((ar ? '- أموال شركات وجهات مستقلة: ' : '- Independent company/entity funds: ') +
        companyEntries.map(([cur, v]) => fmtNum(v, cur)).join(' · '));
    }
  }

  // 3. Recent Transactions & Transfers
  const recentMoves = allMoneyRows
    .filter(r => r.kind !== 'bank' && r.kind !== 'cash')
    .slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 7);
  if (recentMoves.length) {
    lines.push(ar ? '\n[3] أحدث الحركات والتحويلات:' : '\n[3] Recent Transactions & Transfers:');
    for (const m of recentMoves) {
      const amt = parseFlexibleNumber(m.amount || 0);
      const label = m.kind === 'transfer'
        ? `${m.fromAccount || ''} -> ${m.toAccount || ''}`.trim() || m.title
        : m.counterpartyName
          ? `${m.title} (${m.counterpartyName})`
          : m.title;
      const incompleteCrossCurrencyTransfer = m.kind === 'transfer' && Boolean(m.toCurrency && m.toCurrency !== m.currency && !m.convertedAmount);
      const amountLabel = m.kind === 'transfer' && m.toCurrency && m.toCurrency !== m.currency && m.convertedAmount
        ? `${fmtNum(amt, m.currency || 'KWD')} -> ${fmtNum(parseFlexibleNumber(m.convertedAmount), m.toCurrency)}`
        : incompleteCrossCurrencyTransfer
          ? `${fmtNum(amt, m.currency || 'KWD')} -> ${ar ? 'مبلغ الوجهة غير مسجل' : 'destination amount missing'}`
          : fmtNum(amt, m.currency || 'KWD');
      const statusNotes = [
        m.status === 'pending' ? (ar ? 'معلّق - غير مرحّل' : 'pending - not posted') : '',
        incompleteCrossCurrencyTransfer ? (ar ? 'تحويل غير مكتمل' : 'incomplete transfer') : '',
        m.accountingType && m.accountingType !== 'personal_expense' && m.accountingType !== 'personal_income' ? m.accountingType : '',
      ].filter(Boolean);
      const statusLabel = statusNotes.length ? ` (${statusNotes.join('؛ ')})` : '';
      lines.push(`- ${m.date} | ${m.kind}${statusLabel} | ${label}: ${amountLabel}`);
    }
  }

  // 4. Credit Cards
  lines.push(ar ? '\n[4] البطاقات الائتمانية (الفيز):' : '\n[4] Credit Cards:');
  if (cardSummary.cards.length) {
    for (const c of cardSummary.cards.slice(0, 8)) {
      lines.push(ar
        ? `- ${c.bank} (${c.active ? 'نشطة' : 'مغلقة'}): حد ${c.limit.toFixed(3)} | مستخدم ${c.outstanding.toFixed(3)} | متاح ${c.available.toFixed(3)} | رصيد غير مغطى بخطة سداد ${c.due.toFixed(3)} KWD`
        : `- ${c.bank} (${c.active ? 'active' : 'closed'}): limit ${c.limit.toFixed(3)} | used ${c.outstanding.toFixed(3)} | available ${c.available.toFixed(3)} | uncovered balance without a repayment plan ${c.due.toFixed(3)} KWD`);
    }
  } else {
    lines.push(ar ? '- لا توجد بطاقات ائتمانية مسجلة.' : '- No credit cards recorded.');
  }

  // 5. Open Commitments & Upcoming Installments
  const wealthAssetsForShare = real('wealth').filter(r => r.status !== 'disposed');
  const openCommitments = real('commitments').filter(
    row => isRecordOpen(row) && !isZeroDebtCardRepaymentPlanRow(row, cardStore),
  );
  const openInstallments = real('installments').filter(isRecordOpen);
  const propertyChargeObligations = getUpcomingPropertyCharges(real('installments'));
  const effectiveInstallmentAmount = (row: FinanceRecord): number => {
    const { share } = resolveInstallmentOwnerShare(row, wealthAssetsForShare);
    return computeInstallmentOwnerAmounts(row, share).ownerRemaining;
  };
  const effectivePropertyChargeAmount = (row: FinanceRecord): number => {
    const { share } = resolveInstallmentOwnerShare(row, wealthAssetsForShare);
    return sumMoneyValues([parseFlexibleNumber(row.amount || 0) * share]);
  };
  const effectiveObligationAmount = (row: FinanceRecord): number => {
    if (openInstallments.some(item => item.id === row.id)) return effectiveInstallmentAmount(row);
    if (propertyChargeObligations.some(item => item.id === row.id)) return effectivePropertyChargeAmount(row);
    return parseFlexibleNumber(row.amount || 0);
  };
  const pendingExpenseObligations: FinanceRecord[] = real('money')
    .filter(row => row.kind === 'expense' && row.status === 'pending' &&
      !row.sourceSalaryId && !row.sourceInstallmentId && !row.sourceDownPaymentId &&
      !row.sourcePropertyChargeId && !row.sourceCardMoveId &&
      !row.sourceEgyptItemId && !row.sourceHouseholdItemId)
    .map(row => ({
      ...row,
      plannerType: 'commitment',
      recurrence: 'once',
      startDate: row.date,
      priority: 'essential',
    }));
  const upcomingAll = [...openCommitments, ...openInstallments, ...propertyChargeObligations, ...pendingExpenseObligations]
    .filter(r => r.date && effectiveObligationAmount(r) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  // An unpaid item is overdue when its due date has passed, even if its
  // stored workflow status still says "upcoming" or "pending". This is a
  // display-only classification: never mutate source status or posting state.
  const isOverdue = (row: FinanceRecord): boolean => {
    const status = String(row.status || '').trim().toLowerCase();
    const explicitlyOverdue = ['overdue', 'متأخر', 'متأخرة'].includes(status);
    const dueDate = String(row.date || '');
    const hasValidDueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
    return explicitlyOverdue || (hasValidDueDate && dueDate < todayStr && isRecordOpen(row));
  };
  const overdueCount = upcomingAll.filter(isOverdue).length;
  lines.push(ar
    ? `\n[5] الالتزامات والأقساط المفتوحة (${openCommitments.length + propertyChargeObligations.length + pendingExpenseObligations.length} التزام، ${openInstallments.length} قسط، متأخر: ${overdueCount}):`
    : `\n[5] Open Obligations & Installments (${openCommitments.length + propertyChargeObligations.length + pendingExpenseObligations.length} commitments, ${openInstallments.length} installments, overdue: ${overdueCount}):`);
  for (const row of upcomingAll.slice(0, 10)) {
    const amt = effectiveObligationAmount(row);
    const tag = isOverdue(row) ? (ar ? ' [متأخر]' : ' [OVERDUE]') : '';
    lines.push(`- ${row.date}${tag} | ${row.title}: ${fmtNum(amt, row.currency || 'KWD')}`);
  }

  // Critical forward obligations are placed early so they survive the context size cap.
  // De-duplicate salary-plan commitments against the commitments module by record id.
  const openSalaryCommitments = real('salary').filter(
    r => r.plannerType === 'commitment' && isRecordOpen(r) && !isZeroDebtCardRepaymentPlanRow(r, cardStore),
  );
  const uniqueCommitments = Array.from(new Map([
    ...openCommitments,
    ...openSalaryCommitments,
    ...pendingExpenseObligations,
  ].map(row => [row.id, row])).values());
  const criticalObligations = [...uniqueCommitments, ...openInstallments, ...propertyChargeObligations]
    .filter(row => (row.date || row.startDate) && effectiveObligationAmount(row) > 0)
    .sort((a, b) => (a.date || a.startDate || '').localeCompare(b.date || b.startDate || ''));
  lines.push(ar
    ? '\n[5A] قائمة الاستحقاقات القادمة — راجعها قبل أي حكم أو توصية:'
    : '\n[5A] Upcoming due items — review before any assessment or recommendation:');
  const dueTotals = new Map<string, number>();
  for (const row of criticalObligations) {
    const dueDate = row.date || row.startDate || '';
    const rawDueMonth = row.recurrence && row.recurrence !== 'once'
      ? (row.startDate || dueDate).slice(0, 7)
      : isCardFeeRecord(row)
        ? dueDate.slice(0, 7)
        : (row.plannerType === 'commitment' ? (salaryMonthForDueDate(dueDate, salaryDay) || dueDate.slice(0, 7)) : dueDate.slice(0, 7));
    const dueMonth = rawDueMonth && rawDueMonth < currentMonth ? currentMonth : rawDueMonth;
    const cur = row.currency || 'KWD';
    const key = `${dueMonth}|${cur}`;
    dueTotals.set(key, sumMoneyValues([dueTotals.get(key) || 0, effectiveObligationAmount(row)]));
  }
  for (const [key, total] of dueTotals) {
    const [month, cur] = key.split('|');
    lines.push(`- ${ar ? 'إجمالي مسجل' : 'Recorded total'} ${month} (${cur}): ${fmtNum(total, cur)}`);
  }
  for (const row of criticalObligations.slice(0, 45)) {
    const dueDate = row.date || row.startDate || '-';
    const cur = row.currency || 'KWD';
    const recurrence = row.recurrence && row.recurrence !== 'once' ? `, ${row.recurrence}` : '';
    const type = row.scheduleType ? `, ${row.scheduleType}` : '';
    lines.push(`- ${dueDate} | ${row.title} | ${fmtNum(effectiveObligationAmount(row), cur)} | ${row.status || 'open'}${recurrence}${type}`);
  }
  if (criticalObligations.length > 45) {
    lines.push(ar
      ? `- تنبيه: عُرض أقرب 45 استحقاقًا من أصل ${criticalObligations.length}؛ لا تعتبر القائمة كاملة.`
      : `- Warning: first 45 of ${criticalObligations.length} due items shown; list is not complete.`);
  }
  if (!criticalObligations.length) {
    lines.push(ar ? '- لا توجد استحقاقات بتاريخ/بداية مسجلة في البيانات المرسلة.' : '- No dated due items found in the supplied data.');
  }

  // 6. Salary Plan & 3-Month Cash-Flow Projection
  const salaryRows = real('salary').filter(r => !isZeroDebtCardRepaymentPlanRow(r, cardStore));
  const next3Months = [currentMonth, shiftYearMonth(currentMonth, 1), shiftYearMonth(currentMonth, 2)];
  const projCurrencies = Array.from(new Set([
    ...salaryRows.map(r => r.currency || 'KWD'),
    ...openCommitments.map(r => r.currency || 'KWD'),
    ...openInstallments.map(r => r.currency || 'KWD'),
    ...propertyChargeObligations.map(r => r.currency || 'KWD'),
    ...pendingExpenseObligations.map(r => r.currency || 'KWD'),
  ]));

  if (salaryRows.length || openCommitments.length || openInstallments.length || propertyChargeObligations.length || pendingExpenseObligations.length) {
    lines.push(ar ? '\n[6] خطة الراتب وتوقعات التدفق النقدي لـ 3 أشهر قادمة:' : '\n[6] Salary Plan & 3-Month Cash-Flow Projection:');
    lines.push(ar
      ? `- عدد سجلات خطة الراتب: ${salaryRows.length} (المعروض أدناه أول 6 فقط).`
      : `- Salary-plan records: ${salaryRows.length} (only the first 6 are listed below).`);
    for (const s of salaryRows.slice(0, 6)) {
      const amt = parseFlexibleNumber(s.amount || 0);
      lines.push(`- ${s.title} (${s.plannerType || 'income'}, ${s.recurrence || 'monthly'}): ${fmtNum(amt, s.currency || 'KWD')}`);
    }
    const occursIn = (row: FinanceRecord, targetMonth: string) => {
      const rec = row.recurrence || 'once';
      const start = (row.startDate || row.date || '').slice(0, 7);
      const end = (row.endDate || '').slice(0, 7);
      if (rec === 'once') {
        const dueMonth = isCardFeeRecord(row)
          ? (row.date || '').slice(0, 7)
          : row.plannerType === 'commitment' && row.date
            ? salaryMonthForDueDate(row.date, salaryDay)
            : (row.date || '').slice(0, 7);
        const effectiveMonth = dueMonth && dueMonth < currentMonth ? currentMonth : dueMonth;
        return effectiveMonth === targetMonth;
      }
      if (start && start > targetMonth) return false;
      if (end && end < targetMonth) return false;
      if (rec === 'yearly') return (row.startDate || row.date || '').slice(5, 7) === targetMonth.slice(5, 7);
      return true;
    };

    for (const cur of projCurrencies.slice(0, 3)) {
      const monthSummaries = next3Months.map(m => {
        const inc = sumMoneyValues(
          salaryRows
            .filter(r => (r.currency || 'KWD') === cur && r.plannerType === 'income' && occursIn(r, m))
            .map(r => r.amount || 0)
        );
        const com = sumMoneyValues(
          [...openCommitments, ...openSalaryCommitments, ...pendingExpenseObligations]
            .filter((row, idx, arr) => arr.findIndex(x => x.id === row.id) === idx)
            .filter(r => (r.currency || 'KWD') === cur && occursIn(r, m))
            .map(r => r.amount || 0)
        );
        const installmentTotal = sumMoneyValues(
          openInstallments
            .filter(r => {
              const dueMonth = salaryMonthForDueDate(r.date || '', salaryDay) || (r.date || '').slice(0, 7);
              const effectiveMonth = dueMonth && dueMonth < currentMonth ? currentMonth : dueMonth;
              return (r.currency || 'KWD') === cur && effectiveMonth === m;
            })
            .map(r => effectiveInstallmentAmount(r))
        );
        const propertyChargeTotal = sumMoneyValues(
          propertyChargeObligations
            .filter(r => {
              const dueMonth = salaryMonthForDueDate(r.date || '', salaryDay) || (r.date || '').slice(0, 7);
              const effectiveMonth = dueMonth && dueMonth < currentMonth ? currentMonth : dueMonth;
              return (r.currency || 'KWD') === cur && effectiveMonth === m;
            })
            .map(r => effectivePropertyChargeAmount(r))
        );
        const inst = sumMoneyValues([installmentTotal, propertyChargeTotal]);
        // Card outstanding is a current uncovered balance, not a dated monthly installment.
        // It is shown in section [4] and deliberately excluded from each monthly projection.
        const out = sumMoneyValues([com, inst]);
        const net = sumMoneyValues([inc, -out]);
        return `${m}: +${inc.toFixed(cur === 'KWD' ? 3 : 2)} / -${out.toFixed(cur === 'KWD' ? 3 : 2)} (${net.toFixed(cur === 'KWD' ? 3 : 2)})`;
      });
      lines.push(`- ${cur} (${ar ? 'توقع 3 أشهر: دخل / التزامات المؤرخة (صافي)' : '3-mo projection: income / dated obligations (net)'}): ${monthSummaries.join(' | ')}`);
    }
    if (cardSummary.totalDue > 0) {
      lines.push(ar
        ? `- رصيد بطاقات غير مغطى بخطة سداد: ${fmtNum(cardSummary.totalDue, 'KWD')}؛ معروض في [4] ولا يُخصم من كل شهر في التوقع لعدم وجود تاريخ قسط شهري محدد.`
        : `- Uncovered credit-card balance: ${fmtNum(cardSummary.totalDue, 'KWD')}; shown in [4] and not deducted from every projected month because no dated monthly installment is specified.`);
    }
  }

  // 7. Wealth, Liabilities & Goals (using unified computePropertyFinancials)
  const assets = real('wealth').filter(r => r.status !== 'disposed');
  const assetsByCur: Record<string, number> = {};
  const liabByCur: Record<string, number> = {};
  const propertySchedules = real('installments').filter(r => r.scheduleType === 'property');
  for (const asset of assets) {
    const cur = asset.currency || 'KWD';
    const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
    assetsByCur[cur] = sumMoneyValues([assetsByCur[cur] ?? 0, parseFlexibleNumber(asset.amount || 0) * share]);
    const normalizedTitle = asset.title.trim().toLocaleLowerCase();
    const linked = propertySchedules.filter(
      r => r.assetId === asset.id || (!r.assetId && (r.related || '').trim().toLocaleLowerCase() === normalizedTitle)
    );
    const propFin = computePropertyFinancials(asset, linked);
    liabByCur[cur] = sumMoneyValues([liabByCur[cur] ?? 0, propFin.ownerLiability]);
  }
  const goals = real('goals');
  lines.push(ar ? '\n[7] الأصول والأهداف:' : '\n[7] Assets, Liabilities & Goals:');
  const allWealthCurrencies = Array.from(new Set([...Object.keys(assetsByCur), ...Object.keys(liabByCur)]));
  if (allWealthCurrencies.length) {
    for (const cur of allWealthCurrencies) {
      const a = assetsByCur[cur] ?? 0;
      const l = liabByCur[cur] ?? 0;
      const netAsset = sumMoneyValues([a, -l]);
      lines.push(ar
        ? `- ${cur}: أصول ${fmtNum(a, cur)} | التزامات عقارية ${fmtNum(l, cur)} | صافي الأصول ${fmtNum(netAsset, cur)}`
        : `- ${cur}: Assets ${fmtNum(a, cur)} | Property Liabilities ${fmtNum(l, cur)} | Net Assets ${fmtNum(netAsset, cur)}`);
    }
  } else {
    lines.push(ar ? '- لا توجد أصول مسجلة.' : '- No assets recorded.');
  }
  lines.push(ar ? `- عدد الأهداف المالية: ${goals.length}` : `- Financial goals count: ${goals.length}`);
  for (const g of goals.slice(0, 5)) {
    const saved = parseFlexibleNumber(g.goalSavedAmount || 0);
    lines.push(`  * ${g.title}: ${fmtNum(parseFlexibleNumber(g.amount || 0), g.currency || 'KWD')}${saved > 0 ? ` (${ar ? 'مدخر' : 'saved'}: ${fmtNum(saved, g.currency || 'KWD')})` : ''} (${g.goalDeadline || g.date || '-'})`);
  }

  // Detailed, privacy-filtered records for the financial modules.
  // Free-text notes, account numbers, document contents, family details and settings are excluded.
  const detailedSections: Array<[string, string]> = [
    ['money', ar ? 'تفاصيل الحسابات والحركات' : 'Accounts and transactions'],
    ['people', ar ? 'الأشخاص والجهات والأرصدة' : 'People, entities and balances'],
    ['commitments', ar ? 'تفاصيل الالتزامات' : 'Commitments'],
    ['installments', ar ? 'تفاصيل الأقساط' : 'Installments'],
    ['salary', ar ? 'تفاصيل خطة الراتب' : 'Salary plan'],
    ['wealth', ar ? 'تفاصيل الأصول' : 'Assets'],
    ['goals', ar ? 'تفاصيل الأهداف' : 'Goals'],
  ];
  for (const [section, heading] of detailedSections) {
    const rawRows = real(section);
    const rows = (section === 'commitments' || section === 'salary')
      ? rawRows.filter(row => !isZeroDebtCardRepaymentPlanRow(row, cardStore))
      : rawRows;
    lines.push(`\n[${heading}] (${rows.length} ${ar ? 'سجل' : 'records'}):`);
    for (const row of rows.slice(0, 120)) {
      const ownerRem = section === 'installments' && isRecordOpen(row) ? effectiveInstallmentAmount(row) : null;
      const fields = [
        row.title,
        row.kind ? `type=${row.kind}` : '',
        row.category ? `category=${row.category}` : '',
        row.date ? `date=${row.date}` : '',
        row.amount ? `amount=${fmtNum(parseFlexibleNumber(row.amount), row.currency || 'KWD')}` : '',
        ownerRem !== null && Math.abs(ownerRem - parseFlexibleNumber(row.amount || 0)) > 0.0005
          ? `ownerRemaining=${fmtNum(ownerRem, row.currency || 'KWD')}`
          : '',
        row.status ? `status=${row.status}` : '',
        row.plannerType ? `plan=${row.plannerType}` : '',
        row.recurrence ? `recurrence=${row.recurrence}` : '',
        row.priority ? `priority=${row.priority}` : '',
        row.startDate ? `start=${row.startDate}` : '',
        row.endDate ? `end=${row.endDate}` : '',
        row.goalDeadline ? `deadline=${row.goalDeadline}` : '',
        row.goalSavedAmount ? `saved=${fmtNum(parseFlexibleNumber(row.goalSavedAmount), row.currency || 'KWD')}` : '',
        row.ownershipSharePercent ? `ownership=${row.ownershipSharePercent}%` : '',
        row.liabilityAmount ? `liability=${fmtNum(parseFlexibleNumber(row.liabilityAmount), row.currency || 'KWD')}` : '',
        row.area ? `area=${row.area}` : '',
      ].filter(Boolean);
      if (fields.length) {
        lines.push(`- ${fields.join(' | ')}`);
      }
    }
    if (rows.length > 120) lines.push(ar ? `- تم عرض أول 120 سجلًا فقط من هذا القسم.` : '- First 120 records shown for this section.');
  }

  // Non-financial personal modules are represented only by counts/status totals.
  // Their names, notes, document metadata and private details are not sent to the AI provider.
  const privateSections: Array<[string, string]> = [
    ['family', ar ? 'السجلات العائلية' : 'Family records'],
    ['life', ar ? 'الفواتير والمهام المنزلية' : 'Bills and household tasks'],
    ['documents', ar ? 'فهرس المستندات' : 'Document index'],
    ['reports', ar ? 'التقارير المحفوظة' : 'Saved reports'],
  ];
  lines.push(ar ? '\n[أقسام شخصية ببيانات إجمالية فقط]' : '\n[Personal modules: aggregate counts only]');
  for (const [section, heading] of privateSections) {
    const rows = real(section);
    const statuses = new Map<string, number>();
    for (const row of rows) {
      const status = row.status || (ar ? 'غير محدد' : 'unspecified');
      statuses.set(status, (statuses.get(status) || 0) + 1);
    }
    lines.push(`- ${heading}: ${rows.length} ${ar ? 'سجل' : 'records'}${statuses.size ? ` (${[...statuses].map(([k,v]) => `${k}: ${v}`).join('، ')})` : ''}`);
  }

  const fullText = lines.join('\n');
  return fullText.length > 18000
    ? fullText.slice(0, 17800) + '\n[تنبيه اكتمال البيانات: تم اختصار نهاية اللقطة؛ قد تكون تفاصيل الأقسام الأخيرة غير مكتملة، فلا تصدر حكمًا نهائيًا اعتمادًا عليها.]'
    : fullText;
}
