import { parseFlexibleNumber } from './money';

export type PropertyImportColumnRole =
  | 'seq'
  | 'label'
  | 'dueDate'
  | 'amount'
  | 'status'
  | 'paidDate'
  | 'paymentMethod'
  | 'notes'
  | 'extra'
  | 'ignore';

export type PropertyImportDateOrder = 'auto' | 'dmy' | 'mdy';

export type PropertyImportStatus = 'paid' | 'upcoming' | 'overdue';

export type PropertyImportRowType = 'regular' | 'annual' | 'maintenance';

export type PropertyImportColumnInfo = {
  index: number;
  header: string;
  role: PropertyImportColumnRole;
  sample: string;
};

export type PropertyImportRow = {
  id: string;
  rawLineNumber: number;
  seq: string;
  order: number;
  label: string;
  rowType: PropertyImportRowType;
  date: string;
  amount: number;
  status: PropertyImportStatus;
  paidDate: string;
  paymentMethod: string;
  notes: string;
  extra: Record<string, string>;
};

export type PropertyImportSkippedRow = {
  lineNumber: number;
  rawText: string;
  reason: 'header' | 'summary' | 'missing_amount' | 'empty';
};

export type PropertyImportResult = {
  rows: PropertyImportRow[];
  columns: PropertyImportColumnInfo[];
  extraColumnHeaders: string[];
  skippedRows: PropertyImportSkippedRow[];
  hasHeader: boolean;
  headerRowIndex: number;
  detectedDateOrder: 'dmy' | 'mdy';
  delimiter: '\t' | ';' | ',' | 'spaces';
};

const BIDI_AND_ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export function cleanSpreadsheetCell(value: string): string {
  return String(value ?? '')
    .replace(BIDI_AND_ZERO_WIDTH, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

export function normalizeArabicHeader(value: string): string {
  return cleanSpreadsheetCell(value)
    .toLocaleLowerCase()
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[_\-:/()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toAsciiDigits(value: string): string {
  return cleanSpreadsheetCell(value)
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}

/**
 * Parse RFC-4180 style delimited text (supporting quoted multiline cells from Excel/Sheets).
 */
function parseDelimitedGrid(raw: string, delimiter: '\t' | ';' | ','): { cells: string[]; lineNumber: number }[] {
  const rows: { cells: string[]; lineNumber: number }[] = [];
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let lineNumber = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') lineNumber += 1;
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cleanSpreadsheetCell(field));
      field = '';
      continue;
    }
    if (ch === '\n') {
      row.push(cleanSpreadsheetCell(field));
      rows.push({ cells: row, lineNumber: rowStartLine });
      row = [];
      field = '';
      lineNumber += 1;
      rowStartLine = lineNumber;
      continue;
    }
    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(cleanSpreadsheetCell(field));
    rows.push({ cells: row, lineNumber: rowStartLine });
  }
  return rows;
}

export function parseSpreadsheetGrid(raw: string): {
  rows: { cells: string[]; lineNumber: number }[];
  delimiter: '\t' | ';' | ',' | 'spaces';
} {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const nonEmptyLines = normalized.split('\n').filter(line => cleanSpreadsheetCell(line).length > 0);
  if (!nonEmptyLines.length) return { rows: [], delimiter: '\t' };

  const tabLines = nonEmptyLines.filter(line => line.includes('\t')).length;
  if (tabLines > 0) {
    return { rows: parseDelimitedGrid(normalized, '\t'), delimiter: '\t' };
  }

  const semiLines = nonEmptyLines.filter(line => line.includes(';')).length;
  if (semiLines >= Math.max(1, Math.floor(nonEmptyLines.length * 0.5))) {
    return { rows: parseDelimitedGrid(normalized, ';'), delimiter: ';' };
  }

  // Only treat comma as delimiter when lines have multiple commas outside numeric thousands groups
  const commaStructuredLines = nonEmptyLines.filter(line => {
    const withoutThousands = line.replace(/\d,\d{3}(?!\d)/g, '0');
    return (withoutThousands.match(/,/g) || []).length >= 2;
  }).length;
  if (commaStructuredLines >= Math.max(1, Math.floor(nonEmptyLines.length * 0.5))) {
    return { rows: parseDelimitedGrid(normalized, ','), delimiter: ',' };
  }

  // Fallback: split on 2+ spaces (or pipe)
  const rawLines = normalized.split('\n');
  const rows = rawLines.map((line, index) => ({
    cells: cleanSpreadsheetCell(line)
      ? cleanSpreadsheetCell(line).split(/\s{2,}|\s*\|\s*/).map(cleanSpreadsheetCell)
      : [''],
    lineNumber: index + 1,
  }));
  return { rows, delimiter: 'spaces' };
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1, 'يناير': 1, 'كانون الثاني': 1, 'كانون ثاني': 1,
  feb: 2, february: 2, 'فبراير': 2, 'شباط': 2,
  mar: 3, march: 3, 'مارس': 3, 'اذار': 3,
  apr: 4, april: 4, 'ابريل': 4, 'نيسان': 4,
  may: 5, 'مايو': 5, 'ايار': 5,
  jun: 6, june: 6, 'يونيو': 6, 'يونيه': 6, 'حزيران': 6,
  jul: 7, july: 7, 'يوليو': 7, 'يوليه': 7, 'تموز': 7,
  aug: 8, august: 8, 'اغسطس': 8, 'اب': 8,
  sep: 9, sept: 9, september: 9, 'سبتمبر': 9, 'ايلول': 9,
  oct: 10, october: 10, 'اكتوبر': 10, 'تشرين الاول': 10, 'تشرين اول': 10,
  nov: 11, november: 11, 'نوفمبر': 11, 'تشرين الثاني': 11, 'تشرين ثاني': 11,
  dec: 12, december: 12, 'ديسمبر': 12, 'كانون الاول': 12, 'كانون اول': 12,
};

function makeIsoDate(year: number, month: number, day: number): string {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return '';
  if (year < 1950 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return '';
  }
  return date.toISOString().slice(0, 10);
}

function normalizeYear(rawYear: number): number {
  if (rawYear >= 100) return rawYear;
  return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
}

export function detectDateOrder(values: string[]): 'dmy' | 'mdy' {
  let dmyEvidence = 0;
  let mdyEvidence = 0;
  for (const raw of values) {
    const cleaned = toAsciiDigits(raw).replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?$/i, '').trim();
    const match = cleaned.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (!match) continue;
    const first = Number(match[1]);
    const second = Number(match[2]);
    if (first > 12 && second >= 1 && second <= 12) dmyEvidence += 1;
    else if (second > 12 && first >= 1 && first <= 12) mdyEvidence += 1;
  }
  if (mdyEvidence > dmyEvidence) return 'mdy';
  return 'dmy';
}

