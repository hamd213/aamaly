export type HouseholdCategoryId =
  | 'groceries'
  | 'produce'
  | 'meat_dairy'
  | 'bakery_drinks'
  | 'household'
  | 'car'
  | 'health'
  | 'other';

export interface ParsedReceiptItem {
  name: string;
  category: HouseholdCategoryId;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface NormalizedReceiptResult {
  merchant: string;
  date: string;
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  items: ParsedReceiptItem[];
}

const EGP_KWD_PAIR = new Set(['EGP', 'KWD']);

/**
 * Allows selecting any Egyptian (EGP) or Kuwaiti (KWD) bank/cash account when the
 * installment schedule is in EGP or KWD, so Kuwait-based accounts can pay Egyptian
 * installments directly (and vice versa). Other currencies require an exact match.
 */
export function isCompatibleInstallmentAccount(accountCurrency: string, scheduleCurrency: string): boolean {
  const acc = String(accountCurrency || '').trim().toUpperCase();
  const sch = String(scheduleCurrency || '').trim().toUpperCase();
  if (!acc || !sch) return false;
  if (acc === sch) return true;
  return EGP_KWD_PAIR.has(acc) && EGP_KWD_PAIR.has(sch);
}

/**
 * Converts an installment payment amount from the schedule currency into the funding
 * account's currency using the live `egpToKwd` rate (1 EGP = egpToKwd KWD).
 *
 * Returns `null` whenever a cross-currency conversion cannot be performed safely
 * (missing/zero/negative/non-finite FX rate or unsupported currency pair such as USD/SAR -> KWD),
 * preventing silent 1:1 currency mixing.
 */
export function convertInstallmentAmountForAccount(
  amount: number,
  scheduleCurrency: string,
  accountCurrency: string,
  egpToKwd: number | null,
): number | null {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const from = String(scheduleCurrency || '').trim().toUpperCase();
  const to = String(accountCurrency || '').trim().toUpperCase();
  if (!from || !to) return null;
  if (from === to) return Math.round(amount * 1000) / 1000;
  const rate = typeof egpToKwd === 'number' && Number.isFinite(egpToKwd) && egpToKwd > 0 ? egpToKwd : null;
  if (!rate) return null;
  if (from === 'EGP' && to === 'KWD') {
    return Math.round(amount * rate * 1000) / 1000;
  }
  if (from === 'KWD' && to === 'EGP') {
    return Math.round((amount / rate) * 1000) / 1000;
  }
  return null;
}

const VALID_HOUSEHOLD_CATS: ReadonlySet<HouseholdCategoryId> = new Set([
  'groceries',
  'produce',
  'meat_dairy',
  'bakery_drinks',
  'household',
  'car',
  'health',
  'other',
]);

export function normalizeReceiptCategory(raw: unknown): HouseholdCategoryId {
  const value = String(raw ?? '').trim().toLowerCase();
  if (VALID_HOUSEHOLD_CATS.has(value as HouseholdCategoryId)) {
    return value as HouseholdCategoryId;
  }
  if (/car|fuel|petrol|gas|بنزين|سيارة|وقود|صيانة|غسيل|إطار|تغيير زيت/.test(value)) return 'car';
  if (/produce|veg|fruit|خضار|فاكه/.test(value)) return 'produce';
  if (/meat|dairy|chicken|fish|لحم|لحوم|دجاج|سمك|لبن|حليب|جبن|بيض/.test(value)) return 'meat_dairy';
  if (/bakery|bread|drink|water|خبز|مخبوز|عصير|مشروب|مياه/.test(value)) return 'bakery_drinks';
  if (/clean|home|house|منظف|منزل|بيت|مناديل/.test(value)) return 'household';
  if (/health|pharm|med|صيدل|دواء|صح/.test(value)) return 'health';
  if (/grocer|oil|sugar|rice|تموين|مطبخ|زيت|سكر|أرز/.test(value)) return 'groceries';
  return 'other';
}

export function normalizeParsedReceipt(raw: unknown, fallbackCurrency = 'KWD'): NormalizedReceiptResult {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const merchant = typeof source.merchant === 'string' ? source.merchant.trim() : '';
  const rawDate = typeof source.date === 'string' ? source.date.trim() : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
  const rawCur = typeof source.currency === 'string' ? source.currency.trim().toUpperCase() : '';
  const currency = ['KWD', 'EGP', 'SAR', 'AED', 'USD'].includes(rawCur) ? rawCur : fallbackCurrency;
  const rawItems = Array.isArray(source.items) ? source.items : [];
  const items: ParsedReceiptItem[] = rawItems
    .map((entry) => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const name = typeof rec.name === 'string' ? rec.name.trim() : '';
      const qtyNum = Number(rec.quantity);
      const quantity = Number.isFinite(qtyNum) && qtyNum > 0 ? Math.round(qtyNum * 1000) / 1000 : 1;
      const totalNum = Number(rec.totalPrice);
      const unitNum = Number(rec.unitPrice);
      const totalPrice =
        Number.isFinite(totalNum) && totalNum > 0
          ? Math.round(totalNum * 1000) / 1000
          : Number.isFinite(unitNum) && unitNum > 0
            ? Math.round(unitNum * quantity * 1000) / 1000
            : 0;
      const unitPrice =
        Number.isFinite(unitNum) && unitNum > 0
          ? Math.round(unitNum * 1000) / 1000
          : Math.round((totalPrice / quantity) * 1000) / 1000;
      return {
        name,
        category: normalizeReceiptCategory(rec.category),
        quantity,
        unitPrice,
        totalPrice,
      };
    })
    .filter((item) => item.name.length > 0 && item.totalPrice > 0);

