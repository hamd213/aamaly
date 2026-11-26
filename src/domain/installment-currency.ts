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
 */
export function convertInstallmentAmountForAccount(
  amount: number,
  scheduleCurrency: string,
  accountCurrency: string,
  egpToKwd: number | null,
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const from = String(scheduleCurrency || '').trim().toUpperCase();
  const to = String(accountCurrency || '').trim().toUpperCase();
  if (from === to) return Math.round(amount * 1000) / 1000;
  const rate = typeof egpToKwd === 'number' && Number.isFinite(egpToKwd) && egpToKwd > 0 ? egpToKwd : null;
  if (!rate) return Math.round(amount * 1000) / 1000;
  if (from === 'EGP' && to === 'KWD') {
    return Math.round(amount * rate * 1000) / 1000;
  }
  if (from === 'KWD' && to === 'EGP') {
    return Math.round((amount / rate) * 1000) / 1000;
  }
  return Math.round(amount * 1000) / 1000;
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

  const itemsSum = items.reduce((sum, item) => sum + item.totalPrice, 0);
  const totalNum = Number(source.total);
  const total =
    Number.isFinite(totalNum) && totalNum > 0
      ? Math.round(totalNum * 1000) / 1000
      : Math.round(itemsSum * 1000) / 1000;

  return { merchant, date, currency, total, items };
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
  occurrences?: Record<string, { status?: string; actualAmount?: string; paidDate?: string; accountId?: string }>;
  isDemo?: boolean;
}

export interface SalaryHouseholdCandidate {
  id: string;
  title: string;
  category: string;
  amountKwd: number;
  currency: string;
  isHomeMatch: boolean;
  isCarMatch: boolean;
}

export interface ExtractedHouseholdBudget {
  totalBudget: number;
  carBudget: number;
  matchedTitles: string[];
  candidates: SalaryHouseholdCandidate[];
  usingCustomLinks: boolean;
}

const HOUSEHOLD_EXCLUDE_RE =
  /إيجار|ايجار|قسط|أقساط|اقساط|جمعي[ةه]|تحويل|(?:^|[\s\-–·/(])(?:ل|ب)?مصر(?=$|[\s\-–·/)])|فيزا|بطاق[ةه]|ادخار|تأمين|تامين|مقدم\s*عقار|وديع[ةه]|rent|installment|association|transfer|egypt|credit\s*card|visa|saving/i;

const HOUSEHOLD_HOME_RE =
  /مصروفات\s*ال?بيت|مصاريف\s*ال?بيت|مصروف\s*ال?بيت|مصاريف\s*منزلي[ةه]|مصروفات\s*منزلي[ةه]|مصاريف\s*ال?منزل|مصروفات\s*ال?منزل|البيت|منزل|معيش[ةه]|الأسرة|الاسرة|أسرة|اسرة|تموين|مقاضي|أكل|اكل|غذاء|طعام|سوبر\s*ماركت|مشتريات\s*ال?بيت|احتياجات\s*ال?بيت|نثريات|household|grocer|living|home\s*expense|family\s*expense/i;

const HOUSEHOLD_CAR_RE =
  /(?:مصاريف|مصروفات|مصروف|صيان[ةه])\s*ال?سيار|بنزين|وقود|بترول|غسيل\s*سيار|car\s*expense|fuel|petrol|gas/i;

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

/**
 * Extracts the monthly Household & Car budget directly from the Salary Plan rows for the
 * selected `month`, matching the Salary Table's recurrence, salary-day shift, and per-month
 * occurrence overrides. Supports optional user-selected `linkedIds` for custom row names.
 */
export function extractHouseholdBudgetFromSalaryPlan({
  month,
  salaryRecords,
  commitmentRecords,
  salaryDay = 25,
  egpToKwd = null,
  linkedIds,
}: {
  month: string;
  salaryRecords: SalaryBudgetSourceRow[];
  commitmentRecords: SalaryBudgetSourceRow[];
  salaryDay?: number;
  egpToKwd?: number | null;
  linkedIds?: string[];
}): ExtractedHouseholdBudget {
  const dedupedById = new Map<string, SalaryBudgetSourceRow>();
  for (const row of [...(salaryRecords ?? []), ...(commitmentRecords ?? [])]) {
    if (!row || row.isDemo) continue;
    const inferredType = row.plannerType || (/راتب|salary|wage/i.test(String(row.title ?? '')) ? 'income' : 'commitment');
    if (inferredType === 'income') continue;
    const key = row.id || `${row.title ?? ''}|${row.date ?? ''}|${row.amount ?? ''}`;
    if (!dedupedById.has(key)) dedupedById.set(key, row);
  }

  const seenSigs = new Set<string>();
  const candidates: SalaryHouseholdCandidate[] = [];

  for (const [id, row] of dedupedById.entries()) {
    if (!rowOccursInSalaryMonth(row, month, salaryDay)) continue;

    const occ = row.occurrences?.[month];
    const rawAmount =
      occ?.actualAmount !== undefined && occ?.actualAmount !== null && String(occ.actualAmount).trim() !== ''
        ? occ.actualAmount
        : row.status === 'paid' && row.actualAmount && String(row.actualAmount).trim() !== ''
          ? row.actualAmount
          : row.amount;
    const amt = parseNumericAmount(rawAmount);
    if (amt <= 0) continue;

    const cur = String(row.currency || 'KWD').trim().toUpperCase();
    const sig = `${String(row.title ?? '').trim().toLowerCase()}|${cur}|${amt.toFixed(3)}`;
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);

    const amountKwd = cur === 'EGP' && egpToKwd && egpToKwd > 0 ? amt * egpToKwd : amt;
    const title = String(row.title ?? '').trim();
    const category = String(row.plannerCategory || row.category || '').trim();
    const textBlob = `${title} ${category}`;
    const excluded = HOUSEHOLD_EXCLUDE_RE.test(textBlob);
    const isCarMatch = !excluded && HOUSEHOLD_CAR_RE.test(textBlob);
    const isHomeMatch = !excluded && !isCarMatch && HOUSEHOLD_HOME_RE.test(textBlob);

    candidates.push({
      id,
      title: title || category || id,
      category,
      amountKwd: Math.round(amountKwd * 1000) / 1000,
      currency: cur,
      isHomeMatch,
      isCarMatch,
    });
  }

  const customLinkSet = Array.isArray(linkedIds) && linkedIds.length > 0 ? new Set(linkedIds) : null;
  const matched = customLinkSet
    ? candidates.filter((c) => customLinkSet.has(c.id))
    : candidates.filter((c) => c.isHomeMatch || c.isCarMatch);

  const totalBudget = Math.round(matched.reduce((sum, c) => sum + c.amountKwd, 0) * 1000) / 1000;
  const carBudget = Math.round(
    matched.filter((c) => c.isCarMatch).reduce((sum, c) => sum + c.amountKwd, 0) * 1000,
  ) / 1000;

  return {
    totalBudget,
    carBudget,
    matchedTitles: matched.map((c) => c.title),
    candidates,
    usingCustomLinks: Boolean(customLinkSet),
  };
}