export function parseSpreadsheetDate(raw: string, preferredOrder: 'dmy' | 'mdy' = 'dmy'): string {
  const cleaned = toAsciiDigits(raw)
    .replace(/[،,]+/g, ' ')
    .replace(/\s+(?:T|\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)$/i, '')
    .replace(/T\d{2}:\d{2}.*$/, '')
    .trim();

  if (!cleaned || /^[-—–_]+$/.test(cleaned)) return '';

  // Excel serial dates (restrict to modern range 1954-2099 to avoid mistaking small seq/amounts)
  if (/^\d{5}(?:\.0+)?$/.test(cleaned)) {
    const serial = Number(cleaned);
    if (serial >= 20000 && serial <= 73050) {
      const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
      return date.toISOString().slice(0, 10);
    }
  }

  // ISO / YMD: 2026-05-15 or 2026/5/15 or 2026.5.15
  const ymd = cleaned.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (ymd) {
    return makeIsoDate(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));
  }

  // Numeric DMY or MDY: 15/05/2026 or 05/15/2026 or 15-5-26
  const slash = cleaned.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const year = normalizeYear(Number(slash[3]));
    const primary = preferredOrder === 'mdy' ? makeIsoDate(year, a, b) : makeIsoDate(year, b, a);
    if (primary) return primary;
    // Fallback to swapped order if the cell uses the opposite order
    return preferredOrder === 'mdy' ? makeIsoDate(year, b, a) : makeIsoDate(year, a, b);
  }

  // Month/Year only: 2026-05 or 05/2026 or 5-2026
  const ym = cleaned.match(/^(\d{4})[/.-](\d{1,2})$/);
  if (ym) {
    return makeIsoDate(Number(ym[1]), Number(ym[2]), 1);
  }
  const my = cleaned.match(/^(\d{1,2})[/.-](\d{4})$/);
  if (my) {
    return makeIsoDate(Number(my[2]), Number(my[1]), 1);
  }

  // Named months (Arabic or English)
  const norm = normalizeArabicHeader(cleaned);
  for (const [monthName, monthNum] of Object.entries(MONTH_NAME_MAP)) {
    const pattern = new RegExp(`(?:^|\\s)${monthName}(?:$|\\s)`, 'i');
    if (!pattern.test(norm)) continue;
    const remainder = norm.replace(pattern, ' ').trim();
    const nums = remainder.match(/\d+/g)?.map(Number) ?? [];
    if (nums.length >= 2) {
      // Identify year vs day
      let year = nums.find(n => n >= 1900 && n <= 2150);
      let day: number | undefined;
      if (year !== undefined) {
        day = nums.find(n => n !== year && n >= 1 && n <= 31);
      } else {
        // e.g. 15-Jan-26
        day = nums[0];
        year = normalizeYear(nums[1]);
      }
      if (year && day) {
        const iso = makeIsoDate(year, monthNum, day);
        if (iso) return iso;
      }
    } else if (nums.length === 1) {
      const year = normalizeYear(nums[0]);
      const iso = makeIsoDate(year, monthNum, 1);
      if (iso) return iso;
    }
  }

  return '';
}