  const itemsSum = Math.round(items.reduce((sum, item) => sum + item.totalPrice, 0) * 1000) / 1000;
  const subtotalNum = Number(source.subtotal);
  const subtotal =
    Number.isFinite(subtotalNum) && subtotalNum > 0
      ? Math.round(subtotalNum * 1000) / 1000
      : itemsSum;
  const rawDiscountNum = Math.abs(Number(source.discount));
  let discount =
    Number.isFinite(rawDiscountNum) && rawDiscountNum > 0
      ? Math.round(rawDiscountNum * 1000) / 1000
      : 0;
  const totalNum = Number(source.total);
  let total =
    Number.isFinite(totalNum) && totalNum > 0
      ? Math.round(totalNum * 1000) / 1000
      : Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);

  if (discount > 0 && Math.abs(total - subtotal) <= 0.005 && subtotal > discount) {
    total = Math.max(0, Math.round((subtotal - discount) * 1000) / 1000);
  } else if (discount === 0 && subtotal > total + 0.005) {
    discount = Math.round((subtotal - total) * 1000) / 1000;
  }

  return { merchant, date, currency, subtotal, discount, total, items };
}

/**
 * Proportionally adjusts selected receipt line items so their saved sum matches the final net
 * amount paid on the receipt (after discounts/coupons), absorbing rounding differences cleanly.
 */
export function allocateReceiptNetTotal<T extends { totalPrice: number; quantity: number; unitPrice: number }>(
  items: readonly T[],
  targetNetTotal: number,
  decimals = 3,
): Array<T & { totalPrice: number; unitPrice: number }> {
  const factor = 10 ** decimals;
  const roundDec = (v: number) => Math.round(v * factor) / factor;
  const safeNet = roundDec(Math.max(0, targetNetTotal));
  const rawSum = roundDec(items.reduce((sum, item) => sum + Math.max(0, Number(item.totalPrice) || 0), 0));

  if (!items.length || safeNet <= 0 || rawSum <= 0 || Math.abs(safeNet - rawSum) <= 1 / factor) {
    return items.map((item) => ({
      ...item,
      totalPrice: roundDec(Math.max(0, Number(item.totalPrice) || 0)),
      unitPrice:
        item.unitPrice > 0
          ? roundDec(item.unitPrice)
          : roundDec((Math.max(0, Number(item.totalPrice) || 0)) / Math.max(0.01, Number(item.quantity) || 1)),
    }));
  }

  const ratio = safeNet / rawSum;
  let running = 0;
  return items.map((item, idx) => {
    const qty = Math.max(0.01, Number(item.quantity) || 1);
    const scaled =
      idx === items.length - 1
        ? roundDec(Math.max(0, safeNet - running))
        : roundDec(Math.max(0, (Number(item.totalPrice) || 0) * ratio));
    running = roundDec(running + scaled);
    return {
      ...item,
      totalPrice: scaled,
      unitPrice: roundDec(scaled / qty),
    };
  });
}

