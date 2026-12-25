import { Capacitor } from '@capacitor/core';
import { parseFlexibleNumber } from '../../domain/money';
import {
  removeDuplicateCardPlannerRows,
  removeOrphanedGoalPlanRows,
  sumMoneyValues,
  type FinanceRecord,
} from '../../domain/finance-selectors';
import {
  buildStyledSheetsExcelBlob,
  buildStyledTablePdfBlob,
  shareOrDownloadBlob,
  type StyledExcelSheetSpec,
  type StyledPdfSummaryMetric,
  type StyledPdfTableRow,
} from '../../lib/styled-export';
import type { CreditCardAccount, Draft, Lang, RecordItem, SalaryDraft } from './types';

export const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

export const calculateInstallmentDate = (
  date: string,
  periods: number,
  frequency: string,
  direction: 1 | -1 = 1
) => {
  const base = new Date(date + 'T12:00:00');
  const isEndOfMonth = base.getDate() === new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const target = new Date(base.getTime());
  if (frequency === 'yearly') {
    target.setDate(1);
    target.setFullYear(base.getFullYear() + direction * periods);
    target.setMonth(base.getMonth());
  } else {
    const months = periods * (frequency === 'quarterly' ? 3 : 1);
    target.setDate(1);
    target.setMonth(base.getMonth() + direction * months);
  }
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(isEndOfMonth ? lastDay : Math.min(base.getDate(), lastDay));
  return [target.getFullYear(), String(target.getMonth() + 1).padStart(2, '0'), String(target.getDate()).padStart(2, '0')].join('-');
};

export const calculateFirstInstallmentDate = (lastDate: string, count: number, frequency: string) =>
  calculateInstallmentDate(lastDate, Math.max(0, count - 1), frequency, -1);

export const calculateScheduleLastDate = (firstDate: string, count: number, frequency: string) =>
  calculateInstallmentDate(firstDate, Math.max(0, count - 1), frequency);

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

export const shareOrDownloadFile = async (
  blob: Blob,
  filename: string,
  title: string,
  previewWindow?: Window | null
) => {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
    share?: (data?: ShareData) => Promise<void>;
  };
  if (blob.type === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
    // نفس الزرار القديم يفتح ملف PDF نفسه بمعاينة النظام (Quick Look) زي شغلي،
    // لا نافذة blob محجوبة في WKWebView. على الويب تفضل المعاينة في تبويب.
    if (Capacitor.isNativePlatform()) {
      if (previewWindow && !previewWindow.closed) previewWindow.close();
      await shareOrDownloadBlob(blob, filename, title);
      return;
    }
    const url = URL.createObjectURL(blob);
    if (previewWindow && !previewWindow.closed) previewWindow.location.href = url;
    else {
      const opened = window.open(url, '_blank', 'noopener,noreferrer');
      if (!opened && Capacitor.isNativePlatform() && nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title });
      } else if (!opened) downloadBlob(blob, filename);
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    return;
  }
  if (Capacitor.isNativePlatform() && nav.share && nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], title });
    return;
  }
  downloadBlob(blob, filename);
};

export const shareStyledExcel = async (
  sheets: StyledExcelSheetSpec[],
  filename: string,
  title: string,
  rtl: boolean
) => {
  const blob = await buildStyledSheetsExcelBlob({ sheets, rtl });
  await shareOrDownloadFile(blob, filename, title);
};

export const createAndShareTablePdf = async (opts: {
  title: string;
  subtitle: string;
  summaryMetrics?: StyledPdfSummaryMetric[];
  headers: string[];
  rows: StyledPdfTableRow[];
  statusColIndex?: number;
  filename: string;
  shareTitle: string;
  rtl: boolean;
}) => {
  const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
  if (previewWindow) previewWindow.opener = null;
  try {
    const blob = await buildStyledTablePdfBlob({
      title: opts.title,
      subtitle: opts.subtitle,
      summaryMetrics: opts.summaryMetrics,
      headers: opts.headers,
      rows: opts.rows,
      statusColIndex: opts.statusColIndex,
      rtl: opts.rtl,
    });
    await shareOrDownloadFile(blob, opts.filename, opts.shareTitle, previewWindow);
  } catch (error) {
    if (previewWindow && !previewWindow.closed) previewWindow.close();
    throw error;
  }
};

export const blankDraft = (): Draft => ({
  title: '',
  amount: '',
  openingBalance: '',
  currency: 'KWD',
  date: today(),
  status: 'active',
  details: '',
  related: '',
});

export const currencyFormat = (amount: string, currency: string, _language: Lang) => {
  const n = parseFlexibleNumber(amount);
  if (!Number.isFinite(n)) return amount;
  try {
    return new Intl.NumberFormat('en-KW', { maximumFractionDigits: 3 }).format(n) + ' ' + currency;
  } catch {
    return amount + ' ' + currency;
  }
};

export const formatCardMoney = (value: number, currency: string) => {
  const safe = Number.isFinite(value) ? value : 0;
  const digits = currency === 'KWD' ? 3 : 2;
  try {
    return `${currency} ${new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(safe)}`;
  } catch {
    return `${currency} ${safe.toFixed(digits)}`;
  }
};

export const addCurrency = (target: Record<string, number>, currency: string, amount: number) => {
  if (Number.isFinite(amount)) target[currency] = sumMoneyValues([target[currency] || 0, amount]);
};

export const creditCardBrand = (card: CreditCardAccount): 'kfh' | 'warba' | 'other' => {
  const identity = `${card.id ?? ''} ${card.bank ?? ''}`.normalize('NFKC').toLocaleLowerCase();
  if (/kfh|kuwait\s*finance\s*house|بيت\s*التمويل|التمويل\s*الكويتي/.test(identity)) return 'kfh';
  if (/warba|وربة/.test(identity)) return 'warba';
  return 'other';
};

export const sanitizeWorkspaceRecords = (source: Record<string, RecordItem[]>, stripDemo = false) => {
  const goalRows = (source.goals ?? []).filter(row => !row.isDemo) as unknown as FinanceRecord[];
  const prunedIds: string[] = [];
  const cleaned = Object.fromEntries(
    Object.entries(source).map(([key, rows]) => {
      const baseRows = stripDemo ? rows.filter(row => !row.isDemo) : rows;
      if (key !== 'commitments' && key !== 'salary') return [key, baseRows];
      const noDupCards = removeDuplicateCardPlannerRows(baseRows as unknown as FinanceRecord[]);
      const noOrphanGoals = removeOrphanedGoalPlanRows(noDupCards, goalRows);
      if (noOrphanGoals.length !== noDupCards.length) {
        const keptIds = new Set(noOrphanGoals.map(row => row.id));
        for (const row of noDupCards) {
          if (!keptIds.has(row.id) && row.id) prunedIds.push(row.id);
        }
      }
      return [key, noOrphanGoals as unknown as RecordItem[]];
    })
  ) as Record<string, RecordItem[]>;
  return { cleaned, prunedIds };
};

export const createDefaultSalaryDraft = (): SalaryDraft => ({
  title: '',
  amount: '',
  actualAmount: '',
  currency: 'KWD',
  date: today(),
  plannerType: 'commitment',
  category: 'سكن',
  recurrence: 'monthly',
  startDate: today(),
  endDate: '',
  dueDay: String(new Date().getDate()),
  priority: 'essential',
  status: 'expected',
  paidDate: '',
  accountId: '',
  related: '',
  details: '',
});

