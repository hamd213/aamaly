import { Capacitor } from '@capacitor/core';
import type ExcelJS from 'exceljs';

export type BudgetExportLine = {
  label: string;
  kind: 'opening' | 'income-item' | 'income-total' | 'expense-item' | 'expense-total' | 'net-total';
  values: (number | null)[];
  currency: string;
};

export type StyledExcelSheetSpec = {
  name: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number | null)[][];
  totalsRow?: (string | number | null)[];
  colWidths?: number[];
  statusColIndex?: number;
};

export type StyledPdfSummaryMetric = {
  label: string;
  value: string;
  tone?: 'bronze' | 'ink' | 'green' | 'red';
};

export type StyledPdfTableRow = {
  cells: (string | number)[];
  kind?: 'normal' | 'section' | 'total';
};

const PALETTE = {
  plum: 'FF2D1624',
  plumText: 'FF21121B',
  bodyText: 'FF2E1F28',
  mutedText: 'FF6B5E64',
  ivoryBg: 'FFFAF7F0',
  subtitleBg: 'FFF4EFE6',
  headerBg: 'FFE7E2D8',
  rowOdd: 'FFF1EDE4',
  rowEven: 'FFEBE6DC',
  totalBg: 'FFE2DCD0',
  bronzeBg: 'FF6D4E24',
  bronzeAccent: 'FF8C6839',
  border: 'FFD6CFC2',
  borderDark: 'FFC5BBA8',
  white: 'FFFFFFFF',
  negative: 'FFB63B32',
  negativeOnDark: 'FFFFD6CF',
  paidBg: 'FFE4F4EB',
  paidText: 'FF16734F',
  overdueBg: 'FFFAE9E7',
  overdueText: 'FFB63B32',
  upcomingBg: 'FFF3ECE1',
  upcomingText: 'FF7A572E',
} as const;

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char] || char));

/**
 * Neutralize spreadsheet formula injection on string cells exported to Excel/CSV.
 * Numeric values and empty/dash placeholders remain untouched.
 */
export const sanitizeExcelCellValue = (value: string | number | null | undefined): string | number => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  const text = String(value);
  if (!text || text === '—') return text;
  if (/^[\t\r\n]*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
};

const thinBorder = (color: string = PALETTE.border): Partial<ExcelJS.Borders> => ({
  top: { style: 'thin', color: { argb: color } },
  bottom: { style: 'thin', color: { argb: color } },
  left: { style: 'thin', color: { argb: color } },
  right: { style: 'thin', color: { argb: color } },
});

const statusStyleForText = (text: string) => {
  const lower = text.trim().toLowerCase();
  if (/مدفوع|تم التحصيل|تم السداد|مكتمل|paid|collected|received|completed/.test(lower)) {
    return { bg: PALETTE.paidBg, text: PALETTE.paidText, htmlBg: '#E4F4EB', htmlText: '#16734F' };
  }
  if (/متأخر|overdue|expired/.test(lower)) {
    return { bg: PALETTE.overdueBg, text: PALETTE.overdueText, htmlBg: '#FAE9E7', htmlText: '#B63B32' };
  }
  if (/قادم|مستحق|متوقع|upcoming|due|expected|pending/.test(lower)) {
    return { bg: PALETTE.upcomingBg, text: PALETTE.upcomingText, htmlBg: '#F3ECE1', htmlText: '#7A572E' };
  }
  return null;
};

const renderHtmlToPdfBlob = async (
  html: string,
  rtl: boolean,
  widthPx: number,
  options?: {
    orientation?: 'landscape' | 'portrait';
    backgroundColor?: string;
    paddingPx?: number;
    marginMm?: number;
    fitSinglePage?: boolean;
  },
): Promise<Blob> => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const orientation = options?.orientation ?? 'portrait';
  const backgroundColor = options?.backgroundColor ?? '#FAF7F0';
  const paddingPx = options?.paddingPx ?? 30;
  const marginMm = options?.marginMm ?? 7;
  const fitSinglePage = Boolean(options?.fitSinglePage);

  const element = document.createElement('div');
  element.dir = rtl ? 'rtl' : 'ltr';
  element.lang = rtl ? 'ar' : 'en';
  element.style.cssText = `position:fixed;left:-20000px;top:0;width:${widthPx}px;padding:${paddingPx}px;background:${backgroundColor};color:#21121B;font-family:'Cairo','Tajawal',Tahoma,Arial,sans-serif;box-sizing:border-box;`;
  element.innerHTML = html;
  document.body.appendChild(element);
  try {
    const rawW = Math.max(1, element.scrollWidth || widthPx);
    const rawH = Math.max(1, element.scrollHeight || 1);
    const isNative = Capacitor.isNativePlatform();
    const maxCanvasPixels = isNative ? 6_000_000 : 14_000_000;
    const safeScale = Math.max(0.5, Math.min(isNative ? 1.25 : 2, Math.sqrt(maxCanvasPixels / (rawW * rawH))));
    const canvas = await html2canvas(element, {
      scale: safeScale,
      backgroundColor,
      logging: false,
      width: rawW,
      windowWidth: rawW,
    });
    const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
    if (canvas.width <= 0 || canvas.height <= 0) {
      return pdf.output('blob');
    }
    const fullPageW = pdf.internal.pageSize.getWidth();
    const fullPageH = pdf.internal.pageSize.getHeight();
    const pageWidth = fullPageW - marginMm * 2;
    const pageHeight = fullPageH - marginMm * 2;

    const fillPdfPageBg = () => {
      const hex = backgroundColor.replace('#', '');
      if (hex.length === 6) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          pdf.setFillColor(r, g, b);
          pdf.rect(0, 0, fullPageW, fullPageH, 'F');
        }
      }
    };

    const naturalHeightMm = (canvas.height * pageWidth) / canvas.width;
    if (fitSinglePage && naturalHeightMm <= pageHeight * 1.35) {
      fillPdfPageBg();
      const scaleToFit = naturalHeightMm > pageHeight ? pageHeight / naturalHeightMm : 1;
      const drawW = pageWidth * scaleToFit;
      const drawH = naturalHeightMm * scaleToFit;
      const offsetX = marginMm + (pageWidth - drawW) / 2;
      const image = canvas.toDataURL('image/jpeg', 0.95);
      pdf.addImage(image, 'JPEG', offsetX, marginMm, drawW, drawH, undefined, 'FAST');
      return pdf.output('blob');
    }

    const sliceHeight = Math.max(1, Math.floor((canvas.width * pageHeight) / pageWidth));
    for (let offset = 0, page = 0; offset < canvas.height; offset += sliceHeight, page++) {
      if (page > 0) pdf.addPage();
      fillPdfPageBg();
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.min(sliceHeight, canvas.height - offset);
      const context = slice.getContext('2d');
      if (!context) throw new Error('PDF canvas unavailable');
      context.fillStyle = backgroundColor;
      context.fillRect(0, 0, slice.width, slice.height);
      context.drawImage(canvas, 0, offset, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      const image = slice.toDataURL('image/jpeg', 0.95);
      const imageHeight = (slice.height * pageWidth) / slice.width;
      pdf.addImage(image, 'JPEG', marginMm, marginMm, pageWidth, imageHeight, undefined, 'FAST');
    }
    return pdf.output('blob');
  } finally {
    element.remove();
  }
};

