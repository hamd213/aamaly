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
