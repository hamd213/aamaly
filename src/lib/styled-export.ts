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

const renderHtmlToPdfBlob = async (html: string, rtl: boolean, widthPx: number): Promise<Blob> => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const element = document.createElement('div');
  element.dir = rtl ? 'rtl' : 'ltr';
  element.lang = rtl ? 'ar' : 'en';
  element.style.cssText = `position:fixed;left:-20000px;top:0;width:${widthPx}px;padding:30px;background:#FAF7F0;color:#21121B;font-family:'Cairo','Tajawal',Tahoma,Arial,sans-serif;box-sizing:border-box;`;
  element.innerHTML = html;
  document.body.appendChild(element);
  try {
    const rawW = Math.max(1, element.scrollWidth || widthPx);
    const rawH = Math.max(1, element.scrollHeight || 1);
    const maxCanvasPixels = Capacitor.isNativePlatform() ? 10_000_000 : 14_000_000;
    const safeScale = Math.min(2, Math.max(1, Math.sqrt(maxCanvasPixels / (rawW * rawH))));
    const canvas = await html2canvas(element, {
      scale: safeScale,
      backgroundColor: '#FAF7F0',
      logging: false,
      width: rawW,
      windowWidth: rawW,
    });
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    if (canvas.width <= 0 || canvas.height <= 0) {
      return pdf.output('blob');
    }
    const pageWidth = pdf.internal.pageSize.getWidth() - 14;
    const pageHeight = pdf.internal.pageSize.getHeight() - 14;
    const sliceHeight = Math.max(1, Math.floor((canvas.width * pageHeight) / pageWidth));
    for (let offset = 0, page = 0; offset < canvas.height; offset += sliceHeight, page++) {
      if (page > 0) pdf.addPage();
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.min(sliceHeight, canvas.height - offset);
      const context = slice.getContext('2d');
      if (!context) throw new Error('PDF canvas unavailable');
      context.fillStyle = '#FAF7F0';
      context.fillRect(0, 0, slice.width, slice.height);
      context.drawImage(canvas, 0, offset, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      const image = slice.toDataURL('image/jpeg', 0.95);
      const imageHeight = (slice.height * pageWidth) / slice.width;
      pdf.addImage(image, 'JPEG', 7, 7, pageWidth, imageHeight, undefined, 'FAST');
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

  const rowsHtml = lines.map((line, idx) => {
    const isIncomeTotal = line.kind === 'income-total';
    const isExpenseTotal = line.kind === 'expense-total';
    const isNet = line.kind === 'net-total';
    const isTotal = isIncomeTotal || isExpenseTotal;

    const rowBg = isNet
      ? 'background:linear-gradient(90deg,#694B23 0%,#9E7A4A 52%,#684922 100%);'
      : isTotal
        ? 'background:#E2DCD0;'
        : idx % 2 === 0
          ? 'background:#F1EDE4;'
          : 'background:#EBE6DC;';

    const labelColor = isNet ? '#FFFFFF' : '#21121B';
    const badgeHtml = isIncomeTotal
      ? '<span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;background:#4BA374;color:#fff;font-size:13px;font-weight:900;line-height:1">+</span>'
      : isExpenseTotal
        ? '<span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;background:#C16058;color:#fff;font-size:13px;font-weight:900;line-height:1">−</span>'
        : '';

    const borderStyle = isNet
      ? 'border-bottom:0;'
      : isTotal
        ? 'border-top:1px solid #C8BFA9;border-bottom:1px solid #C8BFA9;'
        : 'border-bottom:1px solid #DFD9CD;';

    const cellsHtml = line.values.map(val => {
      const neg = typeof val === 'number' && val < 0;
      const color = isNet ? (neg ? '#FFD6CF' : '#FFFFFF') : neg ? '#B63B32' : isTotal ? '#1D1018' : '#2E1F28';
      const weight = isNet || isTotal || neg ? '800' : '600';
      const display = val === null ? '—' : formatValue(val, line.currency);
      return `<td style="padding:11px 9px;text-align:center;font-size:13px;font-weight:${weight};color:${color};white-space:nowrap;direction:ltr;${borderStyle}border-inline-end:1px solid ${isNet ? 'rgba(255,255,255,0.14)' : 'rgba(206,198,184,0.45)'}">${escapeHtml(display)}</td>`;
    }).join('');

    return `<tr style="${rowBg}">
      <th style="padding:11px 14px;text-align:start;font-size:13px;font-weight:${isNet || isTotal ? '800' : '700'};color:${labelColor};white-space:nowrap;${borderStyle}border-inline-end:1px solid ${isNet ? 'rgba(255,255,255,0.2)' : '#D4CCBE'}">
        <span style="display:inline-flex;align-items:center;justify-content:space-between;gap:10px;width:100%">
          <span>${escapeHtml(line.label)}</span>
          ${badgeHtml}
        </span>
      </th>
      ${cellsHtml}
    </tr>`;
  }).join('');

  const html = `
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:16px;padding-bottom:12px;border-bottom:2px solid #DCD3C4">
      <div>
        <div style="font-size:13px;font-weight:700;color:#685760;margin-bottom:2px">${escapeHtml(kicker)}</div>
        <h1 style="margin:0;font-size:28px;font-weight:900;color:#21121B;line-height:1.2">${escapeHtml(title)}</h1>
        <div style="font-size:11px;font-weight:700;color:#8C6839;letter-spacing:0.1em;margin-top:4px">AAMALY - YOUR LIFE IN BALANCE</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px">
        <span style="padding:6px 14px;border-radius:999px;background:#EFE9DF;border:1px solid #DFD5C6;color:#7A634A;font-size:12px;font-weight:800">${escapeHtml(currencyLabel)}</span>
        <span style="padding:6px 14px;border-radius:999px;background:#2D1624;color:#FFFFFF;font-size:12px;font-weight:800;direction:ltr">${escapeHtml(planningMonth)}</span>
      </div>
    </div>
    <div style="padding:8px;border-radius:20px;background:#FFFFFF;border:1px solid #E4DCCE;box-shadow:0 8px 24px rgba(45,22,36,0.08)">
      <div style="border-radius:14px;overflow:hidden;border:1px solid #DCD5C9">
        <table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums">
          <thead>
            <tr style="background:#E7E2D8">
              <th style="padding:13px 14px;text-align:start;font-size:13px;font-weight:800;color:#21121B;border-bottom:1px solid #D4CCBE;border-inline-end:1px solid #D4CCBE;min-width:160px">${escapeHtml(itemHeader)}</th>
              ${months.map(m => `<th style="padding:13px 9px;text-align:center;font-size:13px;font-weight:800;color:#21121B;border-bottom:1px solid #D4CCBE;white-space:nowrap;direction:ltr">${escapeHtml(m)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
    <p style="margin:14px 4px 0;font-size:12px;color:#6B5E64;text-align:center;line-height:1.6">${escapeHtml(note)}</p>
  `;

  return renderHtmlToPdfBlob(html, rtl, Math.max(1320, 220 + months.length * 98));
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
          return `<div style="padding:12px 14px;border-radius:14px;background:#FFFFFF;border:1px solid #E2D9CB;box-shadow:0 3px 10px rgba(45,22,36,0.04)">
            <div style="font-size:11px;font-weight:700;color:#6E5F66;margin-bottom:5px">${escapeHtml(metric.label)}</div>
            <div style="font-size:17px;font-weight:800;color:${valColor};direction:ltr;text-align:${rtl ? 'right' : 'left'}">${escapeHtml(metric.value)}</div>
          </div>`;
        }).join('')}
      </div>`
    : '';

  const bodyHtml = rows.map((row, idx) => {
    if (row.kind === 'section') {
      return `<tr style="background:#E2DCD0">
        <td colspan="${headers.length}" style="padding:10px 14px;font-size:13px;font-weight:800;color:#21121B;border-top:1px solid #C8BFA9;border-bottom:1px solid #C8BFA9;text-align:start">${escapeHtml(row.cells[0] ?? '')}</td>
      </tr>`;
    }
    if (row.kind === 'total') {
      return `<tr style="background:linear-gradient(90deg,#694B23 0%,#9E7A4A 52%,#684922 100%)">
        ${row.cells.map((cell, cIdx) => `<td style="padding:11px 12px;font-size:13px;font-weight:800;color:#FFFFFF;text-align:${cIdx === 0 ? 'start' : 'center'};border-inline-end:1px solid rgba(255,255,255,0.16)">${escapeHtml(cell)}</td>`).join('')}
      </tr>`;
    }
    const bg = idx % 2 === 0 ? '#F1EDE4' : '#EBE6DC';
    return `<tr style="background:${bg}">
      ${row.cells.map((cell, cIdx) => {
        const text = String(cell ?? '');
        const badge = statusColIndex === cIdx ? statusStyleForText(text) : null;
        const inner = badge
          ? `<span style="display:inline-block;padding:4px 11px;border-radius:999px;background:${badge.htmlBg};color:${badge.htmlText};font-size:11.5px;font-weight:800;white-space:nowrap">${escapeHtml(text)}</span>`
          : escapeHtml(text);
        return `<td style="padding:10px 12px;font-size:12.5px;font-weight:${cIdx === 0 ? '700' : '600'};color:#2E1F28;text-align:${cIdx === 0 ? 'start' : 'center'};border-bottom:1px solid #DFD9CD;border-inline-end:1px solid rgba(206,198,184,0.45);vertical-align:middle">${inner}</td>`;
      }).join('')}
    </tr>`;
  }).join('');

  const html = `
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:16px;padding:18px 20px;border-radius:18px;background:linear-gradient(135deg,#4B2E3E 0%,#361E2C 52%,#261320 100%);color:#FFFFFF">
      <div>
        <div style="font-size:10.5px;font-weight:700;color:#DFC098;letter-spacing:0.12em;margin-bottom:4px">AAMALY - YOUR LIFE IN BALANCE</div>
        <h1 style="margin:0;font-size:24px;font-weight:900;color:#FFFFFF;line-height:1.25">${escapeHtml(title)}</h1>
        <div style="font-size:12.5px;color:rgba(244,236,240,0.84);margin-top:4px">${escapeHtml(subtitle)}</div>
      </div>
    </div>
    ${summaryHtml}
    <div style="padding:8px;border-radius:20px;background:#FFFFFF;border:1px solid #E4DCCE;box-shadow:0 8px 24px rgba(45,22,36,0.08)">
      <div style="border-radius:14px;overflow:hidden;border:1px solid #DCD5C9">
        <table style="width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums">
          <thead>
            <tr style="background:#E7E2D8">
              ${headers.map((header, idx) => `<th style="padding:12px;font-size:12.5px;font-weight:800;color:#21121B;text-align:${idx === 0 ? 'start' : 'center'};border-bottom:1px solid #D4CCBE;border-inline-end:1px solid rgba(206,198,184,0.45)">${escapeHtml(header)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  return renderHtmlToPdfBlob(html, rtl, 1220);
};

/**
 * Exports a generated PDF or Excel Blob reliably across Capacitor iOS/Android
 * (using the native Share Sheet via Web Share API so users can Save to Files / Share)
 * and desktop/mobile web browsers (standard anchor download).
 */
export const shareOrDownloadBlob = async (
  blob: Blob,
  filename: string,
  title?: string,
): Promise<void> => {
  const inferredMime =
    blob.type ||
    (filename.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : filename.toLowerCase().endsWith('.xlsx')
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/octet-stream');

  const typedBlob = blob.type ? blob : new Blob([blob], { type: inferredMime });
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
    share?: (data?: ShareData) => Promise<void>;
  };

  if (Capacitor.isNativePlatform() && typeof nav.share === 'function') {
    try {
      const file = new File([typedBlob], filename, { type: inferredMime });
      const canShareFiles = typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        await nav.share({ files: [file], title: title || filename });
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      // Fall through to anchor download if share fails unexpectedly
    }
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