export const buildBudgetPlanExcelBlob = async (opts: {
  title: string;
  subtitle: string;
  itemHeader: string;
  months: string[];
  lines: BudgetExportLine[];
  note: string;
  rtl: boolean;
}): Promise<Blob> => {
  const { title, subtitle, itemHeader, months, lines, note, rtl } = opts;
  const { default: ExcelJSRuntime } = await import('exceljs');
  const workbook = new ExcelJSRuntime.Workbook();
  workbook.creator = 'Aamaly';
  workbook.created = new Date();

  const sheetName = rtl ? 'تفاصيل الميزانية' : 'Budget Details';
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ rightToLeft: rtl, state: 'frozen', xSplit: 1, ySplit: 4 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const colCount = months.length + 1;
  const lastColLetter = sheet.getColumn(colCount).letter;

  // Title banner
  sheet.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = sheet.getCell('A1');
  titleCell.value = sanitizeExcelCellValue(title);
  titleCell.font = { name: 'Cairo', size: 15, bold: true, color: { argb: PALETTE.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.plum } };
  titleCell.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1 };
  sheet.getRow(1).height = 34;

  // Subtitle banner
  sheet.mergeCells(`A2:${lastColLetter}2`);
  const subCell = sheet.getCell('A2');
  subCell.value = sanitizeExcelCellValue(`AAMALY - YOUR LIFE IN BALANCE  ·  ${subtitle}`);
  subCell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: PALETTE.bronzeAccent } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.subtitleBg } };
  subCell.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1 };
  sheet.getRow(2).height = 22;

  sheet.getRow(3).height = 8;

  // Table header row (row 4)
  const headerRow = sheet.addRow([sanitizeExcelCellValue(itemHeader), ...months.map(m => sanitizeExcelCellValue(m))]);
  headerRow.height = 28;
  headerRow.eachCell((cell, colNumber) => {
    cell.font = { name: 'Cairo', size: 11, bold: true, color: { argb: PALETTE.plumText } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.headerBg } };
    cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? (rtl ? 'right' : 'left') : 'center', indent: colNumber === 1 ? 1 : 0 };
    cell.border = {
      top: { style: 'medium', color: { argb: PALETTE.borderDark } },
      bottom: { style: 'medium', color: { argb: PALETTE.borderDark } },
      left: { style: 'thin', color: { argb: PALETTE.border } },
      right: { style: 'thin', color: { argb: PALETTE.border } },
    };
  });

  // Data rows
  lines.forEach((line, idx) => {
    const labelWithMarker =
      line.kind === 'income-total' ? `${line.label}  (+)`
      : line.kind === 'expense-total' ? `${line.label}  (−)`
      : line.label;

    const rowValues = [sanitizeExcelCellValue(labelWithMarker), ...line.values.map(v => (v === null ? '—' : Number(v.toFixed(3))))];
    const row = sheet.addRow(rowValues);
    const isTotal = line.kind === 'income-total' || line.kind === 'expense-total';
    const isNet = line.kind === 'net-total';
    row.height = isNet ? 30 : isTotal ? 26 : 23;

    const fillArgb = isNet
      ? PALETTE.bronzeBg
      : isTotal
        ? PALETTE.totalBg
        : idx % 2 === 0
          ? PALETTE.rowOdd
          : PALETTE.rowEven;

    row.eachCell((cell, colNumber) => {
      const isNegativeNum = typeof cell.value === 'number' && cell.value < 0;
      const textColor = isNet
        ? (isNegativeNum ? PALETTE.negativeOnDark : PALETTE.white)
        : isNegativeNum
          ? PALETTE.negative
          : (isTotal || colNumber === 1 ? PALETTE.plumText : PALETTE.bodyText);

      cell.font = {
        name: 'Cairo',
        size: isNet ? 11 : 10.5,
        bold: isNet || isTotal || colNumber === 1 || isNegativeNum,
        color: { argb: textColor },
      };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 ? (rtl ? 'right' : 'left') : 'center',
        indent: colNumber === 1 ? 1 : 0,
      };
      if (typeof cell.value === 'number') {
        cell.numFmt = '#,##0.000;(#,##0.000);"0"';
      }
      cell.border = isTotal
        ? {
            top: { style: 'thin', color: { argb: PALETTE.borderDark } },
            bottom: { style: 'thin', color: { argb: PALETTE.borderDark } },
            left: { style: 'thin', color: { argb: PALETTE.border } },
            right: { style: 'thin', color: { argb: PALETTE.border } },
          }
        : thinBorder(isNet ? PALETTE.bronzeBg : PALETTE.border);
    });
  });

  // Footer note
  sheet.addRow([]);
  const noteRow = sheet.addRow([sanitizeExcelCellValue(note)]);
  const noteRowIdx = noteRow.number;
  sheet.mergeCells(`A${noteRowIdx}:${lastColLetter}${noteRowIdx}`);
  noteRow.height = 24;
  const noteCell = sheet.getCell(`A${noteRowIdx}`);
  noteCell.font = { name: 'Cairo', size: 9.5, italic: true, color: { argb: PALETTE.mutedText } };
  noteCell.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', wrapText: true };

  // Column widths
  sheet.getColumn(1).width = 28;
  for (let i = 2; i <= colCount; i++) {
    sheet.getColumn(i).width = 14.5;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

export type BudgetPlanSummary = {
  openingFirst: number;
  incomePeriod: number;
  obligationsPeriod: number;
  netFinal: number;
  monthly: { month: string; opening: number; income: number; obligations: number; net: number }[];
  incomeItems: { label: string; total: number; average: number; share: number }[];
  obligationItems: { label: string; total: number; average: number; share: number }[];
};

/** Pure summary behind the budget-details report: period KPIs, one row per
 * month (opening / income / obligations / remaining) and per-item totals. */
export const summarizeBudgetPlan = (months: string[], lines: BudgetExportLine[]): BudgetPlanSummary => {
  const sum = (values: (number | null)[]) => values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
  const byKind = (kind: BudgetExportLine['kind']) => lines.find(line => line.kind === kind);
  const opening = byKind('opening');
  const incomeTotal = byKind('income-total');
  const expenseTotal = byKind('expense-total');
  const netTotal = byKind('net-total');
  const itemsOf = (kind: BudgetExportLine['kind']) => {
    const items = lines.filter(line => line.kind === kind)
      .map(line => ({ label: line.label, total: sum(line.values) }))
      .filter(item => item.total !== 0)
      .sort((a, b) => b.total - a.total);
    const grand = items.reduce((acc, item) => acc + item.total, 0);
    return items.map(item => ({
      ...item,
      average: months.length ? item.total / months.length : 0,
      share: grand > 0 ? Math.round((item.total / grand) * 100) : 0,
    }));
  };
  const incomeItems = itemsOf('income-item');
  const obligationItems = itemsOf('expense-item');
  const monthly = months.map((month, i) => {
    const openingValue = opening?.values[i] ?? 0;
    const incomeWithOpening = incomeTotal?.values[i] ?? openingValue;
    return {
      month,
      opening: openingValue,
      income: Math.max(0, incomeWithOpening - openingValue),
      obligations: expenseTotal?.values[i] ?? 0,
      net: netTotal?.values[i] ?? incomeWithOpening - (expenseTotal?.values[i] ?? 0),
    };
  });
  return {
    openingFirst: opening?.values[0] ?? 0,
    incomePeriod: incomeItems.reduce((acc, item) => acc + item.total, 0),
    obligationsPeriod: obligationItems.reduce((acc, item) => acc + item.total, 0),
    netFinal: monthly.length ? monthly[monthly.length - 1].net : 0,
    monthly,
    incomeItems,
    obligationItems,
  };
};

/**
 * Budget-details report drawn page by page like the Shoghly report:
 * KPI cards, a per-month income-vs-obligations chart, a monthly summary
 * table, then income and obligations sections with per-item totals.
 * Portrait A4 pages filled top to bottom — no squeezed 14-column table
 * floating over a blank page.
 */
export const buildBudgetPlanPdfBlob = async (opts: {
  kicker: string;
  title: string;
  currencyLabel: string;
  planningMonth: string;
  itemHeader: string;
  months: string[];
  lines: BudgetExportLine[];
  formatValue: (value: number, currency: string) => string;
  note: string;
  rtl: boolean;
}): Promise<Blob> => {
  const { kicker, title, currencyLabel, planningMonth, itemHeader, months, lines, formatValue, note, rtl } = opts;
  const t = (ar: string, en: string) => (rtl ? ar : en);
  const summary = summarizeBudgetPlan(months, lines);
  const currency = lines[0]?.currency ?? 'KWD';
  const money = (value: number) => formatValue(value, currency);

  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('600 28px Cairo'),
        document.fonts.load('700 28px Cairo'),
        document.fonts.load('800 40px Cairo'),
      ]),
      new Promise(resolve => setTimeout(resolve, 2500)),
    ]);
  } catch { /* system font fallback */ }

  const W = 1240;
  const H = 1754;
  const M = 64;
  const INK = '#21121B';
  const MUTED = '#767C8A';
  const BRONZE = '#8C6839';
  const GREEN = '#16734F';
  const RED = '#B63B32';
  const CONTENT_BOTTOM = H - 92;

  interface PageCtx { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number }
  const pages: PageCtx[] = [];
  const rr = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  };
  const truncate = (ctx: CanvasRenderingContext2D, value: string, maxWidth: number): string => {
    if (ctx.measureText(value).width <= maxWidth) return value;
    let out = value;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    return `${out}…`;
  };
  const text = (
    ctx: CanvasRenderingContext2D, value: string, x: number, y: number,
    size = 28, weight = 600, color = INK, align: CanvasTextAlign = 'right', maxWidth?: number,
  ) => {
    ctx.save();
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = `${weight} ${size}px Cairo, Tahoma, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(maxWidth ? truncate(ctx, value, maxWidth) : value, x, y);
    ctx.restore();
  };
  const newPage = (subtitle: string): PageCtx => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('PDF canvas unavailable');
    ctx.fillStyle = '#F7F3F0';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = BRONZE;
    ctx.fillRect(0, 0, W, 14);
    text(ctx, t('أعمالي', 'AAMALY'), W - M, 72, 40, 800, INK);
    text(ctx, planningMonth, M, 72, 24, 700, MUTED, 'left');
    text(ctx, title, W - M, 148, 46, 800, INK, 'right', W - M * 2);
    text(ctx, subtitle, W - M, 196, 25, 600, MUTED, 'right', W - M * 2);
    const page: PageCtx = { canvas, ctx, y: 238 };
    pages.push(page);
    return page;
  };
  const card = (page: PageCtx, x: number, y: number, w: number, h: number, fill = '#FFFFFF') => {
    page.ctx.save();
    page.ctx.shadowColor = 'rgba(33,18,27,0.08)';
    page.ctx.shadowBlur = 24;
    page.ctx.shadowOffsetY = 8;
    rr(page.ctx, x, y, w, h, 28);
    page.ctx.fillStyle = fill;
    page.ctx.fill();
    page.ctx.restore();
  };
  let page = newPage(`${kicker} · ${currencyLabel} · ${months.length} ${t('شهر', 'months')}`);
  const sectionTitle = (heading: string, sub: string, needed = 240) => {
    if (page.y + needed > CONTENT_BOTTOM) page = newPage(`${currencyLabel} · ${t('تكملة', 'continued')}`);
    page.y += 10;
    text(page.ctx, heading, W - M, page.y + 20, 34, 800, INK, 'right', W - M * 2);
    text(page.ctx, sub, W - M, page.y + 58, 23, 600, MUTED, 'right', W - M * 2);
    page.y += 84;
  };

  // KPI cards
  const kpis = [
    { label: t('الرصيد الافتتاحي', 'Opening balance'), value: money(summary.openingFirst), color: INK },
    { label: t('دخل الفترة', 'Period income'), value: money(summary.incomePeriod), color: GREEN },
    { label: t('التزامات الفترة', 'Period obligations'), value: money(summary.obligationsPeriod), color: RED },
    { label: t('المتبقي نهاية الفترة', 'Remaining at period end'), value: money(summary.netFinal), color: BRONZE },
  ];
  const gap = 18;
  const kw = (W - M * 2 - gap * 3) / 4;
  kpis.forEach((kpi, i) => {
    const x = W - M - kw - i * (kw + gap);
    card(page, x, page.y, kw, 132);
    text(page.ctx, kpi.value, x + kw / 2, page.y + 48, 30, 800, kpi.color, 'center', kw - 16);
    text(page.ctx, kpi.label, x + kw / 2, page.y + 94, 22, 700, MUTED, 'center', kw - 16);
  });
  page.y += 132 + 26;

  // Chart: income vs obligations per month
  sectionTitle(
    t('الدخل مقابل الالتزامات كل شهر', 'Income vs obligations by month'),
    `${t('أخضر: الدخل', 'Green: income')} · ${t('أحمر: الالتزامات', 'Red: obligations')} · ${currencyLabel}`,
    430,
  );
  {
    const chartH = 300;
    const chartY = page.y;
    card(page, M, chartY, W - M * 2, chartH + 64);
    const maxValue = Math.max(1, ...summary.monthly.flatMap(m => [m.income, m.obligations]));
    const innerW = W - M * 2 - 56;
    const slot = innerW / Math.max(1, summary.monthly.length);
    const barW = Math.min(26, slot * 0.32);
    summary.monthly.forEach((m, i) => {
      const cx = W - M - 28 - slot * (i + 0.5);
      const baseY = chartY + 24 + chartH;
      const incomeH = Math.max(m.income > 0 ? 6 : 0, (m.income / maxValue) * chartH);
      const obligH = Math.max(m.obligations > 0 ? 6 : 0, (m.obligations / maxValue) * chartH);
      rr(page.ctx, cx - barW - 2, baseY - incomeH, barW, incomeH, 6);
      page.ctx.fillStyle = GREEN;
      page.ctx.fill();
      rr(page.ctx, cx + 2, baseY - obligH, barW, obligH, 6);
      page.ctx.fillStyle = RED;
      page.ctx.fill();
      text(page.ctx, m.month.slice(2), cx, baseY + 26, 19, 700, MUTED, 'center', slot - 4);
    });
    page.y += chartH + 64 + 22;
  }

  // Generic split table, RTL columns right to left
  const drawTable = (
    headers: string[],
    widths: number[],
    rows: { cells: string[]; kind?: 'item' | 'total'; tone?: string }[],
  ) => {
    const headerH = 58;
    const drawHeader = () => {
      rr(page.ctx, M, page.y, W - M * 2, headerH, 18);
      page.ctx.fillStyle = '#1C1E24';
      page.ctx.fill();
      let x = W - M;
      headers.forEach((header, i) => {
        const w = widths[i] * (W - M * 2);
        text(page.ctx, header, x - 12, page.y + headerH / 2, 22, 800, '#FFFFFF', 'right', w - 20);
        x -= w;
      });
      page.y += headerH + 8;
    };
    drawHeader();
    rows.forEach((row, rowIndex) => {
      const rowH = 56;
      if (page.y + rowH > CONTENT_BOTTOM) {
        page = newPage(`${currencyLabel} · ${t('تكملة', 'continued')}`);
        drawHeader();
      }
      const isTotal = row.kind === 'total';
      rr(page.ctx, M, page.y, W - M * 2, rowH - 6, 14);
      page.ctx.fillStyle = isTotal ? (row.tone ?? BRONZE) : rowIndex % 2 ? '#FBF8F5' : '#FFFFFF';
      page.ctx.fill();
      let x = W - M;
      row.cells.forEach((cell, i) => {
        const w = widths[i] * (W - M * 2);
        text(
          page.ctx, cell, x - 12, page.y + (rowH - 6) / 2,
          i === 0 ? 24 : 22, isTotal || i === 0 ? 800 : 600,
          isTotal ? '#FFFFFF' : INK, 'right', w - 20,
        );
        x -= w;
      });
      page.y += rowH;
    });
    page.y += 14;
  };

  // Monthly summary: opening / income / obligations / remaining
  sectionTitle(
    t('ملخص كل شهر', 'Monthly summary'),
    t('الرصيد الافتتاحي والدخل والالتزامات وصافي المتبقي شهرًا بشهر', 'Opening, income, obligations and remaining, month by month'),
    360,
  );
  drawTable(
    [t('الشهر', 'Month'), t('افتتاحي', 'Opening'), t('الدخل', 'Income'), t('الالتزامات', 'Obligations'), t('صافي المتبقي', 'Remaining')],
    [0.18, 0.2, 0.2, 0.2, 0.22],
    [
      ...summary.monthly.map(m => ({
        cells: [m.month, money(m.opening), money(m.income), money(m.obligations), money(m.net)],
      })),
      {
        kind: 'total' as const,
        cells: [t('إجمالي الفترة', 'Period total'), money(summary.openingFirst), money(summary.incomePeriod), money(summary.obligationsPeriod), money(summary.netFinal)],
      },
    ],
  );

  // Income section
  sectionTitle(
    t('الدخل', 'Income'),
    `${summary.incomeItems.length} ${t('بند', 'items')} · ${t('الإجمالي', 'Total')} ${money(summary.incomePeriod)}`,
    300,
  );
  drawTable(
    [itemHeader, t('إجمالي الفترة', 'Period total'), t('متوسط شهري', 'Monthly average'), t('النسبة', 'Share')],
    [0.44, 0.24, 0.2, 0.12],
    [
      ...summary.incomeItems.map(item => ({
        cells: [item.label, money(item.total), money(item.average), `${item.share}%`],
      })),
      { kind: 'total' as const, tone: GREEN, cells: [t('إجمالي الدخل', 'Total income'), money(summary.incomePeriod), money(months.length ? summary.incomePeriod / months.length : 0), '100%'] },
    ],
  );

  // Obligations section
  sectionTitle(
    t('الالتزامات', 'Obligations'),
    `${summary.obligationItems.length} ${t('بند', 'items')} · ${t('الإجمالي', 'Total')} ${money(summary.obligationsPeriod)}`,
    300,
  );
  drawTable(
    [itemHeader, t('إجمالي الفترة', 'Period total'), t('متوسط شهري', 'Monthly average'), t('النسبة', 'Share')],
    [0.44, 0.24, 0.2, 0.12],
    [
      ...summary.obligationItems.map(item => ({
        cells: [item.label, money(item.total), money(item.average), `${item.share}%`],
      })),
      { kind: 'total' as const, tone: RED, cells: [t('إجمالي الالتزامات', 'Total obligations'), money(summary.obligationsPeriod), money(months.length ? summary.obligationsPeriod / months.length : 0), '100%'] },
    ],
  );

  // Final remaining card + note
  if (page.y + 220 > CONTENT_BOTTOM) page = newPage(`${currencyLabel} · ${t('تكملة', 'continued')}`);
  card(page, M, page.y, W - M * 2, 132, '#2D1624');
  text(page.ctx, `${t('صافي المتبقي نهاية الفترة', 'Remaining at period end')}: ${money(summary.netFinal)}`, W - M - 30, page.y + 44, 34, 800, '#FFFFFF', 'right', W - M * 2 - 60);
  text(
    page.ctx,
    `${t('دخل', 'Income')} ${money(summary.incomePeriod)} · ${t('التزامات', 'Obligations')} ${money(summary.obligationsPeriod)} · ${months.length} ${t('شهر', 'months')}`,
    W - M - 30, page.y + 92, 25, 700, '#DFC098', 'right', W - M * 2 - 60,
  );
  page.y += 132 + 18;
  text(page.ctx, note, W / 2, page.y + 16, 22, 600, MUTED, 'center', W - M * 2);

  pages.forEach((p, i) => {
    text(p.ctx, `${t('أعمالي · تفاصيل الميزانية', 'Aamaly · Budget Details')} · ${t('صفحة', 'Page')} ${i + 1} ${t('من', 'of')} ${pages.length}`, W / 2, H - 42, 22, 600, MUTED, 'center');
  });

  const pageImages = pages.map(p => p.canvas.toDataURL('image/jpeg', 0.92));
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  pageImages.forEach((image, i) => {
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(image, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  });
  return pdf.output('blob');
};

export const buildStyledSheetsExcelBlob = async (opts: {
  sheets: StyledExcelSheetSpec[];
  rtl: boolean;
}): Promise<Blob> => {
  const { sheets, rtl } = opts;
  const { default: ExcelJSRuntime } = await import('exceljs');
  const workbook = new ExcelJSRuntime.Workbook();
  workbook.creator = 'Aamaly';
  workbook.created = new Date();

  for (const spec of sheets) {
    const safeName = spec.name.replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Report';
    const colCount = Math.max(spec.headers.length, 2);
    const sheet = workbook.addWorksheet(safeName, {
      views: [{ rightToLeft: rtl, state: 'frozen', ySplit: 4 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    const lastColLetter = sheet.getColumn(colCount).letter;

    // Banner row 1
    sheet.mergeCells(`A1:${lastColLetter}1`);
    const titleCell = sheet.getCell('A1');
    titleCell.value = sanitizeExcelCellValue(spec.title);
    titleCell.font = { name: 'Cairo', size: 14, bold: true, color: { argb: PALETTE.white } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.plum } };
    titleCell.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1 };
    sheet.getRow(1).height = 32;

    // Subtitle row 2
    sheet.mergeCells(`A2:${lastColLetter}2`);
    const subCell = sheet.getCell('A2');
    subCell.value = sanitizeExcelCellValue(`AAMALY - YOUR LIFE IN BALANCE${spec.subtitle ? '  ·  ' + spec.subtitle : ''}`);
    subCell.font = { name: 'Cairo', size: 9.5, bold: true, color: { argb: PALETTE.bronzeAccent } };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.subtitleBg } };
    subCell.alignment = { vertical: 'middle', horizontal: rtl ? 'right' : 'left', indent: 1 };
    sheet.getRow(2).height = 21;

    sheet.getRow(3).height = 7;

    // Header row 4
    const headerRow = sheet.addRow(spec.headers.map(h => sanitizeExcelCellValue(h)));
    headerRow.height = 27;
    headerRow.eachCell((cell, colNumber) => {
      cell.font = { name: 'Cairo', size: 10.5, bold: true, color: { argb: PALETTE.plumText } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.headerBg } };
      cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? (rtl ? 'right' : 'left') : 'center', wrapText: true };
      cell.border = {
        top: { style: 'medium', color: { argb: PALETTE.borderDark } },
        bottom: { style: 'medium', color: { argb: PALETTE.borderDark } },
        left: { style: 'thin', color: { argb: PALETTE.border } },
        right: { style: 'thin', color: { argb: PALETTE.border } },
      };
    });

    // Data rows
    spec.rows.forEach((rawRow, idx) => {
      const row = sheet.addRow(rawRow.map(v => sanitizeExcelCellValue(v)));
      row.height = 23;
      const baseFill = idx % 2 === 0 ? PALETTE.rowOdd : PALETTE.rowEven;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const strVal = String(cell.value ?? '');
        const statusHit = spec.statusColIndex === colNumber - 1 ? statusStyleForText(strVal) : null;
        const isNum = typeof cell.value === 'number';
        const isNeg = isNum && (cell.value as number) < 0;

        cell.font = {
          name: 'Cairo',
          size: 10,
          bold: colNumber === 1 || Boolean(statusHit) || isNeg,
          color: { argb: statusHit ? statusHit.text : isNeg ? PALETTE.negative : PALETTE.bodyText },
        };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: statusHit ? statusHit.bg : baseFill } };
        cell.alignment = {
          vertical: 'middle',
          horizontal: statusHit || isNum ? 'center' : colNumber === 1 ? (rtl ? 'right' : 'left') : 'center',
          wrapText: true,
        };
        if (isNum) {
          cell.numFmt = Number.isInteger(cell.value) ? '#,##0;(#,##0);"0"' : '#,##0.000;(#,##0.000);"0"';
        }
        cell.border = thinBorder();
      });
    });

    // Optional Bronze Totals Footer Row
    if (spec.totalsRow) {
      const totalRow = sheet.addRow(spec.totalsRow.map(v => sanitizeExcelCellValue(v)));
      totalRow.height = 28;
      totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = { name: 'Cairo', size: 10.5, bold: true, color: { argb: PALETTE.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETTE.bronzeBg } };
        cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? (rtl ? 'right' : 'left') : 'center' };
        if (typeof cell.value === 'number') {
          cell.numFmt = '#,##0.000;(#,##0.000);"0"';
        }
        cell.border = thinBorder(PALETTE.bronzeBg);
      });
    }

    // Column widths
    for (let i = 0; i < colCount; i++) {
      const explicit = spec.colWidths?.[i];
      if (explicit) {
        sheet.getColumn(i + 1).width = explicit;
      } else {
        const headerLen = String(spec.headers[i] ?? '').length;
        const maxDataLen = spec.rows.reduce((max, r) => Math.max(max, String(r[i] ?? '').length), 0);
        sheet.getColumn(i + 1).width = Math.min(40, Math.max(12, Math.max(headerLen, maxDataLen) + 5));
      }
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

const renderHtmlPagesToPdfBlob = async (
  pages: string[],
  rtl: boolean,
  widthPx: number,
): Promise<Blob> => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const marginMm = 7;
  const pageWidth = pdf.internal.pageSize.getWidth() - marginMm * 2;
  const pageHeight = pdf.internal.pageSize.getHeight() - marginMm * 2;

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const element = document.createElement('div');
    element.dir = rtl ? 'rtl' : 'ltr';
    element.lang = rtl ? 'ar' : 'en';
    element.style.cssText = `position:fixed;left:-20000px;top:0;width:${widthPx}px;padding:24px;background:#FAF7F0;color:#21121B;font-family:'Cairo','Tajawal',Tahoma,Arial,sans-serif;box-sizing:border-box;`;
    element.innerHTML = pages[pageIndex];
    document.body.appendChild(element);
    try {
      const rawW = Math.max(1, element.scrollWidth || widthPx);
      const rawH = Math.max(1, element.scrollHeight || 1);
      // Render one page at a time at high resolution to avoid downscaling a
      // many-page mega-canvas on iPhones. 2x gives crisp text when zooming.
      const scale = Math.min(2, Math.sqrt(9_000_000 / (rawW * rawH)));
      const canvas = await html2canvas(element, {
        scale: Math.max(1.5, scale),
        backgroundColor: '#FAF7F0',
        logging: false,
        width: rawW,
        windowWidth: rawW,
      });
      if (pageIndex > 0) pdf.addPage('a4', 'portrait');
      pdf.setFillColor(250, 247, 240);
      pdf.rect(0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight(), 'F');
      const naturalHeight = (canvas.height * pageWidth) / canvas.width;
      const fit = Math.min(1, pageHeight / naturalHeight);
      const drawWidth = pageWidth * fit;
      const drawHeight = naturalHeight * fit;
      const x = marginMm + (pageWidth - drawWidth) / 2;
      const image = canvas.toDataURL('image/png');
      pdf.addImage(image, 'PNG', x, marginMm, drawWidth, drawHeight, undefined, 'FAST');
      pdf.setFontSize(8);
      pdf.setTextColor(120, 110, 100);
      pdf.text(`${pageIndex + 1} / ${pages.length}`, pdf.internal.pageSize.getWidth() / 2, pdf.internal.pageSize.getHeight() - 3, { align: 'center' });
      canvas.width = 1;
      canvas.height = 1;
    } finally {
      element.remove();
    }
  }
  return pdf.output('blob');
};