export interface SalaryBudgetSourceRow {
  id?: string;
  title?: string;
  amount?: string;
  actualAmount?: string;
  currency?: string;
  originalCurrency?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  dueDay?: number;
  category?: string;
  plannerCategory?: string;
  plannerType?: string;
  recurrence?: string;
  status?: string;
  related?: string;
  kind?: string;
  toCurrency?: string;
  convertedAmount?: string;
  sourceCardFeeType?: string;
  sourceSalaryId?: string;
  sourceSalaryMonth?: string;
  occurrences?: Record<string, { status?: string; actualAmount?: string; paidDate?: string; accountId?: string }>;
  isDemo?: boolean;
}

export interface SalaryHouseholdCandidate {
  id: string;
  title: string;
  category: string;
  amountKwd: number;
  expectedKwd: number;
  actualKwd: number | null;
  usingActual: boolean;
  currency: string;
  isHomeMatch: boolean;
  isCarMatch: boolean;
}

export interface ExtractedHouseholdBudget {
  totalBudget: number;
  expectedTotalBudget: number;
  usingActual: boolean;
  carBudget: number;
  matchedTitles: string[];
  candidates: SalaryHouseholdCandidate[];
  usingCustomLinks: boolean;
}

export interface SalaryEgyptCandidate {
  id: string;
  title: string;
  category: string;
  amountKwd: number;
  amountEgp: number;
  expectedKwd: number;
  expectedEgp: number;
  actualKwd: number | null;
  actualEgp: number | null;
  usingActual: boolean;
  currency: string;
  isEgyptMatch: boolean;
}

export interface ExtractedEgyptTransferBudget {
  totalKwd: number;
  totalEgp: number;
  expectedTotalKwd: number;
  expectedTotalEgp: number;
  usingActual: boolean;
  matchedTitles: string[];
  candidates: SalaryEgyptCandidate[];
  usingCustomLinks: boolean;
}

const CARD_FEE_TITLE_RE = /مصروفات\s*بطاق[ةه]|رسوم\s*بطاق[ةه]|card\s*fee/i;

export const HOUSEHOLD_EXCLUDE_RE =
  /إيجار|ايجار|قسط|أقساط|اقساط|جمعي[ةه]|تحويل|(?:^|[\s\-–·/(])(?:ل|ب)?مصر(?=$|[\s\-–·/)])|فيزا|بطاق[ةه]|ادخار|تأمين|تامين|مقدم\s*عقار|وديع[ةه]|rent|installment|association|transfer|egypt|credit\s*card|visa|saving/i;

export const HOUSEHOLD_HOME_RE =
  /مصروفات\s*ال?بيت|مصاريف\s*ال?بيت|مصروف\s*ال?بيت|مصاريف\s*منزلي[ةه]|مصروفات\s*منزلي[ةه]|مصاريف\s*ال?منزل|مصروفات\s*ال?منزل|البيت|منزل|معيش[ةه]|الأسرة|الاسرة|أسرة|اسرة|تموين|مقاضي|أكل|اكل|غذاء|طعام|سوبر\s*ماركت|مشتريات\s*ال?بيت|احتياجات\s*ال?بيت|نثريات|household|grocer|living|home\s*expense|family\s*expense/i;

export const HOUSEHOLD_CAR_RE =
  /(?:مصاريف|مصروفات|مصروف|صيان[ةه])\s*ال?سيار|بنزين|وقود|بترول|غسيل\s*سيار|car\s*expense|fuel|petrol|gas/i;

export function isHouseholdCarCandidate(title?: string, category?: string): boolean {
  const blob = `${title ?? ''} ${category ?? ''}`;
  return !HOUSEHOLD_EXCLUDE_RE.test(blob) && HOUSEHOLD_CAR_RE.test(blob);
}

export function isHouseholdHomeCandidate(title?: string, category?: string): boolean {
  const blob = `${title ?? ''} ${category ?? ''}`;
  return !HOUSEHOLD_EXCLUDE_RE.test(blob) && !HOUSEHOLD_CAR_RE.test(blob) && HOUSEHOLD_HOME_RE.test(blob);
}

export function isHouseholdBudgetCandidate(title?: string, category?: string): boolean {
  return isHouseholdHomeCandidate(title, category) || isHouseholdCarCandidate(title, category);
}