export function parseSpreadsheetAmount(raw: string): number {
  const ascii = toAsciiDigits(raw);
  if (!ascii || /^[-—–_]+$/.test(ascii)) return Number.NaN;
  // Reject strings that look like dates (e.g., 15/05/2026 or 2026-05-15)
  if (/^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}$/.test(ascii)) return Number.NaN;

  // Strip currency names/symbols and whitespace around numbers
  let cleaned = ascii
    .replace(/\b(?:egp|kwd|usd|sar|aed|eur|gbp|le|l\.e\.|kd|sr|dh)\b/gi, '')
    .replace(/(?:ج\.?م\.?|جنيه(?:ا|اً|ات)?|د\.?ك\.?|دينار|ريال|درهم|دولار|[$€£])/g, '')
    .replace(/٬/g, ',')
    .replace(/،/g, ',')
    .replace(/٫/g, '.')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned) return Number.NaN;

  // Handle accounting negatives like (150,000) -> skip or treat as negative
  const negativeParens = /^\((.+)\)$/.exec(cleaned);
  if (negativeParens) cleaned = '-' + negativeParens[1];

  // Handle European format like 150.000,50 (dots as thousands, single comma as decimal with 1-3 digits)
  if (/^-?\d{1,3}(?:\.\d{3})+,\d{1,3}$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d+,\d{1,2}$/.test(cleaned) && !cleaned.includes('.')) {
    // e.g. 1250,50
    cleaned = cleaned.replace(',', '.');
  } else {
    // Standard thousands commas
    cleaned = cleaned.replace(/,/g, '');
  }

  if (/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    const value = Number.parseFloat(cleaned);
    return Number.isFinite(value) ? value : Number.NaN;
  }

  // Fallback for Arabic word amounts
  const fallback = parseFlexibleNumber(raw);
  return fallback > 0 ? fallback : Number.NaN;
}