export const buildStyledTablePdfBlob = async (opts: {
  title: string;
  subtitle: string;
  summaryMetrics?: StyledPdfSummaryMetric[];
  headers: string[];
  rows: StyledPdfTableRow[];
  statusColIndex?: number;
  rtl: boolean;
}): Promise<Blob> => {
  const { title, subtitle, summaryMetrics, headers, rows, statusColIndex, rtl } = opts;

  const summaryHtml = summaryMetrics?.length
    ? `<div style="display:grid;grid-template-columns:repeat(${Math.min(4, summaryMetrics.length)},minmax(0,1fr));gap:10px;margin-bottom:16px">
        ${summaryMetrics.map(metric => {
          const valColor =
            metric.tone === 'green' ? '#16734F'
            : metric.tone === 'red' ? '#B63B32'
            : metric.tone === 'bronze' ? '#8C5E36'
            : '#21121B';
          return `<div style="padding:12px 14px;border-radius:14px;background:#FFFFFF;border:1px solid #E2D9CB">
            <div style="font-size:11px;font-weight:700;color:#6E5F66;margin-bottom:5px">${escapeHtml(metric.label)}</div>
            <div style="font-size:17px;font-weight:800;color:${valColor};direction:ltr;text-align:${rtl ? 'right' : 'left'}">${escapeHtml(metric.value)}</div>
          </div>`;
        }).join('')}
      </div>`
    : '';

  const headerHtml = (firstPage: boolean) => `
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:14px;padding:${firstPage ? '18px 20px' : '12px 16px'};border-radius:16px;background:linear-gradient(135deg,#4B2E3E 0%,#361E2C 52%,#261320 100%);color:#FFFFFF">
      <div>
        <div style="font-size:10px;font-weight:700;color:#DFC098;letter-spacing:0.1em;margin-bottom:4px">AAMALY - YOUR LIFE IN BALANCE</div>
        <h1 style="margin:0;font-size:${firstPage ? '24px' : '19px'};font-weight:900;color:#FFFFFF;line-height:1.25">${escapeHtml(title)}</h1>
        <div style="font-size:12px;color:rgba(244,236,240,0.84);margin-top:4px">${escapeHtml(subtitle)}</div>
      </div>
    </div>
    ${firstPage ? summaryHtml : ''}
  `;

  const renderRow = (row: StyledPdfTableRow, idx: number) => {
    if (row.kind === 'section') {
      return `<tr style="background:#E2DCD0"><td colspan="${headers.length}" style="padding:10px 14px;font-size:13px;font-weight:800;color:#21121B;border-top:1px solid #C8BFA9;border-bottom:1px solid #C8BFA9;text-align:start">${escapeHtml(row.cells[0] ?? '')}</td></tr>`;
    }
    if (row.kind === 'total') {
      return `<tr style="background:#80613B">${row.cells.map((cell, cIdx) => `<td style="padding:11px 12px;font-size:13px;font-weight:800;color:#FFFFFF;text-align:${cIdx === 0 ? 'start' : 'center'};border-inline-end:1px solid rgba(255,255,255,0.16)">${escapeHtml(cell)}</td>`).join('')}</tr>`;
    }
    const bg = idx % 2 === 0 ? '#F1EDE4' : '#EBE6DC';
    return `<tr style="background:${bg}">${row.cells.map((cell, cIdx) => {
      const text = String(cell ?? '');
      const badge = statusColIndex === cIdx ? statusStyleForText(text) : null;
      const inner = badge
        ? `<span style="display:inline-block;padding:4px 9px;border-radius:999px;background:${badge.htmlBg};color:${badge.htmlText};font-size:11.5px;font-weight:800;white-space:nowrap">${escapeHtml(text)}</span>`
        : escapeHtml(text);
      return `<td style="padding:9px 10px;font-size:12.5px;font-weight:${cIdx === 0 ? '700' : '600'};color:#2E1F28;text-align:${cIdx === 0 ? 'start' : 'center'};border-bottom:1px solid #DFD9CD;border-inline-end:1px solid rgba(206,198,184,0.45);vertical-align:middle">${inner}</td>`;
    }).join('')}</tr>`;
  };

  const tableHead = `<thead><tr style="background:#E7E2D8">${headers.map((header, idx) => `<th style="padding:11px 9px;font-size:12.5px;font-weight:800;color:#21121B;text-align:${idx === 0 ? 'start' : 'center'};border-bottom:1px solid #D4CCBE;border-inline-end:1px solid rgba(206,198,184,0.45)">${escapeHtml(header)}</th>`).join('')}</tr></thead>`;
  const chunks: StyledPdfTableRow[][] = [];
  const rowsPerPage = 17;
  for (let i = 0; i < rows.length; i += rowsPerPage) chunks.push(rows.slice(i, i + rowsPerPage));
  if (!chunks.length) chunks.push([]);

  const pages = chunks.map((chunk, pageIndex) => `
    ${headerHtml(pageIndex === 0)}
    <div style="padding:7px;border-radius:16px;background:#FFFFFF;border:1px solid #E4DCCE">
      <div style="border-radius:12px;overflow:hidden;border:1px solid #DCD5C9">
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-variant-numeric:tabular-nums">
          ${tableHead}
          <tbody>${chunk.map((row, idx) => renderRow(row, idx + pageIndex * rowsPerPage)).join('')}</tbody>
        </table>
      </div>
    </div>
  `);
  return renderHtmlPagesToPdfBlob(pages, rtl, 1220);
};

