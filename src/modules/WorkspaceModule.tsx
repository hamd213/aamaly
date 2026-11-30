import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';
import {
  Activity, Banknote, BarChart2, Building2, CalendarClock, CalendarDays, Car, Check, CheckCircle2, CreditCard, ChevronDown, ChevronLeft, ChevronRight, CirclePlus, FileSpreadsheet, FileText,
  Gem, Heart, Home, List, Pencil, Plus, Receipt, Repeat, Search, ShieldCheck, Star, Target, Trash2,
  Users, Wallet, X, Download, Upload, GripVertical, type LucideIcon
} from 'lucide-react';
import './workspace-modules.css';
import { parseFlexibleNumber } from '../domain/money';
import { parseWarbaSms } from '../domain/warba-sms';
import WarbaStatementImporter from './WarbaStatementImporter';
import { allocateKfhCardPayment, buildSyncedCardFeeCommitments, computeAccountBalances, computeInstallmentOwnerAmounts, computeSalaryMonthKpis, computeSalaryVarianceReport, isBankImportedMoneyMovement, isCardFeeRecord, isDirectBankImportedRow, isManagedCardFeeRecord, isPersonalIncomeOrExpense, isZeroDebtCardRepaymentPlanRow, resolveInstallmentOwnerShare, sumMoneyValues, computePropertyFinancials, computeSmartGoalPlans, getPropertyScheduleHeads, readCreditCardStore, computeCreditCardSummary, getActiveCardRepaymentPlanRows, removeDuplicateCardPlannerRows, removeOrphanedGoalPlanRows, reverseCreditCardMove, shiftYearMonth, type FinanceRecord, type KfhCommitmentAllocation, type SalaryVarianceRow, type SmartGoalOption, type SmartGoalPlan } from '../domain/finance-selectors';
import {
  applyStatementImport,
  computeAccountingLedgers,
  CUSTODY_CATEGORY_AR,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  findMatchingCategory,
  findMatchingEntity,
  getBankAccountStatementRows,
  mergeUniqueCategories,
  MONEY_CATEGORIES_STORAGE_KEY,
  STATEMENT_MEMORY_STORAGE_KEY,
  type CustomMoneyCategoriesStore,
  type StatementAccountingType,
  type StatementClassificationMemory,
} from '../domain/bank-statement-accounting';
import { computeEmploymentEntitlements, computeNextResignationMilestone, addDaysToIsoDate, dateDaysBetween, EMPLOYMENT_PROFILE_STORAGE_KEY, formatServiceDurationParts, isValidIsoDate } from '../domain/employment';
import { appendAuditEntries, AUDIT_LOG_KEY, buildWorkspaceAuditEntries, readAuditLog } from '../lib/audit-log';
import { appendUndoEntries, buildWorkspaceUndoEntries, readUndoHistory, UNDO_HISTORY_KEY } from '../lib/workspace-undo';
import { findCustomRelationDependents } from '../domain/record-relations';
import { findInvalidCustomFieldValue, findInvalidCustomRelationField } from '../lib/control-center-validation';
import { recordDeletedIds, restoreDeletedIds, useCloudSync } from '../lib/cloud-sync';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  buildBudgetPlanExcelBlob,
  buildBudgetPlanPdfBlob,
  buildLeaveEntitlementFormPdfBlob,
  buildStyledSheetsExcelBlob,
  buildStyledTablePdfBlob,
  type StyledExcelSheetSpec,
  type StyledPdfSummaryMetric,
  type StyledPdfTableRow,
} from '../lib/styled-export';
import { PropertyExcelImporter } from './PropertyExcelImporter';
import { EgyptTransferTracker } from './EgyptTransferTracker';
import { HouseholdExpensesTracker } from './HouseholdExpensesTracker';
import { convertInstallmentAmountForAccount, isCompatibleInstallmentAccount } from '../domain/installment-currency';
import {
  isEgyptBankAccount,
  isSalaryEgyptTransferRow,
  pickDefaultBankAccount,
  type BankAccountOption,
  type BankExpenseRemovalFilter,
  type TableLedgerEntry,
} from '../domain/table-payment-posting';
import {
  applyInstallmentPayment,
  applySalaryPlannerPayment,
  buildCommitmentRecords,
  buildExternalTableCommitments,
  computeCommitmentSummaryTotals,
  computeInstallmentPaymentState,
  computePropertyCompletionState,
  resolveOccurrenceForDueDate,
  reverseInstallmentPayment,
  reverseSalaryPlannerPayment,
  type ProjectedCommitmentRow,
  type WorkspacePaymentSlice,
} from '../domain/payment-sync';
import type { EgyptTransferItem } from '../domain/egypt-transfer';

type ModuleSection = 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'settings';
type Section = ModuleSection | 'finance';
type Lang = 'ar' | 'en';
type RecordItem = {
  id: string; title: string; amount: string; currency: string; date: string; openingBalance?: string; bankName?: string; accountNumber?: string; country?: 'EG' | 'KW'; category?: string; paymentMethod?: string; accountName?: string; accountId?: string; fromAccount?: string; toAccount?: string; fromAccountId?: string; toAccountId?: string; toCurrency?: string; convertedAmount?: string;
  status: string; details: string; related: string; scheduleId?: string; isDemo?: boolean;
  kind?: string; scheduleType?: 'property' | 'association' | 'other'; scheduleTotal?: string;
  scheduleCount?: number; scheduleFrequency?: string; assetId?: string; rowType?: 'regular' | 'annual' | 'maintenance';
  area?: string; pricePerMeter?: string; downPayment?: string; adminFees?: string; adminFeesDate?: string; adminFeesStatus?: 'paid' | 'upcoming';
  insuranceFee?: string; insuranceDate?: string; insuranceStatus?: 'paid' | 'upcoming';
  maintenanceDeposit?: string; maintenanceDepositStatus?: 'paid' | 'upcoming'; maintenanceDate?: string; downPaymentDate?: string; downPaymentStatus?: 'paid' | 'upcoming'; downPaymentNotes?: string; downPaymentPaymentMethod?: string; associationMonths?: number; originalAmount?: string; originalCurrency?: string; originalActualAmount?: string; historicalKwdAmount?: string;
  associationStart?: string; associationEnd?: string;
  tranches?: { id: string; amount: string; date: string; status: 'expected' | 'collected'; actualDate?: string }[];
  payments?: { id: string; amount: string; payer: 'owner' | 'partner'; date: string; accountId?: string; paymentMethod?: string }[];
  plannerType?: 'income' | 'commitment';
  plannerCategory?: string;
  recurrence?: 'monthly' | 'yearly' | 'once';
  startDate?: string;
  endDate?: string;
  dueDay?: number;
  priority?: 'essential' | 'important' | 'flexible';
  paidDate?: string;
  actualAmount?: string;
  occurrences?: Record<string, { status: string; actualAmount?: string; paidDate?: string; accountId?: string; toAccountId?: string; ledgerEntryId?: string; lockedKwdAmount?: string; lockedFxRate?: number }>;
  sourceSalaryMonth?: string;
  assetType?: 'property' | 'vehicle' | 'gold' | 'investment' | 'other';
  purchaseAmount?: string; purchaseDate?: string; rentalIncomeMonthly?: string;
  vehicleMake?: string; vehicleModel?: string; vehicleYear?: string; vehicleOdometer?: string;
  goldWeightGrams?: string; goldKarat?: string;
  investmentUnits?: string; investmentAnnualReturn?: string;
  ownershipSharePercent?: string;
  partnerName?: string;
  goalSavedAmount?: string;
  goalDeadline?: string;
  valuationDate?: string;
  valuationSource?: string;
  liabilityAmount?: string;
  valuationHistory?: { date: string; value: string; source: string }[];
  sourceSalaryId?: string;
  sourceInstallmentId?: string;
  sourceDownPaymentId?: string;
  sourceEgyptItemId?: string;
  sourceEgyptMonth?: string;
  sourceHouseholdItemId?: string;
  sourcePropertyChargeId?: string;
  sourcePropertyChargeType?: 'downPayment' | 'adminFees' | 'insurance' | 'maintenanceDeposit';
  sourceInstallmentTrancheId?: string;
  sourceInstallmentPaymentId?: string;
  sourceGoalId?: string;
  principalAmount?: string;
  feeAmount?: string;
  sourceCardMoveId?: string;
  sourceCardId?: string;
  sourceCardFeeType?: 'monthly+annual' | 'one-time';
  customFields?: Record<string, unknown>;
  bankSmsFingerprint?: string;
  bankSmsImported?: boolean;
  bankStatementFingerprint?: string;
  bankStatementImported?: boolean;
  accountingType?: StatementAccountingType;
  movementDirection?: 'in' | 'out';
  counterpartyId?: string;
  counterpartyName?: string;
  counterpartyType?: 'person' | 'company' | 'custody';
  entityType?: 'person' | 'company';
  bankStatementBalance?: number;
  bankStatementId?: string;
  balanceEffect?: 'live' | 'statement_only';
  updatedAt?: string;
};
type Draft = Omit<RecordItem, 'id' | 'scheduleId'>;
type Copy = { ar: string; en: string };
const c = (ar: string, en: string): Copy => ({ ar, en });
const STORAGE_KEY = 'aamaly-workspace-v1';
const HOUSEHOLD_EXPENSES_STORAGE_KEY = 'aamaly-household-expenses-v1';
const HOUSEHOLD_VARIANCE_OVERRIDES_KEY = 'aamaly-household-variance-overrides-v1';
const readHouseholdPaidExpensesKwd = (month: string, egpToKwd: number | null) => {
  try {
    const raw = localStorage.getItem(HOUSEHOLD_EXPENSES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as { items?: Array<{ month?: string; category?: string; status?: string; amount?: number | string; currency?: string }> } : {};
    return sumMoneyValues((parsed.items ?? [])
      .filter(item => item.month === month && item.status === 'paid')
      .map(item => {
        const amount = parseFlexibleNumber(item.amount ?? 0);
        const currency = String(item.currency || 'KWD').toUpperCase();
        if (currency === 'KWD') return amount;
        if (currency === 'EGP' && egpToKwd && egpToKwd > 0) return amount * egpToKwd;
        return 0;
      }));
  } catch { return 0; }
};
const readHouseholdVarianceOverrides = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(HOUSEHOLD_VARIANCE_OVERRIDES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0))
      : {};
  } catch { return {}; }
};

const config: Record<ModuleSection, {
  icon: LucideIcon; accent: string; eyebrow: Copy; title: Copy; description: Copy;
  action: Copy; item: Copy; empty: Copy; fields: Copy; status: Copy[];
}> = {
  money: { icon: Wallet, accent: 'green', eyebrow: c('الحسابات والسيولة','ACCOUNTS & LIQUIDITY'), title: c('الحسابات والأرصدة','Accounts & balances'), description: c('تابع حساباتك البنكية والنقدية والإيرادات والمصروفات والتحويلات بين الحسابات حسب العملة.','Track bank and cash accounts, income, expenses, and account transfers by currency.'), action: c('إضافة حساب أو حركة','Add account or transaction'), item: c('سجل مالي','Financial record'), empty: c('أضف أول حساب بنكي أو محفظة نقدية.','Add your first bank account or cash wallet.'), fields: c('اسم السجل','Record name'), status: [c('نشط','Active'),c('مكتمل','Completed'),c('معلّق','Pending')] },
  people: { icon: Users, accent: 'blue', eyebrow: c('دفتر العلاقات','PEOPLE & LEDGERS'), title: c('الأشخاص والجهات','People & entities'), description: c('أنشئ بطاقة لكل شخص أو شركة واحتفظ ببيانات التعاملات.','Create a profile for each person or organization and keep relationship notes.'), action: c('إضافة جهة','Add entity'), item: c('الجهة','Entity'), empty: c('لا توجد جهات بعد. أضف أول شخص أو شركة.','No entities yet. Add your first person or company.'), fields: c('اسم الشخص أو الجهة','Person or organization'), status: [c('نشط','Active'),c('متوقف','Inactive'),c('معلّق','Pending')] },
  commitments: { icon: CalendarClock, accent: 'gold', eyebrow: c('المصروفات والالتزامات','EXPENSES & OBLIGATIONS'), title: c('الالتزامات','Obligations'), description: c('اجمع المصروفات والالتزامات والفواتير والمبالغ المستحقة في مكان واحد.','Manage expenses, recurring obligations, bills, and amounts due in one place.'), action: c('إضافة مصروف أو التزام','Add expense or obligation'), item: c('المصروف أو الالتزام','Expense or obligation'), empty: c('أضف أول مصروف أو التزام لمتابعة موعده ومبلغ سداده.','Add your first expense or obligation to track its due date and payment.'), fields: c('اسم المصروف أو الالتزام','Expense or obligation name'), status: [c('مستحق','Due'),c('مدفوع','Paid'),c('مستلم','Received')] },
  installments: { icon: CalendarDays, accent: 'blue', eyebrow: c('جداول السداد','PAYMENT SCHEDULES'), title: c('جدول الأقساط','Installment schedules'), description: c('أنشئ جدولاً بقيمة إجمالية وأقساط مستقلة، مع معالجة مختلفة لآخر قسط عند الحاجة.','Create a schedule with individual installments and a separately calculated final payment.'), action: c('إنشاء جدول أقساط','Create installment schedule'), item: c('القسط','Installment'), empty: c('لا توجد أقساط مسجلة. أنشئ جدولك الأول.','No installments yet. Create your first schedule.'), fields: c('اسم العقد أو الأصل','Contract or asset'), status: [c('قادم','Upcoming'),c('مدفوع','Paid'),c('متأخر','Overdue')] },
  salary: { icon: Banknote, accent: 'green', eyebrow: c('إدارة الدخل','INCOME PLANNING'), title: c('الراتب والتخطيط','Salary & planning'), description: c('سجّل دورات الراتب المتوقعة والفعلية والتوزيعات المرتبطة بها.','Track expected and received salary cycles and their allocations.'), action: c('إضافة دورة راتب','Add salary cycle'), item: c('دورة الراتب','Salary cycle'), empty: c('أضف دورة الراتب القادمة لبدء التخطيط.','Add your next salary cycle to begin planning.'), fields: c('اسم الدورة','Cycle name'), status: [c('متوقع','Expected'),c('مستلم','Received'),c('مغلق','Closed')] },
  wealth: { icon: Gem, accent: 'gold', eyebrow: c('سجل الممتلكات','ASSET REGISTER'), title: c('الأصول','Assets'), description: c('احتفظ بسجل الأصول وقيمتها وعملتها وتاريخ ومصدر التقييم.','Record assets with their value, currency, valuation date, and source.'), action: c('إضافة أصل','Add asset'), item: c('الأصل','Asset'), empty: c('أضف أول أصل لتكوين سجل ثروتك.','Add your first asset to build your wealth register.'), fields: c('اسم الأصل','Asset name'), status: [c('مملوك','Owned'),c('قيد البيع','For sale'),c('مستبعد','Disposed')] },
  goals: { icon: Target, accent: 'blue', eyebrow: c('التخطيط للمستقبل','FUTURE PLANNING'), title: c('الأهداف المالية','Financial goals'), description: c('حدد هدفاً ومبلغاً وموعداً وتابع التقدم من خلال المساهمات.','Set a target, amount, and deadline, then track contributions.'), action: c('إضافة هدف','Add goal'), item: c('الهدف','Goal'), empty: c('ما أول هدف تريد الادخار من أجله؟','What is the first goal you want to save for?'), fields: c('اسم الهدف','Goal name'), status: [c('نشط','Active'),c('مكتمل','Completed'),c('متوقف','Paused')] },
  family: { icon: Heart, accent: 'rose', eyebrow: c('المساحة العائلية','FAMILY SPACE'), title: c('العائلة','Family'), description: c('نظّم ملفات الأسرة والمناسبات والملاحظات التي تختار حفظها.','Organize family profiles, events, and the notes you choose to keep.'), action: c('إضافة فرد أو مناسبة','Add member or event'), item: c('ملف عائلي','Family record'), empty: c('أنشئ أول سجل عائلي. البيانات اختيارية وتبقى على هذا الجهاز.','Create your first family record. Details are optional and stay on this device.'), fields: c('الاسم أو المناسبة','Name or event'), status: [c('نشط','Active'),c('قادم','Upcoming'),c('مكتمل','Completed')] },
  life: { icon: Home, accent: 'green', eyebrow: c('إدارة تفاصيل الحياة','LIFE ORGANIZATION'), title: c('الحياة والفواتير','Life & home'), description: c('تابع الفواتير ومواعيد التجديد والمهام المنزلية.','Track bills, renewals, and household tasks.'), action: c('إضافة فاتورة أو مهمة','Add bill or task'), item: c('الفاتورة أو المهمة','Bill or task'), empty: c('أضف فاتورة أو مهمة لتبدأ قائمة المتابعة.','Add a bill or task to start your list.'), fields: c('اسم الفاتورة أو المهمة','Bill or task name'), status: [c('قادم','Upcoming'),c('تم','Done'),c('متأخر','Overdue')] },
  documents: { icon: FileText, accent: 'gold', eyebrow: c('أرشيفك الشخصي','YOUR ARCHIVE'), title: c('المستندات','Documents'), description: c('أنشئ فهرساً للمستندات والعقود والإيصالات مع وصف وتاريخ.','Create an index of documents, contracts, and receipts with notes and dates.'), action: c('إضافة مستند للفهرس','Add document record'), item: c('المستند','Document'), empty: c('فهرس المستندات فارغ. أضف أول سجل.','Your document index is empty. Add your first record.'), fields: c('اسم المستند','Document name'), status: [c('ساري','Current'),c('منتهي','Expired'),c('مؤرشف','Archived')] },
  reports: { icon: Activity, accent: 'blue', eyebrow: c('قراءة بياناتك','YOUR DATA AT A GLANCE'), title: c('التقارير والتحليلات','Reports & insights'), description: c('ملخصات مبنية على السجلات التي أدخلتها على هذا الجهاز.','Summaries based on records entered on this device.'), action: c('تحديث الملخص','Refresh summary'), item: c('ملخص','Summary'), empty: c('أضف بيانات في الموديولات أولاً لعرض ملخصات ذات معنى.','Add data in your modules first to see meaningful summaries.'), fields: c('التقرير','Report'), status: [c('متاح','Available')] },
  settings: { icon: ShieldCheck, accent: 'green', eyebrow: c('التحكم والخصوصية','CONTROL & PRIVACY'), title: c('الإعدادات والنسخ الاحتياطي','Settings & backup'), description: c('بيانات أعمالي محفوظة محلياً في هذا المتصفح. يمكنك تصدير نسخة احتياطية أو استعادتها.','Aamaly data is stored locally in this browser. You can export or restore a backup.'), action: c('تصدير نسخة احتياطية','Export backup'), item: c('نسخة احتياطية','Backup'), empty: c('احتفظ بنسخة احتياطية دورية من بياناتك.','Keep a regular backup of your data.'), fields: c('النسخ الاحتياطي','Backup'), status: [c('محفوظ','Saved')] }
};

const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); };

const calculateInstallmentDate = (date: string, periods: number, frequency: string, direction: 1 | -1 = 1) => {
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
  return [target.getFullYear(), String(target.getMonth()+1).padStart(2,'0'), String(target.getDate()).padStart(2,'0')].join('-');
};
const calculateFirstInstallmentDate = (lastDate: string, count: number, frequency: string) =>
  calculateInstallmentDate(lastDate, Math.max(0, count - 1), frequency, -1);
const calculateScheduleLastDate = (firstDate: string, count: number, frequency: string) =>
  calculateInstallmentDate(firstDate, Math.max(0, count - 1), frequency);
const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.style.display = 'none';
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};
const shareOrDownloadFile = async (blob: Blob, filename: string, title: string, previewWindow?: Window | null) => {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean; share?: (data?: ShareData) => Promise<void> };
  if (blob.type === 'application/pdf') {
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
  if (Capacitor.isNativePlatform() && nav.share && nav.canShare?.({ files: [file] })) { await nav.share({ files: [file], title }); return; }
  downloadBlob(blob, filename);
};
const shareStyledExcel = async (sheets: StyledExcelSheetSpec[], filename: string, title: string, rtl: boolean) => {
  const blob = await buildStyledSheetsExcelBlob({ sheets, rtl });
  await shareOrDownloadFile(blob, filename, title);
};
const createAndShareTablePdf = async (opts: {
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
const statusValues: Record<ModuleSection, string[]> = { money: ['active','completed','pending'], people: ['active','inactive','pending'], commitments: ['due','paid','received'], installments: ['upcoming','paid','overdue'], salary: ['expected','received','closed'], wealth: ['owned','for-sale','disposed'], goals: ['active','completed','paused'], family: ['active','upcoming','completed'], life: ['upcoming','done','overdue'], documents: ['current','expired','archived'], reports: ['available'], settings: ['saved'] };
const blankDraft = (): Draft => ({ title: '', amount: '', openingBalance: '', currency: 'KWD', date: today(), status: 'active', details: '', related: '' });
function readAll(): Record<string, RecordItem[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacy = localStorage.getItem('aamaly-demo-entries');
      if (!legacy) return {};
      const old: unknown = JSON.parse(legacy);
      if (!Array.isArray(old)) return {};
      return { money: old.filter((item): item is { id: number; title: string; amount: string; date: string; category: string } => !!item && typeof item === 'object' && typeof item.title === 'string').map(item => ({ id: String(item.id), title: item.title, amount: item.amount, currency: 'KWD', date: item.date, status: 'completed', details: item.category, related: '' })) };
    }
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, RecordItem[]> : {};
  } catch { return {}; }
}
const currencyFormat = (amount: string, currency: string, _language: Lang) => {
  const n = parseFlexibleNumber(amount);
  if (!Number.isFinite(n)) return amount;
  try { return new Intl.NumberFormat('en-KW', { maximumFractionDigits: 3 }).format(n) + ' ' + currency; }
  catch { return amount + ' ' + currency; }
};

const formatCardMoney = (value: number, currency: string) => {
  const safe = Number.isFinite(value) ? value : 0;
  const digits = currency === 'KWD' ? 3 : 2;
  try {
    return `${currency} ${new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(safe)}`;
  } catch {
    return `${currency} ${safe.toFixed(digits)}`;
  }
};

type KuwaitOfficialHoliday = { id: string; startDate: string; endDate: string; days: string; type: 'official'; name: string };
const KUWAIT_OFFICIAL_HOLIDAYS: KuwaitOfficialHoliday[] = [
  { id: 'kw-holiday-2027-01-01', startDate: '2027-01-01', endDate: '2027-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2027-01-06', startDate: '2027-01-06', endDate: '2027-01-06', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2027-02-25', startDate: '2027-02-25', endDate: '2027-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2027-02-26', startDate: '2027-02-26', endDate: '2027-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2027-03-10', startDate: '2027-03-10', endDate: '2027-03-10', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2027-03-11', startDate: '2027-03-11', endDate: '2027-03-11', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2027-03-12', startDate: '2027-03-12', endDate: '2027-03-12', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2027-05-16', startDate: '2027-05-16', endDate: '2027-05-16', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2027-05-17', startDate: '2027-05-17', endDate: '2027-05-17', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2027-05-18', startDate: '2027-05-18', endDate: '2027-05-18', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2027-05-19', startDate: '2027-05-19', endDate: '2027-05-19', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2027-06-06', startDate: '2027-06-06', endDate: '2027-06-06', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2027-08-15', startDate: '2027-08-15', endDate: '2027-08-15', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2027-12-26', startDate: '2027-12-26', endDate: '2027-12-26', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2028-01-01', startDate: '2028-01-01', endDate: '2028-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2028-02-25', startDate: '2028-02-25', endDate: '2028-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2028-02-26', startDate: '2028-02-26', endDate: '2028-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2028-02-27', startDate: '2028-02-27', endDate: '2028-02-27', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2028-02-28', startDate: '2028-02-28', endDate: '2028-02-28', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2028-02-29', startDate: '2028-02-29', endDate: '2028-02-29', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2028-05-04', startDate: '2028-05-04', endDate: '2028-05-04', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2028-05-05', startDate: '2028-05-05', endDate: '2028-05-05', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2028-05-06', startDate: '2028-05-06', endDate: '2028-05-06', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2028-05-07', startDate: '2028-05-07', endDate: '2028-05-07', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2028-05-25', startDate: '2028-05-25', endDate: '2028-05-25', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2028-08-03', startDate: '2028-08-03', endDate: '2028-08-03', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2028-12-14', startDate: '2028-12-14', endDate: '2028-12-14', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2029-01-01', startDate: '2029-01-01', endDate: '2029-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2029-02-15', startDate: '2029-02-15', endDate: '2029-02-15', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2029-02-16', startDate: '2029-02-16', endDate: '2029-02-16', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2029-02-17', startDate: '2029-02-17', endDate: '2029-02-17', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2029-02-25', startDate: '2029-02-25', endDate: '2029-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2029-02-26', startDate: '2029-02-26', endDate: '2029-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2029-04-23', startDate: '2029-04-23', endDate: '2029-04-23', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2029-04-24', startDate: '2029-04-24', endDate: '2029-04-24', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2029-04-25', startDate: '2029-04-25', endDate: '2029-04-25', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2029-04-26', startDate: '2029-04-26', endDate: '2029-04-26', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2029-05-15', startDate: '2029-05-15', endDate: '2029-05-15', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2029-07-24', startDate: '2029-07-24', endDate: '2029-07-24', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2029-12-04', startDate: '2029-12-04', endDate: '2029-12-04', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2030-01-01', startDate: '2030-01-01', endDate: '2030-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2030-02-05', startDate: '2030-02-05', endDate: '2030-02-05', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2030-02-06', startDate: '2030-02-06', endDate: '2030-02-06', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2030-02-07', startDate: '2030-02-07', endDate: '2030-02-07', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2030-02-25', startDate: '2030-02-25', endDate: '2030-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2030-02-26', startDate: '2030-02-26', endDate: '2030-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2030-04-13', startDate: '2030-04-13', endDate: '2030-04-13', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2030-04-14', startDate: '2030-04-14', endDate: '2030-04-14', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2030-04-15', startDate: '2030-04-15', endDate: '2030-04-15', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2030-04-16', startDate: '2030-04-16', endDate: '2030-04-16', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2030-05-04', startDate: '2030-05-04', endDate: '2030-05-04', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2030-07-13', startDate: '2030-07-13', endDate: '2030-07-13', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2030-11-23', startDate: '2030-11-23', endDate: '2030-11-23', days: '1', type: 'official', name: 'الإسراء والمعراج' },
];
type EmploymentScenario = 'leave' | 'termination';
type EmploymentLeaveEntry = { id: string; startDate: string; endDate: string; days: string; type: 'annual' | 'official' };
type EmploymentProfile = {
  vacations: EmploymentLeaveEntry[];
  officialHolidayOverrides: Record<string, string>;
  scenario: EmploymentScenario;
  travelDate: string;
  serviceStartDate: string;
  wage: string;
  basicSalary: string;
  fixedAllowances: string;
  contractType: 'unlimited' | 'fixed';
  terminationReason: 'resignation' | 'expiry' | 'employer';
  noticeMonthsServed: string;
  leaveBalance: string;
  leaveBalanceDate: string;
  vacationStart: string;
  vacationEnd: string;
  vacationDays: string;
  updatedAt?: string;
};
const EMPLOYMENT_PROFILE_KEY = EMPLOYMENT_PROFILE_STORAGE_KEY;
const defaultEmploymentProfile = (): EmploymentProfile => ({
  scenario: 'termination', travelDate: today(), serviceStartDate: '', wage: '', basicSalary: '', fixedAllowances: '', contractType: 'unlimited',
  terminationReason: 'resignation', noticeMonthsServed: '3', leaveBalance: '0', leaveBalanceDate: today(), vacationStart: '', vacationEnd: '', vacationDays: '0', vacations: [], officialHolidayOverrides: {}
});
const readEmploymentProfile = (): EmploymentProfile => {
  try {
    const saved = localStorage.getItem(EMPLOYMENT_PROFILE_KEY);
    if (!saved) return defaultEmploymentProfile();
    const parsed = JSON.parse(saved) as Partial<EmploymentProfile>;
    const legacy = parsed.vacations?.length ? parsed.vacations : (
      parsed.vacationStart || parsed.vacationEnd || parseFlexibleNumber(parsed.vacationDays || 0) > 0
        ? [{ id: 'legacy-leave', startDate: parsed.vacationStart || '', endDate: parsed.vacationEnd || '', days: parsed.vacationDays || '0', type: 'annual' as const }]
        : []
    );
    return { ...defaultEmploymentProfile(), ...parsed, basicSalary: parsed.basicSalary || '', fixedAllowances: parsed.fixedAllowances || '', vacations: legacy };
  } catch { return defaultEmploymentProfile(); }
};
const addCurrency = (target: Record<string, number>, currency: string, amount: number) => {
  if (Number.isFinite(amount)) target[currency] = sumMoneyValues([target[currency] || 0, amount]);
};
function EmploymentDecisionPlanner({ all, language, salaryDay, egpToKwd }: { all: Record<string, RecordItem[]>; language: Lang; salaryDay: number; egpToKwd: number | null }) {
  const rtl = language === 'ar';
  const text = (ar: string, en: string) => rtl ? ar : en;
  const [profile, setProfile] = useState<EmploymentProfile>(() => readEmploymentProfile());
  const [saved, setSaved] = useState(true);
  const [coreEditing, setCoreEditing] = useState(() => {
    const initial = readEmploymentProfile();
    return !(initial.serviceStartDate && (initial.basicSalary || initial.fixedAllowances));
  });
  const skipProfileWriteRef = useRef(true);
  useEffect(() => {
    const refreshFromCloud = () => {
      skipProfileWriteRef.current = true;
      setProfile(readEmploymentProfile());
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
  }, []);
  useEffect(() => {
    if (skipProfileWriteRef.current) {
      skipProfileWriteRef.current = false;
      return;
    }
    try {
      localStorage.setItem(EMPLOYMENT_PROFILE_KEY, JSON.stringify(profile));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setSaved(true);
    } catch {
      setSaved(false);
    }
  }, [profile]);
  const update = <K extends keyof EmploymentProfile,>(key: K, value: EmploymentProfile[K]) =>
    setProfile(prev => {
      const next: EmploymentProfile = { ...prev, [key]: value, updatedAt: new Date().toISOString() };
      if (key === 'contractType' && value === 'unlimited' && prev.terminationReason === 'expiry') {
        next.terminationReason = 'resignation';
      }
      if ((key === 'vacationStart' || key === 'vacationEnd')) {
        const vStart = key === 'vacationStart' ? String(value) : prev.vacationStart;
        const vEnd = key === 'vacationEnd' ? String(value) : prev.vacationEnd;
        if (isValidIsoDate(vStart) && isValidIsoDate(vEnd) && vEnd >= vStart) {
          next.vacationDays = String(dateDaysBetween(vStart, vEnd) + 1);
        }
      }
      return next;
    });
  const addVacation = () => {
    const entry: EmploymentLeaveEntry = { id: 'leave-' + Date.now(), startDate: '', endDate: '', days: '0', type: 'annual' };
    setProfile(prev => ({ ...prev, vacations: [...(prev.vacations || []), entry], updatedAt: new Date().toISOString() }));
  };
  const updateVacation = (id: string, patch: Partial<EmploymentLeaveEntry>) => setProfile(prev => ({
    ...prev,
    vacations: (prev.vacations || []).map(item => {
      if (item.id !== id) return item;
      const next = { ...item, ...patch };
      if (patch.startDate !== undefined || patch.endDate !== undefined) {
        if (isValidIsoDate(next.startDate) && isValidIsoDate(next.endDate) && next.endDate >= next.startDate) {
          let count = 0;
          for (let cursor = next.startDate; cursor <= next.endDate; cursor = addDaysToIsoDate(cursor, 1)) {
            const isOfficialHoliday = KUWAIT_OFFICIAL_HOLIDAYS.some(item => {
              const holidayDate = prev.officialHolidayOverrides?.[item.id] || item.startDate;
              return cursor === holidayDate;
            }) || (prev.vacations || []).some(item => item.type === 'official' && isValidIsoDate(item.startDate) && isValidIsoDate(item.endDate) && cursor >= item.startDate && cursor <= item.endDate);
            if (new Date(cursor + 'T12:00:00Z').getUTCDay() !== 5 && !isOfficialHoliday) count += 1;
          }
          next.days = String(count);
        }
      }
      return next;
    }),
    updatedAt: new Date().toISOString(),
  }));
  const removeVacation = (id: string) => setProfile(prev => ({
    ...prev, vacations: (prev.vacations || []).filter(item => item.id !== id), updatedAt: new Date().toISOString(),
  }));
  const updateOfficialHolidayDate = (id: string, date: string) => setProfile(prev => ({
    ...prev,
    officialHolidayOverrides: { ...(prev.officialHolidayOverrides || {}), [id]: date },
    updatedAt: new Date().toISOString(),
  }));
  const basicSalaryAmount = Math.max(0, parseFlexibleNumber(profile.basicSalary || 0));
  const fixedAllowancesAmount = Math.max(0, parseFlexibleNumber(profile.fixedAllowances || 0));
  const wage = sumMoneyValues([basicSalaryAmount, fixedAllowancesAmount]);
  const cardSummary = computeCreditCardSummary(readCreditCardStore(), [...(all.commitments || []), ...(all.salary || [])]);
  const cash = useMemo(() => {
    const result: Record<string, number> = {};
    const moneyRows = (all.money || []).filter(row => !row.isDemo);
    const balances = computeAccountBalances(moneyRows as unknown as FinanceRecord[]);
    for (const account of moneyRows.filter(row => row.kind === 'bank' || row.kind === 'cash')) addCurrency(result, account.currency || 'KWD', balances[account.id] || 0);
    return result;
  }, [all.money]);
  const addProjectedCurrency = (target: Record<string, number>, currency: string, amount: number) => {
    if (currency === 'EGP' && egpToKwd && Number.isFinite(egpToKwd) && egpToKwd > 0) {
      addCurrency(target, 'KWD', amount * egpToKwd);
      return;
    }
    addCurrency(target, currency || 'KWD', amount);
  };
  const detailNum = (amount: number, digits = 3) => new Intl.NumberFormat('en-KW', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  const projection = useMemo(() => {
    const income: Record<string, number> = {};
    const dueCommitments: Record<string, number> = {};
    const futureCommitments: Record<string, number> = {};
    const dueInstallments: Record<string, number> = {};
    const outstandingInstallments: Record<string, number> = {};
    const incomeDetails: { id: string; label: string; basis: string; amount: number }[] = [];
    const commitmentDetails: { id: string; label: string; basis: string; amount: number }[] = [];
    const detailAmountKwd = (currency: string, amount: number) => currency === 'EGP' && egpToKwd && egpToKwd > 0 ? amount * egpToKwd : currency === 'KWD' ? amount : 0;
    const addDetail = (target: typeof incomeDetails, id: string, label: string, basis: string, currency: string, amount: number) => {
      const amountKwd = detailAmountKwd(currency || 'KWD', amount);
      if (amountKwd > 0) target.push({ id, label: label || id, basis, amount: amountKwd });
    };
    const todayDate = today();
    const end = profile.scenario === 'leave' ? (profile.vacationStart || profile.travelDate) : profile.travelDate;
    // Include every planned income source, not only rows stored in the Salary section.
    // Pending income ledger entries are included; posted income is already reflected in cash balances.
    const incomeRows = [...new Map([
      ...(all.salary || []).filter(row => !row.isDemo && row.plannerType === 'income'),
      ...(all.commitments || []).filter(row => !row.isDemo && row.plannerType === 'income'),
      ...(all.installments || []).filter(row => !row.isDemo && row.plannerType === 'income'),
      ...(all.money || []).filter(row => !row.isDemo && row.kind === 'income' && ['pending', 'expected', 'upcoming', 'active', 'due'].includes(row.status) && !row.sourceSalaryId && !row.sourceInstallmentId && !row.sourceDownPaymentId && !row.sourceCardMoveId)
    ].map(row => [row.id, row] as const)).values()];
    const salaryRows = incomeRows;
    const isSalaryRow = (row: RecordItem) => /راتب|salary|wage/i.test([row.title, row.plannerCategory, row.category].filter(Boolean).join(' '));
    const leaveMonthEnd = profile.scenario === 'leave' && isValidIsoDate(profile.vacationStart)
      ? (() => { const year = Number(profile.vacationStart.slice(0,4)); const month = Number(profile.vacationStart.slice(5,7)); const last = new Date(year, month, 0).getDate(); return year + '-' + String(month).padStart(2,'0') + '-' + String(last).padStart(2,'0'); })()
      : end;
    for (const row of salaryRows) {
      const isSalary = isSalaryRow(row);
      const rowEnd = profile.scenario === 'leave' && isSalary ? leaveMonthEnd : end;
      const recurrence = row.recurrence || 'once';
      const start = row.startDate || row.date;
      if (!start || start > rowEnd || (row.endDate && row.endDate < todayDate) || ['closed', 'disposed', 'cancelled', 'canceled'].includes(String(row.status || '').toLowerCase())) continue;
      const dueDates: string[] = [];
      if (recurrence === 'once') {
        const oneTimeDate = row.date || start;
        if (oneTimeDate >= todayDate && oneTimeDate <= rowEnd) dueDates.push(oneTimeDate);
      } else {
        const cursor = new Date(start + 'T12:00:00');
        const stop = new Date(rowEnd + 'T12:00:00');
        let guard = 0;
        while (cursor <= stop && guard++ < 600) {
          const due = new Date(cursor.getFullYear(), cursor.getMonth(), Math.min(row.dueDay || Number(start.slice(-2)) || 1, new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()));
          const iso = [due.getFullYear(), String(due.getMonth()+1).padStart(2,'0'), String(due.getDate()).padStart(2,'0')].join('-');
          if (iso >= todayDate && iso <= rowEnd && (!row.endDate || iso <= row.endDate)) dueDates.push(iso);
          if (recurrence === 'yearly') cursor.setFullYear(cursor.getFullYear()+1); else cursor.setMonth(cursor.getMonth()+1);
        }
      }
      const eligibleIncomeDates = dueDates.filter(due => {
        const occurrence = row.occurrences?.[due.slice(0,7)];
        return occurrence?.status !== 'received' && !(recurrence === 'once' && ['received', 'paid', 'completed', 'done'].includes(String(row.status || '').toLowerCase()));
      });
      eligibleIncomeDates.forEach(() => addProjectedCurrency(income, row.currency || 'KWD', parseFlexibleNumber(row.amount || 0)));
      if (eligibleIncomeDates.length) {
        const unit = parseFlexibleNumber(row.amount || 0);
        const currency = row.currency || 'KWD';
        const unitKwd = detailAmountKwd(currency, unit);
        const fxNote = currency === 'EGP' ? text(' (محوّل من جنيه مصري)',' (converted from EGP)') : '';
        const basis = recurrence === 'once'
          ? `${eligibleIncomeDates[0]} · ${detailNum(unitKwd)} KWD${fxNote}`
          : `${detailNum(unitKwd)} KWD × ${eligibleIncomeDates.length} ${recurrence === 'yearly' ? text('دفعة سنوية','annual payments') : text('شهر','months')}${fxNote}`;
        addDetail(incomeDetails, row.id, row.title, basis, currency, unit * eligibleIncomeDates.length);
      }
    }
    if (wage > 0) {
      const targetAnchor = profile.scenario === 'leave' ? (isValidIsoDate(profile.vacationStart) ? profile.vacationStart : end) : end;
      const targetMonth = targetAnchor.slice(0,7);
      if (/^\d{4}-\d{2}$/.test(targetMonth)) {
        const monthCursor = new Date(todayDate.slice(0,7) + '-01T12:00:00');
        const monthStop = new Date(targetMonth + '-01T12:00:00');
        let monthGuard = 0;
        while (monthCursor <= monthStop && monthGuard++ < 240) {
          const month = monthCursor.getFullYear() + '-' + String(monthCursor.getMonth()+1).padStart(2,'0');
          const hasPlannedSalary = salaryRows.some(row => {
            if (!isSalaryRow(row)) return false;
            const recurrence = row.recurrence || 'once';
            const startMonth = (row.startDate || row.date || '').slice(0,7);
            const endMonth = (row.endDate || '9999-12').slice(0,7);
            return recurrence === 'once' ? (row.date || '').slice(0,7) === month : recurrence === 'yearly'
              ? startMonth <= month && endMonth >= month && (row.startDate || row.date || '').slice(5,7) === month.slice(5,7)
              : startMonth <= month && endMonth >= month;
          });
          if (!hasPlannedSalary) {
            const year = monthCursor.getFullYear();
            const monthNumber = monthCursor.getMonth()+1;
            const lastDay = new Date(year, monthNumber, 0).getDate();
            const payday = year + '-' + String(monthNumber).padStart(2,'0') + '-' + String(Math.min(salaryDay, lastDay)).padStart(2,'0');
            const paydayLimit = profile.scenario === 'leave' && month === targetMonth ? leaveMonthEnd : end;
            if (payday >= todayDate && payday <= paydayLimit) {
              addCurrency(income, 'KWD', wage);
              const detail = incomeDetails.find(item => item.id === 'projected-base-wage');
              if (detail) {
                detail.amount += wage;
                const count = Number(detail.basis.match(/×\s*(\d+)/)?.[1] || 1) + 1;
                detail.basis = `${detailNum(wage)} × ${count} ${text('شهر','months')}`;
              } else {
                addDetail(incomeDetails, 'projected-base-wage', text('الراتب الشهري المتوقع','Expected monthly salary'), `${detailNum(wage)} × 1 ${text('شهر','months')}`, 'KWD', wage);
              }
            }
          }
          monthCursor.setMonth(monthCursor.getMonth()+1);
        }
      }
    }
    // Keep scheduled principal rows when the card summary excludes that scheduled portion; unscheduled card debt remains counted directly.
    const isCardPrincipalPlanRow = (row: RecordItem) => {
      if (isCardFeeRecord(row)) return false;
      const match = String(row.related || '').match(/^credit-card-obligation:([^:]+):(?:kfh-card-plan:|card-repayment-plan:)/);
      if (!match) return false;
      // Card principal is already represented by cardSummary when the card has a live balance.
      // If the card ledger is empty/zero but an active repayment schedule exists, keep its
      // scheduled principal rows so they are not silently dropped from the forecast.
      const card = cardSummary.cards.find(item => item.id === match[1]);
      return Boolean(card && card.outstanding > 0.0005 && !card.hasRepaymentPlan);
    };
    const activeGoalsForProjection = (all.goals || []).filter(row => !row.isDemo) as unknown as FinanceRecord[];
    const commitmentRows = removeOrphanedGoalPlanRows(
      [...new Map([
        ...(all.commitments || []).filter(row => row.plannerType !== 'income'),
        ...(all.salary || []).filter(row => row.plannerType === 'commitment'),
        ...(all.money || []).filter(row => row.kind === 'expense' && row.status === 'pending' && !row.sourceSalaryId && !row.sourceInstallmentId && !row.sourceDownPaymentId && !row.sourceCardMoveId && !row.sourceEgyptItemId && !row.sourceHouseholdItemId)
      ].filter(row => !row.isDemo && !isCardPrincipalPlanRow(row)).map(row => [row.id, row] as const)).values()] as unknown as FinanceRecord[],
      activeGoalsForProjection,
    ) as unknown as RecordItem[];
    for (const row of commitmentRows) {
      const recurrence = row.recurrence || 'once';
      const start = row.startDate || row.date;
      if (!start) continue;
      const dueDates: string[] = [];
      if (recurrence === 'once') {
        const oneTimeDate = row.date || start;
        if (oneTimeDate >= todayDate && oneTimeDate <= end) dueDates.push(oneTimeDate);
        else if (oneTimeDate > end && row.status !== 'paid') addProjectedCurrency(futureCommitments, row.currency || 'KWD', parseFlexibleNumber(row.amount || 0));
      } else {
        if (start > end) continue;
        const cursor = new Date(start + 'T12:00:00');
        const stop = new Date(end + 'T12:00:00');
        let guard = 0;
        while (cursor <= stop && guard++ < 600) {
          const due = new Date(cursor.getFullYear(), cursor.getMonth(), Math.min(row.dueDay || Number(start.slice(-2)) || 1, new Date(cursor.getFullYear(), cursor.getMonth()+1, 0).getDate()));
          const iso = [due.getFullYear(),String(due.getMonth()+1).padStart(2,'0'),String(due.getDate()).padStart(2,'0')].join('-');
          if (iso >= todayDate && (!row.endDate || iso <= row.endDate)) dueDates.push(iso);
          if (recurrence === 'yearly') cursor.setFullYear(cursor.getFullYear()+1); else cursor.setMonth(cursor.getMonth()+1);
        }
      }
      const eligibleCommitmentDates = dueDates.filter(due => {
        const occurrence = row.occurrences?.[due.slice(0,7)];
        return !(row.status === 'paid' && recurrence === 'once') && occurrence?.status !== 'paid';
      });
      eligibleCommitmentDates.forEach(() => addProjectedCurrency(dueCommitments, row.currency || 'KWD', parseFlexibleNumber(row.amount || 0)));
      if (eligibleCommitmentDates.length) {
        const unit = parseFlexibleNumber(row.amount || 0);
        const currency = row.currency || 'KWD';
        const unitKwd = detailAmountKwd(currency, unit);
        const fxNote = currency === 'EGP' ? text(' (محوّل من جنيه مصري)',' (converted from EGP)') : '';
        const basis = recurrence === 'once'
          ? `${eligibleCommitmentDates[0]} · ${detailNum(unitKwd)} KWD${fxNote}`
          : `${detailNum(unitKwd)} KWD × ${eligibleCommitmentDates.length} ${recurrence === 'yearly' ? text('دفعة سنوية','annual payments') : text('شهر','months')}${fxNote}`;
        addDetail(commitmentDetails, row.id, row.title, basis, currency, unit * eligibleCommitmentDates.length);
      }
    }
    const wealthAssets = (all.wealth || []).filter(item => !item.isDemo) as unknown as FinanceRecord[];
    for (const row of (all.installments || []).filter(item => !item.isDemo && item.plannerType !== 'income' && item.status !== 'paid' && item.status !== 'completed')) {
      const { share } = resolveInstallmentOwnerShare(row as unknown as FinanceRecord, wealthAssets);
      const amount = computeInstallmentOwnerAmounts(row as unknown as FinanceRecord, share).ownerRemaining;
      if (amount <= 0) continue;
      addProjectedCurrency(outstandingInstallments, row.currency || 'KWD', amount);
      if (row.date && row.date <= end) {
        addProjectedCurrency(dueInstallments, row.currency || 'KWD', amount);
        const installmentCurrency = row.currency || 'KWD';
        const installmentKwd = detailAmountKwd(installmentCurrency, amount);
        const installmentFxNote = installmentCurrency === 'EGP' ? text(' (محوّل من جنيه مصري)',' (converted from EGP)') : '';
        addDetail(commitmentDetails, `installment-${row.id}`, row.title, `${row.date} · ${detailNum(installmentKwd)} KWD${installmentFxNote}`, installmentCurrency, amount);
      }
    }
    addCurrency(dueCommitments, 'KWD', cardSummary.totalDue);
    // Keep the total in the KPI, but expose the per-card contribution in the breakdown
    // so unexpected active cards or amounts can be traced without changing any ledger data.
    cardSummary.cards
      .filter(card => card.active && card.due > 0.0005)
      .forEach(card => addDetail(
        commitmentDetails,
        'credit-card-due:' + card.id,
        text('مستحق بطاقة ','Card due: ') + card.bank,
        text('المستحق المباشر بعد خصم أصل الجداول النشطة','Direct due after active scheduled principal'),
        'KWD',
        card.due
      ));
    addCurrency(outstandingInstallments, 'KWD', cardSummary.totalOutstanding);
    return { income, dueCommitments, futureCommitments, dueInstallments, outstandingInstallments, incomeDetails, commitmentDetails };
  }, [all.money, all.salary, all.commitments, all.installments, all.wealth, all.goals, salaryDay, profile.scenario, profile.travelDate, profile.vacationStart, profile.wage, egpToKwd, cardSummary.totalDue, cardSummary.totalOutstanding]);
  const employmentEndDate = profile.scenario === 'leave' ? (profile.vacationEnd || profile.vacationStart || profile.travelDate) : profile.travelDate;
  const effectiveTerminationReason = profile.contractType === 'unlimited' && profile.terminationReason === 'expiry'
    ? 'resignation'
    : profile.terminationReason;
  const domainProfile = useMemo(() => ({
    serviceStartDate: profile.serviceStartDate,
    contractType: profile.contractType,
    separationType: (effectiveTerminationReason === 'employer' ? 'employer_termination' : effectiveTerminationReason === 'expiry' ? 'contract_expiry' : 'resignation') as 'resignation' | 'employer_termination' | 'contract_expiry',
    monthlyWage: String(wage),
    basicSalary: profile.basicSalary,
    fixedAllowances: profile.fixedAllowances,
    annualLeaveBalance: profile.leaveBalance,
    leaveBalanceDate: profile.leaveBalanceDate,
    vacationStart: profile.vacationStart,
    vacationEnd: profile.vacationEnd,
    vacationDays: profile.vacationDays,
    vacations: profile.vacations || [],
    noticeMonths: '3',
    noticeWorkedMonths: profile.noticeMonthsServed,
    targetEndDate: employmentEndDate,
  }), [profile, effectiveTerminationReason, employmentEndDate, wage]);
  const entitlements = useMemo(() => computeEmploymentEntitlements(domainProfile, today()), [domainProfile]);
  const durationParts = useMemo(
    () => formatServiceDurationParts(entitlements.serviceStartDate, entitlements.employmentEndDate),
    [entitlements.serviceStartDate, entitlements.employmentEndDate]
  );
  const milestoneHint = useMemo(
    () => profile.scenario === 'termination' ? computeNextResignationMilestone(domainProfile, entitlements, today()) : null,
    [profile.scenario, domainProfile, entitlements]
  );
  const indemnityReviewRequired = entitlements.indemnityReviewRequired;
  const indemnity = entitlements.indemnity;
  const noticeDeduction = profile.scenario === 'termination' ? entitlements.noticeDeduction : 0;
  const netIndemnity = profile.scenario === 'termination' ? entitlements.netIndemnity : 0;
  const remainingLeave = entitlements.projectedLeaveDays;
  const leaveCash = entitlements.leaveEncashment;
  const totalSettlement = profile.scenario === 'termination' ? entitlements.totalEstimatedSettlement : 0;
  const visibleWarnings = entitlements.validationWarnings.filter(w =>
    w.code !== 'invalid_wage' || wage > 0
  );
  const vacationDaysIgnoredHint = (profile.vacations || []).some(item => parseFlexibleNumber(item.days || 0) > 0 && !isValidIsoDate(item.startDate));
  const projectedCash: Record<string, number> = { ...cash };
  for (const [cur, amount] of Object.entries(projection.income)) addCurrency(projectedCash, cur, amount);
  for (const [cur, amount] of Object.entries(projection.dueCommitments)) addCurrency(projectedCash, cur, -amount);
  for (const [cur, amount] of Object.entries(projection.dueInstallments)) addCurrency(projectedCash, cur, -amount);
  if (profile.scenario === 'termination') {
    addCurrency(projectedCash, 'KWD', totalSettlement);
  }
  const cashAfterCloseAll: Record<string, number> = { ...projectedCash };
  for (const cur of new Set([...Object.keys(projectedCash), ...Object.keys(projection.outstandingInstallments), ...Object.keys(projection.futureCommitments)])) {
    const cardOutstanding = cur === 'KWD' ? cardSummary.totalOutstanding : 0;
    const cardDue = cur === 'KWD' ? cardSummary.totalDue : 0;
    const futureInstallments = Math.max(0, sumMoneyValues([projection.outstandingInstallments[cur] || 0, -cardOutstanding, -(projection.dueInstallments[cur] || 0)]));
    const remainingCardDebt = Math.max(0, sumMoneyValues([cardOutstanding, -cardDue, -cardSummary.totalScheduledPrincipalOutstanding]));
    addCurrency(cashAfterCloseAll, cur, -sumMoneyValues([futureInstallments, remainingCardDebt, projection.futureCommitments[cur] || 0]));
  }
  const format = (amount: number, currency = 'KWD') =>
    new Intl.NumberFormat('en-KW', {
      minimumFractionDigits: currency === 'KWD' ? 3 : 2,
      maximumFractionDigits: currency === 'KWD' ? 3 : 2,
    }).format(amount) + ' ' + currency;
  const formatNum = (amount: number, digits = 3) =>
    new Intl.NumberFormat('en-KW', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  const activeCurrencies = useMemo(() => {
    const set = new Set<string>(['KWD']);
    for (const bucket of [cash, projection.income, projection.dueCommitments, projection.dueInstallments, projection.futureCommitments, projection.outstandingInstallments]) {
      for (const [cur, val] of Object.entries(bucket)) {
        if (Math.abs(val || 0) >= 0.0005) set.add(cur);
      }
    }
    return Array.from(set);
  }, [cash, projection]);
  const formatDurationLabel = () => {
    if (!entitlements.serviceStartDate) return '—';
    const { years, months, days } = durationParts;
    if (rtl) {
      const parts: string[] = [];
      if (years > 0) parts.push(years === 1 ? 'سنة' : years === 2 ? 'سنتان' : `${years} ${years <= 10 ? 'سنوات' : 'سنة'}`);
      if (months > 0) parts.push(months === 1 ? 'شهر' : months === 2 ? 'شهران' : `${months} ${months <= 10 ? 'أشهر' : 'شهراً'}`);
      if (!parts.length) parts.push(`${days} يوم`);
      return parts.join(' و ');
    }
    const parts: string[] = [];
    if (years > 0) parts.push(`${years}y`);
    if (months > 0) parts.push(`${months}m`);
    if (!parts.length) parts.push(`${days}d`);
    return parts.join(' ');
  };
  const ratioLabel = (() => {
    if (profile.scenario === 'leave') return text('الخدمة مستمرة', 'Employment continues');
    if (indemnityReviewRequired) return text('مراجعة المادة 47', 'Article 47 review');
    if (entitlements.indemnityFactor === 0) return text('0% (أقل من 3 سنوات)', '0% (under 3 yrs)');
    if (entitlements.indemnityFactor === 0.5) return text('50% (3 إلى 5 سنوات)', '50% (3–5 yrs)');
    if (Math.abs(entitlements.indemnityFactor - 2 / 3) < 0.01) return text('66.7% (5 إلى 10 سنوات)', '66.7% (5–10 yrs)');
    return text('100% (استحقاق كامل)', '100% (full)');
  })();
  const contractLabel = profile.contractType === 'fixed' ? text('محدد المدة', 'Fixed term') : text('غير محدد المدة', 'Unlimited');
  const kwdProjected = projectedCash.KWD || 0;
  const kwdAfterCloseAll = cashAfterCloseAll.KWD || 0;

  return <div className="eos-page">
    <div className="eos-scenario-bar" role="tablist" aria-label={text('نوع التخطيط','Planning scenario')}>
      <button
        type="button"
        role="tab"
        aria-selected={profile.scenario === 'termination'}
        className={'eos-scenario-tab' + (profile.scenario === 'termination' ? ' is-active' : '')}
        onClick={() => update('scenario', 'termination')}
      >
        {text('إنهاء خدمة نهائي','Permanent end of service')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={profile.scenario === 'leave'}
        className={'eos-scenario-tab' + (profile.scenario === 'leave' ? ' is-active' : '')}
        onClick={() => update('scenario', 'leave')}
      >
        {text('إجازة سنوية والعودة','Annual leave & return')}
      </button>
    </div>

    <div className="sp-kpi-grid">
      <article className="sp-kpi-card">
        <span className="sp-kpi-label">{profile.scenario === 'termination' ? text('صافي المستحقات التقديرية','Net estimated settlement') : text('قيمة رصيد الإجازات','Leave balance value')}</span>
        <strong className="sp-kpi-val is-bronze">
          {profile.scenario === 'termination'
            ? (indemnityReviewRequired ? formatNum(leaveCash) : formatNum(totalSettlement))
            : formatNum(leaveCash)}
        </strong>
        <span className="sp-kpi-sub">
          {profile.scenario === 'termination'
            ? (indemnityReviewRequired ? text('بدل إجازات فقط · المكافأة للمراجعة','Leave only · review indemnity') : text('مكافأة + إجازات (د.ك)','Indemnity + leave (KWD)'))
            : text('للمرجع فقط · الخدمة مستمرة','Reference only · active service')}
        </span>
      </article>
      <article className="sp-kpi-card">
        <span className="sp-kpi-label">{text('صافي السيولة المتوقعة','Projected net liquidity')}</span>
        <strong className={'sp-kpi-val ' + (kwdProjected < 0 ? 'is-negative' : 'is-ink')}>{formatNum(kwdProjected)}</strong>
        <span className="sp-kpi-sub">{text('بالدينار الكويتي حتى ','KWD through ')}{employmentEndDate || '—'}</span>
      </article>
      <article className="sp-kpi-card">
        <span className="sp-kpi-label">{text('مدة الخدمة الفعلية','Service duration')}</span>
        <strong className="sp-kpi-val is-ink eos-kpi-text">{formatDurationLabel()}</strong>
        <span className="sp-kpi-sub">{ratioLabel}</span>
      </article>
      <article className="sp-kpi-card">
        <span className="sp-kpi-label">{text('رصيد الإجازات المتوقع','Projected leave balance')}</span>
        <strong className="sp-kpi-val is-bronze">{formatNum(remainingLeave, 1)}</strong>
        <span className="sp-kpi-sub">{text('يوم · قيمة اليوم ','days · daily ')}{formatNum(entitlements.dailyWage)}</span>
      </article>
    </div>

    <section className="sp-cashflow-card" aria-label={text('ملخص القرار المالي','Financial decision overview')}>
      <div className="sp-cashflow-head">
        <h2>{profile.scenario === 'termination' ? text('ملخص التصفية والسيولة','Settlement & liquidity overview') : text('ملخص السيولة قبل السفر','Pre-travel liquidity overview')}</h2>
        <p className="sp-cashflow-sub">
          {profile.scenario === 'termination'
            ? text('مقارنة السيولة عند الموعد مقابل الصافي بعد إغلاق كل الأقساط والبطاقات المسجلة.','Projected cash at termination vs. net cash after closing all installments and cards.')
            : text('السيولة المتاحة حتى بداية الإجازة مع راتب شهر الإجازة كمرجع.','Available liquidity through vacation start with leave-month salary reference.')}
        </p>
      </div>
      <div className="sp-cashflow-rows">
        <div className="sp-cashflow-split">
          <div className="sp-cashflow-col">
            <span className="sp-cashflow-col-label">{profile.scenario === 'termination' ? text('السيولة المتوقعة - KWD','Projected cash - KWD') : text('الكاش المتوقع قبل السفر - KWD','Expected cash before travel - KWD')}</span>
            <strong className={'sp-cashflow-val is-bronze' + (kwdProjected < 0 ? ' is-negative' : '')}>{formatNum(kwdProjected)}</strong>
            <span className="sp-cashflow-formula">
              {profile.scenario === 'termination'
                ? text('شامل المستحقات بعد الالتزامات المستحقة','Includes settlement after due bills')
                : text('كاش حالي + دخل متوقع − التزامات مستحقة','Current cash + income − due bills')}
            </span>
          </div>
          <div className="sp-cashflow-col">
            <span className="sp-cashflow-col-label">{profile.scenario === 'termination' ? text('بعد إغلاق كل الأقساط والبطاقات','After closing all installments & cards') : text('راتب شهر الإجازة (للمرجع)','Leave month salary (reference)')}</span>
            <strong className={'sp-cashflow-val is-ink' + (profile.scenario === 'termination' && kwdAfterCloseAll < 0 ? ' is-negative' : '')}>
              {profile.scenario === 'termination' ? formatNum(kwdAfterCloseAll) : formatNum(wage)}
            </strong>
            <span className="sp-cashflow-formula">
              {profile.scenario === 'termination'
                ? text('بعد خصم كامل المديونيات المتبقية','After settling remaining balances')
                : text('لا يُضاف مرتين على الدخل المتوقع','Not double-counted in income')}
            </span>
          </div>
        </div>
      </div>
      <div className="sp-cashflow-bar" aria-hidden="true" />
    </section>

    <section className="eos-card">
      <div className="eos-card-head">
        <div>
          <h3>{text('بيانات العقد والراتب','Contract & salary details')}</h3>
          <p>{saved ? text('محفوظة تلقائياً ومزامنة مع حسابك','Automatically saved & synced') : text('تعذر الحفظ على الجهاز','Could not save locally')}</p>
        </div>
        <button
          type="button"
          className={coreEditing ? 'eos-btn-primary' : 'eos-btn-secondary'}
          onClick={() => setCoreEditing(prev => !prev)}
        >
          {coreEditing ? text('حفظ','Save') : text('تعديل','Edit')}
        </button>
      </div>
      {!coreEditing ? (
        <div className="eos-summary-strip">
          <div className="eos-summary-item">
            <span>{text('بداية الخدمة','Service start')}</span>
            <strong>{profile.serviceStartDate || '—'}</strong>
          </div>
          <div className="eos-summary-item">
            <span>{text('الأجر الشهري الشامل','Monthly wage')}</span>
            <strong className="eos-num">{wage > 0 ? format(wage, 'KWD') : '—'}</strong>
          </div>
          <div className="eos-summary-item">
            <span>{text('الراتب الأساسي','Basic salary')}</span>
            <strong className="eos-num">{profile.basicSalary ? format(parseFlexibleNumber(profile.basicSalary), 'KWD') : '—'}</strong>
          </div>
          <div className="eos-summary-item">
            <span>{text('إجمالي البدلات','Total allowances')}</span>
            <strong className="eos-num">{profile.fixedAllowances ? format(parseFlexibleNumber(profile.fixedAllowances), 'KWD') : '—'}</strong>
          </div>
          <div className="eos-summary-item">
            <span>{text('نوع العقد','Contract')}</span>
            <strong>{contractLabel}</strong>
          </div>
        </div>
      ) : (
        <div className="eos-form-grid">
          <label className="eos-field">
            <span>{text('تاريخ بداية العمل','Employment start date')}</span>
            <input type="date" value={profile.serviceStartDate} onChange={e => update('serviceStartDate', e.target.value)} />
          </label>
          <label className="eos-field">
            <span>{text('الأجر الشهري الشامل (د.ك) — محسوب تلقائيًا','Total monthly remuneration (KWD) — calculated automatically')}</span>
            <input inputMode="decimal" value={formatNum(wage)} readOnly aria-readonly="true" />
            <small>{text('مجموع الراتب الأساسي وإجمالي البدلات','Basic salary plus total allowances')}</small>
          </label>
          <label className="eos-field">
            <span>{text('الراتب الأساسي (د.ك)','Basic salary (KWD)')}</span>
            <input inputMode="decimal" value={profile.basicSalary} onChange={e => update('basicSalary', e.target.value)} placeholder="0.000" />
          </label>
          <label className="eos-field">
            <span>{text('إجمالي البدلات الشهرية (د.ك)','Total monthly allowances (KWD)')}</span>
            <input inputMode="decimal" value={profile.fixedAllowances} onChange={e => update('fixedAllowances', e.target.value)} placeholder="0.000" />
          </label>
          <label className="eos-field eos-field-full">
            <span>{text('نوع العقد','Contract type')}</span>
            <select value={profile.contractType} onChange={e => update('contractType', e.target.value as EmploymentProfile['contractType'])}>
              <option value="unlimited">{text('عقد غير محدد المدة','Unlimited contract')}</option>
              <option value="fixed">{text('عقد محدد المدة','Fixed-term contract')}</option>
            </select>
          </label>
        </div>
      )}
    </section>

    <section className="eos-card">
      <div className="eos-card-head">
        <div>
          <h3>{profile.scenario === 'termination' ? text('تفاصيل إنهاء الخدمة','Termination details') : text('تاريخ السفر والإجازة','Travel & leave dates')}</h3>
          <p>{profile.scenario === 'termination' ? text('عدّل التاريخ أو السبب للمقارنة الفورية بين السيناريوهات','Adjust date or reason to compare scenarios instantly') : text('حدد تاريخ السفر لحساب السيولة ورصيد الإجازات حتى العودة','Set travel dates to estimate cash and remaining leave')}</p>
        </div>
      </div>
      <div className="eos-form-grid">
        <label className="eos-field">
          <span>{profile.scenario === 'termination' ? text('تاريخ نهاية الخدمة المستهدف','Target end date') : text('تاريخ السفر','Travel date')}</span>
          <input type="date" value={profile.travelDate} onChange={e => update('travelDate', e.target.value)} />
        </label>
        {profile.scenario === 'termination' && (
          <label className="eos-field">
            <span>{text('سبب انتهاء الخدمة','Reason for separation')}</span>
            <select value={effectiveTerminationReason} onChange={e => update('terminationReason', e.target.value as EmploymentProfile['terminationReason'])}>
              <option value="resignation">{profile.contractType === 'fixed' ? text('استقالة قبل نهاية العقد','Early resignation') : text('استقالة من جانبي','Employee resignation')}</option>
              {profile.contractType === 'fixed' && <option value="expiry">{text('انتهاء مدة العقد المحدد','Fixed-term expiry')}</option>}
              <option value="employer">{text('إنهاء من صاحب العمل','Employer termination')}</option>
            </select>
          </label>
        )}
        {profile.scenario === 'termination' && profile.contractType === 'unlimited' && effectiveTerminationReason === 'resignation' && (
          <label className="eos-field eos-field-full">
            <span>{text('أشهر مهلة الإخطار المستوفاة (المطلوب قانوناً 3 أشهر)','Notice months served (3 months required)')}</span>
            <input inputMode="decimal" value={profile.noticeMonthsServed} onChange={e => update('noticeMonthsServed', e.target.value)} />
          </label>
        )}
      </div>
      {milestoneHint && milestoneHint.additionalIndemnity > 0 && (
        <div className="eos-insight">
          <p>
            {text(
              `إذا انتظرت حتى ${milestoneHint.milestoneDate} لإتمام ${milestoneHint.targetYears} سنوات (متبقي ${milestoneHint.daysRemaining} يوماً)، ترتفع نسبة الاستحقاق إلى ${milestoneHint.targetFactor === 1 ? '100%' : milestoneHint.targetFactor === 0.5 ? '50%' : '66.7%'} وتزيد مكافأتك بمقدار ${format(milestoneHint.additionalIndemnity, 'KWD')}.`,
              `Waiting until ${milestoneHint.milestoneDate} to reach ${milestoneHint.targetYears} years (${milestoneHint.daysRemaining} days left) raises your tier to ${milestoneHint.targetFactor === 1 ? '100%' : milestoneHint.targetFactor === 0.5 ? '50%' : '66.7%'} and adds ${format(milestoneHint.additionalIndemnity, 'KWD')}.`
            )}
          </p>
          <button type="button" className="eos-inline-link" onClick={() => update('travelDate', milestoneHint.milestoneDate)}>
            {text('جرّب هذا التاريخ','Try this date')}
          </button>
        </div>
      )}
    </section>

    <section className="eos-card">
      <div className="eos-card-head">
        <div>
          <h3>{text('رصيد الإجازات السنوية','Annual leave balance')}</h3>
          <p>{text('سجل متعدد للإجازات السنوية والرسمية؛ الجمعة لا تخصم من رصيد الإجازة السنوية','Multiple annual and official leave records; Fridays are excluded from annual leave deduction')}</p>
        </div>
        <button type="button" className="eos-btn-secondary" onClick={addVacation}>{text('إضافة إجازة','Add leave')}</button>
      </div>
      <div className="eos-form-grid">
        <label className="eos-field">
          <span>{text('رصيد الإجازات الحالي (يوم)','Current leave balance (days)')}</span>
          <input inputMode="decimal" value={profile.leaveBalance} onChange={e => update('leaveBalance', e.target.value)} />
        </label>
        <label className="eos-field">
          <span>{text('تاريخ الرصيد المسجّل','Balance reference date')}</span>
          <input type="date" value={profile.leaveBalanceDate} onChange={e => update('leaveBalanceDate', e.target.value)} />
        </label>
      </div>
      {(profile.vacations || []).map((leave, index) => (
        <div className="eos-form-grid" key={leave.id} style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line, #ddd)' }}>
          <div className="eos-field eos-field-full" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>{text('الإجازة','Leave')} #{index + 1}</strong>
            <button type="button" className="eos-inline-link" onClick={() => removeVacation(leave.id)}>{text('حذف السجل','Remove record')}</button>
          </div>
          <label className="eos-field">
            <span>{text('نوع الإجازة','Leave type')}</span>
            <select value={leave.type} onChange={e => updateVacation(leave.id, { type: e.target.value as EmploymentLeaveEntry['type'] })}>
              <option value="annual">{text('سنوية','Annual')}</option>
              <option value="official">{text('رسمية مدفوعة','Official paid holiday')}</option>
            </select>
          </label>
          <label className="eos-field">
            <span>{text('عدد الأيام','Days')}</span>
            <input inputMode="numeric" value={leave.days} onChange={e => updateVacation(leave.id, { days: e.target.value })} />
          </label>
          <label className="eos-field">
            <span>{text('تاريخ البداية','Start date')}</span>
            <input type="date" value={leave.startDate} onChange={e => updateVacation(leave.id, { startDate: e.target.value })} />
          </label>
          <label className="eos-field">
            <span>{text('تاريخ النهاية / العودة','End date / return')}</span>
            <input type="date" value={leave.endDate} onChange={e => updateVacation(leave.id, { endDate: e.target.value })} />
          </label>
        </div>
      ))}
      <div className="eos-field-full" style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line, #ddd)' }}>
        <strong>{text('جدول العطلات الرسمية في الكويت (2027–2030)','Kuwait official holidays (2027–2030)')}</strong>
        <p className="eos-field-hint">{text('التواريخ الدينية تقديرية وفق التقويم المتوقع وقد تتغير بقرار رسمي أو رؤية الهلال. تُستبعد تلقائيًا من رصيد الإجازة، وتظل أيامًا مدفوعة.','Religious dates are estimates and may change by official announcement or moon sighting. They are automatically excluded from annual leave balance and remain paid days.')}</p>
        <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 8 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr><th style={{ textAlign: 'start', padding: 7 }}>{text('التاريخ','Date')}</th><th style={{ textAlign: 'start', padding: 7 }}>{text('العطلة','Holiday')}</th><th style={{ textAlign: 'start', padding: 7 }}>{text('السنة','Year')}</th></tr></thead>
            <tbody>{KUWAIT_OFFICIAL_HOLIDAYS.map(item => <tr key={item.id} style={{ borderTop: '1px solid var(--line, #ddd)' }}>
              <td style={{ padding: 7, whiteSpace: 'nowrap' }}><input aria-label={text('تعديل تاريخ العطلة','Edit holiday date')} type="date" value={profile.officialHolidayOverrides?.[item.id] || item.startDate} onChange={e => updateOfficialHolidayDate(item.id, e.target.value)} style={{ maxWidth: 150 }} /></td><td style={{ padding: 7 }}>{item.name}</td><td style={{ padding: 7 }}>{(profile.officialHolidayOverrides?.[item.id] || item.startDate).slice(0, 4)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
      {vacationDaysIgnoredHint && <p className="eos-field-hint">{text('أدخل تاريخ بداية ونهاية كل إجازة حتى تدخل في حساب الرصيد.','Enter start and end dates for each leave record so it is included in the balance calculation.')}</p>}
    </section>

    {visibleWarnings.length > 0 && (
      <div className="eos-warning-box" role="status">
        {visibleWarnings.map(w => <div key={w.code}>{text(w.ar, w.en)}</div>)}
      </div>
    )}

    <section className="sp-budget-section" aria-label={text('تفاصيل حساب المستحقات','Entitlement calculation breakdown')}>
      <div className="sp-budget-head">
        <div className="sp-budget-title-group">
          <span className="sp-budget-kicker">{text('قانون العمل الكويتي رقم 6 لسنة 2010','KUWAIT LABOR LAW NO. 6 OF 2010')}</span>
          <h2>{text('تفاصيل حساب المستحقات','Entitlement Breakdown')}</h2>
          <span className="sp-budget-brand">{text('حساب تفصيلي بالدينار الكويتي (KWD)','Detailed calculation in KWD')}</span>
        </div>
      </div>
      <div className="sp-table-frame">
        <div className="sp-table-wrap">
          <table className="sp-table eos-table">
            <thead>
              <tr>
                <th className="sp-col-item">{text('البند','Component')}</th>
                <th>{text('الأساس / المعادلة','Basis')}</th>
                <th>{text('القيمة (د.ك)','Amount (KWD)')}</th>
              </tr>
            </thead>
            <tbody>
              <tr className="sp-row-opening">
                <th className="sp-col-item"><span className="sp-item-label"><span>{text('الأجر اليومي (المادة 51)','Daily wage (Art. 51)')}</span></span></th>
                <td className="eos-col-basis">{formatNum(wage)} ÷ 26</td>
                <td>{formatNum(entitlements.dailyWage)}</td>
              </tr>
              {profile.scenario === 'termination' ? <>
                <tr className="sp-row-income-item">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('مكافأة أول 5 سنوات','First 5 years indemnity')}</span></span></th>
                  <td className="eos-col-basis">{formatNum(entitlements.first5Years, 2)} {text('سنة × 15 يوماً','yrs × 15d')}</td>
                  <td>{formatNum(entitlements.first5Years * 15 * entitlements.dailyWage)}</td>
                </tr>
                {entitlements.remainingYears > 0 && (
                  <tr className="sp-row-income-item">
                    <th className="sp-col-item"><span className="sp-item-label"><span>{text('مكافأة ما بعد 5 سنوات','Years after first 5')}</span></span></th>
                    <td className="eos-col-basis">{formatNum(entitlements.remainingYears, 2)} {text('سنة × راتب كامل','yrs × 1 mo')}</td>
                    <td>{formatNum(entitlements.remainingYears * wage)}</td>
                  </tr>
                )}
                {entitlements.capApplied && (
                  <tr className="sp-row-income-item">
                    <th className="sp-col-item"><span className="sp-item-label"><span>{text('تطبيق السقف القانوني (18 شهراً)','18-month legal cap applied')}</span></span></th>
                    <td className="eos-col-basis">18 × {formatNum(wage)}</td>
                    <td>{formatNum(entitlements.grossIndemnity)}</td>
                  </tr>
                )}
                <tr className="sp-row-income-total">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('المكافأة المستحقة','Entitled indemnity')}</span></span></th>
                  <td className="eos-col-basis">{ratioLabel}</td>
                  <td>{indemnityReviewRequired ? text('للمراجعة','Review') : formatNum(indemnity)}</td>
                </tr>
                {noticeDeduction > 0 && (
                  <tr className="sp-row-expense-item">
                    <th className="sp-col-item"><span className="sp-item-label"><span>{text('خصم مهلة الإخطار غير المستوفاة','Unserved notice deduction')}</span></span></th>
                    <td className="eos-col-basis">{formatNum(entitlements.noticeShortfallMonths, 1)} {text('شهر × الراتب','mo × wage')}</td>
                    <td className="is-expense">−{formatNum(noticeDeduction)}</td>
                  </tr>
                )}
                <tr className="sp-row-income-item">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('بدل رصيد الإجازات','Unused annual leave cash')}</span></span></th>
                  <td className="eos-col-basis">
                    {formatNum(entitlements.leaveBalanceAtRef, 1)} + {formatNum(entitlements.accruedSinceRef, 1)}
                    {entitlements.leaveDaysUsed > 0 ? ` − ${formatNum(entitlements.leaveDaysUsed, 1)}` : ''} = {formatNum(remainingLeave, 1)} {text('يوم','d')}
                    <small>{text('قيمة اليوم للإجازات: ','Leave daily rate: ')}{formatNum(entitlements.dailyLeaveWage)} {text('د.ك (الأساسي ÷ 26)','KWD (basic ÷ 26)')}</small>
                  </td>
                  <td>{formatNum(leaveCash)}</td>
                </tr>
                <tr className="sp-row-net-total">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('صافي المستحقات التقديرية','Net estimated settlement')}</span></span></th>
                  <td className="eos-col-basis">{indemnityReviewRequired ? text('بدون مكافأة (مراجعة العقد)','Excl. indemnity review') : text('صافي المكافأة + بدل الإجازات','Net indemnity + leave')}</td>
                  <td>{formatNum(indemnityReviewRequired ? leaveCash : sumMoneyValues([netIndemnity, leaveCash]))}</td>
                </tr>
              </> : <>
                <tr className="sp-row-income-item">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('رصيد الإجازات المتوقع','Projected leave balance')}</span></span></th>
                  <td className="eos-col-basis">
                    {formatNum(entitlements.leaveBalanceAtRef, 1)} + {formatNum(entitlements.accruedSinceRef, 1)}
                    {entitlements.leaveDaysUsed > 0 ? ` − ${formatNum(entitlements.leaveDaysUsed, 1)}` : ''} = {formatNum(remainingLeave, 1)} {text('يوم','d')}
                  </td>
                  <td>{formatNum(leaveCash)}</td>
                </tr>
                <tr className="sp-row-net-total">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('مكافأة نهاية الخدمة','End-of-service indemnity')}</span></span></th>
                  <td className="eos-col-basis">{text('الخدمة مستمرة ولا تُصرف في الإجازة','Not paid during active leave')}</td>
                  <td>0.000</td>
                </tr>
              </>}
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section className="sp-budget-section" aria-label={text('تقدير السيولة عند الموعد','Projected liquidity on target date')}>
      <div className="sp-budget-head">
        <div className="sp-budget-title-group">
          <span className="sp-budget-kicker">{text('التدفق النقدي المتوقع','PROJECTED LIQUIDITY')}</span>
          <h2>{text('تقدير السيولة عند الموعد','Liquidity at Target Date')}</h2>
          <span className="sp-budget-brand">{employmentEndDate || today()}</span>
        </div>
      </div>
      <div className="sp-table-frame">
        <div className="sp-table-wrap">
          <table className="sp-table eos-table">
            <thead>
              <tr>
                <th className="sp-col-item">{text('البند','Item')}</th>
                {activeCurrencies.map(cur => <th key={cur}>{cur}</th>)}
              </tr>
            </thead>
            <tbody>
              <tr className="sp-row-opening">
                <th className="sp-col-item"><span className="sp-item-label"><span>{text('الكاش الحالي في الحسابات','Current account cash')}</span></span></th>
                {activeCurrencies.map(cur => <td key={cur}>{formatNum(cash[cur] || 0, cur === 'KWD' ? 3 : 2)}</td>)}
              </tr>
              <tr className="sp-row-income-item">
                <th className="sp-col-item"><span className="sp-item-label"><span>{text('رواتب وإيرادات متوقعة حتى الموعد','Expected income through date')}</span></span></th>
                {activeCurrencies.map(cur => <td key={cur}>{formatNum(projection.income[cur] || 0, cur === 'KWD' ? 3 : 2)}</td>)}
              </tr>
              {profile.scenario === 'termination' && (
                <tr className="sp-row-income-item">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('صافي مستحقات نهاية الخدمة والإجازات','Net settlement & leave cash')}</span></span></th>
                  {activeCurrencies.map(cur => <td key={cur}>{cur === 'KWD' ? formatNum(indemnityReviewRequired ? leaveCash : totalSettlement) : '—'}</td>)}
                </tr>
              )}
              <tr className="sp-row-expense-item">
                <th className="sp-col-item"><span className="sp-item-label"><span>{text('التزامات وأقساط مستحقة حتى الموعد','Commitments & installments due')}</span></span></th>
                {activeCurrencies.map(cur => {
                  const dueTotal = sumMoneyValues([projection.dueCommitments[cur] || 0, projection.dueInstallments[cur] || 0]);
                  return <td key={cur} className="is-expense">{dueTotal > 0 ? '−' + formatNum(dueTotal, cur === 'KWD' ? 3 : 2) : '0'}</td>;
                })}
              </tr>
              <tr className="sp-row-net-total">
                <th className="sp-col-item"><span className="sp-item-label"><span>{text('صافي السيولة المتوقعة','Projected net cash')}</span></span></th>
                {activeCurrencies.map(cur => {
                  const val = projectedCash[cur] || 0;
                  return <td key={cur} className={val < 0 ? 'is-negative' : ''}>{formatNum(val, cur === 'KWD' ? 3 : 2)}</td>;
                })}
              </tr>
              {profile.scenario === 'termination' && <>
                <tr className="sp-row-expense-item">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('إجمالي الأقساط والبطاقات المتبقية','Remaining unpaid installments & cards')}</span></span></th>
                  {activeCurrencies.map(cur => {
                    const cardOutstanding = cur === 'KWD' ? cardSummary.totalOutstanding : 0;
                    const cardDue = cur === 'KWD' ? cardSummary.totalDue : 0;
                    const futureInstallments = Math.max(0, sumMoneyValues([projection.outstandingInstallments[cur] || 0, -cardOutstanding, -(projection.dueInstallments[cur] || 0)]));
                    const remainingCardDebt = Math.max(0, sumMoneyValues([cardOutstanding, -cardDue, -cardSummary.totalScheduledPrincipalOutstanding]));
                    const closeAmount = sumMoneyValues([futureInstallments, remainingCardDebt, projection.futureCommitments[cur] || 0]);
                    return <td key={cur} className="is-expense">{closeAmount > 0 ? '−' + formatNum(closeAmount, cur === 'KWD' ? 3 : 2) : '0'}</td>;
                  })}
                </tr>
                <tr className="sp-row-income-total">
                  <th className="sp-col-item"><span className="sp-item-label"><span>{text('الصافي لو أغلقت كل الأقساط والبطاقات','Net after closing all debt')}</span></span></th>
                  {activeCurrencies.map(cur => {
                    const val = cashAfterCloseAll[cur] || 0;
                    return <td key={cur} className={val < 0 ? 'is-negative' : ''}>{formatNum(val, cur === 'KWD' ? 3 : 2)}</td>;
                  })}
                </tr>
              </>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="sp-budget-head" style={{ marginTop: 18 }}>
        <div className="sp-budget-title-group">
          <span className="sp-budget-kicker">{text('تفاصيل المبالغ الداخلة','INCOME BREAKDOWN')}</span>
          <h2>{text('تفاصيل الرواتب والإيرادات المتوقعة حتى الموعد','Expected salaries & income through target date')}</h2>
        </div>
      </div>
      <div className="sp-table-frame">
        <div className="sp-table-wrap">
          <table className="sp-table eos-table">
            <thead><tr><th className="sp-col-item">{text('البند','Item')}</th><th>{text('طريقة الحساب','Calculation')}</th><th>{text('الإجمالي (د.ك)','Total (KWD)')}</th></tr></thead>
            <tbody>
              {projection.incomeDetails.map(item => <tr key={item.id} className="sp-row-income-item"><th className="sp-col-item"><span className="sp-item-label"><span>{item.label}</span></span></th><td className="eos-col-basis">{item.basis}</td><td>{detailNum(item.amount)}</td></tr>)}
              <tr className="sp-row-income-total"><th className="sp-col-item">{text('الإجمالي','Total')}</th><td className="eos-col-basis">{text('إجمالي الإيرادات المحوّلة إلى الدينار الكويتي','All income converted to KWD')}</td><td>{detailNum(projection.incomeDetails.reduce((sum, item) => sum + item.amount, 0))}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="sp-budget-head" style={{ marginTop: 18 }}>
        <div className="sp-budget-title-group">
          <span className="sp-budget-kicker">{text('تفاصيل المبالغ الخارجة','COMMITMENTS BREAKDOWN')}</span>
          <h2>{text('تفاصيل الالتزامات والأقساط المستحقة حتى الموعد','Commitments & installments due through target date')}</h2>
        </div>
      </div>
      <div className="sp-table-frame">
        <div className="sp-table-wrap">
          <table className="sp-table eos-table">
            <thead><tr><th className="sp-col-item">{text('البند','Item')}</th><th>{text('طريقة الحساب','Calculation')}</th><th>{text('الإجمالي (د.ك)','Total (KWD)')}</th></tr></thead>
            <tbody>
              {projection.commitmentDetails.map(item => <tr key={item.id} className="sp-row-expense-item"><th className="sp-col-item"><span className="sp-item-label"><span>{item.label}</span></span></th><td className="eos-col-basis">{item.basis}</td><td className="is-expense">{detailNum(item.amount)}</td></tr>)}
              <tr className="sp-row-expense-total"><th className="sp-col-item">{text('الإجمالي','Total')}</th><td className="eos-col-basis">{text('إجمالي الالتزامات والأقساط المستحقة','Total commitments & installments due')}</td><td className="is-expense">{detailNum(projection.commitmentDetails.reduce((sum, item) => sum + item.amount, 0))}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <details className="eos-legal-details">
      <summary>{text('الأساس القانوني وملاحظات الحساب (قانون العمل الكويتي رقم 6 لسنة 2010)','Legal basis & calculation notes (Kuwait Labor Law No. 6 of 2010)')}</summary>
      <p>
        {text(
          'التقدير استرشادي فقط ولا ينشئ أو يسدد أي حركة مالية. مكافأة العامل الشهري تُحسب وفق المواد 51–53 (15 يوماً عن كل سنة من أول 5 سنوات وشهر كامل عما بعدها بحد أقصى 18 شهراً، والأجر اليومي = الراتب ÷ 26). الاستقالة من عقد غير محدد المدة تستحق نصف المكافأة من 3 إلى أقل من 5 سنوات، وثلثيها من 5 إلى أقل من 10 سنوات، وكاملها من 10 سنوات فأكثر، مع مهلة إخطار 3 أشهر (المادة 44). الاستقالة قبل نهاية العقد محدد المدة تخضع للمادة 47. رصيد الإجازات تقديري بواقع 30 يوماً سنوياً بعد إتمام 6 أشهر خدمة (المادة 70). راجع عقدك وإدارة الموارد البشرية قبل الاعتماد النهائي.',
          'Estimate only: no financial transactions are created or settled. Monthly-worker indemnity follows Articles 51–53 (15 days/yr for the first 5 years and 1 month/yr thereafter, capped at 18 months; daily wage = monthly wage / 26). Resignation from an unlimited contract earns 50% (3–5 yrs), 2/3 (5–10 yrs), or 100% (10+ yrs), subject to 3 months notice (Art. 44). Early resignation from a fixed-term contract falls under Art. 47. Annual leave accrues at 30 days/yr after 6 months of service (Art. 70). Confirm final figures with HR and your contract.'
        )}
      </p>
    </details>
  </div>;
}

function WorkspaceSection({ section, language, openCreateSignal = 0, quickAddType = '', onCreateSignalHandled, salarySubview = 'planning', onOpenInstallmentsSchedule, pendingScheduleId = null, onPendingScheduleHandled }: { section: ModuleSection; language: Lang; openCreateSignal?: number; quickAddType?: string; onCreateSignalHandled?: (signal: number) => void; salarySubview?: 'planning' | 'egypt-transfer' | 'household' | 'end-service'; onOpenInstallmentsSchedule?: (scheduleId: string) => void; pendingScheduleId?: string | null; onPendingScheduleHandled?: () => void }) {
  const { syncNow, ready: cloudReady, syncing: cloudSyncing, offline: cloudOffline } = useCloudSync();
  const assetDetailRef = useRef<HTMLDivElement | null>(null);
  const rtl = language === 'ar';
  const text = (v: Copy) => rtl ? v.ar : v.en;
  const cfg = config[section];
  const Icon = cfg.icon;
  const [salaryLineOrder, setSalaryLineOrder] = useState<string[]>(() => { try { const value = localStorage.getItem('aamaly-salary-row-order-v1'); const parsed = value ? JSON.parse(value) : []; return Array.isArray(parsed) ? parsed : []; } catch { return []; } });
  const [draggedSalaryLine, setDraggedSalaryLine] = useState<string | null>(null);
  const reorderSalaryLine = (targetKey: string) => {
    if (!draggedSalaryLine || draggedSalaryLine === targetKey) { setDraggedSalaryLine(null); return; }
    const keys = Array.from(document.querySelectorAll<HTMLTableRowElement>('.sp-salary-screen .sp-table tbody tr[data-salary-line-key]'))
      .filter(row => !row.classList.contains('sp-row-opening') && !row.classList.contains('sp-row-income-total') && !row.classList.contains('sp-row-expense-total') && !row.classList.contains('sp-row-net-total'))
      .map(row => row.dataset.salaryLineKey)
      .filter((key): key is string => Boolean(key));
    const from = keys.indexOf(draggedSalaryLine);
    const to = keys.indexOf(targetKey);
    if (from >= 0 && to >= 0) {
      keys.splice(from, 1);
      keys.splice(to, 0, draggedSalaryLine);
      setSalaryLineOrder(keys);
    }
    setDraggedSalaryLine(null);
  };
  useEffect(() => {
    try {
      const serialized = JSON.stringify(salaryLineOrder);
      if (localStorage.getItem('aamaly-salary-row-order-v1') !== serialized) {
        localStorage.setItem('aamaly-salary-row-order-v1', serialized);
        syncNow();
      }
    } catch { /* optional display preference */ }
  }, [salaryLineOrder, syncNow]);
  const sanitizeWorkspaceRecords = (source: Record<string, RecordItem[]>, stripDemo = false) => {
    const goalRows = (source.goals ?? []).filter(row => !row.isDemo) as unknown as FinanceRecord[];
    const prunedIds: string[] = [];
    const cleaned = Object.fromEntries(Object.entries(source).map(([key, rows]) => {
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
    })) as Record<string, RecordItem[]>;
    return { cleaned, prunedIds };
  };
  const initialPrunedIdsRef = useRef<string[]>([]);
  const [all, setAllState] = useState<Record<string, RecordItem[]>>(() => {
    const { cleaned, prunedIds } = sanitizeWorkspaceRecords(readAll(), true);
    initialPrunedIdsRef.current = prunedIds;
    return cleaned;
  });
  const skipMutationMetadataRef = useRef(false);
  const setAll = (update: Record<string, RecordItem[]> | ((previous: Record<string, RecordItem[]>) => Record<string, RecordItem[]>)) => {
    const now = new Date().toISOString();
    setAllState(previous => {
      const candidate = typeof update === 'function' ? update(previous) : update;
      const { cleaned: next } = sanitizeWorkspaceRecords(candidate);
      if (JSON.stringify(next) === JSON.stringify(previous)) return previous;
      if (skipMutationMetadataRef.current) {
        skipMutationMetadataRef.current = false;
        return next;
      }
      const timestamped = Object.fromEntries(Object.entries(next).map(([section, rows]) => {
        const oldById = new Map((previous[section] ?? []).map(row => [row.id, row]));
        return [section, rows.map(row => {
          const old = oldById.get(row.id);
          if (!old) return { ...row, updatedAt: row.updatedAt || now };
          const { updatedAt: _oldTimestamp, ...oldData } = old;
          const { updatedAt: _newTimestamp, ...newData } = row;
          return JSON.stringify(oldData) === JSON.stringify(newData) ? row : { ...row, updatedAt: now };
        })];
      })) as Record<string, RecordItem[]>;
      return timestamped;
    });
  };
  const [egpToKwd, setEgpToKwd] = useState<number | null>(() => {
    try { const saved = localStorage.getItem('aamaly-fx-egp-kwd-v1'); const parsed = saved ? JSON.parse(saved) as { rate?: number } : null; return parsed?.rate && Number.isFinite(parsed.rate) && parsed.rate > 0 ? parsed.rate : null; }
    catch { return null; }
  });
  const [usdToKwd, setUsdToKwd] = useState<number | null>(() => {
    try { const saved = localStorage.getItem('aamaly-fx-egp-kwd-v1'); const parsed = saved ? JSON.parse(saved) as { usdToKwd?: number } : null; return parsed?.usdToKwd && Number.isFinite(parsed.usdToKwd) && parsed.usdToKwd > 0 ? parsed.usdToKwd : null; }
    catch { return null; }
  });
  const [fxUpdatedAt, setFxUpdatedAt] = useState<string>(() => {
    try { const saved = localStorage.getItem('aamaly-fx-egp-kwd-v1'); return saved ? (JSON.parse(saved) as { updatedAt?: string }).updatedAt || '' : ''; }
    catch { return ''; }
  });
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const refresh = async () => {
      try {
        const raw = localStorage.getItem('aamaly-fx-egp-kwd-v1');
        const cached = raw ? JSON.parse(raw) as { rate?: number; usdToKwd?: number; nextUpdateUnix?: number } : null;
        if (cached?.rate && cached?.usdToKwd && cached.nextUpdateUnix && Date.now() / 1000 < cached.nextUpdateUnix) {
          if (active) setUsdToKwd(cached.usdToKwd);
          return;
        }
        const response = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
        if (!response.ok) throw new Error('Exchange rate request failed');
        const data = await response.json() as { result?: string; rates?: Record<string, number>; time_last_update_utc?: string; time_next_update_unix?: number };
        const egp = data.rates?.EGP;
        const kwd = data.rates?.KWD;
        if (data.result !== 'success' || !egp || !kwd) throw new Error('EGP/KWD rate unavailable');
        const rate = kwd / egp;
        const updatedAt = data.time_last_update_utc || new Date().toISOString();
        localStorage.setItem('aamaly-fx-egp-kwd-v1', JSON.stringify({ rate, usdToKwd: kwd, updatedAt, nextUpdateUnix: data.time_next_update_unix || Math.floor(Date.now()/1000)+86400, provider: 'ExchangeRate-API Open Access' }));
        syncNow();
        if (active) { setEgpToKwd(rate); setUsdToKwd(kwd); setFxUpdatedAt(updatedAt); }
      } catch { /* retain the last successfully cached rate */ }
      finally { window.clearTimeout(timer); }
    };
    void refresh();
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, []);
  const dualCurrencyFormat = (amount: string | number, currency: string, historicalKwdAmount?: string) => {
    const primary = currencyFormat(String(amount), currency, language);
    if (currency !== 'EGP') return primary;
    const kwdAmount = historicalKwdAmount || (egpToKwd ? String(parseFlexibleNumber(amount) * egpToKwd) : '');
    return kwdAmount ? '≈ ' + currencyFormat(kwdAmount, 'KWD', language) + ' · ' + primary : primary;
  };
  const convertSalaryItemToKwd = (row: RecordItem): RecordItem => {
    if (row.currency !== 'EGP' || !egpToKwd) return row;
    const originalAmount = row.amount;
    const originalActualAmount = row.actualAmount;
    const converted: RecordItem = { ...row, amount: (parseFlexibleNumber(row.amount || 0) * egpToKwd).toFixed(3), currency: 'KWD', originalAmount, originalCurrency: 'EGP', originalActualAmount, details: [row.details, 'القيمة الأصلية: ' + originalAmount + ' جنيه مصري'].filter(Boolean).join(' · ') };
    if (originalActualAmount) converted.actualAmount = (parseFlexibleNumber(originalActualAmount) * egpToKwd).toFixed(3);
    return converted;
  };
  const [query, setQuery] = useState('');
  const INSTALLMENT_CREATE_DRAFT_KEY = 'aamaly-installment-create-draft-v1';
  const SALARY_CREATE_DRAFT_KEY = 'aamaly-salary-create-draft-v1';
  const CREATE_DRAFT_KEY = section === 'installments' ? INSTALLMENT_CREATE_DRAFT_KEY : 'aamaly-' + section + '-create-draft-v1';
  type ScheduleDraft = { total: string; count: string; frequency: string; type: 'property' | 'association' | 'other'; assetId: string; accountId: string; area: string; pricePerMeter: string; downPayment: string; downPaymentStatus: 'paid' | 'upcoming'; adminFees: string; adminFeesDate: string; adminFeesStatus: 'paid' | 'upcoming'; insuranceFee: string; insuranceDate: string; insuranceStatus: 'paid' | 'upcoming'; maintenanceDeposit: string; maintenanceDepositStatus: 'paid' | 'upcoming'; maintenanceDate: string; downPaymentDate: string; annualAmount: string; annualDate: string; lastDate: string; lastPaidDate: string; lastInstallmentAmount: string; trancheCount: string };
  const defaultSchedule: ScheduleDraft = { total: '', count: '12', frequency: 'monthly', type: 'other', assetId: 'new', accountId: '', area: '', pricePerMeter: '', downPayment: '', downPaymentStatus: 'upcoming', adminFees: '', adminFeesDate: '', adminFeesStatus: 'upcoming', insuranceFee: '', insuranceDate: '', insuranceStatus: 'upcoming', maintenanceDeposit: '', maintenanceDepositStatus: 'upcoming', maintenanceDate: '', downPaymentDate: '', annualAmount: '', annualDate: '', lastDate: '', lastPaidDate: '', lastInstallmentAmount: '', trancheCount: '1' };
  const readCreateDraft = () => {
    if (section === 'salary') return null;
    try {
      const raw = localStorage.getItem(CREATE_DRAFT_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as { isOpen?: boolean; draft?: Draft; schedule?: ScheduleDraft };
      return saved && saved.isOpen && saved.draft ? saved : null;
    } catch { return null; }
  };
  const readSalaryCreateDraft = () => {
    if (section !== 'salary') return null;
    try {
      const raw = localStorage.getItem(SALARY_CREATE_DRAFT_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as { isOpen?: boolean; salaryDraft?: Record<string, unknown> };
      return saved && saved.isOpen && saved.salaryDraft && typeof saved.salaryDraft === 'object' ? saved.salaryDraft : null;
    } catch { return null; }
  };
  const [modal, setModal] = useState(() => !!readCreateDraft() || !!readSalaryCreateDraft());
  const [editing, setEditing] = useState<RecordItem | null>(null);
  const [draft, setDraft] = useState<Draft>(() => readCreateDraft()?.draft ?? blankDraft());
  const [schedule, setSchedule] = useState<ScheduleDraft>(() => ({ ...defaultSchedule, ...(readCreateDraft()?.schedule ?? {}) }));
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(() => {
    if (section !== 'installments') return null;
    try { return localStorage.getItem('aamaly-last-open-schedule') || null; } catch { return null; }
  });
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [selectedCommitmentKey, setSelectedCommitmentKey] = useState<string | null>(null);
  const [commitmentFilter, setCommitmentFilter] = useState<'all' | 'property' | 'other'>('all');
  const [installmentsFilter, setInstallmentsFilter] = useState<'all' | 'property' | 'other'>('all');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [bankSmsText, setBankSmsText] = useState('');
  const [bankSmsFeedback, setBankSmsFeedback] = useState('');
  const [moneySearchOpen, setMoneySearchOpen] = useState(false);
  const [commitmentSearchOpen, setCommitmentSearchOpen] = useState(false);
  const [commitmentFormExtraOpen, setCommitmentFormExtraOpen] = useState(false);
  const [commitmentDeleteTarget, setCommitmentDeleteTarget] = useState<{ title: string; groupKey?: string; records: RecordItem[] } | null>(null);
  const [bankMoveDeleteTarget, setBankMoveDeleteTarget] = useState<RecordItem | null>(null);
  const [showAllAccountMoves, setShowAllAccountMoves] = useState(false);
  const [reclassifyMoveTarget, setReclassifyMoveTarget] = useState<RecordItem | null>(null);
  const [reclassifyDraft, setReclassifyDraft] = useState<{
    accountingType: StatementAccountingType;
    category: string;
    counterpartyId: string;
    counterpartyName: string;
    transferAccountId: string;
  }>({ accountingType: 'unclassified', category: '', counterpartyId: '', counterpartyName: '', transferAccountId: '' });
  const [moneyCategories, setMoneyCategories] = useState<CustomMoneyCategoriesStore>(() => {
    try {
      const raw = localStorage.getItem(MONEY_CATEGORIES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) as Partial<CustomMoneyCategoriesStore> : null;
      return {
        expense: mergeUniqueCategories(DEFAULT_EXPENSE_CATEGORIES, Array.isArray(parsed?.expense) ? parsed.expense : []),
        income: mergeUniqueCategories(DEFAULT_INCOME_CATEGORIES, Array.isArray(parsed?.income) ? parsed.income : []),
      };
    } catch {
      return { expense: [...DEFAULT_EXPENSE_CATEGORIES], income: [...DEFAULT_INCOME_CATEGORIES] };
    }
  });
  const [statementMemory, setStatementMemory] = useState<StatementClassificationMemory>(() => {
    try {
      const raw = localStorage.getItem(STATEMENT_MEMORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) as StatementClassificationMemory : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      const serialized = JSON.stringify(moneyCategories);
      if (localStorage.getItem(MONEY_CATEGORIES_STORAGE_KEY) !== serialized) {
        localStorage.setItem(MONEY_CATEGORIES_STORAGE_KEY, serialized);
        syncNow();
      }
    } catch { /* categories remain available in memory for this session */ }
  }, [moneyCategories, syncNow]);
  useEffect(() => {
    try {
      const serialized = JSON.stringify(statementMemory);
      if (localStorage.getItem(STATEMENT_MEMORY_STORAGE_KEY) !== serialized) {
        localStorage.setItem(STATEMENT_MEMORY_STORAGE_KEY, serialized);
        syncNow();
      }
    } catch { /* memory remains available in memory for this session */ }
  }, [statementMemory, syncNow]);
  const handleCreateMoneyCategory = useCallback((kind: 'expense' | 'income', name: string): string => {
    const trimmed = name.trim();
    if (!trimmed) return '';
    const existingList = kind === 'expense' ? moneyCategories.expense : moneyCategories.income;
    const match = findMatchingCategory(existingList, trimmed);
    if (match) return match;
    setMoneyCategories(prev => ({
      ...prev,
      [kind]: mergeUniqueCategories(prev[kind], [trimmed]),
    }));
    return trimmed;
  }, [moneyCategories]);
  const handleCreateEntity = useCallback((entityType: 'person' | 'company', name: string): { id: string; title: string; existed: boolean } => {
    const trimmed = name.trim();
    const existingPeople = (all.people ?? []) as unknown as FinanceRecord[];
    const match = findMatchingEntity(existingPeople, trimmed, entityType);
    if (match) return { id: match.id, title: match.title, existed: true };
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${entityType}-${Date.now()}`;
    const newEntity: RecordItem = {
      id,
      title: trimmed,
      amount: '',
      currency: 'KWD',
      date: today(),
      status: 'active',
      details: entityType === 'company'
        ? 'حساب شركة / جهة مستقل مرتبط بكشوف الحساب'
        : 'حساب شخص مرتبط بكشوف الحساب',
      related: '',
      entityType,
      category: entityType === 'company' ? 'شركة / جهة' : 'شخص',
    };
    setAll(prev => ({ ...prev, people: [newEntity, ...(prev.people ?? [])] }));
    return { id, title: trimmed, existed: false };
  }, [all.people]);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(() => {
    if (section !== 'wealth') return null;
    try { return localStorage.getItem('aamaly-last-open-asset') || null; } catch { return null; }
  });
  const [showPropertyImporter, setShowPropertyImporter] = useState(false);
  useEffect(() => {
    if (section !== 'installments') return;
    if (pendingScheduleId) {
      setSelectedScheduleId(pendingScheduleId);
      onPendingScheduleHandled?.();
      return;
    }
    try {
      const saved = localStorage.getItem('aamaly-last-open-schedule');
      if (saved) setSelectedScheduleId(saved);
    } catch { /* optional navigation state */ }
  }, [section, pendingScheduleId, onPendingScheduleHandled]);
  useEffect(() => {
    if (section === 'salary') return;
    try {
      if (modal && !editing) localStorage.setItem(CREATE_DRAFT_KEY, JSON.stringify({ isOpen: true, draft, schedule }));
    } catch { /* keep the in-memory form usable if local storage is unavailable */ }
  }, [section, modal, editing, draft, schedule, CREATE_DRAFT_KEY]);
  useEffect(() => {
    try {
      if (section === 'installments') {
        if (selectedScheduleId) localStorage.setItem('aamaly-last-open-schedule', selectedScheduleId);
        else if (!pendingScheduleId) localStorage.removeItem('aamaly-last-open-schedule');
      }
      if (section === 'wealth') {
        if (selectedAssetId) localStorage.setItem('aamaly-last-open-asset', selectedAssetId);
        else localStorage.removeItem('aamaly-last-open-asset');
      }
    } catch { /* navigation restore is optional if storage is unavailable */ }
  }, [section, selectedScheduleId, selectedAssetId, pendingScheduleId]);
  useEffect(() => { setLedgerFilter('all'); }, [selectedScheduleId, selectedAssetId]);
  const [installmentDeleteTarget, setInstallmentDeleteTarget] = useState<{ kind: 'row'; record: RecordItem } | { kind: 'schedule'; group: { id: string; rows: RecordItem[]; head: RecordItem } } | null>(null);
  const [installmentPaymentTarget, setInstallmentPaymentTarget] = useState<RecordItem | null>(null);
  const [salaryPaymentTarget, setSalaryPaymentTarget] = useState<{
    month: string;
    candidates: RecordItem[];
    targetType: 'income' | 'commitment';
    title: string;
    category: string;
    currency: string;
    isEgyptTransfer: boolean;
    mode: 'income' | 'expense' | 'transfer';
    amount: string;
    date: string;
    fromAccountId: string;
    toAccountId: string;
    convertedAmount: string;
  } | null>(null);
  const bankAccountOptions = useMemo<BankAccountOption[]>(
    () =>
      (all.money ?? [])
        .filter((row) => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
        .map((row) => ({
          id: row.id,
          title: row.title,
          currency: row.currency || 'KWD',
          kind: row.kind,
          country: row.country,
          bankName: row.bankName,
        })),
    [all.money],
  );
  const postTableBankEntry = useCallback((entry: TableLedgerEntry) => {
    const asRecord: RecordItem = {
      ...entry,
      details: entry.details || '',
      related: entry.related || entry.title,
    };
    setAll((prev) => ({
      ...prev,
      money: [
        ...(prev.money ?? []).filter((row) => row.id !== entry.id),
        asRecord,
      ],
    }));
  }, [setAll]);
  const removeTableBankEntry = useCallback((filter: BankExpenseRemovalFilter) => {
    setAll((prev) => {
      const removedIds: string[] = [];
      const nextMoney = (prev.money ?? []).filter((row) => {
        const matchesId = Boolean(filter.ledgerEntryId && row.id === filter.ledgerEntryId);
        const matchesEgypt = Boolean(
          filter.sourceEgyptItemId &&
            row.sourceEgyptItemId === filter.sourceEgyptItemId &&
            (!filter.sourceEgyptMonth || row.sourceEgyptMonth === filter.sourceEgyptMonth),
        );
        const matchesHousehold = Boolean(
          filter.sourceHouseholdItemId && row.sourceHouseholdItemId === filter.sourceHouseholdItemId,
        );
        if (matchesId || matchesEgypt || matchesHousehold) {
          removedIds.push(row.id);
          return false;
        }
        return true;
      });
      if (removedIds.length) recordDeletedIds(removedIds);
      return removedIds.length ? { ...prev, money: nextMoney } : prev;
    });
  }, [setAll]);
  const [editingLinkedInstallment, setEditingLinkedInstallment] = useState<RecordItem | null>(null);
  const [installmentPaymentAccountId, setInstallmentPaymentAccountId] = useState('');
  const [installmentPaymentAmount, setInstallmentPaymentAmount] = useState('');
  const [installmentPaymentConvertedAmount, setInstallmentPaymentConvertedAmount] = useState('');
  const [installmentPaymentDate, setInstallmentPaymentDate] = useState(today());
  const [installmentPaymentPayer, setInstallmentPaymentPayer] = useState<'owner' | 'partner'>('owner');
  const [deletingInstallment, setDeletingInstallment] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<{
    id: string;
    title: string;
    scheduleType: 'property' | 'association' | 'other';
    currency: string;
    accountId: string;
    area: string;
    pricePerMeter: string;
    downPayment: string;
    downPaymentDate: string;
    downPaymentStatus: 'paid' | 'upcoming';
    adminFees: string;
    adminFeesDate: string;
    adminFeesStatus: 'paid' | 'upcoming';
    insuranceFee: string;
    insuranceDate: string;
    insuranceStatus: 'paid' | 'upcoming';
    downPaymentPaymentMethod: string;
    downPaymentNotes: string;
    maintenanceDeposit: string;
    maintenanceDate: string;
    maintenanceDepositStatus: 'paid' | 'upcoming';
    unpaidAmountOverride: string;
    downPaymentSourceRowId: string;
    maintenanceSourceRowId: string;
    initialArea: string;
    initialPricePerMeter: string;
  } | null>(null);
  const [salaryDay, setSalaryDay] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('aamaly-salary-day-v1');
      const value = raw ? Number(JSON.parse(raw)) : 25;
      return Number.isInteger(value) && value >= 1 && value <= 31 ? value : 25;
    } catch { return 25; }
  });
  useEffect(() => {
    let changed = false;
    try {
      const serialized = JSON.stringify(salaryDay);
      if (localStorage.getItem('aamaly-salary-day-v1') !== serialized) {
        localStorage.setItem('aamaly-salary-day-v1', serialized);
        changed = true;
      }
    } catch { /* Keep the selected day in memory if storage is unavailable. */ }
    if (changed) window.dispatchEvent(new Event('aamaly-workspace-updated'));
  }, [salaryDay]);
  const [planningMonth, setPlanningMonth] = useState(today().slice(0, 7));
  const [goalPlanStartDates, setGoalPlanStartDates] = useState<Record<string, string>>({});
  const [goalPlanConfirmation, setGoalPlanConfirmation] = useState('');
  const [goalPlanMonthlyAmounts, setGoalPlanMonthlyAmounts] = useState<Record<string, string>>({});
  const [varianceFilter, setVarianceFilter] = useState<'all' | 'income' | 'commitment' | 'variance'>('all');
  const [editingVarianceKey, setEditingVarianceKey] = useState<string | null>(null);
  const [varianceActualDraft, setVarianceActualDraft] = useState('');
  const [householdActualOverrides, setHouseholdActualOverrides] = useState<Record<string, number>>(() => readHouseholdVarianceOverrides());
  const [, setHouseholdExpensesRevision] = useState(0);
  useEffect(() => {
    const refreshHouseholdExpenses = () => setHouseholdExpensesRevision(value => value + 1);
    window.addEventListener('aamaly-household-expenses-updated', refreshHouseholdExpenses);
    return () => window.removeEventListener('aamaly-household-expenses-updated', refreshHouseholdExpenses);
  }, []);
  useEffect(() => {
    try { localStorage.setItem(HOUSEHOLD_VARIANCE_OVERRIDES_KEY, JSON.stringify(householdActualOverrides)); }
    catch { /* Keep manual values available in memory if storage is unavailable. */ }
  }, [householdActualOverrides]);
  const defaultSalaryDraft = { title: '', amount: '', actualAmount: '', currency: 'KWD', date: today(), plannerType: 'commitment' as 'income' | 'commitment', category: 'سكن', recurrence: 'monthly' as 'monthly' | 'yearly' | 'once', startDate: today(), endDate: '', dueDay: String(new Date().getDate()), priority: 'essential' as 'essential' | 'important' | 'flexible', status: 'expected', paidDate: '', accountId: '', related: '', details: '' };
  const [salaryDraft, setSalaryDraft] = useState(() => ({ ...defaultSalaryDraft, ...((readSalaryCreateDraft() ?? {}) as Partial<typeof defaultSalaryDraft>) }));
  useEffect(() => {
    if (section !== 'salary') return;
    try {
      if (modal && !editing) localStorage.setItem(SALARY_CREATE_DRAFT_KEY, JSON.stringify({ isOpen: true, salaryDraft }));
      else localStorage.removeItem(SALARY_CREATE_DRAFT_KEY);
    } catch { /* keep the in-memory salary form usable if storage is unavailable */ }
  }, [section, modal, editing, salaryDraft]);
  const defaultCommitmentCategories = ['سكن','قسط سيارة','قسط عقار','جمعية','تحويل لمصر','مرافق','تعليم','أسرة','غذاء','مواصلات','تأمين','ادخار','أخرى'];
  const [commitmentCategories, setCommitmentCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-manual-commitment-categories-v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) && parsed.every(item => typeof item === 'string') && parsed.length ? parsed : defaultCommitmentCategories;
    } catch { return defaultCommitmentCategories; }
  });
  const [newCommitmentCategory, setNewCommitmentCategory] = useState('');
  useEffect(() => {
    try {
      const serialized = JSON.stringify(commitmentCategories);
      if (localStorage.getItem('aamaly-manual-commitment-categories-v1') !== serialized) {
        localStorage.setItem('aamaly-manual-commitment-categories-v1', serialized);
        syncNow();
      }
    } catch { /* categories remain available for this session */ }
  }, [commitmentCategories, syncNow]);
  const calculatedLastDate = calculateScheduleLastDate(draft.date, Math.max(1, Number(schedule.count) || 1), schedule.frequency);
  const [notice, setNotice] = useState('');
  const [externalTableRevision, setExternalTableRevision] = useState(0);
  useEffect(() => {
    const refreshExternalCommitments = () => setExternalTableRevision(value => value + 1);
    window.addEventListener('aamaly-egypt-transfer-updated', refreshExternalCommitments);
    window.addEventListener('aamaly-household-expenses-updated', refreshExternalCommitments);
    window.addEventListener('aamaly-cloud-data-updated', refreshExternalCommitments);
    return () => {
      window.removeEventListener('aamaly-egypt-transfer-updated', refreshExternalCommitments);
      window.removeEventListener('aamaly-household-expenses-updated', refreshExternalCommitments);
      window.removeEventListener('aamaly-cloud-data-updated', refreshExternalCommitments);
    };
  }, []);
  const workspaceSalaryDay = useMemo(() => {
    const row = (all.salary ?? []).find(r => !r.isDemo && r.plannerType === 'income' && Number(r.dueDay) >= 1 && Number(r.dueDay) <= 31);
    return row?.dueDay ? Number(row.dueDay) : 25;
  }, [all.salary]);
  const externalTableCommitments = useMemo<ProjectedCommitmentRow[]>(() => {
    let egyptItems: EgyptTransferItem[] = [];
    let householdItems: Array<{ id: string; month?: string; title?: string; merchant?: string; category?: string; amount?: number | string; currency?: string; date?: string; status?: string; notes?: string }> = [];
    try {
      const egyptRaw = localStorage.getItem('aamaly-egypt-transfer-v1');
      const egypt = egyptRaw ? JSON.parse(egyptRaw) as { items?: EgyptTransferItem[] } : {};
      if (Array.isArray(egypt.items)) egyptItems = egypt.items;
    } catch { /* Keep commitments usable if an auxiliary tracker store is malformed. */ }
    try {
      const householdRaw = localStorage.getItem('aamaly-household-expenses-v1');
      const household = householdRaw ? JSON.parse(householdRaw) as { items?: Array<Record<string, unknown>> } : {};
      if (Array.isArray(household.items)) {
        householdItems = household.items
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(item => ({
            id: typeof item.id === 'string' ? item.id : '',
            month: typeof item.month === 'string' ? item.month : undefined,
            title: typeof item.name === 'string' ? item.name : typeof item.title === 'string' ? item.title : '',
            merchant: typeof item.merchant === 'string' ? item.merchant : undefined,
            category: typeof item.category === 'string' ? item.category : undefined,
            amount: typeof item.amount === 'number' || typeof item.amount === 'string' ? item.amount : 0,
            currency: typeof item.currency === 'string' ? item.currency : 'KWD',
            date: typeof item.date === 'string' ? item.date : undefined,
            status: typeof item.status === 'string' ? item.status : undefined,
            notes: typeof item.notes === 'string' ? item.notes : undefined,
          }))
          .filter(item => Boolean(item.id && item.title));
      }
    } catch { /* Keep commitments usable if an auxiliary tracker store is malformed. */ }
    return buildExternalTableCommitments({ egyptItems, householdItems, todayIso: today() });
  }, [externalTableRevision]);
  const records = section === 'money'
    ? (all.money ?? []).filter(row => row.kind === 'bank' || row.kind === 'cash')
    : section === 'commitments'
      ? buildCommitmentRecords({
          workspace: {
            money: (all.money ?? []).filter(row => !isBankImportedMoneyMovement(row as unknown as FinanceRecord)) as unknown as FinanceRecord[],
            commitments: (all.commitments ?? []) as unknown as FinanceRecord[],
            installments: (all.installments ?? []) as unknown as FinanceRecord[],
            salary: (all.salary ?? []) as unknown as FinanceRecord[],
            wealth: (all.wealth ?? []) as unknown as FinanceRecord[],
          },
          externalCommitments: externalTableCommitments,
          salaryDay: workspaceSalaryDay,
          todayIso: today(),
        }).map(row => {
          if (!row.sourceInstallmentId) return row as unknown as RecordItem;
          const hay = `${row.related || ''} ${row.title || ''} ${row.category || ''}`.toLocaleLowerCase();
          const resolvedCategory = row.rowType === 'maintenance'
            ? 'وديعة صيانة'
            : /سيار|عربي|مركب|موتوسيكل|car|vehicle|auto/.test(hay)
              ? 'قسط سيارة'
              : row.scheduleType === 'association' || /جمعي|association/.test(hay)
                ? 'جمعية'
                : (/مصاريف السكن|إيجار|ايجار|كهرباء|مياه|إنترنت|انترنت|housing|rent/.test(hay) || (/سكن/.test(hay) && row.scheduleType !== 'property'))
                  ? 'سكن'
                  : row.scheduleType === 'property' || /عقار|شقة|شقه|فيلا|وحدة|أرض|ارض|property|apartment|villa/.test(hay)
                    ? 'قسط عقاري'
                    : (row.category || 'أقساط أخرى');
          return {
            ...(row as unknown as RecordItem),
            category: resolvedCategory,
            plannerCategory: resolvedCategory,
          };
        })
      : all[section] ?? [];
  const didMountWorkspaceRef = useRef(false);
  const lastAuditSnapshotRef = useRef('');
  const skipAuditSnapshotRef = useRef('');
  useEffect(() => {
    const serialized = JSON.stringify(all);
    if (!didMountWorkspaceRef.current) {
      didMountWorkspaceRef.current = true;
      lastAuditSnapshotRef.current = serialized;
      // Persist one-time migrations (duplicate card rows & orphaned goal savings plans)
      // on first load and tombstone pruned IDs so cloud sync does not resurrect them.
      try {
        if (initialPrunedIdsRef.current.length) {
          recordDeletedIds(initialPrunedIdsRef.current);
          initialPrunedIdsRef.current = [];
        }
        if (localStorage.getItem(STORAGE_KEY) !== serialized) {
          localStorage.setItem(STORAGE_KEY, serialized);
          localStorage.setItem('aamaly-demo-seeded-v1', 'yes');
          window.dispatchEvent(new Event('aamaly-workspace-updated'));
        }
      } catch { /* Keep the in-memory cleaned view if storage is temporarily unavailable. */ }
      return;
    }
    if (serialized === lastAuditSnapshotRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
      localStorage.setItem('aamaly-demo-seeded-v1', 'yes');
      if (skipAuditSnapshotRef.current !== serialized) {
        try {
          let previous: Record<string, unknown> = {};
          try { previous = JSON.parse(lastAuditSnapshotRef.current || '{}') as Record<string, unknown>; } catch { /* Start a fresh audit baseline if the prior snapshot is malformed. */ }
          const beforeIds = new Set(Object.values(previous).flatMap(value => Array.isArray(value) ? value.map(row => row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : '').filter(Boolean) : []));
          const afterIds = new Set(Object.values(all).flatMap(rows => rows.map(row => row.id)));
          const deletedIds = [...beforeIds].filter(id => !afterIds.has(id));
          const restoredIds = [...afterIds].filter(id => !beforeIds.has(id));
          if (deletedIds.length) recordDeletedIds(deletedIds);
          if (restoredIds.length) restoreDeletedIds(restoredIds);
          const entries = buildWorkspaceAuditEntries(previous, all as Record<string, unknown>);
          const skipUndoValue = Number(localStorage.getItem('aamaly-undo-skip-next-v1'));
          const skipUndo = Number.isFinite(skipUndoValue) && skipUndoValue > 0 && Date.now() - skipUndoValue < 5000;
          if (localStorage.getItem('aamaly-undo-skip-next-v1')) localStorage.removeItem('aamaly-undo-skip-next-v1');
          if (!skipUndo) {
            const undoEntries = buildWorkspaceUndoEntries(previous, all as Record<string, unknown>);
            if (undoEntries.length) {
              try { localStorage.setItem(UNDO_HISTORY_KEY, JSON.stringify(appendUndoEntries(readUndoHistory(), undoEntries))); }
              catch { /* Undo history must never block saving business records. */ }
            }
          }
          if (entries.length) {
            try { localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(appendAuditEntries(readAuditLog(), entries))); }
            catch { /* Audit logging is best-effort and must never block saving business records. */ }
          }
        } catch { /* Auxiliary history/audit must never block saving business records. */ }
      }
      skipAuditSnapshotRef.current = '';
      lastAuditSnapshotRef.current = serialized;
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    } catch {
      setNotice(text(c('مساحة التخزين ممتلئة. صدّر نسخة احتياطية واحذف بيانات غير لازمة.','Storage is full. Export a backup and remove unnecessary data.')));
    }
  }, [all]);
  useEffect(() => {
    const refreshFromLedger = () => {
      const { cleaned: latest, prunedIds } = sanitizeWorkspaceRecords(readAll());
      if (prunedIds.length) recordDeletedIds(prunedIds);
      setAll(current => JSON.stringify(current) === JSON.stringify(latest) ? current : latest);
    };
    const refreshFromCloud = () => {
      const { cleaned: incoming, prunedIds } = sanitizeWorkspaceRecords(readAll());
      if (prunedIds.length) recordDeletedIds(prunedIds);
      skipAuditSnapshotRef.current = JSON.stringify(incoming);
      skipMutationMetadataRef.current = true;
      setAll(current => JSON.stringify(current) === JSON.stringify(incoming) ? current : incoming);
      try {
        const savedSalaryDay = localStorage.getItem('aamaly-salary-day-v1');
        const parsedSalaryDay = savedSalaryDay ? Number(JSON.parse(savedSalaryDay)) : 25;
        setSalaryDay(Number.isInteger(parsedSalaryDay) && parsedSalaryDay >= 1 && parsedSalaryDay <= 31 ? parsedSalaryDay : 25);

        const savedOrder = localStorage.getItem('aamaly-salary-row-order-v1');
        const parsedOrder: unknown = savedOrder ? JSON.parse(savedOrder) : [];
        setSalaryLineOrder(Array.isArray(parsedOrder) ? parsedOrder.filter((key): key is string => typeof key === 'string') : []);

        const savedCategories = localStorage.getItem('aamaly-manual-commitment-categories-v1');
        const parsedCategories: unknown = savedCategories ? JSON.parse(savedCategories) : null;
        setCommitmentCategories(Array.isArray(parsedCategories) && parsedCategories.every(item => typeof item === 'string') && parsedCategories.length
          ? parsedCategories as string[]
          : defaultCommitmentCategories);

        const savedRate = localStorage.getItem('aamaly-fx-egp-kwd-v1');
        const parsedRate = savedRate ? JSON.parse(savedRate) as { rate?: number; updatedAt?: string } : null;
        setEgpToKwd(parsedRate?.rate && Number.isFinite(parsedRate.rate) && parsedRate.rate > 0 ? parsedRate.rate : null);
        setFxUpdatedAt(parsedRate?.updatedAt || '');

        const savedMoneyCats = localStorage.getItem(MONEY_CATEGORIES_STORAGE_KEY);
        if (savedMoneyCats) {
          const parsedMoneyCats = JSON.parse(savedMoneyCats) as Partial<CustomMoneyCategoriesStore>;
          setMoneyCategories({
            expense: mergeUniqueCategories(DEFAULT_EXPENSE_CATEGORIES, Array.isArray(parsedMoneyCats?.expense) ? parsedMoneyCats.expense : []),
            income: mergeUniqueCategories(DEFAULT_INCOME_CATEGORIES, Array.isArray(parsedMoneyCats?.income) ? parsedMoneyCats.income : []),
          });
        }
        const savedStmtMem = localStorage.getItem(STATEMENT_MEMORY_STORAGE_KEY);
        if (savedStmtMem) {
          const parsedStmtMem = JSON.parse(savedStmtMem) as StatementClassificationMemory;
          if (parsedStmtMem && typeof parsedStmtMem === 'object' && !Array.isArray(parsedStmtMem)) {
            setStatementMemory(parsedStmtMem);
          }
        }
      } catch { /* Keep the current planner preferences if remote values are malformed. */ }
    };
    window.addEventListener('aamaly-workspace-updated', refreshFromLedger);
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', refreshFromLedger);
      window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    };
  }, []);
  useEffect(() => {
    if (section !== 'salary' && section !== 'commitments' && section !== 'reports') return;
    const syncStoredCardFees = () => {
      try {
        const raw = localStorage.getItem(CREDIT_CARDS_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { cards?: CreditCardAccount[] };
        if (Array.isArray(parsed?.cards) && parsed.cards.length > 0) {
          syncCardFeeCommitments(parsed.cards);
        }
      } catch { /* Keep salary planner responsive if card storage is unreadable. */ }
    };
    syncStoredCardFees();
    window.addEventListener('aamaly-cloud-data-updated', syncStoredCardFees);
    return () => window.removeEventListener('aamaly-cloud-data-updated', syncStoredCardFees);
  }, [section]);
  const updateRecords = (next: RecordItem[]) => setAll(prev => ({
    ...prev,
    [section]: next,
    ...(section === 'money' ? { money: [...next, ...(prev.money ?? []).filter(row => row.kind !== 'bank' && row.kind !== 'cash')] } : {})
  }));
  const availableBalances = useMemo(
    () => computeAccountBalances(((all.money ?? []).filter(row => !row.isDemo)) as unknown as FinanceRecord[]),
    [all.money],
  );
  const demoCount = records.filter(r => r.isDemo).length;
  const clearDemo = () => { if (!window.confirm(text(c('سيتم حذف السجلات التجريبية من هذا الموديول فقط، ولن تتأثر سجلاتك الحقيقية. متابعة؟','Remove demo records from this module only? Your real records will not be affected.')))) return; const source = section === 'money' ? (all.money ?? []).filter(row => row.kind === 'bank' || row.kind === 'cash') : (all[section] ?? []); updateRecords(source.filter(r => !r.isDemo)); setNotice(text(c('تم حذف البيانات التجريبية من هذا الموديول.','Demo data removed from this module.'))); };
  const visible = useMemo(() => records.filter(r => [r.title, r.details, r.related, r.status].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())), [records, query]);
  const goalPlanning = useMemo(() => {
    const smart = computeSmartGoalPlans(all, availableBalances, readCreditCardStore(), today(), 0.25, salaryDay, egpToKwd);
    return {
      ...smart,
      plans: smart.plans.map(plan => ({
        ...plan,
        deadline: plan.goal.goalDeadline || '',
        progressPercent: plan.target > 0 ? Math.min(100, plan.saved / plan.target * 100) : 0,
      })),
    };
  }, [all, availableBalances, egpToKwd, salaryDay]);
  const goalOptionCompletionDate = (option: SmartGoalOption, startDate: string) => {
    if (option.months === null) return '';
    const completionMonth = shiftYearMonth(startDate.slice(0, 7), Math.max(0, option.months - 1));
    const [year, month] = completionMonth.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    return `${completionMonth}-${String(lastDay).padStart(2, '0')}`;
  };
  const adoptGoalPlan = (plan: SmartGoalPlan, option: SmartGoalOption, startDate: string) => {
    const currency = plan.currency || 'KWD';
    const digits = currency === 'KWD' ? 3 : 2;
    const dueDay = Number(startDate.slice(-2)) || 1;
    const oneTime = option.monthlyContribution <= 0 && option.upfrontFromCash > 0;
    if (!oneTime && option.monthlyContribution <= 0) {
      setNotice(text(c('لا يوجد فائض متاح لاعتماد هذه الخطة حالياً.','There is no available surplus to adopt this plan right now.')));
      return;
    }
    const endMonth = option.months && option.months > 0 ? shiftYearMonth(startDate.slice(0, 7), Math.max(0, option.months - 1)) : '';
    const existing = (all.commitments ?? []).find(row => !row.isDemo && row.sourceGoalId === plan.goal.id);
    const tier = option.tier === 'comfortable' ? text(c('خطة مريحة','Comfortable plan')) : option.tier === 'cash_boosted' ? text(c('خطة معززة بالكاش','Cash-boosted plan')) : text(c('خطة متوازنة','Balanced plan'));
    const next: RecordItem = {
      id: existing?.id ?? ('goal-plan-' + plan.goal.id),
      title: text(c('ادخار هدف: ','Goal savings: ')) + plan.goal.title,
      amount: (oneTime ? option.upfrontFromCash : option.monthlyContribution).toFixed(digits),
      currency, date: startDate, status: 'due',
      details: tier + (option.upfrontFromCash > 0 ? ' · ' + text(c('دفعة أولى مقترحة من الكاش: ','Suggested upfront from cash: ')) + currencyFormat(String(option.upfrontFromCash), currency, language) : ''),
      related: plan.goal.title, category: 'ادخار', plannerType: 'commitment', plannerCategory: 'ادخار',
      recurrence: oneTime ? 'once' : 'monthly', startDate,
      endDate: oneTime || !endMonth ? '' : endMonth + '-' + String(Math.min(28, dueDay)).padStart(2, '0'),
      dueDay, priority: plan.goal.priority || 'important', sourceGoalId: plan.goal.id,
      occurrences: existing?.occurrences,
    };
    setAll(prev => {
      const rows = prev.commitments ?? [];
      const exists = rows.some(row => row.id === next.id || row.sourceGoalId === plan.goal.id);
      return { ...prev, commitments: exists ? rows.map(row => row.id === next.id || row.sourceGoalId === plan.goal.id ? next : row) : [next, ...rows] };
    });
    const confirmation = text(c('تم اعتماد خطة ادخار «','Savings plan adopted: “')) + plan.goal.title + '» — ' + text(c('بداية من ','starting ')) + startDate + ' — ' + currencyFormat(String(next.amount), currency, language) + (oneTime ? '' : ' / ' + text(c('شهرياً','month'))) + '. ' + text(c('تمت إضافتها إلى جدول الالتزامات والادخار.','Added to the commitments and savings table.'));
    setGoalPlanConfirmation(confirmation);
    setNotice(text(c('تم اعتماد الخطة وإضافتها إلى جدول الالتزامات والادخار.','Plan adopted and added to the commitments and savings table.')));
  };
  const commitmentOccurrences = (record: RecordItem) => {
    const projected = record as unknown as ProjectedCommitmentRow;
    const moneyRows = (all.money ?? []) as unknown as FinanceRecord[];
    const todayIso = today();
    if (record.sourceInstallmentId) {
      const paidAmt = typeof projected.paidAmount === 'number' ? projected.paidAmount : 0;
      const remAmt = typeof projected.remainingAmount === 'number' ? projected.remainingAmount : parseFlexibleNumber(record.amount || 0);
      return [{
        id: record.id + '-' + (record.date || 'once'),
        date: record.date || '',
        amount: record.amount,
        status: record.status,
        paidAmount: paidAmt,
        remainingAmount: record.status === 'paid' ? 0 : remAmt,
        record,
      }];
    }
    if (record.sourceDownPaymentId || !record.recurrence || record.recurrence === 'once') {
      const resolved = resolveOccurrenceForDueDate(
        record as unknown as FinanceRecord,
        record.date || '',
        workspaceSalaryDay,
        todayIso,
        moneyRows,
      );
      return [{
        id: record.id + '-' + (record.date || 'once'),
        date: resolved.paidDate || record.date || '',
        amount: resolved.isPaid ? String(resolved.paidAmount) : String(resolved.remainingAmount),
        status: resolved.status,
        paidAmount: resolved.paidAmount,
        remainingAmount: resolved.remainingAmount,
        record,
      }];
    }
    const startValue = record.startDate || record.date;
    if (!startValue) {
      const amt = parseFlexibleNumber(record.amount || 0);
      return [{ id: record.id + '-undated', date: '', amount: record.amount, status: record.status, paidAmount: 0, remainingAmount: record.status === 'paid' ? 0 : amt, record }];
    }
    const start = new Date(startValue + 'T12:00:00');
    if (!Number.isFinite(start.getTime())) {
      const amt = parseFlexibleNumber(record.amount || 0);
      return [{ id: record.id + '-undated', date: startValue, amount: record.amount, status: record.status, paidAmount: 0, remainingAmount: record.status === 'paid' ? 0 : amt, record }];
    }
    const end = record.endDate ? new Date(record.endDate + 'T12:00:00') : new Date(new Date().getFullYear(), new Date().getMonth() + 12, 1);
    const step = record.recurrence === 'yearly' ? 12 : 1;
    const dueDay = Math.max(1, Math.min(31, Number(record.dueDay) || start.getDate()));
    const rows: { id: string; date: string; amount: string; status: string; paidAmount: number; remainingAmount: number; record: RecordItem }[] = [];
    for (let cursor = new Date(start.getFullYear(), start.getMonth(), 1); cursor <= end && rows.length < 120; cursor = new Date(cursor.getFullYear(), cursor.getMonth() + step, 1)) {
      const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
      const date = cursor.getFullYear() + '-' + String(cursor.getMonth() + 1).padStart(2, '0') + '-' + String(Math.min(dueDay, lastDay)).padStart(2, '0');
      const month = date.slice(0, 7);
      const resolved = resolveOccurrenceForDueDate(
        record as unknown as FinanceRecord,
        date,
        workspaceSalaryDay,
        todayIso,
        moneyRows,
      );
      rows.push({
        id: record.id + '-' + month,
        date,
        amount: resolved.isPaid ? String(resolved.paidAmount) : String(resolved.remainingAmount),
        status: resolved.status,
        paidAmount: resolved.paidAmount,
        remainingAmount: resolved.remainingAmount,
        record,
      });
    }
    return rows;
  };
  const commitmentGroups = useMemo(() => {
    if (section !== 'commitments') return [];
    const groups = new Map<string, { key: string; title: string; currency: string; category: string; records: RecordItem[]; occurrences: ReturnType<typeof commitmentOccurrences> }>();
    for (const record of records) {
      const rawCategory = (record.category || record.plannerCategory || 'أخرى').trim();
      const titleHay = `${record.title || ''} ${record.related || ''}`.toLocaleLowerCase();
      const category = (rawCategory === 'قسط عقاري' || rawCategory === 'قسط عقار')
        ? (/سيار|عربي|مركب|موتوسيكل|car|vehicle|auto/.test(titleHay)
          ? 'قسط سيارة'
          : (/مصاريف السكن|إيجار|ايجار|كهرباء|مياه|إنترنت|انترنت|سكن|housing|rent/.test(titleHay) && record.scheduleType !== 'property')
            ? 'سكن'
            : rawCategory)
        : rawCategory;
      const isInstallmentSchedule = !!record.sourceInstallmentId && !!record.scheduleId;
      const scheduleTitle = isInstallmentSchedule ? (record.related || record.title.replace(/^القسط\s+[^–-]+[–-]\s*/i, '')).trim() : record.title;
      const key = isInstallmentSchedule
        ? ['schedule', record.scheduleId, record.currency].join('|||')
        : [record.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase(), record.currency, category.toLocaleLowerCase()].join('|||');
      const title = isInstallmentSchedule ? text(c('أقساط ','Installments: ')) + scheduleTitle : record.title;
      const group = groups.get(key) ?? { key, title, currency: record.currency, category, records: [], occurrences: [] };
      group.records.push(record);
      group.occurrences.push(...commitmentOccurrences(record));
      groups.set(key, group);
    }
    return [...groups.values()]
      .filter(group => [group.title, group.category, ...group.records.map(row => [row.details, row.related].join(' '))].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()))
      .map(group => ({ ...group, occurrences: group.occurrences.slice().sort((a, b) => a.date.localeCompare(b.date)) }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [records, query, section]);
  const totals = useMemo(() => records.reduce((acc, r) => {
    if (section === 'installments') {
      const { share } = resolveInstallmentOwnerShare(
        r as unknown as FinanceRecord,
        (all.wealth ?? []) as unknown as FinanceRecord[],
      );
      const { ownerRemaining } = computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share);
      if (ownerRemaining > 0.0005) acc[r.currency] = sumMoneyValues([acc[r.currency] ?? 0, ownerRemaining]);
      return acc;
    }
    if (String(r.amount ?? '').trim() && Number.isFinite(parseFlexibleNumber(r.amount))) acc[r.currency] = sumMoneyValues([acc[r.currency] ?? 0, r.amount]);
    return acc;
  }, {} as Record<string, number>), [records, section, all.wealth]);
  const wealthTotals = useMemo(() => (all.wealth ?? []).filter(asset => !asset.isDemo && asset.status !== 'disposed').reduce((acc, asset) => {
    const currency = asset.currency || 'KWD';
    const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
    // `amount` is the latest market valuation; purchase price and installment schedule are historical/cost data.
    acc[currency] = sumMoneyValues([acc[currency] ?? 0, parseFlexibleNumber(asset.amount || 0) * share]);
    return acc;
  }, {} as Record<string, number>), [all.wealth]);
  const wealthLiabilities = useMemo(() => {
    const assets = (all.wealth ?? []).filter(asset => !asset.isDemo && asset.status !== 'disposed');
    return assets.reduce((acc, asset) => {
      const currency = asset.currency || 'KWD';
      const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
      let remaining = 0;
      if ((asset.assetType ?? 'property') === 'property') {
        const linkedRows = (all.installments ?? []).filter(row =>
          row.scheduleType === 'property' &&
          (row.assetId === asset.id || (row.related || '').trim().toLocaleLowerCase() === asset.title.trim().toLocaleLowerCase())
        );
        remaining = computePropertyFinancials(
          asset as unknown as FinanceRecord,
          linkedRows as unknown as FinanceRecord[],
        ).ownerLiability;
      } else {
        const linkedRows = (all.installments ?? []).filter(row => row.assetId === asset.id);
        if (linkedRows.length) {
          remaining = linkedRows.reduce((sum, row) => {
            const outstandingOwnerShare = computeInstallmentOwnerAmounts(
              row as unknown as FinanceRecord,
              share,
            ).ownerRemaining;
            return sumMoneyValues([sum, outstandingOwnerShare]);
          }, 0);
        } else {
          remaining = Math.max(0, parseFlexibleNumber(asset.liabilityAmount || 0)) * share;
        }
      }
      acc[currency] = sumMoneyValues([acc[currency] ?? 0, remaining]);
      return acc;
    }, {} as Record<string, number>);
  }, [all.wealth, all.installments]);
  const wealthCashTotals = useMemo(() => (all.money ?? []).filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash')).reduce((acc, account) => {
    const currency = account.currency || 'KWD';
    acc[currency] = sumMoneyValues([acc[currency] ?? 0, availableBalances[account.id] ?? parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0)]);
    return acc;
  }, {} as Record<string, number>), [all.money, availableBalances]);
  const accountingLedgers = useMemo(
    () => computeAccountingLedgers((all.money ?? []) as unknown as FinanceRecord[], (all.people ?? []) as unknown as FinanceRecord[]),
    [all.money, all.people],
  );
  const wealthNetWorth = useMemo(() => {
    const currencies = new Set([
      ...Object.keys(wealthTotals),
      ...Object.keys(wealthCashTotals),
      ...Object.keys(wealthLiabilities),
      ...Object.keys(accountingLedgers.nonPersonalCashByCurrency),
      ...Object.keys(accountingLedgers.personalReceivablesByCurrency),
      ...Object.keys(accountingLedgers.personalPayablesByCurrency),
    ]);
    return Object.fromEntries([...currencies].map(currency => [
      currency,
      sumMoneyValues([
        wealthTotals[currency] ?? 0,
        wealthCashTotals[currency] ?? 0,
        -(wealthLiabilities[currency] ?? 0),
        -(accountingLedgers.nonPersonalCashByCurrency[currency] ?? 0),
        accountingLedgers.personalReceivablesByCurrency[currency] ?? 0,
        -(accountingLedgers.personalPayablesByCurrency[currency] ?? 0),
      ]),
    ]));
  }, [wealthTotals, wealthCashTotals, wealthLiabilities, accountingLedgers.nonPersonalCashByCurrency, accountingLedgers.personalReceivablesByCurrency, accountingLedgers.personalPayablesByCurrency]);
  const moneyReportTotals = useMemo(() => (all.money ?? []).filter(row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord)).reduce((acc, row) => {
    const amount = parseFlexibleNumber(row.amount || 0);
    if (!Number.isFinite(amount)) return acc;
    const currency = row.currency || 'KWD';
    if (!acc[currency]) acc[currency] = { income: 0, expense: 0, net: 0 };
    const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
    if (isIncome) acc[currency].income = sumMoneyValues([acc[currency].income, amount]);
    else acc[currency].expense = sumMoneyValues([acc[currency].expense, amount]);
    acc[currency].net = sumMoneyValues([acc[currency].income, -acc[currency].expense]);
    return acc;
  }, {} as Record<string, { income: number; expense: number; net: number }>), [all.money]);
  const accountReconciliation = useMemo(() => {
    const rows = (all.money ?? []).filter(row => !row.isDemo);
    const accounts = rows.filter(row => row.kind === 'bank' || row.kind === 'cash');
    const currencies = [...new Set(accounts.map(account => account.currency || 'KWD'))];
    return currencies.map(currency => {
      const currencyAccounts = accounts.filter(account => (account.currency || 'KWD') === currency);
      const openingValues = currencyAccounts.map(account => account.openingBalance ?? account.amount ?? 0);
      const opening = sumMoneyValues(openingValues);
      const ending = sumMoneyValues(currencyAccounts.map(account => availableBalances[account.id] ?? 0));
      const linked = rows.filter(row => row.status !== 'pending' && row.balanceEffect !== 'statement_only' && row.currency === currency && row.kind !== 'bank' && row.kind !== 'cash' && row.kind !== 'transfer' && currencyAccounts.some(account =>
        row.accountId ? row.accountId === account.id : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()));
      const incomeRows = linked.filter(row => row.kind === 'income' || (row.kind !== 'expense' && row.movementDirection === 'in'));
      const expenseRows = linked.filter(row => row.kind === 'expense' || (row.kind !== 'income' && row.movementDirection === 'out'));
      const linkedIncome = sumMoneyValues(incomeRows.map(row => row.amount || 0));
      const linkedExpense = sumMoneyValues(expenseRows.map(row => row.amount || 0));
      const outgoingTransferRows = rows.filter(row => row.kind === 'transfer' && row.status !== 'pending' && row.balanceEffect !== 'statement_only' && (!row.toCurrency || row.toCurrency === row.currency || Boolean(row.convertedAmount)) && row.currency === currency && currencyAccounts.some(account =>
        row.fromAccountId ? row.fromAccountId === account.id : (row.fromAccount ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()));
      const incomingTransferRows = rows.filter(row => row.kind === 'transfer' && row.status !== 'pending' && row.balanceEffect !== 'statement_only' && (!row.toCurrency || row.toCurrency === row.currency || Boolean(row.convertedAmount)) && (row.toCurrency || row.currency) === currency && currencyAccounts.some(account =>
        row.toAccountId ? row.toAccountId === account.id : (row.toAccount ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()));
      const outgoingTransfers = sumMoneyValues(outgoingTransferRows.map(row => row.amount || 0));
      const incomingTransfers = sumMoneyValues(incomingTransferRows.map(row =>
        row.toCurrency && row.toCurrency !== row.currency ? (row.convertedAmount || row.amount || 0) : (row.amount || 0)));
      const expected = sumMoneyValues([
        ...openingValues,
        ...incomeRows.map(row => row.amount || 0),
        ...incomingTransferRows.map(row => row.toCurrency && row.toCurrency !== row.currency ? (row.convertedAmount || row.amount || 0) : (row.amount || 0)),
        ...expenseRows.map(row => -parseFlexibleNumber(row.amount || 0)),
        ...outgoingTransferRows.map(row => -parseFlexibleNumber(row.amount || 0)),
      ]);
      const difference = sumMoneyValues([ending, -expected]);
      return { currency, opening, linkedIncome, linkedExpense, outgoingTransfers, incomingTransfers, expected, ending, difference, accountCount: currencyAccounts.length };
    });
  }, [all.money, availableBalances]);
  const moneyCategoryTotals = useMemo(() => (all.money ?? []).filter(row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord)).reduce((acc, row) => {
    const key = (row.currency || 'KWD') + '|||' + (row.category || 'غير مصنف');
    if (!acc[key]) acc[key] = { income: 0, expense: 0 };
    const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
    acc[key][isIncome ? 'income' : 'expense'] = sumMoneyValues([acc[key][isIncome ? 'income' : 'expense'], row.amount || 0]);
    return acc;
  }, {} as Record<string, { income: number; expense: number }>), [all.money]);
  const unlinkedMoneyTotals = useMemo(() => {
    const rows = (all.money ?? []).filter(row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord));
    const accounts = (all.money ?? []).filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'));
    return rows.filter(row => !accounts.some(account => row.accountId ? row.accountId === account.id : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase())).reduce((acc, row) => {
      const currency = row.currency || 'KWD';
      if (!acc[currency]) acc[currency] = { income: 0, expense: 0 };
      const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      acc[currency][isIncome ? 'income' : 'expense'] = sumMoneyValues([acc[currency][isIncome ? 'income' : 'expense'], row.amount || 0]);
      return acc;
    }, {} as Record<string, { income: number; expense: number }>);
  }, [all.money]);
  const moneyMonthlyTotals = useMemo(() => {
    const grouped = (all.money ?? []).filter(row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord) && /^\d{4}-\d{2}/.test(row.date || '')).reduce((acc, row) => {
      const currency = row.currency || 'KWD';
      const month = row.date.slice(0, 7);
      const key = month + '|||' + currency;
      if (!acc[key]) acc[key] = { month, currency, income: 0, expense: 0 };
      const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      acc[key][isIncome ? 'income' : 'expense'] = sumMoneyValues([acc[key][isIncome ? 'income' : 'expense'], row.amount || 0]);
      return acc;
    }, {} as Record<string, { month: string; currency: string; income: number; expense: number }>);
    return Object.values(grouped).sort((a, b) => b.month.localeCompare(a.month) || a.currency.localeCompare(b.currency)).slice(0, 18);
  }, [all.money]);
  const openSalaryCreate = (plannerType: 'income' | 'commitment' = 'commitment') => {
    setEditing(null);
    const savedDraft = readSalaryCreateDraft();
    setSalaryDraft(savedDraft
      ? { ...defaultSalaryDraft, ...(savedDraft as Partial<typeof defaultSalaryDraft>) }
      : { ...defaultSalaryDraft, plannerType, category: plannerType === 'income' ? 'راتب' : 'سكن', startDate: planningMonth + '-01', dueDay: plannerType === 'income' ? String(salaryDay) : String(new Date().getDate()) });
    setNotice('');
    setModal(true);
  };
  const saveSalary = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseFlexibleNumber(salaryDraft.amount);
    if (editing?.plannerType && editing.plannerType !== salaryDraft.plannerType) { setNotice(text(c('لا يمكن تغيير نوع البند بعد تسجيله؛ احذف البند وأنشئ النوع الصحيح للحفاظ على سجل الفترات السابقة.','The item type cannot be changed after recording; create a new item of the correct type to preserve period history.'))); return; }
    if (!salaryDraft.title.trim() || !Number.isFinite(amount) || amount <= 0) { setNotice(text(c('أدخل اسماً ومبلغاً صحيحاً أكبر من صفر.','Enter a name and a valid amount greater than zero.'))); return; }
    const duplicate = !editing && [...(all.salary ?? []), ...(all.installments ?? [])].some(row => !row.isDemo && row.currency === salaryDraft.currency && row.title.trim().toLocaleLowerCase() === salaryDraft.title.trim().toLocaleLowerCase() && (row.plannerType ? row.plannerType === salaryDraft.plannerType : (row.scheduleType === 'association' ? 'commitment' : 'commitment') === salaryDraft.plannerType));
    if (duplicate && !window.confirm(text(c('يوجد بند بنفس الاسم والنوع والعملة بالفعل. هل تريد إضافته مرة أخرى؟','A plan item with the same name, type, and currency already exists. Add it anyway?')))) return;
    if (salaryDraft.endDate && salaryDraft.endDate < salaryDraft.startDate) { setNotice(text(c('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.','End date must be on or after the start date.'))); return; }
    if (salaryDraft.accountId) {
      const linked = (all.money ?? []).find(row => row.id === salaryDraft.accountId && (row.kind === 'bank' || row.kind === 'cash'));
      const posting = (salaryDraft.plannerType === 'income' && salaryDraft.status === 'received') || (salaryDraft.plannerType === 'commitment' && salaryDraft.status === 'paid');
      if (posting && (!linked || linked.currency !== salaryDraft.currency)) { setNotice(text(c('الحساب المختار غير صالح أو عملته مختلفة عن عملة البند.','The selected account is invalid or uses a different currency from this item.'))); return; }
    }
    const actualAmount = salaryDraft.actualAmount.trim() ? parseFlexibleNumber(salaryDraft.actualAmount) : amount;
    const hasActualPosting = (salaryDraft.plannerType === 'income' && salaryDraft.status === 'received') || (salaryDraft.plannerType === 'commitment' && salaryDraft.status === 'paid');
    if (hasActualPosting && !salaryDraft.accountId) { setNotice(text(c('اختار الحساب البنكي أو الكاش الذي تم منه السداد/الاستلام.','Choose the bank account or cash wallet used for this payment/receipt.'))); return; }
    if (hasActualPosting && (!Number.isFinite(actualAmount) || actualAmount < 0)) { setNotice(text(c('أدخل قيمة فعلية صحيحة للاستلام أو السداد.','Enter a valid actual received or paid amount.'))); return; }
    const occurrenceMonth = salaryDraft.recurrence === 'once' ? salaryDraft.date.slice(0, 7) : (editing && planningMonth >= salaryDraft.startDate.slice(0, 7) ? planningMonth : salaryDraft.startDate.slice(0, 7));
    const occurrence = { status: salaryDraft.status, actualAmount: hasActualPosting ? actualAmount.toFixed(3) : editing?.occurrences?.[occurrenceMonth]?.actualAmount, paidDate: hasActualPosting ? (salaryDraft.paidDate || today()) : undefined, accountId: hasActualPosting ? salaryDraft.accountId : editing?.occurrences?.[occurrenceMonth]?.accountId };
    const record: RecordItem = {
      id: editing?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())),
      title: salaryDraft.title.trim(), amount: amount.toFixed(3), currency: salaryDraft.currency,
      date: salaryDraft.recurrence === 'once' ? salaryDraft.date : salaryDraft.startDate,
      status: salaryDraft.recurrence === 'once' ? salaryDraft.status : 'expected',
      actualAmount: salaryDraft.recurrence === 'once' && hasActualPosting ? actualAmount.toFixed(3) : undefined,
      details: salaryDraft.details, related: salaryDraft.related, plannerType: salaryDraft.plannerType,
      plannerCategory: salaryDraft.category, recurrence: salaryDraft.recurrence, startDate: salaryDraft.startDate,
      endDate: salaryDraft.endDate, dueDay: Math.max(1, Math.min(31, Number(salaryDraft.dueDay) || 1)),
      priority: salaryDraft.priority, paidDate: salaryDraft.recurrence === 'once' ? salaryDraft.paidDate : undefined,
      accountId: salaryDraft.recurrence === 'once' && hasActualPosting ? salaryDraft.accountId : undefined,
      occurrences: { ...(editing?.occurrences ?? {}), [occurrenceMonth]: occurrence }
    };
    const linkedAccount = (all.money ?? []).find(item => item.id === salaryDraft.accountId && (item.kind === 'bank' || item.kind === 'cash') && item.currency === record.currency);
    const linkedIncome: RecordItem | null = hasActualPosting && linkedAccount ? {
      id: 'salary-income-' + record.id + '-' + occurrenceMonth, sourceSalaryId: record.id, sourceSalaryMonth: occurrenceMonth,
      title: record.title, amount: actualAmount.toFixed(3), currency: record.currency,
      date: salaryDraft.paidDate || today(), status: 'completed',
      details: text(c(record.plannerType === 'income' ? 'إيراد تم إنشاؤه تلقائياً من تسجيل استلام الراتب.' : 'مصروف تم إنشاؤه تلقائياً من تسجيل سداد الالتزام.',record.plannerType === 'income' ? 'Income created automatically from salary receipt.' : 'Expense created automatically from paid commitment.')),
      related: record.title, kind: record.plannerType === 'income' ? 'income' : 'expense',
      category: record.plannerCategory || (record.plannerType === 'income' ? 'راتب' : 'أخرى'), accountId: linkedAccount.id, accountName: linkedAccount.title
    } : null;
    setAll(prev => ({
      ...prev,
      salary: editing ? (prev.salary ?? []).map(item => item.id === editing.id ? record : item) : [record, ...(prev.salary ?? [])],
      commitments: editing && (prev.commitments ?? []).some(item => item.id === editing.id) ? (prev.commitments ?? []).map(item => item.id === editing.id ? { ...item, ...record } : item) : (prev.commitments ?? []),
      money: [...(prev.money ?? []).filter(item => item.sourceSalaryId !== record.id || (item.sourceSalaryMonth ? item.sourceSalaryMonth !== occurrenceMonth : (item.date || '').slice(0, 7) !== occurrenceMonth)), ...(linkedIncome ? [linkedIncome] : [])]
    }));
    if (!editing) localStorage.removeItem(SALARY_CREATE_DRAFT_KEY);
    setModal(false); setEditing(null); setNotice(text(c('تم حفظ البند في خطة الراتب.','Saved to your salary plan.')));
  };
  const closeModal = () => {
    setModal(false);
    setEditing(null);
    try {
      if (section !== 'salary') localStorage.removeItem(CREATE_DRAFT_KEY);
    } catch { /* ignore storage errors */ }
  };
  const openCreate = () => {
    const savedDraft = readCreateDraft();
    setEditing(null);
    const defaultDraft: Draft = section === 'money'
      ? { ...blankDraft(), kind: 'bank', openingBalance: '0' }
      : section === 'commitments'
        ? { ...blankDraft(), category: 'سكن', recurrence: 'monthly', startDate: today(), dueDay: Number(today().slice(-2)), priority: 'essential', endDate: '' }
        : section === 'wealth'
          ? { ...blankDraft(), status: 'owned', assetType: 'property', ownershipSharePercent: '100', valuationDate: today() }
          : { ...blankDraft(), status: statusValues[section]?.[0] ?? 'active' };
    setDraft(savedDraft?.draft ? { ...defaultDraft, ...savedDraft.draft } : defaultDraft);
    setSchedule({ ...defaultSchedule, ...(savedDraft?.schedule ?? {}) });
    setCommitmentFormExtraOpen(false);
    setNotice(''); setModal(true);
  };
  useEffect(() => {
    if (!openCreateSignal) return;
    if (section === 'salary') {
      openSalaryCreate(quickAddType === 'income' ? 'income' : 'commitment');
      onCreateSignalHandled?.(openCreateSignal);
      return;
    }
    openCreate();
    if (quickAddType === 'association') {
      setSchedule(prev => ({ ...prev, type: 'association' }));
      setDraft(prev => ({ ...prev, currency: 'EGP', title: 'جمعية جديدة' }));
    } else if (quickAddType === 'installment') {
      setSchedule(prev => ({ ...prev, type: 'property' }));
    } else if (quickAddType === 'bank' || quickAddType === 'cash') {
      setDraft(prev => ({ ...prev, kind: quickAddType, openingBalance: prev.openingBalance || prev.amount || '0', title: quickAddType === 'cash' ? 'حساب كاش جديد' : 'حساب بنكي جديد' }));
    } else if (quickAddType === 'income' || quickAddType === 'expense' || quickAddType === 'transfer') {
      setDraft(prev => ({ ...prev, kind: quickAddType, title: quickAddType === 'income' ? 'إيراد جديد' : quickAddType === 'expense' ? 'مصروف جديد' : 'تحويل جديد' }));
    }
    onCreateSignalHandled?.(openCreateSignal);
  }, [openCreateSignal]);
  const openEdit = (record: RecordItem) => {
    if (section === 'commitments' && (all.salary ?? []).some(row => row.id === record.id && row.plannerType === 'commitment')) {
      setNotice(text(c('هذا البند مصدره جدول الراتب. افتح جدول الراتب لتعديل تعريفه وتكراراته حتى يظل الربط متزامناً.','This item is managed by the salary plan. Open Salary & planning to edit its definition and occurrences so the link stays synchronized.')));
      return;
    }
    if (section === 'commitments' && record.sourceInstallmentId) {
      setNotice(text(c('هذا القسط مرتبط بجدول العقار. افتح موديول جدول الأقساط لتعديل حالته أو بياناته.','This installment belongs to a property schedule. Open Installment Schedules to edit its details or status.')));
      return;
    }
    if (record.sourceSalaryId || record.sourceInstallmentId || record.sourceDownPaymentId || record.sourcePropertyChargeId || record.sourceCardMoveId || record.sourceCardFeeType || record.sourceEgyptItemId || record.sourceHouseholdItemId) {
      setNotice(text(c('هذه حركة تلقائية مرتبطة بجدول الراتب أو مصر أو مصاريف البيت أو الأقساط أو البطاقة. عدّل البند الأصلي حتى لا يختل الربط.','This is an automatically generated table entry. Edit its source item to keep the ledger synchronized.')));
      return;
    }
    setCommitmentFormExtraOpen(Boolean((record.details || '').trim() || (record.related || '').trim()));
    setEditing(record); setDraft(({ ...record, openingBalance: record.kind === 'bank' || record.kind === 'cash' ? (record.openingBalance ?? record.amount) : record.openingBalance } as Draft)); setModal(true);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (editing?.sourcePropertyChargeId) {
      setNotice(text(c('عدّل رسوم العقار من تفاصيل جدول العقار حتى لا ينفصل القيد المالي عن حالة السداد.','Edit property charges from the property schedule to keep the ledger entry linked to its payment status.')));
      return;
    }
    const cleanTitle = String(draft.title ?? '').trim();
    if (!cleanTitle) {
      setNotice(text(c('أدخل الاسم أولاً قبل الحفظ.','Enter a name first before saving.')));
      return;
    }
    const rawAmountStr = String(draft.amount ?? '').trim();
    if (rawAmountStr && (!Number.isFinite(parseFlexibleNumber(rawAmountStr)) || parseFlexibleNumber(rawAmountStr) < 0)) {
      setNotice(text(c('أدخل مبلغاً صحيحاً غير سالب.','Enter a valid non-negative amount.')));
      return;
    }
    if (section === 'commitments' && draft.recurrence !== 'once' && draft.endDate && draft.endDate < draft.date) { setNotice(text(c('تاريخ نهاية التكرار يجب أن يكون بعد تاريخ البداية.','Repeat end date must be on or after the start date.'))); return; }
    let normalizedWealthFields: Partial<RecordItem> = {};
    if (section === 'wealth') {
      const shareRaw = String(draft.ownershipSharePercent ?? '100').trim() || '100';
      const share = parseFlexibleNumber(shareRaw);
      if (!Number.isFinite(share) || share <= 0 || share > 100) {
        setNotice(text(c('نسبة الملكية يجب أن تكون أكبر من صفر وحتى 100%.','Ownership share must be greater than 0% and no more than 100%.')));
        return;
      }
      const normalizeOptionalNum = (val?: string) => {
        const trimmed = String(val ?? '').trim();
        if (!trimmed) return '';
        const parsed = parseFlexibleNumber(trimmed);
        return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : trimmed;
      };
      const normalizedPurchase = normalizeOptionalNum(draft.purchaseAmount);
      const normalizedAmount = rawAmountStr
        ? String(parseFlexibleNumber(rawAmountStr))
        : (normalizedPurchase || '0');
      normalizedWealthFields = {
        assetType: draft.assetType || 'property',
        status: statusValues.wealth.includes(draft.status) ? draft.status : 'owned',
        ownershipSharePercent: String(share),
        amount: normalizedAmount,
        purchaseAmount: normalizedPurchase || undefined,
        liabilityAmount: normalizeOptionalNum(draft.liabilityAmount) || undefined,
        area: normalizeOptionalNum(draft.area) || undefined,
        rentalIncomeMonthly: normalizeOptionalNum(draft.rentalIncomeMonthly) || undefined,
        goldWeightGrams: normalizeOptionalNum(draft.goldWeightGrams) || undefined,
        investmentUnits: normalizeOptionalNum(draft.investmentUnits) || undefined,
        investmentAnnualReturn: normalizeOptionalNum(draft.investmentAnnualReturn) || undefined,
        vehicleYear: normalizeOptionalNum(draft.vehicleYear) || undefined,
        vehicleOdometer: normalizeOptionalNum(draft.vehicleOdometer) || undefined,
        valuationDate: draft.valuationDate || draft.date || today(),
      };
    }
    if (section === 'commitments') {
      const normalizedTitle = draft.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const amount = parseFlexibleNumber(draft.amount).toFixed(3);
      const recurrence = draft.recurrence || 'once';
      const dueDay = Number(draft.dueDay) || Number((draft.date || '').slice(-2)) || 1;
      const duplicate = (all.commitments ?? []).find(row => {
        if (row.id === editing?.id) return false;
        if (row.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase() !== normalizedTitle ||
            parseFlexibleNumber(row.amount).toFixed(3) !== amount || row.currency !== draft.currency) return false;
        const existingRecurrence = row.recurrence || 'once';
        if (recurrence !== existingRecurrence) return false;
        if (recurrence === 'once') return (row.date || '') === draft.date;
        const existingStart = row.startDate || row.date || '';
        const newStart = draft.date || '';
        const existingEnd = row.endDate || '9999-12-31';
        const newEnd = draft.endDate || '9999-12-31';
        const existingDay = row.dueDay || Number(existingStart.slice(-2)) || 1;
        return existingDay === dueDay && (recurrence !== 'yearly' || existingStart.slice(5, 7) === newStart.slice(5, 7)) && existingStart <= newEnd && newStart <= existingEnd;
      });
      if (duplicate) {
        setNotice(text(c('تنبيه: يوجد التزام مسجل بنفس الاسم والمبلغ والعملة وله نفس موعد الاستحقاق أو فترة تكرار متداخلة. لم يتم حفظ التكرار.','Warning: an obligation with the same name, amount and currency already exists for this due date or an overlapping monthly period. The duplicate was not saved.')));
        return;
      }
    }
    try {
      const rawConfig = localStorage.getItem('aamaly-control-center-v1');
      const relationConfig = rawConfig ? JSON.parse(rawConfig) as { moduleFields?: Record<string, Array<{ id: string; label: string; type: string; relationTo?: string }>>; records?: Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>> } : null;
      const fields = relationConfig?.moduleFields?.[section] || [];
      const invalidDefinition = fields.find(field => {
        if (field.type !== 'relation') return false;
        const targetModule = field.relationTo === 'finance' ? 'money' : field.relationTo;
        return !targetModule || (!Array.isArray(all[targetModule]) && !Array.isArray(relationConfig?.records?.[targetModule]));
      });
      if (invalidDefinition) {
        setNotice(text(c('تعريف العلاقة في الحقل «' + invalidDefinition.label + '» يشير إلى وحدة غير موجودة.','The relation definition in field "' + invalidDefinition.label + '" points to an unknown module.')));
        return;
      }
      const invalidValueField = findInvalidCustomFieldValue(fields, draft.customFields);
      if (invalidValueField) {
        setNotice(text(c('قيمة الحقل المخصص «' + invalidValueField + '» غير متوافقة مع نوع الحقل.','The value in custom field "' + invalidValueField + '" does not match its field type.')));
        return;
      }
      const invalidField = findInvalidCustomRelationField(
        fields,
        draft.customFields as Record<string, string | number | boolean> | undefined,
        (targetModuleId, targetRecordId) => {
          const normalizedModule = targetModuleId === 'finance' ? 'money' : targetModuleId;
          const records = [...(all[normalizedModule] || []), ...(relationConfig?.records?.[normalizedModule] || [])];
          return records.some(item => item.id === targetRecordId);
        }
      );
      if (invalidField) {
        setNotice(text(c('العلاقة في الحقل «' + invalidField + '» غير صحيحة أو تشير إلى سجل غير موجود.','The relation in field "' + invalidField + '" is invalid or points to a missing record.')));
        return;
      }
    } catch {
      setNotice(text(c('تعذر التحقق من العلاقات المخصصة. لم يتم حفظ السجل.','Could not validate custom relations. The record was not saved.')));
      return;
    }
    if (section === 'money' && editing && (editing.kind === 'bank' || editing.kind === 'cash') && draft.currency !== editing.currency) {
      const hasLinkedMovements = (all.money ?? []).some(row => row.id !== editing.id && (
        row.accountId === editing.id || row.fromAccountId === editing.id || row.toAccountId === editing.id ||
        (!row.accountId && (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === editing.title.trim().toLocaleLowerCase()) ||
        (!row.fromAccountId && (row.fromAccount ?? '').trim().toLocaleLowerCase() === editing.title.trim().toLocaleLowerCase()) ||
        (!row.toAccountId && (row.toAccount ?? '').trim().toLocaleLowerCase() === editing.title.trim().toLocaleLowerCase())
      ));
      if (hasLinkedMovements) { setNotice(text(c('لا يمكن تغيير عملة حساب مرتبط بحركات مالية. أنشئ حساباً جديداً بالعملة المطلوبة وانقل الحركات إليه أولاً.','You cannot change the currency of an account with linked transactions. Create a new account in the required currency and move the transactions first.'))); return; }
    }
    if (section === 'money' && draft.kind === 'transfer') {
      const sourceAmount = parseFlexibleNumber(draft.amount);
      if (!transferFromAccount || !transferToAccount || transferFromAccount.id === transferToAccount.id) { setNotice(text(c('اختر حسابين مختلفين وصحيحين للتحويل.','Choose two valid, different accounts for the transfer.'))); return; }
      if (transferFromAccount.currency !== draft.currency) { setNotice(text(c('عملة مبلغ التحويل يجب أن تطابق عملة حساب المصدر.','The transfer source amount must use the source account currency.'))); return; }
      if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) { setNotice(text(c('أدخل مبلغاً صحيحاً أكبر من صفر للتحويل.','Enter a valid source amount greater than zero.'))); return; }
      if (transferFromAccount.currency !== transferToAccount.currency) {
        const receivedAmount = parseFlexibleNumber(draft.convertedAmount || 0);
        if (!Number.isFinite(receivedAmount) || receivedAmount <= 0) { setNotice(text(c('أدخل المبلغ الذي وصل فعلياً إلى حساب الوجهة.','Enter the actual amount received by the destination account.'))); return; }
      }
    }
    if (section === 'money' && draft.kind === 'expense' && !draft.accountId) { setNotice(text(c('اختار الحساب البنكي أو الكاش الذي تم منه المصروف.','Choose the bank account or cash wallet used for this expense.'))); return; }
    if (section === 'money' && (draft.kind === 'income' || draft.kind === 'expense') && draft.accountId) {
      const linked = (all.money ?? []).find(row => row.id === draft.accountId && (row.kind === 'bank' || row.kind === 'cash'));
      if (!linked || linked.currency !== draft.currency) { setNotice(text(c('الحساب المرتبط غير صالح أو عملته مختلفة عن عملة الحركة.','The linked account is invalid or uses a different currency from this transaction.'))); return; }
    }
    const isAccount = section === 'money' && (draft.kind === 'bank' || draft.kind === 'cash');
    if (isAccount && (all.money ?? []).some(row => row.id !== editing?.id && (row.kind === 'bank' || row.kind === 'cash') && row.title.trim().toLocaleLowerCase() === draft.title.trim().toLocaleLowerCase())) {
      setNotice(text(c('يوجد حساب آخر بالاسم نفسه. اختر اسمًا مميزًا حتى لا تختلط روابط الحركات القديمة.','Another account already uses this name. Choose a unique name to keep legacy transaction links unambiguous.')));
      return;
    }
    const effectiveWealthAmount = section === 'wealth' ? (normalizedWealthFields.amount ?? rawAmountStr) : draft.amount;
    const valuationChanged = !!editing && section === 'wealth' && (
      editing.amount !== effectiveWealthAmount ||
      (editing.valuationDate || editing.date) !== (draft.valuationDate || draft.date) ||
      (editing.valuationSource || '') !== (draft.valuationSource || '')
    );
    const valuationHistory = section === 'wealth' ? (() => {
      const history = [...(editing?.valuationHistory ?? [])];
      if (!editing) return [{ date: draft.valuationDate || draft.date || today(), value: effectiveWealthAmount, source: draft.valuationSource || 'Initial valuation' }];
      const previous = { date: editing.valuationDate || editing.date, value: editing.amount, source: editing.valuationSource || 'Previous valuation' };
      const last = history[history.length - 1];
      if (!last || last.date !== previous.date || last.value !== previous.value || last.source !== previous.source) history.push(previous);
      if (valuationChanged) {
        const current = { date: draft.valuationDate || draft.date || today(), value: effectiveWealthAmount, source: draft.valuationSource || 'Updated valuation' };
        const latest = history[history.length - 1];
        if (!latest || latest.date !== current.date || latest.value !== current.value || latest.source !== current.source) history.push(current);
      }
      return history;
    })() : draft.valuationHistory;
    const transferFields = transferFromAccount && transferToAccount ? {
      currency: transferFromAccount.currency,
      toCurrency: transferToAccount.currency,
      convertedAmount: transferFromAccount.currency === transferToAccount.currency ? undefined : parseFlexibleNumber(draft.convertedAmount || 0).toFixed(3),
    } : {};
    const record: RecordItem = { ...draft, ...transferFields, ...normalizedWealthFields, ...(section === 'commitments' ? { recurrence: draft.recurrence || 'once', plannerCategory: draft.category || 'أخرى', startDate: draft.date, dueDay: Math.max(1, Math.min(31, Number(draft.dueDay) || Number((draft.date || '').slice(-2)) || 1)), priority: draft.priority || 'essential', endDate: draft.recurrence !== 'once' ? (draft.endDate || '') : '' } : {}), valuationHistory, country: isAccount && draft.kind === 'bank' ? (draft.country ?? 'KW') : draft.country, amount: isAccount ? (draft.openingBalance ?? draft.amount) : (section === 'wealth' ? effectiveWealthAmount : draft.amount), openingBalance: isAccount ? (draft.openingBalance ?? draft.amount) : undefined, title: cleanTitle, id: editing?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())), updatedAt: new Date().toISOString() };
    const normalizedInstallmentRecord: RecordItem =
      section === 'installments' && editing && editing.status !== 'paid' && record.status === 'overdue' && Boolean(record.date) && record.date >= today()
        ? { ...record, status: 'upcoming' }
        : record;
    if (section === 'installments' && editing && draft.status !== editing.status) {
      setNotice(text(c('غيّر حالة القسط من زر السداد في الجدول حتى يتم تحديث الدفتر المالي تلقائياً.','Change installment status using the payment button in the schedule so the ledger stays synchronized.')));
      return;
    }
    if (section === 'installments' && editing) {
      const linkedLedger = (all.money ?? []).filter(row => row.sourceInstallmentId === editing.id);
      if (editing.tranches?.length && draft.amount !== editing.amount) {
        setNotice(text(c('هذا القسط مقسّم إلى دفعات جزئية. عدّل مبالغ الدفعات من تفاصيلها حتى يظل مجموعها مطابقاً.','This installment is split into collection tranches. Change tranche amounts in their breakdown so the total remains consistent.')));
        return;
      }
      if (linkedLedger.length && draft.currency !== editing.currency) {
        setNotice(text(c('لا يمكن تغيير عملة قسط له حركة مالية مسجلة.','The currency cannot be changed while this installment has a posted ledger entry.')));
        return;
      }
    }
    if (section === 'money' && editing && (editing.kind === 'bank' || editing.kind === 'cash')) {
      const oldName = editing.title.trim().toLocaleLowerCase();
      setAll(prev => ({
        ...prev,
        money: (prev.money ?? []).map(row => {
          if (row.id === editing.id) return record;
          const matches = (value?: string) => (value ?? '').trim().toLocaleLowerCase() === oldName;
          if (row.sourceSalaryId || row.sourceInstallmentId || row.sourceDownPaymentId || row.sourceEgyptItemId || row.sourceHouseholdItemId) return {
            ...row,
            ...(row.accountId === editing.id || (!row.accountId && matches(row.accountName ?? row.related)) ? { accountId: editing.id, accountName: record.title } : {}),
            ...(row.fromAccountId === editing.id ? { fromAccount: record.title } : {}),
            ...(row.toAccountId === editing.id ? { toAccount: record.title } : {})
          };
          return {
            ...row,
            ...((row.kind === 'income' || row.kind === 'expense') && (row.accountId === editing.id || (!row.accountId && matches(row.accountName ?? row.related))) ? { accountId: editing.id, accountName: record.title } : {}),
            ...(row.kind === 'transfer' && (row.fromAccountId === editing.id || (!row.fromAccountId && matches(row.fromAccount))) ? { fromAccountId: editing.id, fromAccount: record.title } : {}),
            ...(row.kind === 'transfer' && (row.toAccountId === editing.id || (!row.toAccountId && matches(row.toAccount))) ? { toAccountId: editing.id, toAccount: record.title } : {})
          };
        })
      }));
    } else if (section === 'money') {
      setAll(prev => ({ ...prev, money: editing ? (prev.money ?? []).map(row => row.id === editing.id ? record : row) : [record, ...(prev.money ?? [])] }));
    } else if (section === 'installments' && editing) {
      setAll(prev => ({
        ...prev,
        installments: (prev.installments ?? []).map(row => row.id === editing.id ? normalizedInstallmentRecord : row),
        money: (prev.money ?? []).map(row => row.sourceInstallmentId === editing.id && !row.sourceInstallmentTrancheId && !row.sourceInstallmentPaymentId
          ? { ...row, amount: normalizedInstallmentRecord.amount, currency: normalizedInstallmentRecord.currency }
          : row)
      }));
    } else if (section === 'commitments' && editing?.kind === 'expense') {
      setAll(prev => {
        const storedInCommitments = (prev.commitments ?? []).some(row => row.id === editing.id);
        const storedInMoney = (prev.money ?? []).some(row => row.id === editing.id);
        return {
          ...prev,
          commitments: storedInCommitments || !storedInMoney
            ? (prev.commitments ?? []).map(row => row.id === editing.id ? record : row)
            : (prev.commitments ?? []),
          money: storedInMoney
            ? (prev.money ?? []).map(row => row.id === editing.id ? record : row)
            : (prev.money ?? [])
        };
      });
    } else {
      const currentRows = all[section] ?? [];
      const nextSectionRows = editing
        ? currentRows.map(r => r.id === editing.id ? record : r)
        : [record, ...currentRows];
      let nextAll: Record<string, RecordItem[]> = {
        ...all,
        [section]: nextSectionRows,
      };
      if (section === 'goals' && editing) {
        const linkedPlan = (all.commitments ?? []).find(row => !row.isDemo && row.sourceGoalId === editing.id);
        if (linkedPlan) {
          const refreshedPlan = computeSmartGoalPlans(nextAll, availableBalances, readCreditCardStore(), today(), 0.25, salaryDay, egpToKwd).plans.find(plan => plan.goal.id === record.id);
          const adoptedTier = linkedPlan.details?.includes('مريحة') || linkedPlan.details?.includes('Comfortable')
            ? 'comfortable'
            : linkedPlan.details?.includes('معززة') || linkedPlan.details?.includes('Cash-boosted')
              ? 'cash_boosted'
              : 'balanced';
          const refreshedOption = refreshedPlan?.options.find(option => option.tier === adoptedTier);
          const startDate = linkedPlan.startDate || linkedPlan.date || today();
          const endMonth = refreshedOption?.months && refreshedOption.months > 0
            ? shiftYearMonth(startDate.slice(0, 7), refreshedOption.months)
            : '';
          nextAll = {
            ...nextAll,
            commitments: (nextAll.commitments ?? []).map(row => row.id !== linkedPlan.id ? row : ({
              ...row,
              title: text(c('ادخار هدف: ','Goal savings: ')) + record.title,
              related: record.title,
              priority: record.priority || 'important',
              ...(refreshedPlan && refreshedOption ? {
                amount: (refreshedOption.monthlyContribution > 0 ? refreshedOption.monthlyContribution : refreshedOption.upfrontFromCash).toFixed(refreshedPlan.currency === 'KWD' ? 3 : 2),
                currency: refreshedPlan.currency,
                recurrence: refreshedOption.monthlyContribution > 0 ? 'monthly' : 'once',
                endDate: refreshedOption.monthlyContribution > 0 && endMonth ? endMonth + '-' + String(Math.min(28, Number(linkedPlan.dueDay) || 1)).padStart(2, '0') : '',
              } : {}),
            })),
          };
        }
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAll));
        const verifyRaw = localStorage.getItem(STORAGE_KEY);
        const verifyParsed = verifyRaw ? JSON.parse(verifyRaw) as Record<string, RecordItem[]> : null;
        if (!verifyParsed || !(verifyParsed[section] ?? []).some(r => r.id === record.id)) {
          throw new Error('Record verification failed');
        }
      } catch {
        setNotice(text(c('تعذر حفظ السجل على الجهاز. تأكد من مساحة التخزين وحاول مرة أخرى.','Could not save the record on this device. Check storage space and try again.')));
        return;
      }
      setAll(nextAll);
      if (!editing) setQuery('');
    }
    try { localStorage.removeItem(CREATE_DRAFT_KEY); } catch { /* ignore */ }
    setModal(false);
    setEditing(null);
    setNotice(section === 'wealth' ? text(c(editing ? 'تم تحديث بيانات الأصل بنجاح.' : 'تم حفظ الأصل بنجاح.', editing ? 'Asset updated successfully.' : 'Asset saved successfully.')) : '');
  };
  const createSchedule = (event: FormEvent) => {
    event.preventDefault();
    const hasPastInstallments = draft.date < today();
    const confirmedPastPayments = hasPastInstallments
      ? window.confirm(text(c('هل تم سداد الأقساط السابقة حتى اليوم؟\nاضغط موافق لتسجيل الأقساط المستحقة قبل اليوم كمدفوعة، أو إلغاء لتركها غير مسددة.','Have the previous installments been paid up to today?\nChoose OK to mark installments due before today as paid, or Cancel to leave them unpaid.')))
      : false;
    const lastPaidDate = confirmedPastPayments ? (schedule.lastPaidDate || today()) : '';
    const total = parseFlexibleNumber(schedule.total), count = Number(schedule.count), trancheCount = Number(schedule.trancheCount);
    if (!draft.title.trim() || !Number.isFinite(total) || total <= 0 || !Number.isInteger(count) || count < 1 || count > 600 || !Number.isInteger(trancheCount) || trancheCount < 1 || trancheCount > 6) { setNotice(text(c('راجع الاسم والإجمالي وعدد الأشهر/الأقساط وعدد دفعات التحصيل.','Check the name, total, number of periods, and collection tranches.'))); return; }
    const scheduleAccount = (all.money ?? []).find(row => row.id === schedule.accountId && (row.kind === 'bank' || row.kind === 'cash'));
    if (lastPaidDate && !scheduleAccount) {
      setNotice(text(c('اختر حساب السداد الذي خرجت منه الأقساط السابقة قبل تسجيلها كمدفوعة.','Choose the funding account used for the previous installments before recording them as paid.')));
      return;
    }
    const scheduleCurrency = schedule.type === 'association' ? 'EGP' : draft.currency;
    if (schedule.accountId && (!scheduleAccount || !isCompatibleInstallmentAccount(scheduleAccount.currency, scheduleCurrency))) { setNotice(text(c('الحساب المختار غير صالح أو عملته غير متوافقة مع عملة الجدول (يُسمح بالحسابات المصرية والكويتية لجدول EGP/KWD).','The selected account is invalid or incompatible with the schedule currency (EGP and KWD accounts are interchangeable).'))); return; }
    if (schedule.type === 'property' && (schedule.assetId === 'new' || !(all.wealth ?? []).some(asset => asset.id === schedule.assetId)) && (!schedule.area || parseFlexibleNumber(schedule.area) <= 0 || !schedule.pricePerMeter || parseFlexibleNumber(schedule.pricePerMeter) <= 0)) { setNotice(text(c('أدخل مساحة العقار وسعر المتر بشكل صحيح.','Enter a valid property area and price per square metre.'))); return; }
    const scheduleId = 'schedule-' + (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now());
    const downPaymentAmount = schedule.type === 'property' ? parseFlexibleNumber(schedule.downPayment || 0) : 0;
    if (!Number.isFinite(downPaymentAmount) || downPaymentAmount < 0 || (schedule.type === 'property' && downPaymentAmount >= total)) {
      setNotice(text(c('يجب أن يكون المقدم صفرًا أو أقل من إجمالي قيمة العقار.','The down payment must be zero or less than the total property value.')));
      return;
    }
    const allPropertyChargeAmounts = [
      downPaymentAmount,
      parseFlexibleNumber(schedule.adminFees || 0),
      parseFlexibleNumber(schedule.insuranceFee || 0),
      parseFlexibleNumber(schedule.maintenanceDeposit || 0),
    ];
    if (schedule.type === 'property' && allPropertyChargeAmounts.some(amount => amount < 0)) {
      setNotice(text(c('لا يمكن أن تكون قيمة أي رسم عقاري سالبة.','Property charge amounts cannot be negative.')));
      return;
    }
    const paidPropertyChargeAmounts = [
      schedule.downPaymentStatus === 'paid' ? downPaymentAmount : 0,
      schedule.adminFeesStatus === 'paid' ? parseFlexibleNumber(schedule.adminFees || 0) : 0,
      schedule.insuranceStatus === 'paid' ? parseFlexibleNumber(schedule.insuranceFee || 0) : 0,
      schedule.maintenanceDepositStatus === 'paid' ? parseFlexibleNumber(schedule.maintenanceDeposit || 0) : 0,
    ];
    if (schedule.type === 'property' && paidPropertyChargeAmounts.some(amount => amount > 0) &&
        (!scheduleAccount || !isCompatibleInstallmentAccount(scheduleAccount.currency, draft.currency))) {
      setNotice(text(c('اختر حساباً بنكياً أو نقدياً متوافقاً (مصري أو كويتي لعملتي EGP/KWD) قبل تسجيل أي رسم كمدفوع.','Choose a compatible bank or cash account (EGP or KWD for EGP/KWD schedules) before marking any property charge as paid.')));
      return;
    }
    const installmentTotal = schedule.type === 'property' ? total - downPaymentAmount : total;
    const expectedFinalDate = calculateScheduleLastDate(draft.date, count, schedule.frequency);
    const enteredFinalDate = schedule.lastDate || calculatedLastDate;
    if (enteredFinalDate !== expectedFinalDate) {
      setNotice(text(c('عدد الأقساط لا يتوافق مع تاريخ أول وآخر قسط. راجع عدد الأقساط أو التواريخ أو دورية السداد.','The installment count does not match the first and final installment dates. Please review the count, dates, or payment frequency.')));
      return;
    }
    if (lastPaidDate && (lastPaidDate < draft.date || lastPaidDate > (schedule.lastDate || calculatedLastDate))) {
      setNotice(text(c('تاريخ آخر قسط مسدد يجب أن يقع بين تاريخ أول وآخر قسط.','The last-paid installment date must fall between the first and final installment dates.')));
      return;
    }
    const annualAmount = parseFlexibleNumber(schedule.annualAmount || 0);
    const annualDate = schedule.annualDate ? new Date(schedule.annualDate + 'T12:00:00') : null;
    if (annualAmount > 0 && (!annualDate || schedule.frequency === 'yearly' || schedule.annualDate < draft.date || schedule.annualDate > (schedule.lastDate || calculatedLastDate))) {
      setNotice(text(c('أدخل تاريخًا للدفعة السنوية داخل مدة الجدول، ولا تستخدم دفعة سنوية إضافية مع جدول سنوي.','Choose an annual payment date within the schedule period; separate annual payments are not available for yearly schedules.')));
      return;
    }
    const annualRowsCount = annualAmount > 0 && annualDate ? Math.max(0, Math.floor((count - 1) / (schedule.frequency === 'quarterly' ? 4 : 12)) + 1) : 0;
    if (annualAmount < 0 || !Number.isFinite(annualAmount) || annualAmount * annualRowsCount >= installmentTotal) { setNotice(text(c('راجع قيمة الدفعة السنوية؛ يجب أن تكون أقل من إجمالي الأقساط بعد خصم المقدم.','Check the annual payment amount; it must be less than the installment balance after the down payment.'))); return; }
    const recurringTotal = installmentTotal - annualAmount * annualRowsCount;
    const manualLast = schedule.lastInstallmentAmount.trim() ? parseFlexibleNumber(schedule.lastInstallmentAmount) : null;
    if (manualLast !== null && (!Number.isFinite(manualLast) || manualLast < 0 || manualLast > recurringTotal || (count === 1 && Math.abs(manualLast - recurringTotal) > 0.001))) {
      setNotice(text(c('قيمة آخر قسط غير صحيحة؛ يجب ألا تتجاوز المتبقي من الجدول، وإذا كان قسطًا واحدًا فيجب أن تساوي الإجمالي المتبقي.','The final installment must not exceed the remaining schedule balance; for a one-installment schedule it must equal the remaining total.')));
      return;
    }
    const regular = Math.floor(((recurringTotal - (manualLast ?? 0)) / (manualLast === null ? count : Math.max(1, count - 1))) * 1000) / 1000;
    const last = manualLast === null
      ? Math.round((recurringTotal - regular * (count - 1)) * 1000) / 1000
      : Math.round(manualLast * 1000) / 1000;
    const penultimate = manualLast !== null && count > 1
      ? Math.round((recurringTotal - last - regular * (count - 2)) * 1000) / 1000
      : regular;
    const dueDates: string[] = [];
    let assetId = schedule.assetId;
    let nextWealth = all.wealth ?? [];
    const linkedAsset = nextWealth.find(asset => asset.id === assetId);
    const rows: RecordItem[] = Array.from({ length: count }, (_, i) => {
      let dueDate = calculateInstallmentDate(draft.date, i, schedule.frequency);
      if (i === count - 1 && (schedule.lastDate || calculatedLastDate)) dueDate = schedule.lastDate || calculatedLastDate;
      dueDates.push(dueDate);
      const monthlyAmount = i === count - 1 ? last : i === count - 2 ? penultimate : regular;
      const trancheRegular = Math.floor((monthlyAmount / trancheCount) * 1000) / 1000;
      const initiallyPaid = !!lastPaidDate && dueDate <= lastPaidDate;
      const tranches = schedule.type === 'association' ? Array.from({length:trancheCount},(_,j)=>({id:scheduleId+'-'+i+'-'+j,amount:String(j===trancheCount-1?Math.round((monthlyAmount-trancheRegular*(trancheCount-1))*1000)/1000:trancheRegular),date:dueDate,status:initiallyPaid ? 'collected' as const : 'expected' as const,actualDate:initiallyPaid ? (dueDate === lastPaidDate ? lastPaidDate : dueDate) : undefined})) : undefined;
      return {
        id: (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + i)),
        title: draft.title.trim(), amount: String(monthlyAmount.toFixed(3)), currency: schedule.type === 'association' ? 'EGP' : draft.currency,
        date: dueDate, status: initiallyPaid ? 'paid' : 'upcoming', paidDate: initiallyPaid ? (dueDate === lastPaidDate ? lastPaidDate : dueDate) : undefined, details: '',
        related: draft.related, scheduleId, scheduleType: schedule.type, assetId: schedule.type === 'other' && linkedAsset ? linkedAsset.id : undefined, scheduleTotal: String(installmentTotal), scheduleCount: count, scheduleFrequency: schedule.frequency, rowType: 'regular', accountId: schedule.accountId || undefined, accountName: scheduleAccount?.title,
        area: schedule.type === 'property' ? schedule.area : undefined, pricePerMeter: schedule.type === 'property' ? schedule.pricePerMeter : undefined,
        downPayment: schedule.type === 'property' ? schedule.downPayment : undefined, adminFees: schedule.type === 'property' ? schedule.adminFees : undefined, adminFeesDate: schedule.type === 'property' ? (schedule.adminFeesDate || draft.date) : undefined, adminFeesStatus: schedule.type === 'property' ? schedule.adminFeesStatus : undefined,
        insuranceFee: schedule.type === 'property' ? schedule.insuranceFee : undefined, insuranceDate: schedule.type === 'property' ? (schedule.insuranceDate || draft.date) : undefined, insuranceStatus: schedule.type === 'property' ? schedule.insuranceStatus : undefined,
        maintenanceDeposit: schedule.type === 'property' ? schedule.maintenanceDeposit : undefined, maintenanceDate: schedule.type === 'property' ? (schedule.maintenanceDate || draft.date) : undefined, downPaymentDate: schedule.type === 'property' ? (schedule.downPaymentDate || draft.date) : undefined, downPaymentStatus: schedule.type === 'property' ? schedule.downPaymentStatus : undefined, maintenanceDepositStatus: schedule.type === 'property' ? schedule.maintenanceDepositStatus : undefined, downPaymentNotes: schedule.type === 'property' ? linkedAsset?.downPaymentNotes : undefined,
        associationMonths: schedule.type === 'association' ? count : undefined, associationStart: schedule.type === 'association' ? dueDate : undefined,
        associationEnd: schedule.type === 'association' ? dueDate : undefined, tranches
      };
    });
    if (annualRowsCount > 0 && annualDate) {
      const annualRows: RecordItem[] = Array.from({length: annualRowsCount}, (_, i) => {
        const due = new Date(annualDate.getTime()); due.setFullYear(due.getFullYear() + i);
        const date = [due.getFullYear(),String(due.getMonth()+1).padStart(2,'0'),String(due.getDate()).padStart(2,'0')].join('-');
        const initiallyPaid = !!lastPaidDate && date <= lastPaidDate;
        return {...rows[0], id: (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()+count+i)), title: text(c('الدفعة السنوية · ','Annual payment · ')) + (i+1), amount: annualAmount.toFixed(3), date, status: initiallyPaid ? 'paid' : 'upcoming', paidDate: initiallyPaid ? (date === lastPaidDate ? lastPaidDate : date) : undefined, details:'', rowType:'annual', tranches:undefined};
      });
      rows.push(...annualRows);
    }
    if (schedule.type === 'property') {
      if (assetId === 'new' || !nextWealth.some(asset => asset.id === assetId)) {
        assetId = 'asset-' + scheduleId;
        const asset: RecordItem = { id: assetId, title: draft.title.trim(), amount: String(Math.round(parseFlexibleNumber(schedule.area) * parseFlexibleNumber(schedule.pricePerMeter) * 1000) / 1000), purchaseAmount: String(Math.round(parseFlexibleNumber(schedule.area) * parseFlexibleNumber(schedule.pricePerMeter) * 1000) / 1000), purchaseDate: draft.date, currency: draft.currency, date: draft.date, status: 'owned', details: text(c('أصل أُنشئ تلقائياً من جدول الأقساط.','Asset created automatically from its installment schedule.')) + ' · ' + schedule.area + ' m² × ' + schedule.pricePerMeter + ' / m²', related: draft.related, area: schedule.area, pricePerMeter: schedule.pricePerMeter, downPayment: schedule.downPayment, adminFees: schedule.adminFees, adminFeesDate: schedule.adminFeesDate || draft.date, adminFeesStatus: schedule.adminFeesStatus, insuranceFee: schedule.insuranceFee, insuranceDate: schedule.insuranceDate || draft.date, insuranceStatus: schedule.insuranceStatus, maintenanceDeposit: schedule.maintenanceDeposit, maintenanceDate: schedule.maintenanceDate || draft.date, downPaymentDate: schedule.downPaymentDate || draft.date, downPaymentStatus: schedule.downPaymentStatus, maintenanceDepositStatus: schedule.maintenanceDepositStatus, downPaymentNotes: '' };
        nextWealth = [asset, ...nextWealth];
      } else {
        const propertyValue = parseFlexibleNumber(schedule.area) * parseFlexibleNumber(schedule.pricePerMeter);
        nextWealth = nextWealth.map(asset => asset.id === assetId ? {
          ...asset,
          title: draft.title.trim(),
          // Keep the latest market valuation separate from the installment purchase cost.
          purchaseAmount: asset.purchaseAmount || (propertyValue > 0 ? String(Math.round(propertyValue * 1000) / 1000) : undefined),
          purchaseDate: asset.purchaseDate || draft.date,
          currency: draft.currency,
          area: schedule.area,
          pricePerMeter: schedule.pricePerMeter,
          downPayment: schedule.downPayment,
          downPaymentDate: schedule.downPaymentDate || draft.date,
          downPaymentStatus: schedule.downPaymentStatus,
          adminFees: schedule.adminFees,
          adminFeesDate: schedule.adminFeesDate || draft.date,
          adminFeesStatus: schedule.adminFeesStatus,
          insuranceFee: schedule.insuranceFee,
          insuranceDate: schedule.insuranceDate || draft.date,
          insuranceStatus: schedule.insuranceStatus,
          maintenanceDeposit: schedule.maintenanceDeposit,
          maintenanceDate: schedule.maintenanceDate || draft.date,
          maintenanceDepositStatus: schedule.maintenanceDepositStatus,
          updatedAt: new Date().toISOString(),
        } : asset);
      }
      rows.forEach(row => { row.assetId = assetId; row.related = draft.title.trim(); });
    }
    if (schedule.type === 'association') {
      const finalDate = dueDates[dueDates.length-1];
      rows.forEach(row => { row.associationEnd = finalDate; });
    }
    const linkedAssetRecord = nextWealth.find(asset => asset.id === assetId);
    const linkedOwnerShare = linkedAssetRecord
      ? Math.max(0.0001, Math.min(1, parseFlexibleNumber(linkedAssetRecord.ownershipSharePercent ?? '100') / 100))
      : 1;
    const initialLedgerEntries: RecordItem[] = !scheduleAccount ? [] : rows.filter(row => row.status === 'paid').flatMap(row => {
      const paymentDate = row.paidDate || row.date;
      const isCrossCurrency = scheduleAccount.currency !== row.currency;
      if (row.tranches?.length) return row.tranches.flatMap(tranche => {
        const ownerTrancheAmt = sumMoneyValues([parseFlexibleNumber(tranche.amount || 0) * linkedOwnerShare]);
        const converted = convertInstallmentAmountForAccount(ownerTrancheAmt, row.currency, scheduleAccount.currency, egpToKwd);
        if (converted === null) return [];
        const postedAmt = converted.toFixed(3);
        return [{
          id: 'installment-tranche-ledger-' + tranche.id, sourceInstallmentId: row.id, sourceInstallmentTrancheId: tranche.id,
          title: row.title + ' · ' + ownerTrancheAmt.toFixed(3), amount: postedAmt, currency: scheduleAccount.currency,
          ...(isCrossCurrency ? { originalAmount: ownerTrancheAmt.toFixed(3), originalCurrency: row.currency } : {}),
          date: tranche.actualDate || paymentDate, status: 'completed',
          details: isCrossCurrency ? `Historical cross-currency payment (${ownerTrancheAmt.toFixed(3)} ${row.currency})` : 'Historical payment posted from installment schedule',
          related: row.title, kind: 'expense', category: row.scheduleType === 'association' ? 'جمعية' : 'قسط', accountId: scheduleAccount.id, accountName: scheduleAccount.title
        }];
      });
      const ownerRowAmt = sumMoneyValues([parseFlexibleNumber(row.amount || 0) * linkedOwnerShare]);
      const convertedRow = convertInstallmentAmountForAccount(ownerRowAmt, row.currency, scheduleAccount.currency, egpToKwd);
      if (convertedRow === null) return [];
      const postedRowAmt = convertedRow.toFixed(3);
      return [{
        id: 'installment-ledger-' + row.id, sourceInstallmentId: row.id, title: row.title, amount: postedRowAmt, currency: scheduleAccount.currency,
        ...(isCrossCurrency ? { originalAmount: ownerRowAmt.toFixed(3), originalCurrency: row.currency } : {}),
        date: paymentDate, status: 'completed',
        details: isCrossCurrency ? `Historical cross-currency payment (${ownerRowAmt.toFixed(3)} ${row.currency})` : 'Historical payment posted from installment schedule',
        related: row.title, kind: 'expense', category: row.scheduleType === 'association' ? 'جمعية' : 'قسط', accountId: scheduleAccount.id, accountName: scheduleAccount.title
      }];
    });
    const initialPropertyChargeLedgerEntries: RecordItem[] = schedule.type === 'property' && scheduleAccount ? [
      { type: 'downPayment' as const, amount: sumMoneyValues([downPaymentAmount * linkedOwnerShare]), date: schedule.downPaymentDate || draft.date, status: schedule.downPaymentStatus, label: 'مقدم العقار', category: 'مقدم عقار' },
      { type: 'adminFees' as const, amount: sumMoneyValues([parseFlexibleNumber(schedule.adminFees || 0) * linkedOwnerShare]), date: schedule.adminFeesDate || draft.date, status: schedule.adminFeesStatus, label: 'المصاريف الإدارية', category: 'مصاريف إدارية للعقار' },
      { type: 'insurance' as const, amount: sumMoneyValues([parseFlexibleNumber(schedule.insuranceFee || 0) * linkedOwnerShare]), date: schedule.insuranceDate || draft.date, status: schedule.insuranceStatus, label: 'تأمين العقار', category: 'تأمين عقار' },
      { type: 'maintenanceDeposit' as const, amount: sumMoneyValues([parseFlexibleNumber(schedule.maintenanceDeposit || 0) * linkedOwnerShare]), date: schedule.maintenanceDate || draft.date, status: schedule.maintenanceDepositStatus, label: 'وديعة الصيانة', category: 'وديعة صيانة' },
    ].filter(charge => charge.status === 'paid' && charge.amount > 0).flatMap(charge => {
      const isCrossCurrency = scheduleAccount.currency !== draft.currency;
      const convertedCharge = convertInstallmentAmountForAccount(charge.amount, draft.currency, scheduleAccount.currency, egpToKwd);
      if (convertedCharge === null) return [];
      const postedAmt = convertedCharge.toFixed(3);
      return [{
        id: 'property-charge-ledger-' + charge.type + '-' + scheduleId,
        sourcePropertyChargeId: scheduleId,
        sourcePropertyChargeType: charge.type,
        title: draft.title.trim() + ' · ' + charge.label,
        amount: postedAmt,
        currency: scheduleAccount.currency,
        ...(isCrossCurrency ? { originalAmount: charge.amount.toFixed(3), originalCurrency: draft.currency } : {}),
        date: charge.date,
        status: 'completed',
        details: isCrossCurrency ? `Historical cross-currency property charge (${charge.amount.toFixed(3)} ${draft.currency})` : 'Historical property charge payment posted from the selected funding account',
        related: draft.title.trim(),
        kind: 'expense',
        category: charge.category,
        accountId: scheduleAccount.id,
        accountName: scheduleAccount.title,
        paymentMethod: scheduleAccount.title,
      }];
    }) : [];
    // Persist and verify the complete schedule before closing the form. React state
    // updates are asynchronous, so relying only on the persistence effect can report
    // success even when the local write fails.
    const savedAt = new Date().toISOString();
    const persistedRows = rows.map(row => ({ ...row, updatedAt: savedAt }));
    const persistedLedgerEntries = [...initialLedgerEntries, ...initialPropertyChargeLedgerEntries]
      .map(row => ({ ...row, updatedAt: savedAt }));
    const nextAll: Record<string, RecordItem[]> = {
      ...all,
      installments: [...persistedRows, ...(all.installments ?? [])],
      money: [...(all.money ?? []), ...persistedLedgerEntries],
      ...(schedule.type === 'property' ? { wealth: nextWealth } : {}),
    };
    try {
      const serialized = JSON.stringify(nextAll);
      localStorage.setItem(STORAGE_KEY, serialized);
      const savedRaw = localStorage.getItem(STORAGE_KEY);
      if (!savedRaw) throw new Error('Local workspace snapshot is missing after write');
      const savedSnapshot = JSON.parse(savedRaw) as Record<string, RecordItem[]>;
      const savedScheduleRows = (savedSnapshot.installments ?? []).filter(row => row.scheduleId === scheduleId);
      const expectedIds = new Set(persistedRows.map(row => row.id));
      if (savedScheduleRows.length !== persistedRows.length || persistedRows.some(row => !savedScheduleRows.some(saved => saved.id === row.id && expectedIds.has(saved.id)))) {
        throw new Error('Installment schedule verification failed');
      }
    } catch {
      setNotice(text(c('تعذر حفظ جدول الأقساط على الجهاز. لم يتم إغلاق النموذج؛ حاول مرة أخرى بعد التأكد من مساحة التخزين.','The installment schedule could not be saved on this device. The form is still open; check available storage and try again.')));
      return;
    }
    setAll(nextAll);
    localStorage.removeItem(CREATE_DRAFT_KEY);
    setModal(false); setSelectedScheduleId(scheduleId);
    setNotice(text(c('تم حفظ جدول الأقساط على الجهاز. جارٍ مزامنته سحابياً.','Installment schedule saved on this device. Cloud sync is in progress.')));
  };
  const confirmDeleteBankMove = () => {
    const target = bankMoveDeleteTarget;
    if (!target) return;
    recordDeletedIds([target.id]);
    setAll(prev => ({ ...prev, money: (prev.money ?? []).filter(row => row.id !== target.id) }));
    setBankMoveDeleteTarget(null);
    const feedback = text(c('تم حذف الحركة من الحساب وإعادة احتساب الرصيد بنجاح.','Transaction deleted and account balance recalculated.'));
    setBankSmsFeedback(feedback);
    setNotice(feedback);
  };
  const confirmUnlinkBankMove = () => {
    const target = bankMoveDeleteTarget;
    if (!target) return;
    setAll(prev => ({
      ...prev,
      money: (prev.money ?? []).map(row => row.id === target.id
        ? { ...row, bankSmsFingerprint: undefined, bankSmsImported: undefined, bankStatementFingerprint: undefined, bankStatementImported: undefined }
        : row),
    }));
    setBankMoveDeleteTarget(null);
    const feedback = text(c('تم إلغاء ربط رسالة البنك مع الاحتفاظ بالحركة الأصلية.','Bank message link removed; the original transaction was kept.'));
    setBankSmsFeedback(feedback);
    setNotice(feedback);
  };
  const openReclassifyMove = (move: RecordItem, accountId?: string) => {
    const inferredType: StatementAccountingType = move.accountingType ?? (
      move.kind === 'expense' ? 'personal_expense'
        : move.kind === 'income' ? 'personal_income'
          : move.kind === 'custody' ? 'custody'
            : move.kind === 'company_funds' ? 'company'
              : move.kind === 'person_ledger' ? 'person'
                : move.kind === 'transfer' ? 'internal_transfer'
                  : 'unclassified'
    );
    const isOutgoing = move.movementDirection === 'out' || move.kind === 'expense' || (move.kind === 'transfer' && move.fromAccountId === accountId);
    setReclassifyMoveTarget(move);
    setReclassifyDraft({
      accountingType: inferredType,
      category: move.category || '',
      counterpartyId: move.counterpartyId || '',
      counterpartyName: move.counterpartyName || '',
      transferAccountId: move.kind === 'transfer'
        ? (isOutgoing ? (move.toAccountId || '') : (move.fromAccountId || ''))
        : '',
    });
  };
  const confirmReclassifyMove = (event: FormEvent) => {
    event.preventDefault();
    const target = reclassifyMoveTarget;
    if (!target) return;
    const type = reclassifyDraft.accountingType;
    const baseAccountId = target.accountId || (target.movementDirection === 'out' ? target.fromAccountId : target.toAccountId) || '';
    const baseAccount = (all.money ?? []).find(row => row.id === baseAccountId && (row.kind === 'bank' || row.kind === 'cash'));
    const direction: 'in' | 'out' = target.movementDirection ?? (
      target.kind === 'income' ? 'in'
        : target.kind === 'expense' ? 'out'
          : target.kind === 'transfer' && target.toAccountId === baseAccountId ? 'in'
            : 'out'
    );
    let patch: Partial<RecordItem> = {
      accountingType: type,
      movementDirection: direction,
      accountId: baseAccount?.id ?? target.accountId,
      accountName: baseAccount?.title ?? target.accountName,
      counterpartyId: undefined,
      counterpartyName: undefined,
      counterpartyType: undefined,
      fromAccountId: undefined,
      fromAccount: undefined,
      toAccountId: undefined,
      toAccount: undefined,
      toCurrency: undefined,
      convertedAmount: undefined,
    };
    let resolvedCategory = reclassifyDraft.category.trim();
    let resolvedCounterpartyId = reclassifyDraft.counterpartyId;
    let resolvedCounterpartyName = reclassifyDraft.counterpartyName.trim();

    if (type === 'personal_expense') {
      resolvedCategory = resolvedCategory ? handleCreateMoneyCategory('expense', resolvedCategory) : 'أخرى';
      patch = { ...patch, kind: 'expense', category: resolvedCategory };
    } else if (type === 'personal_income') {
      resolvedCategory = resolvedCategory ? handleCreateMoneyCategory('income', resolvedCategory) : 'أخرى';
      patch = { ...patch, kind: 'income', category: resolvedCategory };
    } else if (type === 'person' || type === 'custody' || type === 'company') {
      const entityType = type === 'company' ? 'company' : 'person';
      if (!resolvedCounterpartyId && resolvedCounterpartyName) {
        const entity = handleCreateEntity(entityType, resolvedCounterpartyName);
        resolvedCounterpartyId = entity.id;
        resolvedCounterpartyName = entity.title;
      } else if (resolvedCounterpartyId) {
        const found = (all.people ?? []).find(item => item.id === resolvedCounterpartyId);
        if (found) resolvedCounterpartyName = found.title;
      }
      if (!resolvedCounterpartyId && !resolvedCounterpartyName) {
        setNotice(text(c('اختر أو اكتب اسم الشخص / الشركة أولاً.','Select or enter the person / company name first.')));
        return;
      }
      patch = {
        ...patch,
        kind: type === 'company' ? 'company_funds' : type === 'custody' ? 'custody' : 'person_ledger',
        counterpartyId: resolvedCounterpartyId || undefined,
        counterpartyName: resolvedCounterpartyName || undefined,
        counterpartyType: type === 'company' ? 'company' : type === 'custody' ? 'custody' : 'person',
        category: type === 'custody' ? CUSTODY_CATEGORY_AR : type === 'company' ? 'أموال الشركة' : 'حساب شخص',
        related: resolvedCounterpartyName || target.related,
      };
    } else if (type === 'internal_transfer') {
      const otherAcc = (all.money ?? []).find(row => row.id === reclassifyDraft.transferAccountId && (row.kind === 'bank' || row.kind === 'cash'));
      const isOut = direction === 'out';
      patch = {
        ...patch,
        kind: 'transfer',
        category: isOut ? 'تحويل بين حساباتي (صادر)' : 'تحويل بين حساباتي (وارد)',
        fromAccountId: isOut ? baseAccount?.id : otherAcc?.id,
        fromAccount: isOut ? (baseAccount?.title || target.accountName) : (otherAcc?.title || target.title),
        toAccountId: isOut ? otherAcc?.id : baseAccount?.id,
        toAccount: isOut ? (otherAcc?.title || target.title) : (baseAccount?.title || target.accountName),
        toCurrency: otherAcc?.currency || target.currency,
        ...(otherAcc && otherAcc.currency === target.currency ? { convertedAmount: target.amount } : {}),
      };
    } else {
      patch = { ...patch, kind: 'unclassified', category: 'غير مصنف' };
    }

    setAll(prev => ({
      ...prev,
      money: (prev.money ?? []).map(row => row.id === target.id ? { ...row, ...patch, updatedAt: new Date().toISOString() } : row),
    }));
    if (target.bankStatementFingerprint && type !== 'unclassified') {
      setStatementMemory(prev => ({
        ...prev,
        [target.bankStatementFingerprint!]: {
          accountingType: type,
          category: resolvedCategory || undefined,
          counterpartyId: resolvedCounterpartyId || undefined,
          counterpartyName: resolvedCounterpartyName || undefined,
          transferAccountId: type === 'internal_transfer' ? (reclassifyDraft.transferAccountId || undefined) : undefined,
          updatedAt: new Date().toISOString(),
        },
      }));
    }
    setReclassifyMoveTarget(null);
    setNotice(text(c('تم تحديث التصنيف المحاسبي للحركة بنجاح.','Transaction accounting classification updated.')));
  };
  const remove = (record: RecordItem) => {
    if (section === 'money' && isBankImportedMoneyMovement(record)) {
      setBankMoveDeleteTarget(record);
      return;
    }
    if (record.sourcePropertyChargeId) {
      setNotice(text(c('عدّل أو ألغِ سداد رسوم العقار من تفاصيل جدول العقار حتى يظل الرصيد متزامناً.','Edit or reverse this property payment from its property schedule so the ledger and property status stay synchronized.')));
      return;
    }
    try {
      const rawRelations = localStorage.getItem('aamaly-control-center-v1');
      const relationConfig = rawRelations ? JSON.parse(rawRelations) as { moduleFields?: Record<string, Array<{ id: string; label: string; type: string; relationTo?: string; options?: string[] }>>; records?: Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>> } : null;
      if (relationConfig?.moduleFields) {
        const dependents = findCustomRelationDependents({
          fieldsByModule: relationConfig.moduleFields,
          recordsByModule: { ...(all as Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>>), ...(relationConfig.records || {}) },
          targetModuleId: section,
          targetRecordId: record.id,
        });
        if (dependents.length) {
          const names = dependents.slice(0, 3).map(item => item.recordTitle + ' (' + item.fieldLabel + ')').join('، ');
          setNotice(text(c('لا يمكن حذف السجل لوجود سجلات مرتبطة به: ','Cannot delete this record while linked records exist: ')) + names);
          return;
        }
      }
    } catch { setNotice(text(c('تعذر التحقق من العلاقات المخصصة. لم يتم حذف السجل.','Could not validate custom relations. The record was not deleted.'))); return; }
    if (record.sourceCardFeeType) { setNotice(text(c('هذه الرسوم محسوبة تلقائيًا من إعدادات البطاقة. عدّل الرسوم من البطاقة نفسها.','This fee is generated from the card settings. Change it from the card itself.'))); return; }
    if ((section === 'commitments' || section === 'installments') && record.sourceInstallmentId) {
      setInstallmentDeleteTarget({ kind: 'row', record });
      return;
    }
    if (section === 'installments') {
      setInstallmentDeleteTarget({ kind: 'row', record });
      return;
    }
    if (section === 'money' && (record.sourceSalaryId || record.sourceInstallmentId || record.sourceDownPaymentId || record.sourceCardMoveId || record.sourceEgyptItemId || record.sourceHouseholdItemId)) {
      setNotice(text(c('لا يمكن حذف هذه الحركة مباشرة لأنها مرتبطة بالراتب أو جدول مصر أو مصاريف البيت أو الأقساط أو بطاقة. ألغِها من البند الأصلي.','This entry cannot be deleted directly because it is linked to a table item. Reverse it from its source row.')));
      return;
    }
    if (section === 'money' && (record.kind === 'bank' || record.kind === 'cash')) {
      const hasLinkedMovements = (all.money ?? []).some(row => row.id !== record.id && (
        row.accountId === record.id || row.fromAccountId === record.id || row.toAccountId === record.id ||
        (!row.accountId && (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === record.title.trim().toLocaleLowerCase()) ||
        (!row.fromAccountId && (row.fromAccount ?? '').trim().toLocaleLowerCase() === record.title.trim().toLocaleLowerCase()) ||
        (!row.toAccountId && (row.toAccount ?? '').trim().toLocaleLowerCase() === record.title.trim().toLocaleLowerCase())
      ));
      if (hasLinkedMovements) {
        setNotice(text(c('لا يمكن حذف هذا الحساب لأنه مرتبط بحركات مالية. انقل الحركات إلى حساب آخر أو افصل ارتباطها أولاً للحفاظ على أرصدتك وسجلك المالي.','This account cannot be deleted because it has linked transactions. Move or unlink those transactions first to preserve your balances and financial history.')));
        return;
      }
    }
    if (section === 'wealth' && (all.installments ?? []).some(row => !row.isDemo && row.assetId === record.id)) {
      setNotice(text(c('لا يمكن حذف هذا الأصل لأنه مرتبط بجدول أقساط. غيّر حالته إلى مستبعد أو عالج الجدول المرتبط أولاً.','This asset cannot be deleted while it is linked to an installment schedule. Mark it as disposed or resolve the linked schedule first.')));
      return;
    }
    if (!window.confirm(text(c('هل تريد حذف هذا السجل؟','Delete this record?')))) return;
    if (section === 'goals') {
      const expectedPlanId = 'goal-plan-' + record.id;
      const normalizedTitle = String(record.title || '').trim().toLowerCase();
      const matchesDeletedGoalPlan = (row: RecordItem) => {
        if (row.sourceGoalId === record.id || row.id === expectedPlanId) return true;
        const rowTitle = String(row.title || '').trim();
        const match = rowTitle.match(/^(?:ادخار هدف|goal savings)\s*:\s*(.+)$/i);
        return Boolean(match && match[1].trim().toLowerCase() === normalizedTitle);
      };
      const removedIds = new Set<string>([record.id, expectedPlanId]);
      for (const row of [...(all.commitments ?? []), ...(all.salary ?? [])]) {
        if (matchesDeletedGoalPlan(row)) removedIds.add(row.id);
      }
      recordDeletedIds([...removedIds]);
      setAll(prev => {
        const linkedPlanIds = new Set([
          ...removedIds,
          ...(prev.commitments ?? []).filter(matchesDeletedGoalPlan).map(row => row.id),
          ...(prev.salary ?? []).filter(matchesDeletedGoalPlan).map(row => row.id),
        ]);
        return {
          ...prev,
          goals: (prev.goals ?? []).filter(row => row.id !== record.id),
          commitments: (prev.commitments ?? []).filter(row => !matchesDeletedGoalPlan(row) && !linkedPlanIds.has(row.id)),
          salary: (prev.salary ?? []).filter(row => !matchesDeletedGoalPlan(row) && !linkedPlanIds.has(row.id)),
          money: (prev.money ?? []).filter(row => !(row.sourceSalaryId && linkedPlanIds.has(row.sourceSalaryId))),
        };
      });
      setNotice(text(c('تم حذف الهدف وخطة الادخار المرتبطة به من جدول الراتب.','Goal and its linked savings plan were removed from the salary plan.')));
      return;
    }
    if (section === 'commitments' && record.kind === 'expense') {
      setAll(prev => ({ ...prev, money: (prev.money ?? []).filter(row => row.id !== record.id) }));
      return;
    }
    if (section === 'commitments' && (all.salary ?? []).some(row => row.id === record.id && row.plannerType === 'commitment')) {
      setAll(prev => ({
        ...prev,
        salary: (prev.salary ?? []).filter(row => row.id !== record.id),
        commitments: (prev.commitments ?? []).filter(row => row.id !== record.id),
        money: (prev.money ?? []).filter(row => row.sourceSalaryId !== record.id)
      }));
      setNotice(text(c('تم حذف الالتزام والحركات المالية المرتبطة به.','The commitment and its linked ledger entries were deleted.')));
      return;
    }
    if (section === 'salary') {
      setAll(prev => ({
        ...prev,
        salary: (prev.salary ?? []).filter(row => row.id !== record.id),
        commitments: (prev.commitments ?? []).filter(row => row.id !== record.id),
        money: (prev.money ?? []).filter(row => row.sourceSalaryId !== record.id)
      }));
      return;
    }
    updateRecords((section === 'money' ? records : (all[section] ?? [])).filter(r => r.id !== record.id));
  };
  const requestCommitmentDelete = (title: string, targetRecords: RecordItem[], groupKey?: string) => {
    if (targetRecords.length === 1 && targetRecords[0].sourceInstallmentId) {
      setInstallmentDeleteTarget({ kind: 'row', record: targetRecords[0] });
      return;
    }
    setCommitmentDeleteTarget({ title, groupKey, records: targetRecords });
  };
  const confirmCommitmentDelete = () => {
    const target = commitmentDeleteTarget;
    if (!target) return;
    const ids = new Set(target.records.map(r => r.id));
    const installmentIds = new Set(target.records.map(r => r.sourceInstallmentId).filter((id): id is string => Boolean(id)));
    setAll(prev => ({
      ...prev,
      commitments: (prev.commitments ?? []).filter(row => !ids.has(row.id)),
      salary: (prev.salary ?? []).filter(row => !ids.has(row.id)),
      installments: installmentIds.size ? (prev.installments ?? []).filter(row => !installmentIds.has(row.id)) : (prev.installments ?? []),
      money: (prev.money ?? []).filter(row =>
        !ids.has(row.id) &&
        !(row.sourceSalaryId && ids.has(row.sourceSalaryId)) &&
        !(row.sourceInstallmentId && installmentIds.has(row.sourceInstallmentId)) &&
        !(row.sourceDownPaymentId && installmentIds.has(row.sourceDownPaymentId))
      )
    }));
    if (target.groupKey && selectedCommitmentKey === target.groupKey) setSelectedCommitmentKey(null);
    setCommitmentDeleteTarget(null);
    setNotice(text(c('تم حذف الالتزام بنجاح.','Commitment deleted successfully.')));
  };
  const removeSchedule = (group: { id: string; rows: RecordItem[]; head: RecordItem }) => { setInstallmentDeleteTarget({ kind: 'schedule', group }); };
  const confirmInstallmentDelete = async () => {
    const target = installmentDeleteTarget;
    if (!target || deletingInstallment) return;
    setDeletingInstallment(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const availability = await NativeBiometric.isAvailable();
        if (!availability.isAvailable) throw new Error(text(c('المصادقة الحيوية غير متاحة. لم يتم حذف أي بيانات.','Biometrics are unavailable. Nothing was deleted.')));
        await NativeBiometric.verifyIdentity({ reason: text(c('أكد هويتك لحذف بيانات من جدول الأقساط','Confirm your identity to delete installment schedule data')), title: text(c('تأكيد حذف القسط','Confirm installment deletion')), subtitle: text(c('استخدم Face ID أو البصمة','Use Face ID or fingerprint')) });
      }
      if (target.kind === 'row') {
        const sourceId = target.record.sourceInstallmentId || target.record.id;
        setAll(prev => ({ ...prev, installments: (prev.installments ?? []).filter(row => row.id !== sourceId), money: (prev.money ?? []).filter(row => row.sourceInstallmentId !== sourceId && row.sourceDownPaymentId !== sourceId) }));
        setNotice(text(c('تم حذف القسط من جدول الشقة وحذف حركاته المرتبطة.','The installment was deleted from the apartment schedule along with its linked ledger entries.')));
      } else {
        const { group } = target; const rowIds = new Set(group.rows.map(row => row.id));
        setAll(prev => ({ ...prev, installments: (prev.installments ?? []).filter(row => row.scheduleId !== group.id && row.id !== group.id), money: (prev.money ?? []).filter(row => !row.sourceInstallmentId || !rowIds.has(row.sourceInstallmentId)).filter(row => !row.sourceDownPaymentId || !rowIds.has(row.sourceDownPaymentId)).filter(row => row.sourcePropertyChargeId !== group.id) }));
        if (selectedScheduleId === group.id) setSelectedScheduleId(null);
        setNotice(text(c('تم حذف الجدول وأقساطه وحركاته المرتبطة. تم الاحتفاظ بالأصل العقاري في موديول الثروة.','The schedule, its installments, and linked entries were deleted. The property asset remains in Wealth.')));
      }
      setInstallmentDeleteTarget(null);
    } catch (error) { setNotice(error instanceof Error ? error.message : text(c('تعذر التحقق من الهوية؛ لم يتم الحذف.','Identity verification failed; nothing was deleted.'))); }
    finally { setDeletingInstallment(false); }
  };
  const exportBackup = () => {
    const filename = 'aamaly-backup-' + today() + '.json';
    const blob = new Blob([JSON.stringify({ app: 'Aamaly', version: 1, exportedAt: new Date().toISOString(), data: all }, null, 2)], { type: 'application/json' });
    void shareOrDownloadFile(blob, filename, 'Aamaly backup').catch(() => setNotice(text(c('تعذر فتح نافذة مشاركة النسخة الاحتياطية. حاول مرة أخرى.','Could not open the backup share sheet. Please try again.'))));
  };
  const importBackup = async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || !('data' in parsed) || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) throw new Error('invalid');
      const backupData = parsed.data as Record<string, unknown>;
      const validData = Object.values(backupData).every(rows => Array.isArray(rows) && rows.every(item =>
        !!item && typeof item === 'object' && !Array.isArray(item) &&
        typeof (item as RecordItem).id === 'string' &&
        typeof (item as RecordItem).title === 'string' &&
        typeof (item as RecordItem).amount === 'string' &&
        typeof (item as RecordItem).currency === 'string' &&
        typeof (item as RecordItem).status === 'string'
      ));
      if (!validData) throw new Error('invalid');
      if (!window.confirm(text(c('سيتم استبدال البيانات المحلية الحالية بمحتوى النسخة الاحتياطية. هل تريد المتابعة؟','This will replace current local data with the backup. Continue?')))) return;
      setAll(backupData as Record<string, RecordItem[]>); setNotice(text(c('تمت استعادة النسخة الاحتياطية.','Backup restored.')));
    } catch { setNotice(text(c('ملف النسخة الاحتياطية غير صالح.','The backup file is invalid.'))); }
  };
  const transferFromAccount = draft.kind === 'transfer' ? (all.money ?? []).find(row => row.id === draft.fromAccountId && (row.kind === 'bank' || row.kind === 'cash')) : undefined;
  const transferToAccount = draft.kind === 'transfer' ? (all.money ?? []).find(row => row.id === draft.toAccountId && (row.kind === 'bank' || row.kind === 'cash')) : undefined;
  const count = records.length;
  const paid = section === 'installments'
    ? records.filter(r => {
        const { share } = resolveInstallmentOwnerShare(
          r as unknown as FinanceRecord,
          (all.wealth ?? []) as unknown as FinanceRecord[],
        );
        return computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share).isOwnerPaid;
      }).length
    : records.filter(r => ['paid','received','done','completed'].includes(r.status)).length;
  const scheduleGroups = useMemo(() => {
    const groups = new Map<string, RecordItem[]>();
    for (const row of records) { const key = row.scheduleId ?? row.id; groups.set(key, [...(groups.get(key) ?? []), row]); }
    const wealthList = (all.wealth ?? []) as unknown as FinanceRecord[];
    return [...groups.entries()].map(([id, rows]) => {
      const head = rows[0];
      const { share: ownerShare, ownershipPercent, asset } = resolveInstallmentOwnerShare(head as unknown as FinanceRecord, wealthList);
      const totalAmount = rows.reduce((sum, r) => sum + (r.tranches?.length ? r.tranches.reduce((v, t) => v + parseFlexibleNumber(t.amount || 0), 0) : parseFlexibleNumber(r.amount || 0)), 0);
      const paidAmount = rows.reduce((sum, r) => sum + (r.payments?.length ? r.payments.reduce((v, p) => v + parseFlexibleNumber(p.amount || 0), 0) : r.tranches?.length ? r.tranches.filter(t => t.status === 'collected').reduce((v, t) => v + parseFlexibleNumber(t.amount || 0), 0) : r.status === 'paid' ? parseFlexibleNumber(r.amount || 0) : 0), 0);
      const rowStates = rows.map(r => computeInstallmentPaymentState(r as unknown as FinanceRecord, ownerShare, today(), workspaceSalaryDay));
      const ownerTotalAmount = sumMoneyValues(rowStates.map(s => s.ownerAmount));
      const ownerPaidAmount = sumMoneyValues(rowStates.map(s => s.ownerPaid));
      const ownerCompletedCount = rowStates.filter(s => s.isOwnerPaid).length;
      const fullyCompletedCount = rowStates.filter(s => s.isFullyPaid).length;
      const partnerRemainingAmount = sumMoneyValues(rowStates.map(s => s.partnerRemaining));
      return { id, rows, head, paidAmount, totalAmount, ownerShare, ownershipPercent, linkedAssetId: asset?.id, ownerTotalAmount, ownerPaidAmount, ownerCompletedCount, fullyCompletedCount, partnerRemainingAmount };
    });
  }, [records, all.wealth, workspaceSalaryDay]);
  const selectedGroup = scheduleGroups.find(group => group.id === selectedScheduleId);
  const linkedProperty = selectedGroup
    ? ((all.wealth ?? []).find(asset => asset.id === (selectedGroup.head.assetId || selectedGroup.linkedAssetId)))
    : undefined;
  const selectedPropertyFinancials = selectedGroup?.head.scheduleType === 'property'
    ? computePropertyFinancials(linkedProperty as unknown as FinanceRecord | undefined, selectedGroup.rows as unknown as FinanceRecord[])
    : undefined;
  const propertyValue = selectedPropertyFinancials?.propertyValue ?? selectedGroup?.totalAmount ?? 0;
  const downPaymentAmount = selectedPropertyFinancials?.downPayment ?? 0;
  const maintenanceDepositAmount = selectedPropertyFinancials?.maintenanceDeposit ?? 0;
  const adminFeesAmount = selectedPropertyFinancials?.adminFees ?? 0;
  const adminFeesIsPaid = adminFeesAmount <= 0 || (selectedPropertyFinancials?.adminFeesPaid ?? 0) + 0.0005 >= adminFeesAmount;
  const insuranceFeeAmount = selectedPropertyFinancials?.insuranceFee ?? 0;
  const insuranceIsPaid = insuranceFeeAmount <= 0 || (selectedPropertyFinancials?.insurancePaid ?? 0) + 0.0005 >= insuranceFeeAmount;
  const maintenanceIsPaid = maintenanceDepositAmount <= 0 || (selectedPropertyFinancials?.maintenancePaid ?? 0) + 0.0005 >= maintenanceDepositAmount;
  const totalPropertyCost = selectedPropertyFinancials?.totalCost ?? propertyValue;
  const propertyPaidAmount = selectedPropertyFinancials?.totalPaid ?? selectedGroup?.paidAmount ?? 0;
  const selectedScheduleTitle = selectedGroup?.head.scheduleType === 'property'
    ? linkedProperty?.title || selectedGroup.head.related || selectedGroup.head.title
    : selectedGroup?.head.title ?? '';
  const exportSchedulePdf = async () => {
    if (!selectedGroup) return;
    try {
      const head = selectedGroup.head;
      const sortedRows = selectedGroup.rows.slice().sort((a,b)=>a.date.localeCompare(b.date));
      const rowIds = new Set(sortedRows.map(row => row.id));
      const actualPayments = (all.money ?? []).filter(item =>
        !item.isDemo && ((item.sourceInstallmentId && rowIds.has(item.sourceInstallmentId)) ||
        (item.sourceDownPaymentId && rowIds.has(item.sourceDownPaymentId)) ||
        item.sourcePropertyChargeId === selectedGroup.id)
      );
      const downPaymentIsPaid = downPaymentAmount > 0 && (selectedPropertyFinancials?.downPaymentPaid ?? 0) + 0.0005 >= downPaymentAmount;
      const remainingTotal = head.scheduleType === 'property'
        ? Math.max(0, totalPropertyCost - propertyPaidAmount)
        : Math.max(0, selectedGroup.totalAmount - selectedGroup.paidAmount);

      const summaryMetrics: StyledPdfSummaryMetric[] = head.scheduleType === 'property'
        ? [
            { label: text(c('الإجمالي شامل الوديعة','Total including deposit')), value: currencyFormat(String(totalPropertyCost || selectedGroup.totalAmount), head.currency, language), tone: 'ink' },
            { label: text(c('المقدم','Down payment')), value: currencyFormat(String(downPaymentAmount), head.currency, language), tone: 'bronze' },
            { label: text(c('المدفوع من الأقساط','Installments paid')), value: currencyFormat(String(selectedPropertyFinancials?.installmentsPaidTotal ?? selectedGroup.paidAmount), head.currency, language), tone: 'green' },
            { label: text(c('المتبقي','Remaining')), value: currencyFormat(String(remainingTotal), head.currency, language), tone: 'bronze' },
          ]
        : [
            { label: text(c('إجمالي الجدول','Schedule total')), value: currencyFormat(String(selectedGroup.totalAmount), head.currency, language), tone: 'ink' },
            { label: text(c('المدفوع','Paid')), value: currencyFormat(String(selectedGroup.paidAmount), head.currency, language), tone: 'green' },
            { label: text(c('المتبقي','Remaining')), value: currencyFormat(String(remainingTotal), head.currency, language), tone: 'bronze' },
            { label: text(c('عدد الأقساط','Installments')), value: String(sortedRows.length), tone: 'ink' },
          ];

      const tableRows: StyledPdfTableRow[] = [];
      if (head.scheduleType === 'property') {
        tableRows.push({ kind: 'section', cells: [text(c('ملخص تفاصيل العقار','Property summary'))] });
        tableRows.push({ cells: [text(c('قيمة العقار دون الوديعة','Property value excluding deposit')), '—', currencyFormat(String(propertyValue), head.currency, language), '—'] });
        if (adminFeesAmount > 0) {
          tableRows.push({ cells: [text(c('المصاريف الإدارية','Admin fees')), head.adminFeesDate || linkedProperty?.adminFeesDate || '—', currencyFormat(String(adminFeesAmount), head.currency, language), text(c(adminFeesIsPaid ? 'مدفوع' : 'قادم', adminFeesIsPaid ? 'Paid' : 'Upcoming'))] });
        }
        if (insuranceFeeAmount > 0) {
          tableRows.push({ cells: [text(c('رسوم التأمين','Insurance fee')), head.insuranceDate || linkedProperty?.insuranceDate || '—', currencyFormat(String(insuranceFeeAmount), head.currency, language), text(c(insuranceIsPaid ? 'مدفوع' : 'قادم', insuranceIsPaid ? 'Paid' : 'Upcoming'))] });
        }
        if (maintenanceDepositAmount > 0) {
          tableRows.push({ cells: [text(c('وديعة الصيانة','Maintenance deposit')), head.maintenanceDate || '—', currencyFormat(String(maintenanceDepositAmount), head.currency, language), text(c(maintenanceIsPaid ? 'مدفوع' : 'قادم', maintenanceIsPaid ? 'Paid' : 'Upcoming'))] });
        }
        if (downPaymentAmount > 0) {
          tableRows.push({ cells: [text(c('المقدم','Down payment')), head.downPaymentDate || linkedProperty?.downPaymentDate || '—', currencyFormat(String(downPaymentAmount), head.currency, language), text(c(downPaymentIsPaid ? 'مدفوع' : 'قادم', downPaymentIsPaid ? 'Paid' : 'Upcoming'))] });
        }
      }

      tableRows.push({ kind: 'section', cells: [text(c('جدول الأقساط والاستحقاقات','Installment schedule'))] });
      sortedRows.forEach((row, index) => {
        tableRows.push({
          cells: [
            text(c('القسط رقم ','Installment #')) + (index + 1) + ' · ' + row.title,
            row.date || '—',
            currencyFormat(row.amount, row.currency, language),
            text(c(row.status === 'paid' ? 'مدفوع' : row.status === 'overdue' ? 'متأخر' : 'قادم', row.status === 'paid' ? 'Paid' : row.status === 'overdue' ? 'Overdue' : 'Upcoming')),
          ],
        });
      });

      const actualRows: StyledPdfTableRow[] = [
        ...actualPayments.map(item => ({
          cells: [
            item.title,
            item.date || '—',
            currencyFormat(item.amount, item.currency, language),
            [item.accountName || item.paymentMethod || '—', text(c('مدفوع','Paid'))].join(' · '),
          ],
        })),
        ...sortedRows.flatMap(row =>
          row.tranches?.length
            ? row.tranches
                .filter(tranche => tranche.status === 'collected' && !actualPayments.some(item => item.sourceInstallmentTrancheId === tranche.id))
                .map(tranche => ({
                  cells: [
                    row.title + ' · ' + text(c('دفعة تحصيل','Collection tranche')),
                    tranche.actualDate || tranche.date || '—',
                    currencyFormat(tranche.amount, row.currency, language),
                    text(c('تم التحصيل','Collected')),
                  ],
                }))
            : []
        ),
      ];
      if (actualRows.length) {
        tableRows.push({ kind: 'section', cells: [text(c('سجل الدفعات الفعلية','Actual payment ledger'))] });
        tableRows.push(...actualRows);
      }

      tableRows.push({
        kind: 'total',
        cells: [
          text(c('الإجمالي','Total')),
          `${sortedRows.length} ${text(c('قسط','rows'))}`,
          currencyFormat(String(selectedGroup.totalAmount), head.currency, language),
          `${text(c('المدفوع: ','Paid: '))}${currencyFormat(String(selectedGroup.paidAmount), head.currency, language)}`,
        ],
      });

      await createAndShareTablePdf({
        title: selectedScheduleTitle,
        subtitle: text(c('تقرير العقار والأقساط والدفعات الفعلية','Property, installments & actual payments report')) + ' · ' + today(),
        summaryMetrics,
        headers: [text(c('البيان','Description')), text(c('التاريخ','Date')), text(c('المبلغ','Amount')), text(c('الحالة / طريقة الدفع','Status / payment method'))],
        rows: tableRows,
        statusColIndex: 3,
        filename: 'aamaly-schedule-' + today() + '.pdf',
        shareTitle: 'Aamaly installment schedule PDF',
        rtl,
      });
    } catch {
      setNotice(text(c('تعذر إنشاء ملف PDF للجدول. حاول مرة أخرى.','Could not create the schedule PDF. Please try again.')));
    }
  };
  const exportScheduleExcel = async () => {
    if (!selectedGroup) return;
    try {
      const head = selectedGroup.head;
      const sortedRows = selectedGroup.rows.slice().sort((a,b)=>a.date.localeCompare(b.date));
      const sheets: StyledExcelSheetSpec[] = [
        {
          name: rtl ? 'الملخص' : 'Summary',
          title: selectedScheduleTitle,
          subtitle: text(c('ملخص الجدول المالي','Schedule summary')) + ' · ' + today(),
          headers: [text(c('البند','Item')), text(c('القيمة','Value'))],
          rows: [
            [text(c('اسم العقار / الجدول','Property / schedule name')), selectedScheduleTitle],
            [text(c('نوع الجدول','Schedule type')), text(c(head.scheduleType === 'property' ? 'عقار' : head.scheduleType === 'association' ? 'جمعية' : 'أقساط أخرى', head.scheduleType === 'property' ? 'Property' : head.scheduleType === 'association' ? 'Association' : 'Other installments'))],
            [text(c('العملة','Currency')), head.currency],
            [text(c('إجمالي قيمة الأقساط','Installment total')), selectedGroup.totalAmount],
            [text(c('إجمالي المدفوع','Paid total')), selectedGroup.paidAmount],
            [text(c('المتبقي','Remaining')), Math.max(0, selectedGroup.totalAmount - selectedGroup.paidAmount)],
            [text(c('المقدم','Down payment')), downPaymentAmount],
            [text(c('وديعة الصيانة','Maintenance deposit')), maintenanceDepositAmount],
            [text(c('المساحة م²','Area m²')), parseFlexibleNumber(head.area || linkedProperty?.area || 0)],
            [text(c('سعر المتر','Price per m²')), parseFlexibleNumber(head.pricePerMeter || linkedProperty?.pricePerMeter || 0)],
          ],
          colWidths: [30, 26],
        },
        {
          name: rtl ? 'جدول الأقساط' : 'Installments',
          title: selectedScheduleTitle + ' — ' + text(c('جدول الأقساط','Installment schedule')),
          subtitle: `${head.currency} · ${today()}`,
          headers: [text(c('م','No.')), text(c('اسم الدفعة','Payment name')), text(c('تاريخ الاستحقاق','Due date')), text(c('المبلغ','Amount')), text(c('العملة','Currency')), text(c('الحالة','Status')), text(c('تاريخ الدفع الفعلي','Actual payment date')), text(c('طريقة الدفع','Payment method'))],
          rows: sortedRows.map((row,index)=>[
            index+1, row.title, row.date, parseFlexibleNumber(row.amount), row.currency,
            text(c(row.status === 'paid' ? 'مدفوع' : row.status === 'overdue' ? 'متأخر' : 'قادم', row.status === 'paid' ? 'Paid' : row.status === 'overdue' ? 'Overdue' : 'Upcoming')),
            row.paidDate || '', row.paymentMethod || ''
          ]),
          totalsRow: ['', text(c('الإجمالي','Total')), '', selectedGroup.totalAmount, head.currency, `${text(c('المدفوع: ','Paid: '))}${selectedGroup.paidAmount.toFixed(head.currency === 'KWD' ? 3 : 2)}`, '', ''],
          colWidths: [8, 34, 16, 18, 10, 16, 18, 22],
          statusColIndex: 5,
        },
      ];

      const trancheRows = sortedRows.filter(row => row.tranches?.length).flatMap(row => (row.tranches ?? []).map((tranche,index) => [row.title,index+1,tranche.date,parseFlexibleNumber(tranche.amount),row.currency,text(c(tranche.status === 'collected' ? 'تم التحصيل' : 'متوقع',tranche.status === 'collected' ? 'Collected' : 'Expected')),tranche.actualDate || '']));
      if (trancheRows.length) {
        sheets.push({
          name: rtl ? 'دفعات التحصيل' : 'Tranches',
          title: selectedScheduleTitle + ' — ' + text(c('دفعات التحصيل','Collection tranches')),
          subtitle: `${head.currency} · ${today()}`,
          headers: [text(c('الشهر / البند','Item')),text(c('رقم الدفعة','Tranche #')),text(c('التاريخ','Date')),text(c('المبلغ','Amount')),text(c('العملة','Currency')),text(c('الحالة','Status')),text(c('تاريخ التحصيل','Collection date'))],
          rows: trancheRows,
          colWidths: [34, 14, 16, 18, 10, 16, 18],
          statusColIndex: 5,
        });
      }

      const scheduleRowIds = new Set(sortedRows.map(row => row.id));
      const actualLedgerRows = (all.money ?? []).filter(item =>
        !item.isDemo && ((item.sourceInstallmentId && scheduleRowIds.has(item.sourceInstallmentId)) ||
        (item.sourceDownPaymentId && scheduleRowIds.has(item.sourceDownPaymentId)) || item.sourcePropertyChargeId === selectedGroup.id)
      );
      const ledgerFallbackRows = sortedRows.flatMap(row => {
        if (row.tranches?.length) return row.tranches.filter(tranche =>
          tranche.status === 'collected' && !actualLedgerRows.some(item => item.sourceInstallmentTrancheId === tranche.id)
        ).map(tranche => [tranche.actualDate || row.paidDate || tranche.date,row.title + ' · ' + tranche.id.slice(-1),parseFlexibleNumber(tranche.amount),row.currency,text(c('تحصيل فعلي','Actual collection')),row.paymentMethod || '',row.title] as (string | number)[]);
        return [];
      });
      const downPaymentFallbackRows = (head.downPaymentStatus === 'paid' || linkedProperty?.downPaymentStatus === 'paid') &&
        downPaymentAmount > 0 && !actualLedgerRows.some(item => item.sourceDownPaymentId || item.sourcePropertyChargeType === 'downPayment')
        ? [[head.downPaymentDate || linkedProperty?.downPaymentDate || '',text(c('مقدم العقار','Property down payment')),downPaymentAmount,head.currency,text(c('سداد فعلي','Actual payment')),head.downPaymentPaymentMethod || linkedProperty?.downPaymentPaymentMethod || '',selectedScheduleTitle] as (string | number)[]]
        : [];
      const ledgerDataRows: (string | number)[][] = [
        ...actualLedgerRows.map(item => [item.date || '',item.title,parseFlexibleNumber(item.amount),item.currency,text(c(item.kind === 'income' ? 'تحصيل' : 'سداد',item.kind === 'income' ? 'Collection' : 'Payment')),item.paymentMethod || item.accountName || '',item.related || '']),
        ...downPaymentFallbackRows,
        ...ledgerFallbackRows,
      ];
      sheets.push({
        name: rtl ? 'الدفعات الفعلية' : 'Actual Payments',
        title: selectedScheduleTitle + ' — ' + text(c('سجل الدفعات الفعلية','Actual payments ledger')),
        subtitle: today(),
        headers: [text(c('التاريخ الفعلي','Actual date')),text(c('البيان','Description')),text(c('المبلغ','Amount')),text(c('العملة','Currency')),text(c('نوع الحركة','Transaction type')),text(c('طريقة الدفع / الحساب','Payment method / account')),text(c('مرجع القسط','Installment reference'))],
        rows: ledgerDataRows,
        colWidths: [16, 36, 18, 10, 18, 26, 32],
      });

      await shareStyledExcel(sheets, 'aamaly-' + (head.scheduleType === 'property' ? 'property-' : 'schedule-') + today() + '.xlsx', 'Aamaly installment schedule', rtl);
    } catch {
      setNotice(text(c('تعذر إنشاء ملف Excel للجدول. حاول مرة أخرى.','Could not create the schedule Excel file. Please try again.')));
    }
  };
  const openEditSchedule = (group: { id: string; rows: RecordItem[]; head: RecordItem }) => {
    const head = group.head;
    const prop = head.assetId ? (all.wealth ?? []).find(asset => asset.id === head.assetId) : undefined;
    const displayTitle = head.scheduleType === 'property' ? (prop?.title || head.related || head.title) : head.title;
    const existingMaintRow = group.rows.find(row => row.rowType === 'maintenance');
    const initialArea = head.area || prop?.area || '';
    const initialPricePerMeter = head.pricePerMeter || prop?.pricePerMeter || '';
    setEditingSchedule({
      id: group.id,
      title: displayTitle,
      scheduleType: head.scheduleType || 'other',
      currency: head.currency || 'EGP',
      accountId: head.accountId || '',
      area: initialArea,
      pricePerMeter: initialPricePerMeter,
      initialArea,
      initialPricePerMeter,
      downPayment: head.downPayment || prop?.downPayment || '',
      downPaymentDate: head.downPaymentDate || prop?.downPaymentDate || '',
      downPaymentStatus: ((head.downPaymentStatus || prop?.downPaymentStatus) === 'paid' ? 'paid' : 'upcoming'),
      downPaymentPaymentMethod: head.downPaymentPaymentMethod || prop?.downPaymentPaymentMethod || '',
      downPaymentNotes: head.downPaymentNotes || prop?.downPaymentNotes || '',
      adminFees: head.adminFees || prop?.adminFees || '',
      adminFeesDate: head.adminFeesDate || prop?.adminFeesDate || '',
      adminFeesStatus: ((head.adminFeesStatus || prop?.adminFeesStatus) === 'upcoming' ? 'upcoming' : 'paid'),
      insuranceFee: head.insuranceFee || prop?.insuranceFee || '',
      insuranceDate: head.insuranceDate || prop?.insuranceDate || '',
      insuranceStatus: ((head.insuranceStatus || prop?.insuranceStatus) === 'paid' ? 'paid' : 'upcoming'),
      maintenanceDeposit: existingMaintRow ? String(parseFlexibleNumber(existingMaintRow.amount || 0)) : (head.maintenanceDeposit || prop?.maintenanceDeposit || ''),
      maintenanceDate: existingMaintRow ? (existingMaintRow.paidDate || existingMaintRow.date || '') : (head.maintenanceDate || prop?.maintenanceDate || ''),
      maintenanceDepositStatus: existingMaintRow
        ? (existingMaintRow.status === 'paid' ? 'paid' : 'upcoming')
        : ((head.maintenanceDepositStatus || prop?.maintenanceDepositStatus) === 'paid' ? 'paid' : 'upcoming'),
      unpaidAmountOverride: '',
      downPaymentSourceRowId: '',
      maintenanceSourceRowId: existingMaintRow?.id || '',
    });
  };
  const saveScheduleEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editingSchedule || !editingSchedule.title.trim()) return;
    const cleanTitle = editingSchedule.title.trim();
    const overrideAmt = editingSchedule.unpaidAmountOverride.trim() ? parseFlexibleNumber(editingSchedule.unpaidAmountOverride) : null;
    if (overrideAmt !== null && (!Number.isFinite(overrideAmt) || overrideAmt <= 0)) {
      setNotice(text(c('أدخل قيمة صحيحة أكبر من الصفر لتحديث الأقساط غير المدفوعة.','Enter a valid positive amount for unpaid installments.')));
      return;
    }
    const linkedAcc = (all.money ?? []).find(row => row.id === editingSchedule.accountId && (row.kind === 'bank' || row.kind === 'cash'));
    if (editingSchedule.accountId && (!linkedAcc || !isCompatibleInstallmentAccount(linkedAcc.currency, editingSchedule.currency))) {
      setNotice(text(c('اختر حساباً بنكياً أو نقدياً متوافقاً مع عملة الجدول (يُسمح بالحسابات المصرية والكويتية لجدول EGP/KWD).','Choose a compatible bank or cash account (EGP and KWD accounts are interchangeable).')));
      return;
    }
    const currentScheduleRows = (all.installments ?? []).filter(row => (row.scheduleId ?? row.id) === editingSchedule.id);
    if (!currentScheduleRows.length) {
      setNotice(text(c('لم يعد جدول الأقساط موجوداً. أعد فتح الجدول قبل حفظ التعديلات.','This installment schedule no longer exists. Reopen the schedule before saving changes.')));
      return;
    }
    if (
      editingSchedule.scheduleType === 'property' &&
      editingSchedule.downPaymentSourceRowId &&
      editingSchedule.maintenanceSourceRowId &&
      editingSchedule.downPaymentSourceRowId === editingSchedule.maintenanceSourceRowId
    ) {
      setNotice(text(c('لا يمكن اختيار نفس القسط كمقدم ووديعة صيانة في نفس الوقت.','The same installment row cannot be assigned as both down payment and maintenance deposit.')));
      return;
    }
    const remainingAfterDp = editingSchedule.scheduleType === 'property' && editingSchedule.downPaymentSourceRowId
      ? currentScheduleRows.filter(row => row.id !== editingSchedule.downPaymentSourceRowId)
      : currentScheduleRows;
    if (!remainingAfterDp.length) {
      setNotice(text(c('يجب أن يبقى قسط واحد على الأقل في الجدول عند نقل صف إلى المقدم.','At least one installment row must remain in the schedule when moving a row to down payment.')));
      return;
    }
    const currentScheduleCurrency = currentScheduleRows[0]?.currency || editingSchedule.currency;
    const hasPostedSchedulePayments = currentScheduleRows.some(row =>
      row.status === 'paid' || Boolean(row.payments?.length) || Boolean(row.tranches?.some(tranche => tranche.status === 'collected'))
    );
    const hasPaidPropertyChargeMetadata = currentScheduleRows.some(row =>
      (parseFlexibleNumber(row.downPayment || 0) > 0 && row.downPaymentStatus === 'paid') ||
      (parseFlexibleNumber(row.adminFees || 0) > 0 && (row.adminFeesStatus === 'paid' || !row.adminFeesStatus)) ||
      (parseFlexibleNumber(row.insuranceFee || 0) > 0 && row.insuranceStatus === 'paid') ||
      (parseFlexibleNumber(row.maintenanceDeposit || 0) > 0 && row.maintenanceDepositStatus === 'paid')
    );
    const hasPostedPropertyLedger = (all.money ?? []).some(row =>
      row.sourcePropertyChargeId === editingSchedule.id ||
      Boolean(row.sourceInstallmentId && currentScheduleRows.some(item => item.id === row.sourceInstallmentId)) ||
      Boolean(row.sourceDownPaymentId && currentScheduleRows.some(item => item.id === row.sourceDownPaymentId))
    );
    if (editingSchedule.currency !== currentScheduleCurrency &&
        (hasPostedSchedulePayments || hasPaidPropertyChargeMetadata || hasPostedPropertyLedger)) {
      setNotice(text(c('لا يمكن تغيير عملة جدول له دفعات أو رسوم مسجلة؛ احتفظ بالعملة الأصلية وأنشئ جدولاً جديداً إذا لزم الأمر.','The currency cannot be changed after payments or property charges have been recorded. Keep the original currency or create a new schedule.')));
      return;
    }
    const wasPropertySchedule = currentScheduleRows.some(row => row.scheduleType === 'property');
    const hasPropertyData = currentScheduleRows.some(row =>
      Boolean(row.assetId || row.area || row.pricePerMeter || row.downPayment || row.adminFees || row.insuranceFee || row.maintenanceDeposit)
    ) || hasPostedPropertyLedger;
    if (wasPropertySchedule && editingSchedule.scheduleType !== 'property' && hasPropertyData) {
      setNotice(text(c('لا يمكن تحويل جدول عقاري مرتبط بأصل أو رسوم أو دفعات إلى نوع آخر؛ حتى لا تنفصل الحركات المالية عن العقار.','A property schedule linked to an asset, charges, or payments cannot be converted to another type because that would detach its financial history.')));
      return;
    }
    const fallbackChargeDate = currentScheduleRows[0]?.date || today();
    const resolvedDownPaymentDate = editingSchedule.downPaymentDate || (editingSchedule.downPaymentStatus === 'paid' ? fallbackChargeDate : '');
    const resolvedAdminFeesDate = editingSchedule.adminFeesDate || (editingSchedule.adminFeesStatus === 'paid' && parseFlexibleNumber(editingSchedule.adminFees || 0) > 0 ? fallbackChargeDate : '');
    const resolvedInsuranceDate = editingSchedule.insuranceDate || (editingSchedule.insuranceStatus === 'paid' && parseFlexibleNumber(editingSchedule.insuranceFee || 0) > 0 ? fallbackChargeDate : '');
    const resolvedMaintDate = editingSchedule.maintenanceDate || (editingSchedule.maintenanceDepositStatus === 'paid' && parseFlexibleNumber(editingSchedule.maintenanceDeposit || 0) > 0 ? fallbackChargeDate : '');
    const existingPropertyChargeTypes = new Set((all.money ?? [])
      .filter(row => row.sourcePropertyChargeId === editingSchedule.id)
      .map(row => row.sourcePropertyChargeType));
    const propertyCharges = [
      { type: 'downPayment' as const, amount: editingSchedule.downPayment, date: resolvedDownPaymentDate, status: editingSchedule.downPaymentStatus, label: 'مقدم العقار', category: 'مقدم عقار' },
      { type: 'adminFees' as const, amount: editingSchedule.adminFees, date: resolvedAdminFeesDate, status: editingSchedule.adminFeesStatus, label: 'المصاريف الإدارية', category: 'مصاريف إدارية للعقار' },
      { type: 'insurance' as const, amount: editingSchedule.insuranceFee, date: resolvedInsuranceDate, status: editingSchedule.insuranceStatus, label: 'تأمين العقار', category: 'تأمين عقار' },
      { type: 'maintenanceDeposit' as const, amount: editingSchedule.maintenanceDeposit, date: resolvedMaintDate, status: editingSchedule.maintenanceDepositStatus, label: 'وديعة الصيانة', category: 'وديعة صيانة' },
    ];
    const invalidPropertyChargeAmount = editingSchedule.scheduleType === 'property' &&
      propertyCharges.some(charge => parseFlexibleNumber(charge.amount || 0) < 0);
    if (invalidPropertyChargeAmount) {
      setNotice(text(c('لا يمكن أن تكون قيمة أي رسم عقاري سالبة.','Property charge amounts cannot be negative.')));
      return;
    }
    const paidPropertyCharges = editingSchedule.scheduleType === 'property'
      ? propertyCharges.filter(charge => charge.status === 'paid' && parseFlexibleNumber(charge.amount || 0) > 0)
      : [];
    const newPaidPropertyCharges = paidPropertyCharges.filter(charge => !existingPropertyChargeTypes.has(charge.type));
    if (newPaidPropertyCharges.length && editingSchedule.accountId && (!linkedAcc || !isCompatibleInstallmentAccount(linkedAcc.currency, editingSchedule.currency))) {
      setNotice(text(c('اختر حساباً بنكياً أو نقدياً متوافقاً قبل تسجيل أي رسم جديد كمدفوع.','Choose a compatible bank or cash account before posting a newly paid property charge.')));
      return;
    }
    setAll(prev => {
      const targetRows = (prev.installments ?? []).filter(row => (row.scheduleId ?? row.id) === editingSchedule.id);
      const assetId = targetRows[0]?.assetId;
      const existingAsset = assetId ? (prev.wealth ?? []).find(asset => asset.id === assetId) : undefined;
      const prevMaintIds = new Set(targetRows.filter(row => row.rowType === 'maintenance').map(row => row.id));
      const dpRowId = editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentSourceRowId : '';
      const maintRowId = editingSchedule.scheduleType === 'property' ? editingSchedule.maintenanceSourceRowId : '';
      const maintRowChanged =
        (maintRowId && !prevMaintIds.has(maintRowId)) ||
        (!maintRowId && prevMaintIds.size > 0) ||
        (maintRowId && prevMaintIds.size > 0 && !prevMaintIds.has(maintRowId));

      const filteredRows = (prev.installments ?? []).filter(row => {
        if ((row.scheduleId ?? row.id) !== editingSchedule.id) return true;
        return !dpRowId || row.id !== dpRowId;
      });

      // Compute effective unit value (excluding maintenance deposit) and pricePerMeter
      const scheduleAfterFilter = filteredRows.filter(row => (row.scheduleId ?? row.id) === editingSchedule.id);
      const regularRowsAfter = scheduleAfterFilter.filter(row => {
        if (editingSchedule.scheduleType !== 'property') return true;
        if (maintRowId) return row.id !== maintRowId;
        return true;
      });
      const regularSumAfter = sumMoneyValues(regularRowsAfter.map(row => {
        const isUnpaidRegular = row.status !== 'paid' && row.rowType !== 'maintenance' && !row.tranches?.length;
        return overrideAmt !== null && isUnpaidRegular ? overrideAmt : parseFlexibleNumber(row.amount || 0);
      }));
      const downPaymentNum = editingSchedule.scheduleType === 'property' ? parseFlexibleNumber(editingSchedule.downPayment || 0) : 0;
      const derivedUnitValue = sumMoneyValues([regularSumAfter, downPaymentNum]);
      const areaNum = parseFlexibleNumber(editingSchedule.area || 0);
      const explicitPpmNum = parseFlexibleNumber(editingSchedule.pricePerMeter || 0);
      const ppmManuallyChanged =
        editingSchedule.pricePerMeter.trim() !== editingSchedule.initialPricePerMeter.trim() && explicitPpmNum > 0;
      const areaManuallyChanged =
        editingSchedule.area.trim() !== editingSchedule.initialArea.trim() && areaNum > 0 && explicitPpmNum > 0 && editingSchedule.initialPricePerMeter.trim() !== '';

      const existingAssetAmount = parseFlexibleNumber(existingAsset?.amount || 0);
      let nextAssetAmount = existingAssetAmount > 0 ? existingAssetAmount : derivedUnitValue;
      if (editingSchedule.scheduleType === 'property') {
        if (ppmManuallyChanged || areaManuallyChanged) {
          if (areaNum > 0 && explicitPpmNum > 0) {
            nextAssetAmount = Math.round(areaNum * explicitPpmNum * 1000) / 1000;
          }
        } else if (maintRowChanged || Boolean(dpRowId) || overrideAmt !== null || existingAssetAmount <= 0) {
          if (derivedUnitValue > 0) nextAssetAmount = derivedUnitValue;
        }
      }
      const resolvedPricePerMeter = editingSchedule.scheduleType === 'property'
        ? (ppmManuallyChanged && explicitPpmNum > 0
            ? editingSchedule.pricePerMeter.trim()
            : areaNum > 0 && nextAssetAmount > 0
              ? String(Number((nextAssetAmount / areaNum).toFixed(6)))
              : editingSchedule.pricePerMeter.trim())
        : '';

      const nextInstallments = filteredRows.map(row => {
        if ((row.scheduleId ?? row.id) !== editingSchedule.id) return row;
        const isPickedMaint = editingSchedule.scheduleType === 'property' && Boolean(maintRowId) && row.id === maintRowId;
        const nextRowType: RecordItem['rowType'] = editingSchedule.scheduleType === 'property'
          ? (isPickedMaint
              ? 'maintenance'
              : row.rowType === 'maintenance'
                ? 'regular'
                : row.rowType)
          : row.rowType;
        const isUnpaidRegular = row.status !== 'paid' && nextRowType !== 'maintenance' && !row.tranches?.length;
        const parsedMaintAmt = parseFlexibleNumber(editingSchedule.maintenanceDeposit || 0);
        const nextAmount = isPickedMaint && parsedMaintAmt > 0
          ? parsedMaintAmt.toFixed(3)
          : (overrideAmt !== null && isUnpaidRegular ? overrideAmt.toFixed(3) : row.amount);
        const hasOwnerPayment = row.payments?.some(payment => (payment.payer ?? 'owner') === 'owner') ?? false;
        const hasHistoricalOwnerPayment = row.status === 'paid' || hasOwnerPayment;
        const nextStatus = isPickedMaint
          ? (editingSchedule.maintenanceDepositStatus === 'paid' ? 'paid' : (row.status === 'overdue' && (!resolvedMaintDate || resolvedMaintDate < today()) ? 'overdue' : 'upcoming'))
          : row.status;
        const nextPaidDate = isPickedMaint
          ? (editingSchedule.maintenanceDepositStatus === 'paid' ? (resolvedMaintDate || row.paidDate || row.date) : '')
          : row.paidDate;
        const nextDate = isPickedMaint && resolvedMaintDate ? resolvedMaintDate : row.date;
        return {
          ...row,
          related: editingSchedule.scheduleType === 'property' ? cleanTitle : row.related,
          title: row.scheduleType === 'property' ? row.title : cleanTitle,
          scheduleType: editingSchedule.scheduleType,
          rowType: nextRowType,
          currency: editingSchedule.scheduleType === 'association' ? 'EGP' : editingSchedule.currency,
          accountId: hasHistoricalOwnerPayment ? row.accountId : editingSchedule.accountId || undefined,
          accountName: hasHistoricalOwnerPayment ? row.accountName : linkedAcc?.title,
          area: editingSchedule.scheduleType === 'property' ? editingSchedule.area : undefined,
          pricePerMeter: editingSchedule.scheduleType === 'property' ? resolvedPricePerMeter : undefined,
          downPayment: editingSchedule.scheduleType === 'property' ? editingSchedule.downPayment : undefined,
          downPaymentDate: editingSchedule.scheduleType === 'property' ? resolvedDownPaymentDate : undefined,
          downPaymentStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentStatus : undefined,
          downPaymentPaymentMethod: editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentPaymentMethod : undefined,
          downPaymentNotes: editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentNotes : undefined,
          adminFees: editingSchedule.scheduleType === 'property' ? editingSchedule.adminFees : undefined,
          adminFeesDate: editingSchedule.scheduleType === 'property' ? resolvedAdminFeesDate : undefined,
          adminFeesStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.adminFeesStatus : undefined,
          insuranceFee: editingSchedule.scheduleType === 'property' ? editingSchedule.insuranceFee : undefined,
          insuranceDate: editingSchedule.scheduleType === 'property' ? resolvedInsuranceDate : undefined,
          insuranceStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.insuranceStatus : undefined,
          maintenanceDeposit: editingSchedule.scheduleType === 'property' ? editingSchedule.maintenanceDeposit : undefined,
          maintenanceDate: editingSchedule.scheduleType === 'property' ? resolvedMaintDate : undefined,
          maintenanceDepositStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.maintenanceDepositStatus : undefined,
          date: nextDate,
          status: nextStatus,
          paidDate: nextPaidDate,
          updatedAt: new Date().toISOString(),
          amount: nextAmount,
        };
      });
      const nextWealth = assetId && editingSchedule.scheduleType === 'property'
        ? (prev.wealth ?? []).map(asset => {
            if (asset.id !== assetId) return asset;
            return {
              ...asset,
              title: cleanTitle,
              currency: editingSchedule.currency,
              area: editingSchedule.area,
              pricePerMeter: resolvedPricePerMeter,
              amount: nextAssetAmount > 0 ? String(Math.round(nextAssetAmount * 1000) / 1000) : asset.amount,
              downPayment: editingSchedule.downPayment,
              downPaymentDate: resolvedDownPaymentDate,
              downPaymentStatus: editingSchedule.downPaymentStatus,
              downPaymentPaymentMethod: editingSchedule.downPaymentPaymentMethod,
              downPaymentNotes: editingSchedule.downPaymentNotes,
              adminFees: editingSchedule.adminFees,
              adminFeesDate: resolvedAdminFeesDate,
              adminFeesStatus: editingSchedule.adminFeesStatus,
              insuranceFee: editingSchedule.insuranceFee,
              insuranceDate: resolvedInsuranceDate,
              insuranceStatus: editingSchedule.insuranceStatus,
              maintenanceDeposit: editingSchedule.maintenanceDeposit,
              maintenanceDate: resolvedMaintDate,
              maintenanceDepositStatus: editingSchedule.maintenanceDepositStatus,
              updatedAt: new Date().toISOString(),
            };
          })
        : prev.wealth;
      const existingPropertyLedger = new Map(
        (prev.money ?? [])
          .filter(row => row.sourcePropertyChargeId === editingSchedule.id && row.sourcePropertyChargeType)
          .map(row => [row.sourcePropertyChargeType, row] as const)
      );
      const propertyLedgerRows: RecordItem[] = paidPropertyCharges
        .filter(charge => existingPropertyLedger.has(charge.type) || Boolean(linkedAcc))
        .flatMap(charge => {
          const existing = existingPropertyLedger.get(charge.type);
          const existingAccount = existing?.accountId ? (prev.money ?? []).find(row => row.id === existing.accountId) : undefined;
          const targetCurrency = existing?.currency || linkedAcc?.currency || editingSchedule.currency;
          const rawChargeAmt = parseFlexibleNumber(charge.amount || 0);
          const isCrossCur = targetCurrency !== editingSchedule.currency;
          const converted = isCrossCur
            ? convertInstallmentAmountForAccount(rawChargeAmt, editingSchedule.currency, targetCurrency, egpToKwd)
            : rawChargeAmt;
          const postedAmt = converted !== null
            ? converted.toFixed(3)
            : (existing?.amount || '');
          if (!postedAmt) return [];
          return [{
            id: existing?.id || 'property-charge-ledger-' + charge.type + '-' + editingSchedule.id,
            sourcePropertyChargeId: editingSchedule.id,
            sourcePropertyChargeType: charge.type,
            title: cleanTitle + ' · ' + charge.label,
            amount: postedAmt,
            currency: targetCurrency,
            ...(isCrossCur ? { originalAmount: rawChargeAmt.toFixed(3), originalCurrency: editingSchedule.currency } : {}),
            date: charge.date || today(),
            status: 'completed',
            details: isCrossCur ? `Cross-currency property charge (${rawChargeAmt.toFixed(3)} ${editingSchedule.currency})` : 'Property charge payment posted from the selected funding account',
            related: cleanTitle,
            kind: 'expense',
            category: charge.category,
            accountId: existing?.accountId || linkedAcc?.id,
            accountName: existing?.accountName || existingAccount?.title || linkedAcc?.title || '',
            paymentMethod: existing?.paymentMethod || existingAccount?.title || existing?.accountName || linkedAcc?.title || '',
            updatedAt: new Date().toISOString(),
          }];
        });
      const nextMoney = [
        ...(prev.money ?? []).filter(row => row.sourcePropertyChargeId !== editingSchedule.id && (!dpRowId || row.sourceInstallmentId !== dpRowId)),
        ...propertyLedgerRows,
      ];
      return { ...prev, installments: nextInstallments, money: nextMoney, ...(nextWealth ? { wealth: nextWealth } : {}) };
    });
    setEditingSchedule(null);
    setNotice(text(c('تم حفظ تعديلات جدول الأقساط بنجاح.','Installment schedule changes saved.')));
  };
  const addInstallmentToSchedule = (group: { id: string; rows: RecordItem[]; head: RecordItem }) => {
    const head = group.head;
    const sorted = group.rows.slice().sort((a, b) => a.date.localeCompare(b.date));
    const lastRow = sorted[sorted.length - 1] ?? head;
    const baseDate = new Date((lastRow.date || today()) + 'T12:00:00');
    const stepMonths = head.scheduleFrequency === 'quarterly' ? 3 : head.scheduleFrequency === 'yearly' ? 12 : 1;
    baseDate.setMonth(baseDate.getMonth() + stepMonths);
    const nextDate = [baseDate.getFullYear(), String(baseDate.getMonth() + 1).padStart(2, '0'), String(baseDate.getDate()).padStart(2, '0')].join('-');
    const newRow: RecordItem = {
      ...head,
      id: (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())),
      title: text(c('قسط جديد · ','New installment · ')) + (group.rows.length + 1),
      amount: lastRow.amount || '0',
      date: nextDate,
      status: 'upcoming',
      paidDate: '',
      paymentMethod: '',
      rowType: 'regular',
      tranches: undefined,
    };
    setAll(prev => ({ ...prev, installments: [...(prev.installments ?? []), newRow] }));
    if (section === 'installments') openEdit(newRow);
    else setEditingLinkedInstallment(newRow);
  };
  const saveLinkedInstallment = (event: FormEvent) => {
    event.preventDefault();
    if (!editingLinkedInstallment || !editingLinkedInstallment.title.trim()) return;
    const target = editingLinkedInstallment;
    const original = (all.installments ?? []).find(row => row.id === target.id);
    if (original?.tranches?.length && target.amount !== original.amount) {
      setNotice(text(c('هذا القسط مقسّم إلى دفعات جزئية. عدّل مبالغ الدفعات من تفاصيلها حتى يظل مجموعها مطابقاً.','This installment is split into collection tranches. Change tranche amounts in their breakdown so the total remains consistent.')));
      return;
    }
    const normalized: RecordItem =
      target.status !== 'paid' && target.status === 'overdue' && Boolean(target.date) && target.date >= today()
        ? { ...target, status: 'upcoming' }
        : target;
    setAll(prev => ({
      ...prev,
      installments: (prev.installments ?? []).map(row => row.id === normalized.id ? { ...normalized, title: normalized.title.trim(), updatedAt: new Date().toISOString() } : row),
      money: (prev.money ?? []).map(row => row.sourceInstallmentId === normalized.id && !row.sourceInstallmentTrancheId && !row.sourceInstallmentPaymentId
        ? { ...row, amount: normalized.amount, currency: normalized.currency }
        : row),
    }));
    setEditingLinkedInstallment(null);
    setNotice(text(c('تم حفظ تعديلات القسط بنجاح.','Installment changes saved.')));
  };
  const togglePaid = (rowId: string) => {
    const current = (all.installments ?? []).find(row => row.id === rowId);
    if (!current) return;
    const { share } = resolveInstallmentOwnerShare(
      current as unknown as FinanceRecord,
      (all.wealth ?? []) as unknown as FinanceRecord[],
    );
    const { ownerRemaining, isOwnerPaid } = computeInstallmentOwnerAmounts(current as unknown as FinanceRecord, share);
    if (!isOwnerPaid) {
      const compatibleAccounts = bankAccountOptions.filter(acc =>
        isCompatibleInstallmentAccount(acc.currency, current.currency),
      );
      const defaultAcc = pickDefaultBankAccount(compatibleAccounts, {
        preferredAccountId: current.accountId,
        preferredCurrency: current.currency,
        preferredCountry: (current.currency || '').toUpperCase() === 'EGP' ? 'EG' : 'KW',
      });
      setInstallmentPaymentTarget(current);
      setInstallmentPaymentAccountId(defaultAcc?.id ?? '');
      setInstallmentPaymentConvertedAmount(
        defaultAcc && defaultAcc.currency !== current.currency
          ? convertInstallmentAmountForAccount(ownerRemaining, current.currency, defaultAcc.currency, egpToKwd)?.toFixed(3) ?? ''
          : '',
      );
      setInstallmentPaymentDate(today());
      setInstallmentPaymentAmount(String(ownerRemaining));
      setInstallmentPaymentPayer('owner');
      return;
    }
    setAll(prev => {
      const result = reverseInstallmentPayment(prev as unknown as WorkspacePaymentSlice, {
        installmentId: rowId,
        mode: 'owner',
        salaryDay: workspaceSalaryDay,
      });
      if (result.removedMoneyIds.length) recordDeletedIds(result.removedMoneyIds);
      return {
        ...prev,
        installments: result.nextWorkspace.installments as unknown as RecordItem[],
        wealth: result.nextWorkspace.wealth as unknown as RecordItem[],
        money: result.nextWorkspace.money as unknown as RecordItem[],
      };
    });
    setNotice(text(c('تم التراجع عن سداد القسط وتحديث كافة الجداول المرتبطة.','Installment payment reversed across all linked tables.')));
  };
  const confirmInstallmentPayment = () => {
    const target = installmentPaymentTarget;
    if (!target) return;
    const current = (all.installments ?? []).find(row => row.id === target.id);
    if (!current) return;
    const { share, asset } = resolveInstallmentOwnerShare(
      current as unknown as FinanceRecord,
      (all.wealth ?? []) as unknown as FinanceRecord[],
    );
    const isShared = Boolean(asset && share < 1);
    const payer = isShared ? installmentPaymentPayer : 'owner';
    const amount = parseFlexibleNumber(installmentPaymentAmount);
    const state = computeInstallmentPaymentState(current as unknown as FinanceRecord, share, today(), workspaceSalaryDay);
    const payerRemaining = payer === 'owner' ? state.ownerRemaining : state.partnerRemaining;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(installmentPaymentDate)) { setNotice(text(c('أدخل تاريخ السداد الفعلي.','Enter the actual payment date.'))); return; }
    if (!Number.isFinite(amount) || amount <= 0 || amount > payerRemaining + 0.0005) {
      setNotice(text(c('المبلغ يتجاوز المتبقي من حصة هذا الشريك أو غير صحيح.','Amount exceeds this partner’s remaining share or is invalid.')));
      return;
    }
    const account = payer === 'owner' && installmentPaymentAccountId
      ? (all.money ?? []).find(row => row.id === installmentPaymentAccountId && (row.kind === 'bank' || row.kind === 'cash') && isCompatibleInstallmentAccount(row.currency, current.currency))
      : undefined;
    if (payer === 'owner' && installmentPaymentAccountId && !account) {
      setNotice(text(c('الحساب المختار غير صالح أو عملته غير متوافقة مع عملة القسط.','The selected account is invalid or incompatible with this installment currency.')));
      return;
    }
    const isCrossCurrencyAccount = Boolean(account && account.currency !== current.currency);
    const manualConverted = installmentPaymentConvertedAmount.trim() ? parseFlexibleNumber(installmentPaymentConvertedAmount) : 0;
    const autoConverted = isCrossCurrencyAccount && account
      ? convertInstallmentAmountForAccount(amount, current.currency, account.currency, egpToKwd)
      : amount;
    const deductedAmount = isCrossCurrencyAccount && account
      ? (manualConverted > 0 ? manualConverted : autoConverted)
      : amount;
    if (deductedAmount === null || !Number.isFinite(deductedAmount) || deductedAmount <= 0) {
      setNotice(text(c(
        'تعذر تحويل المبلغ بين العملتين لعدم توفر سعر صرف صالح. أدخل المبلغ المخصوم يدويًا أو حدّث سعر الصرف أولًا.',
        'Cannot convert between these currencies without a valid exchange rate. Enter the deducted amount manually or refresh the exchange rate first.'
      )));
      return;
    }
    const paymentMethod = payer === 'partner' ? (asset?.partnerName || 'Partner') : (account?.title || current.paymentMethod || '');
    const paymentId = 'payment-' + (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
    const accountOption: BankAccountOption | null = account
      ? { id: account.id, title: account.title, currency: account.currency, kind: account.kind, country: account.country, bankName: account.bankName }
      : null;

    setAll(prev => {
      const result = applyInstallmentPayment(prev as unknown as WorkspacePaymentSlice, {
        installmentId: current.id,
        amount,
        payer,
        date: installmentPaymentDate,
        account: accountOption,
        accountDebitAmount: deductedAmount,
        paymentId,
        salaryDay: workspaceSalaryDay,
        rtl,
        paymentMethod,
      });
      if (result.removedMoneyIds.length) recordDeletedIds(result.removedMoneyIds);
      const nextInstallments = (result.nextWorkspace.installments as unknown as RecordItem[]).map(row => {
        if (row.id !== current.id) return row;
        const updatedState = computeInstallmentPaymentState(row as unknown as FinanceRecord, share, today(), workspaceSalaryDay);
        return {
          ...row,
          accountId: payer === 'owner' && account ? account.id : row.accountId,
          accountName: payer === 'owner' && account ? account.title : row.accountName,
          paymentMethod: payer === 'partner' ? paymentMethod : (account?.title || row.paymentMethod),
          tranches: updatedState.isFullyPaid ? row.tranches?.map(tranche => ({ ...tranche, status: 'collected' as const, actualDate: installmentPaymentDate })) : row.tranches,
        };
      });
      return {
        ...prev,
        installments: nextInstallments,
        wealth: result.nextWorkspace.wealth as unknown as RecordItem[],
        money: result.nextWorkspace.money as unknown as RecordItem[],
      };
    });
    setInstallmentPaymentTarget(null); setInstallmentPaymentAccountId(''); setInstallmentPaymentAmount(''); setInstallmentPaymentConvertedAmount(''); setInstallmentPaymentDate(today()); setInstallmentPaymentPayer('owner');
  };
  useEffect(() => { if (section === 'installments' && selectedScheduleId && !scheduleGroups.some(group => group.id === selectedScheduleId)) setSelectedScheduleId(null); }, [section, selectedScheduleId, scheduleGroups]);
  useEffect(() => { if (section === 'wealth' && selectedAssetId && !(all.wealth ?? []).some(asset => asset.id === selectedAssetId)) setSelectedAssetId(null); }, [section, selectedAssetId, all.wealth]);
  if (section === 'settings') return <section className={'aw-workspace aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
    <header className="aw-hero"><div className="aw-icon"><Icon size={25}/></div><div className="aw-heading"><span className="aw-eyebrow">{text(cfg.eyebrow)}</span><h1>{text(cfg.title)}</h1><p>{text(cfg.description)}</p></div></header>
    {demoCount > 0 && <div className="aw-notice" role="note"><strong>{text(c('🧪 بيانات تجريبية','🧪 DEMO DATA'))}</strong><span> — {text(c('السجلات التجريبية مميزة ويمكن حذفها دون التأثير على بياناتك الحقيقية.','Demo records are marked and can be removed without affecting your real data.'))}</span><button type="button" className="aw-secondary" onClick={clearDemo}>{text(c('حذف بيانات هذا الموديول التجريبية','Remove this module’s demo data'))}</button></div>}
    {notice && <p className="aw-notice" role="status">{notice}</p>}<div className="aw-settings-grid"><article className="aw-panel"><h2>{text(c('النسخ الاحتياطي','Backup'))}</h2><p>{text(c('صدّر جميع سجلات الموديولات إلى ملف JSON. احتفظ به في مكان آمن.','Export all module records to a JSON file and keep it somewhere safe.'))}</p><button className="aw-primary" onClick={exportBackup}><Download size={17}/>{text(cfg.action)}</button></article><article className="aw-panel"><h2>{text(c('استعادة البيانات','Restore data'))}</h2><p>{text(c('استعد نسخة سابقة. ستُستبدل البيانات المحلية الحالية بعد تأكيدك.','Restore a previous backup. Current local data is replaced only after confirmation.'))}</p><label className="aw-secondary aw-file"><Upload size={17}/>{text(c('اختيار ملف JSON','Choose JSON file'))}<input type="file" accept="application/json,.json" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void importBackup(file); }}/></label></article></div>
    <p className="aw-privacy"><ShieldCheck size={17}/>{text(
      !isSupabaseConfigured || localStorage.getItem('aamaly-local-clear-mode') === '1'
        ? c('البيانات محفوظة على هذا الجهاز فقط حالياً. المزامنة السحابية غير مفعّلة؛ احتفظ بنسخة احتياطية قبل مسح البيانات.','Data is currently stored on this device only. Cloud sync is disabled; keep a backup before clearing data.')
        : !cloudReady
          ? c('جارٍ تجهيز المزامنة السحابية الآمنة…','Preparing secure cloud sync…')
          : cloudOffline
            ? c('لا يوجد اتصال بالسحابة حالياً. التغييرات محفوظة محلياً وستتم مزامنتها عند عودة الاتصال.','Cloud is currently unreachable. Changes are saved locally and will sync when the connection returns.')
            : cloudSyncing
              ? c('جارٍ مزامنة بياناتك مع حسابك السحابي…','Syncing your data with your cloud account…')
              : c('بياناتك تتم مزامنتها تلقائياً مع حسابك السحابي على أجهزتك. احتفظ بنسخة احتياطية مستقلة بشكل دوري.','Your data syncs automatically with your cloud account across devices. Keep a separate backup regularly.')
    )}</p>
  </section>;
  if (section === 'installments' && selectedGroup) {
    const isProperty = selectedGroup.head.scheduleType === 'property';
    const cur = selectedGroup.head.currency || 'EGP';
    const curUnit = cur === 'EGP' ? text(c('جنيه','EGP')) : cur === 'KWD' ? text(c('د.ك','KWD')) : cur;
    const fmtCompact = (val: number | string) => {
      const n = typeof val === 'number' ? val : parseFlexibleNumber(val);
      const formatted = new Intl.NumberFormat('en-US', {
        maximumFractionDigits: cur === 'KWD' ? 3 : 0,
        minimumFractionDigits: cur === 'KWD' ? 3 : 0,
      }).format(Number.isFinite(n) ? n : 0);
      return `${formatted} ${curUnit}`;
    };
    const areaVal = selectedGroup.head.area || linkedProperty?.area || '';
    const areaNum = parseFlexibleNumber(areaVal || 0);
    const rawPricePerMeter = parseFlexibleNumber(selectedGroup.head.pricePerMeter || linkedProperty?.pricePerMeter || 0);
    const effectivePricePerMeter = rawPricePerMeter > 0
      ? rawPricePerMeter
      : (areaNum > 0 && propertyValue > 0 ? propertyValue / areaNum : 0);
    const downPaid = (selectedPropertyFinancials?.downPaymentPaid ?? 0) > 0;
    const downDateVal = selectedGroup.head.downPaymentDate || linkedProperty?.downPaymentDate || '';
    const downMethodVal = selectedGroup.head.downPaymentPaymentMethod || linkedProperty?.downPaymentPaymentMethod || '';
    const downNotesVal = selectedGroup.head.downPaymentNotes || linkedProperty?.downPaymentNotes || '';
    const maintDateVal = selectedGroup.head.maintenanceDate || linkedProperty?.maintenanceDate || '';
    const maintStatusVal = selectedGroup.head.maintenanceDepositStatus || linkedProperty?.maintenanceDepositStatus || 'upcoming';
    const ownerShare = selectedGroup.ownerShare;
    const ownershipPct = selectedGroup.ownershipPercent;
    const isSharedAsset = ownerShare < 0.9999;
    const ownerPropertyValue = sumMoneyValues([propertyValue * ownerShare]);
    const ownerTotalPropertyCost = selectedPropertyFinancials ? selectedPropertyFinancials.ownerTotalCost : sumMoneyValues([totalPropertyCost * ownerShare]);
    const ownerDownPaymentAmount = sumMoneyValues([downPaymentAmount * ownerShare]);
    const ownerMaintenanceDepositAmount = sumMoneyValues([maintenanceDepositAmount * ownerShare]);
    const ownerAdminFeesAmount = sumMoneyValues([adminFeesAmount * ownerShare]);
    const ownerInsuranceFeeAmount = sumMoneyValues([insuranceFeeAmount * ownerShare]);
    const headlineValue = isProperty ? ownerPropertyValue : selectedGroup.ownerTotalAmount;
    const paidValue = isProperty
      ? (selectedPropertyFinancials ? selectedPropertyFinancials.ownerTotalPaid : sumMoneyValues([propertyPaidAmount * ownerShare]))
      : selectedGroup.ownerPaidAmount;
    const remainingValue = isProperty
      ? (selectedPropertyFinancials ? selectedPropertyFinancials.ownerLiability : Math.max(0, ownerTotalPropertyCost - paidValue))
      : Math.max(0, sumMoneyValues([selectedGroup.ownerTotalAmount, -selectedGroup.ownerPaidAmount]));
    const totalBaseForPct = isProperty ? Math.max(1, ownerTotalPropertyCost) : Math.max(1, selectedGroup.ownerTotalAmount);
    const completionPct = Math.min(100, Math.round((paidValue / totalBaseForPct) * 100));
    const hasAreaInTitle = Boolean(areaVal) && selectedScheduleTitle.includes(String(areaVal));
    const heroHeading = areaVal && isProperty && !hasAreaInTitle
      ? `${text(c('تفاصيل الجدول — ','Schedule details — '))}${selectedScheduleTitle} – ${areaVal} ${text(c('م²','m²'))}`
      : `${text(c('تفاصيل الجدول — ','Schedule details — '))}${selectedScheduleTitle}`;

    const todayIso = today();
    const hasExplicitMaintenanceRow = selectedGroup.rows.some(r => r.rowType === 'maintenance');
    const rawLedgerRows = [
      ...(isProperty && downPaymentAmount > 0 ? [{
        id: '__down-payment__',
        title: text(c('مقدم العقار','Property down payment')),
        amount: String(downPaymentAmount),
        currency: cur,
        date: downDateVal,
        status: downPaid ? 'paid' : 'upcoming',
        paidDate: downPaid ? downDateVal : '',
        paymentMethod: downMethodVal,
        kind: 'down',
      }] : []),
      ...(isProperty && adminFeesAmount > 0 ? [{
        id: '__admin-fees__',
        title: text(c('المصاريف الإدارية للعقار','Property administrative fees')),
        amount: String(adminFeesAmount),
        currency: cur,
        date: selectedGroup.head.adminFeesDate || linkedProperty?.adminFeesDate || selectedGroup.head.date,
        status: adminFeesIsPaid ? 'paid' : 'upcoming',
        paidDate: adminFeesIsPaid ? (selectedGroup.head.adminFeesDate || linkedProperty?.adminFeesDate || selectedGroup.head.date) : '',
        paymentMethod: selectedGroup.head.accountName || '',
        kind: 'property-charge',
      }] : []),
      ...(isProperty && insuranceFeeAmount > 0 ? [{
        id: '__insurance-fee__',
        title: text(c('تأمين العقار','Property insurance')),
        amount: String(insuranceFeeAmount),
        currency: cur,
        date: selectedGroup.head.insuranceDate || linkedProperty?.insuranceDate || selectedGroup.head.date,
        status: insuranceIsPaid ? 'paid' : 'upcoming',
        paidDate: insuranceIsPaid ? (selectedGroup.head.insuranceDate || linkedProperty?.insuranceDate || selectedGroup.head.date) : '',
        paymentMethod: selectedGroup.head.accountName || '',
        kind: 'property-charge',
      }] : []),
      ...selectedGroup.rows.slice().sort((a, b) => a.date.localeCompare(b.date)).map(row => ({ ...row, kind: row.rowType === 'maintenance' ? 'maintenance-row' : 'installment' })),
      ...(isProperty && maintenanceDepositAmount > 0 && !hasExplicitMaintenanceRow ? [{
        id: '__maintenance-deposit__',
        title: text(c('وديعة الصيانة','Maintenance deposit')),
        amount: String(maintenanceDepositAmount),
        currency: cur,
        date: maintDateVal,
        status: maintStatusVal,
        paidDate: maintStatusVal === 'paid' ? maintDateVal : '',
        paymentMethod: '',
        kind: 'maintenance',
      }] : []),
    ] as (RecordItem & { kind: string })[];

    let unitRunningRemaining = isProperty ? ownerPropertyValue : selectedGroup.ownerTotalAmount;
    const computedRows = rawLedgerRows.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((row, index) => {
      const isMaintenance = row.kind === 'maintenance' || row.kind === 'maintenance-row';
      const isExtraCharge = row.kind === 'property-charge';
      const isInstallmentRow = row.kind === 'installment' || row.kind === 'maintenance-row';
      const fullAmount = parseFlexibleNumber(row.amount);
      const ownerState = isInstallmentRow
        ? computeInstallmentPaymentState(row as unknown as FinanceRecord, ownerShare, todayIso, workspaceSalaryDay)
        : null;
      const amount = ownerState ? ownerState.ownerAmount : sumMoneyValues([fullAmount * ownerShare]);
      const ownerPaid = ownerState ? ownerState.ownerPaid : (row.status === 'paid' ? amount : 0);
      const ownerRemaining = ownerState ? ownerState.ownerRemaining : (row.status === 'paid' ? 0 : amount);
      const partnerRemaining = ownerState ? ownerState.partnerRemaining : 0;
      const isPaid = ownerState ? ownerState.isOwnerPaid : row.status === 'paid';
      const isFullyPaid = ownerState ? ownerState.isFullyPaid : isPaid;
      const isPartial = ownerState ? ownerState.isOwnerPartial : false;
      const isOverdue = !isPaid && !isPartial && Boolean(row.date) && row.date < todayIso;
      let remainingAfter: number;
      if (isProperty && (isMaintenance || isExtraCharge)) {
        remainingAfter = isPaid ? 0 : ownerRemaining;
      } else {
        unitRunningRemaining = Math.max(0, Math.round((unitRunningRemaining - amount) * 1000) / 1000);
        remainingAfter = unitRunningRemaining;
      }
      return { row, index, amount, fullAmount, ownerPaid, ownerRemaining, partnerRemaining, remainingAfter, isPaid, isFullyPaid, isPartial, isOverdue, isMaintenance, isExtraCharge };
    });
    const paidRowsCount = computedRows.filter(item => item.isPaid).length;
    const unpaidRowsCount = computedRows.length - paidRowsCount;
    const filteredRows = computedRows.filter(item =>
      ledgerFilter === 'all' ? true : ledgerFilter === 'paid' ? item.isPaid : !item.isPaid
    );
    const displayedAmountTotal = filteredRows.reduce((sum, item) => sum + item.amount, 0);
    const closingRemaining = filteredRows.reduce((sum, item) => sum + (item.isPaid ? 0 : item.ownerRemaining), 0);

    return <section className="sch-page" dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sch-hero">
        <div className="sch-hero-arch" aria-hidden="true" />
        <div className="sch-hero-top">
          <button type="button" className="sch-back-btn" onClick={() => setSelectedScheduleId(null)}>
            {text(c('← رجوع للجداول','← Back'))}
          </button>
          <div className="sch-hero-edit-group">
            <button type="button" className="sch-chip-btn" onClick={() => openEditSchedule(selectedGroup)}>
              <Pencil size={13} /><span>{text(c('تعديل الجدول','Edit'))}</span>
            </button>
            <button type="button" className="sch-chip-btn" onClick={() => addInstallmentToSchedule(selectedGroup)}>
              <Plus size={13} /><span>{text(c('إضافة قسط','Add row'))}</span>
            </button>
          </div>
        </div>
        <h1 className="sch-hero-title">{heroHeading}</h1>
        <div className="sch-hero-exports">
          <button type="button" className="sch-export-btn" onClick={() => void exportScheduleExcel()}>
            {text(c('تصدير Excel','Export Excel'))}
          </button>
          <button type="button" className="sch-export-btn" onClick={() => void exportSchedulePdf()}>
            {text(c('تصدير PDF','Export PDF'))}
          </button>
        </div>
      </header>

      {notice && <p className="aw-notice" role="status">{notice}</p>}

      {isSharedAsset && (
        <div className="sch-share-banner" role="note">
          <strong>{text(c(`نسبة ملكيتك ${ownershipPct}%`,`Your ownership share: ${ownershipPct}%`))}</strong>
          <span>
            {text(c(
              `جميع الأقساط والإجماليات المعروضة محسوبة حسب نصيبك فقط${linkedProperty?.partnerName ? ` (الشريك: ${linkedProperty.partnerName})` : ''}. إجمالي قيمة الجدول كامل (100%): ${fmtCompact(isProperty ? totalPropertyCost : selectedGroup.totalAmount)}.`,
              `All displayed installments and totals reflect your ${ownershipPct}% share only${linkedProperty?.partnerName ? ` (Partner: ${linkedProperty.partnerName})` : ''}. Full 100% total: ${fmtCompact(isProperty ? totalPropertyCost : selectedGroup.totalAmount)}.`
            ))}
          </span>
        </div>
      )}

      <section className="sch-kpi-row" aria-label={text(c('ملخص الجدول','Schedule summary'))}>
        <article className="sch-kpi-card is-remaining">
          <span>{text(c(isSharedAsset ? 'المتبقي من نصيبك' : 'المتبقي', isSharedAsset ? 'Your remaining' : 'Remaining'))}</span>
          <strong>{fmtCompact(remainingValue)}</strong>
        </article>
        <article className="sch-kpi-card is-paid">
          <span>{text(c(isSharedAsset ? 'المدفوع من نصيبك' : 'المدفوع', isSharedAsset ? 'Your paid share' : 'Paid'))}</span>
          <strong>{fmtCompact(paidValue)}</strong>
        </article>
        <article className="sch-kpi-card is-total">
          <span>{text(c(isProperty ? (isSharedAsset ? 'نصيبك دون الوديعة' : 'قيمة الشقة دون الوديعة') : (isSharedAsset ? 'إجمالي نصيبك' : 'إجمالي الجدول'), isProperty ? (isSharedAsset ? 'Your share (excl. dep.)' : 'Unit value (excl. deposit)') : (isSharedAsset ? 'Your share total' : 'Schedule total')))}</span>
          <strong>{fmtCompact(headlineValue)}</strong>
        </article>
      </section>

      {isProperty && (
        <section className="sch-section-card sch-property-box">
          <div className="sch-section-head">
            <h2>{text(c('بيانات العقار','Property details'))}</h2>
            <button type="button" className="sch-head-edit-link" onClick={() => openEditSchedule(selectedGroup)}>
              <Pencil size={12} /><span>{text(c('تعديل','Edit'))}</span>
            </button>
          </div>
          <div className="sch-property-grid">
            <div className="sch-specs-card">
              <div className="sch-specs-group">
                <div className="sch-spec-row"><span>{text(c('المساحة','Area'))}</span><strong>{areaVal ? `${areaVal} ${text(c('م²','m²'))}` : '—'}</strong></div>
                <div className="sch-spec-row"><span>{text(c(isSharedAsset ? 'نصيبك من الشقة دون الوديعة' : 'قيمة الشقة دون الوديعة', isSharedAsset ? 'Your unit share excl. deposit' : 'Unit price excl. deposit'))}</span><strong>{fmtCompact(ownerPropertyValue)}</strong></div>
                <div className="sch-spec-row"><span>{text(c('سعر المتر دون الوديعة','Price per m²'))}</span><strong>{effectivePricePerMeter > 0 ? fmtCompact(effectivePricePerMeter) : '—'}</strong></div>
                <div className="sch-spec-row"><span>{text(c(isSharedAsset ? 'نصيبك من وديعة الصيانة' : 'وديعة الصيانة', isSharedAsset ? 'Your maintenance deposit' : 'Maintenance deposit'))}</span><strong>{fmtCompact(ownerMaintenanceDepositAmount)}</strong></div>
                {ownerAdminFeesAmount > 0 && <div className="sch-spec-row"><span>{text(c('المصاريف الإدارية','Admin fees'))}</span><strong>{fmtCompact(ownerAdminFeesAmount)}</strong></div>}
                {ownerInsuranceFeeAmount > 0 && <div className="sch-spec-row"><span>{text(c('رسوم التأمين','Insurance fee'))}</span><strong>{fmtCompact(ownerInsuranceFeeAmount)}</strong></div>}
                <div className="sch-spec-row is-bold"><span>{text(c(isSharedAsset ? 'إجمالي نصيبك شامل الوديعة' : 'الإجمالي شامل الوديعة', isSharedAsset ? 'Your total incl. deposit' : 'Total incl. deposit'))}</span><strong>{fmtCompact(ownerTotalPropertyCost)}</strong></div>
                {isSharedAsset && <div className="sch-spec-row"><span>{text(c('قيمة الشقة كاملة (100%)','Full unit total (100%)'))}</span><strong>{fmtCompact(totalPropertyCost)}</strong></div>}
              </div>
              <div className="sch-specs-divider" />
              <div className="sch-specs-group">
                <div className="sch-spec-row"><span>{text(c(isSharedAsset ? 'نصيبك من المقدم' : 'المقدم', isSharedAsset ? 'Your down payment' : 'Down payment'))}</span><strong>{fmtCompact(ownerDownPaymentAmount)}</strong></div>
                <div className="sch-spec-row"><span>{text(c('حالة المقدم','Down payment status'))}</span><strong>{downPaid ? text(c('مدفوع','Paid')) : text(c('متوقع','Upcoming'))}</strong></div>
                <div className="sch-spec-row"><span>{text(c('تاريخ دفع المقدم','Down payment date'))}</span><strong dir="ltr">{downDateVal || '—'}</strong></div>
                <div className="sch-spec-row"><span>{text(c('تاريخ وديعة الصيانة','Maintenance date'))}</span><strong dir="ltr">{maintDateVal || '—'}</strong></div>
                {isSharedAsset && <div className="sch-spec-row"><span>{text(c('نسبة ملكيتك','Your ownership'))}</span><strong>{ownershipPct}%{linkedProperty?.partnerName ? ` · ${linkedProperty.partnerName}` : ''}</strong></div>}
              </div>
            </div>

            <div className="sch-side-stack">
              <div className="sch-progress-card">
                <div className="sch-progress-head">
                  <span>{text(c('نسبة السداد','Payment progress'))}</span>
                  <strong>{completionPct}%</strong>
                </div>
                <div className="sch-progress-track">
                  <div className="sch-progress-fill" style={{ width: `${completionPct}%` }} />
                </div>
                <div className="sch-progress-meta">
                  <div><small>{text(c('المدفوع','Paid'))}</small><strong>{paidRowsCount} / {computedRows.length}</strong></div>
                  <div><small>{text(c('المتبقي','Unpaid'))}</small><strong>{unpaidRowsCount}</strong></div>
                  <div><small>{text(c('الحساب','Account'))}</small><strong>{selectedGroup.head.accountName || text(c('غير مربوط','Unlinked'))}</strong></div>
                </div>
              </div>

              <div className="sch-downpayment-card">
                <div className="sch-dp-banner">
                  <span>{text(c(isSharedAsset ? `نصيبك من المقدم (${ownershipPct}%)` : 'المقدم', isSharedAsset ? `Your down payment (${ownershipPct}%)` : 'Down payment'))}</span>
                  <strong dir="ltr">{cur} {new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 3 : 0 }).format(ownerDownPaymentAmount)}</strong>
                </div>
                <div className="sch-dp-grid">
                  <div className="sch-dp-cell">
                    <span>{text(c('تاريخ دفع المقدم','Down payment date'))}</span>
                    <strong dir="ltr">{downDateVal || '—'}</strong>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('حالة المقدم','Status'))}</span>
                    <button type="button" className={'sch-status-pill ' + (downPaid ? 'is-paid' : 'is-unpaid')} onClick={() => openEditSchedule(selectedGroup)}>
                      {downPaid ? text(c('مدفوع ✓','Paid ✓')) : text(c('غير مدفوع','Unpaid'))}
                    </button>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('طريقة دفع المقدم','Payment method'))}</span>
                    <strong>{downMethodVal || text(c('تحويل بنكي','Bank transfer'))}</strong>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('ملاحظات المقدم','Notes'))}</span>
                    <strong className={downNotesVal ? '' : 'is-muted'}>{downNotesVal || text(c('لا توجد','None'))}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {selectedGroup.head.scheduleType === 'association' && (
        <section className="sch-section-card sch-assoc-box">
          <div className="sch-section-head">
            <h2>{text(c('بيانات الجمعية','Association details'))}</h2>
          </div>
          <p className="sch-assoc-meta">
            {text(c('عدد الأشهر: ','Months: '))}{selectedGroup.head.associationMonths || selectedGroup.rows.length} · {text(c('من ','From '))}{selectedGroup.head.associationStart || '—'} · {text(c('إلى ','to '))}{selectedGroup.head.associationEnd || '—'}
          </p>
        </section>
      )}

      <section className="sch-section-card sch-ledger-card">
        <div className="sch-section-head sch-ledger-head">
          <h2>{text(c('جدول الأقساط والتحصيل','Installment & collection ledger'))}</h2>
          <div className="sch-ledger-filters" role="group" aria-label={text(c('تصفية الأقساط','Filter installments'))}>
            <button type="button" className={ledgerFilter === 'all' ? 'is-active' : ''} onClick={() => setLedgerFilter('all')}>{text(c('الكل','All'))} ({computedRows.length})</button>
            <button type="button" className={ledgerFilter === 'unpaid' ? 'is-active' : ''} onClick={() => setLedgerFilter('unpaid')}>{text(c('المتبقي','Unpaid'))} ({unpaidRowsCount})</button>
            <button type="button" className={ledgerFilter === 'paid' ? 'is-active' : ''} onClick={() => setLedgerFilter('paid')}>{text(c('المدفوع','Paid'))} ({paidRowsCount})</button>
          </div>
        </div>

        <div className="sch-table-wrap">
          <table className="sch-table" dir={rtl ? 'rtl' : 'ltr'}>
            <colgroup>
              <col className="sch-col-num" />
              <col className="sch-col-date" />
              <col className="sch-col-amt" />
              <col className="sch-col-stat" />
              <col className="sch-col-rem" />
            </colgroup>
            <thead>
              <tr>
                <th>#</th>
                <th>{text(c('تاريخ القسط','Due date'))}</th>
                <th>{text(c(`المبلغ (${curUnit})`,`Amount (${curUnit})`))}</th>
                <th>{text(c('الحالة وتفاصيل الدفع','Status & payment'))}</th>
                <th>{text(c(isProperty ? 'المتبقي من الشقة' : 'المتبقي', isProperty ? 'Unit remaining' : 'Remaining'))}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length ? filteredRows.map(({ row, index, amount, fullAmount, ownerPaid, ownerRemaining, partnerRemaining, remainingAfter, isPaid, isFullyPaid, isPartial, isOverdue, isMaintenance }) => {
                const rowKind = row.kind;
                const typeLabel = rowKind === 'down'
                  ? text(c('مقدم','Down'))
                  : rowKind === 'maintenance' || rowKind === 'maintenance-row'
                    ? text(c('وديعة','Dep.'))
                    : row.rowType === 'annual'
                      ? text(c('سنوي','Annual'))
                      : text(c('قسط','Inst.'));
                const paymentDetailParts = [
                  row.paymentMethod ? (rtl ? `مع ${row.paymentMethod}` : row.paymentMethod) : '',
                  row.paidDate || (isPaid ? row.date : ''),
                ].filter(Boolean);
                const partialNote = isPartial
                  ? text(c(`مدفوع ${fmtCompact(ownerPaid)} · متبقي ${fmtCompact(ownerRemaining)}`, `Paid ${fmtCompact(ownerPaid)} · Rem. ${fmtCompact(ownerRemaining)}`))
                  : '';
                const partnerDueNote = isSharedAsset && isPaid && !isFullyPaid && partnerRemaining > 0.0005
                  ? text(c(`متبقي على الشريك: ${fmtCompact(partnerRemaining)}`, `Partner rem.: ${fmtCompact(partnerRemaining)}`))
                  : '';
                const paymentNote = isPartial
                  ? partialNote
                  : [isPaid ? paymentDetailParts.join(' - ') : '', partnerDueNote].filter(Boolean).join(' · ');
                const handleEditRow = () => {
                  if (rowKind === 'installment' || rowKind === 'maintenance-row') openEdit(row);
                  else openEditSchedule(selectedGroup);
                };

                return (
                  <tr key={row.id} className={isPaid ? 'is-paid' : isOverdue ? 'is-overdue' : ''}>
                    <td className="sch-td-num">
                      <button type="button" className="sch-row-num-btn" onClick={handleEditRow} title={text(c('اضغط للتعديل','Tap to edit'))}>
                        <span>{index + 1} ({typeLabel})</span>
                        <Pencil size={10} className="sch-inline-pencil" />
                      </button>
                    </td>
                    <td className="sch-td-date" onClick={handleEditRow}>
                      <span dir="ltr">{row.date || '—'}</span>
                    </td>
                    <td className="sch-td-amt" onClick={handleEditRow}>
                      <strong>{fmtCompact(amount)}</strong>
                      {isSharedAsset && fullAmount > amount + 0.005 && (
                        <small className="sch-amt-sub">{text(c(`من ${fmtCompact(fullAmount)}`,`of ${fmtCompact(fullAmount)}`))}</small>
                      )}
                    </td>
                    <td className="sch-td-stat">
                      <div className="sch-stat-stack">
                        {rowKind === 'maintenance' || rowKind === 'down' ? (
                          <button type="button" className={'sch-status-pill ' + (isPaid ? 'is-paid' : 'is-unpaid')} onClick={() => openEditSchedule(selectedGroup)}>
                            {isPaid ? text(c('تم الدفع ✓','Paid ✓')) : text(c('مستحق','Due'))}
                          </button>
                        ) : (
                          <button type="button" className={'sch-status-pill ' + (isPaid ? 'is-paid' : isOverdue ? 'is-overdue' : 'is-unpaid')} onClick={() => togglePaid(row.id)}>
                            {isPaid ? text(c(isSharedAsset && !isFullyPaid ? 'تم الدفع (حصتك) ✓' : 'تم الدفع ✓', isSharedAsset && !isFullyPaid ? 'Paid (your share) ✓' : 'Paid ✓')) : isPartial ? text(c('مدفوع جزئياً','Partial')) : isOverdue ? text(c('متأخر','Overdue')) : text(c('مستحق','Due'))}
                          </button>
                        )}
                        {isOverdue && rowKind !== 'maintenance' && rowKind !== 'down' && (
                          <button
                            type="button"
                            className="sch-reschedule-link"
                            onClick={e => { e.stopPropagation(); openEdit(row); }}
                          >
                            <CalendarDays size={11} />
                            <span>{text(c('تغيير التاريخ','Change date'))}</span>
                          </button>
                        )}
                        {paymentNote && <small className="sch-paid-note">{paymentNote}</small>}
                      </div>
                    </td>
                    <td className="sch-td-rem" onClick={handleEditRow}>
                      {isMaintenance ? (
                        isPaid
                          ? <span className="sch-settled">{text(c('مسددة','Settled'))}</span>
                          : <div className="sch-maint-rem-stack"><strong>{fmtCompact(ownerRemaining)}</strong><small className="sch-maint-rem-sub">{text(c('وديعة صيانة','Maintenance'))}</small></div>
                      ) : remainingAfter > 0
                        ? <strong>{fmtCompact(remainingAfter)}</strong>
                        : <span className="sch-settled">{text(c('مكتمل','Settled'))}</span>}
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan={5} className="sch-empty-td">
                    <p>{ledgerFilter === 'paid' ? text(c('لا توجد أقساط مدفوعة بعد.','No paid installments yet.')) : text(c('تم سداد جميع الأقساط في هذا الجدول.','All installments in this schedule are paid.'))}</p>
                    <button type="button" className="aw-secondary" onClick={() => setLedgerFilter('all')}>{text(c('عرض كل البنود','Show all'))}</button>
                  </td>
                </tr>
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2} className="sch-foot-label">{text(c(`الإجمالي (${filteredRows.length})`,`Total (${filteredRows.length})`))}</td>
                  <td className="sch-td-amt"><strong>{fmtCompact(displayedAmountTotal)}</strong></td>
                  <td className="sch-foot-meta">{text(c(`${paidRowsCount} مدفوع · ${unpaidRowsCount} متبقي`,`${paidRowsCount} paid · ${unpaidRowsCount} unpaid`))}</td>
                  <td className="sch-td-rem">{closingRemaining > 0 ? <strong>{fmtCompact(closingRemaining)}</strong> : <span className="sch-settled">{text(c('مكتمل','Settled'))}</span>}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {modal && <div className="aw-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(false);}}><form className="aw-modal" onSubmit={save} dir={rtl?'rtl':'ltr'}><header><div><span className="aw-eyebrow">{text(c('تعديل قسط','EDIT PAYMENT'))}</span><h2>{draft.title}</h2></div><button type="button" onClick={()=>setModal(false)} aria-label={text(c('إغلاق','Close'))}><X size={20}/></button></header><label>{text(c('اسم الالتزام','Item name'))}<input required value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label><div className="aw-form-grid"><label>{text(c('قيمة القسط','Amount'))}<input type="text" inputMode="decimal" value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></label><label>{text(c('العملة','Currency'))}<select value={draft.currency} onChange={e=>setDraft({...draft,currency:e.target.value})}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x=><option key={x}>{x}</option>)}</select></label></div><div className="aw-form-grid"><label>{text(c('تاريخ الاستحقاق (تغيير موعد السداد)','Due date (reschedule)'))}<input type="date" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>{selectedGroup.head.scheduleType === 'property' && <label>{text(c('نوع البند','Row type'))}<select value={draft.rowType || 'regular'} onChange={e=>setDraft({...draft,rowType:e.target.value as 'regular'|'annual'|'maintenance'})}><option value="regular">{text(c('قسط عادي','Regular installment'))}</option><option value="annual">{text(c('قسط سنوي','Annual installment'))}</option><option value="maintenance">{text(c('وديعة صيانة','Maintenance deposit'))}</option></select></label>}</div><div className="aw-form-grid"><label>{text(c('تاريخ الدفع الفعلي','Actual payment date'))}<input type="date" value={draft.paidDate || ''} onChange={e=>setDraft({...draft,paidDate:e.target.value})}/></label><label>{text(c('طريقة الدفع','Payment method'))}<input value={draft.paymentMethod || ''} onChange={e=>setDraft({...draft,paymentMethod:e.target.value})} placeholder={text(c('تحويل بنكي / كاش','Bank transfer / cash'))}/></label></div><label>{text(c('البيان / مرتبط بـ','Description / Related to'))}<input value={draft.related || ''} onChange={e=>setDraft({...draft,related:e.target.value})}/></label><label>{text(c('ملاحظات','Notes'))}<textarea rows={3} value={draft.details || ''} onChange={e=>setDraft({...draft,details:e.target.value})}/></label><p className="aw-footnote">{text(c('تغيير تاريخ الاستحقاق لتاريخ قادم يزيل حالة التأخير تلقائياً. أما تسجيل السداد فيتم من زر الحالة في الجدول.','Moving the due date to a future date clears overdue status automatically. Use the table status button to record payment.'))}</p><footer>{editing && <button type="button" className="aw-secondary" onClick={()=>{setModal(false);remove(editing);}}><Trash2 size={14}/><span>{text(c('حذف القسط','Delete row'))}</span></button>}<button type="button" className="aw-secondary" onClick={()=>setModal(false)}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ','Save'))}</button></footer></form></div>}

      {editingSchedule && (() => {
        const scheduleRowsForEdit = (all.installments ?? [])
          .filter(row => (row.scheduleId ?? row.id) === editingSchedule.id)
          .slice()
          .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        const editCur = editingSchedule.currency || 'EGP';
        const fmtEditRowOption = (row: RecordItem, idx: number) => {
          const amt = new Intl.NumberFormat('en-US', { maximumFractionDigits: editCur === 'KWD' ? 3 : 0 }).format(parseFlexibleNumber(row.amount || 0));
          const st = row.status === 'paid' ? text(c('مدفوع','Paid')) : text(c('متبقي','Unpaid'));
          return `#${idx + 1} · ${row.date || '—'} · ${amt} ${editCur} (${st})`;
        };
        const editAreaNum = parseFlexibleNumber(editingSchedule.area || 0);
        const autoPpmPreview = editAreaNum > 0 && propertyValue > 0 ? Math.round(propertyValue / editAreaNum) : 0;
        return <div className="aw-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setEditingSchedule(null);}}><form className="aw-modal" onSubmit={saveScheduleEdit} dir={rtl?'rtl':'ltr'}>
          <header><div><span className="aw-eyebrow">{text(c('تعديل الجدول','EDIT SCHEDULE'))}</span><h2>{editingSchedule.title || text(c('تعديل جدول الأقساط','Edit installment schedule'))}</h2></div><button type="button" onClick={()=>setEditingSchedule(null)} aria-label={text(c('إغلاق','Close'))}><X size={20}/></button></header>
          <label>{text(c('اسم الجدول / العقار','Schedule / property name'))}<input required value={editingSchedule.title} onChange={e=>setEditingSchedule({...editingSchedule,title:e.target.value})}/></label>
          <div className="aw-form-grid">
            <label>{text(c('نوع الجدول','Schedule type'))}<select value={editingSchedule.scheduleType} onChange={e=>{const t=e.target.value as 'property'|'association'|'other';setEditingSchedule({...editingSchedule,scheduleType:t,currency:t==='association'?'EGP':editingSchedule.currency});}}><option value="property">{text(c('شقة / عقار','Property'))}</option><option value="association">{text(c('جمعية','Association'))}</option><option value="other">{text(c('أقساط أخرى','Other installments'))}</option></select></label>
            <label>{text(c('العملة','Currency'))}<select value={editingSchedule.currency} onChange={e=>setEditingSchedule({...editingSchedule,currency:e.target.value,accountId:''})} disabled={editingSchedule.scheduleType==='association'}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x=><option key={x}>{x}</option>)}</select></label>
          </div>
          <label>{text(c('حساب السداد / التحصيل (مصري أو كويتي — اختياري)','Funding / collection account (EGP or KWD — optional)'))}<select value={editingSchedule.accountId} onChange={e=>setEditingSchedule({...editingSchedule,accountId:e.target.value})}><option value="">{text(c('بدون ربط بحساب','No linked account'))}</option>{(all.money??[]).filter(row=>(row.kind==='bank'||row.kind==='cash')&&isCompatibleInstallmentAccount(row.currency, editingSchedule.currency)).map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}{row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}</option>)}</select></label>
          {editingSchedule.scheduleType==='property' && <>
            <div className="aw-form-grid">
              <label>{text(c('المساحة (م²)','Area (m²)'))}<input type="text" inputMode="decimal" value={editingSchedule.area} onChange={e=>setEditingSchedule({...editingSchedule,area:e.target.value})}/></label>
              <label>{text(c('سعر المتر دون الوديعة','Price per m² (excl. deposit)'))}<input type="text" inputMode="decimal" value={editingSchedule.pricePerMeter} onChange={e=>setEditingSchedule({...editingSchedule,pricePerMeter:e.target.value})} placeholder={autoPpmPreview > 0 ? text(c(`تلقائي: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`,`Auto: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`)) : text(c('يُحسب تلقائياً من المساحة','Auto-calculated from area'))}/></label>
            </div>
            <label>{text(c('تحديد الدفعة المقدمة (المقدم)','Select down payment source'))}
              <select
                value={editingSchedule.downPaymentSourceRowId}
                onChange={e => {
                  const rowId = e.target.value;
                  const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                  if (picked) {
                    setEditingSchedule({
                      ...editingSchedule,
                      downPaymentSourceRowId: rowId,
                      downPayment: String(parseFlexibleNumber(picked.amount || 0)),
                      downPaymentDate: picked.paidDate || picked.date || '',
                      downPaymentStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                      downPaymentPaymentMethod: picked.paymentMethod || editingSchedule.downPaymentPaymentMethod,
                    });
                  } else {
                    setEditingSchedule({ ...editingSchedule, downPaymentSourceRowId: '' });
                  }
                }}
              >
                <option value="">{text(c('إدخال يدوي (أو تعديل المقدم الحالي)','Manual entry (or keep current)'))}</option>
                {scheduleRowsForEdit
                  .filter(r => r.id !== editingSchedule.maintenanceSourceRowId)
                  .map((r, idx) => <option key={r.id} value={r.id}>{text(c('من الجدول: ','From schedule: '))}{fmtEditRowOption(r, idx)}</option>)}
              </select>
            </label>
            <div className="aw-form-grid">
              <label>{text(c('قيمة المقدم','Down payment'))}<input type="text" inputMode="decimal" value={editingSchedule.downPayment} onChange={e=>setEditingSchedule({...editingSchedule,downPayment:e.target.value})}/></label>
              <label>{text(c('حالة المقدم','Down payment status'))}<select value={editingSchedule.downPaymentStatus} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('متوقع / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
            </div>
            <div className="aw-form-grid">
              <label>{text(c('تاريخ المقدم','Down payment date'))}<input type="date" value={editingSchedule.downPaymentDate} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentDate:e.target.value})}/></label>
              <label>{text(c('طريقة دفع المقدم','Down payment method'))}<input value={editingSchedule.downPaymentPaymentMethod} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentPaymentMethod:e.target.value})} placeholder={text(c('تحويل بنكي / كاش','Bank transfer / cash'))}/></label>
            </div>
            <label>{text(c('ملاحظات المقدم','Down payment notes'))}<input value={editingSchedule.downPaymentNotes} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentNotes:e.target.value})} placeholder={text(c('ملاحظات اختيارية','Optional notes'))}/></label>
            <label>{text(c('تحديد وديعة الصيانة','Select maintenance deposit source'))}
              <select
                value={editingSchedule.maintenanceSourceRowId}
                onChange={e => {
                  const rowId = e.target.value;
                  const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                  if (picked) {
                    setEditingSchedule({
                      ...editingSchedule,
                      maintenanceSourceRowId: rowId,
                      maintenanceDeposit: String(parseFlexibleNumber(picked.amount || 0)),
                      maintenanceDate: picked.paidDate || picked.date || '',
                      maintenanceDepositStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                    });
                  } else {
                    setEditingSchedule({ ...editingSchedule, maintenanceSourceRowId: '' });
                  }
                }}
              >
                <option value="">{text(c('إدخال يدوي (أو بدون ربط بصف)','Manual entry (not linked to a row)'))}</option>
                {scheduleRowsForEdit
                  .filter(r => r.id !== editingSchedule.downPaymentSourceRowId)
                  .map((r, idx) => <option key={r.id} value={r.id}>{text(c('من الجدول: ','From schedule: '))}{fmtEditRowOption(r, idx)}</option>)}
              </select>
            </label>
            <div className="aw-form-grid">
              <label>{text(c('وديعة الصيانة','Maintenance deposit'))}<input type="text" inputMode="decimal" value={editingSchedule.maintenanceDeposit} onChange={e=>setEditingSchedule({...editingSchedule,maintenanceDeposit:e.target.value})}/></label>
              <label>{text(c('تاريخ الوديعة','Maintenance date'))}<input type="date" value={editingSchedule.maintenanceDate} onChange={e=>setEditingSchedule({...editingSchedule,maintenanceDate:e.target.value})}/></label>
            </div>
            <label>{text(c('حالة الوديعة','Maintenance status'))}<select value={editingSchedule.maintenanceDepositStatus} onChange={e=>setEditingSchedule({...editingSchedule,maintenanceDepositStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('متوقع / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
            <div className="aw-form-grid">
              <label>{text(c('المصاريف الإدارية','Administrative fees'))}<input type="number" min="0" step="0.001" value={editingSchedule.adminFees} onChange={e=>setEditingSchedule({...editingSchedule,adminFees:e.target.value})}/></label>
              <label>{text(c('حالة الرسوم الإدارية','Administrative fees status'))}<select value={editingSchedule.adminFeesStatus} onChange={e=>setEditingSchedule({...editingSchedule,adminFeesStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
            </div>
            <div className="aw-form-grid">
              <label>{text(c('تاريخ الرسوم الإدارية','Administrative fees date'))}<input type="date" value={editingSchedule.adminFeesDate} onChange={e=>setEditingSchedule({...editingSchedule,adminFeesDate:e.target.value})}/></label>
              <label>{text(c('رسوم التأمين','Insurance fee'))}<input type="number" min="0" step="0.001" value={editingSchedule.insuranceFee} onChange={e=>setEditingSchedule({...editingSchedule,insuranceFee:e.target.value})}/></label>
            </div>
            <div className="aw-form-grid">
              <label>{text(c('حالة التأمين','Insurance status'))}<select value={editingSchedule.insuranceStatus} onChange={e=>setEditingSchedule({...editingSchedule,insuranceStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
              <label>{text(c('تاريخ التأمين','Insurance date'))}<input type="date" value={editingSchedule.insuranceDate} onChange={e=>setEditingSchedule({...editingSchedule,insuranceDate:e.target.value})}/></label>
            </div>
          </>}
          <label>{text(c('تحديث قيمة كل الأقساط غير المدفوعة (اختياري)','Update all unpaid installments amount (optional)'))}<input type="text" inputMode="decimal" value={editingSchedule.unpaidAmountOverride} onChange={e=>setEditingSchedule({...editingSchedule,unpaidAmountOverride:e.target.value})} placeholder={text(c('اتركه فارغاً للإبقاء على المبالغ الحالية','Leave empty to keep current amounts'))}/></label>
          <footer><button type="button" className="aw-secondary" onClick={()=>setEditingSchedule(null)}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ التعديلات','Save changes'))}</button></footer>
        </form></div>;
      })()}
    </section>;
  }
  if (section === 'commitments' && salarySubview === 'egypt-transfer') {
    return (
      <EgyptTransferTracker
        language={language}
        egpToKwd={egpToKwd}
        fxUpdatedAt={fxUpdatedAt}
        salaryDay={salaryDay}
        workspaceRecords={all}
        bankAccounts={bankAccountOptions}
        onPostBankExpense={postTableBankEntry}
        onRemoveBankExpense={removeTableBankEntry}
      />
    );
  }
  if (section === 'commitments' && salarySubview === 'household') {
    return (
      <HouseholdExpensesTracker
        language={language}
        egpToKwd={egpToKwd}
        salaryDay={salaryDay}
        workspaceRecords={all}
        bankAccounts={bankAccountOptions}
        onPostBankExpense={postTableBankEntry}
        onRemoveBankExpense={removeTableBankEntry}
      />
    );
  }
  if (section === 'salary' && salarySubview === 'end-service') {
    return <section className={'aw-workspace aw-' + cfg.accent + ' sp-salary-screen'} dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sp-hero">
        <div className="sp-hero-copy">
          <span className="sp-hero-eyebrow">{text(c('تخطيط الحقوق الوظيفية','EMPLOYMENT ENTITLEMENTS'))}</span>
          <div className="sp-hero-title-row">
            <span className="sp-hero-icon" aria-hidden="true"><ShieldCheck size={20} strokeWidth={2.1}/></span>
            <h1>{text(c('نهاية الخدمة','End of service'))}</h1>
          </div>
          <p>{text(c('احسب مستحقات نهاية الخدمة ورصيد الإجازات والسيولة المتوقعة في صفحة مستقلة ومنظمة.','Estimate end-of-service benefits, annual leave balance, and projected liquidity in one focused workspace.'))}</p>
        </div>
      </header>
      <EmploymentDecisionPlanner all={all} language={language} salaryDay={salaryDay} egpToKwd={egpToKwd}/>
    </section>;
  }
  if (section === 'salary') {
    // Only pending (not-yet-posted) ledger expenses belong in the budget plan.
    // Completed expenses in `all.money` are already deducted from account balances and are surfaced
    // separately in the Planned vs. Actual Variance Report as unplanned ledger spending so they never
    // inflate "إجمالي المدفوع الفعلي" when the user has not checked off budget items.
    const ledgerExpenseItems: RecordItem[] = (all.money ?? [])
      .filter(row => !row.isDemo && row.kind === 'expense' && row.status === 'pending' && !row.sourceSalaryId && !row.sourceInstallmentId && !row.sourceDownPaymentId && !row.sourceEgyptItemId && !row.sourceHouseholdItemId && !isBankImportedMoneyMovement(row))
      .map(row => ({
        ...row, plannerType: 'commitment' as const, plannerCategory: row.category || 'مصروف', recurrence: 'once' as const,
        startDate: row.date, dueDay: Number((row.date || '').slice(-2)) || 1, priority: 'essential' as const,
        status: 'expected',
      }));
    const activeCardStore = readCreditCardStore();
    const activeGoalRows = (all.goals ?? []) as unknown as FinanceRecord[];
    const manualCommitmentItems = removeOrphanedGoalPlanRows(
      (all.commitments ?? [])
        .filter(row => !row.isDemo && !isZeroDebtCardRepaymentPlanRow(row as unknown as FinanceRecord, activeCardStore)) as unknown as FinanceRecord[],
      activeGoalRows,
    ).map(row => ({ ...(row as unknown as RecordItem), plannerType: 'commitment' as const, plannerCategory: row.category || row.plannerCategory || 'أخرى', recurrence: row.recurrence || 'once', startDate: row.startDate || row.date, dueDay: row.dueDay || Number((row.date || '').slice(-2)) || 1, priority: row.priority || 'essential', status: row.status === 'paid' ? 'paid' : 'expected' }));
    const salaryItemsRaw = [...new Map([
      ...removeOrphanedGoalPlanRows(
        records.filter(r => !r.isDemo && !isZeroDebtCardRepaymentPlanRow(r as unknown as FinanceRecord, activeCardStore)) as unknown as FinanceRecord[],
        activeGoalRows,
      ) as unknown as RecordItem[],
      ...ledgerExpenseItems,
      ...manualCommitmentItems,
    ].map(r => [r.id, r] as const)).values()]
      .map(r => r.plannerType ? r : ({ ...r, plannerType: r.title.includes('راتب') ? 'income' as const : 'commitment' as const, recurrence: 'monthly' as const, startDate: r.date, dueDay: Number(r.date.slice(-2)) || 1 }))
      .map(convertSalaryItemToKwd);
    // The employment profile is the single source of truth for salary and annual leave.
    // Legacy manually-entered salary rows remain visible until the user deletes them.
    type SalaryLeaveEntry = { id: string; startDate: string; endDate: string; days: string; type: 'annual' | 'official'; name?: string };
    let salaryLeaveEntries: SalaryLeaveEntry[] = [];
    let salaryBasicSalary = 0;
    let salaryFixedAllowances = 0;
    let salaryTotalWage = 0;
    let salaryDailyLeaveRate = 0;
    let salaryServiceStartDate = '';
    let salaryTargetEndDate = '';
    let eosSalaryItems: RecordItem[] = [];
    try {
      const raw = localStorage.getItem(EMPLOYMENT_PROFILE_STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) as Record<string, unknown> : null;
      if (saved) {
        salaryBasicSalary = Math.max(0, parseFlexibleNumber(String(saved.basicSalary ?? 0)));
        salaryFixedAllowances = Math.max(0, parseFlexibleNumber(String(saved.fixedAllowances ?? 0)));
        salaryTotalWage = sumMoneyValues([salaryBasicSalary, salaryFixedAllowances]);
        salaryServiceStartDate = isValidIsoDate(String(saved.serviceStartDate || '')) ? String(saved.serviceStartDate) : '';
        salaryTargetEndDate = isValidIsoDate(String(saved.targetEndDate || '')) ? String(saved.targetEndDate) : '';
        const serviceStart = salaryServiceStartDate || today();
        const legacyStart = String(saved.vacationStart || '');
        const legacyEnd = String(saved.vacationEnd || legacyStart);
        const userLeaveEntries: SalaryLeaveEntry[] = Array.isArray(saved.vacations) && saved.vacations.length
          ? saved.vacations as SalaryLeaveEntry[]
          : (isValidIsoDate(legacyStart) && isValidIsoDate(legacyEnd)
            ? [{ id: 'legacy-leave', startDate: legacyStart, endDate: legacyEnd, days: String(saved.vacationDays ?? '0'), type: 'annual' }]
            : []);
        salaryLeaveEntries = [
          ...userLeaveEntries,
          ...KUWAIT_OFFICIAL_HOLIDAYS.map(item => {
            const overriddenDate = saved.officialHolidayOverrides && typeof saved.officialHolidayOverrides === 'object'
              ? String((saved.officialHolidayOverrides as Record<string, unknown>)[item.id] || item.startDate)
              : item.startDate;
            return { id: item.id, startDate: overriddenDate, endDate: overriddenDate, days: item.days, type: 'official' as const, name: item.name };
          }),
        ];
        if (salaryTotalWage > 0) {
          eosSalaryItems.push({
            id: 'eos-profile-monthly-income', title: 'الراتب الشامل من نهاية الخدمة', amount: salaryTotalWage.toFixed(3), currency: 'KWD',
            date: serviceStart, startDate: serviceStart, status: 'expected', details: 'مصدر تلقائي من موديول نهاية الخدمة',
            related: 'employment-profile', plannerType: 'income', plannerCategory: 'راتب', recurrence: 'monthly',
            dueDay: salaryDay, priority: 'essential', sourceSalaryId: 'eos-profile',
          });
        }
        // Annual leave is counted as working days: Friday is excluded; Saturday remains a workday.
        // Leave pay is advanced in the salary month immediately before the leave starts.
        salaryDailyLeaveRate = (salaryBasicSalary > 0 ? salaryBasicSalary : salaryTotalWage) / 26;
      }
    } catch { /* Keep the salary plan usable if the employment profile is unavailable. */ }
    salaryItemsRaw.push(...eosSalaryItems);
    const seenSalarySignatures = new Set<string>();
    const salaryItems = salaryItemsRaw.filter(item => {
      const cardFeeOnce = item.recurrence === 'once' && isCardFeeRecord(item);
      const sig = [
        item.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase(),
        item.plannerType || 'commitment',
        item.currency,
        item.recurrence || 'once',
        item.recurrence === 'once' ? (cardFeeOnce ? (item.date || '').slice(0, 7) : (item.date || '')) : String(item.dueDay || 1),
        parseFlexibleNumber(item.amount || 0).toFixed(3)
      ].join('|');
      if (seenSalarySignatures.has(sig)) return false;
      seenSalarySignatures.add(sig);
      return true;
    });
    const salaryMonthForDueDate = (date: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
      const [year, month, day] = date.split('-').map(Number);
      const target = new Date(year, month - 1 - (day <= salaryDay ? 1 : 0), 1);
      return target.getFullYear() + '-' + String(target.getMonth() + 1).padStart(2, '0');
    };
    const isDueInPlanningMonthOrOverdue = (date: string, targetMonth: string) => {
      const dueMonth = salaryMonthForDueDate(date);
      return dueMonth === targetMonth || (targetMonth === planningMonth && Boolean(dueMonth) && dueMonth < planningMonth);
    };
    const getInstallmentSalaryItems = (targetMonth: string): RecordItem[] => {
      const wealthList = (all.wealth ?? []) as unknown as FinanceRecord[];
      const todayIso = today();
      const scheduled = (all.installments ?? []).filter(row => !row.isDemo).flatMap(row => {
        const dueMonth = isCardFeeRecord(row)
          ? (row.date || '').slice(0, 7)
          : salaryMonthForDueDate(row.date);
        const isExactMonth = dueMonth === targetMonth;
        const isOverdueCarry = targetMonth === planningMonth && Boolean(dueMonth) && dueMonth < planningMonth;
        if (!isExactMonth && !isOverdueCarry) return [];
        const { share, ownershipPercent } = resolveInstallmentOwnerShare(row as unknown as FinanceRecord, wealthList);
        const state = computeInstallmentPaymentState(row as unknown as FinanceRecord, share, todayIso, salaryDay);
        const paidOccurrence = row.occurrences?.[targetMonth];
        // Carry over prior overdue installments ONLY while still unpaid; always show exact-month installments (paid/partial/due)
        if (!isExactMonth && state.isOwnerPaid && paidOccurrence?.status !== 'paid') return [];
        const isPaid = state.isOwnerPaid || paidOccurrence?.status === 'paid';
        const isPartial = !isPaid && (state.isOwnerPartial || paidOccurrence?.status === 'partial');
        const resolvedActual = isPaid
          ? (paidOccurrence?.actualAmount || state.ownerPaid.toFixed(3))
          : isPartial
            ? (state.ownerPaid > 0.0005 ? state.ownerPaid.toFixed(3) : paidOccurrence?.actualAmount)
            : undefined;
        return [{
          ...row,
          sourceInstallmentId: row.id,
          amount: state.ownerAmount.toFixed(3),
          actualAmount: resolvedActual,
          paidDate: paidOccurrence?.paidDate || (isPaid ? row.paidDate : undefined),
          accountId: paidOccurrence?.accountId || (isPaid || isPartial ? row.accountId : undefined),
          plannerType: 'commitment' as const,
          plannerCategory: row.scheduleType === 'association' ? 'جمعية' : 'قسط',
          recurrence: 'once' as const,
          startDate: row.date,
          dueDay: Number(row.date.slice(-2)) || 1,
          status: isPaid ? 'paid' : isPartial ? 'partial' : 'expected',
          details: [row.details, share < 1 ? `نصيبك ${ownershipPercent}%` : '', 'مُدرج تلقائياً من جدول الأقساط'].filter(Boolean).join(' · ')
        }];
      });
      const downPayments: RecordItem[] = getPropertyScheduleHeads(all.installments ?? []).filter(row => row.scheduleId).flatMap(row => {
        const date = row.downPaymentDate || row.date;
        const { share } = resolveInstallmentOwnerShare(row as unknown as FinanceRecord, wealthList);
        const amount = sumMoneyValues([parseFlexibleNumber(row.downPayment || 0) * share]);
        const paidOccurrence = row.occurrences?.['dp:' + targetMonth] ?? row.occurrences?.[targetMonth];
        const dueMonth = date ? salaryMonthForDueDate(date) : '';
        const isExactMonth = dueMonth === targetMonth;
        const isPaid = row.downPaymentStatus === 'paid' || paidOccurrence?.status === 'paid';
        if (!date || !isDueInPlanningMonthOrOverdue(date, targetMonth) || amount <= 0) return [];
        if (isPaid && !isExactMonth && paidOccurrence?.status !== 'paid') return [];
        return [{
          ...row,
          related: row.related || row.title,
          id: 'down-payment-plan-' + row.id,
          title: 'مقدم العقار · ' + row.title,
          amount: amount.toFixed(3),
          actualAmount: isPaid ? (paidOccurrence?.actualAmount || amount.toFixed(3)) : undefined,
          paidDate: paidOccurrence?.paidDate || (isPaid ? date : undefined),
          accountId: paidOccurrence?.accountId,
          date,
          plannerType: 'commitment' as const,
          plannerCategory: 'مقدم عقار',
          recurrence: 'once' as const,
          startDate: date,
          dueDay: Number(date.slice(-2)) || 1,
          status: isPaid ? 'paid' : 'expected',
          sourceDownPaymentId: row.scheduleId || row.id,
          details: 'مُدرج تلقائياً من مقدم جدول الأقساط'
        }];
      });
      const propertyChargeItems: RecordItem[] = getPropertyScheduleHeads(all.installments ?? [])
        .filter(row => Boolean(row.scheduleId))
        .flatMap(headRow => {
          const scheduleId = headRow.scheduleId || headRow.id;
          const hasExplicitMaintenanceRow = (all.installments ?? []).some(item =>
            (item.scheduleId || item.id) === scheduleId && item.rowType === 'maintenance'
          );
          const { share } = resolveInstallmentOwnerShare(headRow as unknown as FinanceRecord, wealthList);
          const charges = [
            { type: 'adminFees' as const, amount: headRow.adminFees, date: headRow.adminFeesDate || headRow.date, status: headRow.adminFeesStatus || 'paid', title: 'المصاريف الإدارية للعقار', category: 'مصاريف إدارية للعقار' },
            { type: 'insurance' as const, amount: headRow.insuranceFee, date: headRow.insuranceDate || headRow.date, status: headRow.insuranceStatus || 'upcoming', title: 'تأمين العقار', category: 'تأمين عقار' },
            { type: 'maintenanceDeposit' as const, amount: headRow.maintenanceDeposit, date: headRow.maintenanceDate || headRow.date, status: headRow.maintenanceDepositStatus || 'upcoming', title: 'وديعة الصيانة', category: 'وديعة صيانة' },
          ];
          return charges.flatMap(charge => {
            if (charge.type === 'maintenanceDeposit' && hasExplicitMaintenanceRow) return [];
            const rawAmt = parseFlexibleNumber(charge.amount || 0);
            if (rawAmt <= 0 || !charge.date || !isDueInPlanningMonthOrOverdue(charge.date, targetMonth)) return [];
            const chargeOccKey = 'charge:' + charge.type + ':' + targetMonth;
            const paidOccurrence = headRow.occurrences?.[chargeOccKey] ?? headRow.occurrences?.[targetMonth];
            const isPaid = charge.status === 'paid' || paidOccurrence?.status === 'paid';
            const isExactMonth = salaryMonthForDueDate(charge.date) === targetMonth;
            if (isPaid && !isExactMonth && paidOccurrence?.status !== 'paid') return [];
            const scaledChargeAmount = sumMoneyValues([rawAmt * share]).toFixed(3);
            return [{
              ...headRow,
              id: 'property-charge-plan-' + charge.type + '-' + scheduleId,
              title: charge.title + ' · ' + headRow.title,
              amount: scaledChargeAmount,
              date: charge.date,
              startDate: charge.date,
              dueDay: Number(charge.date.slice(-2)) || 1,
              plannerType: 'commitment' as const,
              plannerCategory: charge.category,
              recurrence: 'once' as const,
              sourcePropertyChargeId: scheduleId,
              sourcePropertyChargeType: charge.type,
              related: headRow.related || headRow.title,
              status: isPaid ? 'paid' : 'expected',
              actualAmount: isPaid ? (paidOccurrence?.actualAmount || scaledChargeAmount) : undefined,
              paidDate: paidOccurrence?.paidDate || (isPaid ? charge.date : undefined),
              accountId: paidOccurrence?.accountId,
              details: 'مُدرج تلقائياً من تفاصيل تكاليف العقار',
            }];
          });
        });
      // Warba has a flexible monthly repayment, not a pre-generated fixed installment schedule.
      // Forecast the monthly cap against the rolling balance, carrying forward any extra payment.
      let warbaItems: RecordItem[] = [];
      try {
        const cardRaw = localStorage.getItem(CREDIT_CARDS_KEY);
        const cardData = cardRaw ? JSON.parse(cardRaw) as { cards?: CreditCardAccount[]; moves?: CreditCardMove[] } : {};
        const warba = cardData.cards?.find(card => card.id === 'warba-credit');
        if (warba && warba.active !== false && warba.repaymentScheduleCreated === true) {
          const configuredMonthlyCap = Number(warba.monthlyCap);
          const monthlyCap = Number.isFinite(configuredMonthlyCap) && configuredMonthlyCap > 0 ? configuredMonthlyCap : 166.667;
          const moves = (cardData.moves ?? []).filter(move => move.cardId === 'warba-credit').sort((a,b) => a.date.localeCompare(b.date));
          const currentMonth = today().slice(0,7);
          const targetIsFuture = targetMonth >= currentMonth;
          const netBefore = (month: string) => moves.filter(move => move.date.slice(0,7) < month).reduce((sum,move) => sum + (move.kind === 'purchase' ? move.amount : -move.amount),0);
          const monthParts = (month: string) => {
            const monthMoves = moves.filter(move => move.date.slice(0,7) === month);
            return {
              purchases: monthMoves.filter(move => move.kind === 'purchase').reduce((sum,move)=>sum+move.amount,0),
              payments: monthMoves.filter(move => move.kind === 'payment').reduce((sum,move)=>sum+move.amount,0)
            };
          };
          let forecastPaidAhead = 0;
          if (targetIsFuture) {
            const [cy,cm] = currentMonth.split('-').map(Number);
            const [ty,tm] = targetMonth.split('-').map(Number);
            const span = Math.max(0, (ty-cy)*12 + tm-cm);
            for (let offset=0; offset<span; offset++) {
              const d = new Date(cy,cm-1+offset,1);
              const month = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
              const parts = monthParts(month);
              const opening = Math.max(0, netBefore(month) - forecastPaidAhead);
              const required = Math.min(Math.max(0, opening + parts.purchases), monthlyCap);
              forecastPaidAhead += Math.max(0, required - parts.payments);
            }
          }
          const parts = monthParts(targetMonth);
          const opening = Math.max(0, netBefore(targetMonth) - forecastPaidAhead);
          const required = Math.min(Math.max(0, opening + parts.purchases), monthlyCap);
          const dueDate = targetMonth + '-26';
          const common = {
            currency: 'KWD', date: dueDate, status: 'expected', related: 'credit-card-obligation:warba-credit:flexible',
            sourceCardId: 'warba-credit',
            category: 'سداد فيزا وربة', plannerType: 'commitment' as const, plannerCategory: 'سداد بطاقة ائتمانية',
            recurrence: 'once' as const, startDate: dueDate, dueDay: 26, priority: 'essential' as const
          };
          // Actual card payments already exist as linked money-ledger expenses. Only add
          // the unpaid forecast here, otherwise the same payment is deducted twice.
          warbaItems = [
            ...(required > parts.payments + 0.0005 ? [{ ...common, id: 'warba-card-expected-'+targetMonth, title: 'السداد المتوقع لفيزا وربة', amount: (required-parts.payments).toFixed(3), details: 'المتبقي من الحد المطلوب لهذا الشهر بعد خصم السداد الفعلي' }] : [])
          ];
        }
      } catch { /* Keep the salary projection available if card storage is unreadable. */ }
      return [...scheduled, ...downPayments, ...propertyChargeItems, ...warbaItems].map(convertSalaryItemToKwd);
    };
    const nextMonth = (month: string) => {
      const [year, monthNumber] = month.split('-').map(Number);
      const next = new Date(year, monthNumber, 1);
      return next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0');
    };
    const occursInMonth = (r: RecordItem, targetMonth = planningMonth) => {
      const start = r.startDate || r.date;
      const end = r.endDate || '9999-12-31';
      const isCommitment = r.plannerType === 'commitment';
      const dueMonth = isCommitment && Number(r.dueDay || 1) <= salaryDay ? nextMonth(targetMonth) : targetMonth;
      const dueMonthEnd = new Date(Number(dueMonth.slice(0, 4)), Number(dueMonth.slice(5, 7)), 0).getDate();
      const dueDate = dueMonth + '-' + String(Math.min(Number(r.dueDay || 1), dueMonthEnd)).padStart(2, '0');
      if (isManagedCardFeeRecord(r) || (r.recurrence === 'once' && isCardFeeRecord(r))) {
        return (r.date || start).slice(0, 7) === targetMonth;
      }
      if (r.recurrence === 'once') return isCommitment ? (r.status !== 'paid' && isDueInPlanningMonthOrOverdue(r.date || start, targetMonth)) || salaryMonthForDueDate(r.date || start) === targetMonth : (r.date || start).slice(0, 7) === targetMonth;
      if (dueDate < start || dueDate > end) return false;
      if (r.recurrence === 'yearly') return start.slice(5, 7) === dueMonth.slice(5, 7);
      return true;
    };
    const annualLeaveRanges = salaryLeaveEntries.filter(leave =>
      leave.type === 'annual' && isValidIsoDate(leave.startDate) && isValidIsoDate(leave.endDate) && leave.endDate >= leave.startDate
    );
    const officialHolidayRanges = salaryLeaveEntries.filter(leave =>
      leave.type === 'official' && isValidIsoDate(leave.startDate) && isValidIsoDate(leave.endDate) && leave.endDate >= leave.startDate
    );
    const isPaidWorkday = (isoDate: string) => new Date(isoDate + 'T12:00:00Z').getUTCDay() !== 5;
    const isOfficialHoliday = (isoDate: string) => officialHolidayRanges.some(item => isoDate >= item.startDate && isoDate <= item.endDate);
    const isAnnualLeaveWorkday = (isoDate: string) => isPaidWorkday(isoDate) && !isOfficialHoliday(isoDate);
    const countWorkdaysInRange = (startDate: string, endDate: string) => {
      let count = 0;
      for (let cursor = startDate; cursor <= endDate; cursor = addDaysToIsoDate(cursor, 1)) {
        if (isAnnualLeaveWorkday(cursor)) count++;
      }
      return count;
    };
    const countPaidWorkdaysInRange = (startDate: string, endDate: string) => {
      let count = 0;
      for (let cursor = startDate; cursor <= endDate; cursor = addDaysToIsoDate(cursor, 1)) {
        if (isPaidWorkday(cursor)) count++;
      }
      return count;
    };
    const officialPaidLeaveWorkdaysByMonth = (month: string) => {
      const [year, monthNumber] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      const monthStart = month + '-01';
      const monthEnd = month + '-' + String(lastDay).padStart(2, '0');
      const dates = new Set<string>();
      for (const holiday of officialHolidayRanges) {
        const start = holiday.startDate > monthStart ? holiday.startDate : monthStart;
        const end = holiday.endDate < monthEnd ? holiday.endDate : monthEnd;
        if (end < start) continue;
        for (let cursor = start; cursor <= end; cursor = addDaysToIsoDate(cursor, 1)) {
          if (isPaidWorkday(cursor) && annualLeaveRanges.some(leave => cursor >= leave.startDate && cursor <= leave.endDate)) dates.add(cursor);
        }
      }
      return dates.size;
    };
    const countAnnualLeaveEligibleWorkdaysInMonth = (month: string) => {
      const [year, monthNumber] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      let count = 0;
      for (let cursor = month + '-01'; cursor <= month + '-' + String(lastDay).padStart(2, '0'); cursor = addDaysToIsoDate(cursor, 1)) {
        if (isAnnualLeaveWorkday(cursor)) count++;
      }
      return count;
    };
    const annualLeaveWorkdaysByMonth = (month: string) => {
      const [year, monthNumber] = month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      const monthStart = month + '-01';
      const monthEnd = month + '-' + String(lastDay).padStart(2, '0');
      const dates = new Set<string>();
      for (const leave of annualLeaveRanges) {
        const start = leave.startDate > monthStart ? leave.startDate : monthStart;
        const end = leave.endDate < monthEnd ? leave.endDate : monthEnd;
        if (end < start) continue;
        for (let cursor = start; cursor <= end; cursor = addDaysToIsoDate(cursor, 1)) {
          if (isAnnualLeaveWorkday(cursor)) dates.add(cursor);
        }
      }
      return dates.size;
    };
    const previousCalendarMonth = (month: string) => {
      const [year, monthNumber] = month.split('-').map(Number);
      const date = new Date(year, monthNumber - 2, 1);
      return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
    };
    const resolveSalaryMonthItems = (targetMonth: string, currencyFilter?: string): RecordItem[] => {
      const manual = salaryItems
        .filter(row => !row.isDemo && (!currencyFilter || row.currency === currencyFilter || (currencyFilter === 'KWD' && row.currency === 'USD' && usdToKwd)) && occursInMonth(row, targetMonth))
        .map(row => {
          const occurrence = row.occurrences?.[targetMonth];
          const legacyLedger = (all.money ?? []).find(entry => entry.sourceSalaryId === row.id && !entry.sourceSalaryMonth && (entry.date || '').slice(0, 7) === targetMonth);
          const resolvedStatus = occurrence?.status
            ?? (legacyLedger ? (row.plannerType === 'income' ? 'received' : 'paid') : (row.recurrence === 'once' ? row.status : 'expected'));
          const isPosted = resolvedStatus === 'received' || resolvedStatus === 'paid' || resolvedStatus === 'partial';
          const occActualRaw = occurrence?.actualAmount;
          const occActual = occActualRaw !== undefined && occActualRaw !== null && String(occActualRaw).trim() !== ''
            ? (row.originalCurrency === 'EGP' && egpToKwd ? (parseFlexibleNumber(occActualRaw) * egpToKwd).toFixed(3) : String(occActualRaw))
            : undefined;
          const resolvedActual = occActual ?? legacyLedger?.amount ?? (isPosted ? (row.actualAmount && String(row.actualAmount).trim() !== '' ? row.actualAmount : row.amount) : undefined);
          let adjustedRow = {
            ...row,
            status: resolvedStatus,
            actualAmount: resolvedActual,
            paidDate: occurrence?.paidDate ?? legacyLedger?.date ?? (isPosted ? row.paidDate : undefined),
            accountId: occurrence?.accountId ?? legacyLedger?.accountId ?? (isPosted && row.recurrence === 'once' ? row.accountId : undefined),
          };
          if (row.id === 'eos-profile-monthly-income' && row.sourceSalaryId === 'eos-profile' && salaryTotalWage > 0) {
            const leaveWorkdays = annualLeaveWorkdaysByMonth(targetMonth);
            const officialLeaveWorkdays = officialPaidLeaveWorkdaysByMonth(targetMonth);
            const payableBasicDays = Math.max(0, 26 - leaveWorkdays - officialLeaveWorkdays);
            const payableBasic = salaryDailyLeaveRate * payableBasicDays;
            const payableAllowances = leaveWorkdays >= countAnnualLeaveEligibleWorkdaysInMonth(targetMonth) ? 0 : salaryFixedAllowances;
            adjustedRow = { ...adjustedRow, amount: sumMoneyValues([payableBasic, payableAllowances]).toFixed(3) };
          }
          if (row.currency === 'USD' && usdToKwd) {
            const lockedKwd = occurrence?.lockedKwdAmount;
            const convertedAmount = lockedKwd || (parseFlexibleNumber(row.amount || 0) * usdToKwd).toFixed(3);
            const convertedActual = isPosted
              ? (lockedKwd || (parseFlexibleNumber(resolvedActual ?? row.amount ?? 0) * usdToKwd).toFixed(3))
              : undefined;
            return { ...adjustedRow, amount: convertedAmount, actualAmount: convertedActual, currency: 'KWD', originalCurrency: 'USD', originalAmount: row.amount, originalActualAmount: resolvedActual };
          }
          return adjustedRow;
        });
      const advanceItems: RecordItem[] = [];
      if (!currencyFilter || currencyFilter === 'KWD') {
        for (const leave of annualLeaveRanges) {
          const advanceMonth = previousCalendarMonth(leave.startDate.slice(0, 7));
          if (advanceMonth !== targetMonth) continue;
          const leaveDays = countWorkdaysInRange(leave.startDate, leave.endDate);
          const paidLeaveDays = countPaidWorkdaysInRange(leave.startDate, leave.endDate);
          const leavePay = salaryDailyLeaveRate * paidLeaveDays;
          const salaryDate = advanceMonth + '-' + String(Math.min(salaryDay, new Date(Number(advanceMonth.slice(0, 4)), Number(advanceMonth.slice(5, 7)), 0).getDate())).padStart(2, '0');
          if (leavePay > 0) {
            advanceItems.push({
              id: 'eos-profile-annual-leave-pay-' + leave.id, title: 'مستحق الإجازة السنوية مقدمًا (' + leaveDays + ' يوم عمل)',
              amount: leavePay.toFixed(3), currency: 'KWD', date: salaryDate, startDate: salaryDate, status: 'expected',
              details: 'صرف مقدم؛ المستحق يشمل العطلات الرسمية المدفوعة، بينما لا تخصم من رصيد الإجازة السنوية',
              related: 'employment-profile-leave-' + leave.id, plannerType: 'income', plannerCategory: 'مستحق إجازة سنوية',
              recurrence: 'once', dueDay: Number(salaryDate.slice(-2)), priority: 'essential', sourceSalaryId: 'eos-profile',
            });
          }
          // A full month of leave receives its fixed allowance in advance with the preceding month's salary.
          const leaveMonth = leave.startDate.slice(0, 7);
          const leaveMonthAnnualWorkdays = countAnnualLeaveEligibleWorkdaysInMonth(leaveMonth);
          if (annualLeaveWorkdaysByMonth(leaveMonth) >= leaveMonthAnnualWorkdays && salaryFixedAllowances > 0) {
            advanceItems.push({
              id: 'eos-profile-leave-month-allowance-' + leaveMonth, title: 'بدل شهر ' + String(Number(leaveMonth.slice(5, 7))),
              amount: salaryFixedAllowances.toFixed(3), currency: 'KWD', date: salaryDate, startDate: salaryDate, status: 'expected',
              details: 'بدل الشهر الذي تغطي الإجازة جميع أيام عمله، ويُصرف مقدمًا',
              related: 'employment-profile-leave-allowance-' + leaveMonth, plannerType: 'income', plannerCategory: 'بدلات',
              recurrence: 'once', dueDay: Number(salaryDate.slice(-2)), priority: 'essential', sourceSalaryId: 'eos-profile',
            });
          }
        }
      }
      const scheduled = getInstallmentSalaryItems(targetMonth).filter(row => !currencyFilter || row.currency === currencyFilter);
      return [...manual, ...advanceItems, ...scheduled];
    };
    const monthItems = resolveSalaryMonthItems(planningMonth);
    const projectionMonths = Array.from({ length: 12 }, (_, index) => {
      const [year, month] = today().slice(0, 7).split('-').map(Number);
      const date = new Date(year, month - 1 + index, 1);
      return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
    });
    const projectionCurrencies = ['KWD'];
    const projectionItemsByMonth = projectionMonths.map(month => resolveSalaryMonthItems(month, 'KWD'));
    const occurrenceKeyForItem = (item: RecordItem, month: string) => {
      if (item.sourceDownPaymentId) return 'dp:' + month;
      if (item.sourcePropertyChargeId && item.sourcePropertyChargeType) return 'charge:' + item.sourcePropertyChargeType + ':' + month;
      return month;
    };
    const sourceIdForItem = (item: RecordItem) =>
      item.sourceInstallmentId || item.sourceDownPaymentId || item.sourcePropertyChargeId || item.id;
    const toStorageAmount = (item: RecordItem, displayAmountKwd: number) => {
      if (item.originalCurrency === 'EGP' && egpToKwd) return (displayAmountKwd / egpToKwd).toFixed(3);
      if (item.originalCurrency === 'USD' && usdToKwd) return (displayAmountKwd / usdToKwd).toFixed(2);
      return displayAmountKwd.toFixed(3);
    };
    const toggleProjectionStatus = (month: string, candidates: RecordItem[], targetType: 'income' | 'commitment') => {
      const eligible = candidates.filter(item =>
        targetType === 'income'
          ? item.plannerType === 'income'
          : item.plannerType === 'commitment' && item.kind !== 'expense'
      );
      if (!eligible.length) return;
      const doneStatus = targetType === 'income' ? 'received' : 'paid';
      const markDone = !eligible.every(item => item.status === doneStatus);

      if (!markDone) {
        setAll(prev => {
          let working: WorkspacePaymentSlice = {
            money: (prev.money ?? []) as unknown as FinanceRecord[],
            commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
            installments: (prev.installments ?? []) as unknown as FinanceRecord[],
            salary: (prev.salary ?? []) as unknown as FinanceRecord[],
            wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
          };
          const allRemovedIds = new Set<string>();
          for (const item of eligible) {
            const res = reverseSalaryPlannerPayment(working, {
              sourceRecord: item as unknown as FinanceRecord,
              month,
              salaryDay,
            });
            working = res.nextWorkspace;
            res.removedMoneyIds.forEach(id => allRemovedIds.add(id));
            // Also clean any legacy dp:/charge: occurrence keys on schedule head
            const occKey = occurrenceKeyForItem(item, month);
            if (occKey !== month) {
              const sid = sourceIdForItem(item);
              working = {
                ...working,
                installments: working.installments.map(row => {
                  if (row.id !== sid && row.scheduleId !== sid) return row;
                  const nextOcc = { ...(row.occurrences ?? {}) };
                  delete nextOcc[occKey];
                  delete nextOcc[month];
                  return { ...row, occurrences: nextOcc };
                }),
              };
            }
          }
          if (allRemovedIds.size) recordDeletedIds([...allRemovedIds]);
          return {
            ...prev,
            salary: working.salary as unknown as RecordItem[],
            commitments: working.commitments as unknown as RecordItem[],
            installments: working.installments as unknown as RecordItem[],
            wealth: working.wealth as unknown as RecordItem[],
            money: working.money as unknown as RecordItem[],
          };
        });
        setNotice(
          text(
            c(
              'تم إلغاء الحالة وحذف الحركة البنكية المرتبطة وتحديث كافة الجداول.',
              'Status reverted, linked bank entry removed, and all tables synced.',
            ),
          ),
        );
        return;
      }

      // Opening payment confirmation modal ("مدفوع منين؟") — with automatic Egypt bank transfer mode for Egypt rows
      let linkedEgyptIds: string[] = [];
      try {
        const rawEgypt = localStorage.getItem('aamaly-egypt-transfer-v1');
        if (rawEgypt) {
          const parsedEgypt = JSON.parse(rawEgypt) as { linkedSalaryIds?: string[] };
          if (Array.isArray(parsedEgypt.linkedSalaryIds)) linkedEgyptIds = parsedEgypt.linkedSalaryIds;
        }
      } catch {
        linkedEgyptIds = [];
      }
      const isEgyptTransfer =
        targetType === 'commitment' && isSalaryEgyptTransferRow(eligible, linkedEgyptIds);
      const totalPlanned = sumMoneyValues(eligible.map(item => effectiveRowAmount(item)));
      const rowCurrency = eligible[0]?.currency || 'KWD';
      const defaultFromAccount = pickDefaultBankAccount(bankAccountOptions, {
        preferredAccountId: eligible[0]?.accountId,
        preferredCurrency: rowCurrency,
        preferredCountry: rowCurrency.toUpperCase() === 'EGP' ? 'EG' : 'KW',
      });
      const defaultToAccount = isEgyptTransfer
        ? pickDefaultBankAccount(bankAccountOptions, {
            preferredCurrency: 'EGP',
            preferredCountry: 'EG',
            excludeAccountId: defaultFromAccount?.id,
          })
        : null;
      const initialMode: 'income' | 'expense' | 'transfer' =
        targetType === 'income' ? 'income' : isEgyptTransfer ? 'transfer' : 'expense';
      const fromCur = (defaultFromAccount?.currency || rowCurrency).toUpperCase();
      const toCur = (defaultToAccount?.currency || '').toUpperCase();
      const autoConverted =
        initialMode === 'transfer' && defaultFromAccount && defaultToAccount && fromCur !== toCur && egpToKwd && egpToKwd > 0
          ? fromCur === 'KWD' && toCur === 'EGP'
            ? String(Math.round(totalPlanned / egpToKwd))
            : fromCur === 'EGP' && toCur === 'KWD'
              ? (totalPlanned * egpToKwd).toFixed(3)
              : ''
          : '';

      setSalaryPaymentTarget({
        month,
        candidates: eligible,
        targetType,
        title: eligible[0]?.title || text(c('بند الراتب', 'Salary item')),
        category: eligible[0]?.plannerCategory || eligible[0]?.category || (targetType === 'income' ? 'راتب' : 'التزامات'),
        currency: rowCurrency,
        isEgyptTransfer,
        mode: initialMode,
        amount: totalPlanned > 0 ? totalPlanned.toFixed(rowCurrency === 'EGP' ? 0 : 3) : '0',
        date: today(),
        fromAccountId: defaultFromAccount?.id ?? '',
        toAccountId: defaultToAccount?.id ?? '',
        convertedAmount: autoConverted,
      });
    };

    const confirmSalaryPayment = (event: FormEvent) => {
      event.preventDefault();
      if (!salaryPaymentTarget) return;
      const { month, candidates: eligible, targetType, mode, date } = salaryPaymentTarget;
      const parsedAmount = parseFlexibleNumber(salaryPaymentTarget.amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        setNotice(text(c('أدخل مبلغاً صحيحاً أكبر من صفر.', 'Enter a valid amount greater than zero.')));
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        setNotice(text(c('أدخل تاريخ العملية الفعلي.', 'Enter the actual transaction date.')));
        return;
      }

      const fromAccount = salaryPaymentTarget.fromAccountId
        ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.fromAccountId)
        : undefined;
      const toAccount =
        mode === 'transfer' && salaryPaymentTarget.toAccountId
          ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.toAccountId)
          : undefined;

      if (mode === 'transfer' && fromAccount) {
        if (!toAccount) {
          setNotice(
            text(
              c(
                'اختر البنك المستلم في مصر لإتمام حركة التحويل، أو بدّل النوع إلى «مصروف مباشر».',
                'Select the receiving Egypt bank account for the transfer, or switch mode to Direct expense.',
              ),
            ),
          );
          return;
        }
        if (toAccount.id === fromAccount.id) {
          setNotice(
            text(
              c(
                'حساب التحويل منه يجب أن يختلف عن الحساب المحول إليه.',
                'Source and destination accounts must be different.',
              ),
            ),
          );
          return;
        }
      }

      const isCrossCurrencyTransfer = Boolean(
        mode === 'transfer' &&
          fromAccount &&
          toAccount &&
          fromAccount.currency.toUpperCase() !== toAccount.currency.toUpperCase(),
      );
      const parsedConverted = parseFlexibleNumber(salaryPaymentTarget.convertedAmount);
      if (isCrossCurrencyTransfer && (!Number.isFinite(parsedConverted) || parsedConverted <= 0)) {
        setNotice(
          text(
            c(
              `أدخل المبلغ المستلم بعملة الحساب المحوَّل إليه (${toAccount?.currency || 'EGP'}).`,
              `Enter the received amount in the destination currency (${toAccount?.currency || 'EGP'}).`,
            ),
          ),
        );
        return;
      }

      const enteredCur = (fromAccount?.currency || salaryPaymentTarget.currency || 'KWD').toUpperCase();
      const amountInKwd =
        enteredCur === 'KWD'
          ? parsedAmount
          : enteredCur === 'EGP' && egpToKwd && egpToKwd > 0
            ? Number((parsedAmount * egpToKwd).toFixed(3))
            : parsedAmount;
      const totalPlanned = sumMoneyValues(eligible.map(item => effectiveRowAmount(item)));
      const useSingleTransferEntry = mode === 'transfer' && Boolean(fromAccount && toAccount);

      setAll(prev => {
        let working: WorkspacePaymentSlice = {
          money: (prev.money ?? []) as unknown as FinanceRecord[],
          commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
          installments: (prev.installments ?? []) as unknown as FinanceRecord[],
          salary: (prev.salary ?? []) as unknown as FinanceRecord[],
          wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
        };
        const existingSalaryIds = new Set(working.salary.map(row => row.id));
        const eosAnchors = eligible
          .filter(item => item.sourceSalaryId === 'eos-profile' && !existingSalaryIds.has(item.id))
          .map(item => item as unknown as FinanceRecord);
        if (eosAnchors.length) {
          working = { ...working, salary: [...working.salary, ...eosAnchors] };
        }
        const allRemovedIds = new Set<string>();

        eligible.forEach((item, idx) => {
          const itemPlanned = effectiveRowAmount(item);
          const allocatedKwd =
            eligible.length === 1
              ? amountInKwd
              : idx === eligible.length - 1
                ? Math.max(
                    0,
                    amountInKwd -
                      eligible
                        .slice(0, -1)
                        .reduce(
                          (s, other) =>
                            s +
                            (totalPlanned > 0
                              ? Number(((effectiveRowAmount(other) / totalPlanned) * amountInKwd).toFixed(3))
                              : 0),
                          0,
                        ),
                  )
                : totalPlanned > 0
                  ? Number(((itemPlanned / totalPlanned) * amountInKwd).toFixed(3))
                  : 0;
          const allocatedInEnteredCur =
            eligible.length === 1
              ? parsedAmount
              : totalPlanned > 0
                ? Number(((itemPlanned / totalPlanned) * parsedAmount).toFixed(enteredCur === 'EGP' ? 0 : 3))
                : 0;
          const instCurAmount = parseFlexibleNumber(toStorageAmount(item, allocatedKwd));
          const attachBankToThisItem = !useSingleTransferEntry || idx === 0;
          const res = applySalaryPlannerPayment(working, {
            sourceRecord: item as unknown as FinanceRecord,
            month,
            actualAmount: useSingleTransferEntry && idx === 0 ? parsedAmount : allocatedInEnteredCur,
            installmentCurrencyAmount: instCurAmount > 0 ? instCurAmount : allocatedInEnteredCur,
            date,
            fromAccount: attachBankToThisItem ? (fromAccount ?? null) : null,
            toAccount: attachBankToThisItem && mode === 'transfer' ? (toAccount ?? null) : null,
            convertedAmount: attachBankToThisItem && isCrossCurrencyTransfer ? parsedConverted : null,
            isTransfer: attachBankToThisItem && mode === 'transfer',
            salaryDay,
            rtl,
          });
          working = res.nextWorkspace;
          res.removedMoneyIds.forEach(id => allRemovedIds.add(id));

          // Preserve USD FX lock metadata & dp:/charge: occurrence keys when applicable
          const occKey = occurrenceKeyForItem(item, month);
          if (item.originalCurrency === 'USD' && usdToKwd) {
            const patchUsd = (rows: FinanceRecord[]) => rows.map(row => {
              if (row.id !== item.id) return row;
              const prevOcc = row.occurrences?.[month];
              if (!prevOcc) return row;
              return {
                ...row,
                occurrences: {
                  ...(row.occurrences ?? {}),
                  [month]: { ...prevOcc, lockedKwdAmount: allocatedKwd.toFixed(3), lockedFxRate: usdToKwd },
                },
              };
            });
            working = { ...working, salary: patchUsd(working.salary), commitments: patchUsd(working.commitments) };
          }
          if (occKey !== month) {
            const sid = sourceIdForItem(item);
            working = {
              ...working,
              installments: working.installments.map(row => {
                if (row.id !== sid && row.scheduleId !== sid) return row;
                return {
                  ...row,
                  occurrences: {
                    ...(row.occurrences ?? {}),
                    [occKey]: {
                      status: targetType === 'income' ? 'received' : 'paid',
                      actualAmount: toStorageAmount(item, allocatedKwd),
                      paidDate: date,
                      ...(fromAccount?.id ? { accountId: fromAccount.id } : {}),
                      ...(res.ledgerEntryId ? { ledgerEntryId: res.ledgerEntryId } : {}),
                    },
                  },
                };
              }),
            };
          }
        });

        if (allRemovedIds.size) recordDeletedIds([...allRemovedIds]);
        return {
          ...prev,
          salary: working.salary as unknown as RecordItem[],
          commitments: working.commitments as unknown as RecordItem[],
          installments: working.installments as unknown as RecordItem[],
          wealth: working.wealth as unknown as RecordItem[],
          money: working.money as unknown as RecordItem[],
        };
      });

      setSalaryPaymentTarget(null);
      if (fromAccount && (mode !== 'transfer' || Boolean(toAccount))) {
        if (mode === 'transfer' && toAccount) {
          setNotice(
            text(
              c(
                `تم تسجيل التحويل من «${fromAccount.title}» إلى «${toAccount.title}» وتحديث رصيد البنكين بنجاح.`,
                `Transfer posted from "${fromAccount.title}" to "${toAccount.title}" and both bank balances updated.`,
              ),
            ),
          );
        } else if (mode === 'income') {
          setNotice(
            text(
              c(
                `تم تسجيل الاستلام وتثبيت حركة الإيراد داخل «${fromAccount.title}».`,
                `Receipt confirmed and income posted inside "${fromAccount.title}".`,
              ),
            ),
          );
        } else {
          setNotice(
            text(
              c(
                `تم تسجيل السداد وتثبيت حركة المصروف داخل «${fromAccount.title}» ومزامنة الجداول المرتبطة.`,
                `Payment confirmed, expense posted inside "${fromAccount.title}", and linked tables synced.`,
              ),
            ),
          );
        }
      } else {
        setNotice(
          text(
            c(
              'تم تحديث حالة البند ومزامنة الجداول المرتبطة.',
              'Item status updated and linked tables synced.',
            ),
          ),
        );
      }
    };
    const saveHouseholdVarianceActualAmount = (month: string, rawInput: string) => {
      const parsed = parseFlexibleNumber(rawInput);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setNotice(text(c('أدخل مبلغ مصروفات بيت صحيحاً (صفر أو أكثر).','Enter a valid household expense amount (zero or greater).')));
        return;
      }
      setHouseholdActualOverrides(prev => ({ ...prev, [month]: Number(parsed.toFixed(3)) }));
      setEditingVarianceKey(null);
      setVarianceActualDraft('');
      setNotice(text(c('تم حفظ التعديل اليدوي لمصاريف البيت لهذا الشهر.','Manual household expense override saved for this month.')));
    };
    const saveVarianceActualAmount = (month: string, candidates: RecordItem[], targetType: 'income' | 'commitment', rawInput: string) => {
      const parsed = parseFlexibleNumber(rawInput);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setNotice(text(c('أدخل مبلغاً فعلياً صحيحاً (صفر أو أكثر).','Enter a valid actual amount (zero or greater).')));
        return;
      }
      const eligible = candidates.filter(item =>
        targetType === 'income'
          ? item.plannerType === 'income'
          : item.plannerType === 'commitment' && item.kind !== 'expense'
      );
      if (!eligible.length) return;
      const totalPlanned = sumMoneyValues(eligible.map(item => item.amount || 0));
      setAll(prev => {
        let working: WorkspacePaymentSlice = {
          money: (prev.money ?? []) as unknown as FinanceRecord[],
          commitments: (prev.commitments ?? []) as unknown as FinanceRecord[],
          installments: (prev.installments ?? []) as unknown as FinanceRecord[],
          salary: (prev.salary ?? []) as unknown as FinanceRecord[],
          wealth: (prev.wealth ?? []) as unknown as FinanceRecord[],
        };
        const allRemovedIds = new Set<string>();
        eligible.forEach((item, idx) => {
          if (parsed <= 0.0005) {
            const res = reverseSalaryPlannerPayment(working, {
              sourceRecord: item as unknown as FinanceRecord,
              month,
              salaryDay,
            });
            working = res.nextWorkspace;
            res.removedMoneyIds.forEach(id => allRemovedIds.add(id));
            return;
          }
          const itemPlanned = parseFlexibleNumber(item.amount || 0);
          const allocatedKwd = eligible.length === 1
            ? parsed
            : idx === eligible.length - 1
              ? Math.max(0, parsed - eligible.slice(0, -1).reduce((s, other) => s + (totalPlanned > 0 ? Number(((parseFlexibleNumber(other.amount || 0) / totalPlanned) * parsed).toFixed(3)) : 0), 0))
              : (totalPlanned > 0 ? Number(((itemPlanned / totalPlanned) * parsed).toFixed(3)) : 0);
          const existingAccount = item.accountId
            ? bankAccountOptions.find(acc => acc.id === item.accountId) ?? null
            : null;
          const storageAmt = parseFlexibleNumber(toStorageAmount(item, allocatedKwd));
          const res = applySalaryPlannerPayment(working, {
            sourceRecord: item as unknown as FinanceRecord,
            month,
            actualAmount: allocatedKwd,
            installmentCurrencyAmount: storageAmt > 0 ? storageAmt : allocatedKwd,
            date: item.paidDate || today(),
            fromAccount: existingAccount,
            salaryDay,
            rtl,
          });
          working = res.nextWorkspace;
          res.removedMoneyIds.forEach(id => allRemovedIds.add(id));
        });
        if (allRemovedIds.size) recordDeletedIds([...allRemovedIds]);
        return {
          ...prev,
          salary: working.salary as unknown as RecordItem[],
          commitments: working.commitments as unknown as RecordItem[],
          installments: working.installments as unknown as RecordItem[],
          wealth: working.wealth as unknown as RecordItem[],
          money: working.money as unknown as RecordItem[],
        };
      });
      setEditingVarianceKey(null);
      setVarianceActualDraft('');
      setNotice('');
    };
    const salaryDetailKey = (item: RecordItem) => {
      const normalize = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const cardPlan = String(item.related || '').match(/^credit-card-obligation:([^:]+):((?:kfh-card-plan:[^:]+)|(?:card-repayment-plan:[^:]+:[^:]+))/);
      if (cardPlan) return ['credit-card-plan', cardPlan[1], cardPlan[2], item.currency, item.plannerType || 'commitment'].join('|');
      if (item.scheduleId && !item.sourceDownPaymentId) return ['installment-schedule', item.scheduleId, item.currency, item.plannerType || 'commitment'].join('|');
      const title = normalize(item.title)
        .replace(/^أصل قسط فيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
        .replace(/^فائدة بنكية لفيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
        .replace(/^بيت التمويل\s*-\s*(?:أصل|رسوم)\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل');
      return [title, item.currency, item.plannerType || 'commitment'].join('|');
    };
    const deleteManualIncome = (detailKey: string) => {
      const ids = new Set(salaryItems
        .filter(item => item.plannerType === 'income' && item.sourceSalaryId !== 'eos-profile' && salaryDetailKey(item) === detailKey)
        .map(item => item.id));
      if (!ids.size) return;
      if (!window.confirm(text(c('هل تريد حذف بند الدخل المحدد نهائياً من خطة الراتب؟','Delete this income item permanently from the salary plan?')))) return;
      setAll(prev => ({
        ...prev,
        salary: (prev.salary || []).filter(item => !ids.has(item.id)),
        money: (prev.money || []).filter(item => !item.sourceSalaryId || !ids.has(item.sourceSalaryId)),
      }));
      setNotice(text(c('تم حذف بند الدخل. الراتب والبدلات والإجازات التلقائية من موديول نهاية الخدمة ستظل موجودة.','Income item deleted. Automatic salary, allowances, and leave items from End of Service remain.')));
    };
    const cardNamesById: Record<string, string> = {};
    try {
      const cardRaw = localStorage.getItem(CREDIT_CARDS_KEY);
      const cardData = cardRaw ? JSON.parse(cardRaw) as { cards?: CreditCardAccount[] } : {};
      for (const card of cardData.cards ?? []) cardNamesById[card.id] = card.bank?.trim() || card.id;
    } catch { /* Keep the saved obligation title as a fallback. */ }
    const projectionDetailGroups = [...new Map(projectionItemsByMonth.flat().map(item => {
      const key = salaryDetailKey(item);
      const cardPlanMatch = String(item.related || '').match(/^credit-card-obligation:([^:]+):card-repayment-plan:/);
      const isCardRepaymentPlan = Boolean(cardPlanMatch);
      const isInstallmentSchedule = Boolean(item.scheduleId && !item.sourceDownPaymentId && !isCardRepaymentPlan);
      const scheduleHead = isInstallmentSchedule ? (all.installments ?? []).find(row => row.scheduleId === item.scheduleId) : undefined;
      const linkedAsset = scheduleHead?.assetId ? (all.wealth ?? []).find(asset => asset.id === scheduleHead.assetId) : undefined;
      const rawScheduleTitle = (
        (scheduleHead?.scheduleType === 'property' ? linkedAsset?.title : '') ||
        scheduleHead?.related ||
        scheduleHead?.title ||
        item.related ||
        item.title
      )
        .replace(/^(?:القسط|قسط)\s+\d+\s*[–\-·:]\s*/i, '')
        .replace(/^القسط\s+[^–-]+[–-]\s*/i, '')
        .replace(/\s*[–\-·]\s*\d+\s*م²?\s*$/i, '')
        .trim();
      const legacyKfhCardPlan = String(item.related || '').match(/^credit-card-obligation:([^:]+):(kfh-card-plan:[^:]+)/);
      const cardName = cardPlanMatch ? (cardNamesById[cardPlanMatch[1]] || item.title.trim()
        .replace(/^أصل قسط فيزا\s*/,'')
        .replace(/^فوائد\/رسوم خطة فيزا\s*/,'').trim()) : '';
      const title = isInstallmentSchedule
        ? (/^(قسط|أقساط|جمعية|مقدم|وديعة|installment|association)/i.test(rawScheduleTitle)
          ? rawScheduleTitle
          : scheduleHead?.scheduleType === 'association'
            ? text(c('جمعية ', 'Association: ')) + rawScheduleTitle
            : text(c('قسط ', 'Installment: ')) + rawScheduleTitle)
        : isCardRepaymentPlan
          ? text(c('سداد فيزا ', 'Card repayment: ')) + cardName
          : legacyKfhCardPlan
            ? text(c('سداد فيزا بيت التمويل','KFH card repayment'))
            : item.title.trim()
            .replace(/^أصل قسط فيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
            .replace(/^فائدة بنكية لفيزا بيت التمويل\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل')
            .replace(/^بيت التمويل\s*-\s*(?:أصل|رسوم)\s+\d+\/\d+$/, 'سداد فيزا بيت التمويل');
      const plannerType = item.plannerType === 'income' ? 'income' as const : 'commitment' as const;
      return [key, { key, title, plannerType, category: item.plannerCategory || (plannerType === 'income' ? text(c('دخل','Income')) : text(c('التزام','Commitment'))), currency: item.currency, isEmploymentPayroll: item.sourceSalaryId === 'eos-profile' }] as const;
    })).values()];
    const reconciliationProblems = accountReconciliation.filter(item => Math.abs(item.difference) > 0.001);
    const unlinkedCurrencyCount = Object.keys(unlinkedMoneyTotals).length;
    const effectiveRowAmount = (row: RecordItem) => {
      if (row.status === 'received' || row.status === 'paid') {
        if (row.actualAmount !== undefined && row.actualAmount !== null && String(row.actualAmount).trim() !== '') {
          return parseFlexibleNumber(row.actualAmount);
        }
      }
      return parseFlexibleNumber(row.amount || 0);
    };
    const projectionRows = projectionCurrencies.map(currency => {
      const projectedMonthSet = new Set(projectionMonths);
      const linkedPostedSalaryMoves = (all.money ?? []).filter(move =>
        !move.isDemo &&
        move.sourceSalaryId &&
        move.status !== 'pending' &&
        move.currency === currency &&
        (projectedMonthSet.has(move.sourceSalaryMonth || '') ||
          (!move.sourceSalaryMonth && projectedMonthSet.has((move.date || '').slice(0, 7))))
      );
      // The live bank balance already includes posted salary-plan movements. Reverse
      // those movements from the starting figure so they remain visible in their
      // own income/commitment rows instead of being absorbed into "opening balance".
      const postedSalaryDelta = linkedPostedSalaryMoves.reduce((sum, move) => {
        const amount = parseFlexibleNumber(move.amount || 0);
        return sum + (move.kind === 'income' ? amount : move.kind === 'expense' ? -amount : 0);
      }, 0);
      let opening = (all.money ?? [])
        .filter(account => !account.isDemo && (account.kind === 'bank' || account.kind === 'cash') && account.currency === currency)
        .reduce((sum, account) => sum + (availableBalances[account.id] ?? 0), 0) - postedSalaryDelta;
      const months = projectionMonths.map((month, idx) => {
        const items = currency === 'KWD' ? projectionItemsByMonth[idx] : resolveSalaryMonthItems(month, currency);
        const income = items.filter(row => row.plannerType === 'income').reduce((sum, row) => sum + effectiveRowAmount(row), 0);
        const expenses = items.filter(row => row.plannerType === 'commitment').reduce((sum, row) => sum + effectiveRowAmount(row), 0);
        const closing = opening + income - expenses;
        const result = { month, opening, income, expenses, closing };
        opening = closing;
        return result;
      });
      return { currency, months };
    });
    const commitmentSortRank = (label: string, category: string) => {
      const hay = `${label} ${category}`.toLocaleLowerCase();
      if (/تحويل|transfer/.test(hay)) return 99;
      if (/إيجار|ايجار|rent/.test(hay)) return 10;
      if (/جمعي|association/.test(hay)) return 20;
      if (/سيار|مركب|car|vehicle/.test(hay)) return 30;
      if (/شقة|شقه|عقار|فيلا|قسط|مقدم|وديعة|property|installment/.test(hay)) return 40;
      if (/مصاريف|البيت|سكن|أسرة|اسرة|غذاء|مرافق|household|living/.test(hay)) return 50;
      return 60;
    };
    const projectionTableLines = projectionRows.flatMap(row => {
      const buildDetailLines = (targetType: 'income' | 'commitment') => {
        const eligibleGroups = projectionDetailGroups
          .filter(group => group.currency === row.currency && group.plannerType === targetType && !(targetType === 'income' && group.isEmploymentPayroll));
        const ordinaryLines = eligibleGroups.map(group => ({
          key: 'detail-' + group.key,
          label: group.title,
          detail: group.category,
          kind: targetType === 'income' ? 'income-item' as const : 'expense-item' as const,
          values: row.months.map((_, index) => {
            const matching = projectionItemsByMonth[index].filter(candidate => salaryDetailKey(candidate) === group.key);
            if (!matching.length) return null;
            const total = matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0);
            return Math.abs(total) < 0.0005 ? null : total;
          })
        }))
        .filter(line => line.values.some(val => val !== null && Math.abs(val) >= 0.0005))
        .sort((a, b) => targetType === 'commitment'
          ? (commitmentSortRank(a.label, a.detail) - commitmentSortRank(b.label, b.detail)) || a.label.localeCompare(b.label, 'ar')
          : a.label.localeCompare(b.label, 'ar'));
        if (targetType !== 'income' || !projectionDetailGroups.some(group => group.currency === row.currency && group.isEmploymentPayroll)) return ordinaryLines;
        const payrollLine = {
          key: 'detail-eos-profile-payroll',
          label: text(c('الرواتب','Payroll')),
          detail: text(c('الراتب والبدلات ومستحق الإجازة','Salary, allowances and annual leave pay')),
          kind: 'income-item' as const,
          values: row.months.map((_, index) => {
            const matching = projectionItemsByMonth[index].filter(candidate =>
              candidate.currency === row.currency && candidate.plannerType === 'income' && candidate.sourceSalaryId === 'eos-profile'
            );
            if (!matching.length) return null;
            const total = matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0);
            return Math.abs(total) < 0.0005 ? null : total;
          }),
        };
        return [...ordinaryLines, ...(payrollLine.values.some(value => value !== null) ? [payrollLine] : [])];
      };
      const incomeDetailLines = buildDetailLines('income');
      const commitmentDetailLines = buildDetailLines('commitment');
      return [
        { key: 'opening-' + row.currency, label: text(c('الرصيد الافتتاحي','Opening balance')), detail: '', kind: 'opening' as const, values: row.months.map(item => item.opening) },
        ...incomeDetailLines,
        { key: 'income-' + row.currency, label: text(c('إجمالي الدخل','Total income')), detail: '', kind: 'income-total' as const, values: row.months.map(item => item.opening + item.income) },
        ...commitmentDetailLines,
        { key: 'expenses-' + row.currency, label: text(c('إجمالي الالتزامات','Total commitments')), detail: '', kind: 'expense-total' as const, values: row.months.map(item => item.expenses) },
        { key: 'closing-' + row.currency, label: text(c('صافي المتبقي','Net remaining')), detail: '', kind: 'net-total' as const, values: row.months.map(item => item.closing) }
      ].map(line => ({ ...line, currency: row.currency }));
    });
    const orderedProjectionTableLines = (() => {
      const rank = new Map(salaryLineOrder.map((key, index) => [key, index]));
      const currencyOrder = new Map(projectionRows.map((row, index) => [row.currency, index]));
      const priority = (line: typeof projectionTableLines[number]) => {
        switch (line.kind) {
          case 'opening': return 0;
          case 'income-item': return 1;
          case 'income-total': return 2;
          case 'expense-item': return 3;
          case 'expense-total': return 4;
          case 'net-total': return 5;
        }
      };
      return projectionTableLines.slice().sort((a, b) => {
        const ca = currencyOrder.get(a.currency) ?? 0;
        const cb = currencyOrder.get(b.currency) ?? 0;
        if (ca !== cb) return ca - cb;
        const pa = priority(a), pb = priority(b);
        if (pa !== pb) return pa - pb;
        if (pa !== 1 && pa !== 3) return 0;
        const ai = rank.get(a.key), bi = rank.get(b.key);
        if (ai === undefined && bi === undefined) return 0;
        if (ai === undefined) return 1;
        if (bi === undefined) return -1;
        return ai - bi;
      });
    })();
    const currencies = [...new Set(monthItems.map(r=>r.currency))];
    const openingBalanceForMonth = (cur: string) => {
      const projected = projectionRows.find(row => row.currency === cur)?.months.find(m => m.month === planningMonth);
      if (projected) return projected.opening;
      return sumMoneyValues(
        (all.money ?? [])
          .filter(account => !account.isDemo && (account.kind === 'bank' || account.kind === 'cash') && account.currency === cur)
          .map(account => availableBalances[account.id] ?? 0)
      );
    };
    const salaryKpisFor = (cur: string) =>
      computeSalaryMonthKpis(openingBalanceForMonth(cur), monthItems as unknown as FinanceRecord[], cur);
    const cardIdsInMonthPlan = new Set(monthItems.map(item => item.sourceCardId).filter(Boolean));
    const unplannedLedgerExpenses: RecordItem[] = (all.money ?? [])
      .filter(row =>
        !row.isDemo &&
        row.kind === 'expense' &&
        row.status !== 'pending' &&
        !row.sourceSalaryId &&
        !row.sourceInstallmentId &&
        !row.sourceDownPaymentId &&
        !row.sourceEgyptItemId &&
        !row.sourceHouseholdItemId &&
        !isBankImportedMoneyMovement(row) &&
        !(row.sourceCardMoveId && row.sourceCardId && cardIdsInMonthPlan.has(row.sourceCardId)) &&
        salaryMonthForDueDate(row.date || '') === planningMonth
      )
      .map(convertSalaryItemToKwd);
    const detailMetaByKey = new Map(projectionDetailGroups.map(group => [group.key, group] as const));
    const varianceKeyMeta = (item: FinanceRecord) => {
      const rec = item as unknown as RecordItem;
      const key = salaryDetailKey(rec);
      const group = detailMetaByKey.get(key);
      return {
        key,
        title: group?.title || rec.title,
        category: group?.category || rec.plannerCategory || rec.category || (rec.plannerType === 'income' ? text(c('دخل','Income')) : text(c('التزام','Commitment'))),
      };
    };
    const varianceCurrency = currencies[0] || 'KWD';
    const baseVarianceReport = computeSalaryVarianceReport(
      openingBalanceForMonth(varianceCurrency),
      monthItems as unknown as FinanceRecord[],
      unplannedLedgerExpenses as unknown as FinanceRecord[],
      varianceCurrency,
      varianceKeyMeta
    );
    const householdPlanRows = baseVarianceReport.rows.filter(row =>
      row.plannerType === 'commitment' && /مصاريف\s*(?:ال)?بيت|مصروفات\s*(?:ال)?بيت|مصروف\s*(?:ال)?بيت|household\s*expenses|home\s*expenses/i.test(row.title)
    );
    const householdPlannedAmount = sumMoneyValues(householdPlanRows.map(row => row.plannedAmount));
    const householdSourceActualKwd = readHouseholdPaidExpensesKwd(planningMonth, egpToKwd);
    const householdSourceActual = varianceCurrency === 'KWD'
      ? householdSourceActualKwd
      : varianceCurrency === 'EGP' && egpToKwd && egpToKwd > 0
        ? householdSourceActualKwd / egpToKwd
        : 0;
    const householdActualAmount = householdActualOverrides[planningMonth] ?? householdSourceActual;
    const householdOldActual = sumMoneyValues(householdPlanRows.map(row => row.actualAmount));
    const householdVariance = sumMoneyValues([householdPlannedAmount, -householdActualAmount]);
    const householdStatus: SalaryVarianceRow['status'] = Math.abs(householdVariance) < 0.0005
      ? 'matched'
      : householdVariance > 0 ? 'saved' : 'overspent';
    const householdVarianceRow: SalaryVarianceRow = {
      key: 'household-expenses-module',
      title: text(c('مصاريف البيت','Household expenses')),
      category: text(c('مصاريف البيت','Household expenses')),
      plannerType: 'commitment',
      currency: varianceCurrency,
      plannedAmount: householdPlannedAmount,
      actualAmount: householdActualAmount,
      variance: householdVariance,
      status: householdStatus,
      isPosted: true,
    };
    const adjustedRows = [
      ...baseVarianceReport.rows.filter(row => !householdPlanRows.some(householdRow => householdRow.key === row.key)),
      householdVarianceRow,
    ];
    const actualPaidCommitments = sumMoneyValues([baseVarianceReport.actualPaidCommitments, -householdOldActual, householdActualAmount]);
    const commitmentVariance = sumMoneyValues([baseVarianceReport.plannedCommitments, -actualPaidCommitments]);
    const totalActualSpending = sumMoneyValues([baseVarianceReport.totalActualSpending, -householdOldActual, householdActualAmount]);
    const totalSpendingVariance = sumMoneyValues([baseVarianceReport.plannedCommitments, -totalActualSpending]);
    const actualNetRemaining = sumMoneyValues([baseVarianceReport.actualNetRemaining, householdOldActual, -householdActualAmount]);
    const varianceReport = {
      ...baseVarianceReport,
      rows: adjustedRows,
      actualPaidCommitments,
      commitmentVariance,
      totalActualSpending,
      totalSpendingVariance,
      actualNetRemaining,
      netVariance: sumMoneyValues([actualNetRemaining, -baseVarianceReport.plannedNetRemaining]),
    };
    const money = (amount:number,cur:string) => cur === 'KWD' ? new Intl.NumberFormat('en-KW',{maximumFractionDigits:3}).format(amount) : currencyFormat(String(amount),cur,language);
    const plannerAmount = (amount:number,cur:string) => { const formatted = cur === 'KWD' ? new Intl.NumberFormat('en-KW',{maximumFractionDigits:3}).format(Math.abs(amount)) : currencyFormat(String(Math.abs(amount)),cur,language); return amount < 0 ? '(' + formatted + ')' : formatted; };
    const budgetNote = text(c('الأقساط تُحسب تلقائياً من جداولها. الاستحقاق حتى يوم 25 يُحمّل على راتب الشهر السابق، وما بعد يوم 25 على راتب نفس الشهر.','Installments are imported automatically from their schedules. Due dates through the 25th are assigned to the previous salary month.'));
    const exportPlannerExcel = async () => {
      try {
        const blob = await buildBudgetPlanExcelBlob({
          title: text(c('تفاصيل الميزانية — خطة الراتب الشهرية','Budget Details — Monthly Salary Plan')),
          subtitle: planningMonth + ' · ' + text(c('بالدينار الكويتي (KWD)','In Kuwaiti Dinars (KWD)')),
          itemHeader: text(c('البند','Item')),
          months: projectionMonths,
          lines: orderedProjectionTableLines.flatMap(line => {
            const baseLine = { label: line.label, kind: line.kind, values: line.values, currency: line.currency };
            if (line.key !== 'detail-eos-profile-payroll') return [baseLine];
            const payrollItems = [...new Map(projectionItemsByMonth.flat()
              .filter(item => item.sourceSalaryId === 'eos-profile' && item.plannerType === 'income')
              .map(item => [item.id, item] as const)).values()];
            const detailLines = payrollItems.map(item => ({
              label: '  • ' + item.title,
              kind: 'income-item' as const,
              currency: line.currency,
              values: projectionMonths.map((_, index) => {
                const matching = projectionItemsByMonth[index].filter(candidate => candidate.id === item.id && candidate.plannerType === 'income');
                return matching.length ? matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0) : null;
              }),
            })).filter(detail => detail.values.some(value => value !== null && Math.abs(value) >= 0.0005));
            return [baseLine, ...detailLines];
          }),
          note: budgetNote,
          rtl,
        });
        await shareOrDownloadFile(blob, 'aamaly-salary-plan-' + planningMonth + '.xlsx', 'Aamaly monthly salary plan');
      } catch {
        setNotice(text(c('تعذر إنشاء ملف Excel. حاول مرة أخرى.','Could not create the Excel workbook. Please try again.')));
      }
    };
    const exportPlannerPdf = async () => {
      const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
      if (previewWindow) previewWindow.opener = null;
      try {
        const blob = await buildBudgetPlanPdfBlob({
          kicker: text(c('التسويات والتاريخ','SETTLEMENTS & TIMELINE')),
          title: text(c('تفاصيل الميزانية','Budget Details')),
          currencyLabel: text(c('بالدينار الكويتي (KWD)','In Kuwaiti Dinars (KWD)')),
          planningMonth,
          itemHeader: text(c('البند','Item')),
          months: projectionMonths,
          lines: orderedProjectionTableLines.flatMap(line => {
            const baseLine = { label: line.label, kind: line.kind, values: line.values, currency: line.currency };
            if (line.key !== 'detail-eos-profile-payroll') return [baseLine];
            const payrollItems = [...new Map(projectionItemsByMonth.flat()
              .filter(item => item.sourceSalaryId === 'eos-profile' && item.plannerType === 'income')
              .map(item => [item.id, item] as const)).values()];
            const detailLines = payrollItems.map(item => ({
              label: '  • ' + item.title,
              kind: 'income-item' as const,
              currency: line.currency,
              values: projectionMonths.map((_, index) => {
                const matching = projectionItemsByMonth[index].filter(candidate => candidate.id === item.id && candidate.plannerType === 'income')
                  .filter(candidate => !((candidate.status === 'received' || candidate.status === 'paid') && candidate.accountId));
                return matching.length ? matching.reduce((sum, candidate) => sum + effectiveRowAmount(candidate), 0) : null;
              }),
            })).filter(detail => detail.values.some(value => value !== null && Math.abs(value) >= 0.0005));
            return [baseLine, ...detailLines];
          }),
          formatValue: plannerAmount,
          note: budgetNote,
          rtl,
        });
        await shareOrDownloadFile(blob, 'aamaly-salary-plan-' + planningMonth + '.pdf', 'Aamaly monthly salary plan', previewWindow);
      } catch {
        if (previewWindow && !previewWindow.closed) previewWindow.close();
        setNotice(text(c('تعذر إنشاء ملف PDF. حاول مرة أخرى.','Could not create the PDF file. Please try again.')));
      }
    };
    const exportLeaveEntitlementPdf = async (selectedMonth: string) => {
      const annualLeaves = annualLeaveRanges.filter(item =>
        previousCalendarMonth(item.startDate.slice(0, 7)) === selectedMonth
      );
      if (!annualLeaves.length) return;
      const officialLeaves = salaryLeaveEntries.filter(item =>
        item.type === 'official' && isValidIsoDate(item.startDate) && isValidIsoDate(item.endDate)
      );
      const dates: string[] = [];
      for (const leave of annualLeaves) {
        for (let cursor = leave.startDate; cursor <= leave.endDate; cursor = addDaysToIsoDate(cursor, 1)) dates.push(cursor);
      }
      const uniqueDates = [...new Set(dates)].sort();
      const fridays = uniqueDates.filter(date => new Date(date + 'T12:00:00Z').getUTCDay() === 5);
      const officialHolidayDates = uniqueDates.filter(date => officialLeaves.some(item => date >= item.startDate && date <= item.endDate));
      const paidOfficialHolidayDates = officialHolidayDates.filter(date => new Date(date + 'T12:00:00Z').getUTCDay() !== 5);
      const countedDates = uniqueDates.filter(date =>
        new Date(date + 'T12:00:00Z').getUTCDay() !== 5 &&
        !officialLeaves.some(item => date >= item.startDate && date <= item.endDate)
      );
      const leaveStartMonth = annualLeaves[0]?.startDate.slice(0, 7) || selectedMonth;
      const paidLeaveDays = countedDates.length + paidOfficialHolidayDates.length;
      const dailyRate = (salaryBasicSalary > 0 ? salaryBasicSalary : salaryTotalWage) / 26;
      // Official holidays are paid days: they do not consume annual leave balance,
      // but their pay remains included in the advance leave payment.
      const leavePayThisMonth = dailyRate * paidLeaveDays;
      const leaveMonthAnnualWorkdays = countAnnualLeaveEligibleWorkdaysInMonth(leaveStartMonth);
      const fullMonthAllowanceAdvance =
        annualLeaveWorkdaysByMonth(leaveStartMonth) >= leaveMonthAnnualWorkdays && salaryFixedAllowances > 0
          ? salaryFixedAllowances
          : 0;
      const leaveMonthLastDay = new Date(Number(leaveStartMonth.slice(0, 4)), Number(leaveStartMonth.slice(5, 7)), 0).getDate();
      const leaveMonthStartIso = `${leaveStartMonth}-01`;
      const leaveMonthEndIso = `${leaveStartMonth}-${String(leaveMonthLastDay).padStart(2, '0')}`;
      const fmt = (value: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value) + ' د.ك';
      const leavePeriods = annualLeaves.map(item => `${item.startDate} إلى ${item.endDate}`).join('، ');
      const holidayDetails = officialHolidayDates.map(date => {
        const holiday = officialLeaves.find(item => date >= item.startDate && date <= item.endDate);
        const weekday = new Intl.DateTimeFormat('ar-KW', { weekday: 'long', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
        return `${holiday?.name || 'عطلة رسمية'} (${weekday} ${date})`;
      });
      const firstLeaveDate = uniqueDates[0] || annualLeaves[0]?.startDate || '';
      const lastLeaveDate = uniqueDates[uniqueDates.length - 1] || annualLeaves[0]?.endDate || '';
      const reasonLine = `استحقاق إجازة سنوية مصروفة مقدمًا لشهر ${selectedMonth} — الفترة: ${leavePeriods}`;
      const notesLines = [
        `معدل اليوم (الأساسي ÷ 26): ${fmt(dailyRate)} · التقويم: ${uniqueDates.length} يوم · الجمعة المستبعدة: ${fridays.length} · العطلات الرسمية: ${officialHolidayDates.length} · المخصوم من الرصيد: ${countedDates.length} يوم · المدفوع: ${paidLeaveDays} يوم`,
        holidayDetails.length
          ? `العطلات الرسمية خلال الإجازة (لا تُخصم من الرصيد وتُصرف مدفوعة): ${holidayDetails.join(' · ')}`
          : 'أيام الجمعة والعطلات الرسمية لا تُخصم من رصيد الإجازة السنوية، وتبقى العطلات الرسمية مدفوعة ضمن المستحق.',
      ];

      const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
      if (previewWindow) previewWindow.opener = null;
      try {
        const blob = await buildLeaveEntitlementFormPdfBlob({
          brandLabel: 'أعمالي | AAMALY',
          formTitle: 'استمارة استحقاق',
          departmentSubtitle: 'شؤون الأفراد',
          headerDepartment: 'الحسابات والمالية',
          issueDate: today(),
          employeeName: 'محمد حمدي',
          jobTitle: 'مدير حسابات',
          departmentSection: 'الحسابات والمالية · شركة بلو دولفن',
          serviceStartDate: salaryServiceStartDate,
          serviceEndDate: salaryTargetEndDate,
          monthlyWage: salaryTotalWage,
          basicSalary: salaryBasicSalary,
          housingAllowance: null,
          transportAllowance: null,
          otherAllowances: salaryFixedAllowances > 0 ? salaryFixedAllowances : null,
          reasonLine,
          notesLines,
          entitlementRows: [
            { label: 'راتب عن المدة' },
            { label: 'بدل سيارة' },
            { label: 'بدل إضافي' },
            fullMonthAllowanceAdvance > 0
              ? {
                  label: 'بدلات أخرى',
                  fromDate: leaveMonthStartIso,
                  toDate: leaveMonthEndIso,
                  daysLabel: 'بدل شهر ' + String(Number(leaveStartMonth.slice(5, 7))),
                  amountKwd: fullMonthAllowanceAdvance,
                  highlight: true,
                }
              : { label: 'بدلات أخرى' },
            {
              label: 'بدل إجازة',
              fromDate: firstLeaveDate,
              toDate: lastLeaveDate,
              daysLabel: paidOfficialHolidayDates.length > 0
                ? `${paidLeaveDays} يوم (${countedDates.length} رصيد)`
                : `${paidLeaveDays} يوم`,
              amountKwd: leavePayThisMonth,
              highlight: true,
            },
            { label: 'بدل إنذار' },
            { label: 'مكافأة نهاية الخدمة' },
            { label: 'الادخار' },
          ],
          rtl: true,
        });
        await shareOrDownloadFile(blob, 'aamaly-leave-entitlement-' + selectedMonth + '.pdf', 'Aamaly annual leave entitlement PDF', previewWindow);
      } catch {
        if (previewWindow && !previewWindow.closed) previewWindow.close();
        setNotice(text(c('تعذر إنشاء استمارة PDF. حاول مرة أخرى.','Could not create the leave entitlement PDF. Please try again.')));
      }
    };
    const formatPlanningMonthLabel = (ym: string) => {
      const [yStr, mStr] = ym.split('-');
      const y = Number(yStr);
      const m = Number(mStr);
      if (!y || !m) return ym;
      return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
    };
    const cashflowCurrencies = currencies.length ? currencies : ['KWD'];
    const varianceStatusMeta = (row: SalaryVarianceRow) => {
      switch (row.status) {
        case 'matched': return { label: text(c('مطابق','On plan')), tone: 'is-good' };
        case 'saved': return { label: text(c('وفر','Under budget')), tone: 'is-good' };
        case 'surplus': return { label: text(c('زيادة دخل','Above plan')), tone: 'is-good' };
        case 'overspent': return { label: text(c('تجاوز','Overspent')), tone: 'is-bad' };
        case 'shortfall': return { label: text(c('نقص دخل','Shortfall')), tone: 'is-bad' };
        case 'unplanned': return { label: text(c('خارج الخطة','Unplanned')), tone: 'is-bad' };
        default: return { label: row.plannerType === 'income' ? text(c('لم يُستلم','Not received')) : text(c('غير مدفوع','Unpaid')), tone: 'is-muted' };
      }
    };
    const formatSignedVariance = (val: number, cur: string) => {
      if (Math.abs(val) < 0.0005) return '0';
      return (val > 0 ? '+' : '−') + money(Math.abs(val), cur);
    };
    const projectionRowOrderMap = new Map(
      orderedProjectionTableLines
        .filter(line => line.kind === 'income-item' || line.kind === 'expense-item')
        .map((line, idx) => [line.key.replace(/^detail-/, ''), idx] as const)
    );
    const allVarianceRows = [...varianceReport.rows, ...varianceReport.unplannedRows].sort((a, b) => {
      if (a.plannerType !== b.plannerType) return a.plannerType === 'income' ? -1 : 1;
      if (Boolean(a.isUnplanned) !== Boolean(b.isUnplanned)) return a.isUnplanned ? 1 : -1;
      const ai = projectionRowOrderMap.get(a.key);
      const bi = projectionRowOrderMap.get(b.key);
      if (ai !== undefined && bi !== undefined) return ai - bi;
      if (ai !== undefined) return -1;
      if (bi !== undefined) return 1;
      return a.title.localeCompare(b.title, 'ar');
    });
    const filteredVarianceRows = allVarianceRows.filter(row => {
      if (varianceFilter === 'income') return row.plannerType === 'income';
      if (varianceFilter === 'commitment') return row.plannerType === 'commitment';
      if (varianceFilter === 'variance') return row.isUnplanned || (row.isPosted && Math.abs(row.variance) >= 0.0005) || !row.isPosted;
      return true;
    });
    const exportVarianceExcel = async () => {
      try {
        const headers = [
          text(c('البند','Item')),
          text(c('النوع','Type')),
          text(c('التصنيف','Category')),
          text(c('المفروض (المخطط)','Planned')),
          text(c('الفعلي','Actual')),
          text(c('الفرق (الانحراف)','Variance')),
          text(c('الحالة','Status')),
        ];
        const rows = allVarianceRows.map(row => [
          row.title,
          row.isUnplanned ? text(c('مصروف خارج الخطة','Unplanned expense')) : row.plannerType === 'income' ? text(c('دخل','Income')) : text(c('التزام','Commitment')),
          row.category,
          Number(row.plannedAmount.toFixed(3)),
          Number(row.actualAmount.toFixed(3)),
          Number(row.variance.toFixed(3)),
          varianceStatusMeta(row).label,
        ]);
        const sheets: StyledExcelSheetSpec[] = [{
          name: text(c('المخطط مقابل الفعلي','Planned vs Actual')),
          title: text(c('تقرير الفرق بين المخطط والفعلي — ','Planned vs. Actual Variance Report — ')) + planningMonth,
          subtitle: `${formatPlanningMonthLabel(planningMonth)} · ${varianceReport.currency}`,
          headers,
          rows,
          totalsRow: [
            text(c('إجمالي المصروفات والالتزامات','Total commitments & spending')),
            '',
            '',
            Number(varianceReport.plannedCommitments.toFixed(3)),
            Number(varianceReport.totalActualSpending.toFixed(3)),
            Number(varianceReport.totalSpendingVariance.toFixed(3)),
            varianceReport.totalSpendingVariance >= 0 ? text(c('ضمن الميزانية','Within budget')) : text(c('تجاوز الميزانية','Over budget')),
          ],
          statusColIndex: 6,
        }];
        const blob = await buildStyledSheetsExcelBlob({ sheets, rtl });
        await shareOrDownloadFile(blob, 'aamaly-variance-report-' + planningMonth + '.xlsx', 'Aamaly Planned vs Actual Variance Report');
      } catch {
        setNotice(text(c('تعذر إنشاء تقرير Excel. حاول مرة أخرى.','Could not create the Excel report. Please try again.')));
      }
    };
    const exportVariancePdf = async () => {
      const previewWindow = Capacitor.isNativePlatform() ? null : window.open('about:blank', '_blank');
      if (previewWindow) previewWindow.opener = null;
      try {
        const cur = varianceReport.currency;
        const summaryMetrics: StyledPdfSummaryMetric[] = [
          { label: text(c('الدخل (المخطط / المستلم)','Income (Planned / Received)')), value: `${money(varianceReport.plannedIncome, cur)} / ${money(varianceReport.actualIncome, cur)}`, tone: varianceReport.incomeVariance >= 0 ? 'green' : 'bronze' },
          { label: text(c('الالتزامات المخططة','Planned commitments')), value: money(varianceReport.plannedCommitments, cur), tone: 'bronze' },
          { label: text(c('إجمالي المصروف الفعلي','Total actual spending')), value: money(varianceReport.totalActualSpending, cur), tone: 'ink' },
          { label: text(c('الفرق عن المخطط','Spending variance')), value: formatSignedVariance(varianceReport.totalSpendingVariance, cur), tone: varianceReport.totalSpendingVariance >= 0 ? 'green' : 'red' },
        ];
        const headers = [
          text(c('البند','Item')),
          text(c('التصنيف','Category')),
          text(c('المفروض (المخطط)','Planned')),
          text(c('الفعلي','Actual')),
          text(c('الفرق','Variance')),
          text(c('الحالة','Status')),
        ];
        const pdfRows: StyledPdfTableRow[] = [];
        const incomeRows = varianceReport.rows.filter(r => r.plannerType === 'income');
        const commitmentRows = varianceReport.rows.filter(r => r.plannerType === 'commitment');
        if (incomeRows.length) {
          pdfRows.push({ kind: 'section', cells: [text(c('بنود الدخل','Income items'))] });
          incomeRows.forEach(row => pdfRows.push({
            cells: [row.title, row.category, money(row.plannedAmount, cur), money(row.actualAmount, cur), formatSignedVariance(row.variance, cur), varianceStatusMeta(row).label],
          }));
        }
        if (commitmentRows.length) {
          pdfRows.push({ kind: 'section', cells: [text(c('الالتزامات والمصروفات المخططة','Planned commitments'))] });
          commitmentRows.forEach(row => pdfRows.push({
            cells: [row.title, row.category, money(row.plannedAmount, cur), money(row.actualAmount, cur), formatSignedVariance(row.variance, cur), varianceStatusMeta(row).label],
          }));
        }
        if (varianceReport.unplannedRows.length) {
          pdfRows.push({ kind: 'section', cells: [text(c('مصروفات إضافية من السجل المالي (خارج الخطة)','Additional ledger expenses (outside plan)'))] });
          varianceReport.unplannedRows.forEach(row => pdfRows.push({
            cells: [row.title, row.category, '0', money(row.actualAmount, cur), formatSignedVariance(row.variance, cur), varianceStatusMeta(row).label],
          }));
        }
        pdfRows.push({
          kind: 'total',
          cells: [
            text(c('إجمالي الصرف مقارنة بالمخطط','Total spending vs. planned')),
            '',
            money(varianceReport.plannedCommitments, cur),
            money(varianceReport.totalActualSpending, cur),
            formatSignedVariance(varianceReport.totalSpendingVariance, cur),
            varianceReport.totalSpendingVariance >= 0 ? text(c('ضمن الخطة','Within plan')) : text(c('تجاوز','Over plan')),
          ],
        });
        const blob = await buildStyledTablePdfBlob({
          title: text(c('تقرير الفرق بين المخطط والفعلي','Planned vs. Actual Variance Report')),
          subtitle: `${formatPlanningMonthLabel(planningMonth)} (${planningMonth}) · ${cur}`,
          summaryMetrics,
          headers,
          rows: pdfRows,
          statusColIndex: 5,
          rtl,
        });
        await shareOrDownloadFile(blob, 'aamaly-variance-report-' + planningMonth + '.pdf', 'Aamaly Planned vs Actual Variance Report', previewWindow);
      } catch {
        if (previewWindow && !previewWindow.closed) previewWindow.close();
        setNotice(text(c('تعذر إنشاء تقرير PDF. حاول مرة أخرى.','Could not create the PDF report. Please try again.')));
      }
    };
    return <section className={'aw-workspace aw-' + cfg.accent + ' sp-salary-screen'} dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sp-hero">
        <div className="sp-hero-copy">
          <span className="sp-hero-eyebrow">{text(c('إدارة الدخل والتدفقات','INCOME & CASH FLOW'))}</span>
          <div className="sp-hero-title-row">
            <span className="sp-hero-icon" aria-hidden="true"><Banknote size={20} strokeWidth={2.1} /></span>
            <h1>{text(cfg.title)}</h1>
          </div>
          <p>{text(c('سجّل الدخل هنا، وأضف الالتزامات من موديول الالتزامات لتظهر تلقائياً في خطة الراتب.','Add income here. Create commitments in the Commitments module and they will appear automatically in the salary plan.'))}</p>
        </div>
        <div className="sp-hero-cta-wrap">
          <button type="button" className="sp-hero-cta" onClick={()=>openSalaryCreate('income')}>
            <Plus size={17} strokeWidth={2.6}/>
            <span>{text(c('إضافة دخل','Add income'))}</span>
          </button>
        </div>
      </header>

      

      <div className="sp-month-wrap">
        <label className="sp-month-card">
          <span className="sp-month-label">{text(c('شهر التخطيط','Planning month'))}</span>
          <span className="sp-month-value">
            <ChevronDown size={18} strokeWidth={2.4} className="sp-month-chevron" aria-hidden="true" />
            <span>{formatPlanningMonthLabel(planningMonth)}</span>
          </span>
          <input
            type="month"
            className="sp-month-native"
            value={planningMonth}
            onChange={e=>setPlanningMonth(e.target.value)}
            aria-label={text(c('شهر التخطيط','Planning month'))}
          />
        </label>
        <p className="sp-fx-caption">
          {egpToKwd
            ? text(c('سعر الصرف: 1 جنيه = ','Exchange rate: 1 EGP = ')) + egpToKwd.toFixed(6) + ' KWD' + (fxUpdatedAt ? ' · ' + fxUpdatedAt : '')
            : text(c('جارٍ تحميل سعر الصرف؛ ستظهر الأقساط بعد وصول السعر.','Loading exchange rate; installments will appear after the rate loads.'))}
        </p>
      </div>

      <div className="sp-kpi-grid">
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('إجمالي المتاح المتوقع','Total expected available'))}</span>
          <strong className="sp-kpi-val is-bronze">{cashflowCurrencies.map(cur => money(salaryKpisFor(cur).totalExpectedAvailable, cur)).join(' · ')}</strong>
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('الدخل المستلم فعلياً','Income actually received'))}</span>
          <strong className="sp-kpi-val is-ink">{cashflowCurrencies.map(cur => money(salaryKpisFor(cur).receivedIncome, cur)).join(' · ')}</strong>
          {cashflowCurrencies.length === 1 && salaryKpisFor(cashflowCurrencies[0]).expectedIncomeTotal > 0 && (
            <span className="sp-kpi-sub">{text(c('من أصل ','Out of '))}{money(salaryKpisFor(cashflowCurrencies[0]).expectedIncomeTotal, cashflowCurrencies[0])}</span>
          )}
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('الالتزامات المتوقعة','Expected commitments'))}</span>
          <strong className="sp-kpi-val is-bronze">{cashflowCurrencies.map(cur => money(salaryKpisFor(cur).activeCommitmentsTotal, cur)).join(' · ')}</strong>
          {cashflowCurrencies.length === 1 && salaryKpisFor(cashflowCurrencies[0]).paidCommitments > 0 && (
            <span className="sp-kpi-sub">{text(c('المتبقي غير المدفوع: ','Remaining unpaid: '))}{money(salaryKpisFor(cashflowCurrencies[0]).expectedCommitments, cashflowCurrencies[0])}</span>
          )}
        </article>
        <article className="sp-kpi-card">
          <span className="sp-kpi-label">{text(c('إجمالي المدفوع الفعلي','Total actually paid'))}</span>
          <strong className="sp-kpi-val is-ink">{cashflowCurrencies.map(cur => money(salaryKpisFor(cur).paidCommitments, cur)).join(' · ')}</strong>
        </article>
      </div>

      <section className="sp-cashflow-card" aria-label={text(c('ملخص التدفق النقدي','Cash-flow overview'))}>
        <div className="sp-cashflow-head">
          <h2>{text(c('ملخص التدفق النقدي','Cash-flow overview'))}</h2>
          <p className="sp-cashflow-sub">{text(c('كل عملة مستقلة ولا يتم جمع عملات مختلفة.','Currencies are kept separate.'))}</p>
        </div>
        <div className="sp-cashflow-rows">
          {cashflowCurrencies.map(cur => {
            const kpi = salaryKpisFor(cur);
            const expectedRemaining = kpi.expectedRemaining;
            const actualRemaining = kpi.actualRemaining;
            return (
              <div key={cur} className="sp-cashflow-split">
                <div className="sp-cashflow-col">
                  <span className="sp-cashflow-col-label">{text(c('المتبقي المتوقع - ','Expected remaining - '))}{cur}</span>
                  <strong className={'sp-cashflow-val is-bronze' + (expectedRemaining < 0 ? ' is-negative' : '')}>{money(expectedRemaining, cur)}</strong>
                  <span className="sp-cashflow-formula">
                    {text(c('المتاح ','Available '))}{money(kpi.totalExpectedAvailable, cur)} − {text(c('الالتزامات ','Commitments '))}{money(kpi.activeCommitmentsTotal, cur)}
                  </span>
                </div>
                <div className="sp-cashflow-col">
                  <span className="sp-cashflow-col-label">{text(c('المتاح الفعلي بعد المستلم والمدفوع','Actual cash after received income and paid commitments'))}</span>
                  <strong className={'sp-cashflow-val is-ink' + (actualRemaining < 0 ? ' is-negative' : '')}>{money(actualRemaining, cur)}</strong>
                  <span className="sp-cashflow-formula">
                    {text(c('افتتاحي ','Opening '))}{money(kpi.openingBalance, cur)} + {text(c('مستلم ','Received '))}{money(kpi.unpostedReceivedIncome, cur)} − {text(c('مدفوع ','Paid '))}{money(kpi.unpostedPaidCommitments, cur)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="sp-cashflow-bar" aria-hidden="true" />
      </section>
      <section className="sp-budget-section" aria-label={text(c('تفاصيل الميزانية','Budget details'))}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text(c('التسويات والتاريخ','SETTLEMENTS & TIMELINE'))}</span>
            <h2>{text(c('تفاصيل الميزانية','Budget Details'))}</h2>
            <span className="sp-budget-brand">AAMALY - YOUR LIFE IN BALANCE</span>
          </div>
          <div className="sp-budget-tools">
            <span className="sp-budget-currency">{text(c('بالدينار الكويتي (KWD)','In Kuwaiti Dinars (KWD)'))}</span>
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={exportPlannerPdf}><FileText size={14}/><span>PDF</span></button>
              <button type="button" className="sp-export-btn" onClick={exportPlannerExcel}><Download size={14}/><span>Excel</span></button>
            </div>
          </div>
        </div>
        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text(c('البند','Item'))}</th>
                  {projectionMonths.map(month => <th key={month}>{month}</th>)}
                </tr>
              </thead>
              <tbody>
                {orderedProjectionTableLines.map(line => {
                  const fixedTotal = line.kind === 'opening' || line.kind === 'income-total' || line.kind === 'expense-total' || line.kind === 'net-total';
                  return (
                  <tr key={line.key} data-salary-line-key={line.key} onDragOver={event => { if (draggedSalaryLine && !fixedTotal) event.preventDefault(); }} onDrop={() => { if (!fixedTotal) reorderSalaryLine(line.key); }} className={'sp-row-' + line.kind + (draggedSalaryLine===line.key?' is-dragging':'')}>
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{line.label}</span>
                        {line.kind === 'income-item' && projectionItemsByMonth.some(monthItems => monthItems.some(item => item.plannerType === 'income' && item.sourceSalaryId !== 'eos-profile' && salaryDetailKey(item) === line.key.replace(/^detail-/, ''))) && (
                          <button type="button" className="sp-inline-act" title={text(c('حذف بند الدخل','Delete income item'))} aria-label={text(c('حذف بند الدخل','Delete income item'))} onClick={event => { event.stopPropagation(); deleteManualIncome(line.key.replace(/^detail-/, '')); }}>
                            <Trash2 size={13}/>
                          </button>
                        )}
                        {!fixedTotal && <span
                          className="sp-row-order-tools"
                          title={text(c('اسحب وأفلت لإعادة الترتيب','Drag and drop to reorder'))}
                          aria-label={text(c('اسحب وأفلت لإعادة الترتيب','Drag and drop to reorder'))}
                          draggable
                          onDragStart={event => { event.stopPropagation(); setDraggedSalaryLine(line.key); }}
                          onDragEnd={() => setDraggedSalaryLine(null)}
                          onTouchStart={event => { event.preventDefault(); setDraggedSalaryLine(line.key); }}
                          onTouchEnd={event => {
                            const touch = event.changedTouches[0];
                            const target = touch ? document.elementFromPoint(touch.clientX, touch.clientY)?.closest('tr[data-salary-line-key]') : null;
                            const targetKey = target?.getAttribute('data-salary-line-key');
                            if (targetKey) reorderSalaryLine(targetKey);
                            else setDraggedSalaryLine(null);
                          }}
                        ><GripVertical size={16}/></span>}
                        {line.kind === 'income-total' && <span className="sp-row-badge is-plus" aria-hidden="true">+</span>}
                        {line.kind === 'expense-total' && <span className="sp-row-badge is-minus" aria-hidden="true">−</span>}
                      </span>
                    </th>
                    {line.values.map((value, index) => {
                      const isExpenseLine = line.kind === 'expense-item' || line.kind === 'expense-total';
                      const formattedVal = value === null ? '—' : plannerAmount(isExpenseLine ? -Math.abs(value) : value, line.currency);
                      if (value !== null && (line.kind === 'income-item' || line.kind === 'expense-item')) {
                        const matching = line.key === 'detail-eos-profile-payroll'
                          ? projectionItemsByMonth[index].filter(candidate => candidate.sourceSalaryId === 'eos-profile' && candidate.plannerType === 'income')
                          : projectionItemsByMonth[index].filter(candidate => salaryDetailKey(candidate) === line.key.replace(/^detail-/, ''));
                        const interactive = line.kind === 'income-item'
                          ? matching.filter(candidate => candidate.plannerType === 'income')
                          : matching.filter(candidate => candidate.plannerType === 'commitment' && candidate.kind !== 'expense');
                        if (interactive.length > 0) {
                          const isDone = line.kind === 'income-item'
                            ? interactive.every(candidate => candidate.status === 'received')
                            : interactive.every(candidate => candidate.status === 'paid');
                          const isIncome = line.kind === 'income-item';
                          return (
                            <td key={projectionMonths[index]} className={[
                              'sp-tap-cell',
                              typeof value === 'number' && value < 0 ? 'is-negative' : '',
                              isExpenseLine ? 'is-expense' : '',
                            ].filter(Boolean).join(' ')}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                              <button
                                type="button"
                                className={'sp-cell-tap-btn' + (isDone ? ' is-paid' : '')}
                                aria-pressed={isDone}
                                aria-label={text(
                                  isDone
                                    ? (isIncome ? c('إلغاء تحديد المستلم فعلياً','Undo actual receipt') : c('إلغاء تحديد المدفوع فعلياً','Undo actual payment'))
                                    : (isIncome ? c('تحديد كمستلم فعلياً','Mark as actually received') : c('تحديد كمدفوع فعلياً','Mark as actually paid'))
                                )}
                                title={text(
                                  isDone
                                    ? (isIncome ? c('تم الاستلام — اضغط لإلغاء التحديد','Received — tap to undo') : c('مدفوع فعلياً — اضغط لإلغاء التحديد','Paid — tap to undo'))
                                    : (isIncome ? c('اضغط لتحديده كمستلم فعلياً','Tap to mark as received') : c('اضغط لتحديده كمدفوع فعلياً','Tap to mark as paid'))
                                )}
                                onClick={event => {
                                  event.stopPropagation();
                                  toggleProjectionStatus(projectionMonths[index], matching, isIncome ? 'income' : 'commitment');
                                }}
                              >
                                <span className="sp-cell-val">{formattedVal}</span>
                                {matching.some(candidate => candidate.originalCurrency === 'USD') && (
                                  <span className="sp-fx-caption">{currencyFormat(String(matching.reduce((sum, candidate) => sum + parseFlexibleNumber(candidate.originalActualAmount || candidate.originalAmount || '0'), 0)), 'USD', language)} {'≈'}</span>
                                )}
                                <span className="sp-cell-state">
                                  {isDone
                                    ? text(isIncome ? c('مستلم ✓','Received ✓') : c('مدفوع ✓','Paid ✓'))
                                    : text(c('متوقع','Planned'))}
                                </span>
                              </button>
                              {isIncome &&
                                matching.some(candidate => candidate.sourceSalaryId === 'eos-profile' && candidate.title === 'الراتب الشامل من نهاية الخدمة') &&
                                annualLeaveRanges.some(leave => previousCalendarMonth(leave.startDate.slice(0, 7)) === projectionMonths[index]) && (
                                  <button type="button" className="sp-inline-act" title={text(c('إنشاء استمارة الإجازة PDF','Generate leave entitlement PDF'))}
                                    aria-label={text(c('إنشاء استمارة الإجازة PDF','Generate leave entitlement PDF'))}
                                    onClick={event => { event.stopPropagation(); void exportLeaveEntitlementPdf(projectionMonths[index]); }}>
                                    <FileText size={14}/>
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        }
                      }
                      return (
                        <td key={projectionMonths[index]} className={[
                          typeof value === 'number' && value < 0 ? 'is-negative' : '',
                          isExpenseLine ? 'is-expense' : ''
                        ].filter(Boolean).join(' ')}>
                          {formattedVal}
                        </td>
                      );
                    })}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sp-budget-note">{text(c('الأقساط تُحسب تلقائياً من جداولها. الاستحقاق حتى يوم 25 يُحمّل على راتب الشهر السابق، وما بعد يوم 25 على راتب نفس الشهر. اضغط ضغطة واحدة مباشرة على خلية أي مبلغ لتحديد الدخل كمستلم أو الالتزام كمدفوع فعلياً.','Installments are imported automatically from their schedules. Due dates through the 25th are assigned to the previous salary month. Tap directly on any amount cell once to mark it as received or paid.'))}</p>
      </section>

      <section className="sp-budget-section sp-variance-section" aria-label={text(c('تقرير الفرق بين المخطط والفعلي','Planned vs. Actual Variance Report'))}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{text(c('تحليل الأداء المالي','BUDGET VARIANCE'))}</span>
            <h2>{text(c('المخطط مقابل الفعلي','Planned vs. Actual'))}</h2>
            <span className="sp-budget-brand">{formatPlanningMonthLabel(planningMonth)} · {planningMonth}</span>
          </div>
          <div className="sp-budget-tools">
            <span className="sp-budget-currency">{varianceReport.currency}</span>
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={exportVariancePdf}><FileText size={14}/><span>PDF</span></button>
              <button type="button" className="sp-export-btn" onClick={exportVarianceExcel}><Download size={14}/><span>Excel</span></button>
            </div>
          </div>
        </div>

        <div className="sp-variance-summary">
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('الدخل (المستلم / المفروض)','Income (Actual / Planned)'))}</span>
            <strong className="sp-variance-metric-val">
              {money(varianceReport.actualIncome, varianceReport.currency)}
              <small> / {money(varianceReport.plannedIncome, varianceReport.currency)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.incomeVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('الفرق: ','Diff: '))}{formatSignedVariance(varianceReport.incomeVariance, varianceReport.currency)}
            </span>
          </article>
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('الالتزامات المخططة','Planned commitments'))}</span>
            <strong className="sp-variance-metric-val">
              {money(varianceReport.actualPaidCommitments, varianceReport.currency)}
              <small> / {money(varianceReport.plannedCommitments, varianceReport.currency)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.commitmentVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('وفر/متبقي: ','Saved/Left: '))}{formatSignedVariance(varianceReport.commitmentVariance, varianceReport.currency)}
            </span>
          </article>
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('الصرف الفعلي','Actual spending'))}</span>
            <strong className="sp-variance-metric-val">
              {money(varianceReport.totalActualSpending, varianceReport.currency)}
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.totalSpendingVariance >= 0 ? 'is-good' : 'is-bad')}>
              {varianceReport.unplannedLedgerExpenses > 0
                ? text(c('خارج الخطة: ','Unplanned: ')) + money(varianceReport.unplannedLedgerExpenses, varianceReport.currency)
                : text(c('الفرق: ','Diff: ')) + formatSignedVariance(varianceReport.totalSpendingVariance, varianceReport.currency)}
            </span>
          </article>
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{text(c('صافي المتبقي','Net remaining'))}</span>
            <strong className={'sp-variance-metric-val' + (varianceReport.actualNetRemaining < 0 ? ' is-negative' : '')}>
              {money(varianceReport.actualNetRemaining, varianceReport.currency)}
              <small> / {money(varianceReport.plannedNetRemaining, varianceReport.currency)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (varianceReport.netVariance >= 0 ? 'is-good' : 'is-bad')}>
              {text(c('الفرق: ','Diff: '))}{formatSignedVariance(varianceReport.netVariance, varianceReport.currency)}
            </span>
          </article>
        </div>

        <div className="sp-variance-filters" role="tablist" aria-label={text(c('تصفية بنود التقرير','Filter variance report'))}>
          {([
            ['all', text(c('الكل','All'))],
            ['income', text(c('الدخل','Income'))],
            ['commitment', text(c('الالتزامات','Commitments'))],
            ['variance', text(c('الفروقات فقط','Variances'))],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={varianceFilter === key}
              className={'sp-variance-filter-btn' + (varianceFilter === key ? ' is-active' : '')}
              onClick={() => setVarianceFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="sp-table-frame">
          <div className="sp-table-wrap">
            <table className="sp-table sp-variance-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{text(c('البند','Item'))}</th>
                  <th>{text(c('المفروض','Planned'))}</th>
                  <th>{text(c('الفعلي','Actual'))}</th>
                  <th>{text(c('الفرق','Diff'))}</th>
                  <th className="sp-col-status">{text(c('الحالة','Status'))}</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const incomeVarianceRows = filteredVarianceRows.filter(row => row.plannerType === 'income');
                  const expenseVarianceRows = filteredVarianceRows.filter(row => row.plannerType !== 'income');
                  const renderVarianceRow = (row: (typeof filteredVarianceRows)[number]) => {
                    const statusMeta = varianceStatusMeta(row);
                    const matchingMonthItems = row.isUnplanned
                      ? []
                      : monthItems.filter(candidate => salaryDetailKey(candidate) === row.key);
                    const isEditingThis = editingVarianceKey === row.key;
                    const isExpenseRow = row.plannerType !== 'income';
                    const diffTone = !row.isPosted
                      ? ''
                      : Math.abs(row.variance) < 0.0005
                        ? ''
                        : row.variance > 0
                          ? 'is-positive'
                          : 'is-negative';
                    return (
                      <tr key={row.key} className={(isExpenseRow ? 'sp-row-expense-item' : 'sp-row-income-item') + (row.isUnplanned ? ' sp-variance-row-unplanned' : '')}>
                        <th className="sp-col-item">
                          <span className="sp-item-label">
                            <span>{row.title}</span>
                          </span>
                        </th>
                        <td className={isExpenseRow ? 'is-expense' : ''}>
                          {row.isUnplanned ? '0' : plannerAmount(isExpenseRow ? -Math.abs(row.plannedAmount) : row.plannedAmount, row.currency)}
                        </td>
                        <td className={isExpenseRow ? 'is-expense' : ''}>
                          {isEditingThis ? (
                            <div className="sp-variance-inline-edit">
                              <input
                                type="text"
                                inputMode="decimal"
                                autoFocus
                                value={varianceActualDraft}
                                onChange={e => setVarianceActualDraft(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    row.key === 'household-expenses-module'
                                      ? saveHouseholdVarianceActualAmount(planningMonth, varianceActualDraft)
                                      : saveVarianceActualAmount(planningMonth, matchingMonthItems, row.plannerType, varianceActualDraft);
                                  } else if (e.key === 'Escape') {
                                    setEditingVarianceKey(null);
                                    setVarianceActualDraft('');
                                  }
                                }}
                                aria-label={text(c('المبلغ الفعلي','Actual amount'))}
                              />
                              <button
                                type="button"
                                className="sp-inline-act is-save"
                                aria-label={text(c('حفظ','Save'))}
                                onClick={() => row.key === 'household-expenses-module'
                                  ? saveHouseholdVarianceActualAmount(planningMonth, varianceActualDraft)
                                  : saveVarianceActualAmount(planningMonth, matchingMonthItems, row.plannerType, varianceActualDraft)}
                              ><Check size={12}/></button>
                              <button
                                type="button"
                                className="sp-inline-act"
                                aria-label={text(c('إلغاء','Cancel'))}
                                onClick={() => { setEditingVarianceKey(null); setVarianceActualDraft(''); }}
                              ><X size={12}/></button>
                            </div>
                          ) : (
                            <div className="sp-variance-tap-wrap">
                              {row.key === 'household-expenses-module' ? (
                                <div className="sp-cell-tap-btn sp-cell-tap-compact is-paid">
                                  <span className="sp-cell-val">{plannerAmount(isExpenseRow ? -Math.abs(row.actualAmount) : row.actualAmount, row.currency)}</span>
                                  <span className="sp-cell-state">{householdActualOverrides[planningMonth] !== undefined
                                    ? text(c('تعديل يدوي','Manual override'))
                                    : text(c('من مصاريف البيت','From household module'))}</span>
                                </div>
                              ) : !row.isUnplanned ? (
                                <button
                                  type="button"
                                  className={'sp-cell-tap-btn sp-cell-tap-compact' + (row.isPosted ? ' is-paid' : '')}
                                  aria-pressed={row.isPosted}
                                  onClick={event => { event.stopPropagation(); toggleProjectionStatus(planningMonth, matchingMonthItems, row.plannerType); }}
                                >
                                  <span className="sp-cell-val">{row.actualAmount > 0 ? plannerAmount(isExpenseRow ? -Math.abs(row.actualAmount) : row.actualAmount, row.currency) : '0'}</span>
                                  <span className="sp-cell-state">
                                    {row.isPosted
                                      ? text(row.plannerType === 'income' ? c('مستلم ✓','Received ✓') : c('مدفوع ✓','Paid ✓'))
                                      : text(c('متوقع','Planned'))}
                                  </span>
                                </button>
                              ) : (
                                <span>{row.actualAmount > 0 ? plannerAmount(isExpenseRow ? -Math.abs(row.actualAmount) : row.actualAmount, row.currency) : '0'}</span>
                              )}
                              {!row.isUnplanned && (
                                <button
                                  type="button"
                                  className="sp-variance-edit-btn"
                                  title={text(c('تعديل المبلغ الفعلي','Edit actual amount'))}
                                  aria-label={text(c('تعديل المبلغ الفعلي','Edit actual amount'))}
                                  onClick={event => {
                                    event.stopPropagation();
                                    setEditingVarianceKey(row.key);
                                    setVarianceActualDraft(String(row.key === 'household-expenses-module' || row.isPosted ? row.actualAmount : row.plannedAmount));
                                  }}
                                ><Pencil size={13}/></button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className={diffTone}>{formatSignedVariance(row.variance, row.currency)}</td>
                        <td className="sp-col-status"><span className={'sp-variance-pill ' + statusMeta.tone}>{statusMeta.label}</span></td>
                      </tr>
                    );
                  };

                  if (!filteredVarianceRows.length) {
                    return (
                      <tr>
                        <td colSpan={5} className="sp-variance-empty">
                          {text(c('لا توجد بنود مطابقة للتصفية الحالية في هذا الشهر.','No items match the current filter for this month.'))}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <>
                      {varianceFilter === 'all' && (
                        <tr className="sp-row-opening">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('الرصيد الافتتاحي','Opening balance'))}</span>
                            </span>
                          </th>
                          <td>{plannerAmount(varianceReport.openingBalance, varianceReport.currency)}</td>
                          <td>{plannerAmount(varianceReport.openingBalance, varianceReport.currency)}</td>
                          <td>0</td>
                          <td className="sp-col-status"><span className="sp-variance-pill is-muted">{text(c('افتتاحي','Opening'))}</span></td>
                        </tr>
                      )}
                      {incomeVarianceRows.map(renderVarianceRow)}
                      {incomeVarianceRows.length > 0 && (
                        <tr className="sp-row-income-total">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('إجمالي الدخل','Total income'))}</span>
                              <span className="sp-row-badge is-plus" aria-hidden="true">+</span>
                            </span>
                          </th>
                          <td>{plannerAmount(varianceReport.plannedIncome, varianceReport.currency)}</td>
                          <td>{plannerAmount(varianceReport.actualIncome, varianceReport.currency)}</td>
                          <td className={varianceReport.incomeVariance < 0 ? 'is-negative' : 'is-positive'}>{formatSignedVariance(varianceReport.incomeVariance, varianceReport.currency)}</td>
                          <td className="sp-col-status">
                            <span className={'sp-variance-pill ' + (varianceReport.incomeVariance >= 0 ? 'is-good' : 'is-bad')}>
                              {varianceReport.incomeVariance >= 0 ? text(c('مكتمل','On target')) : text(c('متبقي','Shortfall'))}
                            </span>
                          </td>
                        </tr>
                      )}
                      {expenseVarianceRows.map(renderVarianceRow)}
                      {expenseVarianceRows.length > 0 && (
                        <tr className="sp-row-expense-total">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('إجمالي الالتزامات','Total commitments'))}</span>
                              <span className="sp-row-badge is-minus" aria-hidden="true">−</span>
                            </span>
                          </th>
                          <td className="is-expense">{plannerAmount(-Math.abs(varianceReport.plannedCommitments), varianceReport.currency)}</td>
                          <td className="is-expense">{plannerAmount(-Math.abs(varianceReport.totalActualSpending), varianceReport.currency)}</td>
                          <td className={varianceReport.totalSpendingVariance < 0 ? 'is-negative' : 'is-positive'}>{formatSignedVariance(varianceReport.totalSpendingVariance, varianceReport.currency)}</td>
                          <td className="sp-col-status">
                            <span className={'sp-variance-pill ' + (varianceReport.totalSpendingVariance >= 0 ? 'is-good' : 'is-bad')}>
                              {varianceReport.totalSpendingVariance >= 0 ? text(c('ضمن الخطة','Within plan')) : text(c('تجاوز','Over plan'))}
                            </span>
                          </td>
                        </tr>
                      )}
                      {allVarianceRows.length > 0 && (
                        <tr className="sp-row-net-total">
                          <th className="sp-col-item">
                            <span className="sp-item-label">
                              <span>{text(c('صافي المتبقي','Net remaining'))}</span>
                            </span>
                          </th>
                          <td>{plannerAmount(varianceReport.plannedNetRemaining, varianceReport.currency)}</td>
                          <td className={varianceReport.actualNetRemaining < 0 ? 'is-negative' : ''}>{plannerAmount(varianceReport.actualNetRemaining, varianceReport.currency)}</td>
                          <td className={varianceReport.netVariance < 0 ? 'is-negative' : 'is-positive'}>{formatSignedVariance(varianceReport.netVariance, varianceReport.currency)}</td>
                          <td className="sp-col-status">{varianceReport.netVariance >= 0 ? text(c('أفضل','Better')) : text(c('أقل','Below'))}</td>
                        </tr>
                      )}
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </div>
        <p className="sp-budget-note">
          {text(
            c('اضغط على أيقونة التعديل بجانب المبلغ الفعلي لإدخال القيمة الحقيقية ومقارنتها مباشرة بالمخطط.','Tap the edit icon next to any actual amount to enter the exact value and compare it against your plan.')
          )}
        </p>
      </section>
      <div className="aw-panel"><div className="aw-panel-heading"><h2>{text(c('مطابقة الحسابات مع السجل المالي','Accounts & ledger reconciliation'))}</h2><span className="aw-footnote">{text(c('مراجعة تلقائية حسب العملة','Automatic check by currency'))}</span></div>
        {reconciliationProblems.length === 0 && unlinkedCurrencyCount === 0
          ? <p>{text(c('أرصدة الحسابات متطابقة مع الحركات المالية المرتبطة المسجلة.','Account balances match the linked financial transactions recorded.'))}</p>
          : <><p className="aw-notice" role="alert">{text(c('يوجد اختلاف أو حركات غير مرتبطة بحساب. لا تعدّل الرصيد لإخفاء الفرق؛ راجع مصدره أولاً.','A balance difference or unlinked transaction was found. Do not change balances to hide it; review the source first.'))}</p>
            {reconciliationProblems.map(item=><div className="aw-report-list" key={item.currency}><div><span><strong>{item.currency}</strong><small>{text(c('الرصيد المتوقع من الحركات','Expected from ledger'))}: {money(item.expected,item.currency)} · {text(c('الرصيد الفعلي','Actual account balance'))}: {money(item.ending,item.currency)}</small></span><strong>{text(c('الفرق: ','Difference: '))}{money(item.difference,item.currency)}</strong></div></div>)}
            {unlinkedCurrencyCount > 0 && <div className="aw-report-list">{Object.entries(unlinkedMoneyTotals).map(([currency,values])=><div key={currency}><span><strong>{currency}</strong><small>{text(c('دخل غير مربوط: ','Unlinked income: '))}{money(values.income,currency)} · {text(c('مصروف غير مربوط: ','Unlinked expenses: '))}{money(values.expense,currency)}</small></span></div>)}</div>}
            <p className="aw-footnote">{text(c('خطوات الحل: راجع الرصيد الافتتاحي لكل حساب، اربط الحركات بالحساب الصحيح، تحقق من التحويلات بين الحسابات، وابحث عن راتب أو قسط مكرر أو قيد ناقص.','Suggested checks: verify each account opening balance, link transactions to the correct account, review transfers, and look for duplicated salary/installment entries or missing postings.'))}</p>
          </>}
      </div>
      {notice && <p className="aw-notice" role="status">{notice}</p>}
      {modal && <div className="aw-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget){setModal(false);setEditing(null);}}}><form className="aw-modal" onSubmit={saveSalary} dir={rtl?'rtl':'ltr'}><header><div><span className="aw-eyebrow">{text(c('تفاصيل التخطيط المالي','FINANCIAL PLAN ITEM'))}</span><h2>{text(c(editing?'تعديل بند':'إضافة بند جديد',editing?'Edit item':'Add new item'))}</h2></div><button type="button" onClick={()=>{setModal(false);setEditing(null);}}><X size={20}/></button></header>
        <label>{text(c('نوع البند','Item type'))}<select value={salaryDraft.plannerType} disabled={!!editing} onChange={e=>setSalaryDraft({...salaryDraft,plannerType:e.target.value as 'income'|'commitment',status:'expected',accountId:'',actualAmount:''})}><option value="income">{text(c('دخل متوقع','Expected income'))}</option><option value="commitment">{text(c('التزام متوقع','Expected commitment'))}</option></select></label>
        <label>{text(c('اسم البند','Item name'))}<input required value={salaryDraft.title} onChange={e=>setSalaryDraft({...salaryDraft,title:e.target.value})} placeholder={text(c('مثال: الراتب الأساسي / إيجار / قسط السيارة','e.g. Salary / Rent / Car installment'))}/></label>
        <div className="aw-form-grid"><label>{text(c('القيمة','Amount'))}<input required type="number" min="0.001" step="0.001" value={salaryDraft.amount} onChange={e=>setSalaryDraft({...salaryDraft,amount:e.target.value})}/></label><label>{text(c('العملة','Currency'))}<select value={salaryDraft.currency} onChange={e=>setSalaryDraft({...salaryDraft,currency:e.target.value,accountId:''})}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x=><option key={x}>{x}</option>)}</select></label></div>
        <div className="aw-form-grid"><label>{text(c('التصنيف','Category'))}<select value={salaryDraft.category} onChange={e=>setSalaryDraft({...salaryDraft,category:e.target.value})}>{(salaryDraft.plannerType==='commitment'?commitmentCategories:['راتب','بدلات','أخرى']).map(x=><option key={x} value={x}>{text(c(x,x))}</option>)}</select></label><label>{text(c('هل البند متكرر؟','Does this item repeat?'))}<select value={salaryDraft.recurrence} onChange={e=>setSalaryDraft({...salaryDraft,recurrence:e.target.value as 'monthly'|'yearly'|'once'})}><option value="once">{text(c('لا، مرة واحدة','No, one time'))}</option><option value="monthly">{text(c('نعم، شهرياً','Yes, monthly'))}</option><option value="yearly">{text(c('نعم، سنوياً','Yes, yearly'))}</option></select></label></div>
         {salaryDraft.plannerType==='commitment' && <div className="aw-panel"><div className="aw-panel-heading"><h3>{text(c('إدارة تصنيفات الالتزامات','Manage commitment categories'))}</h3></div><div className="aw-form-grid"><input value={newCommitmentCategory} onChange={e=>setNewCommitmentCategory(e.target.value)} placeholder={text(c('اسم التصنيف الجديد','New category name'))}/><button type="button" className="aw-secondary" onClick={()=>{const name=newCommitmentCategory.trim();if(!name)return;if(commitmentCategories.some(item=>item.toLocaleLowerCase()===name.toLocaleLowerCase())){setNotice(text(c('هذا التصنيف موجود بالفعل.','This category already exists.')));return;}setCommitmentCategories(prev=>[...prev,name]);setSalaryDraft(prev=>({...prev,category:name}));setNewCommitmentCategory('');setNotice('');}}><Plus size={15}/>{text(c('إضافة تصنيف','Add category'))}</button></div><div className="aw-record-actions">{commitmentCategories.map(category=><span key={category} className="aw-status">{category}<button type="button" aria-label={text(c('حذف تصنيف ','Delete category '))+category} onClick={()=>{if(commitmentCategories.length===1){setNotice(text(c('يجب الاحتفاظ بتصنيف واحد على الأقل.','Keep at least one category.')));return;}setCommitmentCategories(prev=>prev.filter(item=>item!==category));if(salaryDraft.category===category)setSalaryDraft(prev=>({...prev,category:'أخرى'}));}}><Trash2 size={13}/></button></span>)}</div><p className="aw-footnote">{text(c('حذف التصنيف لا يحذف الالتزامات القديمة المسجلة به؛ يزيله فقط من قائمة الاختيار الجديدة.','Deleting a category does not delete existing commitments; it only removes it from future selections.'))}</p></div>}
        <div className="aw-form-grid"><label>{text(c('تاريخ البداية / الاستحقاق','Start / due date'))}<input type="date" value={salaryDraft.recurrence==='once'?salaryDraft.date:salaryDraft.startDate} onChange={e=>setSalaryDraft({...salaryDraft,date:e.target.value,startDate:e.target.value,dueDay:String(Number(e.target.value.slice(-2))||1)})}/></label><label>{text(c('يوم الاستحقاق من الشهر','Day of month'))}<input type="number" min="1" max="31" value={salaryDraft.dueDay} onChange={e=>setSalaryDraft({...salaryDraft,dueDay:e.target.value})} disabled={salaryDraft.recurrence==='once'}/></label></div>
        {salaryDraft.recurrence!=='once' && <label>{text(c('ينتهي التكرار في (اتركه فارغاً لو مستمر)','Repeat until (leave blank to continue)'))}<input type="date" value={salaryDraft.endDate} onChange={e=>setSalaryDraft({...salaryDraft,endDate:e.target.value})}/></label>}
        <div className="aw-form-grid"><label>{text(c('الأولوية','Priority'))}<select value={salaryDraft.priority} onChange={e=>setSalaryDraft({...salaryDraft,priority:e.target.value as 'essential'|'important'|'flexible'})}><option value="essential">{text(c('أساسي','Essential'))}</option><option value="important">{text(c('مهم','Important'))}</option><option value="flexible">{text(c('مرن / قابل للتأجيل','Flexible'))}</option></select></label><label>{text(c('الحالة','Status'))}<select value={salaryDraft.status} onChange={e=>setSalaryDraft({...salaryDraft,status:e.target.value})}>{salaryDraft.plannerType==='income'?<option value="received">{text(c('تم الاستلام','Received'))}</option>:<option value="paid">{text(c('مدفوع','Paid'))}</option>}<option value="expected">{text(c('متوقع / غير مدفوع','Expected / unpaid'))}</option></select></label></div>
        {salaryDraft.status==='paid' || salaryDraft.status==='received' ? <label>{text(c('تاريخ الاستلام / الدفع الفعلي','Actual received / payment date'))}<input type="date" value={salaryDraft.paidDate} onChange={e=>setSalaryDraft({...salaryDraft,paidDate:e.target.value})}/></label> : null}
        {((salaryDraft.plannerType==='income' && salaryDraft.status==='received') || (salaryDraft.plannerType==='commitment' && salaryDraft.status==='paid')) && <label>{text(c(salaryDraft.plannerType==='income'?'قيمة الدخل المستلمة فعلياً':'قيمة السداد الفعلية',salaryDraft.plannerType==='income'?'Actual amount received':'Actual amount paid'))}<input type="number" min="0" step="0.001" value={salaryDraft.actualAmount} onChange={e=>setSalaryDraft({...salaryDraft,actualAmount:e.target.value})} placeholder={salaryDraft.amount}/></label>}
        {((salaryDraft.plannerType==='income'&&salaryDraft.status==='received')||(salaryDraft.plannerType==='commitment'&&salaryDraft.status==='paid')) && <label>{text(c(salaryDraft.plannerType==='income'?'استلام في حساب / كاش':'السداد من حساب / كاش',salaryDraft.plannerType==='income'?'Deposit into bank / cash':'Pay from bank / cash'))}<select required value={salaryDraft.accountId ?? ''} onChange={e=>setSalaryDraft({...salaryDraft,accountId:e.target.value})}><option value="">{text(c('اختر الحساب','Select account'))}</option>{(all.money??[]).filter(item=>(item.kind==='bank'||item.kind==='cash')&&item.currency===salaryDraft.currency).map(item=><option key={item.id} value={item.id}>{item.title} · {item.currency}</option>)}</select></label>}
        <label>{text(c('مرتبط بـ (اختياري)','Related to (optional)'))}<input value={salaryDraft.related} onChange={e=>setSalaryDraft({...salaryDraft,related:e.target.value})} placeholder={text(c('اسم العقار أو الجهة أو الحساب','Property, entity, or account'))}/></label><label>{text(c('تفاصيل وملاحظات','Details & notes'))}<textarea rows={3} value={salaryDraft.details} onChange={e=>setSalaryDraft({...salaryDraft,details:e.target.value})}/></label>
        {notice && <p className="aw-notice" role="alert">{notice}</p>}<footer><button type="button" className="aw-secondary" onClick={()=>{setModal(false);setEditing(null);}}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ','Save'))}</button></footer>
      </form></div>}
      {salaryPaymentTarget && (() => {
        const fromAcc = salaryPaymentTarget.fromAccountId
          ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.fromAccountId)
          : undefined;
        const toAcc = salaryPaymentTarget.toAccountId
          ? bankAccountOptions.find(acc => acc.id === salaryPaymentTarget.toAccountId)
          : undefined;
        const destinationOptions = bankAccountOptions
          .filter(acc => acc.id !== salaryPaymentTarget.fromAccountId)
          .sort((a, b) => (isEgyptBankAccount(a) ? 0 : 1) - (isEgyptBankAccount(b) ? 0 : 1));
        const isTransfer = salaryPaymentTarget.mode === 'transfer';
        const isIncome = salaryPaymentTarget.targetType === 'income';
        const needsConverted = Boolean(
          isTransfer &&
            fromAcc &&
            toAcc &&
            fromAcc.currency.toUpperCase() !== toAcc.currency.toUpperCase(),
        );
        const computeAutoConverted = (amtStr: string, nextFrom?: BankAccountOption, nextTo?: BankAccountOption) => {
          const val = parseFlexibleNumber(amtStr);
          if (!nextFrom || !nextTo || !Number.isFinite(val) || val <= 0 || !egpToKwd || egpToKwd <= 0) return '';
          const fc = nextFrom.currency.toUpperCase();
          const tc = nextTo.currency.toUpperCase();
          if (fc === 'KWD' && tc === 'EGP') return String(Math.round(val / egpToKwd));
          if (fc === 'EGP' && tc === 'KWD') return (val * egpToKwd).toFixed(3);
          return '';
        };
        return (
          <div
            className="aw-backdrop"
            role="presentation"
            onMouseDown={e => {
              if (e.target === e.currentTarget) setSalaryPaymentTarget(null);
            }}
          >
            <form className="aw-modal" onSubmit={confirmSalaryPayment} dir={rtl ? 'rtl' : 'ltr'}>
              <header>
                <div>
                  <span className="aw-eyebrow">
                    {isIncome
                      ? text(c('تأكيد استلام الدخل', 'CONFIRM INCOME RECEIPT'))
                      : isTransfer
                        ? text(c('تحويل لمصر — تثبيت حركة بنكية', 'EGYPT BANK TRANSFER'))
                        : text(c('تأكيد السداد — مدفوع منين؟', 'CONFIRM PAYMENT SOURCE'))}
                  </span>
                  <h2>
                    {isIncome
                      ? text(c('مستلم في أي حساب؟', 'Deposit into which account?'))
                      : isTransfer
                        ? text(c('تحويل لبنك في مصر أولاً', 'Transfer to an Egypt bank first'))
                        : text(c('مدفوع منين؟', 'Paid from which account?'))}{' '}
                    — {salaryPaymentTarget.title}
                  </h2>
                </div>
                <button type="button" onClick={() => setSalaryPaymentTarget(null)} aria-label={text(c('إغلاق', 'Close'))}>
                  <X size={20} />
                </button>
              </header>

              {!isIncome && (
                <label>
                  {text(c('نوع الحركة في البنك', 'Bank transaction type'))}
                  <select
                    value={salaryPaymentTarget.mode}
                    onChange={e => {
                      const nextMode = e.target.value as 'expense' | 'transfer';
                      const nextTo =
                        nextMode === 'transfer'
                          ? toAcc ??
                            pickDefaultBankAccount(bankAccountOptions, {
                              preferredCurrency: 'EGP',
                              preferredCountry: 'EG',
                              excludeAccountId: salaryPaymentTarget.fromAccountId,
                            })
                          : undefined;
                      setSalaryPaymentTarget({
                        ...salaryPaymentTarget,
                        mode: nextMode,
                        toAccountId: nextTo?.id ?? '',
                        convertedAmount:
                          nextMode === 'transfer'
                            ? computeAutoConverted(salaryPaymentTarget.amount, fromAcc, nextTo ?? undefined)
                            : '',
                      });
                    }}
                  >
                    <option value="transfer">
                      {text(
                        c(
                          'تحويل إلى بنك آخر (مثال: تحويل لمصر قبل الصرف من جدول مصر)',
                          'Transfer to another bank (e.g. transfer to Egypt bank first)',
                        ),
                      )}
                    </option>
                    <option value="expense">
                      {text(c('مصروف مباشر من البنك / الكاش', 'Direct expense from bank / cash'))}
                    </option>
                  </select>
                </label>
              )}

              <label>
                {isIncome
                  ? text(c('الحساب المستلم فيه', 'Receiving bank / cash account'))
                  : isTransfer
                    ? text(c('تحويل من حساب (بنك الكويت)', 'Transfer from account (Kuwait bank)'))
                    : text(c('مدفوع من حساب / كاش', 'Paid from bank / cash account'))}
                <select
                  value={salaryPaymentTarget.fromAccountId}
                  onChange={e => {
                    const nextFromId = e.target.value;
                    const nextFrom = bankAccountOptions.find(acc => acc.id === nextFromId);
                    let nextToId = salaryPaymentTarget.toAccountId;
                    if (nextToId === nextFromId) {
                      const altTo = pickDefaultBankAccount(bankAccountOptions, {
                        preferredCurrency: 'EGP',
                        preferredCountry: 'EG',
                        excludeAccountId: nextFromId,
                      });
                      nextToId = altTo?.id ?? '';
                    }
                    const nextTo = bankAccountOptions.find(acc => acc.id === nextToId);
                    setSalaryPaymentTarget({
                      ...salaryPaymentTarget,
                      fromAccountId: nextFromId,
                      toAccountId: nextToId,
                      convertedAmount: isTransfer
                        ? computeAutoConverted(salaryPaymentTarget.amount, nextFrom, nextTo)
                        : '',
                    });
                  }}
                >
                  {bankAccountOptions.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.title} · {acc.currency}
                      {acc.country === 'EG' ? (rtl ? ' (مصر)' : ' (Egypt)') : acc.country === 'KW' ? (rtl ? ' (الكويت)' : ' (Kuwait)') : ''}
                    </option>
                  ))}
                  <option value="">
                    {text(c('بدون ربط بحساب (تحديث جدول الرواتب فقط)', 'No account link (update table only)'))}
                  </option>
                </select>
              </label>

              {isTransfer && salaryPaymentTarget.fromAccountId && (
                <label>
                  {text(c('إلى حساب (بنك في مصر)', 'To account (Egypt bank)'))}
                  <select
                    required
                    value={salaryPaymentTarget.toAccountId}
                    onChange={e => {
                      const nextToId = e.target.value;
                      const nextTo = bankAccountOptions.find(acc => acc.id === nextToId);
                      setSalaryPaymentTarget({
                        ...salaryPaymentTarget,
                        toAccountId: nextToId,
                        convertedAmount: computeAutoConverted(salaryPaymentTarget.amount, fromAcc, nextTo),
                      });
                    }}
                  >
                    <option value="">{text(c('اختر البنك المحوَّل إليه (في مصر)', 'Select destination bank (Egypt)'))}</option>
                    {destinationOptions.map(acc => (
                      <option key={acc.id} value={acc.id}>
                        {acc.title} · {acc.currency}
                        {isEgyptBankAccount(acc) ? (rtl ? ' (مصر)' : ' (Egypt)') : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {isTransfer && salaryPaymentTarget.fromAccountId && destinationOptions.length === 0 && (
                <p className="aw-notice" role="status">
                  {text(
                    c(
                      'لا يوجد حساب بنكي آخر في مصر للتحويل إليه بعد. أضف حساب البنك المصري من قسم الحسابات، أو غيّر نوع الحركة أعلاه إلى «مصروف مباشر».',
                      'No second bank account in Egypt found yet. Add your Egypt bank in Accounts, or switch the type above to Direct expense.',
                    ),
                  )}
                </p>
              )}

              <div className="aw-form-grid">
                <label>
                  {text(
                    c(
                      `المبلغ الفعلي (${fromAcc?.currency || salaryPaymentTarget.currency})`,
                      `Actual amount (${fromAcc?.currency || salaryPaymentTarget.currency})`,
                    ),
                  )}
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={salaryPaymentTarget.amount}
                    onChange={e => {
                      const val = e.target.value;
                      setSalaryPaymentTarget({
                        ...salaryPaymentTarget,
                        amount: val,
                        convertedAmount: isTransfer
                          ? computeAutoConverted(val, fromAcc, toAcc) || salaryPaymentTarget.convertedAmount
                          : '',
                      });
                    }}
                  />
                </label>
                <label>
                  {text(c('التاريخ الفعلي', 'Actual date'))}
                  <input
                    required
                    type="date"
                    value={salaryPaymentTarget.date}
                    onChange={e => setSalaryPaymentTarget({ ...salaryPaymentTarget, date: e.target.value })}
                  />
                </label>
              </div>

              {needsConverted && toAcc && (
                <label>
                  {text(
                    c(
                      `المبلغ الواصل إلى «${toAcc.title}» بعملة (${toAcc.currency})`,
                      `Amount credited to "${toAcc.title}" in (${toAcc.currency})`,
                    ),
                  )}
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={salaryPaymentTarget.convertedAmount}
                    onChange={e => setSalaryPaymentTarget({ ...salaryPaymentTarget, convertedAmount: e.target.value })}
                    placeholder={toAcc.currency === 'EGP' ? '0' : '0.000'}
                  />
                </label>
              )}

              <p className="aw-footnote">
                {!fromAcc
                  ? text(
                      c(
                        'لم تختر حساباً؛ سيتم تحديث حالة جدول الرواتب فقط دون تسجيل حركة بنكية.',
                        'No account selected; only the salary table status will be updated without a bank transaction.',
                      ),
                    )
                  : isTransfer && toAcc
                    ? text(
                        c(
                          `سيتم تثبيت حركة تحويل بنكي من «${fromAcc.title}» إلى «${toAcc.title}» أولاً، ثم عند الضغط على «مدفوع» داخل جدول مصر سيتم خصم المدفوعات من بنك مصر.`,
                          `A bank transfer from "${fromAcc.title}" to "${toAcc.title}" will be posted first; then marking items Paid inside the Egypt table will deduct payments from the Egypt bank.`,
                        ),
                      )
                    : isIncome
                      ? text(
                          c(
                            `سيتم تثبيت حركة إيراد وإضافة المبلغ تلقائياً إلى رصيد «${fromAcc.title}».`,
                            `An income transaction will be posted and added to "${fromAcc.title}" automatically.`,
                          ),
                        )
                      : text(
                          c(
                            `سيتم تثبيت حركة مصروف وخصم المبلغ تلقائياً من رصيد «${fromAcc.title}».`,
                            `An expense transaction will be posted and deducted from "${fromAcc.title}" automatically.`,
                          ),
                        )}
              </p>

              {notice && <p className="aw-notice" role="alert">{notice}</p>}
              <footer>
                <button type="button" className="aw-secondary" onClick={() => setSalaryPaymentTarget(null)}>
                  {text(c('إلغاء', 'Cancel'))}
                </button>
                <button type="submit" className="aw-primary">
                  <Check size={16} />
                  {isTransfer
                    ? text(c('تأكيد التحويل وتثبيت الحركة', 'Confirm & post transfer'))
                    : isIncome
                      ? text(c('تأكيد الاستلام وتثبيت الحركة', 'Confirm & post receipt'))
                      : text(c('تأكيد السداد وتثبيت الحركة', 'Confirm & post payment'))}
                </button>
              </footer>
            </form>
          </div>
        );
      })()}
    </section>;
  }
  if (section === 'reports') return <section className={'aw-workspace aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
    <header className="aw-hero"><div className="aw-icon"><Icon size={25}/></div><div className="aw-heading"><span className="aw-eyebrow">{text(cfg.eyebrow)}</span><h1>{text(cfg.title)}</h1><p>{text(cfg.description)}</p></div></header>
    <div className="aw-metrics"><article><span>{text(c('عدد السجلات','Records'))}</span><strong>{count}</strong></article><article><span>{text(c('حالات مكتملة','Completed'))}</span><strong>{paid}</strong></article><article><span>{text(c('سجلات قادمة','Upcoming'))}</span><strong>{records.filter(r => r.date >= today() && !['paid','done','completed'].includes(r.status)).length}</strong></article></div>
     <div className="aw-panel"><h2>{text(c('ملخص الحركة المالية الشخصية حسب العملة','Personal financial activity by currency'))}</h2>{Object.keys(moneyReportTotals).length ? <div className="aw-report-list">{Object.entries(moneyReportTotals).map(([currency, values]) => <div key={currency}><span><strong>{currency}</strong><small>{text(c('الدخل الشخصي','Personal income'))}: {currencyFormat(String(values.income),currency,language)} · {text(c('المصروفات الشخصية','Personal expenses'))}: {currencyFormat(String(values.expense),currency,language)}</small></span><strong>{text(c('الصافي: ','Net: '))}{currencyFormat(String(values.net),currency,language)}</strong></div>)}</div> : <p>{text(c('لا توجد حركات دخل أو مصروف شخصية لعرضها بعد.','No personal income or expense transactions have been recorded yet.'))}</p>}<p className="aw-footnote">{text(c('يشمل الدخل والمصروف الشخصي فقط، ويستبعد أموال الشركات والأمانات للغير وحركات الأشخاص والتحويلات بين الحسابات والحركات غير المصنفة.','Includes personal income and expenses only, excluding company funds, third-party custody, person ledgers, internal transfers, and unclassified entries.'))}</p></div>
     <div className="aw-panel"><h2>{text(c('أمانات وأموال للغير (التزامات مستبعدة من صافي الثروة)','Third-party custody & trusts (liabilities excluded from personal net worth)'))}</h2>{accountingLedgers.custodyLedgers.length ? <div className="aw-report-list">{accountingLedgers.custodyLedgers.map(item => <div key={`rep-cust-${item.counterpartyId}-${item.currency}`}><span><strong>{item.counterpartyName}</strong><small>{item.currency} · {text(c('المستلم: ','Received: '))}{currencyFormat(String(item.received),item.currency,language)} · {text(c('المردود/المصروف: ','Returned/spent: '))}{currencyFormat(String(item.returnedOrSpent),item.currency,language)}</small></span><strong>{text(c('المتبقي لهم: ','Remaining owed: '))}{currencyFormat(String(item.remainingBalance),item.currency,language)}</strong></div>)}</div> : <p>{text(c('لا توجد أمانات أو أموال للغير مسجلة حالياً.','No third-party custody balances recorded yet.'))}</p>}<p className="aw-footnote">{text(c('تظهر هذه الأرصدة كالتزامات للغير ولا تدخل ضمن الدخل الشخصي أو المصروف الشخصي أو صافي الثروة الشخصية.','Custody balances are tracked as third-party liabilities and never affect personal income, personal expenses, or personal net worth.'))}</p></div>
     <div className="aw-panel"><h2>{text(c('حسابات الشركات والجهات المستقلة','Independent company & entity accounts'))}</h2>{accountingLedgers.companyLedgers.length ? <div className="aw-report-list">{accountingLedgers.companyLedgers.map(item => <div key={`rep-comp-${item.counterpartyId}-${item.currency}`}><span><strong>{item.counterpartyName}</strong><small>{item.currency} · {text(c('وارد: ','Inflows: '))}{currencyFormat(String(item.inflows),item.currency,language)} · {text(c('صادر: ','Outflows: '))}{currencyFormat(String(item.outflows),item.currency,language)}</small></span><strong>{text(c('الرصيد المستقل: ','Independent balance: '))}{currencyFormat(String(item.balance),item.currency,language)}</strong></div>)}</div> : <p>{text(c('لا توجد حركات تخص شركات أو جهات مستقلة حتى الآن.','No independent company or entity transactions recorded yet.'))}</p>}<p className="aw-footnote">{text(c('أموال الشركات مفصولة محاسبياً بالكامل عن الدخل والمصروف وصافي الثروة الشخصية.','Company funds are fully isolated from personal income, expenses, and personal net worth.'))}</p></div>
     {accountingLedgers.personLedgers.length > 0 && <div className="aw-panel"><h2>{text(c('حسابات الأشخاص المرتبطة بكشوف الحساب','Person ledgers linked to statements'))}</h2><div className="aw-report-list">{accountingLedgers.personLedgers.map(item => <div key={`rep-pers-${item.counterpartyId}-${item.currency}`}><span><strong>{item.counterpartyName}</strong><small>{item.currency} · {text(c('وارد: ','Received: '))}{currencyFormat(String(item.received),item.currency,language)} · {text(c('صادر: ','Paid: '))}{currencyFormat(String(item.paid),item.currency,language)}</small></span><strong>{text(c('الصافي: ','Net: '))}{currencyFormat(String(item.netBalance),item.currency,language)}</strong></div>)}</div></div>}
     <div className="aw-panel"><h2>{text(c('التدفق النقدي الشهري','Monthly cash flow'))}</h2>{moneyMonthlyTotals.length ? <div className="aw-report-list">{moneyMonthlyTotals.map(item=><div key={item.month+'-'+item.currency}><span><strong>{item.month} · {item.currency}</strong><small>{text(c('الدخل: ','Income: '))}{currencyFormat(String(item.income),item.currency,language)} · {text(c('المصروفات: ','Expenses: '))}{currencyFormat(String(item.expense),item.currency,language)}</small></span><strong>{text(c('صافي الشهر: ','Monthly net: '))}{currencyFormat(String(item.income-item.expense),item.currency,language)}</strong></div>)}</div> : <p>{text(c('ستظهر النتائج بعد تسجيل حركات مالية مؤرخة.','Monthly results will appear after dated financial transactions are recorded.'))}</p>}<p className="aw-footnote">{text(c('يعرض آخر 18 مجموعة شهر/عملة من الحركات الشخصية الفعلية، دون جمع عملات مختلفة أو احتساب التحويلات أو الأمانات أو أموال الشركات.','Shows the latest 18 month/currency groups of personal transactions, excluding transfers, custody, and company funds.'))}</p></div>
     <div className="aw-panel"><h2>{text(c('مطابقة أرصدة الحسابات','Account balance reconciliation'))}</h2>{accountReconciliation.length ? <div className="aw-report-list">{accountReconciliation.map(item=><div key={item.currency}><span><strong>{item.currency}</strong><small>{text(c('رصيد افتتاحي: ','Opening: '))}{currencyFormat(String(item.opening),item.currency,language)} · {text(c('دخل مرتبط: ','Linked income: '))}{currencyFormat(String(item.linkedIncome),item.currency,language)} · {text(c('مصروف مرتبط: ','Linked expenses: '))}{currencyFormat(String(item.linkedExpense),item.currency,language)}</small></span><strong>{text(c('الرصيد الحالي: ','Current balance: '))}{currencyFormat(String(item.ending),item.currency,language)}<small className="aw-footnote">{text(c('فرق المطابقة: ','Reconciliation difference: '))}{currencyFormat(String(item.difference),item.currency,language)}</small></strong></div>)}</div> : <p>{text(c('أضف حسابًا بنكيًا أو نقديًا لعرض المطابقة.','Add a bank or cash account to view reconciliation.'))}</p>}<p className="aw-footnote">{text(c('تُطابق الأرصدة على مستوى الحسابات والحركات المرتبطة بها. التحويلات بين الحسابات لا تغيّر إجمالي الرصيد، والحركات غير المرتبطة بحساب تظهر منفصلة أدناه.','Balances are reconciled across accounts and their linked transactions. Transfers do not change the combined balance; unlinked transactions are shown separately below.'))}</p></div>
     <div className="aw-panel"><h2>{text(c('حركات غير مرتبطة بحساب','Transactions not linked to an account'))}</h2>{Object.keys(unlinkedMoneyTotals).length ? <div className="aw-report-list">{Object.entries(unlinkedMoneyTotals).map(([currency,values])=><div key={currency}><span><strong>{currency}</strong><small>{text(c('دخل: ','Income: '))}{currencyFormat(String(values.income),currency,language)} · {text(c('مصروف: ','Expenses: '))}{currencyFormat(String(values.expense),currency,language)}</small></span><strong>{currencyFormat(String(values.income-values.expense),currency,language)}</strong></div>)}</div> : <p>{text(c('كل حركات الدخل والمصروف مرتبطة بحساب أو لا توجد حركات بعد.','All income and expense entries are linked to accounts, or no transactions have been recorded yet.'))}</p>}</div>
     <div className="aw-panel"><h2>{text(c('الحركة حسب التصنيف والعملة','Activity by category and currency'))}</h2>{Object.keys(moneyCategoryTotals).length ? <div className="aw-report-list">{Object.entries(moneyCategoryTotals).map(([key,values])=>{const [currency,category]=key.split('|||');return <div key={key}><span><strong>{category}</strong><small>{currency} · {text(c('دخل: ','Income: '))}{currencyFormat(String(values.income),currency,language)} · {text(c('مصروف: ','Expenses: '))}{currencyFormat(String(values.expense),currency,language)}</small></span><strong>{currencyFormat(String(values.income-values.expense),currency,language)}</strong></div>;})}</div> : <p>{text(c('ستظهر التصنيفات بعد تسجيل حركات مالية.','Categories will appear after recording financial transactions.'))}</p>}</div>
     <div className="aw-panel"><h2>{text(c('ملخص السجلات حسب الموديول','Records by module'))}</h2><div className="aw-report-list">{(Object.keys(config) as ModuleSection[]).filter(k => !['reports','settings'].includes(k)).map(k => <div key={k}><span>{text(config[k].title)}</span><strong>{(all[k] ?? []).length}</strong></div>)}</div></div>
  </section>;
  return <section className={'aw-workspace aw-' + cfg.accent + (section === 'commitments' ? ' cm-workspace' : '')} dir={rtl ? 'rtl' : 'ltr'}>
    {section === 'commitments' ? (() => {
      const currentMonth = today().slice(0, 7);
      const allOccurrences = commitmentGroups.flatMap(g => g.occurrences);
      const summaryTotals = computeCommitmentSummaryTotals(
        allOccurrences.map(item => ({
          currency: item.record.currency || 'KWD',
          amount: parseFlexibleNumber(item.amount || 0),
          remainingAmount: typeof item.remainingAmount === 'number' ? item.remainingAmount : parseFlexibleNumber(item.amount || 0),
          status: item.status,
          month: (item.date || '').slice(0, 7),
        })),
        currentMonth,
      );
      const thisMonthByCurrency = summaryTotals.thisMonthByCurrency;
      const futureUnpaidByCurrency = summaryTotals.futureUnpaidByCurrency;
      const fallbackUnpaidByCurrency = Object.keys(futureUnpaidByCurrency).length
        ? futureUnpaidByCurrency
        : summaryTotals.totalUnpaidByCurrency;
      const fmtBannerTotal = (map: Record<string, number>) => {
        const entries = Object.entries(map).filter(([, val]) => val > 0.0001);
        if (!entries.length) return '0 KWD';
        return entries
          .map(([cur, val]) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 2 : 0 }).format(val)} ${cur}`)
          .join(' · ');
      };
      return <>
        <div className="cm-summary-banner" role="region" aria-label={text(c('ملخص الالتزامات','Obligations summary'))}>
          <div className="cm-summary-col">
            <span className="cm-summary-label">{text(c('إجمالي التزامات قادمة:','Upcoming obligations:'))}</span>
            <strong className="cm-summary-value">{fmtBannerTotal(fallbackUnpaidByCurrency)}</strong>
          </div>
          <div className="cm-summary-divider" aria-hidden="true"><span /></div>
          <div className="cm-summary-col">
            <span className="cm-summary-label">{text(c('إجمالي التزامات هذا الشهر:','This month obligations:'))}</span>
            <strong className="cm-summary-value">{fmtBannerTotal(thisMonthByCurrency)}</strong>
          </div>
        </div>
        <div className="cm-controls-row">
          <div className="cm-filter-pills" role="tablist" aria-label={text(c('تصفية الالتزامات','Filter commitments'))}>
            <button type="button" role="tab" aria-selected={commitmentFilter === 'all'} className={'cm-filter-btn' + (commitmentFilter === 'all' ? ' is-active' : '')} onClick={() => setCommitmentFilter('all')}>{text(c('الكل','All'))}</button>
            <button type="button" role="tab" aria-selected={commitmentFilter === 'property'} className={'cm-filter-btn' + (commitmentFilter === 'property' ? ' is-active' : '')} onClick={() => setCommitmentFilter('property')}>{text(c('عقاري','Property'))}</button>
            <button type="button" role="tab" aria-selected={commitmentFilter === 'other'} className={'cm-filter-btn' + (commitmentFilter === 'other' ? ' is-active' : '')} onClick={() => setCommitmentFilter('other')}>{text(c('أخرى','Other'))}</button>
          </div>
          <div className="cm-controls-actions">
            <button type="button" className={'cm-search-toggle' + (commitmentSearchOpen || query ? ' is-active' : '')} aria-label={text(c('بحث','Search'))} onClick={() => { setCommitmentSearchOpen(prev => { if (prev) setQuery(''); return !prev; }); }}>
              <Search size={16} />
            </button>
            <button type="button" className="cm-add-btn" onClick={openCreate}>
              <Plus size={16} />
              <span>{text(cfg.action)}</span>
            </button>
          </div>
        </div>
        {(commitmentSearchOpen || query) && <div className="aw-toolbar cm-search-bar"><label className="aw-search"><Search size={16}/><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث في الالتزامات...','Search commitments...'))}/></label>{query && <button type="button" className="cm-search-clear" onClick={() => setQuery('')} aria-label={text(c('مسح البحث','Clear search'))}><X size={14}/></button>}</div>}
      </>;
    })() : section === 'installments' ? (() => {
      const completionPct = count > 0 ? Math.round((paid / count) * 100) : 0;
      const ringRadius = 31;
      const ringCircumference = 2 * Math.PI * ringRadius;
      const ringDashOffset = ringCircumference * (1 - completionPct / 100);
      const currencyFlag = (cur: string) => cur === 'EGP' ? '🇪🇬' : cur === 'KWD' ? '🇰🇼' : cur === 'SAR' ? '🇸🇦' : cur === 'AED' ? '🇦🇪' : cur === 'USD' ? '🇺🇸' : cur === 'EUR' ? '🇪🇺' : cur === 'GBP' ? '🇬🇧' : '💱';
      const currencyEntries = Object.entries(totals).filter(([, amount]) => amount > 0.0001);
      const primaryCur = currencyEntries.find(([cur]) => cur === 'KWD') || currencyEntries[0];
      const fmtCompactMetric = (val: number, cur: string) => new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 3 : 0 }).format(val);
      return <>
        <section className="ins-plan-card" aria-label={text(c('خطة الالتزامات','Obligations plan'))}>
          <div className="ins-plan-top">
            <div className="ins-plan-title-group">
              <h1>{text(c('خطة الالتزامات','Obligations Plan'))}</h1>
              <span className="ins-plan-brand">AAMALY - YOUR LIFE IN BALANCE</span>
            </div>
            <div className="ins-progress-ring" aria-label={`${completionPct}%`}>
              <svg viewBox="0 0 74 74" className="ins-ring-svg" aria-hidden="true">
                <defs>
                  <linearGradient id="insBronzeRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#6D4B28" />
                    <stop offset="55%" stopColor="#B89060" />
                    <stop offset="100%" stopColor="#D7B88E" />
                  </linearGradient>
                </defs>
                <circle cx="37" cy="37" r={ringRadius} className="ins-ring-track" />
                <circle
                  cx="37"
                  cy="37"
                  r={ringRadius}
                  className="ins-ring-fill"
                  stroke="url(#insBronzeRingGrad)"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                />
              </svg>
              <div className="ins-ring-center">
                <span className="ins-ring-eq" aria-hidden="true">=</span>
                <strong>{completionPct}%</strong>
                <small>{primaryCur ? primaryCur[0] : 'KWD'}</small>
              </div>
            </div>
          </div>
          <div className="ins-seg-tabs" role="tablist" aria-label={text(c('تصفية الجداول','Filter schedules'))}>
            <button type="button" role="tab" aria-selected={installmentsFilter === 'all'} className={'ins-seg-btn' + (installmentsFilter === 'all' ? ' is-active' : '')} onClick={() => setInstallmentsFilter('all')}>{text(c('الكل','All'))}</button>
            <button type="button" role="tab" aria-selected={installmentsFilter === 'property'} className={'ins-seg-btn' + (installmentsFilter === 'property' ? ' is-active' : '')} onClick={() => setInstallmentsFilter('property')}>{text(c('عقاري','Property'))}</button>
            <button type="button" role="tab" aria-selected={installmentsFilter === 'other'} className={'ins-seg-btn' + (installmentsFilter === 'other' ? ' is-active' : '')} onClick={() => setInstallmentsFilter('other')}>{text(c('أقساط وجمعيات','Other'))}</button>
          </div>
        </section>

        <header className="ins-hero-banner">
          <div className="ins-hero-copy">
            <h2>{text(c('جدول الأقساط','Installment Schedules'))}</h2>
            <p>{text(c('أنشئ جدولاً بقيمة إجمالية وأقساط مستقلة، مع معالجة مختلفة لآخر قسط عند الحاجة.','Create a schedule with a total value and independent installments, with custom handling for the final payment.'))}</p>
          </div>
          <div className="ins-hero-action-row">
            <button type="button" className="ins-create-btn" onClick={openCreate}>
              <Plus size={17} strokeWidth={2.4} />
              <span>{text(c('إنشاء جدول التزامات جديد','Create new schedule'))}</span>
            </button>
          </div>
        </header>

        <section className="ins-metrics-strip" aria-label={text(c('ملخص الأقساط','Installments summary'))}>
          <span className="ins-metrics-kicker">{text(c('المبالغ المسجلة حسب العملة','Recorded amounts by currency'))}</span>
          <div className="ins-metrics-body">
            <div className="ins-metric-stat">
              <strong>{count}</strong>
              <span>{text(c('إجمالي السجلات','Total records'))}</span>
            </div>
            <div className="ins-metric-stat is-bronze">
              <strong>{paid}</strong>
              <span>{text(c('المكتمل','Completed'))}</span>
            </div>
            <div className="ins-metric-currencies">
              {currencyEntries.length ? currencyEntries.map(([cur, amount]) => (
                <div key={cur} className="ins-cur-row">
                  <span className="ins-cur-flag" aria-hidden="true">{currencyFlag(cur)}</span>
                  <span className="ins-cur-code">{cur}</span>
                  <strong>{fmtCompactMetric(amount, cur)}</strong>
                </div>
              )) : <span className="ins-cur-empty">—</span>}
            </div>
          </div>
        </section>
      </>;
    })() : section === 'money' ? (() => {
      const currencyFlag = (cur: string) => cur === 'EGP' ? '🇪🇬' : cur === 'KWD' ? '🇰🇼' : cur === 'SAR' ? '🇸🇦' : cur === 'AED' ? '🇦🇪' : cur === 'USD' ? '🇺🇸' : cur === 'EUR' ? '🇪🇺' : cur === 'GBP' ? '🇬🇧' : '💱';
      const activeAccounts = records.filter(r => !r.isDemo && (r.kind === 'bank' || r.kind === 'cash'));
      const totalsByCurrency: Record<string, number> = {};
      for (const acc of activeAccounts) {
        const cur = acc.currency || 'KWD';
        const bal = availableBalances[acc.id] ?? parseFlexibleNumber(acc.openingBalance ?? acc.amount ?? 0);
        totalsByCurrency[cur] = (totalsByCurrency[cur] ?? 0) + bal;
      }
      const currencyEntries = Object.entries(totalsByCurrency);
      return <>
        <header className="fc-header">
          <div className="fc-header-copy">
            <span className="fc-eyebrow">{text(c('إدارة الحسابات والسيولة','ACCOUNTS & LIQUIDITY'))}</span>
            <h1>{text(c('الحسابات','Accounts'))}</h1>
            <p>{text(c('تابع حساباتك البنكية والنقدية وأرصدتها الحالية وحركاتها حسب العملة.','Track your bank and cash accounts, current balances, and linked activity by currency.'))}</p>
          </div>
          <div className="fc-header-actions">
            {activeAccounts.length > 1 && (
              <button
                type="button"
                className={'fc-icon-toggle' + (moneySearchOpen || query ? ' is-active' : '')}
                aria-label={text(c('بحث في الحسابات','Search accounts'))}
                onClick={() => setMoneySearchOpen(prev => { if (prev) setQuery(''); return !prev; })}
              >
                <Search size={16} />
              </button>
            )}
            <button type="button" className="fc-add-btn" onClick={openCreate}>
              <Plus size={16} strokeWidth={2.3} />
              <span>{text(cfg.action)}</span>
            </button>
          </div>
        </header>

        <WarbaStatementImporter
          language={language}
          accounts={(all.money ?? [])
            .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
            .map(row => ({
              id: row.id,
              title: row.title,
              accountNumber: row.accountNumber,
              currency: row.currency || 'KWD',
              currentBalance: availableBalances[row.id] ?? parseFlexibleNumber(row.openingBalance ?? row.amount ?? 0),
            }))}
          existingMoneyRows={(all.money ?? []) as unknown as FinanceRecord[]}
          existingPeopleRows={(all.people ?? []) as unknown as FinanceRecord[]}
          expenseCategories={moneyCategories.expense}
          incomeCategories={moneyCategories.income}
          classificationMemory={statementMemory}
          onCreateCategory={handleCreateMoneyCategory}
          onCreateEntity={handleCreateEntity}
          onImport={({ statement, selectedAccountId: chosenAccountId, reviewRows }) => {
            const importResult = applyStatementImport({
              statement,
              selectedAccountId: chosenAccountId,
              reviewRows,
              existingMoneyRows: (all.money ?? []) as unknown as FinanceRecord[],
              existingPeopleRows: (all.people ?? []) as unknown as FinanceRecord[],
              expenseCategories: moneyCategories.expense,
              incomeCategories: moneyCategories.income,
              memory: statementMemory,
            });
            if (!importResult.error) {
              setAll(previous => ({
                ...previous,
                money: importResult.nextMoneyRows as unknown as RecordItem[],
                people: importResult.nextPeopleRows as unknown as RecordItem[],
              }));
              setMoneyCategories({
                expense: importResult.nextExpenseCategories,
                income: importResult.nextIncomeCategories,
              });
              setStatementMemory(importResult.nextMemory);
              if (importResult.accountId) setSelectedAccountId(importResult.accountId);
            }
            return importResult;
          }}
        />
        {activeAccounts.length > 0 && (
          <section className="fc-summary-strip" aria-label={text(c('ملخص السيولة حسب العملة','Liquidity summary by currency'))}>
            <div className="fc-summary-count">
              <span>{text(c('الحسابات النشطة','Active accounts'))}</span>
              <strong>{activeAccounts.length}</strong>
            </div>
            <div className="fc-summary-currencies">
              {currencyEntries.map(([cur, total]) => (
                <div key={cur} className="fc-summary-cur-item">
                  <span className="fc-cur-flag" aria-hidden="true">{currencyFlag(cur)}</span>
                  <strong dir="ltr">{formatCardMoney(total, cur)}</strong>
                </div>
              ))}
            </div>
          </section>
        )}

        {(moneySearchOpen || query) && (
          <div className="aw-toolbar fc-search-bar">
            <label className="aw-search">
              <Search size={16} />
              <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث باسم البنك أو المحفظة...','Search by bank or wallet...'))} />
            </label>
            {query && <button type="button" className="cm-search-clear" onClick={() => setQuery('')} aria-label={text(c('مسح البحث','Clear search'))}><X size={14} /></button>}
          </div>
        )}
      </>;
    })() : section === 'goals' ? (() => {
      const renderCurrencyMap = (map: Record<string, number>) => {
        const entries = Object.entries(map);
        if (!entries.length) return '—';
        return entries.map(([cur, val], idx) => (
          <Fragment key={cur}>
            {idx > 0 ? ' · ' : null}
            <bdi dir="ltr">{currencyFormat(String(val), cur, language)}</bdi>
          </Fragment>
        ));
      };
      const totalRecordedEntries = Object.entries(totals);
      return <div className="gp-shell">
        <header className="gp-hero">
          <div className="gp-hero-top">
            <div className="gp-hero-icon" aria-hidden="true"><Target size={25}/></div>
            <div className="gp-hero-copy">
              <span className="gp-hero-kicker">{text(cfg.eyebrow)}</span>
              <h1>{text(cfg.title)}</h1>
              <p>{text(cfg.description)}</p>
            </div>
          </div>
          <div className="gp-hero-footer">
            <button type="button" className="gp-hero-cta" onClick={openCreate}>
              <Plus size={17}/>
              <span>{text(cfg.action)}</span>
            </button>
          </div>
        </header>

        <section className="gp-kpi-grid" aria-label={text(c('ملخص الأهداف المالية','Financial goals summary'))}>
          <div className="gp-kpi-stack">
            <article className="gp-kpi-mini">
              <span className="gp-kpi-mini-icon" aria-hidden="true"><List size={16}/></span>
              <span className="gp-kpi-mini-label">{text(c('إجمالي السجلات','Total records'))}: <strong>{count}</strong></span>
            </article>
            <article className="gp-kpi-mini">
              <span className="gp-kpi-mini-icon" aria-hidden="true"><CheckCircle2 size={16}/></span>
              <span className="gp-kpi-mini-label">{text(c('المكتمل','Completed'))}: <strong>{paid}</strong></span>
            </article>
          </div>
          <article className="gp-kpi-total">
            <span>{text(c('إجمالي القيم المسجلة','Total recorded value'))}</span>
            <strong>
              {totalRecordedEntries.length
                ? totalRecordedEntries.map(([cur, amount], idx) => (
                    <Fragment key={cur}>
                      {idx > 0 ? ' · ' : null}
                      <bdi dir="ltr">{currencyFormat(String(amount), cur, language)}</bdi>
                    </Fragment>
                  ))
                : '—'}
            </strong>
          </article>
        </section>

        <div className="gp-search-row">
          <label className="gp-search-box">
            <Search size={18}/>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث في السجلات...','Search records...'))}/>
            {query && (
              <button type="button" className="gp-search-clear" onClick={() => setQuery('')} aria-label={text(c('مسح البحث','Clear search'))}>
                <X size={14}/>
              </button>
            )}
          </label>
          <span className="gp-search-count" dir="ltr">{visible.length}/{count}</span>
        </div>

        {notice && <p className="aw-notice" role="status">{notice}</p>}

        <section className="gp-planner">
          <div className="gp-planner-head">
            <span className="gp-planner-icon" aria-hidden="true"><BarChart2 size={18}/></span>
            <h2>{text(c('المخطط الذكي للأهداف','Smart goal planner'))}</h2>
          </div>
          <p className="gp-planner-desc">{text(c(
            goalPlanning.egpConsolidatedToKwd
              ? 'يعتمد على متوسط خطة الراتب والالتزامات والأقساط خلال 12 شهراً (بما فيها التزامات مصر المحوّلة بسعر الصرف الحالي)، ويوزّع الفائض الحقيقي حسب الأولوية والموعد المطلوب.'
              : 'يعتمد على متوسط خطة الراتب والالتزامات والأقساط خلال 12 شهراً، ويوزّع الفائض الحقيقي حسب أولوية كل هدف وقرب موعده. كل عملة تُحسب بشكل مستقل.',
            goalPlanning.egpConsolidatedToKwd
              ? 'Based on your 12-month average salary, commitments, and installments (including EGP obligations converted at the live exchange rate), allocating real surplus by priority and target date.'
              : 'Based on your 12-month average salary, commitments, and installments, allocating real surplus by priority and deadline urgency. Each currency is planned separately.'
          ))}</p>

          <div className="gp-stat-pair">
            <article className="gp-stat-box">
              <span>{text(c('متوسط الدخل الشهري (12 شهراً)','Avg. monthly income (12 mo)'))}</span>
              <strong>{renderCurrencyMap(goalPlanning.horizonIncome)}</strong>
            </article>
            <article className="gp-stat-box">
              <span>{text(c('متوسط الالتزامات والأقساط شهرياً (12 شهراً)','Avg. monthly obligations & installments (12 mo)'))}</span>
              <strong>{renderCurrencyMap(goalPlanning.horizonObligations)}</strong>
            </article>
          </div>

          <div className="gp-surplus-banner">
            <span className="gp-surplus-label">
              <CheckCircle2 size={17} aria-hidden="true"/>
              <span>{text(c('الفائض الشهري الحقيقي القابل للتوزيع','Real monthly surplus available to allocate'))}</span>
            </span>
            <strong className="gp-surplus-value">{renderCurrencyMap(goalPlanning.surplus)}</strong>
          </div>

          <div className="gp-summary-rows">
            <div className="gp-summary-row">
              <span>{text(c('الأرصدة النقدية الحالية (غير مضافة للفائض)','Current cash balances (not added to surplus)'))}</span>
              <strong>{renderCurrencyMap(goalPlanning.cash)}</strong>
            </div>
            <div className="gp-summary-row">
              <span>{text(c('الكاش المتاح بعد احتياطي الطوارئ','Deployable cash after emergency reserve'))}</span>
              <strong>{renderCurrencyMap(goalPlanning.deployableCash)}</strong>
            </div>
          </div>

          {goalPlanConfirmation && <p className="gp-plan-status is-good" role="status" aria-live="polite">✓ {goalPlanConfirmation}</p>}
          {goalPlanning.plans.length ? (
            <div className="gp-plan-list">
              {goalPlanning.plans.map(plan => (
                <article className="gp-plan-item" key={plan.goal.id}>
                  <div className="gp-plan-item-head">
                    <div className="gp-plan-item-title">
                      <h3>{plan.goal.title}</h3>
                      <span className="gp-plan-meta">
                        {text(c('الإنجاز','Progress'))}: {plan.progressPercent.toFixed(1)}% · {text(c('المدخر','Saved'))}: <bdi dir="ltr">{currencyFormat(String(plan.saved),plan.currency,language)}</bdi> · {text(c('المتبقي','Remaining'))}: <bdi dir="ltr">{currencyFormat(String(plan.remaining),plan.currency,language)}</bdi>
                      </span>
                    </div>
                    <div className="gp-plan-suggested">
                      <span>{text(c('المقترح شهرياً','Suggested monthly'))}</span>
                      <strong><bdi dir="ltr">{currencyFormat(String(plan.monthlyAmount),plan.currency,language)}</bdi></strong>
                    </div>
                  </div>
                  <div className="gp-progress-track" aria-hidden="true">
                    <span style={{ width: `${Math.min(100, Math.max(0, plan.progressPercent))}%` }}/>
                  </div>
                  <p className="gp-plan-details">
                    {text(c('الأولوية','Priority'))}: {text(c(plan.goal.priority==='essential'?'أساسي':plan.goal.priority==='flexible'?'مرن':'مهم',plan.goal.priority==='essential'?'Essential':plan.goal.priority==='flexible'?'Flexible':'Important'))}
                    {plan.deadline ? ' · '+text(c('الموعد المطلوب','Target date'))+': '+plan.deadline : ' · '+text(c('لا يوجد موعد مستهدف','No target date'))}
                    {plan.monthsLeft ? ' · '+text(c('المطلوب شهرياً','Required monthly'))+': ' : ''}{plan.monthsLeft ? <bdi dir="ltr">{currencyFormat(String(plan.requiredMonthly),plan.currency,language)}</bdi> : null}
                    {plan.completion ? ' · '+text(c('الإنجاز المتوقع بالمقترح','Projected completion'))+': '+plan.completion.toLocaleDateString(rtl?'ar-KW':'en-KW') : ''}
                  </p>
                  <p className={'gp-plan-status' + (plan.remaining <= 0 ? ' is-done' : plan.deadline && !plan.deadlineFeasible ? ' is-risk' : ' is-good')}>
                    {plan.remaining <= 0 ? text(c('تم الوصول إلى الهدف','Target reached')) : plan.deadline && !plan.deadlineFeasible
                      ? <>{text(c('معرض للتأخير؛ يلزم زيادة الادخار الشهري بمقدار ','At risk; monthly savings need to increase by '))}<bdi dir="ltr">{currencyFormat(String(plan.shortfallMonthly),plan.currency,language)}</bdi></>
                      : plan.deadline ? text(c('الموعد قابل للتحقيق وفق التوزيع المقترح','Target date is feasible with the proposed allocation')) : text(c('موعد الإنجاز تقديري لعدم تحديد موعد مستهدف','Completion date is estimated because no deadline was set'))}
                  </p>
                  <label className="gp-start-date-field">{text(c('تاريخ بداية الادخار','Savings start date'))}<input type="date" value={goalPlanStartDates[plan.goal.id] || today()} onChange={event => setGoalPlanStartDates(prev => ({ ...prev, [plan.goal.id]: event.target.value }))}/></label>
                  <div className="gp-custom-amount-field">
                    <label>{text(c('مبلغ الادخار الشهري من اختيارك','Your own monthly savings amount'))}
                      <input type="number" min="0" step={plan.currency === 'KWD' ? '0.001' : '0.01'} inputMode="decimal"
                        value={goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || '')}
                        onChange={event => setGoalPlanMonthlyAmounts(prev => ({ ...prev, [plan.goal.id]: event.target.value }))}
                        placeholder={String(plan.monthlyAmount || 0)}/>
                    </label>
                    <small>{text(c('تقدر تختار مبلغ أقل أو أكبر من المقترح. تاريخ الإنجاز هيتحسب تلقائياً حسب المبلغ.','Choose an amount below or above the suggestion. The estimated completion date updates automatically.'))}</small>
                    {(() => {
                      const customAmount = parseFlexibleNumber(goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || 0));
                      const customMonths = customAmount > 0 ? Math.ceil(plan.remaining / customAmount) : null;
                      const customOption: SmartGoalOption = { tier: 'balanced', upfrontFromCash: 0, monthlyContribution: customAmount, months: customMonths, estimatedCompletion: customMonths === null ? null : shiftYearMonth((goalPlanStartDates[plan.goal.id] || today()).slice(0, 7), Math.max(0, customMonths - 1)) };
                      const customEnd = goalOptionCompletionDate(customOption, goalPlanStartDates[plan.goal.id] || today());
                      return <small className="gp-custom-completion">{text(c('الإنجاز المتوقع بالمبلغ المختار: ','Estimated completion with your amount: '))}{customEnd ? new Date(customEnd + 'T12:00:00').toLocaleDateString(rtl ? 'ar-KW' : 'en-KW', { day: 'numeric', month: 'long', year: 'numeric' }) : text(c('أدخل مبلغاً أكبر من صفر','Enter an amount above zero'))}</small>;
                    })()}
                    <button type="button" className="gp-adopt-btn is-primary"
                      disabled={parseFlexibleNumber(goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || 0)) <= 0 || plan.remaining <= 0}
                      onClick={() => {
                        const customAmount = parseFlexibleNumber(goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || 0));
                        const customMonths = Math.ceil(plan.remaining / customAmount);
                        const startDate = goalPlanStartDates[plan.goal.id] || today();
                        const customOption: SmartGoalOption = { tier: 'balanced', upfrontFromCash: 0, monthlyContribution: customAmount, months: customMonths, estimatedCompletion: shiftYearMonth(startDate.slice(0, 7), Math.max(0, customMonths - 1)) };
                        adoptGoalPlan(plan, customOption, startDate);
                      }}>
                      {text(c('اعتماد المبلغ الذي اخترته','Adopt my chosen amount'))}
                    </button>
                  </div>
                  <div className="gp-plan-options-summary">
                    {plan.options.map((opt) => (
                      <div className="gp-option-line" key={opt.tier}>
                        <strong>{text(c(opt.tier==='comfortable'?'المريحة':opt.tier==='cash_boosted'?'المعززة':'المتوازنة',opt.tier==='comfortable'?'Comfortable':opt.tier==='cash_boosted'?'Cash-boosted':'Balanced'))}:</strong>{' '}
                        <bdi dir="ltr">{currencyFormat(String(opt.monthlyContribution),plan.currency,language)}</bdi>/{text(c('شهر','mo'))}
                        {opt.upfrontFromCash > 0 ? <> (+<bdi dir="ltr">{currencyFormat(String(opt.upfrontFromCash),plan.currency,language)}</bdi> {text(c('دفعة كاش','upfront'))})</> : null}
                        {' · '}{text(c('ينتهي متوقعاً','Est. completion'))}: {goalOptionCompletionDate(opt, goalPlanStartDates[plan.goal.id] || today())
                          ? new Date(goalOptionCompletionDate(opt, goalPlanStartDates[plan.goal.id] || today()) + 'T12:00:00').toLocaleDateString(rtl ? 'ar-KW' : 'en-KW', { day: 'numeric', month: 'long', year: 'numeric' })
                          : text(c('غير محدد لعدم وجود فائض','Not available: no surplus'))}
                        {opt.estimatedCompletion && plan.deadline ? (opt.estimatedCompletion <= plan.deadline.slice(0,7)
                          ? ' · ' + text(c('قبل الموعد المطلوب','Before deadline'))
                          : ' · ' + text(c('بعد الموعد المطلوب','After deadline'))) : ''}
                      </div>
                    ))}
                  </div>
                  <div className="gp-plan-actions">
                    {plan.options.map(option => (
                      <button
                        key={option.tier}
                        type="button"
                        className={'gp-adopt-btn' + (option.tier === 'balanced' ? ' is-primary' : '')}
                        disabled={option.monthlyContribution<=0&&option.upfrontFromCash<=0}
                        onClick={()=>adoptGoalPlan(plan,option,goalPlanStartDates[plan.goal.id] || today())}
                      >
                        {text(c('اعتماد ','Adopt '))}{text(c(option.tier==='comfortable'?'المريحة':option.tier==='cash_boosted'?'المعززة':'المتوازنة',option.tier==='comfortable'?'comfortable':option.tier==='cash_boosted'?'cash-boosted':'balanced'))}
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="gp-empty-note">{text(c('أضف هدفاً مالياً نشطاً لعرض خطة الادخار.','Add an active financial goal to see a savings plan.'))}</p>
          )}
          <p className="gp-footnote">{text(c('الخطة اقتراحية فقط. الرصيد النقدي لا يُضاف للفائض حتى لا يُحتسب مرتين، ولا يتم تحويل أموال أو تعديل السجلات تلقائياً. حدّث خانة المدخر حالياً بعد تسجيل ادخارك الفعلي.','This is a proposal only. Cash balances are kept separate from monthly surplus to avoid double counting. No transfers or records are changed automatically. Update the saved amount after recording actual savings.'))}</p>
        </section>
      </div>;
    })() : section === 'wealth' && selectedAssetId ? null : <>
      <header className="aw-hero">
        <div className="aw-icon"><Icon size={25}/></div>
        <div className="aw-heading"><span className="aw-eyebrow">{text(cfg.eyebrow)}</span><h1>{text(cfg.title)}</h1><p>{text(cfg.description)}</p></div>
        {section === 'wealth' ? (
          <div className="aw-hero-actions">
            <button type="button" className="aw-import-trigger" onClick={() => setShowPropertyImporter(true)}>
              <FileSpreadsheet size={16}/>
              <span>{text(c('استيراد من إكسل','Import Excel'))}</span>
            </button>
            <button type="button" className="aw-primary aw-head-action" onClick={openCreate}>
              <Plus size={17}/>
              <span>{text(cfg.action)}</span>
            </button>
          </div>
        ) : (
          <button type="button" className="aw-primary aw-head-action" onClick={openCreate}><Plus size={17}/>{text(cfg.action)}</button>
        )}
      </header>
      {section === 'wealth' && showPropertyImporter && (
        <div
          className="aw-backdrop imp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={text(c('استيراد عقار من إكسل','Import property from Excel'))}
          onMouseDown={e => { if (e.target === e.currentTarget) setShowPropertyImporter(false); }}
        >
          <div className="imp-modal-shell" dir={rtl ? 'rtl' : 'ltr'}>
            <PropertyExcelImporter
              language={language}
              onClose={() => setShowPropertyImporter(false)}
              onImport={({ asset, installments }) => {
                const nextAll: Record<string, RecordItem[]> = {
                  ...all,
                  wealth: [asset, ...(all.wealth || [])],
                  installments: [...installments, ...(all.installments || [])],
                };
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAll));
                } catch { /* fallback to effect persistence */ }
                setAll(nextAll);
                setShowPropertyImporter(false);
                setQuery('');
                setSelectedAssetId(asset.id);
                setNotice(text(c(
                  `تم استيراد العقار «${asset.title}» وربط ${installments.length} قسط.`,
                  `Imported property "${asset.title}" with ${installments.length} linked installments.`
                )));
              }}
              onOpenSchedule={(scheduleId) => {
                setShowPropertyImporter(false);
                onOpenInstallmentsSchedule?.(scheduleId);
              }}
              onViewAsset={(assetId) => {
                setShowPropertyImporter(false);
                setSelectedAssetId(assetId);
                requestAnimationFrame(() => {
                  assetDetailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                });
              }}
            />
          </div>
        </div>
      )}
      {section === 'wealth' ? <div className="aw-metrics"><article><span>{text(c('عدد الأصول','Assets'))}</span><strong>{records.filter(r=>!r.isDemo&&r.status!=='disposed').length}</strong></article><article><span>{text(c('القيمة السوقية لنصيبك من الأصول','Your share of current asset values'))}</span><strong>{Object.keys(wealthTotals).length?Object.entries(wealthTotals).map(([cur,value])=>currencyFormat(String(value),cur,language)).join(' · '):'—'}</strong></article><article><span>{text(c('الأرصدة النقدية والبنكية','Cash & bank balances'))}</span><strong>{Object.keys(wealthCashTotals).length?Object.entries(wealthCashTotals).map(([cur,value])=>currencyFormat(String(value),cur,language)).join(' · '):'—'}</strong></article><article><span>{text(c('الالتزامات المتبقية','Outstanding liabilities'))}</span><strong>{Object.keys(wealthLiabilities).length?Object.entries(wealthLiabilities).map(([cur,value])=>currencyFormat(String(value),cur,language)).join(' · '):'—'}</strong></article>{Object.keys(accountingLedgers.nonPersonalCashByCurrency).length > 0 && <article><span>{text(c('أمانات وأموال غير شخصية (مستبعدة)','Non-personal custody & company funds (excluded)'))}</span><strong>{Object.entries(accountingLedgers.nonPersonalCashByCurrency).map(([cur,value])=>currencyFormat(String(value),cur,language)).join(' · ')}</strong></article>}<article className="aw-total"><span>{text(c('صافي الثروة الشخصية','Personal net worth'))}</span><strong>{Object.keys(wealthNetWorth).length?Object.entries(wealthNetWorth).map(([cur,value])=>currencyFormat(String(value),cur,language)).join(' · '):'—'}</strong></article></div> : <div className="aw-metrics"><article><span>{text(c('إجمالي السجلات','Total records'))}</span><strong>{count}</strong></article><article><span>{text(c('المكتمل','Completed'))}</span><strong>{paid}</strong></article><article className="aw-total"><span>{text(c('القيم المسجلة حسب العملة','Recorded amounts by currency'))}</span><strong>{Object.keys(totals).length ? Object.entries(totals).map(([cur, amount]) => currencyFormat(String(amount), cur, language)).join(' · ') : '—'}</strong></article></div>}
      <div className="aw-toolbar"><label className="aw-search"><Search size={17}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث في السجلات...','Search records...'))}/></label><span>{visible.length} / {count}</span></div>
    </>}
    {!(section === 'wealth' && selectedAssetId) && section !== 'goals' && notice && <p className="aw-notice" role="status">{notice}</p>}
    {section === 'wealth' && selectedAssetId && (() => {
      const asset = (all.wealth ?? []).find(item => item.id === selectedAssetId);
      if (!asset) return null;
      const isPropertyAsset = asset.assetType === 'property';
      const normalizedTitle = asset.title.trim().toLowerCase();
      const propertyScheduleRows = (all.installments ?? []).filter(row => !row.isDemo && row.scheduleType === 'property');
      const byAssetId = propertyScheduleRows.filter(row => row.assetId === asset.id);
      // A schedule can contain legacy/imported rows without assetId even when other
      // rows in the same schedule are linked directly to this property. Resolve the
      // whole schedule by scheduleId so the property ledger cannot show stale/missing
      // payment states for those rows.
      const linkedScheduleIds = new Set(byAssetId.map(row => row.scheduleId || row.id));
      const legacyTitleRows = propertyScheduleRows.filter(row =>
        !row.assetId &&
        ((row.related || '').trim().toLowerCase() === normalizedTitle ||
          (row.title || '').trim().toLowerCase() === normalizedTitle)
      );
      const linkedRows = byAssetId.length
        ? propertyScheduleRows.filter(row =>
            row.assetId === asset.id || linkedScheduleIds.has(row.scheduleId || row.id)
          )
        : legacyTitleRows;
      const sortedLinkedRows = linkedRows.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      const linkedHead = sortedLinkedRows[0];
      const linkedScheduleId = linkedHead ? (linkedHead.scheduleId ?? linkedHead.id) : '';
      const linkedGroup = linkedHead ? { id: linkedScheduleId, rows: sortedLinkedRows, head: linkedHead } : null;
      const propertyFinancials = computePropertyFinancials(asset, linkedRows);
      const ownershipPct = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100')));
      const share = ownershipPct / 100;
      const assetAmountNum = parseFlexibleNumber(asset.amount || 0);
      const ownerShareValue = assetAmountNum * share;
      const remaining = isPropertyAsset
        ? propertyFinancials.ownerLiability
        : linkedRows.length
          ? linkedRows.reduce((sum, row) => {
              const ownerRemaining = computeInstallmentOwnerAmounts(
                row as unknown as FinanceRecord,
                share,
              ).ownerRemaining;
              return sumMoneyValues([sum, ownerRemaining]);
            }, 0)
          : Math.max(0, parseFlexibleNumber(asset.liabilityAmount || 0)) * share;

      const cur = asset.currency || linkedHead?.currency || 'EGP';
      const curUnit = cur === 'EGP' ? text(c('جنيه','EGP')) : cur === 'KWD' ? text(c('د.ك','KWD')) : cur;
      const fmtCompact = (val: number | string) => {
        const n = typeof val === 'number' ? val : parseFlexibleNumber(val);
        const formatted = new Intl.NumberFormat('en-US', {
          maximumFractionDigits: cur === 'KWD' ? 3 : 0,
          minimumFractionDigits: cur === 'KWD' ? 3 : 0,
        }).format(Number.isFinite(n) ? n : 0);
        return `${formatted} ${curUnit}`;
      };

      const displayArea = asset.area || linkedHead?.area || '';
      const displayAreaNum = parseFlexibleNumber(displayArea || 0);
      const rawDisplayPpm = asset.pricePerMeter || linkedHead?.pricePerMeter || '';
      const effectivePricePerMeter = parseFlexibleNumber(rawDisplayPpm || 0) > 0
        ? parseFlexibleNumber(rawDisplayPpm)
        : (displayAreaNum > 0 && propertyFinancials.propertyValue > 0
            ? propertyFinancials.propertyValue / displayAreaNum
            : 0);
      const displayPricePerMeter = effectivePricePerMeter > 0 ? String(Math.round(effectivePricePerMeter * 100) / 100) : '';

      const isSharedAsset = share < 0.9999;
      const propUnitVal = propertyFinancials.propertyValue;
      const propTotalCost = linkedRows.length > 0 ? propertyFinancials.totalCost : sumMoneyValues([propUnitVal, propertyFinancials.maintenanceDeposit, propertyFinancials.adminFees, propertyFinancials.insuranceFee]);
      const propPaidVal = propertyFinancials.totalPaid;
      const propRemainingVal = linkedRows.length > 0 ? propertyFinancials.totalRemaining : Math.max(0, propTotalCost - propPaidVal);

      const displayUnitVal = isSharedAsset ? Math.round(propUnitVal * share * 1000) / 1000 : propUnitVal;
      const displayTotalCost = isSharedAsset ? propertyFinancials.ownerTotalCost : propTotalCost;
      const displayPaidVal = isSharedAsset ? propertyFinancials.ownerTotalPaid : propPaidVal;
      const displayRemainingVal = isSharedAsset ? propertyFinancials.ownerLiability : propRemainingVal;
      const completionPct = Math.min(100, Math.round((displayPaidVal / Math.max(1, displayTotalCost)) * 100));

      const downPaymentAmountVal = propertyFinancials.downPayment;
      const displayDownPaymentVal = Math.round(downPaymentAmountVal * share * 1000) / 1000;
      const downPaidVal = propertyFinancials.downPaymentPaid > 0;
      const downDateVal = linkedHead?.downPaymentDate || asset.downPaymentDate || '';
      const downMethodVal = linkedHead?.downPaymentPaymentMethod || asset.downPaymentPaymentMethod || '';
      const downNotesVal = linkedHead?.downPaymentNotes || asset.downPaymentNotes || '';
      const maintDepositVal = propertyFinancials.maintenanceDeposit;
      const displayMaintDepositVal = Math.round(maintDepositVal * share * 1000) / 1000;
      const maintDateVal = linkedHead?.maintenanceDate || asset.maintenanceDate || '';
      const maintStatusVal = linkedHead?.maintenanceDepositStatus || asset.maintenanceDepositStatus || 'upcoming';
      const adminFeesVal = propertyFinancials.adminFees;
      const adminFeesPaidVal = propertyFinancials.adminFeesPaid > 0;
      const insuranceVal = propertyFinancials.insuranceFee;
      const insurancePaidVal = propertyFinancials.insurancePaid > 0;

      const hasAreaInTitle = Boolean(displayArea) && asset.title.includes(String(displayArea));
      const heroTitle = isPropertyAsset && displayArea && !hasAreaInTitle
        ? `${asset.title} – ${displayArea} ${text(c('م²','m²'))}`
        : asset.title;

      const todayIso = today();
      const hasExplicitMaintenanceRow = sortedLinkedRows.some(r => r.rowType === 'maintenance');
      const rawLedgerRows = [
        ...(isPropertyAsset && downPaymentAmountVal > 0 ? [{
          id: '__down-payment__',
          title: text(c('مقدم العقار','Property down payment')),
          amount: String(downPaymentAmountVal),
          currency: cur,
          date: downDateVal,
          status: downPaidVal ? 'paid' : 'upcoming',
          paidDate: downPaidVal ? downDateVal : '',
          paymentMethod: downMethodVal,
          kind: 'down',
        }] : []),
        ...(isPropertyAsset && adminFeesVal > 0 ? [{
          id: '__admin-fees__',
          title: text(c('المصاريف الإدارية للعقار','Property administrative fees')),
          amount: String(adminFeesVal),
          currency: cur,
          date: linkedHead?.adminFeesDate || asset.adminFeesDate || linkedHead?.date || asset.date || '',
          status: adminFeesPaidVal ? 'paid' : 'upcoming',
          paidDate: adminFeesPaidVal ? (linkedHead?.adminFeesDate || asset.adminFeesDate || linkedHead?.date || '') : '',
          paymentMethod: linkedHead?.accountName || '',
          kind: 'property-charge',
        }] : []),
        ...(isPropertyAsset && insuranceVal > 0 ? [{
          id: '__insurance-fee__',
          title: text(c('تأمين العقار','Property insurance')),
          amount: String(insuranceVal),
          currency: cur,
          date: linkedHead?.insuranceDate || asset.insuranceDate || linkedHead?.date || asset.date || '',
          status: insurancePaidVal ? 'paid' : 'upcoming',
          paidDate: insurancePaidVal ? (linkedHead?.insuranceDate || asset.insuranceDate || linkedHead?.date || '') : '',
          paymentMethod: linkedHead?.accountName || '',
          kind: 'property-charge',
        }] : []),
        ...sortedLinkedRows.map(row => ({ ...row, kind: row.rowType === 'maintenance' ? 'maintenance-row' : 'installment' })),
        ...(isPropertyAsset && maintDepositVal > 0 && !hasExplicitMaintenanceRow ? [{
          id: '__maintenance-deposit__',
          title: text(c('وديعة الصيانة','Maintenance deposit')),
          amount: String(maintDepositVal),
          currency: cur,
          date: maintDateVal,
          status: maintStatusVal,
          paidDate: maintStatusVal === 'paid' ? maintDateVal : '',
          paymentMethod: '',
          kind: 'maintenance',
        }] : []),
      ] as (RecordItem & { kind: string })[];

      let unitRunningRemaining = isPropertyAsset
        ? displayUnitVal
        : sortedLinkedRows.reduce((s, r) => s + computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share).ownerAmount, 0);
      const completionState = computePropertyCompletionState(propertyFinancials);
      const computedRows = rawLedgerRows.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((row, index) => {
        const isSynthetic = row.kind === 'down' || row.kind === 'property-charge' || row.kind === 'maintenance';
        const ownerState = isSynthetic
          ? null
          : computeInstallmentPaymentState(row as unknown as FinanceRecord, share, todayIso, workspaceSalaryDay);
        const fullAmount = ownerState ? ownerState.fullAmount : parseFlexibleNumber(row.amount);
        const amount = ownerState ? ownerState.ownerAmount : Math.round(fullAmount * share * 1000) / 1000;
        const ownerPaid = ownerState ? ownerState.ownerPaid : (row.status === 'paid' ? amount : 0);
        const ownerRemaining = ownerState ? ownerState.ownerRemaining : (row.status === 'paid' ? 0 : amount);
        const partnerRemaining = ownerState ? ownerState.partnerRemaining : 0;
        const isMaintenance = row.kind === 'maintenance' || row.kind === 'maintenance-row';
        const isExtraCharge = row.kind === 'property-charge';
        const isPaid = ownerState ? ownerState.isOwnerPaid : row.status === 'paid';
        const isFullyPaid = ownerState ? ownerState.isFullyPaid : isPaid;
        const isPartial = ownerState ? ownerState.isOwnerPartial : false;
        const isOverdue = !isPaid && !isPartial && Boolean(row.date) && row.date < todayIso;
        let remainingAfter: number;
        if (isPropertyAsset && (isMaintenance || isExtraCharge)) {
          remainingAfter = isPaid ? 0 : ownerRemaining;
        } else {
          unitRunningRemaining = Math.max(0, Math.round((unitRunningRemaining - amount) * 1000) / 1000);
          remainingAfter = unitRunningRemaining;
        }
        return { row, index, amount, fullAmount, ownerPaid, ownerRemaining, partnerRemaining, remainingAfter, isPaid, isFullyPaid, isPartial, isOverdue, isMaintenance, isExtraCharge };
      });
      const paidRowsCount = computedRows.filter(item => item.isPaid).length;
      const unpaidRowsCount = computedRows.length - paidRowsCount;
      const filteredRows = computedRows.filter(item =>
        ledgerFilter === 'all' ? true : ledgerFilter === 'paid' ? item.isPaid : !item.isPaid
      );
      const displayedAmountTotal = filteredRows.reduce((sum, item) => sum + item.amount, 0);
      const closingRemaining = filteredRows.reduce((sum, item) => sum + (item.isPaid ? 0 : item.ownerRemaining), 0);
      const isWholePropertySettled = completionState.isPropertyFullyPaid;

      const handleExportAssetPdf = () => void createAndShareTablePdf({
        title: asset.title,
        subtitle: text(c('تقرير تفاصيل العقار والأقساط المرتبطة','Property details & linked installments report')) + (isSharedAsset ? ` · ${text(c(`نصيبك ${ownershipPct}%`,`Your share ${ownershipPct}%`))}` : '') + ' · ' + today(),
        summaryMetrics: [
          { label: text(c(isPropertyAsset ? (isSharedAsset ? `نصيبك من الشقة (${ownershipPct}%)` : 'قيمة الشقة دون الوديعة') : (isSharedAsset ? `نصيبك (${ownershipPct}%)` : 'القيمة المسجلة'), isPropertyAsset ? (isSharedAsset ? `Your unit share (${ownershipPct}%)` : 'Unit value (excl. deposit)') : (isSharedAsset ? `Your share (${ownershipPct}%)` : 'Recorded value'))), value: fmtCompact(isPropertyAsset ? displayUnitVal : (isSharedAsset ? ownerShareValue : assetAmountNum)), tone: 'ink' },
          ...(isPropertyAsset ? [{ label: text(c('المدفوع','Paid')), value: fmtCompact(displayPaidVal), tone: 'bronze' as const }] : []),
          { label: text(c('المتبقي','Remaining')), value: fmtCompact(isPropertyAsset ? displayRemainingVal : remaining), tone: 'bronze' },
          ...(displayArea ? [{ label: text(c('المساحة م²','Area m²')), value: `${displayArea} ${text(c('م²','m²'))}`, tone: 'ink' as const }] : []),
          ...(effectivePricePerMeter > 0 ? [{ label: text(c('سعر المتر','Price per m²')), value: fmtCompact(effectivePricePerMeter), tone: 'bronze' as const }] : []),
        ],
        headers: [text(c('البند / القسط','Item / Installment')), text(c('التاريخ','Date')), text(c(isSharedAsset ? `نصيبك (${ownershipPct}%)` : 'المبلغ', isSharedAsset ? `Your share (${ownershipPct}%)` : 'Amount')), text(c('الحالة','Status'))],
        rows: [
          { kind: 'section', cells: [text(c('بيانات الأصل','Asset specifications'))] },
          { cells: [text(c('القيمة السوقية المسجلة','Recorded market value')), asset.valuationDate || '—', currencyFormat(asset.amount, cur, language), cur] },
          ...(isSharedAsset ? [{ cells: [text(c('نسبة ملكيتك','Your ownership share')), '—', `${ownershipPct}% (${fmtCompact(ownerShareValue)})`, cur] }] : []),
          ...(effectivePricePerMeter > 0 ? [{ cells: [text(c('سعر المتر دون الوديعة','Price per m²')), '—', fmtCompact(effectivePricePerMeter), cur] }] : []),
          ...(displayMaintDepositVal > 0 ? [{ cells: [text(c('وديعة الصيانة','Maintenance deposit')), maintDateVal || '—', fmtCompact(displayMaintDepositVal), text(c(maintStatusVal === 'paid' ? 'مدفوع' : 'متبقي', maintStatusVal === 'paid' ? 'Paid' : 'Unpaid'))] }] : []),
          ...(computedRows.length ? [
            { kind: 'section' as const, cells: [text(c('جدول الأقساط والتحصيل','Installment & collection ledger'))] },
            ...computedRows.map(({ row, amount, isPaid, isOverdue }) => ({
              cells: [row.title, row.date || '—', fmtCompact(amount), text(c(isPaid ? 'مدفوع' : isOverdue ? 'متأخر' : 'مستحق', isPaid ? 'Paid' : isOverdue ? 'Overdue' : 'Due'))],
            })),
          ] : []),
        ],
        statusColIndex: 3,
        filename: 'aamaly-asset-' + today() + '.pdf',
        shareTitle: 'Aamaly asset details PDF',
        rtl,
      }).catch(() => setNotice(text(c('تعذر إنشاء ملف PDF للأصل.','Could not create the asset PDF.'))));

      const handleExportAssetExcel = () => {
        const sheets: StyledExcelSheetSpec[] = [
          {
            name: rtl ? 'بيانات الأصل' : 'Asset',
            title: asset.title,
            subtitle: text(c('تقرير تفاصيل الأصل','Asset details report')) + (isSharedAsset ? ` · ${ownershipPct}%` : '') + ' · ' + today(),
            headers: [text(c('البيان','Item')), text(c('القيمة','Value'))],
            rows: [
              [text(c('اسم الأصل','Asset name')), asset.title],
              [text(c('القيمة المسجلة','Recorded value')), parseFlexibleNumber(asset.amount)],
              [text(c('نسبة ملكيتك','Your ownership %')), `${ownershipPct}%`],
              [text(c('العملة','Currency')), cur],
              [text(c('المساحة م²','Area m²')), parseFlexibleNumber(displayArea || 0)],
              [text(c('سعر المتر','Price per m²')), parseFlexibleNumber(displayPricePerMeter || 0)],
              ...(isPropertyAsset ? [
                [text(c('المقدم','Down payment')), displayDownPaymentVal],
                [text(c('وديعة الصيانة','Maintenance deposit')), displayMaintDepositVal],
                [text(c('الإجمالي شامل الوديعة','Total incl. deposit')), displayTotalCost],
                [text(c('المدفوع','Paid')), displayPaidVal],
              ] : []),
              [text(c('المتبقي','Remaining')), isPropertyAsset ? displayRemainingVal : remaining],
              [text(c('عدد الأقساط المرتبطة','Linked installments')), sortedLinkedRows.length],
            ],
            colWidths: [28, 26],
          },
          {
            name: rtl ? 'الأقساط المرتبطة' : 'Linked installments',
            title: asset.title + ' — ' + text(c('الأقساط المرتبطة','Linked installments')),
            subtitle: `${cur} · ${isSharedAsset ? `${ownershipPct}% · ` : ''}${today()}`,
            headers: [text(c('اسم القسط','Installment')),text(c('تاريخ الاستحقاق','Due date')),text(c(isSharedAsset ? `نصيبك (${ownershipPct}%)` : 'المبلغ', isSharedAsset ? `Your share (${ownershipPct}%)` : 'Amount')),text(c('العملة','Currency')),text(c('الحالة','Status')),text(c('تاريخ الدفع','Payment date'))],
            rows: sortedLinkedRows.map(row => {
              const info = computeInstallmentOwnerAmounts(row as unknown as FinanceRecord, share);
              return [row.title,row.date,info.ownerAmount,row.currency,text(c(info.isOwnerPaid?'مدفوع':row.status==='overdue'?'متأخر':'مستحق',info.isOwnerPaid?'Paid':row.status==='overdue'?'Overdue':'Due')),row.paidDate||''];
            }),
            totalsRow: sortedLinkedRows.length ? [text(c('الإجمالي','Total')), `${sortedLinkedRows.length}`, sortedLinkedRows.reduce((s,r)=>s+computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share).ownerAmount,0), cur, '', ''] : undefined,
            colWidths: [34, 16, 18, 10, 14, 16],
            statusColIndex: 4,
          },
        ];
        void shareStyledExcel(sheets, 'aamaly-asset-' + today() + '.xlsx', 'Aamaly asset details', rtl).catch(() => setNotice(text(c('تعذر مشاركة ملف Excel. حاول مرة أخرى.','Could not share the Excel file. Please try again.'))));
      };

      return <div ref={assetDetailRef} className="sch-page" dir={rtl ? 'rtl' : 'ltr'}>
        <header className="sch-hero">
          <div className="sch-hero-arch" aria-hidden="true" />
          <div className="sch-hero-top">
            <button type="button" className="sch-back-btn" onClick={() => setSelectedAssetId(null)}>
              {text(c('← رجوع للأصول','← Back to assets'))}
            </button>
            <div className="sch-hero-edit-group">
              <button type="button" className="sch-chip-btn" onClick={() => openEdit(asset)}>
                <Pencil size={13} /><span>{text(c('تعديل الأصل','Edit asset'))}</span>
              </button>
              {linkedGroup && (
                <>
                  <button type="button" className="sch-chip-btn" onClick={() => openEditSchedule(linkedGroup)}>
                    <Pencil size={13} /><span>{text(c('تعديل الجدول','Edit schedule'))}</span>
                  </button>
                  <button type="button" className="sch-chip-btn" onClick={() => addInstallmentToSchedule(linkedGroup)}>
                    <Plus size={13} /><span>{text(c('إضافة قسط','Add row'))}</span>
                  </button>
                </>
              )}
            </div>
          </div>
          <h1 className="sch-hero-title">{heroTitle}</h1>
          <div className="sch-hero-exports">
            <button type="button" className="sch-export-btn" onClick={handleExportAssetExcel}>
              {text(c('تصدير Excel','Export Excel'))}
            </button>
            <button type="button" className="sch-export-btn" onClick={handleExportAssetPdf}>
              {text(c('تصدير PDF','Export PDF'))}
            </button>
          </div>
        </header>

        {notice && <p className="aw-notice" role="status">{notice}</p>}

        {isSharedAsset && (
          <div className="sch-share-banner" role="note">
            <strong>{text(c(`نصيبك في هذا الأصل: ${ownershipPct}%`, `Your ownership share: ${ownershipPct}%`))}</strong>
            <span>{text(c(
              `جميع الأقساط والمبالغ المعروضة محسوبة حسب نصيبك فقط (إجمالي قيمة الأصل ${fmtCompact(isPropertyAsset ? propUnitVal : assetAmountNum)}).`,
              `All installments and totals below reflect your share only (full asset value ${fmtCompact(isPropertyAsset ? propUnitVal : assetAmountNum)}).`
            ))}</span>
          </div>
        )}

        <section className="sch-kpi-row" aria-label={text(c('ملخص العقار','Property summary'))}>
          {isPropertyAsset ? (
            <>
              <article className="sch-kpi-card is-remaining">
                <span>{text(c(isSharedAsset ? 'المتبقي من نصيبك' : 'المتبقي', isSharedAsset ? 'Your remaining' : 'Remaining'))}</span>
                <strong>{fmtCompact(displayRemainingVal)}</strong>
              </article>
              <article className="sch-kpi-card is-paid">
                <span>{text(c(isSharedAsset ? 'المدفوع من نصيبك' : 'المدفوع', isSharedAsset ? 'Your paid share' : 'Paid'))}</span>
                <strong>{fmtCompact(displayPaidVal)}</strong>
              </article>
              <article className="sch-kpi-card is-total">
                <span>{text(c(isSharedAsset ? `نصيبك (${ownershipPct}%) دون الوديعة` : 'قيمة الشقة دون الوديعة', isSharedAsset ? `Your share (${ownershipPct}%) excl. deposit` : 'Unit value (excl. deposit)'))}</span>
                <strong>{fmtCompact(displayUnitVal)}</strong>
              </article>
            </>
          ) : (
            <>
              <article className="sch-kpi-card is-remaining">
                <span>{text(c('الالتزامات المتبقية','Remaining liability'))}</span>
                <strong>{fmtCompact(remaining)}</strong>
              </article>
              <article className="sch-kpi-card is-paid">
                <span>{text(c('صافي نصيبك','Net equity'))}</span>
                <strong>{fmtCompact(Math.max(0, ownerShareValue - remaining))}</strong>
              </article>
              <article className="sch-kpi-card is-total">
                <span>{text(c(isSharedAsset ? `نصيبك السوقي (${ownershipPct}%)` : 'القيمة السوقية', isSharedAsset ? `Your market share (${ownershipPct}%)` : 'Market value'))}</span>
                <strong>{fmtCompact(isSharedAsset ? ownerShareValue : assetAmountNum)}</strong>
              </article>
            </>
          )}
        </section>

        {isPropertyAsset ? (
          <section className="sch-section-card sch-property-box">
            <div className="sch-section-head">
              <h2>{text(c('بيانات العقار','Property details'))}</h2>
              <button type="button" className="sch-head-edit-link" onClick={() => linkedGroup ? openEditSchedule(linkedGroup) : openEdit(asset)}>
                <Pencil size={12} /><span>{text(c('تعديل','Edit'))}</span>
              </button>
            </div>
            <div className="sch-property-grid">
              <div className="sch-specs-card">
                <div className="sch-specs-group">
                  <div className="sch-spec-row"><span>{text(c('المساحة','Area'))}</span><strong>{displayArea ? `${displayArea} ${text(c('م²','m²'))}` : '—'}</strong></div>
                  <div className="sch-spec-row"><span>{text(c(isSharedAsset ? `نصيبك (${ownershipPct}%) دون الوديعة` : 'قيمة الشقة دون الوديعة', isSharedAsset ? `Your share (${ownershipPct}%) excl. deposit` : 'Unit price excl. deposit'))}</span><strong>{fmtCompact(displayUnitVal)}</strong></div>
                  {isSharedAsset && <div className="sch-spec-row"><span>{text(c('قيمة الشقة بالكامل (100%)','Full unit value (100%)'))}</span><strong>{fmtCompact(propUnitVal)}</strong></div>}
                  <div className="sch-spec-row"><span>{text(c('سعر المتر دون الوديعة','Price per m²'))}</span><strong>{effectivePricePerMeter > 0 ? fmtCompact(effectivePricePerMeter) : '—'}</strong></div>
                  <div className="sch-spec-row"><span>{text(c(isSharedAsset ? `نصيبك من وديعة الصيانة (${ownershipPct}%)` : 'وديعة الصيانة', isSharedAsset ? `Your maintenance share (${ownershipPct}%)` : 'Maintenance deposit'))}</span><strong>{fmtCompact(displayMaintDepositVal)}</strong></div>
                  <div className="sch-spec-row is-bold"><span>{text(c(isSharedAsset ? `إجمالي نصيبك شامل الوديعة` : 'الإجمالي شامل الوديعة', isSharedAsset ? 'Your total incl. deposit' : 'Total incl. deposit'))}</span><strong>{fmtCompact(displayTotalCost)}</strong></div>
                  {assetAmountNum > 0 && Math.abs(assetAmountNum - propUnitVal) > 1 && (
                    <div className="sch-spec-row"><span>{text(c('القيمة السوقية الحالية','Current market value'))}</span><strong>{fmtCompact(assetAmountNum)}</strong></div>
                  )}
                  {asset.purchaseAmount && parseFlexibleNumber(asset.purchaseAmount) > 0 && Math.abs(parseFlexibleNumber(asset.purchaseAmount) - propUnitVal) > 1 && (
                    <div className="sch-spec-row"><span>{text(c('سعر الشراء الأصلي','Original purchase price'))}</span><strong>{fmtCompact(asset.purchaseAmount)}</strong></div>
                  )}
                </div>
                <div className="sch-specs-divider" />
                <div className="sch-specs-group">
                  <div className="sch-spec-row"><span>{text(c(isSharedAsset ? `نصيبك من المقدم (${ownershipPct}%)` : 'المقدم', isSharedAsset ? `Your down payment (${ownershipPct}%)` : 'Down payment'))}</span><strong>{fmtCompact(displayDownPaymentVal)}</strong></div>
                  <div className="sch-spec-row"><span>{text(c('حالة المقدم','Down payment status'))}</span><strong>{downPaidVal ? text(c('مدفوع','Paid')) : text(c('متوقع','Upcoming'))}</strong></div>
                  <div className="sch-spec-row"><span>{text(c('تاريخ دفع المقدم','Down payment date'))}</span><strong dir="ltr">{downDateVal || '—'}</strong></div>
                  <div className="sch-spec-row"><span>{text(c('تاريخ وديعة الصيانة','Maintenance date'))}</span><strong dir="ltr">{maintDateVal || '—'}</strong></div>
                  {isSharedAsset && (
                    <>
                      <div className="sch-spec-row"><span>{text(c('نسبة ملكيتك','Your ownership'))}</span><strong>{ownershipPct}% ({fmtCompact(ownerShareValue)})</strong></div>
                      {asset.partnerName && <div className="sch-spec-row"><span>{text(c('الشريك','Partner'))}</span><strong>{asset.partnerName}</strong></div>}
                    </>
                  )}
                  {asset.rentalIncomeMonthly && <div className="sch-spec-row"><span>{text(c('الإيجار الشهري المتوقع','Expected monthly rent'))}</span><strong>{fmtCompact(asset.rentalIncomeMonthly)}</strong></div>}
                  {asset.valuationDate && <div className="sch-spec-row"><span>{text(c('تاريخ آخر تقييم','Last valuation date'))}</span><strong dir="ltr">{asset.valuationDate}</strong></div>}
                  {asset.valuationSource && <div className="sch-spec-row"><span>{text(c('مصدر التقييم','Valuation source'))}</span><strong>{asset.valuationSource}</strong></div>}
                </div>
              </div>

              <div className="sch-side-stack">
                <div className="sch-progress-card">
                  <div className="sch-progress-head">
                    <span>{text(c('نسبة السداد','Payment progress'))}</span>
                    <strong>{completionPct}%</strong>
                  </div>
                  <div className="sch-progress-track">
                    <div className="sch-progress-fill" style={{ width: `${completionPct}%` }} />
                  </div>
                  <div className="sch-progress-meta">
                    <div><small>{text(c('المدفوع','Paid'))}</small><strong>{paidRowsCount} / {computedRows.length}</strong></div>
                    <div><small>{text(c('المتبقي','Unpaid'))}</small><strong>{unpaidRowsCount}</strong></div>
                    <div><small>{text(c('الحساب','Account'))}</small><strong>{linkedHead?.accountName || text(c('غير مربوط','Unlinked'))}</strong></div>
                  </div>
                </div>

                <div className="sch-downpayment-card">
                  <div className="sch-dp-banner">
                    <span>{text(c(isSharedAsset ? `نصيبك من المقدم (${ownershipPct}%)` : 'المقدم', isSharedAsset ? `Your down payment (${ownershipPct}%)` : 'Down payment'))}</span>
                    <strong dir="ltr">{cur} {new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 3 : 0 }).format(displayDownPaymentVal)}</strong>
                  </div>
                  <div className="sch-dp-grid">
                    <div className="sch-dp-cell">
                      <span>{text(c('تاريخ دفع المقدم','Down payment date'))}</span>
                      <strong dir="ltr">{downDateVal || '—'}</strong>
                    </div>
                    <div className="sch-dp-cell">
                      <span>{text(c('حالة المقدم','Status'))}</span>
                      <button type="button" className={'sch-status-pill ' + (downPaidVal ? 'is-paid' : 'is-unpaid')} onClick={() => linkedGroup ? openEditSchedule(linkedGroup) : openEdit(asset)}>
                        {downPaidVal ? text(c('مدفوع ✓','Paid ✓')) : text(c('غير مدفوع','Unpaid'))}
                      </button>
                    </div>
                    <div className="sch-dp-cell">
                      <span>{text(c('طريقة دفع المقدم','Payment method'))}</span>
                      <strong>{downMethodVal || text(c('تحويل بنكي','Bank transfer'))}</strong>
                    </div>
                    <div className="sch-dp-cell">
                      <span>{text(c('ملاحظات المقدم','Notes'))}</span>
                      <strong className={downNotesVal ? '' : 'is-muted'}>{downNotesVal || text(c('لا توجد','None'))}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="sch-section-card sch-property-box">
            <div className="sch-section-head">
              <h2>{text(c('بيانات الأصل','Asset details'))}</h2>
              <button type="button" className="sch-head-edit-link" onClick={() => openEdit(asset)}>
                <Pencil size={12} /><span>{text(c('تعديل','Edit'))}</span>
              </button>
            </div>
            <div className="sch-specs-card">
              <div className="sch-specs-group">
                <div className="sch-spec-row"><span>{text(c('القيمة السوقية الحالية','Current market value'))}</span><strong>{fmtCompact(asset.amount)}</strong></div>
                <div className="sch-spec-row"><span>{text(c('نسبة ملكيتك','Your ownership'))}</span><strong>{ownershipPct}% ({fmtCompact(ownerShareValue)})</strong></div>
                {asset.partnerName && <div className="sch-spec-row"><span>{text(c('الشريك','Partner'))}</span><strong>{asset.partnerName}</strong></div>}
                {asset.purchaseAmount && <div className="sch-spec-row"><span>{text(c('سعر الشراء الأصلي','Original purchase price'))}</span><strong>{fmtCompact(asset.purchaseAmount)}</strong></div>}
                {asset.purchaseDate && <div className="sch-spec-row"><span>{text(c('تاريخ الشراء','Purchase date'))}</span><strong dir="ltr">{asset.purchaseDate}</strong></div>}
                {asset.vehicleMake || asset.vehicleModel ? <div className="sch-spec-row"><span>{text(c('بيانات السيارة','Vehicle details'))}</span><strong>{[asset.vehicleMake, asset.vehicleModel, asset.vehicleYear].filter(Boolean).join(' · ')}</strong></div> : null}
                {asset.vehicleOdometer && <div className="sch-spec-row"><span>{text(c('عداد الكيلومترات','Odometer'))}</span><strong>{asset.vehicleOdometer} km</strong></div>}
                {asset.goldWeightGrams && <div className="sch-spec-row"><span>{text(c('الوزن والعيار','Weight & karat'))}</span><strong>{asset.goldWeightGrams} g · {asset.goldKarat || '21'}K</strong></div>}
                {asset.investmentUnits && <div className="sch-spec-row"><span>{text(c('عدد الوحدات / الأسهم','Units / shares'))}</span><strong>{asset.investmentUnits}</strong></div>}
                {asset.investmentAnnualReturn && <div className="sch-spec-row"><span>{text(c('العائد السنوي المتوقع','Expected annual return'))}</span><strong>{asset.investmentAnnualReturn}%</strong></div>}
                {asset.valuationDate && <div className="sch-spec-row"><span>{text(c('تاريخ آخر تقييم','Last valuation date'))}</span><strong dir="ltr">{asset.valuationDate}</strong></div>}
                {asset.valuationSource && <div className="sch-spec-row"><span>{text(c('مصدر التقييم','Valuation source'))}</span><strong>{asset.valuationSource}</strong></div>}
              </div>
            </div>
          </section>
        )}

        {computedRows.length > 0 && (
          <section className="sch-section-card sch-ledger-card">
            <div className="sch-section-head sch-ledger-head">
              <h2>{text(c('جدول الأقساط والتحصيل','Installment & collection ledger'))}</h2>
              <div className="sch-ledger-filters" role="group" aria-label={text(c('تصفية الأقساط','Filter installments'))}>
                <button type="button" className={ledgerFilter === 'all' ? 'is-active' : ''} onClick={() => setLedgerFilter('all')}>{text(c('الكل','All'))} ({computedRows.length})</button>
                <button type="button" className={ledgerFilter === 'unpaid' ? 'is-active' : ''} onClick={() => setLedgerFilter('unpaid')}>{text(c('المتبقي','Unpaid'))} ({unpaidRowsCount})</button>
                <button type="button" className={ledgerFilter === 'paid' ? 'is-active' : ''} onClick={() => setLedgerFilter('paid')}>{text(c('المدفوع','Paid'))} ({paidRowsCount})</button>
              </div>
            </div>

            <div className="sch-table-wrap">
              <table className="sch-table" dir={rtl ? 'rtl' : 'ltr'}>
                <colgroup>
                  <col className="sch-col-num" />
                  <col className="sch-col-date" />
                  <col className="sch-col-amt" />
                  <col className="sch-col-stat" />
                  <col className="sch-col-rem" />
                </colgroup>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{text(c('تاريخ القسط','Due date'))}</th>
                    <th>{text(c(isSharedAsset ? `نصيبك (${ownershipPct}%)` : `المبلغ (${curUnit})`, isSharedAsset ? `Your share (${ownershipPct}%)` : `Amount (${curUnit})`))}</th>
                    <th>{text(c('الحالة وتفاصيل الدفع','Status & payment'))}</th>
                    <th>{text(c(isPropertyAsset ? (isSharedAsset ? 'المتبقي من نصيبك' : 'المتبقي من الشقة') : 'المتبقي', isPropertyAsset ? (isSharedAsset ? 'Your remaining' : 'Unit remaining') : 'Remaining'))}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length ? filteredRows.map(({ row, index, amount, fullAmount, ownerPaid, ownerRemaining, partnerRemaining, remainingAfter, isPaid, isFullyPaid, isPartial, isOverdue, isMaintenance }) => {
                    const rowKind = row.kind;
                    const typeLabel = rowKind === 'down'
                      ? text(c('مقدم','Down'))
                      : rowKind === 'maintenance' || rowKind === 'maintenance-row'
                        ? text(c('وديعة','Dep.'))
                        : row.rowType === 'annual'
                          ? text(c('سنوي','Annual'))
                          : text(c('قسط','Inst.'));
                    const paymentDetailParts = [
                      row.paymentMethod ? (rtl ? `مع ${row.paymentMethod}` : row.paymentMethod) : '',
                      row.paidDate || (isPaid ? row.date : ''),
                    ].filter(Boolean);
                    const partialNote = isPartial
                      ? text(c(`مدفوع ${fmtCompact(ownerPaid)} · متبقي ${fmtCompact(ownerRemaining)}`, `Paid ${fmtCompact(ownerPaid)} · Rem. ${fmtCompact(ownerRemaining)}`))
                      : '';
                    const partnerDueNote = isSharedAsset && isPaid && !isFullyPaid && partnerRemaining > 0.0005
                      ? text(c(`متبقي على الشريك: ${fmtCompact(partnerRemaining)}`, `Partner rem.: ${fmtCompact(partnerRemaining)}`))
                      : '';
                    const paymentNote = isPartial
                      ? partialNote
                      : [isPaid ? paymentDetailParts.join(' - ') : '', partnerDueNote].filter(Boolean).join(' · ');
                    const handleEditRow = () => {
                      if (rowKind === 'installment' || rowKind === 'maintenance-row') setEditingLinkedInstallment(row);
                      else if (linkedGroup) openEditSchedule(linkedGroup);
                      else openEdit(asset);
                    };

                    return (
                      <tr key={row.id} className={isPaid ? 'is-paid' : isOverdue ? 'is-overdue' : ''}>
                        <td className="sch-td-num">
                          <button type="button" className="sch-row-num-btn" onClick={handleEditRow} title={text(c('اضغط للتعديل','Tap to edit'))}>
                            <span>{index + 1} ({typeLabel})</span>
                            <Pencil size={10} className="sch-inline-pencil" />
                          </button>
                        </td>
                        <td className="sch-td-date" onClick={handleEditRow}>
                          <span dir="ltr">{row.date || '—'}</span>
                        </td>
                        <td className="sch-td-amt" onClick={handleEditRow}>
                          <strong>{fmtCompact(amount)}</strong>
                          {isSharedAsset && fullAmount > amount + 0.005 && (
                            <small className="sch-amt-sub">{text(c(`من ${fmtCompact(fullAmount)}`,`of ${fmtCompact(fullAmount)}`))}</small>
                          )}
                        </td>
                        <td className="sch-td-stat">
                          <div className="sch-stat-stack">
                            {rowKind === 'maintenance' || rowKind === 'down' || rowKind === 'property-charge' ? (
                              <button type="button" className={'sch-status-pill ' + (isPaid ? 'is-paid' : 'is-unpaid')} onClick={() => linkedGroup ? openEditSchedule(linkedGroup) : openEdit(asset)}>
                                {isPaid ? text(c('تم الدفع ✓','Paid ✓')) : text(c('مستحق','Due'))}
                              </button>
                            ) : (
                              <button type="button" className={'sch-status-pill ' + (isPaid ? 'is-paid' : isOverdue ? 'is-overdue' : 'is-unpaid')} onClick={() => togglePaid(row.id)}>
                                {isPaid ? text(c(isSharedAsset && !isFullyPaid ? 'تم الدفع (حصتك) ✓' : 'تم الدفع ✓', isSharedAsset && !isFullyPaid ? 'Paid (your share) ✓' : 'Paid ✓')) : isPartial ? text(c('مدفوع جزئياً','Partial')) : isOverdue ? text(c('متأخر','Overdue')) : text(c('مستحق','Due'))}
                              </button>
                            )}
                            {isOverdue && rowKind !== 'maintenance' && rowKind !== 'down' && rowKind !== 'property-charge' && (
                              <button
                                type="button"
                                className="sch-reschedule-link"
                                onClick={e => { e.stopPropagation(); setEditingLinkedInstallment(row); }}
                              >
                                <CalendarDays size={11} />
                                <span>{text(c('تغيير التاريخ','Change date'))}</span>
                              </button>
                            )}
                            {paymentNote && <small className="sch-paid-note">{paymentNote}</small>}
                          </div>
                        </td>
                        <td className="sch-td-rem" onClick={handleEditRow}>
                          {isMaintenance ? (
                            isPaid
                              ? <span className="sch-settled">{text(c('مسددة','Settled'))}</span>
                              : <div className="sch-maint-rem-stack"><strong>{fmtCompact(ownerRemaining)}</strong><small className="sch-maint-rem-sub">{text(c('وديعة صيانة','Maintenance'))}</small></div>
                          ) : remainingAfter > 0
                            ? <strong>{fmtCompact(remainingAfter)}</strong>
                            : <span className="sch-settled">{text(c('مكتمل','Settled'))}</span>}
                        </td>
                      </tr>
                    );
                  }) : (
                    <tr>
                      <td colSpan={5} className="sch-empty-td">
                        <p>{ledgerFilter === 'paid' ? text(c('لا توجد أقساط مدفوعة بعد.','No paid installments yet.')) : text(c('تم سداد جميع الأقساط في هذا الجدول.','All installments in this schedule are paid.'))}</p>
                        <button type="button" className="aw-secondary" onClick={() => setLedgerFilter('all')}>{text(c('عرض كل البنود','Show all'))}</button>
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredRows.length > 0 && (
                  <tfoot>
                    <tr>
                      <td colSpan={2} className="sch-foot-label">{text(c(`الإجمالي (${filteredRows.length})`,`Total (${filteredRows.length})`))}</td>
                      <td className="sch-td-amt"><strong>{fmtCompact(displayedAmountTotal)}</strong></td>
                      <td className="sch-foot-meta">{text(c(`${paidRowsCount} مدفوع · ${unpaidRowsCount} متبقي`,`${paidRowsCount} paid · ${unpaidRowsCount} unpaid`))}</td>
                      <td className="sch-td-rem">{closingRemaining > 0 ? <strong>{fmtCompact(closingRemaining)}</strong> : isSharedAsset && !isWholePropertySettled ? <span className="sch-settled">{text(c('حصتك مكتملة','Your share settled'))}</span> : <span className="sch-settled">{text(c('مكتمل','Settled'))}</span>}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        )}

        {Boolean(asset.valuationHistory?.length) && (
          <section className="sch-section-card sch-property-box">
            <div className="sch-section-head">
              <h2>{text(c('سجل التقييمات','Valuation history'))}</h2>
            </div>
            <div className="sch-specs-card">
              <div className="sch-specs-group">
                {(asset.valuationHistory ?? []).slice().reverse().map((val, idx) => (
                  <div className="sch-spec-row" key={`${val.date}-${val.value}-${idx}`}>
                    <span><span dir="ltr">{val.date}</span> · {val.source}</span>
                    <strong>{fmtCompact(val.value)}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>;
    })()}
<>
    {editingLinkedInstallment && <div className="aw-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setEditingLinkedInstallment(null);}}><form className="aw-modal" onSubmit={saveLinkedInstallment} dir={rtl?'rtl':'ltr'}><header><div><span className="aw-eyebrow">{text(c('تعديل قسط','EDIT PAYMENT'))}</span><h2>{editingLinkedInstallment.title}</h2></div><button type="button" onClick={()=>setEditingLinkedInstallment(null)} aria-label={text(c('إغلاق','Close'))}><X size={20}/></button></header><label>{text(c('اسم الالتزام','Item name'))}<input required value={editingLinkedInstallment.title} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,title:e.target.value})}/></label><div className="aw-form-grid"><label>{text(c('قيمة القسط','Amount'))}<input type="text" inputMode="decimal" value={editingLinkedInstallment.amount} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,amount:e.target.value})}/></label><label>{text(c('العملة','Currency'))}<select value={editingLinkedInstallment.currency} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,currency:e.target.value})}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x=><option key={x}>{x}</option>)}</select></label></div><div className="aw-form-grid"><label>{text(c('تاريخ الاستحقاق (تغيير موعد السداد)','Due date (reschedule)'))}<input type="date" value={editingLinkedInstallment.date} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,date:e.target.value})}/></label><label>{text(c('نوع البند','Row type'))}<select value={editingLinkedInstallment.rowType || 'regular'} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,rowType:e.target.value as 'regular'|'annual'|'maintenance'})}><option value="regular">{text(c('قسط عادي','Regular installment'))}</option><option value="annual">{text(c('قسط سنوي','Annual installment'))}</option><option value="maintenance">{text(c('وديعة صيانة','Maintenance deposit'))}</option></select></label></div><div className="aw-form-grid"><label>{text(c('تاريخ الدفع الفعلي','Actual payment date'))}<input type="date" value={editingLinkedInstallment.paidDate || ''} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,paidDate:e.target.value})}/></label><label>{text(c('طريقة الدفع','Payment method'))}<input value={editingLinkedInstallment.paymentMethod || ''} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,paymentMethod:e.target.value})} placeholder={text(c('تحويل بنكي / كاش','Bank transfer / cash'))}/></label></div><label>{text(c('ملاحظات','Notes'))}<textarea rows={3} value={editingLinkedInstallment.details || ''} onChange={e=>setEditingLinkedInstallment({...editingLinkedInstallment,details:e.target.value})}/></label><p className="aw-footnote">{text(c('تغيير تاريخ الاستحقاق لتاريخ قادم يزيل حالة التأخير تلقائياً. أما تسجيل السداد فيتم من زر الحالة في الجدول.','Moving the due date to a future date clears overdue status automatically. Use the table status button to record payment.'))}</p><footer><button type="button" className="aw-secondary" onClick={()=>{const target=editingLinkedInstallment;setEditingLinkedInstallment(null);setInstallmentDeleteTarget({ kind: 'row', record: target });}}><Trash2 size={14}/><span>{text(c('حذف القسط','Delete row'))}</span></button><button type="button" className="aw-secondary" onClick={()=>setEditingLinkedInstallment(null)}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ','Save'))}</button></footer></form></div>}
    {installmentPaymentTarget && (() => {
      const selectedFundingAcc = (all.money ?? []).find(row => row.id === installmentPaymentAccountId);
      const isCrossCur = Boolean(selectedFundingAcc && selectedFundingAcc.currency !== installmentPaymentTarget.currency);
      return <div className="aw-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setInstallmentPaymentTarget(null);}}><section className="aw-modal" role="dialog" aria-modal="true" dir={rtl?'rtl':'ltr'}><header><div><span className="aw-eyebrow">{text(c('تسجيل سداد القسط','RECORD INSTALLMENT PAYMENT'))}</span><h2>{installmentPaymentTarget.title}</h2></div><button type="button" onClick={()=>setInstallmentPaymentTarget(null)}><X size={20}/></button></header><p>{text(c('سجّل السداد الفعلي بالتاريخ المطلوب، أو غيّر تاريخ استحقاق القسط إذا تم تأجيله.','Record the actual payment date, or reschedule the installment due date if postponed.'))}</p><label>{text(c(`مبلغ الدفعة (${installmentPaymentTarget.currency})`, `Payment amount (${installmentPaymentTarget.currency})`))}<input type="text" inputMode="decimal" required value={installmentPaymentAmount} onChange={e=>{const nextVal=e.target.value;setInstallmentPaymentAmount(nextVal);if(selectedFundingAcc&&selectedFundingAcc.currency!==installmentPaymentTarget.currency){const num=parseFlexibleNumber(nextVal);const conv=num>0?convertInstallmentAmountForAccount(num,installmentPaymentTarget.currency,selectedFundingAcc.currency,egpToKwd):null;setInstallmentPaymentConvertedAmount(conv!==null&&conv>0?String(conv):'');}}}/></label><label>{text(c('تاريخ السداد الفعلي','Actual payment date'))}<input type="date" required value={installmentPaymentDate} onChange={e=>setInstallmentPaymentDate(e.target.value)}/></label>{installmentPaymentTarget.assetId && (() => { const asset = (all.wealth ?? []).find(row => row.id === installmentPaymentTarget.assetId); const share = parseFlexibleNumber(asset?.ownershipSharePercent ?? '100'); return asset && share < 100 ? <label>{text(c('من يسدد هذه الدفعة؟','Who is paying this amount?'))}<select value={installmentPaymentPayer} onChange={e=>{const nextPayer=e.target.value as 'owner'|'partner';setInstallmentPaymentPayer(nextPayer);const total=parseFlexibleNumber(installmentPaymentTarget.amount||0);const ownerShare=Math.max(0,Math.min(100,parseFlexibleNumber(asset.ownershipSharePercent??'100')))/100;const paid=(installmentPaymentTarget.payments??[]).filter(payment=>payment.payer===nextPayer).reduce((sum,payment)=>sum+parseFlexibleNumber(payment.amount||0),0);setInstallmentPaymentAmount(String(Math.max(0,total*(nextPayer==='owner'?ownerShare:1-ownerShare)-paid)));}}> <option value="owner">{text(c('حصتي أنا','My share'))}</option><option value="partner">{asset.partnerName || text(c('حصة الشريك','Partner share'))}</option></select></label> : null; })()}{installmentPaymentPayer === 'owner' && <label>{text(c('السداد من حساب / كاش (مصري أو كويتي — اختياري)','Pay from bank / cash (EGP or KWD — optional)'))}<select value={installmentPaymentAccountId} onChange={e=>{const nextId=e.target.value;setInstallmentPaymentAccountId(nextId);const acc=(all.money??[]).find(r=>r.id===nextId);if(acc&&acc.currency!==installmentPaymentTarget.currency){const num=parseFlexibleNumber(installmentPaymentAmount);const conv=num>0?convertInstallmentAmountForAccount(num,installmentPaymentTarget.currency,acc.currency,egpToKwd):null;setInstallmentPaymentConvertedAmount(conv!==null&&conv>0?String(conv):'');}else{setInstallmentPaymentConvertedAmount('');}}}><option value="">{text(c('بدون ربط بحساب (تسجيل السداد فقط)','No linked account (record payment only)'))}</option>{(all.money??[]).filter(row=>!row.isDemo&&(row.kind==='bank'||row.kind==='cash')&&isCompatibleInstallmentAccount(row.currency,installmentPaymentTarget.currency)).map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}{row.country==='KW'?' · الكويت':row.country==='EG'?' · مصر':''}</option>)}</select></label>}{installmentPaymentPayer === 'owner' && isCrossCur && selectedFundingAcc && <label>{text(c(`المبلغ المخصوم من الحساب (${selectedFundingAcc.currency})`,`Amount deducted from account (${selectedFundingAcc.currency})`))}<input type="text" inputMode="decimal" value={installmentPaymentConvertedAmount} onChange={e=>setInstallmentPaymentConvertedAmount(e.target.value)}/><small className="aw-footnote">{text(c(`سداد بعملة مختلفة: سيتم خصم هذا المبلغ من «${selectedFundingAcc.title}» (${selectedFundingAcc.currency}) مع حفظ قيمة القسط الأصلية (${installmentPaymentTarget.currency}).`,`Cross-currency payment: this amount will be deducted from "${selectedFundingAcc.title}" (${selectedFundingAcc.currency}) while keeping the installment in ${installmentPaymentTarget.currency}.`))}</small></label>}<footer><button type="button" className="aw-secondary" onClick={()=>{const targetRow=installmentPaymentTarget;setInstallmentPaymentTarget(null);if(section==='installments')openEdit(targetRow);else setEditingLinkedInstallment(targetRow);}}><CalendarDays size={15}/><span>{text(c('تغيير تاريخ القسط','Change due date'))}</span></button><button type="button" className="aw-secondary" onClick={()=>setInstallmentPaymentTarget(null)}>{text(c('إلغاء','Cancel'))}</button><button type="button" className="aw-primary" onClick={confirmInstallmentPayment}><Check size={16}/>{text(c('تأكيد السداد','Confirm payment'))}</button></footer></section></div>;
    })()}
    {installmentDeleteTarget && <div className="aw-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !deletingInstallment) setInstallmentDeleteTarget(null); }}><section className="aw-modal" role="alertdialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
      <header><div><span className="aw-eyebrow">{text(c('تأكيد الحذف','CONFIRM DELETION'))}</span><h2>{text(c('حذف من جدول الأقساط؟','Delete installment schedule data?'))}</h2></div><button type="button" aria-label={text(c('إغلاق','Close'))} disabled={deletingInstallment} onClick={() => setInstallmentDeleteTarget(null)}><X size={20}/></button></header>
      <p>{installmentDeleteTarget.kind === 'row' ? text(c('سيتم حذف هذا القسط من جدول الشقة نفسه، وحذف أي حركة مالية مرتبطة به. لن يتم حذف الشقة من موديول الثروة.','This installment will be removed from the apartment schedule itself, along with linked ledger entries. The property will remain in Wealth.')) : text(c('سيتم حذف الجدول وكل أقساطه وحركاته المالية المرتبطة. سيظل الأصل العقاري محفوظاً في موديول الثروة.','This will delete the schedule, all its installments, and linked ledger entries. The property asset will remain in Wealth.'))}</p>
      <strong>{installmentDeleteTarget.kind === 'row' ? installmentDeleteTarget.record.title : installmentDeleteTarget.group.head.title}</strong>
      <footer><button type="button" className="aw-secondary" disabled={deletingInstallment} onClick={() => setInstallmentDeleteTarget(null)}>{text(c('إلغاء','Cancel'))}</button><button type="button" className="aw-primary" disabled={deletingInstallment} onClick={() => void confirmInstallmentDelete()}><Trash2 size={16}/>{text(c(deletingInstallment?'جارٍ التحقق…':'تأكيد الحذف بالبصمة',deletingInstallment?'Verifying…':'Confirm with biometrics'))}</button></footer>
    </section></div>}
    {commitmentDeleteTarget && <div className="aw-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setCommitmentDeleteTarget(null); }}><section className="aw-modal" role="alertdialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
      <header><div><span className="aw-eyebrow">{text(c('تأكيد الحذف','CONFIRM DELETION'))}</span><h2>{text(c('حذف الالتزام؟','Delete commitment?'))}</h2></div><button type="button" aria-label={text(c('إغلاق','Close'))} onClick={() => setCommitmentDeleteTarget(null)}><X size={20}/></button></header>
      <p>{text(c('سيتم حذف هذا الالتزام وتكراراته المرتبطة به نهائياً. لا يمكن التراجع عن الحذف.','This commitment and its linked recurrences will be permanently deleted. This cannot be undone.'))}</p>
      <strong>{commitmentDeleteTarget.title}</strong>
      <footer><button type="button" className="aw-secondary" onClick={() => setCommitmentDeleteTarget(null)}>{text(c('إلغاء','Cancel'))}</button><button type="button" className="aw-primary" onClick={confirmCommitmentDelete}><Trash2 size={16}/>{text(c('تأكيد الحذف','Delete commitment'))}</button></footer>
    </section></div>}
    {bankMoveDeleteTarget && (() => {
      const isBankLinked = isBankImportedMoneyMovement(bankMoveDeleteTarget);
      const isDirectImport = isDirectBankImportedRow(bankMoveDeleteTarget);
      const isMatchedManual = isBankLinked && !isDirectImport;
      return <div className="aw-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setBankMoveDeleteTarget(null); }}><section className="aw-modal" role="alertdialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
        <header><div><span className="aw-eyebrow">{text(c('تأكيد الحذف','CONFIRM DELETION'))}</span><h2>{text(isMatchedManual ? c('إدارة الحركة المرتبطة برسالة البنك','Manage bank-linked transaction') : isDirectImport ? c('حذف الحركة المستوردة؟','Delete imported transaction?') : c('حذف الحركة المالية؟','Delete transaction?'))}</h2></div><button type="button" aria-label={text(c('إغلاق','Close'))} onClick={() => setBankMoveDeleteTarget(null)}><X size={20}/></button></header>
        <p>{text(isMatchedManual
          ? c('هذه حركة مسجلة مسبقاً وتم ربطها برسالة البنك. يمكنك إلغاء الربط فقط مع الاحتفاظ بالحركة، أو حذف الحركة نهائياً.','This transaction was previously recorded and matched to a bank message. You can unlink it while keeping the entry, or delete the transaction permanently.')
          : c('سيتم حذف هذه الحركة نهائياً وإعادة احتساب رصيد الحساب فوراً.','This transaction will be permanently deleted and your account balance will recalculate immediately.'))}</p>
        <strong>{bankMoveDeleteTarget.title || bankMoveDeleteTarget.category || '—'} · <bdi dir="ltr">{currencyFormat(String(bankMoveDeleteTarget.amount || 0), bankMoveDeleteTarget.currency || 'KWD', language)}</bdi></strong>
        <footer>
          <button type="button" className="aw-secondary" onClick={() => setBankMoveDeleteTarget(null)}>{text(c('إلغاء','Cancel'))}</button>
          {isMatchedManual && <button type="button" className="aw-secondary" onClick={confirmUnlinkBankMove}>{text(c('إلغاء الربط فقط','Unlink only'))}</button>}
          <button type="button" className="aw-primary" onClick={confirmDeleteBankMove}><Trash2 size={16}/>{text(c('حذف الحركة','Delete transaction'))}</button>
        </footer>
      </section></div>;
    })()}
    {reclassifyMoveTarget && (() => {
      const entityList = (all.people ?? []).filter(item => !item.isDemo);
      const filteredEntities = reclassifyDraft.accountingType === 'company'
        ? entityList.filter(item => item.entityType === 'company')
        : entityList.filter(item => (item.entityType ?? 'person') !== 'company');
      const otherAccounts = (all.money ?? []).filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.id !== reclassifyMoveTarget.accountId);
      return <div className="aw-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setReclassifyMoveTarget(null); }}><form className="aw-modal" onSubmit={confirmReclassifyMove} dir={rtl ? 'rtl' : 'ltr'}>
        <header><div><span className="aw-eyebrow">{text(c('التصنيف المحاسبي للحركة','TRANSACTION ACCOUNTING CLASSIFICATION'))}</span><h2>{reclassifyMoveTarget.title || '—'}</h2></div><button type="button" aria-label={text(c('إغلاق','Close'))} onClick={() => setReclassifyMoveTarget(null)}><X size={20}/></button></header>
        <p className="aw-footnote">{reclassifyMoveTarget.date || '—'} · <bdi dir="ltr">{currencyFormat(String(reclassifyMoveTarget.amount || 0), reclassifyMoveTarget.currency || 'KWD', language)}</bdi></p>
        <label>{text(c('التصنيف المحاسبي','Accounting class'))}
          <select value={reclassifyDraft.accountingType} onChange={e => {
            const nextType = e.target.value as StatementAccountingType;
            setReclassifyDraft(prev => ({
              ...prev,
              accountingType: nextType,
              category: nextType === 'personal_expense' ? (moneyCategories.expense[0] || 'أخرى') : nextType === 'personal_income' ? (moneyCategories.income[0] || 'أخرى') : '',
              counterpartyId: '',
              counterpartyName: '',
              transferAccountId: '',
            }));
          }}>
            <option value="unclassified">{text(c('غير مصنفة','Unclassified'))}</option>
            <option value="personal_expense">{text(c('مصروف شخصي','Personal expense'))}</option>
            <option value="personal_income">{text(c('إيراد شخصي','Personal income'))}</option>
            <option value="person">{text(c('حركة تخص شخصًا','Person ledger'))}</option>
            <option value="company">{text(c('أموال تخص الشركة','Company funds'))}</option>
            <option value="custody">{text(c('أمانات وأموال للغير','Third-party custody'))}</option>
            <option value="internal_transfer">{text(c('تحويل بين حساباتي','Internal transfer'))}</option>
          </select>
        </label>
        {(reclassifyDraft.accountingType === 'personal_expense' || reclassifyDraft.accountingType === 'personal_income') && (
          <label>{text(c('التصنيف','Category'))}
            <select value={reclassifyDraft.category} onChange={e => setReclassifyDraft(prev => ({ ...prev, category: e.target.value }))}>
              {(reclassifyDraft.accountingType === 'personal_expense' ? moneyCategories.expense : moneyCategories.income).map(cat => <option key={cat} value={cat}>{cat}</option>)}
            </select>
          </label>
        )}
        {(reclassifyDraft.accountingType === 'person' || reclassifyDraft.accountingType === 'custody' || reclassifyDraft.accountingType === 'company') && (
          <>
            <label>{text(reclassifyDraft.accountingType === 'company' ? c('اختر الشركة / الجهة','Select company / entity') : c('اختر الشخص','Select person'))}
              <select value={reclassifyDraft.counterpartyId} onChange={e => {
                const picked = entityList.find(item => item.id === e.target.value);
                setReclassifyDraft(prev => ({ ...prev, counterpartyId: e.target.value, counterpartyName: picked?.title || prev.counterpartyName }));
              }}>
                <option value="">{text(c('— أو اكتب اسمًا جديدًا أدناه —','— or enter a new name below —'))}</option>
                {filteredEntities.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
            <label>{text(reclassifyDraft.accountingType === 'company' ? c('أو اسم شركة جديدة','Or new company name') : c('أو اسم شخص جديد','Or new person name'))}
              <input value={reclassifyDraft.counterpartyName} onChange={e => setReclassifyDraft(prev => ({ ...prev, counterpartyId: '', counterpartyName: e.target.value }))} placeholder={text(reclassifyDraft.accountingType === 'company' ? c('اسم الشركة','Company name') : c('اسم الشخص','Person name'))}/>
            </label>
          </>
        )}
        {reclassifyDraft.accountingType === 'internal_transfer' && (
          <label>{text(c('الحساب المقابل','Counterpart account'))}
            <select value={reclassifyDraft.transferAccountId} onChange={e => setReclassifyDraft(prev => ({ ...prev, transferAccountId: e.target.value }))}>
              <option value="">{text(c('اختر الحساب المقابل','Select counterpart account'))}</option>
              {otherAccounts.map(acc => <option key={acc.id} value={acc.id}>{acc.title} · {acc.currency}</option>)}
            </select>
          </label>
        )}
        <footer>
          <button type="button" className="aw-secondary" onClick={() => setReclassifyMoveTarget(null)}>{text(c('إلغاء','Cancel'))}</button>
          <button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ التصنيف','Save classification'))}</button>
        </footer>
      </form></div>;
    })()}
    {section === 'wealth' && selectedAssetId ? null : section === 'installments' ? (() => {
      const filteredSchedules = scheduleGroups.filter(group => {
        const isProp = group.head.scheduleType === 'property';
        if (installmentsFilter === 'property') return isProp;
        if (installmentsFilter === 'other') return !isProp;
        return true;
      });
      let propIndex = 0;
      return filteredSchedules.length ? <>
        <div className="ins-cards-list">
          {filteredSchedules.map(group => {
            const rawTitle = group.head.scheduleType === 'property'
              ? ((all.wealth ?? []).find(asset => asset.id === group.head.assetId)?.title || group.head.related || group.head.title)
              : group.head.title;
            const displayTitle = rawTitle.replace(/\s*[–\-·]\s*\d+\s*م²?\s*$/i, '').trim() || rawTitle;
            const hay = `${displayTitle} ${group.head.related || ''} ${group.head.scheduleType || ''}`.toLocaleLowerCase();
            const isAssociation = group.head.scheduleType === 'association' || /جمعي|association/.test(hay);
            const isCar = /سيار|مركب|عربي|car|vehicle|auto/.test(hay);
            const isProperty = !isCar && (group.head.scheduleType === 'property' || /شقة|شقه|عقار|فيلا|property|apartment/.test(hay));
            const currentPropIdx = isProperty ? propIndex++ : -1;
            const toneClass = isAssociation
              ? 'is-olive'
              : isCar
                ? 'is-blue'
                : isProperty
                  ? (currentPropIdx % 2 === 0 ? 'is-gold' : 'is-terracotta')
                  : 'is-bronze';
            const totalRows = group.rows.length;
            const isSharedGroup = group.ownerShare < 0.9999;
            const completedRows = group.ownerCompletedCount;
            const pct = totalRows > 0 ? Math.min(100, Math.round((completedRows / totalRows) * 100)) : 0;
            const isOwnerCompleted = totalRows > 0 && completedRows >= totalRows;
            const isAllCompleted = isSharedGroup
              ? isOwnerCompleted && group.partnerRemainingAmount <= 0.0005
              : isOwnerCompleted;
            const sortedDates = group.rows.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
            const nextDue = sortedDates.find(r => !computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, group.ownerShare).isOwnerPaid);
            const keyDate = nextDue?.date || sortedDates[sortedDates.length - 1]?.date || group.head.date;
            return (
              <article
                className={'ins-card ' + toneClass}
                key={group.id}
                onClick={() => setSelectedScheduleId(group.id)}
              >
                <div className="ins-card-top">
                  <div className="ins-card-ident">
                    <span className={'ins-card-badge ' + toneClass} aria-hidden="true">
                      {isAssociation
                        ? <Users size={21} />
                        : isCar
                          ? <Car size={21} />
                          : isProperty
                            ? (currentPropIdx % 2 === 0 ? <Building2 size={21} /> : <Home size={21} />)
                            : <CalendarDays size={21} />}
                    </span>
                    <div className="ins-card-head-text">
                      <div className="ins-card-title-row">
                        <h3>{displayTitle}</h3>
                        {isSharedGroup && <span className="ins-share-badge">{text(c(`نصيبك ${group.ownershipPercent}%`,`${group.ownershipPercent}% share`))}</span>}
                        {group.head.isDemo && <span className="aw-demo-tag">{text(c('تجريبي','DEMO'))}</span>}
                      </div>
                      <span className="ins-card-sub">
                        {isOwnerCompleted
                          ? text(c(`${completedRows} من ${totalRows} مكتملة`,`${completedRows} of ${totalRows} completed`))
                          : `${totalRows} ${text(c('أقساط/شهر','installments/mo'))}`}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ins-open-btn"
                    onClick={e => { e.stopPropagation(); setSelectedScheduleId(group.id); }}
                  >
                    {text(c('فتح','Open'))}
                  </button>
                </div>

                <div className="ins-card-bottom">
                  <div className="ins-card-meta-col">
                    {isOwnerCompleted ? (
                      <div className="ins-completed-row">
                        <span className="ins-pill-done">
                          {isAllCompleted
                            ? text(c('مكتملة','Completed'))
                            : text(c('حصتك مكتملة · متبقي على الشريك','Your share paid · partner due'))}
                        </span>
                        {keyDate && <span className="ins-card-date">{keyDate}</span>}
                      </div>
                    ) : (
                      <>
                        <div className="ins-progress-meta">
                          <span>{text(c(`${completedRows} من ${totalRows} مكتملة`,`${completedRows} of ${totalRows} completed`))}</span>
                          {keyDate && <span className="ins-card-date">{keyDate}</span>}
                        </div>
                        <div className="ins-progress-track" aria-hidden="true">
                          <span className={'ins-progress-bar ' + toneClass} style={{ width: `${Math.max(pct, completedRows > 0 ? 8 : 0)}%` }} />
                        </div>
                      </>
                    )}
                    <div className="ins-amounts-line">
                      <span>{text(c(isSharedGroup ? 'نصيبك: ' : 'الإجمالي: ', isSharedGroup ? 'Your share: ' : 'Total: '))}<strong>{dualCurrencyFormat(group.ownerTotalAmount, group.head.currency)}</strong></span>
                      <span>{text(c('المدفوع: ','Paid: '))}<strong>{dualCurrencyFormat(group.ownerPaidAmount, group.head.currency)}</strong></span>
                    </div>
                  </div>
                  <div className="ins-card-tools" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      className="ins-tool-btn"
                      onClick={() => openEditSchedule(group)}
                      aria-label={text(c('تعديل الجدول','Edit schedule'))}
                      title={text(c('تعديل','Edit'))}
                    >
                      <Pencil size={13} />
                      <span>{text(c('تعديل','Edit'))}</span>
                    </button>
                    <button
                      type="button"
                      className="ins-tool-btn is-danger"
                      onClick={() => removeSchedule(group)}
                      aria-label={text(c('إزالة الجدول','Remove schedule'))}
                      title={text(c('إزالة','Remove'))}
                    >
                      <Trash2 size={13} />
                      <span>{text(c('إزالة','Remove'))}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        <p className="ins-bottom-note">{text(c('كل قسط محفوظ كسجل مستقل يمكنك تعديل قيمته أو حالته في أي وقت.','Each installment is stored independently so you can edit its amount or status anytime.'))}</p>
      </> : <div className="aw-empty"><div><Icon size={27}/></div><h2>{scheduleGroups.length ? text(c('لا توجد جداول في هذا التصنيف','No schedules in this category')) : text(cfg.empty)}</h2><p>{scheduleGroups.length ? text(c('جرّب اختيار "الكل" أو أنشئ جدول التزامات جديداً.','Try switching to "All" or create a new schedule.')) : text(c('أضف جدول أقساط عقار أو جمعية أو التزامات مقسّطة لمتابعة الاستحقاقات والمدفوعات.','Create a property, association, or general installment schedule to track due dates and payments.'))}</p></div>;
    })() : section === 'commitments' ? (() => {
      const isCarGroup = (group: (typeof commitmentGroups)[number]) => {
        const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
        return /سيار|عربي|مركب|مواصلات|car|vehicle|auto/.test(hay);
      };
      const isHousingExpenseGroup = (group: (typeof commitmentGroups)[number]) => {
        const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
        return !group.records.some(r => r.scheduleType === 'property') && (/مصاريف السكن|إيجار|ايجار|سكن|مرافق|housing|rent/.test(hay));
      };
      const isPropertyGroup = (group: (typeof commitmentGroups)[number]) => {
        if (isCarGroup(group) || isHousingExpenseGroup(group)) return false;
        const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
        return group.records.some(r => r.scheduleType === 'property') || /عقار|شقة|شقه|فيلا|وديعة صيانة|مقدم|property|apartment|villa/.test(hay);
      };
      const isScheduleGroup = (group: (typeof commitmentGroups)[number]) => {
        const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
        return group.records.some(r => r.sourceInstallmentId || r.scheduleType === 'association') || /جمعي|قسط|أقساط|installment|association/.test(hay);
      };
      const formatShortDate = (iso?: string) => {
        if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
        const [y, m, d] = iso.split('-');
        return `${d}-${m}-${y}`;
      };
      const filteredCommitmentGroups = commitmentGroups.filter(group => {
        if (commitmentFilter === 'property') return isPropertyGroup(group);
        if (commitmentFilter === 'other') return !isPropertyGroup(group);
        return true;
      });
      if (!filteredCommitmentGroups.length) {
        return <div className="aw-empty">
          <div><Icon size={27}/></div>
          <h2>{commitmentGroups.length ? text(c('لا توجد التزامات في هذا التصنيف','No commitments in this filter')) : text(cfg.empty)}</h2>
          <p>{commitmentGroups.length ? text(c('جرّب اختيار "الكل" أو أضف التزاماً جديداً.','Try switching to "All" or add a new commitment.')) : text(c('أضف أول التزام لمتابعة مواعيده وتكراراته.','Add your first commitment to track its due dates and recurrences.'))}</p>
          <button className="aw-primary" onClick={openCreate}><CirclePlus size={17}/>{text(cfg.action)}</button>
        </div>;
      }
      return <div className="cm-list">{filteredCommitmentGroups.map((group, idx) => {
        const isOpen = selectedCommitmentKey === group.key;
        const primaryRecord = group.records[0];
        const isInstallmentBacked = group.records.some(r => Boolean(r.sourceInstallmentId));
        const hasRecurrence = group.occurrences.length > 1 || group.records.some(r => r.recurrence === 'monthly' || r.recurrence === 'yearly');
        const recurrenceLabel = primaryRecord?.recurrence === 'yearly'
          ? text(c('يتكرر سنوياً','Repeats yearly'))
          : primaryRecord?.recurrence === 'monthly'
            ? text(c('يتكرر شهرياً','Repeats monthly'))
            : group.occurrences.length > 1
              ? `${group.occurrences.length} ${text(c('دفعات / أقساط','payments'))}`
              : text(c('مرة واحدة','One time'));
        const priorityLabel = !isInstallmentBacked
          ? (primaryRecord?.priority === 'essential'
            ? text(c('أساسي','Essential'))
            : primaryRecord?.priority === 'important'
              ? text(c('مهم','Important'))
              : primaryRecord?.priority === 'flexible'
                ? text(c('مرن','Flexible'))
                : '')
          : '';
        const isPrimarySalary = primaryRecord ? (all.salary ?? []).some(row => row.id === primaryRecord.id && row.plannerType === 'commitment') : false;
        const isPrimaryEditable = Boolean(primaryRecord && !isPrimarySalary && !primaryRecord.sourceInstallmentId && primaryRecord.kind !== 'expense');
        const normTitle = group.title.trim().toLocaleLowerCase();
        const uniqueRelated = [...new Set(
          group.records
            .map(r => (r.related || '').trim())
            .filter(val => val && !normTitle.includes(val.toLocaleLowerCase()))
        )].join(' · ');
        const uniqueDetails = [...new Set(
          group.records
            .flatMap(r => (r.details || '').split('·').map(part => part.trim()))
            .filter(part => {
              if (!part) return false;
              const low = part.toLocaleLowerCase();
              if (low === 'من جدول الأقساط' || low === 'from installment schedule') return false;
              if (low === normTitle || normTitle.includes(low)) return false;
              if (uniqueRelated && uniqueRelated.toLocaleLowerCase().includes(low)) return false;
              return true;
            })
        )].join(' · ');
        const nextOccurrence = group.occurrences.find(item => item.status !== 'paid') || group.occurrences[0];
        const nextDateText = formatShortDate(nextOccurrence?.date || primaryRecord?.date);
        const totalRemaining = group.occurrences
          .filter(item => item.status !== 'paid')
          .reduce((sum, item) => sum + parseFlexibleNumber(item.amount || 0), 0);
        const singleAmount = parseFlexibleNumber(nextOccurrence?.amount || primaryRecord?.amount || 0);
        const subMeta = group.occurrences.length > 1
          ? `${group.occurrences.length} ${text(c('تكرار','recurrences'))} · ${nextDateText}`
          : `${nextDateText} · ${currencyFormat(primaryRecord?.amount || '0', group.currency, language)}`;
        const propMatch = isPropertyGroup(group);
        const housingMatch = isHousingExpenseGroup(group);
        const carMatch = isCarGroup(group);
        const schedMatch = isScheduleGroup(group);
        const iconToneClass = carMatch ? (idx % 2 === 0 ? 'is-car-blue' : 'is-car-red') : (propMatch || housingMatch) ? 'is-home' : 'is-calendar';
        return <article className={'cm-card' + (isOpen ? ' is-open' : '')} key={group.key}>
          <span className="cm-card-edge" aria-hidden="true" />
          <div
            className="cm-card-head"
            role="button"
            tabIndex={0}
            aria-expanded={isOpen}
            onClick={() => setSelectedCommitmentKey(current => current === group.key ? null : group.key)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedCommitmentKey(current => current === group.key ? null : group.key); } }}
          >
            <span className="cm-card-chevron" aria-hidden="true">
              {isOpen ? <ChevronDown size={17} /> : rtl ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
            </span>
            <div className="cm-card-main">
              <h3>{group.title}</h3>
              <p className="cm-card-sub">{subMeta}</p>
            </div>
            <span className="cm-cat-tag">{group.category}</span>
            <span className={'cm-card-icon ' + iconToneClass} aria-hidden="true">
              {carMatch ? <Car size={18} /> : (propMatch || housingMatch) ? <Home size={18} /> : schedMatch ? <CalendarDays size={18} /> : <CalendarClock size={18} />}
            </span>
          </div>
          {isOpen && <div className="cm-card-body">
            <div className="aw-report-list aw-commitment-detail-list">
              <div>
                <span>{text(group.occurrences.length > 1 ? c('قيمة القسط / الدفعة','Installment / cycle amount') : c('القيمة','Amount'))}</span>
                <strong>{currencyFormat(String(singleAmount), group.currency, language)}</strong>
              </div>
              {group.occurrences.length > 1 && totalRemaining > 0 && <div>
                <span>{text(c('إجمالي المتبقي','Remaining total'))}</span>
                <strong>{currencyFormat(String(totalRemaining), group.currency, language)}</strong>
              </div>}
              <div>
                <span>{text(c('التكرار','Recurrence'))}</span>
                <strong>{recurrenceLabel}{primaryRecord?.recurrence && primaryRecord.recurrence !== 'once' && primaryRecord.dueDay ? ` · ${text(c('يوم','Day'))} ${primaryRecord.dueDay}` : ''}</strong>
              </div>
              <div>
                <span>{text(c('الاستحقاق القادم','Next due date'))}</span>
                <strong>{nextDateText}</strong>
              </div>
              {primaryRecord?.endDate && <div>
                <span>{text(c('ينتهي التكرار في','Repeats until'))}</span>
                <strong>{formatShortDate(primaryRecord.endDate)}</strong>
              </div>}
              {priorityLabel && <div>
                <span>{text(c('الأولوية','Priority'))}</span>
                <strong>{priorityLabel}</strong>
              </div>}
              {uniqueRelated && <div>
                <span>{text(c('مرتبط بـ','Related to'))}</span>
                <strong>{uniqueRelated}</strong>
              </div>}
              {uniqueDetails && <div>
                <span>{text(c('ملاحظات','Notes'))}</span>
                <strong>{uniqueDetails}</strong>
              </div>}
            </div>
            {hasRecurrence && <div className="aw-commitment-sub">
              <div className="aw-commitment-sub-head">
                <h4><Repeat size={13}/><span>{text(c('التكرارات ومواعيد الاستحقاق','Recurrences & due dates'))}</span></h4>
                <span className="aw-status">{group.occurrences.length}</span>
              </div>
              <div className="aw-report-list aw-commitment-occ-list">
                {group.occurrences.map((item, occIdx) => {
                  const occLabel = item.record.sourceInstallmentId
                    ? (item.record.title.trim().toLocaleLowerCase() !== normTitle ? item.record.title : `${text(c('قسط','Payment'))} #${occIdx + 1}`)
                    : item.record.recurrence === 'yearly'
                      ? text(c('تكرار سنوي','Yearly'))
                      : item.record.recurrence === 'monthly'
                        ? text(c('تكرار شهري','Monthly'))
                        : `${text(c('دفعة','Due'))} #${occIdx + 1}`;
                  const partialSummary = item.status === 'partial' && typeof item.paidAmount === 'number' && typeof item.remainingAmount === 'number'
                    ? ` · ${text(c(`مدفوع ${currencyFormat(String(item.paidAmount), item.record.currency, language)} · متبقي ${currencyFormat(String(item.remainingAmount), item.record.currency, language)}`, `Paid ${currencyFormat(String(item.paidAmount), item.record.currency, language)} · Rem. ${currencyFormat(String(item.remainingAmount), item.record.currency, language)}`))}`
                    : '';
                  return <div key={item.id}>
                    <span>
                      <strong>{formatShortDate(item.date)}</strong>
                      <small>{occLabel}{partialSummary}</small>
                    </span>
                    <div className="aw-commitment-occ-right">
                      <span className={'aw-status ' + item.status}>{text(c(
                        item.status === 'paid' ? 'تم الدفع' : item.status === 'partial' ? 'مدفوع جزئياً' : item.status === 'overdue' ? 'متأخر' : 'مستحق',
                        item.status === 'paid' ? 'Paid' : item.status === 'partial' ? 'Partial' : item.status === 'overdue' ? 'Overdue' : 'Due'
                      ))}</span>
                      <strong>{currencyFormat(item.amount, item.record.currency, language)}</strong>
                    </div>
                  </div>;
                })}
              </div>
            </div>}
            <div className="aw-commitment-actions">
              {isPrimaryEditable && primaryRecord && <button type="button" className="aw-commitment-btn" onClick={() => openEdit(primaryRecord)}>
                <Pencil size={14}/><span>{text(c('تعديل الالتزام','Edit commitment'))}</span>
              </button>}
              <button type="button" className="aw-commitment-btn is-danger" onClick={() => requestCommitmentDelete(group.title, group.records, group.key)}>
                <Trash2 size={14}/><span>{text(c('حذف الالتزام','Delete commitment'))}</span>
              </button>
            </div>
          </div>}
        </article>;
      })}</div>;
    })() : section === 'money' ? (() => {
      const accountStatsFor = (account: RecordItem) => {
        const accountName = account.title.trim().toLocaleLowerCase();
        const opening = parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0);
        const movements = getBankAccountStatementRows(
          (all.money ?? []) as unknown as FinanceRecord[],
          account as unknown as FinanceRecord,
        ) as unknown as RecordItem[];
        const postedMovements = movements.filter(row => row.status !== 'pending');
        const incomingRows = postedMovements.filter(row =>
          row.kind === 'income' ||
          (row.kind !== 'expense' && row.kind !== 'transfer' && row.movementDirection === 'in') ||
          (row.kind === 'transfer' && (row.toCurrency || row.currency) === account.currency &&
            (row.toAccountId ? row.toAccountId === account.id : (row.toAccount ?? '').trim().toLocaleLowerCase() === accountName)));
        const outgoingRows = postedMovements.filter(row =>
          row.kind === 'expense' ||
          (row.kind !== 'income' && row.kind !== 'transfer' && row.movementDirection === 'out') ||
          (row.kind === 'transfer' && row.currency === account.currency &&
            (row.fromAccountId ? row.fromAccountId === account.id : (row.fromAccount ?? '').trim().toLocaleLowerCase() === accountName)));
        const inflow = sumMoneyValues(incomingRows.map(row =>
          row.kind === 'transfer' && row.toCurrency && row.toCurrency !== row.currency ? (row.convertedAmount || row.amount || 0) : (row.amount || 0)));
        const outflow = sumMoneyValues(outgoingRows.map(row => row.amount || 0));
        const current = availableBalances[account.id] ?? sumMoneyValues([opening, inflow, -outflow]);
        return { opening, inflow, outflow, current, movements };
      };

      const activeAccount = visible.find(acc => acc.id === selectedAccountId) ?? visible[0] ?? null;
      const activeAccountStats = activeAccount ? accountStatsFor(activeAccount) : null;
      const importWarbaMessages = () => {
        if (!activeAccount || activeAccount.kind !== 'bank' || activeAccount.currency !== 'KWD') {
          setBankSmsFeedback(text(c('اختر حساب وربة بالدينار الكويتي أولاً.','Select a Warba KWD bank account first.')));
          return;
        }
        const messageBlocks = bankSmsText.split(/\n\s*\n/).map(value => value.trim()).filter(Boolean);
        if (!messageBlocks.length) {
          setBankSmsFeedback(text(c('الصق نص رسالة البنك أولاً.','Paste the bank SMS text first.')));
          return;
        }
        const parsed = messageBlocks.map(rawMessage => parseWarbaSms(rawMessage)).filter((item): item is NonNullable<ReturnType<typeof parseWarbaSms>> => Boolean(item));
        if (!parsed.length) {
          setBankSmsFeedback(text(c('لم أتعرف على رسائل وربة. تأكد من نسخ نص الرسالة كاملاً.','No recognized Warba messages. Make sure you copied the full SMS text.')));
          return;
        }
        const bankAccounts = (all.money ?? []).filter(row => !row.isDemo && row.kind === 'bank' && row.currency === 'KWD');
        const additions: RecordItem[] = [];
        const matchedManualIds: Record<string, string> = {};
        let unmapped = 0;
        let duplicates = 0;
        let matchedExisting = 0;
        const normalizedText = (value: string) => value.toLocaleLowerCase().replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        const classifyTransaction = (description: string, direction: 'debit' | 'credit') => {
          const value = normalizedText(description);
          if (/تحويل|ومض|transfer|حوالة/.test(value)) {
            return { kind: 'transfer', category: direction === 'debit' ? 'تحويل صادر' : 'تحويل وارد' };
          }
          if (direction === 'credit') {
            if (/راتب|salary|payroll/.test(value)) return { kind: 'income', category: 'راتب' };
            if (/استرداد|refund|مرتجع/.test(value)) return { kind: 'income', category: 'استرداد' };
            return { kind: 'income', category: 'إيرادات أخرى' };
          }
          if (/قسط|قرض|تمويل|بطاقه|بطاقة|سداد|loan|installment|credit card/.test(value)) {
            return { kind: 'transfer', category: 'سداد التزامات' };
          }
          if (/بنزين|وقود|fuel|petrol|gas station/.test(value)) return { kind: 'expense', category: 'وقود ومواصلات' };
          if (/مطعم|مطاعم|كافيه|قهوه|مقهى|restaurant|cafe|coffee/.test(value)) return { kind: 'expense', category: 'مطاعم ومقاهي' };
          if (/جمعيه|سوبرماركت|بقاله|تموين|grocery|supermarket|market/.test(value)) return { kind: 'expense', category: 'مشتريات منزلية' };
          if (/كهرباء|ماء|مياه|انترنت|اتصالات|هاتف|electricity|water|telecom|internet/.test(value)) return { kind: 'expense', category: 'فواتير وخدمات' };
          if (/صيدليه|دواء|مستشفى|عياده|pharmacy|hospital|clinic/.test(value)) return { kind: 'expense', category: 'صحة ودواء' };
          if (/ملابس|تسوق|shopping|clothing/.test(value)) return { kind: 'expense', category: 'تسوق وملابس' };
          return { kind: 'expense', category: 'مصروفات أخرى' };
        };
        for (const transaction of parsed) {
          const suffix = (transaction.accountSuffix || '').replace(/\D/g, '');
          const matchingAccounts = suffix
            ? bankAccounts.filter(account => (account.accountNumber || '').replace(/\D/g, '').endsWith(suffix))
            : [];
          const activeDigits = (activeAccount.accountNumber || '').replace(/\D/g, '');
          const targetAccount = suffix
            ? (matchingAccounts.find(account => account.id === activeAccount.id) || (matchingAccounts.length === 1 ? matchingAccounts[0] : (!activeDigits ? activeAccount : null)))
            : activeAccount;
          if (!targetAccount) { unmapped += 1; continue; }
          if ((all.money ?? []).some(row => row.bankSmsFingerprint === transaction.fingerprint) || additions.some(row => row.bankSmsFingerprint === transaction.fingerprint)) {
            duplicates += 1;
            continue;
          }
          const description = transaction.description || (transaction.direction === 'debit' ? 'خصم من حساب وربة' : 'إيداع في حساب وربة');
          const classification = classifyTransaction(description, transaction.direction);
          const amount = transaction.amount.toFixed(3);
          const descriptionKey = normalizedText(description);
          const existingManual = (all.money ?? []).find(row => {
            if (row.isDemo || row.bankSmsFingerprint || row.kind === 'bank' || row.kind === 'cash') return false;
            if (row.accountId !== targetAccount.id || row.currency !== 'KWD' || row.date !== today()) return false;
            if (row.kind !== classification.kind || parseFlexibleNumber(row.amount || 0).toFixed(3) !== amount) return false;
            const existingText = normalizedText([row.title, row.details, row.related].filter(Boolean).join(' '));
            return descriptionKey.length >= 3 && existingText.length >= 3 && (existingText.includes(descriptionKey) || descriptionKey.includes(existingText));
          });
          if (existingManual) {
            matchedManualIds[existingManual.id] = transaction.fingerprint;
            matchedExisting += 1;
            duplicates += 1;
            continue;
          }
          additions.push({
            id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `warba-${Date.now()}-${additions.length}`,
            title: description,
            amount,
            currency: 'KWD',
            date: today(),
            status: 'completed',
            details: transaction.rawMessage,
            related: description,
            kind: classification.kind,
            category: classification.category,
            paymentMethod: 'bank',
            accountId: targetAccount.id,
            accountName: targetAccount.title,
            ...(classification.kind === 'transfer' && transaction.direction === 'debit'
              ? { fromAccount: targetAccount.title, fromAccountId: targetAccount.id, toAccount: description }
              : classification.kind === 'transfer'
                ? { toAccount: targetAccount.title, toAccountId: targetAccount.id, fromAccount: description }
                : {}),
            bankName: 'وربة',
            bankSmsFingerprint: transaction.fingerprint,
            bankSmsImported: true,
          });
        }
        if (additions.length || Object.keys(matchedManualIds).length) {
          setAll(previous => ({
            ...previous,
            money: [
              ...additions,
              ...(previous.money ?? []).map(row => matchedManualIds[row.id]
                ? { ...row, bankSmsFingerprint: matchedManualIds[row.id], bankName: row.bankName || 'وربة' }
                : row),
            ],
          }));
        }
        const rejected = messageBlocks.length - parsed.length;
        setBankSmsFeedback(language === 'ar'
          ? `تمت إضافة ${additions.length} حركة جديدة، وربط ${matchedExisting} حركة مسجلة مسبقاً برسائل البنك دون تكرار. تم تجاهل ${duplicates - matchedExisting} رسالة مكررة${unmapped ? `، وتعذر ربط ${unmapped} رسالة بحساب محدد` : ''}${rejected ? `، ولم يتم التعرف على ${rejected} رسالة` : ''}.`
          : `Added ${additions.length} new transactions and matched ${matchedExisting} existing entries without duplicating them. Ignored ${duplicates - matchedExisting} duplicate messages${unmapped ? `; ${unmapped} could not be matched to an account` : ''}${rejected ? `; ${rejected} messages were not recognized` : ''}.`);
        if ((additions.length || matchedExisting) && !unmapped && !rejected) setBankSmsText('');
      };

      return visible.length ? <>
        <div className="fc-carousel" role="list" aria-label={text(c('بطاقات الحسابات','Account cards'))}>
          {visible.map(record => {
            const stats = accountStatsFor(record);
            const isSelected = activeAccount?.id === record.id;
            const isCash = record.kind === 'cash';
            const statusText = text(cfg.status[Math.max(0, statusValues[section].indexOf(record.status))] ?? c(record.status, record.status));
            const typeText = isCash
              ? text(c('محفظة نقدية','Cash wallet'))
              : text(c('حساب بنكي','Bank account'));
            const countryLabel = record.country === 'EG' ? text(c('مصر','Egypt')) : record.country === 'KW' ? text(c('الكويت','Kuwait')) : '';
            const last4 = (record.accountNumber || '').replace(/\D/g, '').slice(-4) || (isCash ? record.currency : '••••');

            return (
              <article key={record.id} role="listitem" className={`fc-widget fc-account-widget${isSelected ? " is-selected" : ""}`} onClick={() => setSelectedAccountId(record.id)}>
                <div className="fc-widget-head"><div className="fc-widget-identity"><span className="fc-widget-icon"><Wallet size={17}/></span><div><h2>{record.title}</h2><p>{[typeText, countryLabel, last4 !== "••••" ? "•••• " + last4 : ""].filter(Boolean).join(" · ")}</p></div></div><span className="fc-widget-currency">{record.currency}</span></div>
                <div className="fc-widget-primary"><span>{text(c("الرصيد المتاح","Available balance"))}</span><strong dir="ltr">{formatCardMoney(stats.current, record.currency)}</strong></div>
                <div className="fc-widget-stats"><div><span>{text(c("الرصيد الافتتاحي","Opening balance"))}</span><strong dir="ltr">{formatCardMoney(stats.opening, record.currency)}</strong></div><div><span>{text(c("إجمالي الإيداعات","Total inflows"))}</span><strong dir="ltr">{formatCardMoney(stats.inflow, record.currency)}</strong></div><div><span>{text(c("إجمالي المصروفات","Total outflows"))}</span><strong dir="ltr">{formatCardMoney(stats.outflow, record.currency)}</strong></div></div>
                <div className="fc-widget-foot"><span>{statusText} · {stats.movements.length} {text(c("حركة مرتبطة","linked moves"))}{record.date ? " · " + record.date : ""}</span><div className="fc-widget-actions"><button type="button" className={isSelected ? "is-selected" : ""} onClick={e=>{e.stopPropagation();setSelectedAccountId(record.id);}}>{isSelected ? text(c("محدد للتفاصيل","Selected")) : text(c("عرض التفاصيل","Details"))}</button><button type="button" aria-label={text(c("تعديل الحساب","Edit account"))} onClick={e=>{e.stopPropagation();openEdit(record);}}><Pencil size={14}/></button><button type="button" className="is-danger" aria-label={text(c("حذف الحساب","Delete account"))} onClick={e=>{e.stopPropagation();remove(record);}}><Trash2 size={14}/></button></div></div>
              </article>
            );
          })}
        </div>

        {visible.length > 1 && (
          <div className="fc-dots" role="tablist" aria-label={text(c('التنقل بين الحسابات','Switch accounts'))}>
            {visible.map(acc => (
              <button
                key={acc.id}
                type="button"
                role="tab"
                aria-selected={activeAccount?.id === acc.id}
                aria-label={acc.title}
                className={'fc-dot' + (activeAccount?.id === acc.id ? ' is-active' : '')}
                onClick={() => setSelectedAccountId(acc.id)}
              />
            ))}
          </div>
        )}

        {activeAccount && activeAccountStats && (
          <section className="fc-panel fc-history-panel">
            <div className="fc-panel-head">
              <div>
                <h2>{text(c('حركات وتفاصيل الحساب','Account activity & details'))} · {activeAccount.title}</h2>
                <p className="fc-panel-sub">
                  {[
                    activeAccount.kind === 'cash' ? text(c('محفظة نقدية','Cash wallet')) : text(c('حساب بنكي','Bank account')),
                    activeAccount.country === 'EG' ? text(c('مصر','Egypt')) : activeAccount.country === 'KW' ? text(c('الكويت','Kuwait')) : '',
                    activeAccount.accountNumber ? `•••• ${activeAccount.accountNumber}` : '',
                    activeAccount.details || ''
                  ].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button type="button" className="fc-panel-edit-btn" onClick={() => openEdit(activeAccount)}>
                <Pencil size={14} />
                <span>{text(c('تعديل الحساب','Edit account'))}</span>
              </button>
            </div>
            {activeAccount.kind === 'bank' && activeAccount.currency === 'KWD' && (
              <div className="fc-panel" style={{ marginBottom: 16 }}>
                <div className="fc-panel-head">
                  <div>
                    <h2>{text(c('استيراد الرسائل','Import messages'))}</h2>
                    <p className="fc-panel-sub">{text(c('الصق رسائل وربة النصية هنا. راجعها قبل استيراد الحركات.','Paste your Warba bank SMS messages here. Review them before importing.'))}</p>
                  </div>
                </div>
                <textarea
                  value={bankSmsText}
                  onChange={event => { setBankSmsText(event.target.value); setBankSmsFeedback(''); }}
                  rows={5}
                  placeholder={text(c('الصق رسائل وربة هنا...','Paste Warba SMS messages here...'))}
                  aria-label={text(c('رسائل البنك','Bank messages'))}
                  style={{ width: '100%', minHeight: 112, resize: 'vertical', boxSizing: 'border-box', padding: 12, borderRadius: 12, border: '1px solid var(--aw-border, #d8d0d5)', background: 'var(--aw-surface, #fff)', color: 'inherit', font: 'inherit', marginTop: 10 }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                  <button
                    type="button"
                    className="aw-commitment-btn"
                    onClick={async () => {
                      try {
                        if (!navigator.clipboard?.readText) throw new Error('clipboard-unavailable');
                        const pasted = await navigator.clipboard.readText();
                        if (!pasted.trim()) {
                          setBankSmsFeedback(text(c('الحافظة فارغة. انسخ رسالة البنك أولاً.','Clipboard is empty. Copy the bank message first.')));
                          return;
                        }
                        setBankSmsText(previous => previous.trim() ? previous + '\n\n' + pasted.trim() : pasted.trim());
                        setBankSmsFeedback(text(c('تم لصق نص الحافظة. راجعه ثم اضغط تحليل وإضافة الحركات.','Clipboard text pasted. Review it, then tap Analyze & import transactions.')));
                      } catch {
                        setBankSmsFeedback(text(c('لم تسمح iOS بقراءة الحافظة تلقائياً. اضغط داخل مربع الرسائل ثم اختر لصق.','iOS did not allow automatic clipboard access. Tap the message box and choose Paste.')));
                      }
                    }}
                  >
                    {text(c('لصق من الحافظة','Paste from clipboard'))}
                  </button>
                  <button type="button" className="aw-primary" onClick={importWarbaMessages}>
                    <Upload size={16}/>{text(c('استيراد الرسائل','Import messages'))}
                  </button>
                </div>
                {bankSmsFeedback && <p className="fc-panel-sub" role="status" aria-live="polite" style={{ marginTop: 10 }}>{bankSmsFeedback}</p>}
              </div>
            )}
            {activeAccountStats.movements.length === 0 ? (
              <p className="fc-empty-copy">{text(c('لا توجد حركات مالية مرتبطة بهذا الحساب حتى الآن. تظهر هنا الإيرادات والمصروفات والتحويلات والأمانات وحركات كشف الحساب تلقائياً.','No linked financial transactions for this account yet. Linked income, expenses, transfers, custody, and statement rows will appear here automatically.'))}</p>
            ) : (
              <>
              <div className="fc-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{text(c('التاريخ','Date'))}</th>
                      <th>{text(c('البيان','Description'))}</th>
                      <th>{text(c('التصنيف المحاسبي','Accounting class'))}</th>
                      <th>{text(c('المبلغ','Amount'))}</th>
                      <th>{text(c('إجراء','Action'))}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(showAllAccountMoves ? activeAccountStats.movements : activeAccountStats.movements.slice(0, 25)).map(move => {
                      const accountName = activeAccount.title.trim().toLocaleLowerCase();
                      const isOutgoingTransfer = move.kind === 'transfer' && (move.fromAccountId ? move.fromAccountId === activeAccount.id : (move.fromAccount ?? '').trim().toLocaleLowerCase() === accountName);
                      const isIncomingTransfer = move.kind === 'transfer' && !isOutgoingTransfer;
                      const displayAmount = isIncomingTransfer ? (move.convertedAmount || move.amount) : move.amount;
                      const displayCurrency = isIncomingTransfer ? (move.toCurrency || move.currency) : move.currency;
                      const isDebit = move.kind === 'expense' || isOutgoingTransfer || (move.kind !== 'income' && move.kind !== 'transfer' && move.movementDirection === 'out');
                      const pendingLabel = move.status === 'pending' ? text(c('معلّق · ','Pending · ')) : '';
                      const kindLabel = move.accountingType === 'custody' || move.kind === 'custody'
                        ? text(c('أمانة للغير','Custody'))
                        : move.accountingType === 'company' || move.kind === 'company_funds'
                          ? text(c('أموال شركة','Company funds'))
                          : move.accountingType === 'person' || move.kind === 'person_ledger'
                            ? text(c('حساب شخص','Person ledger'))
                            : move.accountingType === 'unclassified' || move.kind === 'unclassified'
                              ? text(c('غير مصنف','Unclassified'))
                              : move.kind === 'income'
                                ? text(c('إيراد شخصي','Personal income'))
                                : move.kind === 'expense'
                                  ? text(c('مصروف شخصي','Personal expense'))
                                  : isOutgoingTransfer
                                    ? text(c('تحويل صادر','Transfer out'))
                                    : text(c('تحويل وارد','Transfer in'));
                      const subMeta = [
                        move.counterpartyName || move.category || '',
                        move.bankStatementBalance !== undefined && Number.isFinite(move.bankStatementBalance)
                          ? `${text(c('رصيد الكشف: ','Stmt bal: '))}${formatCardMoney(move.bankStatementBalance, displayCurrency)}`
                          : '',
                      ].filter(Boolean).join(' · ');
                      const isSystemLinkedMove = Boolean(
                        move.sourceSalaryId ||
                        move.sourceInstallmentId ||
                        move.sourceDownPaymentId ||
                        move.sourceEgyptItemId ||
                        move.sourceHouseholdItemId ||
                        move.sourceCardMoveId ||
                        move.sourcePropertyChargeId
                      );
                      return (
                        <tr key={move.id}>
                          <td>{move.date || '—'}</td>
                          <td>
                            <div>{move.title || move.category || '—'}</div>
                            {subMeta && <small className="aw-footnote">{subMeta}</small>}
                          </td>
                          <td>{pendingLabel + kindLabel}</td>
                          <td className={isDebit ? 'fc-amt-out' : 'fc-amt-in'} dir="ltr">
                            {(isDebit ? '− ' : '+ ') + formatCardMoney(parseFlexibleNumber(displayAmount || 0), displayCurrency)}
                          </td>
                          <td>
                            {!isSystemLinkedMove ? (
                              <div style={{ display: 'inline-flex', gap: 4 }}>
                                <button type="button" className="aw-commitment-btn" aria-label={text(c('تصنيف الحركة','Classify transaction'))} title={text(c('تصنيف الحركة','Classify transaction'))} onClick={() => openReclassifyMove(move, activeAccount.id)}><Pencil size={14}/></button>
                                <button type="button" className="aw-commitment-btn is-danger" aria-label={text(c('حذف الحركة','Delete transaction'))} title={text(c('حذف الحركة','Delete transaction'))} onClick={() => setBankMoveDeleteTarget(move)}><Trash2 size={14}/></button>
                              </div>
                            ) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {activeAccountStats.movements.length > 25 && (
                <div style={{ marginTop: 10, display: 'flex', justifyContent: 'center' }}>
                  <button type="button" className="aw-secondary" onClick={() => setShowAllAccountMoves(prev => !prev)}>
                    {showAllAccountMoves
                      ? text(c('عرض أحدث 25 حركة فقط','Show latest 25 only'))
                      : text(c(`عرض كل الحركات (${activeAccountStats.movements.length})`,`Show all transactions (${activeAccountStats.movements.length})`))}
                  </button>
                </div>
              )}
              </>
            )}
          </section>
        )}
      </> : (
        <div className="aw-empty">
          <div><Icon size={27} /></div>
          <h2>{text(cfg.empty)}</h2>
          <p>{text(c('أضف حسابك البنكي أو محفظتك النقدية لمتابعة السيولة والحركات بوضوح.','Add your bank account or cash wallet to track liquidity and linked transactions clearly.'))}</p>
          <button className="aw-primary" onClick={openCreate}><CirclePlus size={17} />{text(cfg.action)}</button>
        </div>
      );
    })() : <>
      {section === 'people' && (accountingLedgers.custodyLedgers.length > 0 || accountingLedgers.companyLedgers.length > 0 || accountingLedgers.personLedgers.length > 0) && (
        <div style={{ display: 'grid', gap: 14, marginBottom: 16 }}>
          {accountingLedgers.custodyLedgers.length > 0 && (
            <div className="aw-panel">
              <h2>{text(c('أمانات وأموال للغير','Third-party custody & trusts'))}</h2>
              <div className="aw-report-list">
                {accountingLedgers.custodyLedgers.map(item => (
                  <div key={`ppl-cust-${item.counterpartyId}-${item.currency}`}>
                    <span>
                      <strong>{item.counterpartyName}</strong>
                      <small>
                        {text(c('المستلم: ','Received: '))}{currencyFormat(String(item.received), item.currency, language)} ·{' '}
                        {text(c('المردود / المصروف: ','Returned / spent: '))}{currencyFormat(String(item.returnedOrSpent), item.currency, language)} ·{' '}
                        {item.transactions.length} {text(c('حركة','entries'))}
                      </small>
                    </span>
                    <strong>
                      {text(c('المتبقي لهم: ','Owed to them: '))}{currencyFormat(String(item.remainingBalance), item.currency, language)}
                    </strong>
                  </div>
                ))}
              </div>
              <p className="aw-footnote">{text(c('الأمانات التزام للغير ولا تُحتسب ضمن الدخل الشخصي أو المصروف الشخصي أو صافي الثروة.','Custody balances are liabilities owed to others and never enter personal income, expenses, or net worth.'))}</p>
            </div>
          )}
          {accountingLedgers.companyLedgers.length > 0 && (
            <div className="aw-panel">
              <h2>{text(c('حسابات الشركات والجهات المستقلة','Independent company & entity accounts'))}</h2>
              <div className="aw-report-list">
                {accountingLedgers.companyLedgers.map(item => (
                  <div key={`ppl-comp-${item.counterpartyId}-${item.currency}`}>
                    <span>
                      <strong>{item.counterpartyName}</strong>
                      <small>
                        {text(c('الوارد: ','Inflows: '))}{currencyFormat(String(item.inflows), item.currency, language)} ·{' '}
                        {text(c('الصادر: ','Outflows: '))}{currencyFormat(String(item.outflows), item.currency, language)} ·{' '}
                        {item.transactions.length} {text(c('حركة','entries'))}
                      </small>
                    </span>
                    <strong>
                      {text(c('الرصيد المستقل: ','Balance: '))}{currencyFormat(String(item.balance), item.currency, language)}
                    </strong>
                  </div>
                ))}
              </div>
              <p className="aw-footnote">{text(c('حسابات الشركات مفصولة تماماً عن دخلك ومصروفاتك وصافي ثروتك الشخصية.','Company accounts are completely separated from your personal income, expenses, and net worth.'))}</p>
            </div>
          )}
          {accountingLedgers.personLedgers.length > 0 && (
            <div className="aw-panel">
              <h2>{text(c('حسابات الأشخاص من كشوف الحساب','Person ledgers from bank statements'))}</h2>
              <div className="aw-report-list">
                {accountingLedgers.personLedgers.map(item => (
                  <div key={`ppl-pers-${item.counterpartyId}-${item.currency}`}>
                    <span>
                      <strong>{item.counterpartyName}</strong>
                      <small>
                        {text(c('وارد: ','Received: '))}{currencyFormat(String(item.received), item.currency, language)} ·{' '}
                        {text(c('صادر: ','Paid: '))}{currencyFormat(String(item.paid), item.currency, language)} ·{' '}
                        {item.transactions.length} {text(c('حركة','entries'))}
                      </small>
                    </span>
                    <strong>
                      {text(c('الصافي: ','Net: '))}{currencyFormat(String(item.netBalance), item.currency, language)}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {visible.length ? <div className="aw-records">{visible.map(record => <article className={'aw-record' + (section === 'wealth' ? ' aw-asset-record' : '')} key={record.id} onClick={section === 'wealth' ? () => setSelectedAssetId(record.id) : undefined} onKeyDown={section === 'wealth' ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedAssetId(record.id); } } : undefined} tabIndex={section === 'wealth' ? 0 : undefined} role={section === 'wealth' ? 'button' : undefined}><div className="aw-record-icon">{section === 'wealth' ? (record.assetType === 'property' ? <Building2 size={19}/> : record.assetType === 'vehicle' ? <Car size={19}/> : record.assetType === 'gold' ? <Gem size={19}/> : record.assetType === 'investment' ? <Activity size={19}/> : <Wallet size={19}/>) : <Receipt size={19}/>}</div><div className="aw-record-main"><div className="aw-record-title"><h3>{record.title}</h3><span className={'aw-status ' + record.status}>{text(cfg.status[Math.max(0, statusValues[section].indexOf(record.status))] ?? c(record.status, record.status))}</span>{record.isDemo && <span className="aw-demo-tag">{text(c('تجريبي','DEMO'))}</span>}</div><p>{[record.entityType ? text(c(record.entityType==='company'?'شركة / جهة':'شخص', record.entityType==='company'?'Company / entity':'Person')) : '', record.kind ? text(c(record.kind==='bank'?'حساب بنكي':record.kind==='cash'?'حساب كاش':record.kind==='expense'?'مصروف':record.kind==='income'?'إيراد':record.kind==='transfer'?'تحويل':'حركة أخرى',record.kind==='bank'?'Bank account':record.kind==='cash'?'Cash account':record.kind==='expense'?'Expense':record.kind==='income'?'Income':record.kind==='transfer'?'Transfer':'Transaction')) : '', record.country ? text(c(record.country === 'EG' ? 'مصر' : 'الكويت', record.country === 'EG' ? 'Egypt' : 'Kuwait')) : '', record.accountNumber, record.category, record.paymentMethod, record.accountName, record.fromAccount, record.toAccount, record.related, record.assetType ? text(c(record.assetType==='property'?'عقار':record.assetType==='vehicle'?'سيارة':record.assetType==='gold'?'ذهب ومجوهرات':record.assetType==='investment'?'استثمار':'أصل آخر',record.assetType==='property'?'Property':record.assetType==='vehicle'?'Vehicle':record.assetType==='gold'?'Gold & jewellery':record.assetType==='investment'?'Investment':'Other asset')) : '', record.liabilityAmount && Number(record.liabilityAmount)>0 ? text(c('التزامات مرتبطة: ','Linked liabilities: ')) + currencyFormat(record.liabilityAmount,record.currency,language) : '', record.valuationDate ? text(c('آخر تقييم: ','Last valuation: ')) + record.valuationDate : '', section === 'wealth' ? text(c('نسبة ملكيتك: ','Your ownership: ')) + (record.ownershipSharePercent || '100') + '%' : '', record.partnerName ? text(c('الشريك: ','Partner: ')) + record.partnerName : '', record.related, record.details].filter(Boolean).join(' · ') || text(c('بدون تفاصيل إضافية','No additional details'))}</p>{section === 'wealth' && <div className="aw-asset-share-grid"><div><span>{text(c('القيمة الإجمالية','Full asset value'))}</span><strong>{currencyFormat(record.amount,record.currency,language)}</strong></div><div><span>{text(c('نسبة ملكيتك','Your ownership'))}</span><strong>{record.ownershipSharePercent || '100'}%</strong></div><div><span>{text(c('نصيبك من الأصل','Your share value'))}</span><strong>{currencyFormat(String(parseFlexibleNumber(record.amount || '0') * Math.max(0,Math.min(100,parseFlexibleNumber(record.ownershipSharePercent ?? '100')))/100),record.currency,language)}</strong></div>{record.partnerName && <div><span>{text(c('الشريك','Partner'))}</span><strong>{record.partnerName}</strong></div>}</div>}<div className="aw-record-meta"><span><CalendarDays size={13}/>{record.date || '—'}</span>{record.amount && <strong>{section === 'wealth' && <small className="aw-footnote">{text(c('نصيبك: ','Your share: '))}{currencyFormat(String(parseFlexibleNumber(record.amount) * Math.max(0, Math.min(100, parseFlexibleNumber(record.ownershipSharePercent ?? '100'))) / 100), record.currency, language)}</small>}{record.sourceInstallmentId && record.currency==='EGP' ? <>{record.historicalKwdAmount ? <><small className="aw-footnote">≈ {currencyFormat(record.historicalKwdAmount,'KWD',language)} · سعر تاريخي</small>{currencyFormat(record.amount, record.currency, language)}</> : egpToKwd ? <><small className="aw-footnote">≈ {currencyFormat(String(parseFlexibleNumber(record.amount)*egpToKwd),'KWD',language)}</small>{currencyFormat(record.amount, record.currency, language)}</> : currencyFormat(record.amount, record.currency, language)}</> : currencyFormat(record.amount, record.currency, language)}{section==='wealth'&&record.valuationHistory?.length ? <small className="aw-footnote">{text(c('سجل تقييمات: ','Valuation entries: '))}{record.valuationHistory.length}</small> : null}</strong>}</div>{section==='wealth'&&record.valuationHistory?.length ? <div className="aw-record-meta aw-valuation-history">{record.valuationHistory.slice(-5).reverse().map((valuation,index)=><span key={valuation.date+'-'+valuation.value+'-'+index}><CalendarDays size={12}/>{valuation.date} · {currencyFormat(valuation.value,record.currency,language)} · {valuation.source}</span>)}</div> : null}</div><div className="aw-record-actions">{<><button aria-label={text(c('تعديل','Edit'))} onClick={e => { e.stopPropagation(); openEdit(record); }}><Pencil size={16}/></button><button aria-label={text(c('حذف','Delete'))} onClick={e => { e.stopPropagation(); remove(record); }}><Trash2 size={16}/></button></>}</div></article>)}</div> : <div className="aw-empty"><div><Icon size={27}/></div><h2>{text(cfg.empty)}</h2><p>{text(c('يمكنك إضافة سجل جديد من الزر أعلى الصفحة.','Use the action button above to add a new record.'))}</p><button className="aw-primary" onClick={openCreate}><CirclePlus size={17}/>{text(cfg.action)}</button></div>}
    </>}
    {editingSchedule && (() => {
      const scheduleRowsForEdit = (all.installments ?? [])
        .filter(row => (row.scheduleId ?? row.id) === editingSchedule.id)
        .slice()
        .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      const editCur = editingSchedule.currency || 'EGP';
      const fmtEditRowOption = (row: RecordItem, idx: number) => {
        const amt = new Intl.NumberFormat('en-US', { maximumFractionDigits: editCur === 'KWD' ? 3 : 0 }).format(parseFlexibleNumber(row.amount || 0));
        const st = row.status === 'paid' ? text(c('مدفوع','Paid')) : text(c('متبقي','Unpaid'));
        return `#${idx + 1} · ${row.date || '—'} · ${amt} ${editCur} (${st})`;
      };
      const linkedPropAsset = scheduleRowsForEdit[0]?.assetId ? (all.wealth ?? []).find(a => a.id === scheduleRowsForEdit[0].assetId) : undefined;
      const editUnitVal = computePropertyFinancials(linkedPropAsset, scheduleRowsForEdit).propertyValue;
      const editAreaNum = parseFlexibleNumber(editingSchedule.area || 0);
      const autoPpmPreview = editAreaNum > 0 && editUnitVal > 0 ? Math.round(editUnitVal / editAreaNum) : 0;
      return <div className="aw-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setEditingSchedule(null);}}><form className="aw-modal" onSubmit={saveScheduleEdit} dir={rtl?'rtl':'ltr'}>
        <header><div><span className="aw-eyebrow">{text(c('تعديل الجدول','EDIT SCHEDULE'))}</span><h2>{editingSchedule.title || text(c('تعديل جدول الأقساط','Edit installment schedule'))}</h2></div><button type="button" onClick={()=>setEditingSchedule(null)} aria-label={text(c('إغلاق','Close'))}><X size={20}/></button></header>
        <label>{text(c('اسم الجدول / العقار','Schedule / property name'))}<input required value={editingSchedule.title} onChange={e=>setEditingSchedule({...editingSchedule,title:e.target.value})}/></label>
        <div className="aw-form-grid">
          <label>{text(c('نوع الجدول','Schedule type'))}<select value={editingSchedule.scheduleType} onChange={e=>{const t=e.target.value as 'property'|'association'|'other';setEditingSchedule({...editingSchedule,scheduleType:t,currency:t==='association'?'EGP':editingSchedule.currency});}}><option value="property">{text(c('شقة / عقار','Property'))}</option><option value="association">{text(c('جمعية','Association'))}</option><option value="other">{text(c('أقساط أخرى','Other installments'))}</option></select></label>
          <label>{text(c('العملة','Currency'))}<select value={editingSchedule.currency} onChange={e=>setEditingSchedule({...editingSchedule,currency:e.target.value,accountId:''})} disabled={editingSchedule.scheduleType==='association'}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x=><option key={x}>{x}</option>)}</select></label>
        </div>
        <label>{text(c('حساب السداد / التحصيل (مصري أو كويتي — اختياري)','Funding / collection account (EGP or KWD — optional)'))}<select value={editingSchedule.accountId} onChange={e=>setEditingSchedule({...editingSchedule,accountId:e.target.value})}><option value="">{text(c('بدون ربط بحساب','No linked account'))}</option>{(all.money??[]).filter(row=>(row.kind==='bank'||row.kind==='cash')&&isCompatibleInstallmentAccount(row.currency, editingSchedule.currency)).map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}{row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}</option>)}</select></label>
        {editingSchedule.scheduleType==='property' && <>
          <div className="aw-form-grid">
            <label>{text(c('المساحة (م²)','Area (m²)'))}<input type="text" inputMode="decimal" value={editingSchedule.area} onChange={e=>setEditingSchedule({...editingSchedule,area:e.target.value})}/></label>
            <label>{text(c('سعر المتر دون الوديعة','Price per m² (excl. deposit)'))}<input type="text" inputMode="decimal" value={editingSchedule.pricePerMeter} onChange={e=>setEditingSchedule({...editingSchedule,pricePerMeter:e.target.value})} placeholder={autoPpmPreview > 0 ? text(c(`تلقائي: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`,`Auto: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`)) : text(c('يُحسب تلقائياً من المساحة','Auto-calculated from area'))}/></label>
          </div>
          <label>{text(c('تحديد الدفعة المقدمة (المقدم)','Select down payment source'))}
            <select
              value={editingSchedule.downPaymentSourceRowId}
              onChange={e => {
                const rowId = e.target.value;
                const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                if (picked) {
                  setEditingSchedule({
                    ...editingSchedule,
                    downPaymentSourceRowId: rowId,
                    downPayment: String(parseFlexibleNumber(picked.amount || 0)),
                    downPaymentDate: picked.paidDate || picked.date || '',
                    downPaymentStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                    downPaymentPaymentMethod: picked.paymentMethod || editingSchedule.downPaymentPaymentMethod,
                  });
                } else {
                  setEditingSchedule({ ...editingSchedule, downPaymentSourceRowId: '' });
                }
              }}
            >
              <option value="">{text(c('إدخال يدوي (أو تعديل المقدم الحالي)','Manual entry (or keep current)'))}</option>
              {scheduleRowsForEdit
                .filter(r => r.id !== editingSchedule.maintenanceSourceRowId)
                .map((r, idx) => <option key={r.id} value={r.id}>{text(c('من الجدول: ','From schedule: '))}{fmtEditRowOption(r, idx)}</option>)}
            </select>
          </label>
          <div className="aw-form-grid">
            <label>{text(c('قيمة المقدم','Down payment'))}<input type="text" inputMode="decimal" value={editingSchedule.downPayment} onChange={e=>setEditingSchedule({...editingSchedule,downPayment:e.target.value})}/></label>
            <label>{text(c('حالة المقدم','Down payment status'))}<select value={editingSchedule.downPaymentStatus} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('متوقع / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
          </div>
          <div className="aw-form-grid">
            <label>{text(c('تاريخ المقدم','Down payment date'))}<input type="date" value={editingSchedule.downPaymentDate} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentDate:e.target.value})}/></label>
            <label>{text(c('طريقة دفع المقدم','Down payment method'))}<input value={editingSchedule.downPaymentPaymentMethod} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentPaymentMethod:e.target.value})} placeholder={text(c('تحويل بنكي / كاش','Bank transfer / cash'))}/></label>
          </div>
          <label>{text(c('ملاحظات المقدم','Down payment notes'))}<input value={editingSchedule.downPaymentNotes} onChange={e=>setEditingSchedule({...editingSchedule,downPaymentNotes:e.target.value})} placeholder={text(c('ملاحظات اختيارية','Optional notes'))}/></label>
          <label>{text(c('تحديد وديعة الصيانة','Select maintenance deposit source'))}
            <select
              value={editingSchedule.maintenanceSourceRowId}
              onChange={e => {
                const rowId = e.target.value;
                const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                if (picked) {
                  setEditingSchedule({
                    ...editingSchedule,
                    maintenanceSourceRowId: rowId,
                    maintenanceDeposit: String(parseFlexibleNumber(picked.amount || 0)),
                    maintenanceDate: picked.paidDate || picked.date || '',
                    maintenanceDepositStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                  });
                } else {
                  setEditingSchedule({ ...editingSchedule, maintenanceSourceRowId: '' });
                }
              }}
            >
              <option value="">{text(c('إدخال يدوي (أو بدون ربط بصف)','Manual entry (not linked to a row)'))}</option>
              {scheduleRowsForEdit
                .filter(r => r.id !== editingSchedule.downPaymentSourceRowId)
                .map((r, idx) => <option key={r.id} value={r.id}>{text(c('من الجدول: ','From schedule: '))}{fmtEditRowOption(r, idx)}</option>)}
            </select>
          </label>
          <div className="aw-form-grid">
            <label>{text(c('وديعة الصيانة','Maintenance deposit'))}<input type="text" inputMode="decimal" value={editingSchedule.maintenanceDeposit} onChange={e=>setEditingSchedule({...editingSchedule,maintenanceDeposit:e.target.value})}/></label>
            <label>{text(c('تاريخ الوديعة','Maintenance date'))}<input type="date" value={editingSchedule.maintenanceDate} onChange={e=>setEditingSchedule({...editingSchedule,maintenanceDate:e.target.value})}/></label>
          </div>
          <label>{text(c('حالة الوديعة','Maintenance status'))}<select value={editingSchedule.maintenanceDepositStatus} onChange={e=>setEditingSchedule({...editingSchedule,maintenanceDepositStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('متوقع / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
          <div className="aw-form-grid">
            <label>{text(c('المصاريف الإدارية','Administrative fees'))}<input type="number" min="0" step="0.001" value={editingSchedule.adminFees} onChange={e=>setEditingSchedule({...editingSchedule,adminFees:e.target.value})}/></label>
            <label>{text(c('حالة الرسوم الإدارية','Administrative fees status'))}<select value={editingSchedule.adminFeesStatus} onChange={e=>setEditingSchedule({...editingSchedule,adminFeesStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
          </div>
          <div className="aw-form-grid">
            <label>{text(c('تاريخ الرسوم الإدارية','Administrative fees date'))}<input type="date" value={editingSchedule.adminFeesDate} onChange={e=>setEditingSchedule({...editingSchedule,adminFeesDate:e.target.value})}/></label>
            <label>{text(c('رسوم التأمين','Insurance fee'))}<input type="number" min="0" step="0.001" value={editingSchedule.insuranceFee} onChange={e=>setEditingSchedule({...editingSchedule,insuranceFee:e.target.value})}/></label>
          </div>
          <div className="aw-form-grid">
            <label>{text(c('حالة التأمين','Insurance status'))}<select value={editingSchedule.insuranceStatus} onChange={e=>setEditingSchedule({...editingSchedule,insuranceStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم / غير مدفوع','Upcoming / unpaid'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label>
            <label>{text(c('تاريخ التأمين','Insurance date'))}<input type="date" value={editingSchedule.insuranceDate} onChange={e=>setEditingSchedule({...editingSchedule,insuranceDate:e.target.value})}/></label>
          </div>
        </>}
        <label>{text(c('تحديث قيمة كل الأقساط غير المدفوعة (اختياري)','Update all unpaid installments amount (optional)'))}<input type="text" inputMode="decimal" value={editingSchedule.unpaidAmountOverride} onChange={e=>setEditingSchedule({...editingSchedule,unpaidAmountOverride:e.target.value})} placeholder={text(c('اتركه فارغاً للإبقاء على المبالغ الحالية','Leave empty to keep current amounts'))}/></label>
        <footer><button type="button" className="aw-secondary" onClick={()=>setEditingSchedule(null)}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ التعديلات','Save changes'))}</button></footer>
      </form></div>;
    })()}
    {section === 'installments' && count > 0 && <p className="aw-footnote">{text(c('كل قسط محفوظ كسجل مستقل. يمكنك تعديل قيمة أو تاريخ أو حالة أي قسط، بما في ذلك القسط الأخير.','Each installment is stored independently. You can edit the amount, date, or status of any payment, including the final one.'))}</p>}
    {modal && section === 'commitments' ? (() => {
      const catEmoji: Record<string, string> = {
        'سكن': '🏠',
        'قسط سيارة': '🚗',
        'قسط عقار': '🏢',
        'قسط عقاري': '🏢',
        'جمعية': '🤝',
        'تحويل لمصر': '🌍',
        'مرافق': '💡',
        'تعليم': '📚',
        'أسرة': '👨‍👩‍👧',
        'غذاء': '🛒',
        'مواصلات': '🚌',
        'تأمين': '🛡️',
        'ادخار': '💰',
        'أخرى': '📌'
      };
      return <div className="aw-backdrop cm-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setModal(false); }}>
        <form className="cm-modal" onSubmit={save} dir={rtl ? 'rtl' : 'ltr'}>
          <header className="cm-modal-head">
            <div className="cm-modal-title-group">
              <h2>{text(editing ? c('تعديل مصروف أو التزام','Edit expense or commitment') : c('إضافة مصروف أو التزام','Add expense or commitment'))}</h2>
              <span>AAMALY - YOUR LIFE IN BALANCE</span>
            </div>
            <button type="button" className="cm-modal-close" onClick={() => setModal(false)} aria-label={text(c('إغلاق','Close'))}><X size={18}/></button>
          </header>

          <label className="cm-field-title-box">
            <span>{text(c('اسم المصروف أو الالتزام','Expense or commitment name'))}</span>
            <input autoFocus required value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder={text(c('اكتب هنا...','write here'))}/>
          </label>

          <div className="cm-form-row">
            <label className="cm-field">
              <span>{text(c('العملة','Currency'))}</span>
              <div className="cm-control">
                <select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>
                  {['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
            </label>
            <label className="cm-field">
              <span>{text(c('المبلغ','Amount'))}</span>
              <div className="cm-control">
                <input inputMode="decimal" type="number" min="0" step="0.001" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} placeholder={draft.currency || '0'}/>
              </div>
            </label>
          </div>

          <div className="cm-form-row">
            <label className="cm-field">
              <span>{text(c('التاريخ / الاستحقاق','Date / due date'))}</span>
              <div className="cm-control cm-control-date">
                <input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value, startDate: e.target.value, dueDay: Number(e.target.value.slice(-2)) || 1 })}/>
              </div>
            </label>
            <label className="cm-field">
              <span>{text(c('الحالة','Status'))}</span>
              <div className="cm-control">
                <select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>
                  {cfg.status.map((s, i) => <option key={i} value={statusValues.commitments[i] ?? 'due'}>{text(s)}</option>)}
                </select>
              </div>
            </label>
          </div>

          <div className="cm-form-row">
            <label className="cm-field">
              <span>{text(c('التصنيف','Category'))}</span>
              <div className="cm-control">
                <select value={draft.category || draft.plannerCategory || 'سكن'} onChange={e => setDraft({ ...draft, category: e.target.value, plannerCategory: e.target.value })}>
                  {commitmentCategories.map(item => <option key={item} value={item}>{(catEmoji[item] ? `${catEmoji[item]} ` : '') + text(c(item, item))}</option>)}
                </select>
              </div>
            </label>
            <label className="cm-field">
              <span>{text(c('تكرار الالتزام','Recurrence'))}</span>
              <div className="cm-control">
                <select value={draft.recurrence || 'monthly'} onChange={e => setDraft({ ...draft, recurrence: e.target.value as 'once'|'monthly'|'yearly', endDate: e.target.value === 'once' ? '' : (draft.endDate || '') })}>
                  <option value="monthly">{text(c('شهرياً','Monthly'))}</option>
                  <option value="once">{text(c('مرة واحدة','One time'))}</option>
                  <option value="yearly">{text(c('سنوياً','Yearly'))}</option>
                </select>
              </div>
            </label>
          </div>

          <div className="cm-form-row">
            <label className="cm-field">
              <span>{text(c('الأولوية','Priority'))}</span>
              <div className="cm-control cm-control-icon">
                <Star size={14} className="cm-field-star" />
                <select value={draft.priority || 'essential'} onChange={e => setDraft({ ...draft, priority: e.target.value as 'essential'|'important'|'flexible' })}>
                  <option value="essential">{text(c('أساسي','Essential'))}</option>
                  <option value="important">{text(c('مهم','Important'))}</option>
                  <option value="flexible">{text(c('مرن','Flexible'))}</option>
                </select>
              </div>
            </label>
            <label className="cm-field">
              <span>{text(c('يوم الاستحقاق من الشهر','Due day of month'))}</span>
              <div className={'cm-control' + (draft.recurrence === 'once' ? ' is-disabled' : '')}>
                <input type="number" min="1" max="31" value={draft.dueDay ?? (Number((draft.date || '').slice(-2)) || 1)} onChange={e => setDraft({ ...draft, dueDay: Number(e.target.value) })} disabled={draft.recurrence === 'once'}/>
              </div>
            </label>
          </div>

          {draft.recurrence !== 'once' && <label className="cm-field cm-field-full">
            <span>{text(c('فترة التكرار','Recurrence period'))}</span>
            <div className="cm-control cm-control-enddate">
              <input type="date" min={draft.date} value={draft.endDate || ''} onChange={e => setDraft({ ...draft, endDate: e.target.value })} aria-label={text(c('ينتهي التكرار في','Repeat until'))}/>
              {!draft.endDate && <span className="cm-enddate-hint">{text(c('ينتهي التكرار في (اتركه فارغاً لو مستمر)','Ends on (leave empty if ongoing)'))}</span>}
            </div>
          </label>}

          <button type="button" className="cm-extra-toggle" onClick={() => setCommitmentFormExtraOpen(prev => !prev)}>
            {commitmentFormExtraOpen ? <ChevronDown size={14} /> : <Plus size={14} />}
            <span>{text(c(commitmentFormExtraOpen ? 'إخفاء الملاحظات' : 'إضافة ملاحظة أو جهة مرتبطة (اختياري)', commitmentFormExtraOpen ? 'Hide notes' : 'Add note or related entity (optional)'))}</span>
          </button>

          {commitmentFormExtraOpen && <div className="cm-form-row">
            <label className="cm-field">
              <span>{text(c('مرتبط بـ','Related to'))}</span>
              <div className="cm-control">
                <input value={draft.related} onChange={e => setDraft({ ...draft, related: e.target.value })} placeholder={text(c('اختياري','Optional'))}/>
              </div>
            </label>
            <label className="cm-field">
              <span>{text(c('ملاحظات','Notes'))}</span>
              <div className="cm-control">
                <input value={draft.details} onChange={e => setDraft({ ...draft, details: e.target.value })} placeholder={text(c('اختياري','Optional'))}/>
              </div>
            </label>
          </div>}

          {notice && <p className="aw-notice cm-modal-notice" role="alert">{notice}</p>}

          <footer className="cm-modal-actions">
            <button type="button" className="cm-btn-cancel" onClick={closeModal}>{text(c('إلغاء','Cancel'))}</button>
            <button type="submit" className="cm-btn-save"><Check size={17} strokeWidth={2.6}/><span>{text(c('حفظ','Save'))}</span></button>
          </footer>
        </form>
      </div>;
    })() : modal && <div className="aw-backdrop" role="presentation" onMouseDown={e => { if(e.target === e.currentTarget) closeModal(); }}><form className="aw-modal" noValidate onSubmit={section === 'installments' && !editing ? createSchedule : save} dir={rtl ? 'rtl' : 'ltr'}><header><div><span className="aw-eyebrow">{text(cfg.item)}</span><h2>{text(editing ? c('تعديل السجل','Edit record') : cfg.action)}</h2></div><button type="button" onClick={closeModal} aria-label={text(c('إغلاق','Close'))}><X size={20}/></button></header>
      {section==='money' && <label>{text(c('نوع السجل المالي','Financial record type'))}<select value={draft.kind ?? 'bank'} onChange={e=>{const kind=e.target.value;setDraft({...draft,kind,title:kind==='bank'?'حساب بنكي جديد':kind==='cash'?'حساب كاش جديد':kind==='income'?'إيراد جديد':kind==='expense'?'مصروف جديد':'تحويل جديد',openingBalance:kind==='bank'||kind==='cash'?(draft.openingBalance||draft.amount||'0'):draft.openingBalance,accountId:kind==='income'||kind==='expense'?draft.accountId:'',accountName:kind==='income'||kind==='expense'?draft.accountName:'',fromAccountId:kind==='transfer'?draft.fromAccountId:'',fromAccount:kind==='transfer'?draft.fromAccount:'',toAccountId:kind==='transfer'?draft.toAccountId:'',toAccount:kind==='transfer'?draft.toAccount:'',toCurrency:kind==='transfer'?draft.toCurrency:undefined,convertedAmount:kind==='transfer'?draft.convertedAmount:undefined});}}><option value="bank">{text(c('حساب بنكي','Bank account'))}</option><option value="cash">{text(c('محفظة نقدية','Cash wallet'))}</option><option value="income">{text(c('إيراد','Income'))}</option><option value="expense">{text(c('مصروف','Expense'))}</option><option value="transfer">{text(c('تحويل بين حسابات','Account transfer'))}</option></select></label>}
      <label>{text(section === 'money' ? (draft.kind === 'bank' ? c('اسم البنك','Bank name') : draft.kind === 'cash' ? c('اسم المحفظة النقدية','Cash wallet name') : draft.kind === 'expense' ? c('بيان المصروف','Expense description') : draft.kind === 'income' ? c('بيان الإيراد','Income description') : draft.kind === 'transfer' ? c('بيان التحويل','Transfer description') : c('اسم الحركة','Transaction name')) : cfg.fields)}<input autoFocus required value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder={text(c('اكتب الاسم هنا','Enter a name'))}/></label>
      {section === 'goals' && <><div className="aw-form-grid"><label>{text(c('المبلغ المدخر حالياً','Already saved'))}<input type="text" inputMode="decimal" value={draft.goalSavedAmount ?? '0'} onChange={e=>setDraft({...draft,goalSavedAmount:e.target.value})}/></label><label>{text(c('الموعد المستهدف','Target date'))}<input type="date" value={draft.goalDeadline ?? draft.date} onChange={e=>setDraft({...draft,goalDeadline:e.target.value})}/></label></div><label>{text(c('أولوية الهدف','Goal priority'))}<select value={draft.priority ?? 'important'} onChange={e=>setDraft({...draft,priority:e.target.value as RecordItem['priority']})}><option value="essential">{text(c('أساسي','Essential'))}</option><option value="important">{text(c('مهم','Important'))}</option><option value="flexible">{text(c('مرن','Flexible'))}</option></select></label></>}
      {section === 'wealth' && <>
        <div className="aw-form-grid"><label>{text(c('نوع الأصل','Asset type'))}<select value={draft.assetType ?? 'property'} onChange={e=>setDraft({...draft,assetType:e.target.value as RecordItem['assetType']})}><option value="property">{text(c('عقار','Property'))}</option><option value="vehicle">{text(c('سيارة','Vehicle'))}</option><option value="gold">{text(c('ذهب ومجوهرات','Gold & jewellery'))}</option><option value="investment">{text(c('استثمار','Investment'))}</option><option value="other">{text(c('أصل آخر','Other asset'))}</option></select></label><label>{text(c('الالتزامات المتبقية المرتبطة','Outstanding linked liabilities'))}<input type="text" inputMode="decimal" value={draft.liabilityAmount ?? ''} onChange={e=>setDraft({...draft,liabilityAmount:e.target.value})} placeholder="0"/><small className="aw-footnote">{text(c('لغير العقارات أو عند عدم وجود جدول أقساط مرتبط. لا تكرر التزامًا مسجلًا في جدول العقار.','For non-property assets or when no linked installment schedule exists. Do not duplicate a liability already recorded in a property schedule.'))}</small></label></div>
        <div className="aw-form-grid"><label>{text(c('سعر الشراء الأصلي','Original purchase price'))}<input type="text" inputMode="decimal" value={draft.purchaseAmount ?? ''} onChange={e=>setDraft({...draft,purchaseAmount:e.target.value})} placeholder="0"/></label><label>{text(c('تاريخ الشراء','Purchase date'))}<input type="date" value={draft.purchaseDate ?? ''} onChange={e=>setDraft({...draft,purchaseDate:e.target.value})}/></label></div>
        {(draft.assetType ?? 'property') === 'property' && <div className="aw-form-grid"><label>{text(c('الإيجار الشهري المتوقع','Expected monthly rent'))}<input type="text" inputMode="decimal" value={draft.rentalIncomeMonthly ?? ''} onChange={e=>setDraft({...draft,rentalIncomeMonthly:e.target.value})} placeholder="0"/></label><label>{text(c('المساحة (م²)','Area (m²)'))}<input type="text" inputMode="decimal" value={draft.area ?? ''} onChange={e=>setDraft({...draft,area:e.target.value})}/></label></div>}
        {draft.assetType === 'vehicle' && <div className="aw-form-grid"><label>{text(c('الشركة المصنعة','Make'))}<input value={draft.vehicleMake ?? ''} onChange={e=>setDraft({...draft,vehicleMake:e.target.value})}/></label><label>{text(c('الموديل','Model'))}<input value={draft.vehicleModel ?? ''} onChange={e=>setDraft({...draft,vehicleModel:e.target.value})}/></label><label>{text(c('سنة الصنع','Model year'))}<input type="text" inputMode="numeric" value={draft.vehicleYear ?? ''} onChange={e=>setDraft({...draft,vehicleYear:e.target.value})}/></label><label>{text(c('عداد الكيلومترات','Odometer (km)'))}<input type="text" inputMode="numeric" value={draft.vehicleOdometer ?? ''} onChange={e=>setDraft({...draft,vehicleOdometer:e.target.value})}/></label></div>}
        {draft.assetType === 'gold' && <div className="aw-form-grid"><label>{text(c('الوزن بالجرام','Weight (grams)'))}<input type="text" inputMode="decimal" value={draft.goldWeightGrams ?? ''} onChange={e=>setDraft({...draft,goldWeightGrams:e.target.value})}/></label><label>{text(c('العيار','Karat'))}<select value={draft.goldKarat ?? '21'} onChange={e=>setDraft({...draft,goldKarat:e.target.value})}><option value="24">24</option><option value="22">22</option><option value="21">21</option><option value="18">18</option><option value="14">14</option></select></label></div>}
        {draft.assetType === 'investment' && <div className="aw-form-grid"><label>{text(c('عدد الوحدات / الأسهم','Units / shares'))}<input type="text" inputMode="decimal" value={draft.investmentUnits ?? ''} onChange={e=>setDraft({...draft,investmentUnits:e.target.value})}/></label><label>{text(c('العائد السنوي المتوقع (%)','Expected annual return (%)'))}<input type="text" inputMode="decimal" value={draft.investmentAnnualReturn ?? ''} onChange={e=>setDraft({...draft,investmentAnnualReturn:e.target.value})}/></label></div>}
        <div className="aw-form-grid"><label>{text(c('نسبة ملكيتي في الأصل (%)','My ownership share (%)'))}<input type="text" inputMode="decimal" value={draft.ownershipSharePercent ?? '100'} onChange={e=>setDraft({...draft,ownershipSharePercent:e.target.value})} placeholder="100"/></label><label>{text(c('اسم الشريك (اختياري)','Partner name (optional)'))}<input value={draft.partnerName ?? ''} onChange={e=>setDraft({...draft,partnerName:e.target.value})} placeholder={text(c('اسم الشريك','Partner name'))}/></label></div>
        <div className="aw-form-grid"><label>{text(c('تاريخ آخر تقييم','Last valuation date'))}<input type="date" value={draft.valuationDate ?? draft.date} onChange={e=>setDraft({...draft,valuationDate:e.target.value})}/></label><label>{text(c('مصدر التقييم','Valuation source'))}<input value={draft.valuationSource ?? ''} onChange={e=>setDraft({...draft,valuationSource:e.target.value})} placeholder={text(c('مثال: سعر السوق / مثمن','e.g. Market price / appraiser'))}/></label></div>
      </>}
      {section === 'people' && <label>{text(c('نوع الحساب / الجهة','Entity type'))}<select value={draft.entityType ?? 'person'} onChange={e => setDraft({ ...draft, entityType: e.target.value as 'person' | 'company', category: e.target.value === 'company' ? 'شركة / جهة' : 'شخص' })}><option value="person">{text(c('شخص','Person'))}</option><option value="company">{text(c('شركة / جهة مستقلة','Independent company / entity'))}</option></select></label>}
      {section === 'money' && <><div className="aw-form-grid"><label>{text(c(draft.kind === 'bank' || draft.kind === 'cash' ? 'الرصيد الافتتاحي' : draft.kind === 'transfer' ? 'المبلغ الخارج من حساب المصدر' : 'المبلغ', draft.kind === 'bank' || draft.kind === 'cash' ? 'Opening balance' : draft.kind === 'transfer' ? 'Amount sent from source account' : 'Amount'))}<input type="text" inputMode="decimal" required value={draft.kind === 'bank' || draft.kind === 'cash' ? (draft.openingBalance ?? draft.amount) : draft.amount} onChange={e => setDraft({...draft, amount:e.target.value, openingBalance: draft.kind === 'bank' || draft.kind === 'cash' ? e.target.value : draft.openingBalance, convertedAmount: draft.kind === 'transfer' ? '' : draft.convertedAmount})}/></label><label>{text(c('العملة','Currency'))}<select disabled={draft.kind === 'transfer'} value={draft.currency} onChange={e=>setDraft({...draft,currency:e.target.value})}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x=><option key={x}>{x}</option>)}</select></label></div>{draft.kind === 'bank' && <div className="aw-form-grid"><label>{text(c('الدولة','Country'))}<select value={draft.country ?? 'KW'} onChange={e=>setDraft({...draft,country:e.target.value as 'EG'|'KW'})}><option value="KW">{text(c('الكويت','Kuwait'))}</option><option value="EG">{text(c('مصر','Egypt'))}</option></select></label><label>{text(c('آخر 4 أرقام من الحساب (اختياري)','Last 4 account digits (optional)'))}<input inputMode="numeric" maxLength={4} value={draft.accountNumber ?? ''} onChange={e=>setDraft({...draft,accountNumber:e.target.value.replace(/\D/g,'').slice(0,4)})}/></label></div>}{(draft.kind === 'expense' || draft.kind === 'income') && <div className="aw-form-grid"><label>{text(c('التصنيف','Category'))}<select value={draft.category ?? ''} onChange={e=>setDraft({...draft,category:e.target.value})}><option value="">{text(c('اختر التصنيف','Choose category'))}</option>{(draft.kind === 'expense' ? moneyCategories.expense : moneyCategories.income).map(x=><option key={x} value={x}>{text(c(x,x))}</option>)}</select></label><label>{text(c(draft.kind === 'expense' ? 'طريقة الدفع' : 'طريقة التحصيل',draft.kind === 'expense' ? 'Payment method' : 'Collection method'))}<select value={draft.paymentMethod ?? ''} onChange={e=>setDraft({...draft,paymentMethod:e.target.value})}><option value="">{text(c('غير محدد','Not specified'))}</option><option value="bank">{text(c('تحويل بنكي','Bank transfer'))}</option><option value="cash">{text(c('نقدي','Cash'))}</option><option value="card">{text(c('بطاقة','Card'))}</option></select></label><label>{text(c('الحساب المرتبط','Linked account'))}<select required={draft.kind==='expense'} value={draft.accountId ?? ''} onChange={e=>{const account=(all.money??[]).find(row=>row.id===e.target.value);setDraft({...draft,accountId:e.target.value,accountName:account?.title??''});}}><option value="">{text(c(draft.kind==='expense'?'اختر حساب السداد':'بدون ربط','Select payment account'))}</option>{(all.money ?? []).filter(row=>(row.kind==='bank'||row.kind==='cash')&&row.currency===draft.currency).map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}</option>)}</select></label></div>}{draft.kind === 'transfer' && <div className="aw-form-grid"><label>{text(c('من حساب','From account'))}<select required value={draft.fromAccountId ?? ''} onChange={e=>{const account=(all.money??[]).find(row=>row.id===e.target.value);setDraft({...draft,fromAccountId:e.target.value,fromAccount:account?.title??'',currency:account?.currency??draft.currency,convertedAmount:''});}}><option value="">{text(c('اختر الحساب','Select account'))}</option>{(all.money??[]).filter(row=>row.kind==='bank'||row.kind==='cash').map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}</option>)}</select></label><label>{text(c('إلى حساب','To account'))}<select required value={draft.toAccountId ?? ''} onChange={e=>{const account=(all.money??[]).find(row=>row.id===e.target.value);setDraft({...draft,toAccountId:e.target.value,toAccount:account?.title??'',toCurrency:account?.currency??'',convertedAmount:''});}}><option value="">{text(c('اختر الحساب','Select account'))}</option>{(all.money??[]).filter(row=>row.kind==='bank'||row.kind==='cash').map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}</option>)}</select></label></div>}{transferFromAccount && transferToAccount && transferFromAccount.currency !== transferToAccount.currency && <label>{text(c('المبلغ المستلم في حساب الوجهة','Amount received in destination account'))}<input type="text" inputMode="decimal" required value={draft.convertedAmount ?? ''} onChange={e=>setDraft({...draft,convertedAmount:e.target.value,toCurrency:transferToAccount.currency})}/><small className="aw-footnote">{text(c('أدخل المبلغ الفعلي بعد تحويل العملة. سيتم خصم مبلغ المصدر وإضافة مبلغ الوجهة بعملته.','Enter the actual amount received after conversion. The source amount is deducted and the destination amount is credited in its own currency.'))}</small></label>}</>}
        {section === 'installments' && !editing ? <>
        <label>{text(c('نوع الجدول','Schedule type'))}<select value={schedule.type} onChange={e=>{const type=e.target.value as 'property'|'association'|'other';setSchedule({...schedule,type,assetId:type==='property'?'new':''});if(type==='association')setDraft(prev=>({...prev,currency:'EGP'}));}}><option value="property">{text(c('شقة / عقار','Apartment / property'))}</option><option value="association">{text(c('جمعية','Association'))}</option><option value="other">{text(c('أقساط أخرى','Other installments'))}</option></select></label>
        <label>{text(c('إجمالي قيمة الجدول','Schedule total'))}<input required type="text" inputMode="decimal" value={schedule.total} onChange={e => { const totalStr=e.target.value; const totalNum=parseFlexibleNumber(totalStr); const areaNum=parseFlexibleNumber(schedule.area); setSchedule({ ...schedule, total: totalStr, pricePerMeter: areaNum>0&&totalNum>0?(Math.round(totalNum/areaNum*100)/100).toString():schedule.pricePerMeter }); }}/></label>
        <label>{text(c('العملة','Currency'))}<select value={draft.currency} onChange={e => setDraft({ ...draft, currency: schedule.type==='association'?'EGP':e.target.value, accountId: '' })}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x => <option key={x}>{x}</option>)}</select></label><label>{text(c('حساب السداد / التحصيل (مصري أو كويتي — اختياري)','Payment / collection account (EGP or KWD — optional)'))}<select value={schedule.accountId} onChange={e=>setSchedule({...schedule,accountId:e.target.value})}><option value="">{text(c('بدون ربط بحساب','No linked account'))}</option>{(all.money??[]).filter(row=>(row.kind==='bank'||row.kind==='cash')&&isCompatibleInstallmentAccount(row.currency, schedule.type==='association'?'EGP':draft.currency)).map(row=><option key={row.id} value={row.id}>{row.title} · {row.currency}{row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}</option>)}</select></label>
        <div className="aw-form-grid"><label>{text(c(schedule.type==='association'?'عدد الشهور':'عدد الأقساط',schedule.type==='association'?'Number of months':'Number of installments'))}<input required type="number" min="1" max="600" step="1" value={schedule.count} onChange={e => setSchedule({ ...schedule, count: e.target.value })}/></label>{schedule.type!=='association' && <label>{text(c('دورية السداد','Frequency'))}<select value={schedule.frequency} onChange={e => setSchedule({ ...schedule, frequency: e.target.value })}><option value="monthly">{text(c('شهري','Monthly'))}</option><option value="quarterly">{text(c('ربع سنوي','Quarterly'))}</option><option value="yearly">{text(c('سنوي','Yearly'))}</option></select></label>}</div><div className="aw-form-grid"><label>{text(c('قيمة آخر قسط (اختياري)','Final installment amount (optional)'))}<input type="text" inputMode="decimal" min="0" value={schedule.lastInstallmentAmount} onChange={e=>setSchedule({...schedule,lastInstallmentAmount:e.target.value})} placeholder={text(c('اتركه فارغًا للحساب التلقائي','Leave blank for automatic calculation'))}/></label></div><p className="aw-footnote">{text(c('سيتم حساب الأقساط السابقة تلقائيًا على أساس قيمة آخر قسط التي أدخلتها.','Earlier installments will be calculated automatically based on your final installment amount.'))}</p>
        {schedule.type==='property' && <>
          <label>{text(c('ربط بالأصل العقاري','Link to property asset'))}<select value={schedule.assetId} onChange={e=>{const asset=(all.wealth??[]).find(item=>item.id===e.target.value);setSchedule({...schedule,assetId:e.target.value,total:asset?.amount||schedule.total,area:asset?.area||'',pricePerMeter:asset?.pricePerMeter||'',downPayment:asset?.downPayment||'',downPaymentStatus:asset?.downPaymentStatus||'upcoming',adminFees:asset?.adminFees||'',adminFeesDate:asset?.adminFeesDate||'',adminFeesStatus:asset?.adminFeesStatus||(asset?.adminFees?'paid':'upcoming'),insuranceFee:asset?.insuranceFee||'',insuranceDate:asset?.insuranceDate||'',insuranceStatus:asset?.insuranceStatus||'upcoming',maintenanceDeposit:asset?.maintenanceDeposit||'',maintenanceDepositStatus:asset?.maintenanceDepositStatus||'upcoming',maintenanceDate:asset?.maintenanceDate||'',downPaymentDate:asset?.downPaymentDate||''});if(asset)setDraft(prev=>({...prev,currency:asset.currency||prev.currency,title:asset.title||prev.title}));}}><option value="new">{text(c('إضافة أصل جديد تلقائياً','Create a new asset automatically'))}</option>{(all.wealth??[]).map(asset=><option key={asset.id} value={asset.id}>{asset.title}{parseFlexibleNumber(asset.ownershipSharePercent ?? '100') < 100 ? ` (${asset.ownershipSharePercent}%)` : ''}{asset.isDemo?' · DEMO':''}</option>)}</select></label>
          {(() => {
            const linkedAsset = schedule.assetId && schedule.assetId !== 'new' ? (all.wealth ?? []).find(item => item.id === schedule.assetId) : undefined;
            const linkedShare = linkedAsset ? parseFlexibleNumber(linkedAsset.ownershipSharePercent ?? '100') : 100;
            return linkedAsset && linkedShare > 0 && linkedShare < 100 ? (
              <div className="sch-share-banner" role="note">
                <strong>{text(c(`نسبة ملكيتك في «${linkedAsset.title}»: ${linkedShare}%`, `Your share in "${linkedAsset.title}": ${linkedShare}%`))}</strong>
                <span>{text(c('أدخل إجمالي قيمة الجدول بالكامل، وسيتم احتساب وعرض الأقساط المرتبطة بك حسب نصيبك فقط تلقائياً.','Enter the full schedule total — linked installments will automatically be calculated and shown for your share only.'))}</span>
              </div>
            ) : null;
          })()}
          <div className="aw-form-grid"><label>{text(c('المساحة (م²)','Area (m²)'))}<input type="text" inputMode="decimal" value={schedule.area} onChange={e=>{const areaStr=e.target.value;const areaNum=parseFlexibleNumber(areaStr);const totalNum=parseFlexibleNumber(schedule.total);setSchedule({...schedule,area:areaStr,pricePerMeter:areaNum>0&&totalNum>0?(Math.round(totalNum/areaNum*100)/100).toString():schedule.pricePerMeter});}}/></label><label>{text(c('سعر المتر','Price per m²'))}<input type="text" inputMode="decimal" value={schedule.pricePerMeter} onChange={e=>setSchedule({...schedule,pricePerMeter:e.target.value})}/></label></div>
          <div className="aw-form-grid"><label>{text(c('المقدم','Down payment'))}<input type="text" inputMode="decimal" value={schedule.downPayment} onChange={e=>setSchedule({...schedule,downPayment:e.target.value})}/></label><label>{text(c('حالة المقدم','Down payment status'))}<select value={schedule.downPaymentStatus} onChange={e=>setSchedule({...schedule,downPaymentStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم','Upcoming'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label></div><div className="aw-form-grid"><label>{text(c('المصاريف الإدارية','Admin fees'))}<input type="text" inputMode="decimal" value={schedule.adminFees || ''} onChange={e=>setSchedule({...schedule,adminFees:e.target.value})}/></label></div>
          <div className="aw-form-grid"><label>{text(c('حالة الرسوم الإدارية','Admin fees status'))}<select value={schedule.adminFeesStatus || 'upcoming'} onChange={e=>setSchedule({...schedule,adminFeesStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم','Upcoming'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label><label>{text(c('تاريخ الرسوم الإدارية','Admin fees date'))}<input type="date" value={schedule.adminFeesDate || draft.date} onChange={e=>setSchedule({...schedule,adminFeesDate:e.target.value})}/></label></div>
          <div className="aw-form-grid"><label>{text(c('رسوم التأمين','Insurance fee'))}<input type="text" inputMode="decimal" value={schedule.insuranceFee || ''} onChange={e=>setSchedule({...schedule,insuranceFee:e.target.value})}/></label><label>{text(c('حالة التأمين','Insurance status'))}<select value={schedule.insuranceStatus || 'upcoming'} onChange={e=>setSchedule({...schedule,insuranceStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم','Upcoming'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label></div>
          <label>{text(c('تاريخ التأمين','Insurance date'))}<input type="date" value={schedule.insuranceDate || draft.date} onChange={e=>setSchedule({...schedule,insuranceDate:e.target.value})}/></label>
          <div className="aw-form-grid"><label>{text(c('وديعة الصيانة','Maintenance deposit'))}<input type="text" inputMode="decimal" value={schedule.maintenanceDeposit} onChange={e=>setSchedule({...schedule,maintenanceDeposit:e.target.value})}/></label><label>{text(c('حالة وديعة الصيانة','Maintenance deposit status'))}<select value={schedule.maintenanceDepositStatus} onChange={e=>setSchedule({...schedule,maintenanceDepositStatus:e.target.value as 'paid'|'upcoming'})}><option value="upcoming">{text(c('قادم','Upcoming'))}</option><option value="paid">{text(c('مدفوع','Paid'))}</option></select></label></div><div className="aw-form-grid"><label>{text(c('تاريخ دفع المقدم','Down payment date'))}<input type="date" value={schedule.downPaymentDate} onChange={e=>setSchedule({...schedule,downPaymentDate:e.target.value})}/></label><label>{text(c('تاريخ وديعة الصيانة','Maintenance deposit date'))}<input type="date" value={schedule.maintenanceDate} onChange={e=>setSchedule({...schedule,maintenanceDate:e.target.value})}/></label></div>
          {!(all.wealth??[]).length && <p className="aw-notice">{text(c('لا يوجد أصل عقاري مسجل؛ سيتم إنشاء الأصل وربطه تلقائياً بعد الحفظ.','No property is registered; a new asset will be created and linked automatically on save.'))}</p>}
        </>}
        {schedule.type==='other' && <>
          <label>{text(c('ربط القسط بأصل مسجل (اختياري)','Link installments to an existing asset (optional)'))}<select value={schedule.assetId === 'new' ? '' : schedule.assetId} onChange={e=>{const asset=(all.wealth??[]).find(item=>item.id===e.target.value);setSchedule({...schedule,assetId:e.target.value});if(asset)setDraft(prev=>({...prev,title:asset.title,currency:asset.currency||prev.currency}));}}><option value="">{text(c('بدون ربط بأصل','No linked asset'))}</option>{(all.wealth??[]).filter(asset=>!asset.isDemo&&asset.status!=='disposed').map(asset=><option key={asset.id} value={asset.id}>{asset.title}{parseFlexibleNumber(asset.ownershipSharePercent ?? '100') < 100 ? ` (${asset.ownershipSharePercent}%)` : ''}</option>)}</select></label>
          {(() => {
            const linkedAsset = schedule.assetId && schedule.assetId !== 'new' ? (all.wealth ?? []).find(item => item.id === schedule.assetId) : undefined;
            const linkedShare = linkedAsset ? parseFlexibleNumber(linkedAsset.ownershipSharePercent ?? '100') : 100;
            return linkedAsset && linkedShare > 0 && linkedShare < 100 ? (
              <div className="sch-share-banner" role="note">
                <strong>{text(c(`نسبة ملكيتك في «${linkedAsset.title}»: ${linkedShare}%`, `Your share in "${linkedAsset.title}": ${linkedShare}%`))}</strong>
                <span>{text(c('سيتم احتساب وعرض الأقساط المرتبطة بهذا الأصل حسب نصيبك فقط تلقائياً.','Installments linked to this asset will automatically reflect your ownership share only.'))}</span>
              </div>
            ) : null;
          })()}
        </>}
        {schedule.type==='association' && <><label>{text(c('عدد دفعات التحصيل لكل شهر','Collection tranches per month'))}<input type="number" min="1" max="6" value={schedule.trancheCount} onChange={e=>setSchedule({...schedule,trancheCount:e.target.value})}/></label><p className="aw-footnote">{text(c('سيتم إنشاء دفعات تحصيل مستقلة لكل شهر، مع إمكانية تسجيل تاريخ التحصيل الفعلي.','Separate collection tranches will be created for each month, with actual collection dates tracked.'))}</p></>}
        <div className="aw-form-grid"><label>{text(c('الدفعة السنوية (اختياري)','Annual payment (optional)'))}<input type="text" inputMode="decimal" value={schedule.annualAmount} onChange={e=>setSchedule({...schedule,annualAmount:e.target.value})} placeholder="0"/></label><label>{text(c('تاريخ أول دفعة سنوية','First annual payment date'))}<input type="date" value={schedule.annualDate} onChange={e=>setSchedule({...schedule,annualDate:e.target.value})}/></label></div><label>{text(c('تاريخ آخر قسط','Final installment date'))}<input type="date" value={schedule.lastDate || calculatedLastDate} onChange={e=>{const lastDate=e.target.value;setSchedule({...schedule,lastDate});if(lastDate)setDraft(prev=>({...prev,date:calculateFirstInstallmentDate(lastDate,Math.max(1,Number(schedule.count)||1),schedule.frequency)}));}}/></label><label>{text(c('تاريخ آخر قسط تم سداده (اختياري)','Date of last installment already paid (optional)'))}<input type="date" value={schedule.lastPaidDate} min={draft.date} max={schedule.lastDate || calculatedLastDate} onChange={e=>setSchedule({...schedule,lastPaidDate:e.target.value})}/></label><p className="aw-footnote">{text(c('الدفعة السنوية اختيارية وتُضاف بشكل مستقل مرة كل سنة. تاريخ آخر قسط يُطبّق على القسط الدوري الأخير فقط.','Annual payments are optional and added separately once per year. The final date applies only to the last recurring installment.'))}</p></> : section !== 'money' ? <><div className="aw-form-grid"><label>{text(section === 'wealth' ? c('القيمة الحالية للأصل','Current asset value') : c('المبلغ','Amount'))}<input type="text" inputMode="decimal" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} placeholder="0"/></label><label>{text(c('العملة','Currency'))}<select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x => <option key={x}>{x}</option>)}</select></label></div></> : null}
      <div className="aw-form-grid"><label>{text(c(section === 'installments' && !editing ? 'تاريخ أول قسط' : 'التاريخ / الاستحقاق',section === 'installments' && !editing ? 'First installment date' : 'Date / due date'))}<input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })}/></label>{!(section === 'installments' && !editing) && <label>{text(c('الحالة','Status'))}<select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>{cfg.status.map((s,i) => <option key={i} value={statusValues[section][i] ?? 'active'}>{text(s)}</option>)}</select></label>}</div>
      <label>{text(section === 'money' && draft.kind === 'expense' ? c('المستفيد / المورد','Payee / vendor') : section === 'money' && draft.kind === 'income' ? c('مصدر الإيراد','Income source') : section === 'money' && draft.kind === 'transfer' ? c('مرجع التحويل (اختياري)','Transfer reference (optional)') : c('مرتبط بـ (اختياري)','Related to (optional)'))}<input value={draft.related} onChange={e => setDraft({ ...draft, related: e.target.value })} placeholder={text(c('اكتب التفاصيل هنا','Enter details here'))}/></label><label>{text(c('ملاحظات','Notes'))}<textarea rows={3} value={draft.details} onChange={e => setDraft({ ...draft, details: e.target.value })}/></label>
      {notice && <p className="aw-notice" role="alert">{notice}</p>}<footer><button type="button" className="aw-secondary" onClick={closeModal}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ','Save'))}</button></footer>
    </form></div>}
    </>
  </section>;
}



type CreditCardMove = { id: string; cardId: string; kind: 'purchase' | 'payment'; amount: number; date: string; note: string; accountId?: string; kfhAllocations?: KfhCommitmentAllocation[]; updatedAt?: string };
type CreditCardAccount = { id: string; bank: string; limit: number; repayment: 'full' | 'capped'; monthlyCap: number; monthlyFee: number; annualFee: number; annualFeeMonth: number; oneTimeFee?: number; oneTimeFeeDate?: string; active?: boolean; repaymentScheduleCreated?: boolean; updatedAt?: string };
const creditCardBrand = (card: CreditCardAccount): 'kfh' | 'warba' | 'other' => {
  const identity = `${card.id ?? ''} ${card.bank ?? ''}`.normalize('NFKC').toLocaleLowerCase();
  if (/kfh|kuwait\s*finance\s*house|بيت\s*التمويل|التمويل\s*الكويتي/.test(identity)) return 'kfh';
  if (/warba|وربة/.test(identity)) return 'warba';
  return 'other';
};
const CARD_COMMITMENT_PREFIX = 'credit-card-obligation:';
function readActiveCardPlanRows(cardId: string): FinanceRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const data = raw ? JSON.parse(raw) as Record<string, FinanceRecord[]> : {};
    return getActiveCardRepaymentPlanRows(cardId, [...(data.commitments || []), ...(data.salary || [])]);
  } catch {
    return [];
  }
}
function updateCardCommitments(cardId: string, closeFuture = false) {
  if (!closeFuture) return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const all = raw ? JSON.parse(raw) as Record<string, RecordItem[]> : {};
    const rows = Array.isArray(all.commitments) ? all.commitments : [];
    const todayDate = today();
    // Closing a card stops only its future recurring/one-time fee forecasts.
    // Repayment installments and other card-linked debt obligations must remain intact.
    all.commitments = rows.filter(row => !(
      row.sourceCardId === cardId &&
      (row.sourceCardFeeType === 'monthly+annual' || row.sourceCardFeeType === 'one-time') &&
      row.date > todayDate &&
      row.status !== 'completed' &&
      row.status !== 'paid'
    ));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new Event('aamaly-workspace-updated'));
  } catch { /* Keep card data usable if the obligations store is unavailable. */ }
}
function syncCardFeeCommitments(cards: CreditCardAccount[]) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const all = raw ? JSON.parse(raw) as Record<string, RecordItem[]> : {};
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
  } catch { /* Fee forecasts must never block credit card usage. */ }
}
const CREDIT_CARDS_KEY = 'aamaly-credit-cards-v1';
function CreditCardsPanel({ language }: { language: Lang }) {
  const CARD_FORM_DRAFT_KEY = 'aamaly-credit-card-form-draft-v1';
  const savedCardForm = (() => {
    try { return JSON.parse(localStorage.getItem(CARD_FORM_DRAFT_KEY) || '{}') as Partial<{ selected: string; showAddCard: boolean; newCardName: string; newCardLimit: string; newCardRepayment: 'full'|'capped'; newCardMonthlyCap: string; newCardAnnualFee: string; newCardMonthlyFee: string; newCardAnnualFeeMonth: string; newCardOneTimeFee: string; newCardOneTimeFeeDate: string; scheduleAmount: string; scheduleMonths: string; scheduleInterest: string; moveKind: 'purchase'|'payment'; paymentAccountId: string; amount: string; date: string; note: string }>; }
    catch { return {}; }
  })();
  const rtl = language === 'ar';
  const text = (ar: string, en: string) => rtl ? ar : en;
  const [cards, setCards] = useState<CreditCardAccount[]>(() => {
    try { const raw = localStorage.getItem(CREDIT_CARDS_KEY); const parsed = raw ? JSON.parse(raw) : null; return Array.isArray(parsed?.cards) ? (parsed.cards as CreditCardAccount[]).map(card => ({ ...card, monthlyCap: card.monthlyCap ?? 0, monthlyFee: card.monthlyFee ?? 0, annualFee: card.annualFee ?? 0, annualFeeMonth: creditCardBrand(card) === 'kfh' && Number(card.annualFee) === 25 && Number(card.annualFeeMonth) === 1 ? 2 : (card.annualFeeMonth ?? 2), active: card.active !== false })) : []; }
    catch { return []; }
  });
  const [moves, setMoves] = useState<CreditCardMove[]>(() => {
    try { const raw = localStorage.getItem(CREDIT_CARDS_KEY); const parsed = raw ? JSON.parse(raw) : null; return Array.isArray(parsed?.moves) ? parsed.moves : []; }
    catch { return []; }
  });
  const [selected, setSelected] = useState(savedCardForm.selected || '');
  const [showAddCard, setShowAddCard] = useState(savedCardForm.showAddCard === true);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [newCardName, setNewCardName] = useState(savedCardForm.newCardName || '');
  const [newCardLimit, setNewCardLimit] = useState(savedCardForm.newCardLimit || '');
  const [newCardRepayment, setNewCardRepayment] = useState<'full'|'capped'>(savedCardForm.newCardRepayment || 'full');
  const [newCardMonthlyCap, setNewCardMonthlyCap] = useState(savedCardForm.newCardMonthlyCap || '');
  const [newCardAnnualFee, setNewCardAnnualFee] = useState(savedCardForm.newCardAnnualFee || '0');
  const [newCardMonthlyFee, setNewCardMonthlyFee] = useState(savedCardForm.newCardMonthlyFee || '0');
  const [newCardAnnualFeeMonth, setNewCardAnnualFeeMonth] = useState(savedCardForm.newCardAnnualFeeMonth || '2');
  const [newCardOneTimeFee, setNewCardOneTimeFee] = useState(savedCardForm.newCardOneTimeFee || '0');
  const [newCardOneTimeFeeDate, setNewCardOneTimeFeeDate] = useState(savedCardForm.newCardOneTimeFeeDate || today());
  const [closeChoice, setCloseChoice] = useState<CreditCardAccount | null>(null);
  const [scheduleAmount, setScheduleAmount] = useState(savedCardForm.scheduleAmount || '');
  const [scheduleMonths, setScheduleMonths] = useState(savedCardForm.scheduleMonths || '3');
  const [scheduleInterest, setScheduleInterest] = useState(savedCardForm.scheduleInterest || '0');
  const [moveKind, setMoveKind] = useState<'purchase'|'payment'>(savedCardForm.moveKind || 'purchase');
  const [paymentAccountId, setPaymentAccountId] = useState(savedCardForm.paymentAccountId || '');
  const [amount, setAmount] = useState(savedCardForm.amount || '');
  const [date, setDate] = useState(savedCardForm.date || today());
  const [note, setNote] = useState(savedCardForm.note || '');
  const [notice, setNotice] = useState('');
  const [planRevision, setPlanRevision] = useState(0);
  const skipCardStoreWriteRef = useRef(false);
  const previousCardStoreRef = useRef({ cards, moves });
  useEffect(() => {
    const refreshFromCloud = () => {
      const latest = readCreditCardStore();
      skipCardStoreWriteRef.current = true;
      setCards(latest.cards as CreditCardAccount[]);
      setMoves(latest.moves as CreditCardMove[]);
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
  }, []);
  useEffect(() => {
    if (skipCardStoreWriteRef.current) {
      skipCardStoreWriteRef.current = false;
      previousCardStoreRef.current = { cards, moves };
      return;
    }
    try {
      const auditEntries = buildWorkspaceAuditEntries(
        { cards: previousCardStoreRef.current.cards, moves: previousCardStoreRef.current.moves },
        { cards, moves } as unknown as Record<string, unknown>
      );
      if (auditEntries.length) localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(appendAuditEntries(readAuditLog(), auditEntries)));
      previousCardStoreRef.current = { cards, moves };
      localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({ cards, moves }));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    } catch { setNotice(text('تعذر حفظ بيانات البطاقات على الجهاز.','Could not save card data on this device.')); }
  }, [cards, moves]);
  useEffect(() => {
    if (!cards.length) {
      if (selected) setSelected('');
      return;
    }
    if (!selected || !cards.some(card => card.id === selected)) {
      setSelected(cards[0].id);
    }
  }, [cards, selected]);
  useEffect(() => { syncCardFeeCommitments(cards); }, [cards]);
  useEffect(() => {
    try {
      localStorage.setItem(CARD_FORM_DRAFT_KEY, JSON.stringify({ selected, showAddCard, newCardName, newCardLimit, newCardRepayment, newCardMonthlyCap, newCardAnnualFee, newCardMonthlyFee, newCardAnnualFeeMonth, newCardOneTimeFee, newCardOneTimeFeeDate, scheduleAmount, scheduleMonths, scheduleInterest, moveKind, paymentAccountId, amount, date, note }));
    } catch { /* Card form drafts must not block card data saves. */ }
  }, [selected, showAddCard, newCardName, newCardLimit, newCardRepayment, newCardMonthlyCap, newCardAnnualFee, newCardMonthlyFee, newCardAnnualFeeMonth, newCardOneTimeFee, newCardOneTimeFeeDate, scheduleAmount, scheduleMonths, scheduleInterest, moveKind, paymentAccountId, amount, date, note]);
  const balanceFor = (id: string) => sumMoneyValues(moves.filter(m => m.cardId === id).map(m => (m.kind === 'purchase' ? m.amount : -m.amount)));
  const fmt = (n: number) => formatCardMoney(n, 'KWD');
  const submitMove = (e: FormEvent) => {
    e.preventDefault();
    const value = parseFlexibleNumber(amount);
    const card = cards.find(c => c.id === selected);
    if (!card || card.active === false) { setNotice(text('البطاقة مغلقة. أعد تفعيلها قبل تسجيل حركة.','This card is closed. Reactivate it before recording activity.')); return; }
    if (!Number.isFinite(value) || value <= 0) { setNotice(text('أدخل مبلغًا صحيحًا.','Enter a valid amount.')); return; }
    const outstanding = Math.max(0,balanceFor(card.id));
    if (moveKind === 'purchase' && value > card.limit - outstanding + 0.0001) { setNotice(text('المبلغ يتجاوز المتاح من الحد الائتماني.','Amount exceeds the available credit limit.')); return; }
    if (moveKind === 'payment' && value > outstanding + 0.0001) { setNotice(text('مبلغ السداد أكبر من المديونية الحالية.','Payment exceeds the current outstanding balance.')); return; }
    const accounts = (() => { try { const raw=localStorage.getItem(STORAGE_KEY); const data=raw?JSON.parse(raw):{}; return (Array.isArray(data.money)?data.money:[]).filter((row: RecordItem)=>!row.isDemo&&(row.kind==='bank'||row.kind==='cash')&&row.currency==='KWD'); } catch { return []; } })();
    const fundingAccount = moveKind === 'payment' ? accounts.find((row: RecordItem)=>row.id===paymentAccountId) : undefined;
    if (moveKind === 'payment' && !fundingAccount) { setNotice(text('اختار الحساب البنكي أو الكاش الذي تم السداد منه.','Choose the bank account or cash wallet used for this payment.')); return; }
    const moveId='cc-'+Date.now();
    const move: CreditCardMove = { id: moveId, cardId: card.id, kind: moveKind, amount: value, date, note: note.trim(), updatedAt: new Date().toISOString(), ...(fundingAccount ? { accountId: fundingAccount.id } : {}) };
    if (moveKind === 'payment' && fundingAccount) {
      try {
        const raw=localStorage.getItem(STORAGE_KEY); const data=raw?JSON.parse(raw):{};
        const ledger=Array.isArray(data.money)?data.money:[];
        const expense: RecordItem={id:'card-payment-'+moveId,sourceCardMoveId:moveId,sourceCardId:card.id,title:'سداد '+card.bank,amount:value.toFixed(3),currency:'KWD',date,status:'completed',details:'سداد بطاقة ائتمانية · '+(note.trim()||card.bank),related:card.bank,kind:'expense',category:'سداد بطاقة ائتمانية',accountId:fundingAccount.id,accountName:fundingAccount.title};
        data.money=[expense,...ledger];
        const allocation = allocateKfhCardPayment(
          Array.isArray(data.commitments) ? data.commitments as RecordItem[] : [],
          CARD_COMMITMENT_PREFIX + card.id + ':',
          value,
          date,
          fundingAccount.id
        );
        data.commitments = allocation.nextCommitments;
        move.kfhAllocations = allocation.allocations;
        localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
        window.dispatchEvent(new Event('aamaly-workspace-updated'));
      } catch {
        setNotice(text('تم إيقاف تسجيل السداد لأن ربطه بالحساب لم يكتمل. لم تُسجل حركة البطاقة.','Payment was not recorded because the linked account update failed.'));
        return;
      }
    }
    setMoves(prev => [move, ...prev]);
    setAmount(''); setNote(''); setDate(today()); setPaymentAccountId('');
    setNotice(text('تم تسجيل الحركة بنجاح.','Transaction recorded.'));
  };
  const removeMove = (id: string) => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const workspace = raw ? JSON.parse(raw) as Record<string, RecordItem[]> : {};
      const reversed = reverseCreditCardMove(moves, workspace, id);
      recordDeletedIds([id, 'card-payment-' + id]);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reversed.nextWorkspaceData));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setMoves(reversed.nextMoves);
      setNotice(text('تم حذف الحركة وعكس السداد المرتبط بها إن وجد.','The card movement was removed and its linked payment was reversed when applicable.'));
    } catch {
      setNotice(text('تعذر عكس الحركة. لم يتم حذفها حتى لا تتعارض الأرصدة.','Could not reverse this movement. It was not deleted to avoid inconsistent balances.'));
    }
  };
  const warbaSchedule = (() => {
    const monthKey = today().slice(0,7);
    const sorted = moves.filter(move=>move.cardId==='warba-credit').slice().sort((a,b)=>a.date.localeCompare(b.date));
    let balance = sumMoneyValues(sorted.filter(move=>move.date.slice(0,7)<monthKey).map(move=>(move.kind==='purchase'?move.amount:-move.amount)));
    balance = Math.max(0,balance);
    const [year,month] = monthKey.split('-').map(Number);
    return Array.from({length:12},(_,index)=>{
      const d=new Date(year,month-1+index,1);
      const key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
      const activity=sorted.filter(move=>move.date.slice(0,7)===key);
      const purchases=sumMoneyValues(activity.filter(move=>move.kind==='purchase').map(move=>move.amount));
      const paid=sumMoneyValues(activity.filter(move=>move.kind==='payment').map(move=>move.amount));
      const opening=balance;
      const card = cards.find(item => item.id === 'warba-credit');
      const monthlyCap = Math.max(0, Number(card?.monthlyCap) || 0);
      const due=Math.min(Math.max(0,sumMoneyValues([opening, purchases])),monthlyCap);
      const remaining=Math.max(0,sumMoneyValues([due, -paid]));
      const projectedPayment = key === monthKey ? paid : Math.max(paid, due);
      balance=Math.max(0,sumMoneyValues([opening, purchases, -projectedPayment]));
      return {month:key,opening,purchases,due,paid,remaining,closing:balance};
    });
  })();
  return <section className="aw-section fc-section" dir={rtl?'rtl':'ltr'}>
    <header className="fc-header">
      <div className="fc-header-copy">
        <span className="fc-eyebrow">{text('إدارة البطاقات الائتمانية','CREDIT CARD MANAGEMENT')}</span>
        <h1>{text('الفيز','Credit cards')}</h1>
        <p>{text('تابع الحد الائتماني والمستخدم والمتاح ومواعيد السداد والرسوم.','Track credit limits, usage, available credit, repayments and fees.')}</p>
      </div>
      <button type="button" className="fc-add-btn" onClick={() => { setEditingCardId(null); setNewCardName(''); setNewCardLimit(''); setNewCardRepayment('full'); setNewCardMonthlyCap(''); setNewCardMonthlyFee('0'); setNewCardAnnualFee('0'); setNewCardAnnualFeeMonth('2'); setNewCardOneTimeFee('0'); setNewCardOneTimeFeeDate(today()); setShowAddCard(true); }}><Plus size={16}/><span>{text('إضافة فيزا','Add credit card')}</span></button>
    </header>

    {showAddCard && <div className="fc-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setShowAddCard(false); }}><form className="fc-panel" role="dialog" aria-modal="true" onSubmit={event => { event.preventDefault(); const limit=Number(newCardLimit), annualFee=Number(newCardAnnualFee), monthlyFee=Number(newCardMonthlyFee), annualFeeMonth=Number(newCardAnnualFeeMonth), oneTimeFee=Number(newCardOneTimeFee), cap=Number(newCardMonthlyCap||0); if(!newCardName.trim()||!Number.isFinite(limit)||limit<=0||!Number.isFinite(annualFee)||annualFee<0||!Number.isFinite(monthlyFee)||monthlyFee<0||!Number.isFinite(oneTimeFee)||oneTimeFee<0||!/^\d{4}-\d{2}-\d{2}$/.test(newCardOneTimeFeeDate)||!Number.isInteger(annualFeeMonth)||annualFeeMonth<0||annualFeeMonth>12||(newCardRepayment==='capped'&&(!Number.isFinite(cap)||cap<=0))){setNotice(text('راجع بيانات البطاقة.','Check the card details.'));return;} const existingCard=editingCardId?cards.find(item=>item.id===editingCardId):undefined; const id=existingCard?.id||'card-'+Date.now(); const card:CreditCardAccount={...existingCard,id,bank:newCardName.trim(),limit,repayment:newCardRepayment,monthlyCap:newCardRepayment==='capped'?cap:0,monthlyFee,annualFee,annualFeeMonth,oneTimeFee,oneTimeFeeDate:newCardOneTimeFeeDate,active:existingCard?.active!==false,updatedAt:new Date().toISOString()}; setCards(prev=>existingCard?prev.map(item=>item.id===id?card:item):[...prev,card]);setSelected(id);setNewCardName('');setNewCardLimit('');setNewCardMonthlyCap('');setNewCardAnnualFee('0');setNewCardMonthlyFee('0');setNewCardAnnualFeeMonth('2');setNewCardOneTimeFee('0');setNewCardOneTimeFeeDate(today());setNewCardRepayment('full');setEditingCardId(null);setShowAddCard(false);setNotice(text(existingCard?'تم تحديث بيانات البطاقة.':'تمت إضافة البطاقة.',existingCard?'Card details updated.':'Card added.')); }}><div className="fc-panel-head"><h2>{text(editingCardId?'تعديل بيانات الفيزا':'إضافة فيزا جديدة',editingCardId?'Edit credit card':'Add a credit card')}</h2><button type="button" className="fc-panel-edit-btn" onClick={()=>setShowAddCard(false)}>{text('إغلاق','Close')}</button></div><label className="fc-field"><span>{text('اسم البنك / البطاقة','Bank / card name')}</span><input required value={newCardName} onChange={event=>setNewCardName(event.target.value)}/></label><label className="fc-field"><span>{text('الحد الائتماني (د.ك)','Credit limit (KWD)')}</span><input required type="number" min="0.001" step="0.001" value={newCardLimit} onChange={event=>setNewCardLimit(event.target.value)}/></label><label className="fc-field"><span>{text('طريقة السداد','Repayment method')}</span><select value={newCardRepayment} onChange={event=>setNewCardRepayment(event.target.value as 'full'|'capped')}><option value="full">{text('كامل المديونية','Full balance')}</option><option value="capped">{text('حد أقصى شهري','Monthly cap')}</option></select></label>{newCardRepayment==='capped'&&<label className="fc-field"><span>{text('قيمة السداد الشهري','Monthly repayment cap')}</span><input required type="number" min="0.001" step="0.001" value={newCardMonthlyCap} onChange={event=>setNewCardMonthlyCap(event.target.value)}/></label>}<label className="fc-field"><span>{text('المصروفات الشهرية المتكررة (د.ك)','Recurring monthly expenses (KWD)')}</span><input type="number" min="0" step="0.001" value={newCardMonthlyFee} onChange={event=>setNewCardMonthlyFee(event.target.value)}/><small>{text('تتوقع لمدة 12 شهرًا وتتجدد تلقائيًا طالما البطاقة نشطة.','Forecast for 12 months and renew automatically while the card remains active.')}</small></label><label className="fc-field"><span>{text('مصروفات دفعة واحدة (د.ك)','One-time expense (KWD)')}</span><input type="number" min="0" step="0.001" value={newCardOneTimeFee} onChange={event=>setNewCardOneTimeFee(event.target.value)}/></label><label className="fc-field"><span>{text('تاريخ استحقاق الدفعة الواحدة','One-time expense due date')}</span><input type="date" value={newCardOneTimeFeeDate} onChange={event=>setNewCardOneTimeFeeDate(event.target.value)}/></label><label className="fc-field"><span>{text('المصروفات السنوية (د.ك)','Annual expenses (KWD)')}</span><input type="number" min="0" step="0.001" value={newCardAnnualFee} onChange={event=>setNewCardAnnualFee(event.target.value)}/></label><label className="fc-field"><span>{text('شهر استحقاق المصروفات السنوية','Annual expense month')}</span><select value={newCardAnnualFeeMonth} onChange={event=>setNewCardAnnualFeeMonth(event.target.value)}><option value="0">{text('غير محدد','Not specified')}</option>{Array.from({length:12},(_,index)=><option key={index+1} value={String(index+1)}>{new Date(2026,index,1).toLocaleString(rtl?'ar-KW':'en-US',{month:'long'})}</option>)}</select></label><div className="fc-modal-actions"><button type="submit" className="fc-submit-btn"><Plus size={16}/>{text(editingCardId?'حفظ التعديلات':'حفظ وإضافة البطاقة',editingCardId?'Save changes':'Save card')}</button></div></form></div>}

    {cards.length === 0 ? (
      <div className="fc-panel fc-empty-cards" role="status">
        <h2>{text('لا توجد بطاقات ائتمانية','No credit cards yet')}</h2>
        <p>{text('تم حذف البطاقة وسجلاتها المرتبطة. أضف بطاقة جديدة لبدء تسجيل المشتريات والسداد ومتابعة الأقساط.','The card and its linked records were deleted. Add a new card to record purchases, repayments and installment plans.')}</p>
        {notice && <p className="aw-notice">{notice}</p>}
        <button type="button" className="fc-add-btn" onClick={() => setShowAddCard(true)}><Plus size={16}/><span>{text('إضافة فيزا جديدة','Add a credit card')}</span></button>
      </div>
    ) : (
      <>
    <div className="fc-carousel" role="list" aria-label={text('البطاقات الائتمانية','Credit cards')}>
      {cards.map(card => {
        const outstanding = Math.max(0, balanceFor(card.id));
        const available = Math.max(0, card.limit - outstanding);
        const isActive = card.active !== false;
        const activePlanRows = readActiveCardPlanRows(card.id);
        const scheduledPrincipal = Math.min(outstanding, sumMoneyValues(activePlanRows.map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0))));
        const currentMonth = today().slice(0, 7);
        const scheduledDueThisMonth = sumMoneyValues(activePlanRows
          .filter(row => String(row.date || '').slice(0, 7) === currentMonth)
          .map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0)));
        const due = Math.max(0, outstanding - scheduledPrincipal) + scheduledDueThisMonth;
        const brand = creditCardBrand(card);
        const isKfh = brand === 'kfh';
        const isWarba = brand === 'warba';
        const isSelected = selected === card.id;
        const usedPct = card.limit > 0 ? Math.min(100, (outstanding / card.limit) * 100) : 0;
        const annualMonth = card.annualFeeMonth > 0 ? new Date(2026, card.annualFeeMonth - 1, 1).toLocaleString(rtl ? 'ar-KW' : 'en-US', { month: 'long' }) : text('غير محدد','Not specified');
        const feeText = text('رسوم شهرية: ','Monthly fee: ') + fmt(card.monthlyFee) + ' · ' + text('رسوم سنوية: ','Annual fee: ') + fmt(card.annualFee) + ' · ' + text('شهر الاستحقاق: ','Due month: ') + annualMonth;

        return (
          <article key={card.id} role="listitem" className={`fc-widget fc-visa-widget${isSelected ? " is-selected" : ""}${!isActive ? " is-card-closed" : ""}`} onClick={() => setSelected(card.id)}>
            <div className="fc-widget-head"><div className="fc-widget-identity"><span className="fc-widget-icon fc-visa-icon"><CreditCard size={17}/></span><div><h2>{card.bank}</h2><p>{text(isActive ? "بطاقة ائتمانية · نشطة" : "بطاقة مغلقة", isActive ? "Credit card · Active" : "Card closed")} · {isKfh ? "KFH" : isWarba ? "Mastercard World" : text("ائتمانية","Credit")}</p></div></div><span className="fc-widget-currency">KWD</span></div>
            <div className="fc-widget-primary"><span>{text("السداد المطلوب","Repayment due")}</span><strong dir="ltr">{fmt(due)}</strong></div>
            <div className="fc-widget-stats fc-visa-stats"><div><span>{text("الحد الائتماني","Credit limit")}</span><strong dir="ltr">{fmt(card.limit)}</strong></div><div><span>{text("المتاح","Available")}</span><strong dir="ltr">{fmt(available)}</strong></div><div><span>{text("المستخدم","Used")}</span><strong dir="ltr">{fmt(outstanding)}</strong></div></div>
            <div className="fc-widget-usage" aria-label={text("نسبة استخدام الحد الائتماني","Credit utilization")}><span style={{width:`${Math.max(0,Math.min(100,usedPct))}%`}}/></div>
            <div className="fc-widget-foot"><span>{feeText}{Number(card.annualFeeMonth) === Number(currentMonth) && card.annualFee > 0 ? " · " + text("مستحقة هذا الشهر","due this month") : ""}</span><div className="fc-widget-actions"><button type="button" onClick={e=>{e.stopPropagation();setEditingCardId(card.id);setNewCardName(card.bank);setNewCardLimit(String(card.limit));setNewCardRepayment(card.repayment);setNewCardMonthlyCap(String(card.monthlyCap||""));setNewCardMonthlyFee(String(card.monthlyFee||0));setNewCardAnnualFee(String(card.annualFee||0));setNewCardAnnualFeeMonth(String(card.annualFeeMonth||0));setNewCardOneTimeFee(String(card.oneTimeFee||0));setNewCardOneTimeFeeDate(card.oneTimeFeeDate||today());setShowAddCard(true);}}>{text("تعديل البيانات","Edit")}</button><button type="button" className={isSelected ? "is-selected" : ""} onClick={e=>{e.stopPropagation();setSelected(card.id);}}>{!isActive ? text("مغلقة","Closed") : isSelected ? text("محدد","Selected") : text("تسجيل حركة","Record activity")}</button></div></div>
          </article>
        );
      })}
    </div>

    {cards.length > 1 && (
      <div className="fc-dots" role="tablist" aria-label={text('التبديل بين البطاقات','Switch credit cards')}>
        {cards.map(card => (
          <button
            key={card.id}
            type="button"
            role="tab"
            aria-selected={selected === card.id}
            aria-label={card.bank}
            className={'fc-dot' + (selected === card.id ? ' is-active' : '')}
            onClick={() => setSelected(card.id)}
          />
        ))}
      </div>
    )}

    <div className="fc-lower">
      <form className="fc-panel fc-form-panel" onSubmit={submitMove}>
        <h2>{text('تسجيل مشتريات أو سداد','Record purchase or repayment')}</h2>
        <div className="fc-seg-switch" role="tablist" aria-label={text('نوع الحركة','Transaction type')}>
          <button type="button" role="tab" aria-selected={moveKind === 'purchase'} className={moveKind === 'purchase' ? 'is-active' : ''} onClick={() => setMoveKind('purchase')}>
            {text('مشتريات / استخدام','Purchase / charge')}
          </button>
          <button type="button" role="tab" aria-selected={moveKind === 'payment'} className={moveKind === 'payment' ? 'is-active' : ''} onClick={() => setMoveKind('payment')}>
            {text('سداد مديونية','Repayment')}
          </button>
        </div>
        <div className="fc-form-grid">
          <label className="fc-field">
            <span>{text('البطاقة','Card')}</span>
            <select value={selected} onChange={e => setSelected(e.target.value)}>
              {cards.map(card => <option key={card.id} value={card.id}>{card.bank}</option>)}
            </select>
          </label>
          <label className="fc-field">
            <span>{text('المبلغ (KWD)','Amount (KWD)')}</span>
            <input required type="number" inputMode="decimal" min="0.001" step="0.001" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.000" />
          </label>
        </div>
        {moveKind === 'payment' && <label className="fc-field"><span>{text('السداد من حساب / كاش','Pay from bank / cash')}</span><select required value={paymentAccountId} onChange={e=>setPaymentAccountId(e.target.value)}><option value="">{text('اختر الحساب الذي خرج منه المبلغ','Select the funding account')}</option>{(() => { try { const raw=localStorage.getItem(STORAGE_KEY); const data=raw?JSON.parse(raw):{}; return (Array.isArray(data.money)?data.money:[]).filter((row: RecordItem)=>!row.isDemo&&(row.kind==='bank'||row.kind==='cash')&&row.currency==='KWD').map((row: RecordItem)=><option key={row.id} value={row.id}>{row.title} · {row.currency}</option>); } catch { return null; } })()}</select></label>}
        <div className="fc-form-grid">
          <label className="fc-field">
            <span>{text('التاريخ','Date')}</span>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} />
          </label>
          <label className="fc-field">
            <span>{text('البيان (اختياري)','Note (optional)')}</span>
            <input value={note} onChange={e => setNote(e.target.value)} placeholder={text('مثال: مشتريات سوبرماركت','e.g. Groceries')} />
          </label>
        </div>
        {notice && <p className="aw-notice" role="status">{notice}</p>}
        <button className="fc-submit-btn" type="submit">
          <Check size={16} strokeWidth={2.4} />
          <span>{text('حفظ الحركة','Save transaction')}</span>
        </button>
      </form>

      <aside className="fc-panel fc-rules-panel">
        <h2>{text('قواعد السداد','Repayment rules')}</h2>
        {cards.filter(card => card.active !== false).length === 0
          ? <p>{text('أضف بطاقة لعرض قواعد السداد الخاصة بها.','Add a card to see its repayment rules.')}</p>
          : cards.filter(card => card.active !== false).map(card => {
            const brand = creditCardBrand(card);
            const monthlyCap = Math.max(0, Number(card.monthlyCap) || 0);
            const monthlyFee = Math.max(0, Number(card.monthlyFee) || 0);
            const annualFee = Math.max(0, Number(card.annualFee) || 0);
            const annualMonth = Number(card.annualFeeMonth);
            const dueMonth = annualMonth >= 1 && annualMonth <= 12
              ? new Date(2026, annualMonth - 1, 1).toLocaleString(rtl ? 'ar-KW' : 'en-US', { month: 'long' })
              : '';
            return <div className="fc-rule-item" key={card.id}>
              <strong>{card.bank}</strong>
              <p>{text('الحد الائتماني: ' + fmt(Math.max(0, Number(card.limit) || 0)) + ' د.ك. ','Credit limit: ' + fmt(Math.max(0, Number(card.limit) || 0)) + ' KWD. ')}{brand === 'kfh'
                ? text('يُحدد السداد من جدول الأقساط الذي تنشئه لهذه البطاقة، ويظهر كل قسط في شهر استحقاقه مع فصل أصل المبلغ عن الفوائد أو الرسوم البنكية.','Repayment follows the installment schedule created for this card. Each installment appears in its due month, separating principal from bank interest or fees.')
                : card.repayment === 'capped'
                  ? text('السداد الشهري لا يتجاوز الأقل من الرصيد القائم والحد الشهري المسجل (' + fmt(monthlyCap) + ' د.ك).','Monthly repayment is limited to the lower of the outstanding balance and the registered monthly cap (' + fmt(monthlyCap) + ' KWD).')
                  : text('يتم سداد كامل الرصيد القائم للبطاقة.','The full outstanding card balance is repaid.') }
                {monthlyFee > 0 ? ' ' + text('الرسوم الشهرية: ' + fmt(monthlyFee) + ' د.ك.','Monthly fee: ' + fmt(monthlyFee) + ' KWD.') : ''}
                {annualFee > 0 ? ' ' + text('الرسوم السنوية: ' + fmt(annualFee) + ' د.ك، تُسدد مرة واحدة' + (dueMonth ? ' في ' + dueMonth : '') + '.','Annual fee: ' + fmt(annualFee) + ' KWD, charged once' + (dueMonth ? ' in ' + dueMonth : '') + '.') : ''}
              </p>
            </div>;
          })}
      </aside>
    </div>

    <div className="fc-panel fc-rules-panel">
      <h2>{text('إدارة البطاقة وجدول السداد','Card management & repayment schedule')}</h2>
      <div className="fc-form-grid">
        <label className="fc-field"><span>{text('البطاقة','Card')}</span><select value={selected} onChange={e=>setSelected(e.target.value)}>{cards.map(card=><option key={card.id} value={card.id}>{card.bank}</option>)}</select></label>
        <label className="fc-field"><span>{text('حالة البطاقة','Card status')}</span><button type="button" className="fc-submit-btn" disabled={!cards.some(x=>x.id===selected)} onClick={()=>{const card=cards.find(x=>x.id===selected);if(card)setCloseChoice(card);}}>{text(cards.find(x=>x.id===selected)?.active===false?'إعادة تفعيل البطاقة':'إغلاق البطاقة','Close / reactivate card')}</button></label>
        <label className="fc-field"><span>{text('حذف البطاقة','Delete card')}</span><button type="button" className="fc-submit-btn" disabled={!cards.some(x=>x.id===selected)} onClick={()=>{const card=cards.find(x=>x.id===selected);if(!card)return;if(!window.confirm(text('سيتم حذف البطاقة وحركاتها وجدول أقساطها والرسوم المستقبلية غير المسددة. هل تريد المتابعة؟','This deletes the card, its transactions, repayment schedule and unpaid future fees. Continue?')))return;const deletedMoveIds=moves.filter(move=>move.cardId===card.id).map(move=>move.id);const deletedIds=[card.id,...deletedMoveIds];setCards(prev=>prev.filter(item=>item.id!==card.id));setMoves(prev=>prev.filter(move=>move.cardId!==card.id));setSelected(cards.find(item=>item.id!==card.id)?.id||'');setCloseChoice(null);try{const raw=localStorage.getItem(STORAGE_KEY);const all=raw?JSON.parse(raw):{};const existingCommitments: RecordItem[] = Array.isArray(all.commitments)?all.commitments:[];const removedCommitmentIds=existingCommitments.filter((row:RecordItem)=>row.sourceCardId===card.id||row.related?.startsWith(CARD_COMMITMENT_PREFIX+card.id)).map((row:RecordItem)=>row.id);deletedIds.push(...removedCommitmentIds);all.commitments=existingCommitments.filter((row:RecordItem)=>row.sourceCardId!==card.id&&!row.related?.startsWith(CARD_COMMITMENT_PREFIX+card.id));recordDeletedIds(deletedIds);localStorage.setItem(STORAGE_KEY,JSON.stringify(all));window.dispatchEvent(new Event('aamaly-workspace-updated'));}catch{recordDeletedIds(deletedIds);}setNotice(text('تم حذف البطاقة وسجلاتها المرتبطة.','Card and linked records deleted.'));}}>{text('حذف البطاقة نهائيًا','Delete card permanently')}</button></label>
      </div>
      {selected === 'warba-credit' && <div className="fc-form-grid"><button type="button" className="fc-submit-btn" onClick={()=>{setCards(prev=>prev.map(card=>card.id==='warba-credit'?{...card,repaymentScheduleCreated:!card.repaymentScheduleCreated,updatedAt:new Date().toISOString()}:card));setNotice(text(cards.find(card=>card.id==='warba-credit')?.repaymentScheduleCreated?'تم إخفاء جدول السداد.':'تم إنشاء جدول السداد.','Repayment schedule visibility updated.'));}}>{text(cards.find(card=>card.id==='warba-credit')?.repaymentScheduleCreated?'إخفاء جدول السداد':'إنشاء جدول السداد','Create / hide repayment schedule')}</button></div>}
      {cards.length > 0 && (() => {
        const selectedCard = cards.find(item => item.id === selected);
        const selectedOutstanding = selectedCard ? Math.max(0, balanceFor(selectedCard.id)) : 0;
        const savedPlans = (() => {
          void planRevision;
          if (!selectedCard) return [];
          try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const allData = raw ? JSON.parse(raw) as Record<string, RecordItem[]> : {};
            const rows = Array.isArray(allData.commitments) ? allData.commitments : [];
            const planRows = rows.filter(row =>
              !isCardFeeRecord(row as unknown as FinanceRecord) &&
              (row.sourceCardId === selectedCard.id || String(row.related || '').startsWith(CARD_COMMITMENT_PREFIX + selectedCard.id + ':')) &&
              (String(row.related || '').includes(':card-repayment-plan:') || String(row.related || '').includes(':kfh-card-plan:') || String(row.scheduleId || '').startsWith('card-repayment-plan:') || String(row.scheduleId || '').startsWith('kfh-card-plan:'))
            );
            const groups = new Map<string, { key: string; rows: RecordItem[]; total: number; monthly: number; unpaidCount: number }>();
            for (const row of planRows) {
              const key = row.scheduleId || row.related || row.id;
              const entry = groups.get(key) ?? { key, rows: [], total: 0, monthly: 0, unpaidCount: 0 };
              const amt = parseFlexibleNumber(row.amount || 0);
              entry.rows.push(row);
              entry.total = sumMoneyValues([entry.total, amt]);
              if (entry.monthly <= 0 && amt > 0) entry.monthly = amt;
              if (row.status !== 'paid' && row.status !== 'completed') entry.unpaidCount += 1;
              groups.set(key, entry);
            }
            return [...groups.values()];
          } catch {
            return [];
          }
        })();
        const deleteCardPlan = (planKey: string) => {
          try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const allData = raw ? JSON.parse(raw) as Record<string, RecordItem[]> : {};
            const rows = Array.isArray(allData.commitments) ? allData.commitments : [];
            const toDelete = rows.filter(row => (row.scheduleId || row.related || row.id) === planKey || row.scheduleId === planKey + ':fees' || String(row.related || '') === CARD_COMMITMENT_PREFIX + selected + ':' + planKey + ':fees');
            const deleteIds = toDelete.map(row => row.id);
            allData.commitments = rows.filter(row => !deleteIds.includes(row.id));
            recordDeletedIds(deleteIds);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(allData));
            window.dispatchEvent(new Event('aamaly-workspace-updated'));
            setPlanRevision(v => v + 1);
            setNotice(text('تم حذف جدول الأقساط للبطاقة وإزالته من جدول الراتب.', 'Card repayment schedule deleted and removed from the salary plan.'));
          } catch {
            setNotice(text('تعذر حذف جدول الأقساط.', 'Could not delete the schedule.'));
          }
        };
        return <>
          {savedPlans.length > 0 && (
            <div className="fc-saved-plans">
              {savedPlans.map(plan => (
                <div key={plan.key} className="fc-saved-plan-row">
                  <div className="fc-saved-plan-info">
                    <strong>{text(`جدول تقسيط (${plan.rows.length} أقساط · القسط ${fmt(plan.monthly)})`, `Installment plan (${plan.rows.length} installments · ${fmt(plan.monthly)}/mo)`)}</strong>
                    <span>
                      {text(`الإجمالي: ${fmt(plan.total)} · غير المدفوع: ${plan.unpaidCount}`, `Total: ${fmt(plan.total)} · Unpaid: ${plan.unpaidCount}`)}
                      {selectedOutstanding <= 0.0005
                        ? ' · ' + text('المستخدم على البطاقة صفر (مُعطّل تلقائياً في جدول الراتب)', 'Card used balance is zero (automatically excluded from Salary Plan)')
                        : ''}
                    </span>
                  </div>
                  <button type="button" className="fc-row-del-btn" onClick={() => deleteCardPlan(plan.key)} title={text('حذف الجدول', 'Delete plan')}>
                    <Trash2 size={15} />
                    <span>{text('حذف الجدول', 'Delete')}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
          <form className="fc-form-grid" onSubmit={e=>{e.preventDefault();const card=cards.find(item=>item.id===selected);const value=Number(scheduleAmount),months=Math.max(1,Math.floor(Number(scheduleMonths))),interest=Number(scheduleInterest);if(!card||!Number.isFinite(value)||value<=0||!Number.isInteger(months)||months<1||months>60||!Number.isFinite(interest)||interest<0){setNotice(text('راجع البطاقة ومبلغ وجدول السداد.','Check the card, amount and schedule.'));return;}const currentUsed=Math.max(0,balanceFor(card.id));if(currentUsed<=0.0005){setNotice(text('لا يوجد رصيد مستخدم على هذه البطاقة لتقسيطه حالياً (المستخدم: 0). سجّل حركة مشتريات أولاً.','There is no used balance on this card to schedule (Used: 0). Record a purchase first.'));return;}if(value>currentUsed+0.0005){setNotice(text('المبلغ المراد تقسيطه ('+fmt(value)+') أكبر من الرصيد المستخدم الفعلي ('+fmt(currentUsed)+').','Amount to schedule ('+fmt(value)+') exceeds the actual used balance ('+fmt(currentUsed)+').'));return;}try{const raw=localStorage.getItem(STORAGE_KEY);const all=raw?JSON.parse(raw):{};const rows=Array.isArray(all.commitments)?all.commitments:[];const id='card-repayment-plan:'+card.id+':'+Date.now();const startDate=new Date(date+'T12:00:00');const startDay=startDate.getDate();const principalInstallment=value/months;const roundedPrincipal=Number(principalInstallment.toFixed(3));const roundedFee=Number((interest/months).toFixed(3));const generated=Array.from({length:months},(_,i)=>{const d=new Date(startDate);d.setDate(1);d.setMonth(d.getMonth()+i);const lastDay=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(startDay,lastDay));const dueDate=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');const principalDue=i===months-1?value-roundedPrincipal*(months-1):roundedPrincipal;const feeDue=i===months-1?interest-roundedFee*(months-1):roundedFee;return [{id:id+':'+i,scheduleId:id,title:'أصل قسط فيزا '+card.bank,amount:principalDue.toFixed(3),currency:'KWD',date:dueDate,status:'expected',related:CARD_COMMITMENT_PREFIX+card.id+':'+id,category:'سداد أصل بطاقات ائتمانية',plannerType:'commitment',plannerCategory:'أصل سداد بطاقة ائتمانية',recurrence:'once',startDate:dueDate,dueDay:d.getDate(),priority:'essential',sourceCardId:card.id,principalAmount:principalDue.toFixed(3),feeAmount:'0.000',details:'أصل المبلغ فقط · القسط '+(i+1)+' من '+months},...(feeDue>0?[{id:id+':fee:'+i,scheduleId:id+':fees',title:'فوائد/رسوم خطة فيزا '+card.bank,amount:feeDue.toFixed(3),currency:'KWD',date:dueDate,status:'expected',related:CARD_COMMITMENT_PREFIX+card.id+':'+id+':fees',category:'رسوم بطاقات ائتمانية',plannerType:'commitment',plannerCategory:'رسوم خطة بطاقة',recurrence:'once',startDate:dueDate,dueDay:d.getDate(),priority:'important',sourceCardId:card.id,feeAmount:feeDue.toFixed(3),details:'رسوم/فوائد الخطة منفصلة عن أصل القسط'}]:[])];}).flat();all.commitments=[...rows,...generated];localStorage.setItem(STORAGE_KEY,JSON.stringify(all));window.dispatchEvent(new Event('aamaly-workspace-updated'));setPlanRevision(v=>v+1);setNotice(text('تم إنشاء جدول الأقساط للبطاقة وإضافته لخطة الراتب.','Installment schedule created and added to the salary plan.'));setScheduleAmount('');setScheduleMonths('3');setScheduleInterest('0');setDate(today());}catch{setNotice(text('تعذر حفظ جدول الأقساط.','Could not save the schedule.'));}}}>
            <label className="fc-field"><span>{text('المبلغ المراد تقسيطه (من المستخدم فقط)','Amount to schedule (from used balance)')}</span><input required type="number" min="0.001" step="0.001" max={selectedOutstanding > 0 ? selectedOutstanding : undefined} value={scheduleAmount} onChange={e=>setScheduleAmount(e.target.value)} placeholder={selectedOutstanding > 0 ? selectedOutstanding.toFixed(3) : '0.000'}/></label>
            <label className="fc-field"><span>{text('عدد الشهور','Number of months')}</span><input required type="number" min="1" max="60" value={scheduleMonths} onChange={e=>setScheduleMonths(e.target.value)}/></label>
            <label className="fc-field"><span>{text('إجمالي الفوائد/الرسوم البنكية (تُسجل كبند منفصل عن أصل القسط)','Total bank interest / fees (recorded separately from principal)')}</span><input type="number" min="0" step="0.001" value={scheduleInterest} onChange={e=>setScheduleInterest(e.target.value)}/></label>
            <label className="fc-field"><span>{text('تاريخ أول قسط','First installment date')}</span><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
            <button type="submit" className="fc-submit-btn">{text('إنشاء جدول الأقساط','Create repayment schedule')}</button>
          </form>
        </>;
      })()}
    </div>
    {closeChoice && <div className="fc-modal-backdrop" role="presentation"><div className="fc-panel" role="dialog" aria-modal="true" aria-label={text('إدارة حالة البطاقة','Manage card status')}>
      <h2>{text(closeChoice.active===false?'إعادة تفعيل البطاقة':'إغلاق البطاقة',closeChoice.active===false?'Reactivate card':'Close card')} · {closeChoice.bank}</h2>
      <p>{text(closeChoice.active===false?'عند إعادة التفعيل، تستأنف المصروفات الشهرية والرسوم وفق إعدادات البطاقة.':'إغلاق البطاقة يوقف مصروفاتها المستقبلية فقط، مع الاحتفاظ بكل أقساط المديونية والسجلات السابقة والمدفوعة.','Reactivating resumes fees using the card settings. Closing stops future card fees only; all repayment installments and past/paid records are preserved.')}</p>
      <div className="fc-form-grid"><button type="button" className="fc-submit-btn" onClick={()=>{const next=cards.map(card=>card.id===closeChoice.id?{...card,active:closeChoice.active===false,updatedAt:new Date().toISOString()}:card);setCards(next);if(closeChoice.active!==false)updateCardCommitments(closeChoice.id,true);setCloseChoice(null);setNotice(text('تم تحديث حالة البطاقة.','Card status updated.'));}}>{text(closeChoice.active===false?'إعادة تفعيل البطاقة واستئناف المصروفات':'إغلاق البطاقة وإيقاف المصروفات المستقبلية',closeChoice.active===false?'Reactivate card and resume fees':'Close card and stop future fees')}</button>
      <button type="button" className="fc-submit-btn" onClick={()=>setCloseChoice(null)}>{text('رجوع','Cancel')}</button></div>
    </div></div>}
    {selected === 'warba-credit' && cards.find(card=>card.id==='warba-credit')?.repaymentScheduleCreated && (
      <div className="fc-panel fc-rules-panel fc-warba-schedule">
        <h2>{text('جدول سداد فيزا وربة المرن','Warba flexible repayment schedule')}</h2>
        <p>{text('يعرض الرصيد الافتتاحي والمشتريات والسداد الفعلي والمبلغ المطلوب والمتبقي، ويعيد حساب الرصيد تلقائيًا عند سداد مبلغ أكبر من الحد الشهري المسجل للبطاقة.','Tracks opening balance, purchases, actual payments, required repayment and remaining due. Payments above the configured monthly cap automatically reduce the next months’ balance.')}</p>
        <div className="fc-table-wrap">
          <table>
            <thead><tr>
              <th>{text('الشهر','Month')}</th><th>{text('الرصيد أول الشهر','Opening balance')}</th><th>{text('مشتريات','Purchases')}</th><th>{text('المطلوب','Required')}</th><th>{text('المدفوع فعليًا','Actually paid')}</th><th>{text('المتبقي من المطلوب','Due remaining')}</th><th>{text('الرصيد المتوقع آخر الشهر','Projected closing')}</th>
            </tr></thead>
            <tbody>{warbaSchedule.map(row=><tr key={row.month}>
              <td>{row.month}</td><td dir="ltr">{fmt(row.opening)}</td><td dir="ltr">{fmt(row.purchases)}</td><td dir="ltr">{fmt(row.due)}</td><td dir="ltr">{fmt(row.paid)}</td><td dir="ltr">{fmt(row.remaining)}</td><td dir="ltr">{fmt(row.closing)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
    )}
    <div className="fc-panel fc-history-panel">
      <div className="fc-panel-head">
        <h2>{text('سجل الحركات','Activity history')}</h2>
        {moves.length > 0 && <span className="fc-history-count">{moves.length}</span>}
      </div>
      {moves.length === 0 ? (
        <p className="fc-empty-copy">{text('لا توجد حركات مسجلة حتى الآن.','No activity recorded yet.')}</p>
      ) : (
        <div className="fc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>{text('التاريخ','Date')}</th>
                <th>{text('البطاقة','Card')}</th>
                <th>{text('الحركة','Activity')}</th>
                <th>{text('المبلغ','Amount')}</th>
                <th>{text('البيان','Note')}</th>
                <th aria-label={text('إجراء','Action')} />
              </tr>
            </thead>
            <tbody>
              {moves.map(move => (
                <tr key={move.id}>
                  <td>{move.date}</td>
                  <td>{cards.find(card => card.id === move.cardId)?.bank ?? '—'}</td>
                  <td>{move.kind === 'purchase' ? text('مشتريات','Purchase') : text('سداد','Repayment')}</td>
                  <td className={move.kind === 'purchase' ? 'fc-amt-out' : 'fc-amt-in'} dir="ltr">
                    {(move.kind === 'purchase' ? '+ ' : '− ') + fmt(move.amount)}
                  </td>
                  <td>{move.note || '—'}</td>
                  <td>
                    <button type="button" className="fc-row-del-btn" onClick={() => removeMove(move.id)} aria-label={text('حذف الحركة','Delete transaction')}>
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
      </>
    )}
  </section>;
}

function FinanceHub({ language, openCreateSignal = 0, quickAddType = '', onCreateSignalHandled }: { language: Lang; openCreateSignal?: number; quickAddType?: string; onCreateSignalHandled?: (signal: number) => void }) {
  const { syncNow } = useCloudSync();
  const rtl = language === 'ar';
  const [salarySubview, setSalarySubview] = useState<'planning' | 'egypt-transfer' | 'household' | 'end-service'>('planning');
  const [pendingScheduleId, setPendingScheduleId] = useState<string | null>(null);
  const [tab, setTab] = useState<ModuleSection | 'cards'>(() => {
    try {
      const saved = localStorage.getItem('aamaly-finance-last-tab');
      const valid: (ModuleSection | 'cards')[] = ['money','cards','commitments','installments','salary','wealth','goals'];
      return saved && valid.includes(saved as ModuleSection | 'cards') ? saved as ModuleSection | 'cards' : 'money';
    } catch { return 'money'; }
  });
  useEffect(() => {
    try {
      if (localStorage.getItem('aamaly-finance-last-tab') !== tab) {
        localStorage.setItem('aamaly-finance-last-tab', tab);
        syncNow();
      }
    } catch { /* optional navigation preference */ }
  }, [tab, syncNow]);
  useEffect(() => {
    const refreshTabFromStorage = () => {
      try {
        const saved = localStorage.getItem('aamaly-finance-last-tab');
        const valid: (ModuleSection | 'cards')[] = ['money','cards','commitments','installments','salary','wealth','goals'];
        if (saved && valid.includes(saved as ModuleSection | 'cards')) setTab(saved as ModuleSection | 'cards');
      } catch { /* Keep the current tab if the synced preference is malformed. */ }
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshTabFromStorage);
    window.addEventListener('aamaly-finance-tab-request', refreshTabFromStorage);
    return () => {
      window.removeEventListener('aamaly-cloud-data-updated', refreshTabFromStorage);
      window.removeEventListener('aamaly-finance-tab-request', refreshTabFromStorage);
    };
  }, []);
  const targetTab: ModuleSection = quickAddType === 'goal' ? 'goals' : quickAddType === 'asset' ? 'wealth' : quickAddType === 'installment' || quickAddType === 'association' ? 'installments' : quickAddType === 'commitment' ? 'commitments' : quickAddType === 'salary' || quickAddType === 'income' ? 'salary' : 'money';
  const [pendingCreateSignal, setPendingCreateSignal] = useState(0);
  useEffect(() => {
    if (!openCreateSignal) return;
    setTab(targetTab);
    setPendingCreateSignal(openCreateSignal);
  }, [openCreateSignal, targetTab]);
  const childCreateSignal = tab === targetTab ? pendingCreateSignal : 0;
  const handleCreateSignalHandled = (signal: number) => {
    setPendingCreateSignal(current => current === signal ? 0 : current);
    onCreateSignalHandled?.(signal);
  };
  const handlePendingScheduleHandled = useCallback(() => setPendingScheduleId(null), []);
  const handleOpenInstallmentsSchedule = useCallback((scheduleId: string) => {
    try { localStorage.setItem('aamaly-last-open-schedule', scheduleId); } catch { /* optional */ }
    setPendingScheduleId(scheduleId);
    setTab('installments');
  }, []);
  const tabs: { id: ModuleSection | 'cards'; ar: string; en: string }[] = [
    { id: 'money', ar: 'الحسابات', en: 'Accounts' },
    { id: 'cards', ar: 'الفيز', en: 'Cards' },
    { id: 'commitments', ar: 'الالتزامات', en: 'Obligations' },
    { id: 'salary', ar: 'الراتب', en: 'Salary' },
    { id: 'wealth', ar: 'الأصول', en: 'Assets' },
    { id: 'goals', ar: 'الأهداف', en: 'Goals' },
  ];
  const obligationsActive = tab === 'commitments' || tab === 'installments';
  return <div className="aw-finance-hub" dir={rtl ? 'rtl' : 'ltr'}>
    <div className="aw-finance-sticky-dock">
      <nav className="aw-finance-tabs aw-finance-main-tabs" aria-label={rtl ? 'أقسام الإدارة المالية' : 'Finance sections'}>{tabs.map(item => <button type="button" key={item.id} className={(item.id === 'commitments' ? obligationsActive : tab === item.id) ? 'is-active' : ''} onClick={() => setTab(item.id)}>{rtl ? item.ar : item.en}</button>)}</nav>
      {tab === 'salary' && <nav className="aw-finance-tabs aw-finance-subtabs" aria-label={rtl ? 'أقسام الراتب والتخطيط' : 'Salary & planning sections'}>
        <button type="button" className={salarySubview === 'planning' ? 'is-active' : ''} onClick={() => setSalarySubview('planning')}>{rtl ? 'الراتب والتخطيط' : 'Salary & planning'}</button>
        <button type="button" className={salarySubview === 'end-service' ? 'is-active' : ''} onClick={() => setSalarySubview('end-service')}>{rtl ? 'نهاية الخدمة' : 'End of service'}</button>
      </nav>}
      {obligationsActive && <nav className="aw-finance-tabs aw-finance-subtabs" aria-label={rtl ? 'أنواع الالتزامات' : 'Obligation types'}>
        <button type="button" className={tab === 'commitments' && salarySubview === 'planning' ? 'is-active' : ''} onClick={() => { setTab('commitments'); setSalarySubview('planning'); }}>{rtl ? 'المصروفات والالتزامات' : 'Expenses & obligations'}</button>
        <button type="button" className={tab === 'commitments' && salarySubview === 'egypt-transfer' ? 'is-active' : ''} onClick={() => { setTab('commitments'); setSalarySubview('egypt-transfer'); }}>{rtl ? 'تحويل مصر' : 'Egypt transfer'}</button>
        <button type="button" className={tab === 'commitments' && salarySubview === 'household' ? 'is-active' : ''} onClick={() => { setTab('commitments'); setSalarySubview('household'); }}>{rtl ? 'مصاريف البيت' : 'Household & car'}</button>
        <button type="button" className={tab === 'installments' ? 'is-active' : ''} onClick={() => setTab('installments')}>{rtl ? 'الأقساط والجداول' : 'Installments & schedules'}</button>
      </nav>}
    </div>
    <div className="aw-finance-body">
      {tab === 'cards' ? <CreditCardsPanel language={language}/> : null}
      {tab !== 'cards' && <WorkspaceSection key={tab} section={tab} language={language} openCreateSignal={childCreateSignal} quickAddType={quickAddType} onCreateSignalHandled={handleCreateSignalHandled} salarySubview={salarySubview} pendingScheduleId={pendingScheduleId} onPendingScheduleHandled={handlePendingScheduleHandled} onOpenInstallmentsSchedule={handleOpenInstallmentsSchedule}/>}
    </div>
  </div>;
}

export default function WorkspaceModule({ section, language, openCreateSignal = 0, quickAddType = '', onCreateSignalHandled }: { section: Section; language: Lang; openCreateSignal?: number; quickAddType?: string; onCreateSignalHandled?: (signal: number) => void }) {
  if (section === 'finance') return <FinanceHub language={language} openCreateSignal={openCreateSignal} quickAddType={quickAddType} onCreateSignalHandled={onCreateSignalHandled}/>;
  return <WorkspaceSection section={section} language={language} openCreateSignal={openCreateSignal} quickAddType={quickAddType} onCreateSignalHandled={onCreateSignalHandled}/>;
}