function classifyHeaderRole(normalizedHeader: string): PropertyImportColumnRole | null {
  if (!normalizedHeader) return null;

  // 1. Payment date MUST be checked BEFORE due date so "تاريخ الدفع" never collides with "تاريخ القسط"!
  if (
    /تاريخ.*(?:دفع|دفعه|سداد|تحصيل|فعلي)|(?:دفع|سداد|تحصيل).*تاريخ|paid date|payment date|actual date|actual payment|settled date|collection date|date paid/.test(
      normalizedHeader
    )
  ) {
    return 'paidDate';
  }

  // 2. Payment method
  if (
    /طريقه.*(?:دفع|سداد)|وسيله.*(?:دفع|سداد)|حساب.*(?:دفع|سداد)|^الحساب$|^البنك$|payment method|^method$|pay method|bank|account|channel/.test(
      normalizedHeader
    )
  ) {
    return 'paymentMethod';
  }

  // 3. Status
  if (
    /الحاله|حاله.*(?:قسط|سداد|دفع|دفعه)?|موقف.*سداد|الوضع|مسدد\??|مدفوع\??|status|payment status|^state$|paid\?|^is paid$/.test(
      normalizedHeader
    )
  ) {
    return 'status';
  }

  // 4. Due date
  if (
    /تاريخ.*(?:قسط|استحقاق|الاقساط|دفعه)?|موعد.*(?:قسط|سداد|استحقاق|دفع)|^الاستحقاق$|^تاريخ$|^التاريخ$|due date|installment date|scheduled date|maturity|^date$/.test(
      normalizedHeader
    )
  ) {
    return 'dueDate';
  }

  // 5. Sequence / installment number
  if (
    /^(?:#|م|رقم|الرقم|تسلسل|مسلسل|ت|no\.?|num|number|seq|sr\.?|s\/n)$|رقم.*(?:قسط|دفعه)|installment\s*(?:#|no\.?|number)/.test(
      normalizedHeader
    )
  ) {
    return 'seq';
  }

  // 6. Primary installment amount (avoid matching "المتبقي" / "الرصيد" / "remaining" as primary amount!)
  const isBalanceOrRemaining =
    /متبقي|رصيد|تراكمي|remaining|balance|cumulative|left|outstanding/.test(normalizedHeader);
  if (
    !isBalanceOrRemaining &&
    /مبلغ.*(?:قسط|الاقساط|مستحق|دفعه)?|قيمه.*(?:قسط|الاقساط|دفعه)?|^المبلغ$|^القيمه$|^مبلغ$|^المستحق$|installment amount|amount due|payment amount|^amount$|^value$|^installment value$/.test(
      normalizedHeader
    )
  ) {
    return 'amount';
  }

  // 7. Label / description / installment type
  if (
    /^البيان$|^بيان$|^البند$|^بند$|^الوصف$|^وصف$|^النوع$|^نوع$|نوع.*(?:قسط|دفعه)|اسم.*(?:قسط|دفعه)|^القسط$|^الدفعه$|description|^item$|^type$|^label$|^title$|installment type|payment type/.test(
      normalizedHeader
    )
  ) {
    return 'label';
  }

  // 8. Notes / remarks / comments (keep check/receipt numbers as named extra columns)
  if (
    /ملاحظ|تعليق|تفاصيل|بيان اضافي|notes?|remarks?|comment/.test(
      normalizedHeader
    )
  ) {
    return 'notes';
  }

  return null;
}

function classifyStatusCell(rawStatus: string): PropertyImportStatus | null {
  const norm = normalizeArabicHeader(rawStatus);
  if (!norm || /^[-—–_]+$/.test(norm)) return null;

  // Check overdue first
  if (/متاخر|متعثر|overdue|late|past due/.test(norm)) {
    return 'overdue';
  }

  // Check negative/unpaid BEFORE positive so "غير مدفوع" doesn't match "مدفوع"
  if (
    /غير مدفوع|غير مسدد|لم يسدد|لم يدفع|مش مدفوع|مستحق|متبقي|قادم|مؤجل|معلق|مفتوح|unpaid|not paid|upcoming|pending|due|remaining|open|^no$|^false$|^لا$|^x$|[✗✘×]/.test(
      norm
    )
  ) {
    return 'upcoming';
  }

  // Positive / paid
  if (
    /مدفوع|مسدد|تم السداد|تم الدفع|تم التحصيل|خالص|مكتمل|سدد|دفع|^تم$|^نعم$|paid|collected|settled|done|completed|^yes$|^true$|^ok$|[✓✔☑✅]/.test(
      norm
    )
  ) {
    return 'paid';
  }

  return null;
}

function isSummaryRow(cells: string[]): boolean {
  const firstFew = cells.slice(0, 4).map(normalizeArabicHeader).filter(Boolean);
  if (!firstFew.length) return false;
  return firstFew.some(cell =>
    /^(?:الاجمالي|اجمالي|المجموع|مجموع|الكل|الاجمالي العام|اجمالي الاقساط|total|grand total|subtotal|sum|totals)$/.test(
      cell
    ) || /^(?:اجمالي|الاجمالي|total|grand total|subtotal)\b/.test(cell)
  );
}

function classifyRowType(label: string, seq: string, notes: string): PropertyImportRowType {
  const combined = normalizeArabicHeader([label, seq, notes].filter(Boolean).join(' '));
  if (/صيانه|وديعه صيانه|maintenance/.test(combined)) return 'maintenance';
  if (/سنوي|سنويه|annual|yearly/.test(combined)) return 'annual';
  return 'regular';
}