export type HouseholdReportItemInput = {
  name: string;
  categoryId: string;
  categoryLabel: string;
  merchant?: string;
  quantity: number;
  date?: string;
  amountText: string;
  /** Amount converted to the report currency, used for every total. */
  amountValue: number;
  paidValue: number;
  statusLabel: string;
  paid: boolean;
};

export type HouseholdReportGroup = {
  categoryId: string;
  categoryLabel: string;
  items: HouseholdReportItemInput[];
  count: number;
  total: number;
  paid: number;
  remaining: number;
};

/** Groups report items by expense category, biggest category first. */
export const groupHouseholdReportItems = (
  items: HouseholdReportItemInput[],
): HouseholdReportGroup[] => {
  const map = new Map<string, HouseholdReportGroup>();
  for (const item of items) {
    const group = map.get(item.categoryId) ?? {
      categoryId: item.categoryId,
      categoryLabel: item.categoryLabel,
      items: [],
      count: 0,
      total: 0,
      paid: 0,
      remaining: 0,
    };
    group.items.push(item);
    group.count += 1;
    group.total += Number(item.amountValue) || 0;
    group.paid += Number(item.paidValue) || 0;
    map.set(item.categoryId, group);
  }
  const groups = [...map.values()];
  for (const group of groups) {
    group.items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    group.remaining = Math.max(0, group.total - group.paid);
  }
  return groups.sort((a, b) => b.total - a.total || a.categoryLabel.localeCompare(b.categoryLabel, 'ar'));
};