// Strict Arabic word boundaries so "مصر" NEVER matches inside "مصروف" / "مصروفات" / "مصرف".
export const EGYPT_TRANSFER_RE =
  /تحويل\s*(?:شهري\s*)?(?:ل|إلى|الى)?\s*مصر|تحويلات\s*مصر|(?:^|[\s\-–·/(])(?:ل|ب|إلى|الى)?مصر(?=$|[\s\-–·/)])|\begypt\b|\bremittance\b/i;

export function isEgyptTransferTitle(title?: string, category?: string): boolean {
  return EGYPT_TRANSFER_RE.test(`${title ?? ''} ${category ?? ''}`);
}

function isCardFeeRow(row: SalaryBudgetSourceRow): boolean {
  if (row.sourceCardFeeType) return true;
  if (/^card-fee:/i.test(String(row.id ?? ''))) return true;
  if (/credit-card-obligation:[^:]+:fees/i.test(String(row.related ?? ''))) return true;
  return CARD_FEE_TITLE_RE.test(String(row.title ?? ''));
}

function parseNumericAmount(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/,/g, '')
    .trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nextYearMonthStr(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function salaryMonthForDate(date: string, salaryDay: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(year, month - 1 - (day <= salaryDay ? 1 : 0), 1);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

function rowOccursInSalaryMonth(row: SalaryBudgetSourceRow, targetMonth: string, salaryDay: number): boolean {
  const start = row.startDate || row.date || '';
  const end = row.endDate || '9999-12-31';
  const recurrence = row.recurrence || 'monthly';
  if (recurrence === 'once') {
    const rawDate = row.date || start;
    if (!rawDate) return false;
    return salaryMonthForDate(rawDate, salaryDay) === targetMonth || rawDate.slice(0, 7) === targetMonth;
  }
  const dueDay = Math.max(1, Math.min(31, Number(row.dueDay || Number(start.slice(-2)) || 1)));
  const dueMonth = dueDay <= salaryDay ? nextYearMonthStr(targetMonth) : targetMonth;
  const [dy, dm] = dueMonth.split('-').map(Number);
  if (!dy || !dm) return false;
  const dueMonthEnd = new Date(dy, dm, 0).getDate();
  const dueDate = `${dueMonth}-${String(Math.min(dueDay, dueMonthEnd)).padStart(2, '0')}`;
  if (start && dueDate < start) return false;
  if (end && dueDate > end) return false;
  if (recurrence === 'yearly' && start) {
    return start.slice(5, 7) === dueMonth.slice(5, 7);
  }
  return true;
}

function hasNonEmptyValue(val: unknown): boolean {
  return val !== undefined && val !== null && String(val).trim() !== '';
}

function collectMonthlySalaryCommitmentRows({
  month,
  salaryRecords,
  commitmentRecords,
  moneyRecords = [],
  salaryDay,
}: {
  month: string;
  salaryRecords: SalaryBudgetSourceRow[];
  commitmentRecords: SalaryBudgetSourceRow[];
  moneyRecords?: SalaryBudgetSourceRow[];
  salaryDay: number;
}): {
  id: string;
  row: SalaryBudgetSourceRow;
  amount: number;
  expectedAmount: number;
  actualAmount: number | null;
  usingActual: boolean;
  currency: string;
  title: string;
  category: string;
}[] {
  const dedupedById = new Map<string, SalaryBudgetSourceRow>();
  for (const row of [...(salaryRecords ?? []), ...(commitmentRecords ?? [])]) {
    if (!row || row.isDemo || isCardFeeRow(row)) continue;
    const inferredType = row.plannerType || (/راتب|salary|wage/i.test(String(row.title ?? '')) ? 'income' : 'commitment');
    if (inferredType === 'income') continue;
    const key = row.id || `${row.title ?? ''}|${row.date ?? ''}|${row.amount ?? ''}`;
    if (!dedupedById.has(key)) dedupedById.set(key, row);
  }

  const seenSigs = new Set<string>();
  const rows: {
    id: string;
    row: SalaryBudgetSourceRow;
    amount: number;
    expectedAmount: number;
    actualAmount: number | null;
    usingActual: boolean;
    currency: string;
    title: string;
    category: string;
  }[] = [];

  for (const [id, row] of dedupedById.entries()) {
    if (!rowOccursInSalaryMonth(row, month, salaryDay)) continue;

    const expectedAmount = Math.max(0, parseNumericAmount(row.amount));
    const occ = row.occurrences?.[month];
    const occStatus = occ?.status;
    const occIsPosted = occStatus === 'paid' || occStatus === 'received';

    const linkedLedger = (moneyRecords ?? []).find(
      (entry) =>
        entry &&
        !entry.isDemo &&
        entry.sourceSalaryId === row.id &&
        (entry.sourceSalaryMonth === month ||
          (!entry.sourceSalaryMonth && String(entry.date ?? '').slice(0, 7) === month)),
    );

    let actualAmount: number | null = null;
    if (occ && occStatus !== 'expected' && hasNonEmptyValue(occ.actualAmount)) {
      const parsedOcc = parseNumericAmount(occ.actualAmount);
      if (parsedOcc > 0 || (occIsPosted && parsedOcc >= 0)) {
        actualAmount = parsedOcc;
      }
    } else if (linkedLedger && hasNonEmptyValue(linkedLedger.amount)) {
      const parsedLedger = parseNumericAmount(linkedLedger.amount);
      if (parsedLedger > 0) {
        actualAmount = parsedLedger;
      }
    } else if (row.status === 'paid' && hasNonEmptyValue(row.actualAmount)) {
      const parsedRowActual = parseNumericAmount(row.actualAmount);
      if (parsedRowActual > 0) {
        actualAmount = parsedRowActual;
      }
    }

    const usingActual = actualAmount !== null;
    const amount = actualAmount !== null ? actualAmount : expectedAmount;
    if (expectedAmount <= 0 && (actualAmount === null || actualAmount <= 0)) continue;

    const currency = String(row.currency || 'KWD').trim().toUpperCase();
    const title = String(row.title ?? '').trim();
    const category = String(row.plannerCategory || row.category || '').trim();
    const sig = `${title.toLowerCase()}|${currency}|${expectedAmount.toFixed(3)}|${actualAmount !== null ? actualAmount.toFixed(3) : 'exp'}`;
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);

    rows.push({
      id,
      row,
      amount,
      expectedAmount,
      actualAmount,
      usingActual,
      currency,
      title: title || category || id,
      category,
    });
  }

  return rows;
}

/**
 * Extracts the planned monthly Household & Car budget from the Salary Plan rows for the
 * selected `month`. The planned budget always remains based on Expected amounts; actual
 * payments are tracked separately by the Household Expenses module.
 */
export function extractHouseholdBudgetFromSalaryPlan({
  month,
  salaryRecords,
  commitmentRecords,
  moneyRecords = [],
  salaryDay = 25,
  egpToKwd = null,
  linkedIds,
}: {
  month: string;
  salaryRecords: SalaryBudgetSourceRow[];
  commitmentRecords: SalaryBudgetSourceRow[];
  moneyRecords?: SalaryBudgetSourceRow[];
  salaryDay?: number;
  egpToKwd?: number | null;
  linkedIds?: string[];
}): ExtractedHouseholdBudget {
  const activeRows = collectMonthlySalaryCommitmentRows({
    month,
    salaryRecords,
    commitmentRecords,
    moneyRecords,
    salaryDay,
  });

  const toKwd = (val: number, cur: string) => {
    const normalized = cur.toUpperCase();
    if (normalized === 'KWD') return Math.round(val * 1000) / 1000;
    if (normalized === 'EGP' && egpToKwd && egpToKwd > 0) {
      return Math.round(val * egpToKwd * 1000) / 1000;
    }
    return 0;
  };

  const candidates: SalaryHouseholdCandidate[] = activeRows.map((entry) => {
    const amountKwd = toKwd(entry.amount, entry.currency);
    const expectedKwd = toKwd(entry.expectedAmount, entry.currency);
    const actualKwd = entry.actualAmount !== null ? toKwd(entry.actualAmount, entry.currency) : null;
    const textBlob = `${entry.title} ${entry.category}`;
    const excluded = HOUSEHOLD_EXCLUDE_RE.test(textBlob);
    const isCarMatch = !excluded && HOUSEHOLD_CAR_RE.test(textBlob);
    const isHomeMatch = !excluded && !isCarMatch && HOUSEHOLD_HOME_RE.test(textBlob);

    return {
      id: entry.id,
      title: entry.title,
      category: entry.category,
      amountKwd,
      expectedKwd,
      actualKwd,
      usingActual: entry.usingActual,
      currency: entry.currency,
      isHomeMatch,
      isCarMatch,
    };
  });

  const customLinkSet = Array.isArray(linkedIds) && linkedIds.length > 0 ? new Set(linkedIds) : null;
  const matched = customLinkSet
    ? candidates.filter((c) => customLinkSet.has(c.id))
    : candidates.filter((c) => c.isHomeMatch || c.isCarMatch);

  // Keep the planned budget fixed at the Salary Plan's Expected amounts.
  // Actual payments belong to the Household Expenses ledger and must not shrink the budget.
  const totalBudget = Math.round(matched.reduce((sum, c) => sum + c.expectedKwd, 0) * 1000) / 1000;
  const expectedTotalBudget = totalBudget;
  const usingActual = false;
  const carBudget = Math.round(
    matched.filter((c) => c.isCarMatch).reduce((sum, c) => sum + c.expectedKwd, 0) * 1000,
  ) / 1000;

  return {
    totalBudget,
    expectedTotalBudget,
    usingActual,
    carBudget,
    matchedTitles: matched.map((c) => c.title),
    candidates,
    usingCustomLinks: Boolean(customLinkSet),
  };
}

/**
 * Extracts the monthly Egypt Transfer budget strictly from the Salary Plan rows active
 * in `month`, using Expected by default and auto-updating to Actual once recorded.
 * Uses Arabic word-boundary matching so words like "مصروفات" never falsely match "مصر".
 */
export function extractEgyptTransferFromSalaryPlan({
  month,
  salaryRecords,
  commitmentRecords,
  moneyRecords = [],
  salaryDay = 25,
  egpToKwd = null,
  fxRateEgpPerKwd,
  linkedIds,
}: {
  month: string;
  salaryRecords: SalaryBudgetSourceRow[];
  commitmentRecords: SalaryBudgetSourceRow[];
  moneyRecords?: SalaryBudgetSourceRow[];
  salaryDay?: number;
  egpToKwd?: number | null;
  fxRateEgpPerKwd?: number;
  linkedIds?: string[];
}): ExtractedEgyptTransferBudget {
  const fx =
    typeof fxRateEgpPerKwd === 'number' && Number.isFinite(fxRateEgpPerKwd) && fxRateEgpPerKwd > 0
      ? fxRateEgpPerKwd
      : egpToKwd && egpToKwd > 0
        ? Math.round((1 / egpToKwd) * 100) / 100
        : 160;

  const activeRows = collectMonthlySalaryCommitmentRows({
    month,
    salaryRecords,
    commitmentRecords,
    moneyRecords,
    salaryDay,
  });

  const toKwd = (val: number, cur: string) => {
    const normalized = cur.toUpperCase();
    if (normalized === 'KWD') return Math.round(val * 1000) / 1000;
    if (normalized === 'EGP') return Math.round((val / fx) * 1000) / 1000;
    return 0;
  };
  const toEgp = (val: number, cur: string) => {
    const normalized = cur.toUpperCase();
    if (normalized === 'EGP') return Math.round(val);
    if (normalized === 'KWD') return Math.round(val * fx);
    return 0;
  };

  const candidates: SalaryEgyptCandidate[] = activeRows.map((entry) => {
    const amountKwd = toKwd(entry.amount, entry.currency);
    const expectedKwd = toKwd(entry.expectedAmount, entry.currency);
    const expectedEgp = toEgp(entry.expectedAmount, entry.currency);
    const actualKwd = entry.actualAmount !== null ? toKwd(entry.actualAmount, entry.currency) : null;
    // Salary-linked transfers retain the real destination-currency amount in the ledger.
    // Prefer that recorded EGP value over recalculating it with today's/general FX rate.
    const linkedTransfer = (moneyRecords ?? []).find(
      (record) =>
        record &&
        !record.isDemo &&
        record.kind === 'transfer' &&
        record.sourceSalaryId === entry.id &&
        (record.sourceSalaryMonth === month ||
          (!record.sourceSalaryMonth && String(record.date ?? '').slice(0, 7) === month)) &&
        String(record.currency ?? '').toUpperCase() === 'KWD' &&
        String(record.toCurrency ?? '').toUpperCase() === 'EGP',
    );
    const recordedEgp = linkedTransfer ? parseNumericAmount(linkedTransfer.convertedAmount) : 0;
    const actualEgp = entry.actualAmount !== null
      ? recordedEgp > 0
        ? Math.round(recordedEgp)
        : toEgp(entry.actualAmount, entry.currency)
      : null;
    const amountEgp = entry.usingActual && actualEgp !== null
      ? actualEgp
      : toEgp(entry.amount, entry.currency);
    const textBlob = `${entry.title} ${entry.category}`;
    const isEgyptMatch = EGYPT_TRANSFER_RE.test(textBlob);

    return {
      id: entry.id,
      title: entry.title,
      category: entry.category,
      amountKwd,
      amountEgp,
      expectedKwd,
      expectedEgp,
      actualKwd,
      actualEgp,
      usingActual: entry.usingActual,
      currency: entry.currency,
      isEgyptMatch,
    };
  });

  const customLinkSet = Array.isArray(linkedIds) && linkedIds.length > 0 ? new Set(linkedIds) : null;
  const matched = customLinkSet
    ? candidates.filter((c) => customLinkSet.has(c.id))
    : candidates.filter((c) => c.isEgyptMatch);

  const totalKwd = Math.round(matched.reduce((sum, c) => sum + c.amountKwd, 0) * 1000) / 1000;
  const totalEgp = Math.round(matched.reduce((sum, c) => sum + c.amountEgp, 0));
  const expectedTotalKwd = Math.round(matched.reduce((sum, c) => sum + c.expectedKwd, 0) * 1000) / 1000;
  const expectedTotalEgp = Math.round(matched.reduce((sum, c) => sum + c.expectedEgp, 0));
  const usingActual = matched.some((c) => c.usingActual);

  return {
    totalKwd,
    totalEgp,
    expectedTotalKwd,
    expectedTotalEgp,
    usingActual,
    matchedTitles: matched.map((c) => c.title),
    candidates,
    usingCustomLinks: Boolean(customLinkSet),
  };
}

export interface HouseholdStoreItemSnapshot {
  id?: string;
  month?: string;
  category?: string;
  status?: string;
  settledInFull?: boolean;
  amount?: number | string;
  currency?: string;
  date?: string;
  accountId?: string;
  ledgerEntryId?: string;
  payments?: Array<{
    id?: string;
    amount?: number | string;
    date?: string;
    accountDebitAmount?: number | string;
    accountCurrency?: string;
    accountId?: string;
    ledgerEntryId?: string;
  }>;
}

export interface HouseholdStoreSnapshot {
  items?: HouseholdStoreItemSnapshot[];
  linkedSalaryIds?: string[];
}

export interface HouseholdMonthSummary {
  month: string;
  totalPaidKwd: number;
  totalUnpaidKwd: number;
  homePaidKwd: number;
  homeUnpaidKwd: number;
  carPaidKwd: number;
  carUnpaidKwd: number;
  hasBankPosted: boolean;
  homeHasBankPosted: boolean;
  carHasBankPosted: boolean;
  primaryAccountId?: string;
  homePrimaryAccountId?: string;
  carPrimaryAccountId?: string;
  linkedSalaryIds?: string[];
}

export function householdCycleMonthForDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const [year, month, day] = date.split('-').map(Number);
  const cycleStart = new Date(year, month - 1 - (day < 28 ? 1 : 0), 1);
  return `${cycleStart.getFullYear()}-${String(cycleStart.getMonth() + 1).padStart(2, '0')}`;
}