function looksLikeHeaderRow(cells: string[]): { isHeader: boolean; score: number; matchedRoles: Set<PropertyImportColumnRole> } {
  const matchedRoles = new Set<PropertyImportColumnRole>();
  let dateOrAmountCellCount = 0;
  let nonEmptyCount = 0;

  for (const cell of cells) {
    const cleaned = cleanSpreadsheetCell(cell);
    if (!cleaned) continue;
    nonEmptyCount += 1;
    if (parseSpreadsheetDate(cleaned)) dateOrAmountCellCount += 1;
    else if (Number.isFinite(parseSpreadsheetAmount(cleaned))) dateOrAmountCellCount += 1;

    const role = classifyHeaderRole(normalizeArabicHeader(cleaned));
    if (role) matchedRoles.add(role);
  }

  if (nonEmptyCount === 0) return { isHeader: false, score: 0, matchedRoles };
  // A header row shouldn't be mostly dates/numbers
  if (dateOrAmountCellCount >= Math.max(2, Math.ceil(nonEmptyCount * 0.5))) {
    return { isHeader: false, score: 0, matchedRoles };
  }

  const hasCore = matchedRoles.has('dueDate') || matchedRoles.has('amount') || matchedRoles.has('paidDate') || matchedRoles.has('status');
  const score = matchedRoles.size * 2 + (matchedRoles.has('dueDate') ? 3 : 0) + (matchedRoles.has('amount') ? 3 : 0) + (matchedRoles.has('paidDate') ? 2 : 0) + (matchedRoles.has('status') ? 2 : 0);
  return { isHeader: hasCore && matchedRoles.size >= 2, score, matchedRoles };
}

function inferRolesFromData(dataRows: string[][], colCount: number): PropertyImportColumnRole[] {
  const roles: PropertyImportColumnRole[] = Array(colCount).fill('extra');
  const sampleRows = dataRows.slice(0, 40);

  type ColStats = {
    index: number;
    nonEmpty: number;
    dateCount: number;
    amountCount: number;
    statusCount: number;
    smallSeqCount: number;
    maxAmount: number;
    minAmount: number;
    textCount: number;
  };

  const stats: ColStats[] = Array.from({ length: colCount }, (_, index) => {
    const colValues = sampleRows.map(r => cleanSpreadsheetCell(r[index] || '')).filter(Boolean);
    const order = detectDateOrder(colValues);
    let dateCount = 0;
    let amountCount = 0;
    let statusCount = 0;
    let smallSeqCount = 0;
    let maxAmount = 0;
    let minAmount = Number.POSITIVE_INFINITY;
    let textCount = 0;

    for (const val of colValues) {
      if (parseSpreadsheetDate(val, order)) {
        dateCount += 1;
        continue;
      }
      if (classifyStatusCell(val) !== null) {
        statusCount += 1;
        continue;
      }
      const amt = parseSpreadsheetAmount(val);
      if (Number.isFinite(amt) && amt > 0) {
        amountCount += 1;
        if (amt > maxAmount) maxAmount = amt;
        if (amt < minAmount) minAmount = amt;
        if (Number.isInteger(amt) && amt >= 1 && amt <= 500) smallSeqCount += 1;
        continue;
      }
      textCount += 1;
    }

    return {
      index,
      nonEmpty: colValues.length,
      dateCount,
      amountCount,
      statusCount,
      smallSeqCount,
      maxAmount,
      minAmount,
      textCount,
    };
  });

  // 1. Identify date columns (most filled -> dueDate; second date column -> paidDate)
  const dateCols = stats
    .filter(s => s.nonEmpty > 0 && s.dateCount >= Math.max(1, Math.ceil(s.nonEmpty * 0.45)))
    .sort((a, b) => b.dateCount - a.dateCount || a.index - b.index);

  if (dateCols[0]) roles[dateCols[0].index] = 'dueDate';
  if (dateCols[1]) roles[dateCols[1].index] = 'paidDate';

  // 2. Identify status column
  const statusCols = stats
    .filter(s => roles[s.index] === 'extra' && s.nonEmpty > 0 && s.statusCount >= Math.max(1, Math.ceil(s.nonEmpty * 0.4)))
    .sort((a, b) => b.statusCount - a.statusCount);
  if (statusCols[0]) roles[statusCols[0].index] = 'status';

  // 3. Identify seq vs amount columns among numeric columns
  const numericCols = stats.filter(
    s => roles[s.index] === 'extra' && s.nonEmpty > 0 && s.amountCount >= Math.max(1, Math.ceil(s.nonEmpty * 0.5))
  );

  // A sequence column is usually sequential small integers 1..N (e.g., max <= 300 and distinct ascending)
  let seqCandidate: ColStats | undefined;
  if (numericCols.length >= 2) {
    seqCandidate = numericCols.find(s => s.smallSeqCount === s.amountCount && s.maxAmount <= Math.max(sampleRows.length + 20, 200) && s.minAmount <= 10);
  }
  if (seqCandidate) {
    roles[seqCandidate.index] = 'seq';
  }

  const amountCandidates = numericCols
    .filter(s => roles[s.index] === 'extra')
    .sort((a, b) => b.amountCount - a.amountCount || b.maxAmount - a.maxAmount);
  if (amountCandidates[0]) roles[amountCandidates[0].index] = 'amount';

  // 4. First remaining text column -> label
  const textCols = stats.filter(s => roles[s.index] === 'extra' && s.textCount >= Math.max(1, Math.ceil(s.nonEmpty * 0.5)));
  if (textCols[0]) roles[textCols[0].index] = 'label';

  return roles;
}