const HOUSEHOLD_CATEGORY_COLORS = [
  '#8C6839', '#16734F', '#2563EB', '#B63B32', '#7C3AED',
  '#0E7490', '#C2410C', '#4D7C0F', '#A21CAF', '#475569',
];

/**
 * Household & car report drawn page by page like the Shoghly report:
 * KPI cards, a category summary with bars, then one section table per
 * expense category with its own subtotal, flowing across A4 pages.
 * Returns the PDF plus page images so the in-app preview can show the
 * pages full-width (never a clipped iframe) when native Quick Look
 * is unavailable in the installed IPA.
 */
export const buildHouseholdExpensesReportPdf = async (opts: {
  title: string;
  subtitle: string;
  summaryMetrics: StyledPdfSummaryMetric[];
  items: HouseholdReportItemInput[];
  currency: string;
  formatAmount: (value: number) => string;
  rtl: boolean;
}): Promise<{ blob: Blob; pageImages: string[] }> => {
  const { title, subtitle, summaryMetrics, items, currency, formatAmount, rtl } = opts;
  const t = (ar: string, en: string) => (rtl ? ar : en);
  const groups = groupHouseholdReportItems(items);
  const grandTotal = groups.reduce((sum, g) => sum + g.total, 0);
  const grandPaid = groups.reduce((sum, g) => sum + g.paid, 0);
  const money = (value: number) => `${formatAmount(value)} ${currency}`;
  const pctOf = (value: number) => (grandTotal > 0 ? Math.round((value / grandTotal) * 100) : 0);

  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('600 28px Cairo'),
        document.fonts.load('700 28px Cairo'),
        document.fonts.load('800 40px Cairo'),
      ]),
      new Promise(resolve => setTimeout(resolve, 2500)),
    ]);
  } catch { /* system font fallback */ }

  const W = 1240;
  const H = 1754;
  const M = 64;
  const INK = '#21121B';
  const MUTED = '#767C8A';
  const BRONZE = '#8C6839';
  const GREEN = '#16734F';
  const RED = '#B63B32';
  const CONTENT_BOTTOM = H - 92;

  interface PageCtx { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number }
  const pages: PageCtx[] = [];

  const rr = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  };
  const truncate = (ctx: CanvasRenderingContext2D, value: string, maxWidth: number): string => {
    if (ctx.measureText(value).width <= maxWidth) return value;
    let out = value;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    return `${out}…`;
  };
  const text = (
    ctx: CanvasRenderingContext2D, value: string, x: number, y: number,
    size = 28, weight = 600, color = INK, align: CanvasTextAlign = 'right', maxWidth?: number,
  ) => {
    ctx.save();
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = `${weight} ${size}px Cairo, Tahoma, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(maxWidth ? truncate(ctx, value, maxWidth) : value, x, y);
    ctx.restore();
  };
  const wrapLines = (ctx: CanvasRenderingContext2D, value: string, maxWidth: number, size: number, weight: number): string[] => {
    ctx.save();
    ctx.font = `${weight} ${size}px Cairo, Tahoma, sans-serif`;
    const lines: string[] = [];
    for (const para of String(value ?? '').split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); continue; }
      let line = words[0];
      for (const word of words.slice(1)) {
        if (ctx.measureText(`${line} ${word}`).width <= maxWidth) line = `${line} ${word}`;
        else { lines.push(line); line = word; }
      }
      lines.push(line);
    }
    ctx.restore();
    return lines;
  };

  const newPage = (pageTitle: string, pageSubtitle: string): PageCtx => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('PDF canvas unavailable');
    ctx.fillStyle = '#F7F3F0';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = BRONZE;
    ctx.fillRect(0, 0, W, 14);
    text(ctx, t('أعمالي', 'AAMALY'), W - M, 72, 40, 800, INK);
    text(ctx, new Intl.DateTimeFormat(rtl ? 'ar-EG' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), M, 72, 24, 700, MUTED, 'left');
    text(ctx, pageTitle, W - M, 148, 46, 800, INK, 'right', W - M * 2);
    text(ctx, pageSubtitle, W - M, 196, 25, 600, MUTED, 'right', W - M * 2);
    const page: PageCtx = { canvas, ctx, y: 238 };
    pages.push(page);
    return page;
  };
  const card = (page: PageCtx, x: number, y: number, w: number, h: number, fill = '#FFFFFF') => {
    page.ctx.save();
    page.ctx.shadowColor = 'rgba(33,18,27,0.08)';
    page.ctx.shadowBlur = 24;
    page.ctx.shadowOffsetY = 8;
    rr(page.ctx, x, y, w, h, 28);
    page.ctx.fillStyle = fill;
    page.ctx.fill();
    page.ctx.restore();
  };
  const sectionTitle = (page: PageCtx, heading: string, sub: string): PageCtx => {
    let current = page;
    if (current.y + 240 > CONTENT_BOTTOM) current = newPage(title, `${subtitle} · ${t('تكملة', 'continued')}`);
    current.y += 10;
    text(current.ctx, heading, W - M, current.y + 20, 34, 800, INK, 'right', W - M * 2);
    text(current.ctx, sub, W - M, current.y + 58, 23, 600, MUTED, 'right', W - M * 2);
    current.y += 84;
    return current;
  };

  let page = newPage(
    title,
    `${subtitle} · ${items.length} ${t('بند', 'items')} · ${groups.length} ${t('تصنيف', 'categories')} · ${t('الإجمالي', 'Total')} ${money(grandTotal)}`,
  );

  // KPI cards
  if (summaryMetrics.length) {
    const gap = 18;
    const cols = Math.min(4, summaryMetrics.length);
    const kw = (W - M * 2 - gap * (cols - 1)) / cols;
    summaryMetrics.slice(0, 4).forEach((metric, i) => {
      const x = W - M - kw - i * (kw + gap);
      card(page, x, page.y, kw, 132);
      const color = metric.tone === 'green' ? GREEN : metric.tone === 'red' ? RED : metric.tone === 'bronze' ? BRONZE : INK;
      text(page.ctx, metric.value, x + kw / 2, page.y + 48, 32, 800, color, 'center', kw - 20);
      const labelLines = wrapLines(page.ctx, metric.label, kw - 24, 22, 700);
      labelLines.slice(0, 2).forEach((line, li) => {
        text(page.ctx, line, x + kw / 2, page.y + 92 + li * 26, 22, 700, MUTED, 'center');
      });
    });
    page.y += 132 + 26;
  }

  // Category summary with bars
  page = sectionTitle(
    page,
    t('ملخص التصنيفات', 'Category summary'),
    t('كل تصنيف: عدد بنوده وإجماليه ونسبته من مصروف الشهر', 'Each category: item count, total and share of the month'),
  );
  if (!groups.length) {
    card(page, M, page.y, W - M * 2, 76);
    text(page.ctx, t('مفيش مصاريف مسجلة في الشهر ده', 'No expenses logged this month'), W / 2, page.y + 38, 26, 700, MUTED, 'center');
    page.y += 76 + 16;
  }
  const maxGroupTotal = Math.max(1, ...groups.map(g => g.total));
  groups.forEach((group, gi) => {
    if (page.y + 64 > CONTENT_BOTTOM) page = newPage(title, `${subtitle} · ${t('تكملة', 'continued')}`);
    const color = HOUSEHOLD_CATEGORY_COLORS[gi % HOUSEHOLD_CATEGORY_COLORS.length];
    const labelW = 330;
    const trackX = M + 190;
    const trackW = W - M * 2 - labelW - 214;
    text(page.ctx, group.categoryLabel, W - M, page.y + 20, 26, 800, INK, 'right', labelW - 14);
    text(page.ctx, `${group.count} ${t('بند', 'items')} · ${pctOf(group.total)}%`, W - M, page.y + 50, 21, 600, MUTED, 'right', labelW - 14);
    rr(page.ctx, trackX, page.y + 14, trackW, 28, 14);
    page.ctx.fillStyle = '#EFE7DA';
    page.ctx.fill();
    const fillW = Math.max(group.total > 0 ? 28 : 0, (group.total / maxGroupTotal) * trackW);
    if (fillW) {
      rr(page.ctx, trackX + trackW - fillW, page.y + 14, fillW, 28, 14);
      page.ctx.fillStyle = color;
      page.ctx.fill();
    }
    text(page.ctx, money(group.total), M, page.y + 28, 25, 800, INK, 'left', 180);
    page.y += 72;
  });
  page.y += 10;

  // One table section per category
  const headers = [
    t('البند', 'Item'), t('المتجر / الجهة', 'Merchant'), t('الكمية', 'Qty'),
    t('التاريخ', 'Date'), t('المبلغ', 'Amount'), t('الحالة', 'Status'),
  ];
  const widths = [0.31, 0.17, 0.08, 0.14, 0.17, 0.13];
  const lineH = 27;

  const drawGroupTable = (group: HouseholdReportGroup, color: string) => {
    page = sectionTitle(
      page,
      group.categoryLabel,
      `${group.count} ${t('بند', 'items')} · ${t('الإجمالي', 'Total')} ${money(group.total)} · ${pctOf(group.total)}% ${t('من الشهر', 'of the month')} · ${t('مدفوع', 'Paid')} ${money(group.paid)}`,
    );
    const headerLines = headers.map((header, i) => wrapLines(page.ctx, header, widths[i] * (W - M * 2) - 20, 21, 800));
    const headerH = Math.max(...headerLines.map(l => l.length)) * lineH + 16;
    const drawHeader = () => {
      rr(page.ctx, M, page.y, W - M * 2, headerH, 18);
      page.ctx.fillStyle = '#1C1E24';
      page.ctx.fill();
      let x = W - M;
      headerLines.forEach((lines, i) => {
        const w = widths[i] * (W - M * 2);
        lines.forEach((line, li) => text(page.ctx, line, x - 10, page.y + 8 + lineH / 2 + li * lineH, 21, 800, '#FFFFFF', 'right', w - 16));
        x -= w;
      });
      page.y += headerH + 8;
    };
    drawHeader();

    const drawRow = (cells: string[], rowIndex: number, kind: 'item' | 'total', paidFlags?: boolean) => {
      const lines = cells.map((cell, i) => wrapLines(
        page.ctx, cell, widths[i] * (W - M * 2) - 20, i === 0 ? 24 : 21, kind === 'total' || i === 0 ? 800 : 600,
      ));
      const rowH = Math.max(...lines.map(l => l.length)) * lineH + 18;
      if (page.y + rowH > CONTENT_BOTTOM) {
        page = newPage(title, `${subtitle} · ${group.categoryLabel} · ${t('تكملة', 'continued')}`);
        drawHeader();
      }
      rr(page.ctx, M, page.y, W - M * 2, rowH - 6, 14);
      page.ctx.fillStyle = kind === 'total' ? color : rowIndex % 2 ? '#FBF8F5' : '#FFFFFF';
      page.ctx.fill();
      let x = W - M;
      lines.forEach((cellLines, i) => {
        const w = widths[i] * (W - M * 2);
        const cellColor = kind === 'total'
          ? '#FFFFFF'
          : i === 5
            ? (paidFlags ? GREEN : '#7A572E')
            : INK;
        cellLines.forEach((line, li) => {
          text(
            page.ctx, line, x - 10, page.y + 9 + lineH / 2 + li * lineH,
            i === 0 ? 24 : 21, kind === 'total' || i === 0 || i === 5 ? 800 : 600,
            cellColor, 'right', w - 16,
          );
        });
        x -= w;
      });
      page.y += rowH;
    };

    group.items.forEach((item, idx) => {
      drawRow([
        item.name,
        item.merchant || '—',
        String(item.quantity || 1),
        item.date || '—',
        item.amountText,
        item.statusLabel,
      ], idx, 'item', item.paid);
    });
    drawRow([
      `${t('إجمالي', 'Total')} ${group.categoryLabel}`,
      `${group.count} ${t('بند', 'items')}`,
      '—',
      '—',
      money(group.total),
      group.remaining > 0 ? `${t('متبقي', 'Left')} ${money(group.remaining)}` : t('مدفوع كله', 'All paid'),
    ], 0, 'total');
    page.y += 14;
  };
  groups.forEach((group, gi) => drawGroupTable(group, HOUSEHOLD_CATEGORY_COLORS[gi % HOUSEHOLD_CATEGORY_COLORS.length]));

  // Grand total card
  if (page.y + 150 > CONTENT_BOTTOM) page = newPage(title, `${subtitle} · ${t('تكملة', 'continued')}`);
  card(page, M, page.y, W - M * 2, 132, '#2D1624');
  text(page.ctx, `${t('إجمالي الشهر', 'Monthly total')}: ${money(grandTotal)}`, W - M - 30, page.y + 44, 34, 800, '#FFFFFF', 'right', W - M * 2 - 60);
  text(
    page.ctx,
    `${t('مدفوع', 'Paid')} ${money(grandPaid)} · ${t('متبقي / متوقع', 'Remaining / planned')} ${money(Math.max(0, grandTotal - grandPaid))} · ${items.length} ${t('بند في', 'items in')} ${groups.length} ${t('تصنيف', 'categories')}`,
    W - M - 30, page.y + 92, 25, 700, '#DFC098', 'right', W - M * 2 - 60,
  );
  page.y += 132 + 16;

  pages.forEach((p, i) => {
    text(p.ctx, `${t('أعمالي · تقرير مصاريف البيت والسيارة', 'Aamaly · Household & Car Expenses')} · ${t('صفحة', 'Page')} ${i + 1} ${t('من', 'of')} ${pages.length}`, W / 2, H - 42, 22, 600, MUTED, 'center');
  });

  const pageImages = pages.map(p => p.canvas.toDataURL('image/jpeg', 0.92));
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  pageImages.forEach((image, i) => {
    if (i > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(image, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  });
  return { blob: pdf.output('blob'), pageImages };
};

export type LeaveEntitlementRowInput = {
  label: string;
  fromDate?: string;
  toDate?: string;
  daysLabel?: string;
  amountKwd?: number | null;
  highlight?: boolean;
};

export type LeaveDeductionRowInput = {
  label: string;
  note?: string;
  amountKwd?: number | null;
};

export type LeaveEntitlementFormOptions = {
  brandLabel?: string;
  formTitle?: string;
  departmentSubtitle?: string;
  headerDepartment: string;
  issueDate: string;
  employeeName: string;
  jobTitle: string;
  departmentSection: string;
  serviceStartDate?: string;
  serviceEndDate?: string;
  monthlyWage: number;
  basicSalary: number;
  housingAllowance?: number | null;
  transportAllowance?: number | null;
  otherAllowances?: number | null;
  reasonLine: string;
  notesLines: string[];
  entitlementRows: LeaveEntitlementRowInput[];
  deductionRows?: LeaveDeductionRowInput[];
  rtl?: boolean;
};

/**
 * Splits a KWD monetary value into integer dinars and 3-digit fils using
 * exact integer millesimal rounding to prevent floating-point drift.
 */
export const splitKwdDinarFils = (amount: number): { dinar: string; fils: string; totalFils: number } => {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { dinar: '0', fils: '000', totalFils: 0 };
  }
  const totalFils = Math.round(amount * 1000);
  const dinar = Math.floor(totalFils / 1000);
  const fils = totalFils % 1000;
  return {
    dinar: dinar.toLocaleString('en-US'),
    fils: String(fils).padStart(3, '0'),
    totalFils,
  };
};

const formatDateSlashParts = (isoDate?: string): { d: string; m: string; y: string } => {
  const clean = String(isoDate || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { d: '', m: '', y: '' };
  return { d: match[3], m: match[2], y: match[1] };
};

const formatDateCompact = (isoDate?: string): string => {
  const clean = String(isoDate || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return clean;
  return `${match[3]}/${match[2]}/${match[1]}`;
};

const formatKwdInline = (value: number | null | undefined): string => {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return '';
  return `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value)} د.ك`;
};

const renderDateSlotsHtml = (isoDate?: string): string => {
  const { d, m, y } = formatDateSlashParts(isoDate);
  return `<span style="display:inline-flex;align-items:flex-end;gap:4px;direction:ltr;font-variant-numeric:tabular-nums">
    <span style="display:inline-block;min-width:34px;text-align:center;border-bottom:1.5px solid #2A221B;padding:0 3px 1px;font-size:14px;font-weight:700;color:#17120E;line-height:1.25">${escapeHtml(d) || '&nbsp;'}</span>
    <span style="font-size:15px;font-weight:800;color:#2A221B">/</span>
    <span style="display:inline-block;min-width:34px;text-align:center;border-bottom:1.5px solid #2A221B;padding:0 3px 1px;font-size:14px;font-weight:700;color:#17120E;line-height:1.25">${escapeHtml(m) || '&nbsp;'}</span>
    <span style="font-size:15px;font-weight:800;color:#2A221B">/</span>
    <span style="display:inline-block;min-width:48px;text-align:center;border-bottom:1.5px solid #2A221B;padding:0 3px 1px;font-size:14px;font-weight:700;color:#17120E;line-height:1.25">${escapeHtml(y) || '&nbsp;'}</span>
  </span>`;
};

/**
 * Builds the printable Arabic HR Entitlement Form ("استمارة استحقاق") HTML
 * matching the warm ivory/sand/bronze Kuwaiti HR layout with split Fils & Dinar columns.
 */
export const buildLeaveEntitlementFormHtml = (opts: LeaveEntitlementFormOptions): string => {
  const brandLabel = opts.brandLabel || 'أعمالي | AAMALY';
  const formTitle = opts.formTitle || 'استمارة استحقاق';
  const departmentSubtitle = opts.departmentSubtitle || 'شؤون الأفراد';

  const defaultDeductions: LeaveDeductionRowInput[] = opts.deductionRows?.length
    ? opts.deductionRows
    : [
        { label: 'سلفيات', note: '', amountKwd: null },
        { label: 'جزاءات', note: '', amountKwd: null },
        { label: 'سكن', note: '', amountKwd: null },
        { label: 'استقطاعات أخرى', note: '', amountKwd: null },
      ];

  const totalEntitlementFils = opts.entitlementRows.reduce((sum, row) => {
    if (typeof row.amountKwd === 'number' && Number.isFinite(row.amountKwd) && row.amountKwd > 0) {
      return sum + Math.round(row.amountKwd * 1000);
    }
    return sum;
  }, 0);

  const totalDeductionFils = defaultDeductions.reduce((sum, row) => {
    if (typeof row.amountKwd === 'number' && Number.isFinite(row.amountKwd) && row.amountKwd > 0) {
      return sum + Math.round(row.amountKwd * 1000);
    }
    return sum;
  }, 0);

  const netFils = Math.max(0, totalEntitlementFils - totalDeductionFils);
  const entTotalParts = splitKwdDinarFils(totalEntitlementFils / 1000);
  const dedTotalParts = splitKwdDinarFils(totalDeductionFils / 1000);
  const netFormatted = `${Math.floor(netFils / 1000).toLocaleString('en-US')}.${String(netFils % 1000).padStart(3, '0')}`;

  const renderUnderlinedField = (label: string, valueHtml: string, isRawHtml = false) => `
    <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:8px">
      <span style="font-size:15px;font-weight:800;color:#17120E;white-space:nowrap">${escapeHtml(label)}</span>
      <span style="flex:1;min-height:22px;border-bottom:1.5px solid #2A221B;padding:0 6px 2px;font-size:14px;font-weight:700;color:#17120E;text-align:center">${isRawHtml ? valueHtml : (escapeHtml(valueHtml) || '&nbsp;')}</span>
    </div>
  `;

  const entitlementRowsHtml = opts.entitlementRows.map((row, idx) => {
    const hasAmount = typeof row.amountKwd === 'number' && Number.isFinite(row.amountKwd) && row.amountKwd > 0;
    const split = hasAmount ? splitKwdDinarFils(row.amountKwd as number) : null;
    const fromTxt = formatDateCompact(row.fromDate);
    const toTxt = formatDateCompact(row.toDate);
    const rowBg = row.highlight ? '#EFE4CF' : '#F6F1E6';
    const connectorLabel = idx === 0 && !fromTxt && !toTxt ? 'من' : 'إلى';

    return `<tr style="background:${rowBg}">
      <td style="padding:7px 12px;font-size:14.5px;font-weight:800;color:#17120E;text-align:right;border-top:1px solid #B5A081;border-left:1px solid #B5A081;white-space:nowrap">${escapeHtml(row.label)}</td>
      <td style="padding:7px 8px;text-align:center;border-top:1px solid #B5A081;border-left:1px solid #B5A081">
        <div style="min-height:19px;border-bottom:1.25px solid #3A2F24;padding:0 4px 1px;font-size:13px;font-weight:700;color:#17120E;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(fromTxt) || '&nbsp;'}</div>
      </td>
      <td style="padding:7px 4px;font-size:13px;font-weight:800;color:#17120E;text-align:center;border-top:1px solid #B5A081;border-left:1px solid #B5A081;width:34px">${connectorLabel}</td>
      <td style="padding:7px 8px;text-align:center;border-top:1px solid #B5A081;border-left:1px solid #B5A081">
        <div style="min-height:19px;border-bottom:1.25px solid #3A2F24;padding:0 4px 1px;font-size:13px;font-weight:700;color:#17120E;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(toTxt) || '&nbsp;'}</div>
      </td>
      <td style="padding:7px 8px;font-size:13.5px;font-weight:700;color:#17120E;text-align:center;border-top:1px solid #B5A081;border-left:1px solid #B5A081;font-variant-numeric:tabular-nums">${escapeHtml(row.daysLabel || '')}</td>
      <td style="padding:7px 6px;font-size:14px;font-weight:800;color:#17120E;text-align:center;border-top:1px solid #B5A081;border-left:1px solid #B5A081;direction:ltr;font-variant-numeric:tabular-nums">${split ? escapeHtml(split.fils) : ''}</td>
      <td style="padding:7px 6px;font-size:14px;font-weight:800;color:#17120E;text-align:center;border-top:1px solid #B5A081;direction:ltr;font-variant-numeric:tabular-nums">${split ? escapeHtml(split.dinar) : ''}</td>
    </tr>`;
  }).join('');

  const deductionRowsHtml = defaultDeductions.map((row, idx) => {
    const hasAmount = typeof row.amountKwd === 'number' && Number.isFinite(row.amountKwd) && row.amountKwd > 0;
    const split = hasAmount ? splitKwdDinarFils(row.amountKwd as number) : null;
    const showLine = idx === 0 || idx === defaultDeductions.length - 1 || Boolean(row.note);
    return `<tr style="background:#F6F1E6">
      <td style="padding:7px 12px;border-top:1px solid #B5A081;border-left:1px solid #B5A081">
        <div style="display:flex;align-items:baseline;gap:12px">
          <span style="font-size:14.5px;font-weight:800;color:#17120E;white-space:nowrap">${escapeHtml(row.label)}</span>
          ${showLine ? `<span style="flex:1;min-height:18px;border-bottom:1.25px solid #3A2F24;padding:0 6px 1px;font-size:13px;font-weight:600;color:#2E241C">${escapeHtml(row.note || '') || '&nbsp;'}</span>` : ''}
        </div>
      </td>
      <td style="padding:7px 6px;font-size:14px;font-weight:800;color:#17120E;text-align:center;border-top:1px solid #B5A081;border-left:1px solid #B5A081;direction:ltr;font-variant-numeric:tabular-nums">${split ? escapeHtml(split.fils) : ''}</td>
      <td style="padding:7px 6px;font-size:14px;font-weight:800;color:#17120E;text-align:center;border-top:1px solid #B5A081;direction:ltr;font-variant-numeric:tabular-nums">${split ? escapeHtml(split.dinar) : ''}</td>
    </tr>`;
  }).join('');

  const cleanedNotes = opts.notesLines.map(line => line.trim()).filter(Boolean);
  const noteLinesHtml = (cleanedNotes.length ? cleanedNotes : ['']).map((line, idx) => `
    <div style="display:flex;align-items:baseline;gap:10px;${idx > 0 ? 'margin-top:6px;' : ''}">
      ${idx === 0 ? '<span style="font-size:15px;font-weight:800;color:#17120E;white-space:nowrap">ملاحظات:</span>' : ''}
      <div style="flex:1;min-height:22px;border-bottom:1.35px solid #3A2F24;padding:0 6px 2px;font-size:13px;font-weight:700;color:#1F1711;line-height:1.45">${escapeHtml(line) || '&nbsp;'}</div>
    </div>
  `).join('');

  return `
    <div style="color:#17120E;font-family:'Cairo','Tajawal',Tahoma,Arial,sans-serif">
      <!-- Header -->
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:24px;margin-bottom:16px">
        <div style="text-align:right">
          <div style="font-size:15px;font-weight:700;color:#7D6A52;letter-spacing:0.03em;margin-bottom:2px">${escapeHtml(brandLabel)}</div>
          <h1 style="margin:0;font-size:33px;font-weight:900;color:#17120E;line-height:1.15">${escapeHtml(formTitle)}</h1>
          <div style="font-size:19px;font-weight:800;color:#17120E;margin-top:2px">${escapeHtml(departmentSubtitle)}</div>
        </div>
        <div style="min-width:240px;padding-top:16px">
          <div style="display:flex;align-items:baseline;gap:8px;margin-bottom:8px">
            <span style="font-size:15px;font-weight:800;color:#17120E;white-space:nowrap">الإدارة:</span>
            <span style="flex:1;min-height:22px;border-bottom:1.5px solid #2A221B;padding:0 6px 2px;font-size:14px;font-weight:700;color:#17120E;text-align:center">${escapeHtml(opts.headerDepartment) || '&nbsp;'}</span>
          </div>
          <div style="display:flex;align-items:baseline;gap:8px">
            <span style="font-size:15px;font-weight:800;color:#17120E;white-space:nowrap">التاريخ:</span>
            <span style="flex:1;text-align:center">${renderDateSlotsHtml(opts.issueDate)}</span>
          </div>
        </div>
      </div>

      <!-- Employee & Monthly Wage Card -->
      <div style="background:#F3EFE6;border:1.5px solid #FFFFFF;border-radius:14px;box-shadow:0 4px 14px rgba(84,66,44,0.13);padding:14px 20px 8px;margin-bottom:14px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:28px">
          <div>
            ${renderUnderlinedField('الاسم:', opts.employeeName)}
            ${renderUnderlinedField('المهنة:', opts.jobTitle)}
            ${renderUnderlinedField('الإدارة / القسم:', opts.departmentSection)}
            <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:8px">
              <span style="font-size:15px;font-weight:800;color:#17120E;white-space:nowrap">بدء الخدمة:</span>
              <span style="flex:1;text-align:center">${renderDateSlotsHtml(opts.serviceStartDate)}</span>
            </div>
            <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:6px">
              <span style="font-size:15px;font-weight:800;color:#17120E;white-space:nowrap">نهاية الخدمة:</span>
              <span style="flex:1;text-align:center">${renderDateSlotsHtml(opts.serviceEndDate)}</span>
            </div>
          </div>
          <div>
            ${renderUnderlinedField('الأجر الشهري:', formatKwdInline(opts.monthlyWage))}
            ${renderUnderlinedField('راتب أساسي:', formatKwdInline(opts.basicSalary))}
            ${renderUnderlinedField('سكن:', formatKwdInline(opts.housingAllowance))}
            ${renderUnderlinedField('انتقال:', formatKwdInline(opts.transportAllowance))}
            ${renderUnderlinedField('أخرى:', formatKwdInline(opts.otherAllowances))}
          </div>
        </div>
      </div>

      <!-- Reason / Details & Notes Box -->
      <div style="background:#DFCEB2;border:1px solid #9D8665;border-radius:10px;overflow:hidden;margin-bottom:14px">
        <div style="padding:9px 16px 11px;border-bottom:1px solid #9D8665">
          <div style="font-size:15px;font-weight:800;color:#17120E;margin-bottom:4px">بسبب / التفاصيل:</div>
          <div style="min-height:22px;border-bottom:1.35px solid #3A2F24;padding:0 6px 3px;font-size:13.5px;font-weight:700;color:#1F1711;line-height:1.45">${escapeHtml(opts.reasonLine) || '&nbsp;'}</div>
        </div>
        <div style="padding:9px 16px 12px">
          ${noteLinesHtml}
        </div>
      </div>

      <!-- Section 1: Entitlements Breakdown -->
      <div style="font-size:20px;font-weight:900;color:#17120E;margin:0 2px 7px;text-align:right">الاستحقاقات بالتفصيل</div>
      <div style="border-radius:12px;border:1px solid #9D8665;overflow:hidden;margin-bottom:14px;background:#F6F1E6">
        <table style="width:100%;border-collapse:collapse;table-layout:fixed">
          <thead>
            <tr style="background:#DFCEB2">
              <th style="width:24%;padding:9px 12px;font-size:15px;font-weight:900;color:#17120E;text-align:right;border-left:1px solid #B5A081">البيان</th>
              <th colspan="2" style="width:22%;padding:9px 8px;font-size:15px;font-weight:900;color:#17120E;text-align:center">من</th>
              <th style="width:18%;padding:9px 8px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-left:1px solid #B5A081">إلى</th>
              <th style="width:16%;padding:9px 8px;font-size:14.5px;font-weight:900;color:#17120E;text-align:center;border-left:1px solid #B5A081">العدد / الأيام</th>
              <th style="width:9.5%;padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-left:1px solid #B5A081">فلس</th>
              <th style="width:10.5%;padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center">دينار</th>
            </tr>
          </thead>
          <tbody>
            ${entitlementRowsHtml}
            <tr style="background:#DFCEB2">
              <td colspan="5" style="padding:9px 14px;font-size:15.5px;font-weight:900;color:#17120E;text-align:right;border-top:1px solid #9D8665;border-left:1px solid #B5A081">إجمالي الاستحقاق</td>
              <td style="padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-top:1px solid #9D8665;border-left:1px solid #B5A081;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(entTotalParts.fils)}</td>
              <td style="padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-top:1px solid #9D8665;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(entTotalParts.dinar)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Section 2: Deductions & Advances -->
      <div style="font-size:20px;font-weight:900;color:#17120E;margin:0 2px 7px;text-align:right">الاستقطاعات والسلفيات</div>
      <div style="border-radius:12px;border:1px solid #9D8665;overflow:hidden;margin-bottom:14px;background:#F6F1E6">
        <table style="width:100%;border-collapse:collapse;table-layout:fixed">
          <thead>
            <tr style="background:#DFCEB2">
              <th style="width:80%;padding:9px 12px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-left:1px solid #B5A081">البيان</th>
              <th style="width:9.5%;padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-left:1px solid #B5A081">فلس</th>
              <th style="width:10.5%;padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center">دينار</th>
            </tr>
          </thead>
          <tbody>
            ${deductionRowsHtml}
            <tr style="background:#DFCEB2">
              <td style="padding:9px 14px;font-size:15.5px;font-weight:900;color:#17120E;text-align:right;border-top:1px solid #9D8665;border-left:1px solid #B5A081">إجمالي الاستقطاعات</td>
              <td style="padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-top:1px solid #9D8665;border-left:1px solid #B5A081;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(dedTotalParts.fils)}</td>
              <td style="padding:9px 6px;font-size:15px;font-weight:900;color:#17120E;text-align:center;border-top:1px solid #9D8665;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(dedTotalParts.dinar)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Bottom Net Payable Banner -->
      <div style="background:#A2845A;color:#FFFFFF;border-radius:10px;padding:12px 20px;text-align:center;font-size:19px;font-weight:900;display:flex;align-items:baseline;justify-content:center;gap:10px;flex-wrap:wrap">
        <span>الصافي المستحق صرفه (فقط د.ك</span>
        <span style="display:inline-block;min-width:190px;border-bottom:2px solid rgba(255,255,255,0.88);padding:0 12px 2px;font-size:20px;font-weight:900;letter-spacing:0.03em;direction:ltr;font-variant-numeric:tabular-nums">${escapeHtml(netFormatted)}</span>
        <span>لا غير)</span>
      </div>
    </div>
  `;
};

export const buildLeaveEntitlementFormPdfBlob = async (opts: LeaveEntitlementFormOptions): Promise<Blob> => {
  const html = buildLeaveEntitlementFormHtml(opts);
  return renderHtmlToPdfBlob(html, opts.rtl ?? true, 860, {
    orientation: 'portrait',
    backgroundColor: '#FAF5EC',
    paddingPx: 26,
    marginMm: 4,
    fitSinglePage: true,
  });
};

export const shareOrDownloadBlob = async (
  blob: Blob,
  filename: string,
  _title?: string,
  _pageImages?: string[],
): Promise<void> => {
  const inferredMime =
    blob.type ||
    (filename.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : filename.toLowerCase().endsWith('.xlsx')
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/octet-stream');
  const typedBlob = blob.type ? blob : new Blob([blob], { type: inferredMime });

  if (Capacitor.isNativePlatform() && inferredMime === 'application/pdf') {
    // Exactly like Shoghly: save the PDF file itself in Documents, then open
    // that file with the native iOS viewer (FileOpener / Quick Look).
    // No in-app preview. If the native plugin is not in the installed IPA
    // yet, this rejects and the caller shows its error notice instead of
    // silently opening an internal preview.
    const [{ Filesystem, Directory }, { FileOpener }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capawesome-team/capacitor-file-opener'),
    ]);
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error('Unable to read PDF'));
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        if (comma < 0) reject(new Error('Invalid PDF data'));
        else resolve(result.slice(comma + 1));
      };
      reader.readAsDataURL(typedBlob);
    });
    const safeName = filename.replace(/[\\/:*?"<>|]/g, '_');
    await Filesystem.writeFile({
      path: safeName,
      data: base64,
      directory: Directory.Documents,
      recursive: true,
    });
    const { uri } = await Filesystem.getUri({ path: safeName, directory: Directory.Documents });
    await FileOpener.openFile({ path: uri, mimeType: 'application/pdf' });
    return;
  }

  const url = URL.createObjectURL(typedBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