export function summarizeHouseholdMonthForSalary({
  store,
  month,
  egpToKwd = null,
}: {
  store: HouseholdStoreSnapshot | null | undefined;
  month: string;
  egpToKwd?: number | null;
}): HouseholdMonthSummary {
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const toKwd = (val: number, cur: string) => {
    if (!Number.isFinite(val) || val <= 0) return 0;
    const upper = cur.toUpperCase();
    if (upper === 'KWD') return val;
    if (upper === 'EGP' && egpToKwd && egpToKwd > 0) return val * egpToKwd;
    return 0;
  };

  let homePaidKwd = 0;
  let homeUnpaidKwd = 0;
  let carPaidKwd = 0;
  let carUnpaidKwd = 0;
  let homeHasBankPosted = false;
  let carHasBankPosted = false;
  let homePrimaryAccountId: string | undefined;
  let carPrimaryAccountId: string | undefined;

  const items = Array.isArray(store?.items) ? store!.items : [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;

    // Match HouseholdExpensesTracker.readStore: derive the 28th-to-27th budget
    // cycle from the expense date first. The stored month can still be the raw
    // calendar month (e.g. Dec 1 stored as 2026-12 but belongs to November's cycle).
    const itemMonth =
      typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date.slice(0, 10))
        ? householdCycleMonthForDate(item.date.slice(0, 10))
        : typeof item.month === 'string' && /^\d{4}-\d{2}$/.test(item.month)
          ? item.month
          : '';
    const itemCur = String(item.currency || 'KWD').trim().toUpperCase();
    const plannedRaw = Math.max(0, parseNumericAmount(item.amount));
    const payments = Array.isArray(item.payments) ? item.payments : [];

    let paidInItemCurForCycle = 0;
    let paidInKwdForCycle = 0;
    let paidInItemCurAllCycles = 0;
    let itemHasBankInCycle = false;
    let itemAccIdForCycle: string | undefined;

    if (payments.length > 0) {
      for (const p of payments) {
        const pAmt = Math.max(0, parseNumericAmount(p?.amount));
        if (pAmt <= 0) continue;
        paidInItemCurAllCycles += pAmt;

        // Household Expenses totals all payment tranches under the expense item,
        // regardless of payment date. Mirror that same item-cycle grouping here.
        if (itemMonth !== month) continue;

        paidInItemCurForCycle += pAmt;
        const pCur = String(p?.accountCurrency || '').trim().toUpperCase();
        const pDebit = Math.max(0, parseNumericAmount(p?.accountDebitAmount));
        if (pCur === 'KWD' && pDebit > 0) {
          paidInKwdForCycle += pDebit;
        } else {
          paidInKwdForCycle += toKwd(pAmt, itemCur);
        }
        if (p?.accountId || p?.ledgerEntryId) {
          itemHasBankInCycle = true;
          if (!itemAccIdForCycle && p.accountId) itemAccIdForCycle = p.accountId;
        }
      }
    } else if (item.status === 'paid') {
      paidInItemCurAllCycles = plannedRaw;
      const paymentDate = typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
        ? item.date
        : '';
      const paymentCycle = paymentDate ? householdCycleMonthForDate(paymentDate) : itemMonth;
      if (paymentCycle === month) {
        paidInItemCurForCycle = plannedRaw;
        paidInKwdForCycle = toKwd(plannedRaw, itemCur);
        if (item.accountId || item.ledgerEntryId) {
          itemHasBankInCycle = true;
          if (item.accountId) itemAccIdForCycle = item.accountId;
        }
      }
    }

    // Keep cash and bank payments together in paid totals, but only mark a bank
    // posting when a bank-linked payment exists in this salary cycle.
    const isSettled = item.status === 'paid' || Boolean(item.settledInFull);
    const unpaidRaw = itemMonth === month && !isSettled
      ? Math.max(0, plannedRaw - paidInItemCurAllCycles)
      : 0;
    const unpaidInKwd = toKwd(unpaidRaw, itemCur);

    const isCar = String(item.category || '').trim().toLowerCase() === 'car';
    if (isCar) {
      carPaidKwd += paidInKwdForCycle;
      carUnpaidKwd += unpaidInKwd;
      if (itemHasBankInCycle) carHasBankPosted = true;
      if (!carPrimaryAccountId && itemAccIdForCycle) carPrimaryAccountId = itemAccIdForCycle;
    } else {
      homePaidKwd += paidInKwdForCycle;
      homeUnpaidKwd += unpaidInKwd;
      if (itemHasBankInCycle) homeHasBankPosted = true;
      if (!homePrimaryAccountId && itemAccIdForCycle) homePrimaryAccountId = itemAccIdForCycle;
    }
  }

  const linkedSalaryIds = Array.isArray(store?.linkedSalaryIds)
    ? store!.linkedSalaryIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : undefined;

  return {
    month,
    totalPaidKwd: round3(homePaidKwd + carPaidKwd),
    totalUnpaidKwd: round3(homeUnpaidKwd + carUnpaidKwd),
    homePaidKwd: round3(homePaidKwd),
    homeUnpaidKwd: round3(homeUnpaidKwd),
    carPaidKwd: round3(carPaidKwd),
    carUnpaidKwd: round3(carUnpaidKwd),
    hasBankPosted: homeHasBankPosted || carHasBankPosted,
    homeHasBankPosted,
    carHasBankPosted,
    primaryAccountId: homePrimaryAccountId || carPrimaryAccountId,
    homePrimaryAccountId,
    carPrimaryAccountId,
    linkedSalaryIds: linkedSalaryIds?.length ? linkedSalaryIds : undefined,
  };
}