function assignRolesFromHeader(headerCells: string[], dataRows: string[][]): PropertyImportColumnRole[] {
  const colCount = Math.max(headerCells.length, ...dataRows.map(r => r.length));
  const roles: PropertyImportColumnRole[] = Array(colCount).fill('extra');
  const normHeaders = Array.from({ length: colCount }, (_, i) => normalizeArabicHeader(headerCells[i] || ''));

  const dueDateCandidates: number[] = [];
  const amountCandidates: number[] = [];
  const paidDateCandidates: number[] = [];
  const statusCandidates: number[] = [];
  const seqCandidates: number[] = [];
  const labelCandidates: number[] = [];
  const methodCandidates: number[] = [];
  const notesCandidates: number[] = [];

  for (let i = 0; i < colCount; i += 1) {
    const role = classifyHeaderRole(normHeaders[i]);
    if (role === 'dueDate') dueDateCandidates.push(i);
    else if (role === 'amount') amountCandidates.push(i);
    else if (role === 'paidDate') paidDateCandidates.push(i);
    else if (role === 'status') statusCandidates.push(i);
    else if (role === 'seq') seqCandidates.push(i);
    else if (role === 'label') labelCandidates.push(i);
    else if (role === 'paymentMethod') methodCandidates.push(i);
    else if (role === 'notes') notesCandidates.push(i);
  }

  // Pick the best (dueDate, amount) pair (handles side-by-side tables gracefully)
  let selectedDue = dueDateCandidates[0] ?? -1;
  let selectedAmount = amountCandidates[0] ?? -1;

  if (dueDateCandidates.length > 0 && amountCandidates.length > 0) {
    const pairs = dueDateCandidates
      .flatMap(d =>
        amountCandidates.map(a => ({
          d,
          a,
          score:
            Math.abs(d - a)
            - (/(قسط|استحقاق|due|installment)/.test(normHeaders[d]) ? 4 : 0)
            - (/(قسط|مستحق|installment|amount)/.test(normHeaders[a]) ? 4 : 0),
        }))
      )
      .sort((x, y) => x.score - y.score);
    selectedDue = pairs[0].d;
    selectedAmount = pairs[0].a;
  }

  if (selectedDue >= 0) roles[selectedDue] = 'dueDate';
  if (selectedAmount >= 0) roles[selectedAmount] = 'amount';

  const anchor = selectedAmount >= 0 ? selectedAmount : selectedDue >= 0 ? selectedDue : 0;
  const pickNearest = (candidates: number[]) =>
    candidates.filter(i => roles[i] === 'extra').sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor))[0];

  const paidIdx = pickNearest(paidDateCandidates);
  if (paidIdx !== undefined) roles[paidIdx] = 'paidDate';

  const statusIdx = pickNearest(statusCandidates);
  if (statusIdx !== undefined) roles[statusIdx] = 'status';

  const seqIdx = pickNearest(seqCandidates);
  if (seqIdx !== undefined) roles[seqIdx] = 'seq';

  const labelIdx = pickNearest(labelCandidates);
  if (labelIdx !== undefined) roles[labelIdx] = 'label';

  const methodIdx = pickNearest(methodCandidates);
  if (methodIdx !== undefined) roles[methodIdx] = 'paymentMethod';

  const notesIdx = pickNearest(notesCandidates);
  if (notesIdx !== undefined) roles[notesIdx] = 'notes';

  // If header missed amount or dueDate or paidDate/status, supplement from data inference!
  const inferred = inferRolesFromData(dataRows, colCount);
  const ensureRole = (role: PropertyImportColumnRole) => {
    if (roles.includes(role)) return;
    const candidate = inferred.findIndex((r, idx) => r === role && roles[idx] === 'extra');
    if (candidate >= 0) roles[candidate] = role;
  };
  ensureRole('dueDate');
  ensureRole('amount');
  ensureRole('status');
  ensureRole('paidDate');

  // Mark completely empty columns as ignore
  for (let i = 0; i < colCount; i += 1) {
    const hasHeader = Boolean(cleanSpreadsheetCell(headerCells[i] || ''));
    const hasData = dataRows.some(r => Boolean(cleanSpreadsheetCell(r[i] || '')));
    if (!hasHeader && !hasData) roles[i] = 'ignore';
  }

  return roles;
}

export function parsePropertyImportTable(
  raw: string,
  options?: {
    columnRoles?: Record<number, PropertyImportColumnRole>;
    dateOrder?: PropertyImportDateOrder;
    hasHeader?: 'auto' | boolean;
  }
): PropertyImportResult {
  const { rows: gridRows, delimiter } = parseSpreadsheetGrid(raw);
  const skippedRows: PropertyImportSkippedRow[] = [];

  if (!gridRows.length) {
    return {
      rows: [],
      columns: [],
      extraColumnHeaders: [],
      skippedRows: [],
      hasHeader: false,
      headerRowIndex: -1,
      detectedDateOrder: 'dmy',
      delimiter,
    };
  }

  // Locate header row among the first 6 non-empty rows (unless overridden)
  let headerRowIndex = -1;
  if (options?.hasHeader === true) {
    headerRowIndex = gridRows.findIndex(r => r.cells.some(Boolean));
  } else if (options?.hasHeader !== false) {
    let bestScore = 0;
    let checked = 0;
    for (let i = 0; i < gridRows.length && checked < 6; i += 1) {
      if (!gridRows[i].cells.some(Boolean)) continue;
      checked += 1;
      const check = looksLikeHeaderRow(gridRows[i].cells);
      if (check.isHeader && check.score > bestScore) {
        bestScore = check.score;
        headerRowIndex = i;
      }
    }
  }

  const hasHeader = headerRowIndex >= 0;
  const headerCells = hasHeader ? gridRows[headerRowIndex].cells : [];
  const dataGridRows = gridRows.filter((r, idx) => {
    if (idx <= headerRowIndex) {
      if (idx === headerRowIndex) {
        skippedRows.push({
          lineNumber: r.lineNumber,
          rawText: r.cells.filter(Boolean).join(' · '),
          reason: 'header',
        });
      }
      return false;
    }
    return true;
  });

  const nonEmptyDataCells = dataGridRows
    .map(r => r.cells)
    .filter(cells => cells.some(Boolean));

  const colCount = Math.max(
    headerCells.length,
    ...nonEmptyDataCells.map(cells => cells.length),
    0
  );

  if (colCount === 0) {
    return {
      rows: [],
      columns: [],
      extraColumnHeaders: [],
      skippedRows,
      hasHeader,
      headerRowIndex,
      detectedDateOrder: 'dmy',
      delimiter,
    };
  }

  const autoRoles = hasHeader
    ? assignRolesFromHeader(headerCells, nonEmptyDataCells)
    : inferRolesFromData(nonEmptyDataCells, colCount);

  const roles: PropertyImportColumnRole[] = autoRoles.map((role, index) =>
    options?.columnRoles?.[index] ?? role
  );

  const columns: PropertyImportColumnInfo[] = Array.from({ length: colCount }, (_, index) => {
    const rawHeader = cleanSpreadsheetCell(headerCells[index] || '');
    const sample = nonEmptyDataCells.map(r => cleanSpreadsheetCell(r[index] || '')).find(Boolean) || '';
    return {
      index,
      header: rawHeader || `عمود ${index + 1}`,
      role: roles[index],
      sample,
    };
  }).filter(col => col.role !== 'ignore' || Boolean(col.sample) || Boolean(headerCells[col.index]));

  const dueDateCol = roles.indexOf('dueDate');
  const paidDateCol = roles.indexOf('paidDate');
  const amountCol = roles.indexOf('amount');
  const statusCol = roles.indexOf('status');
  const seqCol = roles.indexOf('seq');
  const labelCol = roles.indexOf('label');
  const methodCol = roles.indexOf('paymentMethod');
  const notesCol = roles.indexOf('notes');
  const extraCols = columns.filter(col => col.role === 'extra');

  // Detect column-wide date order across dueDate + paidDate values
  const allDateSamples = nonEmptyDataCells.flatMap(cells => [
    dueDateCol >= 0 ? cells[dueDateCol] || '' : '',
    paidDateCol >= 0 ? cells[paidDateCol] || '' : '',
  ]).filter(Boolean);

  const detectedDateOrder: 'dmy' | 'mdy' =
    options?.dateOrder === 'dmy' || options?.dateOrder === 'mdy'
      ? options.dateOrder
      : detectDateOrder(allDateSamples);

  const parsedRows: PropertyImportRow[] = [];

  for (const gridRow of dataGridRows) {
    const cells = gridRow.cells;
    const nonEmptyCells = cells.filter(Boolean);
    if (!nonEmptyCells.length) continue;

    if (isSummaryRow(cells)) {
      skippedRows.push({
        lineNumber: gridRow.lineNumber,
        rawText: nonEmptyCells.join(' · '),
        reason: 'summary',
      });
      continue;
    }

    const rawAmount = amountCol >= 0 ? cells[amountCol] || '' : '';
    const amount = parseSpreadsheetAmount(rawAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      skippedRows.push({
        lineNumber: gridRow.lineNumber,
        rawText: nonEmptyCells.join(' · '),
        reason: 'missing_amount',
      });
      continue;
    }

    const rawDueDate = dueDateCol >= 0 ? cells[dueDateCol] || '' : '';
    const rawPaidDate = paidDateCol >= 0 ? cells[paidDateCol] || '' : '';
    const parsedDueDate = rawDueDate ? parseSpreadsheetDate(rawDueDate, detectedDateOrder) : '';
    const parsedPaidDate = rawPaidDate ? parseSpreadsheetDate(rawPaidDate, detectedDateOrder) : '';

    // If dueDate is blank (e.g., down payment only has payment date), gracefully use paidDate!
    const finalDate = parsedDueDate || parsedPaidDate || '';

    const rawStatus = statusCol >= 0 ? cells[statusCol] || '' : '';
    const explicitStatus = rawStatus ? classifyStatusCell(rawStatus) : null;

    // Logical status resolution:
    // 1. Explicit status from Excel always wins.
    // 2. If status is empty/missing and an actual payment date is present -> infer 'paid'!
    // 3. Otherwise default to 'upcoming'.
    const status: PropertyImportStatus =
      explicitStatus ?? (parsedPaidDate ? 'paid' : 'upcoming');

    const rawSeq = seqCol >= 0 ? cleanSpreadsheetCell(cells[seqCol] || '') : '';
    const seq = rawSeq || String(parsedRows.length + 1);
    const label = labelCol >= 0 ? cleanSpreadsheetCell(cells[labelCol] || '') : '';
    const paymentMethod = methodCol >= 0 ? cleanSpreadsheetCell(cells[methodCol] || '') : '';
    const notes = notesCol >= 0 ? cleanSpreadsheetCell(cells[notesCol] || '') : '';

    const extra: Record<string, string> = {};
    for (const col of extraCols) {
      const val = cleanSpreadsheetCell(cells[col.index] || '');
      if (val) {
        extra[col.header] = val;
      }
    }

    const rowType = classifyRowType(label, rawSeq, notes);

    parsedRows.push({
      id: `imp-${gridRow.lineNumber}-${parsedRows.length + 1}`,
      rawLineNumber: gridRow.lineNumber,
      seq,
      order: parsedRows.length + 1,
      label,
      rowType,
      date: finalDate,
      amount,
      status,
      paidDate: parsedPaidDate,
      paymentMethod,
      notes,
      extra,
    });
  }

  const extraColumnHeaders = extraCols
    .filter(col => parsedRows.some(row => Boolean(row.extra[col.header])))
    .map(col => col.header);

  return {
    rows: parsedRows,
    columns,
    extraColumnHeaders,
    skippedRows,
    hasHeader,
    headerRowIndex,
    detectedDateOrder,
    delimiter,
  };
}
