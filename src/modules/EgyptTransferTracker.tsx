import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Copy,
  Download,
  FileText,
  FolderPlus,
  Pencil,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { parseFlexibleNumber } from '../domain/money';
import { shiftYearMonth } from '../domain/finance-selectors';
import { extractEgyptTransferFromSalaryPlan, type SalaryBudgetSourceRow } from '../domain/installment-currency';
import {
  createCustomEgyptCategory,
  DEFAULT_EGYPT_CATEGORIES,
  egyptItemOccursInMonth,
  getItemRecurrence,
  normalizeStartMonth,
  resolveEgyptItemForMonth,
  egyptCycleMonthForDate,
  type EgyptTransferCategoryDef,
  type EgyptTransferItem,
  type EgyptTransferOccurrence,
  type EgyptTransferPayment,
  type EgyptTransferRecurrence,
  type ResolvedEgyptTransferRow,
} from '../domain/egypt-transfer';
import {
  buildEgyptExpenseLedgerEntry,
  isEgyptBankAccount,
  isKuwaitBankAccount,
  pickDefaultBankAccount,
  type BankAccountOption,
  type BankExpenseRemovalFilter,
  type TableLedgerEntry,
} from '../domain/table-payment-posting';
import { recordDeletedIds, useCloudSync } from '../lib/cloud-sync';
import {
  buildStyledSheetsExcelBlob,
  buildStyledTablePdfBlob,
  shareOrDownloadBlob,
  type StyledPdfSummaryMetric,
  type StyledPdfTableRow,
} from '../lib/styled-export';

const STORAGE_KEY = 'aamaly-egypt-transfer-v1';

export type { EgyptTransferItem };

export interface EgyptTransferMonthBudget {
  budgetKwd: number;
  budgetEgp: number;
  fxRateEgpPerKwd: number; // e.g., 160 EGP per 1 KWD
  transferDate?: string;
  transferChannel?: string;
  notes?: string;
  manualOverride?: boolean;
  updatedAt?: string;
}

interface EgyptTransferStore {
  months: Record<string, EgyptTransferMonthBudget>;
  items: EgyptTransferItem[];
  linkedSalaryIds?: string[];
  customCategories?: EgyptTransferCategoryDef[];
}

type WorkspaceLikeRecord = SalaryBudgetSourceRow;

const QUICK_SUGGESTIONS = [
  { ar: 'مصروف الأهل الشهري', category: 'family' },
  { ar: 'كهرباء ومياه وغاز', category: 'bills' },
  { ar: 'إنترنت وهواتف', category: 'bills' },
  { ar: 'قسط شقة / جمعية', category: 'installments' },
  { ar: 'علاج وأدوية', category: 'health' },
  { ar: 'صيانة ومصاريف شقة', category: 'maintenance' },
];

const pickEgyptExpenseAccount = (accounts: BankAccountOption[]) =>
  accounts.find((account) => /\bqnb\b/i.test(`${account.title || ''} ${account.bankName || ''}`)) ||
  pickDefaultBankAccount(accounts, { preferredCurrency: 'EGP', preferredCountry: 'EG' });

const currentYearMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const readStore = (): EgyptTransferStore => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { months: {}, items: [] };
    const parsed = JSON.parse(raw) as Partial<EgyptTransferStore>;
    return {
      months: parsed.months && typeof parsed.months === 'object' ? parsed.months : {},
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item) => {
            // Legacy one-time Egypt expenses were stored by calendar month. Reassign their
            // display cycle from the expense date while retaining the old occurrence key
            // as a compatibility copy so linked QNB ledger movements can still be reversed.
            if (item.budgetMonth || getItemRecurrence(item) !== 'once') return item;
            const cycleMonth = egyptCycleMonthForDate(typeof item.date === 'string' ? item.date : '');
            if (!cycleMonth) return item;
            const legacyMonth = item.startMonth || item.month;
            const occurrences = { ...(item.occurrences ?? {}) };
            if (legacyMonth && occurrences[legacyMonth] && !occurrences[cycleMonth]) {
              occurrences[cycleMonth] = occurrences[legacyMonth];
            }
            return { ...item, budgetMonth: cycleMonth, occurrences };
          })
        : [],
      linkedSalaryIds: Array.isArray(parsed.linkedSalaryIds)
        ? parsed.linkedSalaryIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : undefined,
      customCategories: Array.isArray(parsed.customCategories)
        ? parsed.customCategories.filter(
            (cat): cat is EgyptTransferCategoryDef =>
              Boolean(cat && typeof cat.id === 'string' && typeof cat.ar === 'string' && cat.ar.trim().length > 0),
          )
        : [],
    };
  } catch {
    return { months: {}, items: [] };
  }
};

const formatNum = (val: number, decimals = 0) => {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
};

const formatSignedEgp = (val: number) => {
  const rounded = Math.round(Number.isFinite(val) ? val : 0);
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : '−'}${formatNum(Math.abs(rounded))}`;
};

const formatShortFxDate = (raw: string | undefined, rtl: boolean): string => {
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat(rtl ? 'ar-KW' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(parsed);
};

export function EgyptTransferTracker({
  language,
  egpToKwd,
  fxUpdatedAt,
  salaryDay = 25,
  workspaceRecords,
  bankAccounts = [],
  onPostBankExpense,
  onRemoveBankExpense,
}: {
  language: 'ar' | 'en';
  egpToKwd: number | null;
  fxUpdatedAt?: string;
  salaryDay?: number;
  workspaceRecords: Record<string, WorkspaceLikeRecord[]>;
  bankAccounts?: BankAccountOption[];
  onPostBankExpense?: (entry: TableLedgerEntry) => void;
  onRemoveBankExpense?: (filter: BankExpenseRemovalFilter) => void;
}) {
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => (rtl ? ar : en);
  const { syncNow } = useCloudSync();

  const [month, setMonth] = useState<string>(() => shiftYearMonth(currentYearMonth(), -1));
  const [tableStartMonth, setTableStartMonth] = useState<string>(() => shiftYearMonth(currentYearMonth(), -1));
  const [tableEndMonth, setTableEndMonth] = useState<string>(() => currentYearMonth());
  const [store, setStore] = useState<EgyptTransferStore>(() => readStore());
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [varianceFilter, setVarianceFilter] = useState<'all' | 'paid' | 'planned' | 'variance'>('all');
  const [notice, setNotice] = useState<string>('');
  const [editingBudget, setEditingBudget] = useState(false);

  // Payment confirmation modal ("مدفوع منين؟") to post a real expense movement into an Egypt bank account
  const [paymentTarget, setPaymentTarget] = useState<{
    item: EgyptTransferItem;
    targetMonth: string;
    settlementMode?: 'full' | 'partial';
    amountEgp: string;
    accountId: string;
    convertedDebitAmount: string;
    paidDate: string;
    paymentSessionId?: string;
    overpayConfirmed?: boolean;
  } | null>(null);

  const [partialPromptTarget, setPartialPromptTarget] = useState<{
    item: EgyptTransferItem;
    targetMonth: string;
    plannedEgp: number;
    paidBeforeEgp: number;
    remainingEgp: number;
  } | null>(null);

  // Inline actual-amount edit state inside the Planned vs Actual table
  const [editingVarianceId, setEditingVarianceId] = useState<string | null>(null);
  const [varianceActualDraft, setVarianceActualDraft] = useState('');

  // Custom category inline creator (works in both breakdown card & item modal)
  const [addingCategoryInCard, setAddingCategoryInCard] = useState(false);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [addingCategoryInModal, setAddingCategoryInModal] = useState(false);
  const [modalCategoryDraft, setModalCategoryDraft] = useState('');

  // Modal state for adding/editing a spending item
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftRecipient, setDraftRecipient] = useState('');
  const [draftCategory, setDraftCategory] = useState<string>('family');
  const [draftAmount, setDraftAmount] = useState('');
  const [draftInputCurrency, setDraftInputCurrency] = useState<'EGP' | 'KWD'>('EGP');
  const [draftRecurrence, setDraftRecurrence] = useState<EgyptTransferRecurrence>('monthly');
  const [draftStartMonth, setDraftStartMonth] = useState(() => currentYearMonth());
  const [draftBudgetMonth, setDraftBudgetMonth] = useState(() => currentYearMonth());
  const [draftEndMonth, setDraftEndMonth] = useState('');
  const [draftDate, setDraftDate] = useState(todayIso());
  const [draftStatus, setDraftStatus] = useState<'paid' | 'planned'>('planned');
  const [draftActualAmount, setDraftActualAmount] = useState('');
  const [draftNotes, setDraftNotes] = useState('');

  const persistPendingRef = useRef(false);

  // Listen to cloud sync updates
  useEffect(() => {
    const refresh = () => {
      persistPendingRef.current = false;
      setStore(readStore());
    };
    window.addEventListener('aamaly-cloud-data-updated', refresh);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refresh);
  }, []);

  useEffect(() => {
    if (!persistPendingRef.current) return;
    persistPendingRef.current = false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      window.dispatchEvent(new Event('aamaly-egypt-transfer-updated'));
      syncNow();
    } catch {
      // Ignore quota errors
    }
  }, [store, syncNow]);

  const persistStore = (updater: (prev: EgyptTransferStore) => EgyptTransferStore) => {
    persistPendingRef.current = true;
    setStore(updater);
  };

  const allCategories = useMemo<EgyptTransferCategoryDef[]>(() => {
    const custom = (store.customCategories ?? []).map((cat) => ({ ...cat, isCustom: true }));
    return [...DEFAULT_EGYPT_CATEGORIES, ...custom];
  }, [store.customCategories]);

  // Default FX rate: EGP per 1 KWD
  const liveEgpPerKwd = useMemo(() => {
    if (egpToKwd && egpToKwd > 0) return Math.round((1 / egpToKwd) * 100) / 100;
    return 160;
  }, [egpToKwd]);

  // Helper to resolve transfer budget for ANY given month (active month or any of the 12 forecast months)
  const resolveMonthBudgetData = (targetMonth: string) => {
    const detected = extractEgyptTransferFromSalaryPlan({
      month: targetMonth,
      salaryRecords: workspaceRecords.salary ?? [],
      commitmentRecords: workspaceRecords.commitments ?? [],
      moneyRecords: workspaceRecords.money ?? [],
      salaryDay,
      egpToKwd,
      fxRateEgpPerKwd: liveEgpPerKwd,
      linkedIds: store.linkedSalaryIds,
    });
    // Include real Kuwait-to-Egypt transfers unless they are already linked to a salary row.
    const salaryLinkedIds = new Set(
      detected.candidates
        .filter((candidate) => candidate.isEgyptMatch || store.linkedSalaryIds?.includes(candidate.id))
        .map((candidate) => candidate.id),
    );
    const extraTransfers = (workspaceRecords.money ?? []).reduce(
      (sum, rawRecord) => {
        const record = rawRecord as SalaryBudgetSourceRow & {
          kind?: string;
          fromAccountId?: string;
          toAccountId?: string;
          toCurrency?: string;
          convertedAmount?: string;
          sourceSalaryId?: string;
        };
        if (
          record.kind !== 'transfer' ||
          egyptCycleMonthForDate(String(record.date ?? '').slice(0, 10)) !== targetMonth ||
          String(record.currency ?? '').toUpperCase() !== 'KWD' ||
          String(record.toCurrency ?? '').toUpperCase() !== 'EGP' ||
          (record.sourceSalaryId && salaryLinkedIds.has(record.sourceSalaryId))
        ) return sum;
        const fromAccount = bankAccounts.find((account) => account.id === record.fromAccountId);
        const toAccount = bankAccounts.find((account) => account.id === record.toAccountId);
        if (!fromAccount || !toAccount || !isKuwaitBankAccount(fromAccount) || !isEgyptBankAccount(toAccount)) return sum;
        const sourceKwd = Math.max(0, parseFlexibleNumber(record.amount ?? 0));
        const convertedEgp = Math.max(0, parseFlexibleNumber(record.convertedAmount ?? 0));
        if (sourceKwd <= 0) return sum;
        return {
          kwd: sum.kwd + sourceKwd,
          egp: sum.egp + (convertedEgp > 0 ? convertedEgp : Math.round(sourceKwd * liveEgpPerKwd)),
        };
      },
      { kwd: 0, egp: 0 },
    );
    const detectedWithTransfers = extraTransfers.kwd > 0
      ? {
          ...detected,
          totalKwd: Math.round((detected.totalKwd + extraTransfers.kwd) * 1000) / 1000,
          totalEgp: detected.totalEgp + Math.round(extraTransfers.egp),
          usingActual: true,
        }
      : detected;
    const saved = store.months[targetMonth];
    const isAuto = !saved?.manualOverride;
    const fx = saved?.fxRateEgpPerKwd || liveEgpPerKwd;
    if (!isAuto && saved) {
      const egp = saved.budgetEgp || Math.round(saved.budgetKwd * fx);
      return {
        detected: detectedWithTransfers,
        isAuto: false,
        budget: saved,
        plannedEgp: egp,
        actualEgp: egp,
        budgetKwd: saved.budgetKwd || Math.round((egp / fx) * 1000) / 1000,
        fx,
      };
    }
    const kwd = detectedWithTransfers.totalKwd;
    const egp = extraTransfers.kwd > 0
      ? detectedWithTransfers.totalEgp
      : kwd > 0
        ? Math.round(kwd * fx)
        : detectedWithTransfers.totalEgp;
    const expectedEgp =
      detectedWithTransfers.expectedTotalKwd > 0 ? Math.round(detectedWithTransfers.expectedTotalKwd * fx) : detectedWithTransfers.expectedTotalEgp;
    return {
      detected: detectedWithTransfers,
      isAuto: true,
      budget: {
        budgetKwd: kwd,
        budgetEgp: egp,
        fxRateEgpPerKwd: fx,
        transferChannel: saved?.transferChannel || '',
        transferDate: saved?.transferDate || `${targetMonth}-01`,
        notes: saved?.notes || '',
        manualOverride: false,
      } as EgyptTransferMonthBudget,
      plannedEgp: expectedEgp,
      actualEgp: detectedWithTransfers.usingActual ? egp : 0,
      budgetKwd: kwd,
      fx,
    };
  };

  // Active month budget & salary extraction
  const activeMonthBudgetInfo = useMemo(
    () => resolveMonthBudgetData(month),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [month, workspaceRecords, salaryDay, egpToKwd, liveEgpPerKwd, store.linkedSalaryIds, store.months],
  );
  const detectedFromSalary = activeMonthBudgetInfo.detected;
  const isUsingSalaryAutoBudget = activeMonthBudgetInfo.isAuto;
  const monthBudget = activeMonthBudgetInfo.budget;

  // Forecast window follows the visible month range while the active-month summary remains unchanged.
  const projectionMonths = useMemo(() => {
    const months: string[] = [];
    let cursor = tableStartMonth <= tableEndMonth ? tableStartMonth : tableEndMonth;
    const end = tableStartMonth <= tableEndMonth ? tableEndMonth : tableStartMonth;
    while (cursor <= end && months.length < 36) {
      months.push(cursor);
      cursor = shiftYearMonth(cursor, 1);
    }
    return months;
  }, [tableStartMonth, tableEndMonth]);

  const projectionBudgetsByMonth = useMemo(
    () => projectionMonths.map((m) => resolveMonthBudgetData(m)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectionMonths, workspaceRecords, salaryDay, egpToKwd, liveEgpPerKwd, store.linkedSalaryIds, store.months],
  );

  // Active month resolved spending rows (supports both recurring & one-time items)
  const monthRows = useMemo<ResolvedEgyptTransferRow[]>(() => {
    const resolved: ResolvedEgyptTransferRow[] = [];
    for (const item of store.items) {
      const row = resolveEgyptItemForMonth(item, month);
      if (row) resolved.push(row);
    }
    return resolved.sort((a, b) => a.item.title.localeCompare(b.item.title, rtl ? 'ar' : 'en'));
  }, [store.items, month, rtl]);

  // Items that appear in at least one month of the 12-month forecast window
  const forecastItems = useMemo(() => {
    return store.items
      .filter((item) => {
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        return projectionMonths.some((m) => egyptItemOccursInMonth(item, m));
      })
      .sort((a, b) => a.title.localeCompare(b.title, rtl ? 'ar' : 'en'));
  }, [store.items, projectionMonths, categoryFilter, rtl]);

  // Per-month totals for the 12-month forecast table
  const forecastMonthTotals = useMemo(() => {
    return projectionMonths.map((m, idx) => {
      const transferEgp = projectionBudgetsByMonth[idx]?.budget.budgetEgp || 0;
      let expenseEgp = 0;
      for (const item of forecastItems) {
        const r = resolveEgyptItemForMonth(item, m);
        if (r) {
          expenseEgp += r.isPaid ? r.actualEgp : r.plannedEgp;
        }
      }
      return {
        month: m,
        transferEgp,
        expenseEgp,
        netEgp: transferEgp - expenseEgp,
      };
    });
  }, [projectionMonths, projectionBudgetsByMonth, forecastItems]);

  // Variance table filtered rows for the active month
  const varianceRows = useMemo(() => {
    return monthRows.filter((row) => {
      if (categoryFilter !== 'all' && row.item.category !== categoryFilter) return false;
      if (varianceFilter === 'paid') return row.actualEgp > 0;
      if (varianceFilter === 'planned') return row.actualEgp <= 0;
      if (varianceFilter === 'variance') return row.actualEgp > 0 && row.varianceEgp !== 0;
      return true;
    });
  }, [monthRows, categoryFilter, varianceFilter]);

  // KPIs for active month
  const kpis = useMemo(() => {
    const fx = monthBudget.fxRateEgpPerKwd || liveEgpPerKwd;
    const plannedExpensesEgp = monthRows.reduce((sum, r) => sum + r.plannedEgp, 0);
    const paidEgp = monthRows.reduce((sum, r) => sum + r.actualEgp, 0);
    const effectiveAllocatedEgp = monthRows.reduce((sum, r) => sum + (r.isPaid ? r.actualEgp : r.plannedEgp), 0);
    const budgetEgp = monthBudget.budgetEgp || Math.round(monthBudget.budgetKwd * fx);
    const plannedTransferEgp = activeMonthBudgetInfo.plannedEgp || budgetEgp;
    const actualTransferEgp = activeMonthBudgetInfo.isAuto
      ? detectedFromSalary.usingActual
        ? budgetEgp
        : 0
      : budgetEgp;
    const transferVarianceEgp = actualTransferEgp > 0 ? actualTransferEgp - plannedTransferEgp : 0;
    const expenseVarianceEgp = plannedExpensesEgp - paidEgp; // positive = still under / saved
    const paidItemsPlannedSum = monthRows.filter((r) => r.isPaid).reduce((sum, r) => sum + r.plannedEgp, 0);
    const realizedExpenseVarianceEgp = paidItemsPlannedSum - paidEgp;
    const remainingEgp = budgetEgp - paidEgp;
    const plannedRemainingEgp = plannedTransferEgp - plannedExpensesEgp;
    const unallocatedEgp = budgetEgp - effectiveAllocatedEgp;
    const paidPct = budgetEgp > 0 ? Math.min(100, Math.round((paidEgp / budgetEgp) * 100)) : 0;
    const paidCount = monthRows.filter((r) => r.actualEgp > 0).length;

    return {
      fx,
      budgetEgp,
      budgetKwd: monthBudget.budgetKwd || Math.round((budgetEgp / fx) * 1000) / 1000,
      plannedTransferEgp,
      actualTransferEgp,
      transferVarianceEgp,
      plannedExpensesEgp,
      effectiveAllocatedEgp,
      paidEgp,
      paidKwd: Math.round((paidEgp / fx) * 1000) / 1000,
      expenseVarianceEgp,
      realizedExpenseVarianceEgp,
      remainingEgp,
      remainingKwd: Math.round((remainingEgp / fx) * 1000) / 1000,
      plannedRemainingEgp,
      netVarianceEgp: remainingEgp - plannedRemainingEgp,
      unallocatedEgp,
      paidPct,
      paidCount,
    };
  }, [monthRows, monthBudget, liveEgpPerKwd, activeMonthBudgetInfo, detectedFromSalary.usingActual]);

  // Category totals (always include custom categories so newly added ones are immediately visible)
  const categoryTotals = useMemo(() => {
    const map = new Map<string, { total: number; paid: number; count: number }>();
    for (const r of monthRows) {
      const prev = map.get(r.item.category) ?? { total: 0, paid: 0, count: 0 };
      prev.total += r.isPaid ? r.actualEgp : r.plannedEgp;
      if (r.actualEgp > 0) prev.paid += r.actualEgp;
      prev.count += 1;
      map.set(r.item.category, prev);
    }
    return allCategories
      .map((cat) => ({
        ...cat,
        ...(map.get(cat.id) ?? { total: 0, paid: 0, count: 0 }),
      }))
      .filter((c) => c.count > 0 || c.isCustom);
  }, [monthRows, allCategories]);

  // Budget modal drafts
  const [budgetKwdDraft, setBudgetKwdDraft] = useState('');
  const [budgetFxDraft, setBudgetFxDraft] = useState('');
  const [budgetEgpDraft, setBudgetEgpDraft] = useState('');
  const [budgetChannelDraft, setBudgetChannelDraft] = useState('');
  const [budgetDateDraft, setBudgetDateDraft] = useState('');
  const [linkedIdsDraft, setLinkedIdsDraft] = useState<string[]>([]);

  const openBudgetEditor = () => {
    setBudgetKwdDraft(monthBudget.budgetKwd ? String(monthBudget.budgetKwd) : '');
    setBudgetFxDraft(String(monthBudget.fxRateEgpPerKwd || liveEgpPerKwd));
    setBudgetEgpDraft(monthBudget.budgetEgp ? String(monthBudget.budgetEgp) : '');
    setBudgetChannelDraft(monthBudget.transferChannel || '');
    setBudgetDateDraft(monthBudget.transferDate || `${month}-01`);
    setLinkedIdsDraft(
      store.linkedSalaryIds && store.linkedSalaryIds.length > 0
        ? store.linkedSalaryIds
        : detectedFromSalary.candidates.filter((c) => c.isEgyptMatch).map((c) => c.id),
    );
    setEditingBudget(true);
  };

  const toggleLinkedSalaryCandidate = (id: string) => {
    setLinkedIdsDraft((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      const fx = parseFlexibleNumber(budgetFxDraft) || liveEgpPerKwd;
      const sumKwd =
        Math.round(
          detectedFromSalary.candidates
            .filter((c) => next.includes(c.id))
            .reduce((sum, c) => sum + c.amountKwd, 0) * 1000,
        ) / 1000;
      setBudgetKwdDraft(sumKwd > 0 ? String(sumKwd) : '');
      setBudgetEgpDraft(sumKwd > 0 ? String(Math.round(sumKwd * fx)) : '');
      return next;
    });
  };

  const syncBudgetFromSalaryPlan = () => {
    persistStore((prev) => {
      const nextMonths = { ...prev.months };
      delete nextMonths[month];
      return {
        ...prev,
        months: nextMonths,
        linkedSalaryIds: linkedIdsDraft.length > 0 ? linkedIdsDraft : undefined,
      };
    });
    setEditingBudget(false);
    setNotice(t('تم ربط مبلغ التحويل تلقائياً بجدول الراتب لهذا الشهر.', 'Transfer budget synced automatically from Salary Plan.'));
  };

  const saveBudget = (e: FormEvent) => {
    e.preventDefault();
    const fx = Math.max(1, parseFlexibleNumber(budgetFxDraft) || liveEgpPerKwd);
    const kwd = Math.max(0, parseFlexibleNumber(budgetKwdDraft));
    const egpInput = Math.max(0, parseFlexibleNumber(budgetEgpDraft));
    const finalEgp = egpInput > 0 ? Math.round(egpInput) : Math.round(kwd * fx);
    const finalKwd = kwd > 0 ? Math.round(kwd * 1000) / 1000 : Math.round((finalEgp / fx) * 1000) / 1000;

    const linkedSumKwd =
      Math.round(
        detectedFromSalary.candidates
          .filter((c) => linkedIdsDraft.includes(c.id))
          .reduce((sum, c) => sum + c.amountKwd, 0) * 1000,
      ) / 1000;
    const matchesLinkedSalary = linkedIdsDraft.length > 0 && Math.abs(finalKwd - linkedSumKwd) < 0.005;

    persistStore((prev) => ({
      ...prev,
      linkedSalaryIds: linkedIdsDraft.length > 0 ? linkedIdsDraft : prev.linkedSalaryIds,
      months: {
        ...prev.months,
        [month]: {
          budgetKwd: finalKwd,
          budgetEgp: finalEgp,
          fxRateEgpPerKwd: fx,
          transferChannel: budgetChannelDraft.trim(),
          transferDate: budgetDateDraft || `${month}-01`,
          manualOverride: !matchesLinkedSalary,
          updatedAt: new Date().toISOString(),
        },
      },
    }));
    setEditingBudget(false);
    setNotice(
      matchesLinkedSalary
        ? t('تم حفظ وربط مبلغ التحويل بجدول الراتب بنجاح.', 'Transfer budget saved and linked to Salary Plan.')
        : t('تم حفظ مبلغ التحويل الشهري بنجاح.', 'Monthly transfer budget saved.'),
    );
  };

  // Custom Category Management
  const handleAddCustomCategory = (rawName: string, selectInModal = false) => {
    const created = createCustomEgyptCategory(rawName, allCategories);
    if (!created) {
      setNotice(t('أدخل اسماً جديداً غير مكرر للقسم.', 'Enter a unique new category name.'));
      return;
    }
    persistStore((prev) => ({
      ...prev,
      customCategories: [...(prev.customCategories ?? []), created],
    }));
    if (selectInModal) {
      setDraftCategory(created.id);
      setModalCategoryDraft('');
      setAddingCategoryInModal(false);
    } else {
      setNewCategoryDraft('');
      setAddingCategoryInCard(false);
    }
    setNotice(t(`تم إضافة قسم «${created.ar}» إلى تقسيم المصروفات.`, `Added category "${created.en}".`));
  };

  const handleDeleteCustomCategory = (catId: string) => {
    persistStore((prev) => ({
      ...prev,
      customCategories: (prev.customCategories ?? []).filter((c) => c.id !== catId),
      items: prev.items.map((item) => (item.category === catId ? { ...item, category: 'other' } : item)),
    }));
    if (categoryFilter === catId) setCategoryFilter('all');
    if (draftCategory === catId) setDraftCategory('other');
    setNotice(t('تم حذف القسم المخصص ونقل بنوده إلى «بنود أخرى».', 'Custom category removed.'));
  };

  // Item Modal Actions
  const openAddModal = (presetTitle = '', presetCategory = 'family') => {
    setEditingId(null);
    setDraftTitle(presetTitle);
    setDraftRecipient('');
    setDraftCategory(presetCategory);
    setDraftAmount('');
    setDraftInputCurrency('EGP');
    setDraftRecurrence('monthly');
    setDraftStartMonth(month);
    setDraftBudgetMonth(month);
    setDraftEndMonth('');
    setDraftDate(todayIso());
    setDraftStatus('planned');
    setDraftActualAmount('');
    setDraftNotes('');
    setAddingCategoryInModal(false);
    setModalCategoryDraft('');
    setModalOpen(true);
  };

  const openEditModal = (item: EgyptTransferItem) => {
    const resolved = resolveEgyptItemForMonth(item, month);
    setEditingId(item.id);
    setDraftTitle(item.title);
    setDraftRecipient(item.recipient || '');
    setDraftCategory(item.category || 'other');
    setDraftAmount(String(item.amountEgp));
    setDraftInputCurrency('EGP');
    setDraftRecurrence(getItemRecurrence(item));
    setDraftStartMonth(normalizeStartMonth(item) || month);
    setDraftBudgetMonth(item.budgetMonth || normalizeStartMonth(item) || month);
    setDraftEndMonth(item.endMonth || '');
    setDraftDate(item.date || `${month}-05`);
    setDraftStatus(resolved?.isPaid ? 'paid' : 'planned');
    setDraftActualAmount(resolved?.isPaid ? String(resolved.actualEgp) : '');
    setDraftNotes(item.notes || '');
    setAddingCategoryInModal(false);
    setModalCategoryDraft('');
    setModalOpen(true);
  };

  const saveItem = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = draftTitle.trim();
    const rawNum = parseFlexibleNumber(draftAmount);
    if (!cleanTitle || !Number.isFinite(rawNum) || rawNum <= 0) {
      setNotice(t('أدخل اسم البند والمبلغ المتوقع بشكل صحيح.', 'Enter a valid item title and expected amount.'));
      return;
    }

    const fx = kpis.fx || liveEgpPerKwd;
    const amountEgp = draftInputCurrency === 'KWD' ? Math.round(rawNum * fx) : Math.round(rawNum);
    const amountKwd = Math.round((amountEgp / fx) * 1000) / 1000;
    const dateCycleMonth = egyptCycleMonthForDate(draftDate);
    const startMonth =
      draftRecurrence === 'once'
        ? (/^\d{4}-\d{2}$/.test(draftBudgetMonth) ? draftBudgetMonth : dateCycleMonth || month)
        : (/^\d{4}-\d{2}$/.test(draftStartMonth) ? draftStartMonth : month);
    const endMonth =
      draftRecurrence !== 'once' && /^\d{4}-\d{2}$/.test(draftEndMonth) && draftEndMonth >= startMonth
        ? draftEndMonth
        : undefined;

    const parsedActual = draftActualAmount.trim() ? parseFlexibleNumber(draftActualAmount) : NaN;
    const actualEgpForMonth =
      Number.isFinite(parsedActual) && parsedActual >= 0
        ? draftInputCurrency === 'KWD'
          ? Math.round(parsedActual * fx)
          : Math.round(parsedActual)
        : amountEgp;

    const existing = editingId ? store.items.find((i) => i.id === editingId) : undefined;
    const nextOccurrences: Record<string, EgyptTransferOccurrence> = { ...(existing?.occurrences ?? {}) };
    const occTargetMonth = draftRecurrence === 'once' ? startMonth : month;
    const existingOccurrence = nextOccurrences[occTargetMonth];
    // A newly-created "paid" item (or a legacy paid item without a linked ledger entry)
    // must go through the same bank-account confirmation flow as paying from the table.
    // This prevents the item being marked paid without reducing the selected bank balance.
    const needsBankPosting =
      draftStatus === 'paid' && (!existingOccurrence?.ledgerEntryId || !existingOccurrence?.accountId);
    const shouldRemoveExistingBank =
      Boolean(editingId && existingOccurrence?.status === 'paid' && draftStatus === 'planned');
    const shouldUpdateExistingBank =
      Boolean(editingId && draftStatus === 'paid' && !needsBankPosting && existingOccurrence?.accountId);

    if (draftStatus === 'paid' && !needsBankPosting) {
      nextOccurrences[occTargetMonth] = {
        ...existingOccurrence,
        status: 'paid',
        actualAmountEgp: actualEgpForMonth,
        paidDate: existingOccurrence?.paidDate || todayIso(),
      };
    } else if (draftStatus === 'planned' && existingOccurrence?.status === 'partial' && existingOccurrence.payments?.length) {
      const paidSoFar = existingOccurrence.payments.reduce((sum, p) => sum + Math.max(0, Number(p.amountEgp) || 0), 0);
      nextOccurrences[occTargetMonth] = {
        ...existingOccurrence,
        status: paidSoFar + 0.5 >= amountEgp ? 'paid' : 'partial',
        actualAmountEgp: paidSoFar,
      };
    } else if (draftStatus === 'planned' || needsBankPosting) {
      delete nextOccurrences[occTargetMonth];
    }

    const record: EgyptTransferItem = {
      id: editingId || `egy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      month: startMonth,
      startMonth,
      endMonth,
      recurrence: draftRecurrence,
      title: cleanTitle,
      recipient: draftRecipient.trim(),
      category: draftCategory || 'other',
      amountEgp,
      amountKwd,
      date: draftDate || `${startMonth}-28`,
      ...(draftRecurrence === 'once' ? { budgetMonth: startMonth } : {}),
      status: draftRecurrence === 'once' ? (needsBankPosting ? 'planned' : draftStatus) : 'planned',
      occurrences: nextOccurrences,
      notes: draftNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    if (shouldRemoveExistingBank && onRemoveBankExpense && editingId) {
      onRemoveBankExpense({
        ledgerEntryId: existingOccurrence?.ledgerEntryId,
        sourceEgyptItemId: editingId,
        sourceEgyptMonth: occTargetMonth,
      });
    } else if (shouldUpdateExistingBank && onPostBankExpense && existingOccurrence?.accountId) {
      const linkedAccount = bankAccounts.find((acc) => acc.id === existingOccurrence.accountId);
      if (linkedAccount) {
        const catDef = allCategories.find((cat) => cat.id === record.category);
        const debitVal =
          linkedAccount.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0
            ? Number((actualEgpForMonth * egpToKwd).toFixed(3))
            : actualEgpForMonth;
        const updatedEntry = buildEgyptExpenseLedgerEntry({
          itemId: record.id,
          month: occTargetMonth,
          title: record.title,
          categoryLabel: catDef ? (rtl ? catDef.ar : catDef.en) : t('مصاريف مصر', 'Egypt expenses'),
          recipient: record.recipient,
          amountEgp: actualEgpForMonth,
          debitAmountInAccountCurrency: debitVal,
          date: existingOccurrence.paidDate || record.date || todayIso(),
          account: linkedAccount,
          rtl,
        });
        record.occurrences = {
          ...(record.occurrences ?? {}),
          [occTargetMonth]: {
            ...nextOccurrences[occTargetMonth],
            ledgerEntryId: updatedEntry.id,
          },
        };
        onPostBankExpense(updatedEntry);
      }
    }

    persistStore((prev) => ({
      ...prev,
      items: editingId
        ? prev.items.map((item) => (item.id === editingId ? record : item))
        : [...prev.items, record],
    }));

    setModalOpen(false);
    if (needsBankPosting) {
      const defaultAccount = pickEgyptExpenseAccount(bankAccounts);
      const defaultDebit =
        defaultAccount && defaultAccount.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0
          ? (actualEgpForMonth * egpToKwd).toFixed(3)
          : '';
      setPaymentTarget({
        item: record,
        targetMonth: occTargetMonth,
        settlementMode: 'full',
        amountEgp: String(actualEgpForMonth),
        accountId: defaultAccount?.id ?? '',
        convertedDebitAmount: defaultDebit,
        paidDate: draftDate || todayIso(),
        paymentSessionId: `egy-pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        overpayConfirmed: false,
      });
      setNotice(t('تم حفظ البند. أكّد حساب الخصم لتسجيل السداد في البنك.', 'Item saved. Confirm the debit account to post the payment to the bank.'));
      return;
    }
    setNotice(
      editingId
        ? t('تم تحديث بند الصرف.', 'Spending item updated.')
        : draftRecurrence === 'monthly'
          ? t('تم إضافة بند صرف شهري متكرر إلى الجدول.', 'Recurring monthly spending item added.')
          : t('تم إضافة بند الصرف إلى جدول تحويل مصر.', 'Spending item added to Egypt transfer sheet.'),
    );
  };

  const revertEgyptItemMonth = (targetItem: EgyptTransferItem, targetMonth: string, ledgerEntryId?: string) => {
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== targetItem.id) return item;
        const occurrences: Record<string, EgyptTransferOccurrence> = { ...(item.occurrences ?? {}) };
        delete occurrences[targetMonth];
        return {
          ...item,
          status: getItemRecurrence(item) === 'once' ? 'planned' : item.status,
          occurrences,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
    if (onRemoveBankExpense) {
      onRemoveBankExpense({
        ledgerEntryId,
        sourceEgyptItemId: targetItem.id,
        sourceEgyptMonth: targetMonth,
      });
    }
  };

  const settleEgyptRemainingInFull = (targetItem: EgyptTransferItem, targetMonth: string) => {
    const resolved = resolveEgyptItemForMonth(targetItem, targetMonth);
    const paidEgp = resolved?.actualEgp || 0;
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== targetItem.id) return item;
        const previous = item.occurrences?.[targetMonth];
        const occurrences: Record<string, EgyptTransferOccurrence> = {
          ...(item.occurrences ?? {}),
          [targetMonth]: {
            ...(previous ?? {}),
            status: 'paid',
            settledInFull: true,
            actualAmountEgp: previous?.actualAmountEgp ?? paidEgp,
            paidDate: previous?.paidDate || item.date || todayIso(),
          },
        };
        return {
          ...item,
          status: getItemRecurrence(item) === 'once' ? 'paid' : item.status,
          occurrences,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
    setNotice(
      t(
        'تم اعتماد المدفوع بالكامل وإغلاق المتبقي دون تغيير في رصيد البنك/الكاش.',
        'Paid amount settled in full and remaining balance closed without changing bank/cash balance.',
      ),
    );
  };

  const openEgyptPaymentModal = (targetItem: EgyptTransferItem, targetMonth: string, overridePaidZero = false) => {
    const resolved = overridePaidZero ? null : resolveEgyptItemForMonth(targetItem, targetMonth);
    const defaultAccount = pickEgyptExpenseAccount(bankAccounts);
    const plannedEgp = Math.max(0, Math.round(targetItem.amountEgp - (resolved?.actualEgp || 0)));
    const convertedDefault =
      defaultAccount && defaultAccount.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0
        ? (plannedEgp * egpToKwd).toFixed(3)
        : '';

    setNotice('');
    setPaymentTarget({
      item: targetItem,
      targetMonth,
      settlementMode: 'full',
      amountEgp: String(plannedEgp),
      accountId: defaultAccount?.id ?? '',
      convertedDebitAmount: convertedDefault,
      paidDate: todayIso(),
      paymentSessionId: `egy-pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      overpayConfirmed: false,
    });
  };

  // Tap Paid <-> Planned for ANY specific month (prompts for Egypt bank account on Paid, reverses bank movement on Undo)
  const toggleItemMonthStatus = (itemId: string, targetMonth: string) => {
    const targetItem = store.items.find((item) => item.id === itemId);
    if (!targetItem) return;
    const resolved = resolveEgyptItemForMonth(targetItem, targetMonth);
    const currentlyPaid = Boolean(resolved?.isPaid);

    if (currentlyPaid) {
      revertEgyptItemMonth(targetItem, targetMonth, resolved?.ledgerEntryId);
      setNotice(
        t(
          'تم إلغاء السداد وحذف حركة المدفوعات المرتبطة من البنك.',
          'Payment reverted and linked bank payment entry removed.',
        ),
      );
      return;
    }

    if (resolved?.isPartial && resolved.actualEgp > 0) {
      setPartialPromptTarget({
        item: targetItem,
        targetMonth,
        plannedEgp: resolved.plannedEgp,
        paidBeforeEgp: resolved.actualEgp,
        remainingEgp: resolved.remainingEgp,
      });
      return;
    }

    openEgyptPaymentModal(targetItem, targetMonth, false);
  };

  const confirmEgyptPayment = (e: FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const parsedEgp = parseFlexibleNumber(paymentTarget.amountEgp);
    if (!Number.isFinite(parsedEgp) || parsedEgp <= 0) {
      setNotice(t('أدخل مبلغاً فعلياً صحيحاً أكبر من صفر.', 'Enter a valid paid amount greater than zero.'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentTarget.paidDate)) {
      setNotice(t('أدخل تاريخ السداد الفعلي.', 'Enter the actual payment date.'));
      return;
    }
    const actualEgp = Math.round(parsedEgp);
    const currentResolved = resolveEgyptItemForMonth(paymentTarget.item, paymentTarget.targetMonth);
    const remainingEgp = Math.max(0, (currentResolved?.plannedEgp || paymentTarget.item.amountEgp) - (currentResolved?.actualEgp || 0));
    const overpayDiff = remainingEgp > 0 ? actualEgp - remainingEgp : 0;
    if (overpayDiff > 0.5 && !paymentTarget.overpayConfirmed) {
      setNotice(
        t(
          'المبلغ المدخل أكبر من المستحق — فعّل خيار اعتماد الزيادة للمتابعة.',
          'Entered amount exceeds remaining balance — check the approval box to proceed.',
        ),
      );
      return;
    }
    const selectedAccount = paymentTarget.accountId
      ? bankAccounts.find((acc) => acc.id === paymentTarget.accountId)
      : undefined;

    let debitInAccCurrency = actualEgp;
    if (selectedAccount && selectedAccount.currency.toUpperCase() !== 'EGP') {
      const parsedDebit = parseFlexibleNumber(paymentTarget.convertedDebitAmount);
      if (Number.isFinite(parsedDebit) && parsedDebit > 0) {
        debitInAccCurrency = parsedDebit;
      } else if (selectedAccount.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0) {
        debitInAccCurrency = Number((actualEgp * egpToKwd).toFixed(3));
      } else {
        setNotice(
          t(
            `أدخل قيمة الخصم الفعلية بعملة الحساب (${selectedAccount.currency}).`,
            `Enter the actual debit amount in the account currency (${selectedAccount.currency}).`,
          ),
        );
        return;
      }
    }

    const existingPayments = paymentTarget.item.occurrences?.[paymentTarget.targetMonth]?.payments ?? [];
    const duplicatePayment = !paymentTarget.paymentSessionId
      ? existingPayments.find(payment =>
          payment.amountEgp === actualEgp &&
          payment.paidDate === paymentTarget.paidDate &&
          (payment.accountId || '') === (selectedAccount?.id || '')
        )
      : undefined;
    const paymentId = paymentTarget.paymentSessionId || duplicatePayment?.id || `egypt-payment-${Date.now()}`;
    let postedEntry: TableLedgerEntry | null = null;
    if (selectedAccount && onPostBankExpense) {
      const catDef = allCategories.find((cat) => cat.id === paymentTarget.item.category);
      postedEntry = buildEgyptExpenseLedgerEntry({
        itemId: paymentTarget.item.id,
        paymentId,
        month: paymentTarget.targetMonth,
        title: paymentTarget.item.title,
        categoryLabel: catDef ? (rtl ? catDef.ar : catDef.en) : t('مصاريف مصر', 'Egypt expenses'),
        recipient: paymentTarget.item.recipient,
        amountEgp: actualEgp,
        debitAmountInAccountCurrency: debitInAccCurrency,
        date: paymentTarget.paidDate,
        account: selectedAccount,
        rtl,
      });
      onPostBankExpense(postedEntry);
    }

    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== paymentTarget.item.id) return item;
        const previous = item.occurrences?.[paymentTarget.targetMonth];
        const legacyPayment: EgyptTransferPayment[] = previous && !previous.payments?.length && previous.status === 'paid'
          ? [{ id: `legacy-${item.id}-${paymentTarget.targetMonth}`, amountEgp: Number(previous.actualAmountEgp ?? item.amountEgp) || 0, accountDebitAmount: Number(previous.actualAmountEgp ?? item.amountEgp) || 0, accountCurrency: 'EGP', paidDate: previous.paidDate || item.date, accountId: previous.accountId, accountName: previous.accountName, ledgerEntryId: previous.ledgerEntryId }]
          : [];
        const payment: EgyptTransferPayment = {
          id: paymentId,
          amountEgp: actualEgp,
          accountDebitAmount: debitInAccCurrency,
          accountCurrency: selectedAccount?.currency || 'EGP',
          paidDate: paymentTarget.paidDate,
          ...(selectedAccount ? { accountId: selectedAccount.id, accountName: selectedAccount.title } : {}),
          ...(postedEntry ? { ledgerEntryId: postedEntry.id } : {}),
        };
        const priorPayments = previous?.payments ?? legacyPayment;
        const payments = priorPayments.some(entry => entry.id === paymentId)
          ? priorPayments.map(entry => entry.id === paymentId ? payment : entry)
          : [...priorPayments, payment];
        const totalPaid = payments.reduce((sum, entry) => sum + entry.amountEgp, 0);
        const isFull = Boolean(paymentTarget.settlementMode === 'full' || totalPaid + 0.5 >= item.amountEgp);
        const occurrences: Record<string, EgyptTransferOccurrence> = {
          ...(item.occurrences ?? {}),
          [paymentTarget.targetMonth]: {
            status: isFull ? 'paid' : 'partial',
            ...(isFull ? { settledInFull: paymentTarget.settlementMode === 'full' || totalPaid + 0.5 >= item.amountEgp } : {}),
            payments,
            actualAmountEgp: totalPaid,
            paidDate: paymentTarget.paidDate,
            ...(selectedAccount ? { accountId: selectedAccount.id, accountName: selectedAccount.title } : {}),
            ...(postedEntry ? { ledgerEntryId: postedEntry.id } : {}),
          },
        };
        return {
          ...item,
          status: getItemRecurrence(item) === 'once' ? (isFull ? 'paid' : 'planned') : item.status,
          occurrences,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));

    setPaymentTarget(null);
    setNotice(
      selectedAccount && postedEntry
        ? t(
            `تم تأكيد السداد وتثبيت حركة مدفوعات داخل «${selectedAccount.title}».`,
            `Payment confirmed and expense posted inside "${selectedAccount.title}".`,
          )
        : t('تم تحديث حالة السداد في الجدول.', 'Payment status updated in table.'),
    );
  };

  // Save custom inline Actual EGP amount for a specific month in the Variance table
  const saveVarianceActual = (itemId: string, targetMonth: string, rawVal: string) => {
    const parsed = parseFlexibleNumber(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setNotice(t('أدخل مبلغاً فعلياً صحيحاً (صفر أو أكثر).', 'Enter a valid actual amount (0 or greater).'));
      return;
    }
    const actualEgp = Math.round(parsed);
    const existingItem = store.items.find((item) => item.id === itemId);
    const existingOcc = existingItem?.occurrences?.[targetMonth];
    const linkedAccount = existingOcc?.accountId
      ? bankAccounts.find((acc) => acc.id === existingOcc.accountId)
      : undefined;

    if (actualEgp <= 0) {
      if (onRemoveBankExpense) {
        onRemoveBankExpense({
          ledgerEntryId: existingOcc?.ledgerEntryId,
          sourceEgyptItemId: itemId,
          sourceEgyptMonth: targetMonth,
        });
      }
      persistStore((prev) => ({
        ...prev,
        items: prev.items.map((item) => {
          if (item.id !== itemId) return item;
          const occurrences: Record<string, EgyptTransferOccurrence> = { ...(item.occurrences ?? {}) };
          delete occurrences[targetMonth];
          return {
            ...item,
            status: getItemRecurrence(item) === 'once' ? 'planned' : item.status,
            occurrences,
            updatedAt: new Date().toISOString(),
          };
        }),
      }));
      setEditingVarianceId(null);
      setVarianceActualDraft('');
      setNotice(t('تم التراجع عن سداد هذا الشهر وحذف الحركة البنكية المرتبطة.', 'Month payment reverted and linked bank entry removed.'));
      return;
    }

    let postedEntryId = existingOcc?.ledgerEntryId;
    if (existingItem && linkedAccount && onPostBankExpense) {
      const catDef = allCategories.find((cat) => cat.id === existingItem.category);
      const debitVal =
        linkedAccount.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0
          ? Number((actualEgp * egpToKwd).toFixed(3))
          : actualEgp;
      const entry = buildEgyptExpenseLedgerEntry({
        itemId: existingItem.id,
        month: targetMonth,
        title: existingItem.title,
        categoryLabel: catDef ? (rtl ? catDef.ar : catDef.en) : t('مصاريف مصر', 'Egypt expenses'),
        recipient: existingItem.recipient,
        amountEgp: actualEgp,
        debitAmountInAccountCurrency: debitVal,
        date: existingOcc?.paidDate || todayIso(),
        account: linkedAccount,
        rtl,
      });
      postedEntryId = entry.id;
      onPostBankExpense(entry);
    }

    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const isFullOverride = actualEgp + 0.5 >= item.amountEgp;
        const occurrences: Record<string, EgyptTransferOccurrence> = {
          ...(item.occurrences ?? {}),
          [targetMonth]: {
            ...(item.occurrences?.[targetMonth] ?? {}),
            status: isFullOverride ? 'paid' : 'partial',
            payments: undefined,
            actualAmountEgp: actualEgp,
            paidDate: item.occurrences?.[targetMonth]?.paidDate || todayIso(),
            ...(postedEntryId ? { ledgerEntryId: postedEntryId } : {}),
          },
        };
        return {
          ...item,
          status: getItemRecurrence(item) === 'once' ? (isFullOverride ? 'paid' : 'planned') : item.status,
          occurrences,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));
    setEditingVarianceId(null);
    setVarianceActualDraft('');
    setNotice(t('تم تحديث المبلغ الفعلي وحساب الفرق تلقائياً.', 'Actual amount saved and variance updated.'));
  };

  const deleteItem = (id: string) => {
    recordDeletedIds([id]);
    if (onRemoveBankExpense) {
      onRemoveBankExpense({ sourceEgyptItemId: id });
    }
    persistStore((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
    setNotice(t('تم حذف البند.', 'Item deleted.'));
  };

  // Copy one-time items from previous month (recurring items already appear automatically!)
  const copyFromPreviousMonth = () => {
    const prevMonth = shiftYearMonth(month, -1);
    const prevOnceItems = store.items.filter(
      (item) => getItemRecurrence(item) === 'once' && normalizeStartMonth(item) === prevMonth,
    );
    if (!prevOnceItems.length) {
      setNotice(
        t(
          'البنود المتكررة تظهر تلقائياً كل شهر، ولا توجد بنود غير متكررة في الشهر السابق لنسخها.',
          'Recurring items already carry over automatically; no one-time items found in the previous month.',
        ),
      );
      return;
    }
    const existingTitles = new Set(monthRows.map((r) => r.item.title.trim().toLowerCase()));
    const clones: EgyptTransferItem[] = prevOnceItems
      .filter((item) => !existingTitles.has(item.title.trim().toLowerCase()))
      .map((item, idx) => ({
        ...item,
        id: `egy-${Date.now()}-${idx}`,
        month,
        startMonth: month,
        date: `${month}-28`,
        budgetMonth: month,
        status: 'planned',
        occurrences: {},
        updatedAt: new Date().toISOString(),
      }));

    if (!clones.length) {
      setNotice(t('كل بنود الشهر السابق موجودة بالفعل في هذا الشهر.', 'All items from last month already exist here.'));
      return;
    }

    persistStore((prev) => ({
      ...prev,
      items: [...prev.items, ...clones],
    }));
    setNotice(t(`تم نسخ ${clones.length} بند من الشهر السابق.`, `Copied ${clones.length} item(s) from last month.`));
  };

  const formatMonthLabel = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    if (!y || !m) return ym;
    return new Intl.DateTimeFormat(rtl ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
    }).format(new Date(y, m - 1, 15));
  };

  const getCategoryLabel = (id: string) => {
    const found = allCategories.find((c) => c.id === id);
    return found ? (rtl ? found.ar : found.en) : id;
  };

  const getRecurrenceBadge = (rec: EgyptTransferRecurrence) => {
    if (rec === 'monthly') return t('شهري', 'Monthly');
    if (rec === 'yearly') return t('سنوي', 'Yearly');
    return '';
  };

  const getVarianceStatusMeta = (row: ResolvedEgyptTransferRow) => {
    if (row.isPartial) {
      return { label: t(`مدفوع · متبقي ${formatNum(row.remainingEgp)} ج.م`, `Paid · Remaining ${formatNum(row.remainingEgp)} EGP`), tone: 'is-muted' };
    }
    if (!row.isPaid) {
      return { label: t('متوقع', 'Planned'), tone: 'is-muted' };
    }
    if (row.varianceEgp === 0) {
      return { label: t('مطابق', 'On plan'), tone: 'is-good' };
    }
    if (row.varianceEgp > 0) {
      return { label: t('وفر', 'Saved'), tone: 'is-good' };
    }
    return { label: t('زيادة', 'Over'), tone: 'is-bad' };
  };

  // Exports for 12-Month Forecast Table
  const exportForecastPdf = async () => {
    const summaryMetrics: StyledPdfSummaryMetric[] = [
      { label: t('تحويل الشهر الحالي', 'Current transfer'), value: `${formatNum(kpis.budgetEgp)} EGP`, tone: 'bronze' },
      { label: t('المصروف الفعلي', 'Actually spent'), value: `${formatNum(kpis.paidEgp)} EGP`, tone: 'green' },
      { label: t('المتبقي في مصر', 'Remaining'), value: `${formatNum(kpis.remainingEgp)} EGP`, tone: kpis.remainingEgp >= 0 ? 'green' : 'red' },
      { label: t('سعر الصرف', 'FX Rate'), value: `1 KWD = ${formatNum(kpis.fx, 2)} EGP`, tone: 'ink' },
    ];
    const headers = [t('البند', 'Item'), ...projectionMonths];
    const rows: StyledPdfTableRow[] = [
      {
        kind: 'total',
        cells: [t('مبلغ التحويل الشهري', 'Monthly transfer'), ...forecastMonthTotals.map((m) => formatNum(m.transferEgp))],
      },
      ...forecastItems.map((item) => ({
        cells: [
          item.title,
          ...projectionMonths.map((m) => {
            const r = resolveEgyptItemForMonth(item, m);
            if (!r) return '—';
            return `-${formatNum(r.isPaid ? r.actualEgp : r.plannedEgp)}`;
          }),
        ],
      })),
      {
        kind: 'total',
        cells: [t('إجمالي المصروفات', 'Total expenses'), ...forecastMonthTotals.map((m) => `-${formatNum(m.expenseEgp)}`)],
      },
      {
        kind: 'total',
        cells: [t('صافي المتبقي في مصر', 'Net remaining'), ...forecastMonthTotals.map((m) => formatNum(m.netEgp))],
      },
    ];
    try {
      const blob = await buildStyledTablePdfBlob({
        title: t('توقعات تحويل مصر الشهري (12 شهراً)', 'Egypt Transfer 12-Month Forecast'),
        subtitle: `${formatMonthLabel(month)} → ${projectionMonths[projectionMonths.length - 1]}`,
        summaryMetrics,
        headers,
        rows,
        rtl,
      });
      await shareOrDownloadBlob(
        blob,
        `egypt-transfer-forecast-${month}.pdf`,
        t('تقرير توقعات تحويل مصر', 'Egypt Transfer Forecast PDF'),
      );
    } catch {
      setNotice(t('تعذر تصدير ملف PDF حالياً. حاول مرة أخرى.', 'Could not export PDF right now. Please try again.'));
    }
  };

  const exportForecastExcel = async () => {
    try {
      const blob = await buildStyledSheetsExcelBlob({
        rtl,
        sheets: [
          {
            name: t('التوقعات 12 شهراً', '12M Forecast'),
            title: t('جدول تحويل مصر الشهري (المتوقع والفعلي)', 'Egypt Transfer 12-Month Schedule'),
            subtitle: `${formatMonthLabel(month)} · 1 KWD = ${formatNum(kpis.fx, 2)} EGP`,
            headers: [t('البند', 'Item'), t('التصنيف', 'Category'), t('التكرار', 'Recurrence'), ...projectionMonths],
            rows: [
              [t('مبلغ التحويل الشهري', 'Monthly transfer'), '—', '—', ...forecastMonthTotals.map((m) => m.transferEgp)],
              ...forecastItems.map((item) => [
                item.title,
                getCategoryLabel(item.category),
                getRecurrenceBadge(getItemRecurrence(item)) || t('مرة واحدة', 'Once'),
                ...projectionMonths.map((m) => {
                  const r = resolveEgyptItemForMonth(item, m);
                  if (!r) return 0;
                  return -(r.isPaid ? r.actualEgp : r.plannedEgp);
                }),
              ]),
            ],
            totalsRow: [t('صافي المتبقي', 'Net remaining'), '', '', ...forecastMonthTotals.map((m) => m.netEgp)],
          },
        ],
      });
      await shareOrDownloadBlob(
        blob,
        `egypt-transfer-forecast-${month}.xlsx`,
        t('جدول توقعات تحويل مصر (Excel)', 'Egypt Transfer Forecast Excel'),
      );
    } catch {
      setNotice(t('تعذر تصدير ملف Excel حالياً. حاول مرة أخرى.', 'Could not export Excel right now. Please try again.'));
    }
  };

  // Exports for Planned vs Actual Variance Table
  const exportVariancePdf = async () => {
    const summaryMetrics: StyledPdfSummaryMetric[] = [
      { label: t('مبلغ التحويل', 'Transfer'), value: `${formatNum(kpis.budgetEgp)} EGP`, tone: 'bronze' },
      { label: t('المتوقع صرفه', 'Planned spend'), value: `${formatNum(kpis.plannedExpensesEgp)} EGP`, tone: 'ink' },
      { label: t('المصروف الفعلي', 'Actual spend'), value: `${formatNum(kpis.paidEgp)} EGP`, tone: 'green' },
      { label: t('المتبقي الفعلي', 'Remaining'), value: `${formatNum(kpis.remainingEgp)} EGP`, tone: kpis.remainingEgp >= 0 ? 'green' : 'red' },
    ];
    const headers = [
      t('البند', 'Item'),
      t('التصنيف', 'Category'),
      t('المتوقع (EGP)', 'Planned (EGP)'),
      t('الفعلي (EGP)', 'Actual (EGP)'),
      t('الفرق', 'Diff'),
      t('الحالة', 'Status'),
    ];
    const rows: StyledPdfTableRow[] = varianceRows.map((r) => ({
      cells: [
        r.item.title,
        getCategoryLabel(r.item.category),
        formatNum(r.plannedEgp),
        r.isPaid ? formatNum(r.actualEgp) : '0',
        formatSignedEgp(r.varianceEgp),
        getVarianceStatusMeta(r).label,
      ],
    }));
    rows.push({
      kind: 'total',
      cells: [
        t('إجمالي المصروفات', 'Total expenses'),
        `${varianceRows.length}`,
        formatNum(kpis.plannedExpensesEgp),
        formatNum(kpis.paidEgp),
        formatSignedEgp(kpis.expenseVarianceEgp),
        `${kpis.paidPct}%`,
      ],
    });
    try {
      const blob = await buildStyledTablePdfBlob({
        title: t('تقرير المخطط مقابل الفعلي — تحويل مصر', 'Egypt Transfer Planned vs Actual'),
        subtitle: `${formatMonthLabel(month)} · 1 KWD = ${formatNum(kpis.fx, 2)} EGP`,
        summaryMetrics,
        headers,
        rows,
        statusColIndex: 5,
        rtl,
      });
      await shareOrDownloadBlob(
        blob,
        `egypt-transfer-variance-${month}.pdf`,
        t('تقرير فروقات تحويل مصر (PDF)', 'Egypt Transfer Variance PDF'),
      );
    } catch {
      setNotice(t('تعذر تصدير ملف PDF حالياً. حاول مرة أخرى.', 'Could not export PDF right now. Please try again.'));
    }
  };

  const exportVarianceExcel = async () => {
    try {
      const blob = await buildStyledSheetsExcelBlob({
        rtl,
        sheets: [
          {
            name: t('المخطط مقابل الفعلي', 'Planned vs Actual'),
            title: t('تقرير الفروقات — تحويل مصر', 'Egypt Transfer Variance Report'),
            subtitle: `${formatMonthLabel(month)} · 1 KWD = ${formatNum(kpis.fx, 2)} EGP`,
            headers: [
              t('البند', 'Item'),
              t('التصنيف', 'Category'),
              t('التكرار', 'Recurrence'),
              t('المتوقع (EGP)', 'Planned (EGP)'),
              t('الفعلي (EGP)', 'Actual (EGP)'),
              t('الفرق (EGP)', 'Variance (EGP)'),
              t('الحالة', 'Status'),
            ],
            rows: varianceRows.map((r) => [
              r.item.title,
              getCategoryLabel(r.item.category),
              getRecurrenceBadge(r.recurrence) || t('مرة واحدة', 'Once'),
              r.plannedEgp,
              r.isPaid ? r.actualEgp : 0,
              r.varianceEgp,
              getVarianceStatusMeta(r).label,
            ]),
            totalsRow: [
              t('الإجمالي', 'Total'),
              '',
              '',
              kpis.plannedExpensesEgp,
              kpis.paidEgp,
              kpis.expenseVarianceEgp,
              `${kpis.paidPct}%`,
            ],
            statusColIndex: 6,
          },
        ],
      });
      await shareOrDownloadBlob(
        blob,
        `egypt-transfer-variance-${month}.xlsx`,
        t('تقرير فروقات تحويل مصر (Excel)', 'Egypt Transfer Variance Excel'),
      );
    } catch {
      setNotice(t('تعذر تصدير ملف Excel حالياً. حاول مرة أخرى.', 'Could not export Excel right now. Please try again.'));
    }
  };

  return (
    <section className="aw-workspace aw-salary sp-salary-screen tr-tracker-screen" dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sp-hero">
        <div className="sp-hero-copy">
          <span className="sp-hero-eyebrow">{t('متابعة التحويل الشهري لمصر', 'MONTHLY EGYPT TRANSFER')}</span>
          <div className="sp-hero-title-row">
            <span className="sp-hero-icon" aria-hidden="true">
              <ArrowLeftRight size={20} strokeWidth={2.1} />
            </span>
            <h1>{t('تحويل مصر الشهري', 'Egypt Transfer')}</h1>
          </div>
          <p>
            {t(
              'تابع مبلغ التحويل الشهري لمصر بجدول شهري متكرر مثل جدول الراتب: المتوقع كل شهر، والفعلي، والفروقات.',
              'Track your monthly Egypt remittance just like the Salary Plan: 12-month recurring forecast, actual spend, and variances.',
            )}
          </p>
        </div>
        <div className="tr-hero-actions">
          <button type="button" className="sp-hero-cta" onClick={() => openAddModal()}>
            <CirclePlus size={18} strokeWidth={2.2} />
            <span>{t('إضافة التزام / بند صرف', 'Add recurring item')}</span>
          </button>
          <button type="button" className="tr-secondary-cta" onClick={openBudgetEditor}>
            <Pencil size={15} />
            <span>{t('تعديل مبلغ التحويل', 'Edit transfer budget')}</span>
          </button>
        </div>
      </header>

      {notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}

      {/* Month navigator card */}
      <div className="sp-month-card">
        <div className="sp-month-top">
          <div className="sp-month-controls">
            <button
              type="button"
              className="sp-month-arrow"
              onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
              aria-label={t('الشهر السابق', 'Previous month')}
            >
              <ChevronRight size={18} />
            </button>
            <div className="sp-month-center">
              <span className="sp-month-title">{formatMonthLabel(month)}</span>
              <span className="sp-month-sub">
                {t(`سعر التحويل: 1 د.ك = ${formatNum(kpis.fx, 2)} جنيه`, `Rate: 1 KWD = ${formatNum(kpis.fx, 2)} EGP`)}
                {formatShortFxDate(fxUpdatedAt, rtl) ? ` · ${formatShortFxDate(fxUpdatedAt, rtl)}` : ''}
              </span>
            </div>
            <button
              type="button"
              className="sp-month-arrow"
              onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
              aria-label={t('الشهر التالي', 'Next month')}
            >
              <ChevronLeft size={18} />
            </button>
          </div>
          <div className="tr-month-right-tools">
            <button type="button" className="tr-copy-btn" onClick={copyFromPreviousMonth}>
              <Copy size={14} />
              <span>{t('نسخ بنود الشهر السابق', 'Copy prev month')}</span>
            </button>
          </div>
        </div>
        {detectedFromSalary.matchedTitles.length > 0 && isUsingSalaryAutoBudget && (
          <p className="tr-autodetect-hint">
            {detectedFromSalary.usingActual
              ? t(
                  `تم التحديث تلقائياً بالمبلغ الفعلي من جدول الراتب (${formatNum(detectedFromSalary.totalKwd, 3)} د.ك ≈ ${formatNum(monthBudget.budgetEgp)} جنيه${Math.abs(detectedFromSalary.totalKwd - detectedFromSalary.expectedTotalKwd) >= 0.001 ? ` · بدلاً من المتوقع ${formatNum(detectedFromSalary.expectedTotalKwd, 3)} د.ك` : ''}).`,
                  `Auto-updated with Actual amount from Salary Plan (${formatNum(detectedFromSalary.totalKwd, 3)} KWD ≈ ${formatNum(monthBudget.budgetEgp)} EGP${Math.abs(detectedFromSalary.totalKwd - detectedFromSalary.expectedTotalKwd) >= 0.001 ? ` · expected was ${formatNum(detectedFromSalary.expectedTotalKwd, 3)} KWD` : ''}).`,
                )
              : t(
                  `تم سحب المبلغ المتوقع تلقائياً من جدول الراتب (${formatNum(detectedFromSalary.totalKwd, 3)} د.ك ≈ ${formatNum(monthBudget.budgetEgp)} جنيه) — وعند تسجيل مبلغ فعلي سيتحدث تلقائياً.`,
                  `Auto-synced Expected amount from Salary Plan (${formatNum(detectedFromSalary.totalKwd, 3)} KWD ≈ ${formatNum(monthBudget.budgetEgp)} EGP) — will auto-update once an Actual amount is entered.`,
                )}
          </p>
        )}
        {detectedFromSalary.matchedTitles.length === 0 && isUsingSalaryAutoBudget && (
          <p className="tr-autodetect-hint">
            {t(
              'لا يوجد بند «تحويل مصر» مسجّل في جدول الراتب لهذا الشهر. يمكنك ربط أي بند من جدول الراتب أو تحديد المبلغ من زر «تعديل مبلغ التحويل».',
              'No "Egypt transfer" row is active in this month’s Salary Plan. Open "Edit transfer budget" to link a Salary Plan row or set an amount.',
            )}
          </p>
        )}
      </div>

      {/* 2x2 KPI Grid */}
      <div className="sp-kpi-grid">
        <article className="sp-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('مبلغ التحويل الشهري', 'Monthly transfer')}</span>
            <span className="sp-kpi-currency">EGP</span>
          </div>
          <strong className="sp-kpi-value">{formatNum(kpis.budgetEgp)}</strong>
          <span className="sp-kpi-sub">
            {formatNum(kpis.budgetKwd, 3)} KWD
            {isUsingSalaryAutoBudget && detectedFromSalary.matchedTitles.length > 0
              ? ` · ${detectedFromSalary.usingActual ? t('فعلي من جدول الراتب', 'Actual · Salary Plan') : t('متوقع من جدول الراتب', 'Expected · Salary Plan')}`
              : monthBudget.transferChannel
                ? ` · ${monthBudget.transferChannel}`
                : ''}
          </span>
        </article>

        <article className="sp-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('المصروف الفعلي في مصر', 'Actually spent')}</span>
            <span className="sp-kpi-currency">EGP</span>
          </div>
          <strong className="sp-kpi-value is-good">{formatNum(kpis.paidEgp)}</strong>
          <span className="sp-kpi-sub">
            {formatNum(kpis.paidKwd, 3)} KWD · {kpis.paidCount} / {monthRows.length} {t('بند مدفوع', 'paid')}
          </span>
        </article>

        <article className="sp-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('إجمالي المتوقع للشهر', 'Planned for month')}</span>
            <span className="sp-kpi-currency">EGP</span>
          </div>
          <strong className="sp-kpi-value">{formatNum(kpis.plannedExpensesEgp)}</strong>
          <span className="sp-kpi-sub">
            {kpis.unallocatedEgp >= 0
              ? t(`متاح للتوزيع: ${formatNum(kpis.unallocatedEgp)} جنيه`, `Unallocated: ${formatNum(kpis.unallocatedEgp)} EGP`)
              : t(`زيادة عن التحويل: ${formatNum(Math.abs(kpis.unallocatedEgp))} جنيه`, `Over transfer by ${formatNum(Math.abs(kpis.unallocatedEgp))} EGP`)}
          </span>
        </article>

        <article className={'sp-kpi-card ' + (kpis.remainingEgp >= 0 ? 'is-net-good' : 'is-net-bad')}>
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('المتبقي من مبلغ التحويل', 'Remaining balance')}</span>
            <span className="sp-kpi-currency">EGP</span>
          </div>
          <strong className={'sp-kpi-value ' + (kpis.remainingEgp >= 0 ? 'is-good' : 'is-bad')}>
            {formatNum(kpis.remainingEgp)}
          </strong>
          <span className="sp-kpi-sub">
            ≈ {formatNum(kpis.remainingKwd, 3)} KWD
          </span>
        </article>
      </div>

      {/* Progress + Custom Category Breakdown Card */}
      <article className="sp-cashflow-card">
        <div className="sp-cashflow-head">
          <div>
            <h2>{t('تقسيم المصروفات ونسبة الصرف', 'Expense breakdown & utilization')}</h2>
            <p className="sp-cashflow-sub">
              {t(
                `تم صرف ${kpis.paidPct}% من إجمالي التحويل الشهري فعلياً (${formatNum(kpis.paidEgp)} من ${formatNum(kpis.budgetEgp)} جنيه).`,
                `${kpis.paidPct}% of your monthly transfer is spent (${formatNum(kpis.paidEgp)} / ${formatNum(kpis.budgetEgp)} EGP).`,
              )}
            </p>
          </div>
          <strong className="tr-pct-readout">{kpis.paidPct}%</strong>
        </div>
        <div className="tr-progress-track" role="progressbar" aria-valuenow={kpis.paidPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="tr-progress-fill" style={{ width: `${Math.min(100, kpis.paidPct)}%` }} />
        </div>

        <div className="tr-cat-toolbar">
          <span className="tr-quick-label">{t('أقسام المصروفات:', 'Expense categories:')}</span>
          <button
            type="button"
            className="tr-cat-add-btn"
            onClick={() => setAddingCategoryInCard((v) => !v)}
          >
            <FolderPlus size={14} />
            <span>{t('إضافة قسم جديد', 'Add category')}</span>
          </button>
        </div>

        {addingCategoryInCard && (
          <form
            className="tr-cat-add-row"
            onSubmit={(e) => {
              e.preventDefault();
              handleAddCustomCategory(newCategoryDraft, false);
            }}
          >
            <input
              type="text"
              value={newCategoryDraft}
              onChange={(e) => setNewCategoryDraft(e.target.value)}
              placeholder={t('اسم القسم الجديد (مثال: مصروف الوالدة، جمعية العائلة...)', 'New category name...')}
              autoFocus
            />
            <button type="submit" className="aw-primary">
              <Check size={14} />
              <span>{t('إضافة', 'Add')}</span>
            </button>
            <button
              type="button"
              className="aw-secondary"
              onClick={() => {
                setAddingCategoryInCard(false);
                setNewCategoryDraft('');
              }}
              aria-label={t('إغلاق', 'Close')}
            >
              <X size={14} />
            </button>
          </form>
        )}

        {categoryTotals.length > 0 && (
          <div className="tr-cat-summary-grid">
            {categoryTotals.map((cat) => (
              <div
                key={cat.id}
                className={'tr-cat-summary-card' + (categoryFilter === cat.id ? ' is-active' : '')}
              >
                <button
                  type="button"
                  className="tr-cat-summary-main"
                  onClick={() => setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))}
                >
                  <span>{rtl ? cat.ar : cat.en}</span>
                  <strong>{formatNum(cat.total)} EGP</strong>
                </button>
                {cat.isCustom && (
                  <button
                    type="button"
                    className="tr-cat-del-btn"
                    title={t('حذف هذا القسم المخصص', 'Delete custom category')}
                    aria-label={t('حذف القسم', 'Delete category')}
                    onClick={() => handleDeleteCustomCategory(cat.id)}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </article>

      {/* Quick suggestions */}
      <div className="tr-quick-chips" aria-label={t('إضافة سريعة', 'Quick add')}>
        <span className="tr-quick-label">{t('إضافة سريعة:', 'Quick add:')}</span>
        {QUICK_SUGGESTIONS.map((item) => (
          <button
            key={item.ar}
            type="button"
            className="tr-quick-chip"
            onClick={() => openAddModal(item.ar, item.category)}
          >
            + {item.ar}
          </button>
        ))}
      </div>

      {/* =====================================================================
          TABLE 1: 12-Month Forecast Table (matching Salary & Planning "تفاصيل الميزانية")
         ===================================================================== */}
      <section className="sp-budget-section" aria-label={t('جدول المتوقع والفعلي كل شهر — تحويل مصر', 'Egypt transfer 12-month forecast table')}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{t('التسويات والتاريخ (12 شهراً)', 'SETTLEMENTS & 12-MONTH TIMELINE')}</span>
            <h2>{t('تفاصيل ميزانية تحويل مصر كل شهر', 'Monthly Egypt Budget Details')}</h2>
            <span className="sp-budget-brand">{formatMonthLabel(month)} → {projectionMonths[projectionMonths.length - 1]}</span>
          </div>
          <div className="sp-budget-tools">
            {categoryFilter !== 'all' && (
              <button type="button" className="tr-clear-filter-btn" onClick={() => setCategoryFilter('all')}>
                {t('عرض الكل', 'Show all')}
              </button>
            )}
            <span className="sp-budget-currency">{t('بالجنيه المصري (EGP)', 'In Egyptian Pounds (EGP)')}</span>
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={() => void exportForecastPdf()}>
                <FileText size={14} />
                <span>PDF</span>
              </button>
              <button type="button" className="sp-export-btn" onClick={() => void exportForecastExcel()}>
                <Download size={14} />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

        <div className="tr-month-range-filters" style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',margin:'8px 0'}} aria-label={t('تصفية نطاق الشهور', 'Filter month range')}>
          <label style={{display:'flex',alignItems:'center',gap:5,fontSize:12}}>{t('من', 'From')} <input type="month" style={{width:132,padding:'5px 7px',fontSize:12}} value={tableStartMonth} onChange={e => setTableStartMonth(e.target.value)} /></label>
          <label style={{display:'flex',alignItems:'center',gap:5,fontSize:12}}>{t('إلى', 'To')} <input type="month" style={{width:132,padding:'5px 7px',fontSize:12}} value={tableEndMonth} onChange={e => setTableEndMonth(e.target.value)} /></label>
        </div>
        {forecastItems.length === 0 ? (
          <div className="tr-empty-state">
            <h3>{t('لا توجد بنود صرف مسجلة في جدول تحويل مصر', 'No Egypt transfer items recorded yet')}</h3>
            <p>
              {t(
                'أضف التزاماتك الشهرية المتكررة في مصر (الأهل، الفواتير، الأقساط...) لتظهر تلقائياً في كل الأشهر القادمة مثل جدول الراتب.',
                'Add recurring monthly commitments in Egypt so they appear automatically across all upcoming months just like the Salary Plan.',
              )}
            </p>
            <div className="tr-empty-actions">
              <button type="button" className="aw-primary" onClick={() => openAddModal()}>
                <CirclePlus size={16} />
                <span>{t('إضافة أول التزام متكرر', 'Add first recurring item')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="sp-table-frame">
            <div className="sp-table-wrap">
              <table className="sp-table tr-egypt-table">
                <thead>
                  <tr>
                    <th className="sp-col-item">{t('البند', 'Item')}</th>
                    {projectionMonths.map((m) => (
                      <th key={m}>{m}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {/* Monthly Transfer Income Row */}
                  <tr className="sp-row-income-total">
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{t('مبلغ التحويل الشهري', 'Monthly transfer')}</span>
                        <span className="sp-row-badge is-plus" aria-hidden="true">+</span>
                      </span>
                    </th>
                    {forecastMonthTotals.map((col) => (
                      <td key={col.month} dir="ltr">
                        {formatNum(col.transferEgp)}
                      </td>
                    ))}
                  </tr>

                  {/* Recurring & One-Time Expense Rows */}
                  {forecastItems.map((item) => {
                    const rec = getItemRecurrence(item);
                    const recLabel = getRecurrenceBadge(rec);
                    return (
                      <tr key={item.id} className="sp-row-expense-item">
                        <th className="sp-col-item">
                          <div className="tr-forecast-item-head">
                            <span className="tr-forecast-item-title">{item.title}</span>
                            <div className="tr-forecast-item-meta">
                              {recLabel && (
                                <span className="tr-recurrence-pill">
                                  <Repeat size={10} />
                                  {recLabel}
                                </span>
                              )}
                              <span className="tr-item-mini-actions">
                                <button
                                  type="button"
                                  className="tr-mini-icon-btn"
                                  onClick={() => openEditModal(item)}
                                  aria-label={t('تعديل البند', 'Edit item')}
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="tr-mini-icon-btn is-danger"
                                  onClick={() => deleteItem(item.id)}
                                  aria-label={t('حذف البند', 'Delete item')}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </span>
                            </div>
                          </div>
                        </th>
                        {projectionMonths.map((m) => {
                          const resolved = resolveEgyptItemForMonth(item, m);
                          if (!resolved) {
                            return (
                              <td key={m} className="is-expense">
                                —
                              </td>
                            );
                          }
                          const val = resolved.actualEgp > 0 ? resolved.actualEgp : resolved.plannedEgp;
                          return (
                            <td key={m} className="sp-tap-cell is-expense">
                              <button
                                type="button"
                                className={'sp-cell-tap-btn' + (resolved.isPaid ? ' is-paid' : resolved.isPartial ? ' is-partial' : '')}
                                aria-pressed={resolved.isPaid}
                                title={
                                  resolved.isPaid
                                    ? t('مدفوع فعلياً — اضغط لإعادته كمتوقع', 'Paid — tap to revert to planned')
                                    : resolved.isPartial
                                      ? t('مدفوع جزئياً — اضغط لإضافة دفعة أو إكمال السداد', 'Partial — tap to add payment or complete')
                                      : t('متوقع — اضغط لتحديده كمدفوع فعلياً', 'Planned — tap to mark as paid')
                                }
                                onClick={() => toggleItemMonthStatus(item.id, m)}
                              >
                                <span className="sp-cell-val" dir="ltr">
                                  −{formatNum(val)}
                                </span>
                                <span className="sp-cell-state">
                                  {resolved.isPaid ? t('مدفوع ✓', 'Paid ✓') : resolved.isPartial ? t('مدفوع', 'Paid') : t('متوقع', 'Planned')}
                                </span>
                                {resolved.isPartial && (
                                  <span className="sp-cell-rem">
                                    {t(`متبقي ${formatNum(resolved.remainingEgp)} ج.م`, `Remaining ${formatNum(resolved.remainingEgp)} EGP`)}
                                  </span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}

                  {/* Total Monthly Expenses Row */}
                  <tr className="sp-row-expense-total">
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{t('إجمالي المصروفات', 'Total expenses')}</span>
                        <span className="sp-row-badge is-minus" aria-hidden="true">−</span>
                      </span>
                    </th>
                    {forecastMonthTotals.map((col) => (
                      <td key={col.month} className="is-expense" dir="ltr">
                        −{formatNum(col.expenseEgp)}
                      </td>
                    ))}
                  </tr>

                  {/* Net Remaining Row */}
                  <tr className="sp-row-net-total">
                    <th className="sp-col-item">
                      <span className="sp-item-label">
                        <span>{t('صافي المتبقي في مصر', 'Net remaining')}</span>
                      </span>
                    </th>
                    {forecastMonthTotals.map((col) => (
                      <td key={col.month} className={col.netEgp < 0 ? 'is-negative' : ''} dir="ltr">
                        {col.netEgp < 0 ? `−${formatNum(Math.abs(col.netEgp))}` : formatNum(col.netEgp)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
        <p className="sp-budget-note">
          {t(
            'البنود الشهرية المتكررة تظهر تلقائياً في كل الأشهر القادمة. اضغط ضغطة واحدة على أي خلية لتأكيد الدفع الفعلي أو إعادتها لمتوقع.',
            'Recurring monthly items appear automatically across upcoming months. Tap any amount cell once to toggle Paid vs Planned.',
          )}
        </p>
      </section>

      {/* =====================================================================
          TABLE 2: Planned vs. Actual Variance Report (matching Salary & Planning)
         ===================================================================== */}
      <section className="sp-budget-section sp-variance-section" aria-label={t('تقرير المخطط مقابل الفعلي — تحويل مصر', 'Planned vs Actual Variance Report')}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{t('تحليل الأداء والفروقات', 'BUDGET VARIANCE')}</span>
            <h2>{t('المخطط مقابل الفعلي', 'Planned vs. Actual')}</h2>
            <span className="sp-budget-brand">{formatMonthLabel(month)} · {month}</span>
          </div>
          <div className="sp-budget-tools">
            <span className="sp-budget-currency">EGP</span>
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={() => void exportVariancePdf()}>
                <FileText size={14} />
                <span>PDF</span>
              </button>
              <button type="button" className="sp-export-btn" onClick={() => void exportVarianceExcel()}>
                <Download size={14} />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4 Variance Summary Cards matching Salary Table */}
        <div className="sp-variance-summary">
          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{t('مبلغ التحويل (الفعلي / المتوقع)', 'Transfer (Actual / Planned)')}</span>
            <strong className="sp-variance-metric-val">
              {formatNum(kpis.actualTransferEgp || kpis.budgetEgp)}
              <small> / {formatNum(kpis.plannedTransferEgp)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (kpis.transferVarianceEgp >= 0 ? 'is-good' : 'is-bad')}>
              {t('الفرق: ', 'Diff: ')}{formatSignedEgp(kpis.transferVarianceEgp)} EGP
            </span>
          </article>

          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{t('البنود المخططة', 'Planned items')}</span>
            <strong className="sp-variance-metric-val">
              {formatNum(kpis.paidEgp)}
              <small> / {formatNum(kpis.plannedExpensesEgp)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (kpis.expenseVarianceEgp >= 0 ? 'is-good' : 'is-bad')}>
              {t('وفر/متبقي: ', 'Saved/Left: ')}{formatSignedEgp(kpis.expenseVarianceEgp)} EGP
            </span>
          </article>

          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{t('فرق البنود المدفوعة', 'Paid items variance')}</span>
            <strong className="sp-variance-metric-val">
              {formatNum(kpis.paidEgp)}
            </strong>
            <span className={'sp-variance-metric-diff ' + (kpis.realizedExpenseVarianceEgp >= 0 ? 'is-good' : 'is-bad')}>
              {t('الفرق عن المتوقع: ', 'Diff vs plan: ')}{formatSignedEgp(kpis.realizedExpenseVarianceEgp)} EGP
            </span>
          </article>

          <article className="sp-variance-metric">
            <span className="sp-variance-metric-label">{t('صافي المتبقي في مصر', 'Net remaining')}</span>
            <strong className={'sp-variance-metric-val' + (kpis.remainingEgp < 0 ? ' is-negative' : '')}>
              {formatNum(kpis.remainingEgp)}
              <small> / {formatNum(kpis.plannedRemainingEgp)}</small>
            </strong>
            <span className={'sp-variance-metric-diff ' + (kpis.netVarianceEgp >= 0 ? 'is-good' : 'is-bad')}>
              {t('الفرق: ', 'Diff: ')}{formatSignedEgp(kpis.netVarianceEgp)} EGP
            </span>
          </article>
        </div>

        {/* Variance Filter Pills */}
        <div className="sp-variance-filters" role="tablist" aria-label={t('تصفية بنود التقرير', 'Filter variance report')}>
          {([
            ['all', t('الكل', 'All')],
            ['paid', t('المدفوع', 'Paid')],
            ['planned', t('المتوقع', 'Planned')],
            ['variance', t('الفروقات فقط', 'Variances')],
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
            <table className="sp-table sp-variance-table tr-egypt-table">
              <thead>
                <tr>
                  <th className="sp-col-item">{t('البند', 'Item')}</th>
                  <th>{t('المتوقع', 'Planned')}</th>
                  <th>{t('الفعلي', 'Actual')}</th>
                  <th>{t('الفرق', 'Diff')}</th>
                  <th className="sp-col-status">{t('الحالة', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {/* Transfer row */}
                <tr className="sp-row-income-total">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{t('مبلغ التحويل الشهري', 'Monthly transfer')}</span>
                      <span className="sp-row-badge is-plus" aria-hidden="true">+</span>
                    </span>
                  </th>
                  <td dir="ltr">{formatNum(kpis.plannedTransferEgp)}</td>
                  <td dir="ltr">{formatNum(kpis.actualTransferEgp || kpis.budgetEgp)}</td>
                  <td className={kpis.transferVarianceEgp > 0 ? 'is-positive' : kpis.transferVarianceEgp < 0 ? 'is-negative' : ''} dir="ltr">
                    {formatSignedEgp(kpis.transferVarianceEgp)}
                  </td>
                  <td className="sp-col-status">
                    <span className={'sp-variance-pill ' + (detectedFromSalary.usingActual || !isUsingSalaryAutoBudget ? 'is-good' : 'is-muted')}>
                      {detectedFromSalary.usingActual || !isUsingSalaryAutoBudget ? t('فعلي', 'Actual') : t('متوقع', 'Expected')}
                    </span>
                  </td>
                </tr>

                {varianceRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="sp-variance-empty">
                      {t('لا توجد بنود مطابقة للتصفية الحالية في هذا الشهر.', 'No items match the current filter for this month.')}
                    </td>
                  </tr>
                ) : (
                  varianceRows.map((row) => {
                    const statusMeta = getVarianceStatusMeta(row);
                    const isEditingThis = editingVarianceId === row.item.id;
                    const diffTone = !row.isPaid
                      ? ''
                      : row.varianceEgp > 0
                        ? 'is-positive'
                        : row.varianceEgp < 0
                          ? 'is-negative'
                          : '';
                    const recLabel = getRecurrenceBadge(row.recurrence);
                    return (
                      <tr key={row.item.id} className="sp-row-expense-item">
                        <th className="sp-col-item">
                          <div className="tr-forecast-item-head">
                            <span className="tr-forecast-item-title">{row.item.title}</span>
                            <span className="tr-forecast-item-sub">
                              {[getCategoryLabel(row.item.category), row.item.recipient].filter(Boolean).join(' · ')}
                            </span>
                            <div className="tr-forecast-item-meta">
                              {recLabel && (
                                <span className="tr-recurrence-pill">
                                  <Repeat size={10} />
                                  {recLabel}
                                </span>
                              )}
                              <span className="tr-item-mini-actions">
                                <button
                                  type="button"
                                  className="tr-mini-icon-btn"
                                  onClick={() => openEditModal(row.item)}
                                  aria-label={t('تعديل البند', 'Edit item')}
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="tr-mini-icon-btn is-danger"
                                  onClick={() => deleteItem(row.item.id)}
                                  aria-label={t('حذف البند', 'Delete item')}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </span>
                            </div>
                          </div>
                        </th>
                        <td className="is-expense" dir="ltr">
                          −{formatNum(row.plannedEgp)}
                        </td>
                        <td className="is-expense">
                          {isEditingThis ? (
                            <div className="sp-variance-inline-edit">
                              <input
                                type="text"
                                inputMode="decimal"
                                autoFocus
                                value={varianceActualDraft}
                                onChange={(e) => setVarianceActualDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveVarianceActual(row.item.id, month, varianceActualDraft);
                                  } else if (e.key === 'Escape') {
                                    setEditingVarianceId(null);
                                    setVarianceActualDraft('');
                                  }
                                }}
                                aria-label={t('المبلغ الفعلي بالجنيه', 'Actual amount (EGP)')}
                              />
                              <button
                                type="button"
                                className="sp-inline-act is-save"
                                aria-label={t('حفظ', 'Save')}
                                onClick={() => saveVarianceActual(row.item.id, month, varianceActualDraft)}
                              >
                                <Check size={12} />
                              </button>
                              <button
                                type="button"
                                className="sp-inline-act"
                                aria-label={t('إلغاء', 'Cancel')}
                                onClick={() => {
                                  setEditingVarianceId(null);
                                  setVarianceActualDraft('');
                                }}
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ) : (
                            <div className="sp-variance-tap-wrap">
                              <button
                                type="button"
                                className={'sp-cell-tap-btn sp-cell-tap-compact' + (row.isPaid ? ' is-paid' : row.isPartial ? ' is-partial' : '')}
                                aria-pressed={row.isPaid}
                                onClick={() => toggleItemMonthStatus(row.item.id, month)}
                              >
                                <span className="sp-cell-val" dir="ltr">
                                  {row.actualEgp > 0 ? `−${formatNum(row.actualEgp)}` : '0'}
                                </span>
                                <span className="sp-cell-state">
                                  {row.isPaid ? t('مدفوع ✓', 'Paid ✓') : row.isPartial ? t('مدفوع', 'Paid') : t('متوقع', 'Planned')}
                                </span>
                                {row.isPartial && (
                                  <span className="sp-cell-rem">
                                    {t(`متبقي ${formatNum(row.remainingEgp)} ج.م`, `Remaining ${formatNum(row.remainingEgp)} EGP`)}
                                  </span>
                                )}
                              </button>
                              <button
                                type="button"
                                className="sp-variance-edit-btn"
                                title={t('تعديل المبلغ الفعلي', 'Edit actual amount')}
                                aria-label={t('تعديل المبلغ الفعلي', 'Edit actual amount')}
                                onClick={() => {
                                  setEditingVarianceId(row.item.id);
                                  setVarianceActualDraft(String(row.actualEgp > 0 ? row.actualEgp : row.plannedEgp));
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className={diffTone} dir="ltr">
                          {formatSignedEgp(row.varianceEgp)}
                        </td>
                        <td className="sp-col-status">
                          <span className={'sp-variance-pill ' + statusMeta.tone}>{statusMeta.label}</span>
                        </td>
                      </tr>
                    );
                  })
                )}

                {/* Total Expenses Row */}
                <tr className="sp-row-expense-total">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{t('إجمالي المصروفات', 'Total expenses')}</span>
                      <span className="sp-row-badge is-minus" aria-hidden="true">−</span>
                    </span>
                  </th>
                  <td className="is-expense" dir="ltr">−{formatNum(kpis.plannedExpensesEgp)}</td>
                  <td className="is-expense" dir="ltr">−{formatNum(kpis.paidEgp)}</td>
                  <td className={kpis.expenseVarianceEgp >= 0 ? 'is-positive' : 'is-negative'} dir="ltr">
                    {formatSignedEgp(kpis.expenseVarianceEgp)}
                  </td>
                  <td className="sp-col-status">
                    <span className="sp-variance-pill is-muted">{kpis.paidPct}%</span>
                  </td>
                </tr>

                {/* Net Remaining Row */}
                <tr className="sp-row-net-total">
                  <th className="sp-col-item">
                    <span className="sp-item-label">
                      <span>{t('صافي المتبقي في مصر', 'Net remaining')}</span>
                    </span>
                  </th>
                  <td dir="ltr">{formatNum(kpis.plannedRemainingEgp)}</td>
                  <td className={kpis.remainingEgp < 0 ? 'is-negative' : ''} dir="ltr">
                    {formatNum(kpis.remainingEgp)}
                  </td>
                  <td className={kpis.netVarianceEgp >= 0 ? 'is-positive' : 'is-negative'} dir="ltr">
                    {formatSignedEgp(kpis.netVarianceEgp)}
                  </td>
                  <td className="sp-col-status">
                    <span className={'sp-variance-pill ' + (kpis.remainingEgp >= 0 ? 'is-good' : 'is-bad')}>
                      {kpis.remainingEgp >= 0 ? t('فائض', 'Surplus') : t('عجز', 'Deficit')}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <p className="sp-budget-note">
          {t(
            'اضغط على خلية الفعلي لتأكيد السداد، أو اضغط أيقونة القلم بجانبها لإدخال المبلغ الفعلي المدفوع وحساب الفرق تلقائياً.',
            'Tap the Actual cell to mark paid, or tap the pencil icon beside it to enter the exact paid amount and calculate the variance.',
          )}
        </p>
      </section>

      {/* Edit Monthly Transfer Budget Modal */}
      {editingBudget && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingBudget(false);
          }}
        >
          <form className="aw-modal" onSubmit={saveBudget} noValidate dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{t('ميزانية التحويل', 'TRANSFER BUDGET')}</span>
                <h2>{t('مبلغ تحويل مصر · ', 'Egypt transfer · ')}{formatMonthLabel(month)}</h2>
              </div>
              <button type="button" onClick={() => setEditingBudget(false)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            {detectedFromSalary.candidates.length > 0 && (
              <div className="tr-salary-link-box">
                <span className="tr-salary-link-title">
                  {t('اختر البند المسحوب من جدول الراتب لهذا الشهر (اختياري):', 'Select linked Salary Plan row(s) for this month (optional):')}
                </span>
                <div className="tr-salary-link-list">
                  {detectedFromSalary.candidates.map((cand) => {
                    const checked = linkedIdsDraft.includes(cand.id);
                    return (
                      <label key={cand.id} className={'tr-salary-link-option' + (checked ? ' is-checked' : '')}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLinkedSalaryCandidate(cand.id)}
                        />
                        <span className="tr-salary-link-name">
                          {cand.title}{' '}
                          <small>
                            ({cand.usingActual ? t('فعلي', 'Actual') : t('متوقع', 'Expected')})
                          </small>
                        </span>
                        <strong dir="ltr">{formatNum(cand.amountKwd, 3)} KWD</strong>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="aw-form-grid">
              <label>
                {t('المبلغ المحوّل بالدينار الكويتي (KWD)', 'Transfer amount (KWD)')}
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetKwdDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBudgetKwdDraft(val);
                    const k = parseFlexibleNumber(val);
                    const fx = parseFlexibleNumber(budgetFxDraft) || liveEgpPerKwd;
                    if (k > 0 && fx > 0) setBudgetEgpDraft(String(Math.round(k * fx)));
                  }}
                  placeholder="350"
                />
              </label>
              <label>
                {t('سعر الصرف (كم جنيه لكل 1 د.ك)', 'FX rate (EGP per 1 KWD)')}
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetFxDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBudgetFxDraft(val);
                    const fx = parseFlexibleNumber(val);
                    const k = parseFlexibleNumber(budgetKwdDraft);
                    if (k > 0 && fx > 0) setBudgetEgpDraft(String(Math.round(k * fx)));
                  }}
                  placeholder="160"
                />
              </label>
            </div>
            <label>
              {t('إجمالي المبلغ المستلم بالجنيه المصري (EGP)', 'Total received in Egypt (EGP)')}
              <input
                type="text"
                inputMode="decimal"
                value={budgetEgpDraft}
                onChange={(e) => setBudgetEgpDraft(e.target.value)}
                placeholder="56000"
              />
            </label>
            <div className="aw-form-grid">
              <label>
                {t('طريقة / مكتب التحويل (اختياري)', 'Transfer channel (optional)')}
                <input
                  value={budgetChannelDraft}
                  onChange={(e) => setBudgetChannelDraft(e.target.value)}
                  placeholder={t('مثال: المزيني / بنك وربة / إنستاباي', 'e.g. Al Muzaini / Bank wire')}
                />
              </label>
              <label>
                {t('تاريخ التحويل', 'Transfer date')}
                <input type="date" value={budgetDateDraft} onChange={(e) => setBudgetDateDraft(e.target.value)} />
              </label>
            </div>
            <footer>
              {!isUsingSalaryAutoBudget && detectedFromSalary.totalKwd > 0 && (
                <button type="button" className="aw-secondary" onClick={syncBudgetFromSalaryPlan}>
                  {t('سحب تلقائي من جدول الراتب', 'Auto-sync from Salary Plan')}
                </button>
              )}
              <button type="button" className="aw-secondary" onClick={() => setEditingBudget(false)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                <span>{t('حفظ التحويل', 'Save budget')}</span>
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* Add / Edit Recurring or One-Time Spending Item Modal */}
      {modalOpen && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form className="aw-modal" onSubmit={saveItem} noValidate dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{t('التزام / بند صرف في مصر', 'EGYPT TRANSFER COMMITMENT')}</span>
                <h2>{editingId ? t('تعديل البند', 'Edit item') : t('إضافة التزام / بند صرف', 'Add spending item')}</h2>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            <label>
              {t('اسم البند / الالتزام', 'Item title')}
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder={t('مثال: مصروف الأهل، فاتورة كهرباء، قسط شقة...', 'e.g. Family allowance, electricity, installment...')}
                autoFocus
              />
            </label>
            <div className="aw-form-grid">
              <label>
                {t('المبلغ المتوقع', 'Expected amount')}
                <input
                  type="text"
                  inputMode="decimal"
                  value={draftAmount}
                  onChange={(e) => setDraftAmount(e.target.value)}
                  placeholder="0"
                />
              </label>
              <label>
                {t('عملة الإدخال', 'Input currency')}
                <select
                  value={draftInputCurrency}
                  onChange={(e) => setDraftInputCurrency(e.target.value as 'EGP' | 'KWD')}
                >
                  <option value="EGP">{t('جنيه مصري (EGP)', 'Egyptian Pound (EGP)')}</option>
                  <option value="KWD">{t('دينار كويتي (KWD) — يُحوّل تلقائياً', 'Kuwaiti Dinar (KWD) — auto-converted')}</option>
                </select>
              </label>
            </div>

            {/* Category selector + inline "+ Add new category" */}
            <div className="tr-modal-cat-field">
              <div className="tr-modal-cat-label-row">
                <span>{t('قسم المصروفات (التصنيف)', 'Expense category')}</span>
                <button
                  type="button"
                  className="tr-cat-add-btn"
                  onClick={() => setAddingCategoryInModal((v) => !v)}
                >
                  <FolderPlus size={13} />
                  <span>{t('قسم جديد', 'New category')}</span>
                </button>
              </div>
              <select value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)}>
                {allCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {rtl ? cat.ar : cat.en}
                  </option>
                ))}
              </select>
              {addingCategoryInModal && (
                <div className="tr-cat-add-row">
                  <input
                    type="text"
                    value={modalCategoryDraft}
                    onChange={(e) => setModalCategoryDraft(e.target.value)}
                    placeholder={t('اكتب اسم القسم الجديد...', 'Enter new category name...')}
                  />
                  <button
                    type="button"
                    className="aw-primary"
                    onClick={() => handleAddCustomCategory(modalCategoryDraft, true)}
                  >
                    <Check size={14} />
                    <span>{t('إضافة', 'Add')}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Recurrence controls matching Salary Plan */}
            <div className="aw-form-grid">
              <label>
                {t('التكرار', 'Recurrence')}
                <select
                  value={draftRecurrence}
                  onChange={(e) => setDraftRecurrence(e.target.value as EgyptTransferRecurrence)}
                >
                  <option value="monthly">{t('متكرر شهرياً (كل شهر)', 'Monthly (recurring)')}</option>
                  <option value="yearly">{t('متكرر سنوياً', 'Yearly (recurring)')}</option>
                  <option value="once">{t('مرة واحدة (هذا الشهر فقط)', 'Once (this month only)')}</option>
                </select>
              </label>
              <label>
                {t('المستفيد (اختياري)', 'Recipient (optional)')}
                <input
                  value={draftRecipient}
                  onChange={(e) => setDraftRecipient(e.target.value)}
                  placeholder={t('مثال: الوالدة / الزوجة / البنك', 'e.g. Parents / Bank')}
                />
              </label>
            </div>

            {draftRecurrence !== 'once' ? (
              <div className="aw-form-grid">
                <label>
                  {t('شهر بداية الدورة', 'Budget cycle start month')}
                  <input
                    type="month"
                    value={draftStartMonth}
                    onChange={(e) => setDraftStartMonth(e.target.value)}
                  />
                </label>
                <label>
                  {t('شهر النهاية (اختياري)', 'End month (optional)')}
                  <input
                    type="month"
                    value={draftEndMonth}
                    onChange={(e) => setDraftEndMonth(e.target.value)}
                  />
                </label>
              </div>
            ) : (
              <div className="aw-form-grid">
                <label>
                  {t('تاريخ المصروف', 'Expense date')}
                  <input
                    type="date"
                    value={draftDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setDraftDate(nextDate);
                      const nextCycle = egyptCycleMonthForDate(nextDate);
                      if (nextCycle) setDraftBudgetMonth(nextCycle);
                    }}
                  />
                </label>
                <label>
                  {t('يتبع ميزانية شهر', 'Budget cycle month')}
                  <input
                    type="month"
                    value={draftBudgetMonth}
                    onChange={(e) => setDraftBudgetMonth(e.target.value)}
                  />
                </label>
              </div>
            )}

            <div className="aw-form-grid">
              <label>
                {t(`حالة الصرف لشهر ${formatMonthLabel(month)}`, `Status for ${formatMonthLabel(month)}`)}
                <select
                  value={draftStatus}
                  onChange={(e) => setDraftStatus(e.target.value as 'paid' | 'planned')}
                >
                  <option value="planned">{t('متوقع (لم يُصرف بعد)', 'Planned (unpaid)')}</option>
                  <option value="paid">{t('مدفوع فعلياً', 'Paid')}</option>
                </select>
              </label>
              {draftStatus === 'paid' && (
                <label>
                  {t('المبلغ الفعلي لهذا الشهر (اختياري)', 'Actual paid this month (optional)')}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draftActualAmount}
                    onChange={(e) => setDraftActualAmount(e.target.value)}
                    placeholder={draftAmount || '0'}
                  />
                </label>
              )}
            </div>

            <label>
              {t('ملاحظات (اختياري)', 'Notes (optional)')}
              <input
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder={t('تفاصيل إضافية...', 'Additional notes...')}
              />
            </label>
            <footer>
              <button type="button" className="aw-secondary" onClick={() => setModalOpen(false)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                <span>{editingId ? t('حفظ التعديل', 'Save changes') : t('إضافة البند', 'Add item')}</span>
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* Payment Source Modal ("مدفوع منين؟") for Egypt Expenses */}
      {paymentTarget && (() => {
        const selectedAcc = paymentTarget.accountId
          ? bankAccounts.find((acc) => acc.id === paymentTarget.accountId)
          : undefined;
        const needsCrossCurrency = Boolean(selectedAcc && selectedAcc.currency.toUpperCase() !== 'EGP');
        const qnbAccount = bankAccounts.find((account) =>
          /\bqnb\b/i.test(`${account.title || ''} ${account.bankName || ''}`),
        );
        // Egypt Expenses are paid from QNB whenever that account is configured.
        const sortedAccounts = qnbAccount ? [qnbAccount] : [...bankAccounts].sort((a, b) => {
          const aEg = isEgyptBankAccount(a) ? 0 : 1;
          const bEg = isEgyptBankAccount(b) ? 0 : 1;
          return aEg - bEg;
        });
        return (
          <div
            className="aw-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPaymentTarget(null);
            }}
          >
            <form className="aw-modal" onSubmit={confirmEgyptPayment} noValidate dir={rtl ? 'rtl' : 'ltr'}>
              <header>
                <div>
                  <span className="aw-eyebrow">{t('تأكيد سداد مصروف في مصر', 'CONFIRM EGYPT PAYMENT')}</span>
                  <h2>{t('مدفوع منين؟', 'Paid from which account?')} — {paymentTarget.item.title}</h2>
                </div>
                <button type="button" onClick={() => setPaymentTarget(null)} aria-label={t('إغلاق', 'Close')}>
                  <X size={20} />
                </button>
              </header>

              <label>
                {t('حساب الخصم (QNB)', 'Debit account (QNB)')}
                <select
                  value={paymentTarget.accountId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextAcc = bankAccounts.find((acc) => acc.id === nextId);
                    const amtEgp = parseFlexibleNumber(paymentTarget.amountEgp);
                    const autoConverted =
                      nextAcc && nextAcc.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0 && amtEgp > 0
                        ? (amtEgp * egpToKwd).toFixed(3)
                        : '';
                    setPaymentTarget({
                      ...paymentTarget,
                      accountId: nextId,
                      convertedDebitAmount: autoConverted,
                    });
                  }}
                >
                  {sortedAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.title} · {acc.currency} ({acc.kind === 'cash' ? t('كاش', 'Cash') : t('بنك', 'Bank')})
                      {isEgyptBankAccount(acc) ? (rtl ? ' (مصر)' : ' (Egypt)') : ''}
                    </option>
                  ))}
                  {!qnbAccount && <option value="">
                    {t('بدون ربط بحساب (تحديث الجدول فقط)', 'No account link (update table only)')}
                  </option>}
                </select>
              </label>

              {(() => {
                const resolvedNow = resolveEgyptItemForMonth(paymentTarget.item, paymentTarget.targetMonth);
                const paidBefore = resolvedNow?.actualEgp || 0;
                const plannedTotal = resolvedNow?.plannedEgp || paymentTarget.item.amountEgp;
                const remBefore = Math.max(0, plannedTotal - paidBefore);
                const enteredEgp = Math.max(0, Math.round(parseFlexibleNumber(paymentTarget.amountEgp || 0)));
                const excessEgp = remBefore > 0 ? enteredEgp - remBefore : 0;
                const isOverpay = excessEgp > 0.5;
                const underpayEgp = remBefore > 0 ? remBefore - enteredEgp : 0;
                const isUnderpay = !isOverpay && enteredEgp > 0 && underpayEgp > 0.5;
                const remAfter = (paymentTarget.settlementMode ?? 'full') === 'full' || isOverpay ? 0 : Math.max(0, remBefore - enteredEgp);
                return (
                  <>
                    {!isUnderpay && (
                      <div className="tr-settlement-field">
                        <span className="tr-settlement-label">{t('حالة السداد', 'Payment status')}</span>
                        <div className="tr-settlement-toggle" role="radiogroup" aria-label={t('حالة السداد', 'Payment status')}>
                          <button
                            type="button"
                            className={'tr-settlement-btn' + ((paymentTarget.settlementMode ?? 'full') === 'full' ? ' is-active' : '')}
                            onClick={() => {
                              const nextVal = String(remBefore > 0 ? remBefore : plannedTotal);
                              const autoConv =
                                selectedAcc && selectedAcc.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0 && Number(nextVal) > 0
                                  ? (Number(nextVal) * egpToKwd).toFixed(3)
                                  : paymentTarget.convertedDebitAmount;
                              setNotice('');
                              setPaymentTarget({
                                ...paymentTarget,
                                settlementMode: 'full',
                                amountEgp: nextVal,
                                overpayConfirmed: false,
                                convertedDebitAmount: autoConv,
                              });
                            }}
                          >
                            {t('مدفوع كليًا', 'Paid in full')}
                          </button>
                          <button
                            type="button"
                            className={'tr-settlement-btn is-partial' + (paymentTarget.settlementMode === 'partial' ? ' is-active' : '')}
                            onClick={() => setPaymentTarget({ ...paymentTarget, settlementMode: 'partial' })}
                          >
                            {t('مدفوع جزئيًا', 'Partial payment')}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="aw-form-grid">
                      <label>
                        {t('المبلغ المدفوع فعلياً (ج.م)', 'Actual paid amount (EGP)')}
                        <input
                          required
                          type="text"
                          inputMode="decimal"
                          value={paymentTarget.amountEgp}
                          onChange={(e) => {
                            const val = e.target.value;
                            const amt = parseFlexibleNumber(val);
                            const nextMode: 'full' | 'partial' =
                              amt > 0 && remBefore > 0 && amt + 0.5 < remBefore
                                ? 'partial'
                                : amt > 0 && (remBefore <= 0 || amt + 0.5 >= remBefore)
                                  ? 'full'
                                  : paymentTarget.settlementMode ?? 'full';
                            const autoConv =
                              selectedAcc && selectedAcc.currency.toUpperCase() === 'KWD' && egpToKwd && egpToKwd > 0 && amt > 0
                                ? (amt * egpToKwd).toFixed(3)
                                : paymentTarget.convertedDebitAmount;
                            setNotice('');
                            setPaymentTarget({
                              ...paymentTarget,
                              amountEgp: val,
                              settlementMode: nextMode,
                              overpayConfirmed: false,
                              convertedDebitAmount: autoConv,
                            });
                          }}
                        />
                      </label>
                      <label>
                        {t('تاريخ السداد الفعلي', 'Actual payment date')}
                        <input
                          required
                          type="date"
                          value={paymentTarget.paidDate}
                          onChange={(e) => setPaymentTarget({ ...paymentTarget, paidDate: e.target.value })}
                        />
                      </label>
                    </div>

                    {isUnderpay && (
                      <div className="tr-underpay-box" role="group" aria-label={t('تحديد مصير الباقي', 'Handle remaining balance')}>
                        <p className="tr-underpay-title">
                          {t(
                            `المبلغ أقل من المتوقع (الفرق ${formatNum(underpayEgp)} ج.م) — هل هندفع الباقي لاحقاً؟`,
                            `Amount is less than expected (${formatNum(underpayEgp)} EGP short) — will you pay the remaining later?`,
                          )}
                        </p>
                        <div className="tr-underpay-actions">
                          <button
                            type="button"
                            className={'tr-underpay-btn is-keep' + (paymentTarget.settlementMode === 'partial' ? ' is-active' : '')}
                            onClick={() => {
                              setNotice('');
                              setPaymentTarget({ ...paymentTarget, settlementMode: 'partial' });
                            }}
                          >
                            {t(`نعم، هندفع الباقي (متبقي ${formatNum(underpayEgp)} ج.م)`, `Yes, keep ${formatNum(underpayEgp)} EGP remaining`)}
                          </button>
                          <button
                            type="button"
                            className={'tr-underpay-btn is-close' + ((paymentTarget.settlementMode ?? 'full') === 'full' ? ' is-active' : '')}
                            onClick={() => {
                              setNotice('');
                              setPaymentTarget({ ...paymentTarget, settlementMode: 'full', overpayConfirmed: false });
                            }}
                          >
                            {t('لا، خلاص مش هندفع الباقي — اعتماد المدفوع بالكامل', 'No, will not pay remaining — settle paid in full')}
                          </button>
                        </div>
                      </div>
                    )}

                    {(paidBefore > 0 || paymentTarget.settlementMode === 'partial' || isUnderpay) && (
                      <div className="tr-settlement-preview">
                        <span>{t(`المدفوع سابقاً: ${formatNum(paidBefore)} ج.م`, `Paid so far: ${formatNum(paidBefore)} EGP`)}</span>
                        <span>{t(`المتبقي بعد الدفعة: ${formatNum(remAfter)} ج.م`, `Remaining after payment: ${formatNum(remAfter)} EGP`)}</span>
                      </div>
                    )}

                    {isOverpay && (
                      <div className="tr-overpay-warning" role="alert">
                        <p>
                          {t(
                            `تنبيه: المبلغ المدخل أكبر من المستحق بـ ${formatNum(excessEgp)} ج.م. يمكنك اعتماده وسيتم خصمه بالكامل من الحساب وإغلاق البند.`,
                            `Warning: Entered amount exceeds due balance by ${formatNum(excessEgp)} EGP. Approve below to post the full deduction and settle the item.`,
                          )}
                        </p>
                        <label className="tr-overpay-check">
                          <input
                            type="checkbox"
                            checked={Boolean(paymentTarget.overpayConfirmed)}
                            onChange={(e) => {
                              setNotice('');
                              setPaymentTarget({ ...paymentTarget, overpayConfirmed: e.target.checked });
                            }}
                          />
                          <span>{t('أعتمد تسجيل المبلغ الأكبر وتثبيت الحركة', 'I approve posting the higher amount')}</span>
                        </label>
                      </div>
                    )}

                    {needsCrossCurrency && selectedAcc && (
                      <label>
                        {t(
                          `قيمة الخصم الفعلية من الحساب بعملة (${selectedAcc.currency})`,
                          `Actual debit from account in (${selectedAcc.currency})`,
                        )}
                        <input
                          required
                          type="text"
                          inputMode="decimal"
                          value={paymentTarget.convertedDebitAmount}
                          onChange={(e) =>
                            setPaymentTarget({ ...paymentTarget, convertedDebitAmount: e.target.value })
                          }
                          placeholder="0.000"
                        />
                      </label>
                    )}

                    <p className="aw-footnote">
                      {selectedAcc
                        ? t(
                            `سيتم تثبيت حركة مدفوعات (مصروف) داخل «${selectedAcc.title}» وخصمها من رصيد الحساب فوراً.`,
                            `A payment (expense) transaction will be posted inside "${selectedAcc.title}" and deducted from its balance immediately.`,
                          )
                        : t(
                            'لم تختر حساباً؛ سيتم تحديث حالة البند في جدول مصر فقط دون قيد بنكي.',
                            'No account selected; only the Egypt table status will be updated without a bank transaction.',
                          )}
                    </p>

                    {notice && (
                      <p className="aw-notice" role="alert">
                        {notice}
                      </p>
                    )}

                    <footer>
                      {paidBefore > 0 && (
                        <button
                          type="button"
                          className="aw-secondary"
                          onClick={() => {
                            revertEgyptItemMonth(paymentTarget.item, paymentTarget.targetMonth);
                            setPaymentTarget(null);
                            setNotice(t('تم التراجع عن الدفعات السابقة وحذف قيودها من البنك/الكاش.', 'Previous payments reverted and bank/cash entries removed.'));
                          }}
                        >
                          {t('تراجع عن الدفعات السابقة', 'Undo prior payments')}
                        </button>
                      )}
                      <button type="button" className="aw-secondary" onClick={() => setPaymentTarget(null)}>
                        {t('إلغاء', 'Cancel')}
                      </button>
                      <button type="submit" className="aw-primary">
                        <Check size={16} />
                        <span>
                          {isOverpay
                            ? t('اعتماد المبلغ الأكبر وتثبيت الحركة', 'Approve excess & post payment')
                            : isUnderpay && (paymentTarget.settlementMode ?? 'full') === 'full'
                              ? t('اعتماد المدفوع بالكامل وتثبيت الحركة', 'Settle paid in full')
                              : t('تأكيد السداد وتثبيت الحركة', 'Confirm & post payment')}
                        </span>
                      </button>
                    </footer>
                  </>
                );
              })()}
            </form>
          </div>
        );
      })()}

      {partialPromptTarget && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPartialPromptTarget(null);
          }}
        >
          <div className="aw-modal" role="dialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{t('سداد جزئي قائم', 'PARTIAL PAYMENT')}</span>
                <h2>{t('هل تريد دفع الباقي؟', 'Pay the remaining balance?')} — {partialPromptTarget.item.title}</h2>
              </div>
              <button type="button" onClick={() => setPartialPromptTarget(null)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            <div className="tr-partial-summary">
              <div>
                <span>{t('المبلغ الأساسي', 'Original amount')}</span>
                <strong>{formatNum(partialPromptTarget.plannedEgp)} {t('ج.م', 'EGP')}</strong>
              </div>
              <div>
                <span>{t('المدفوع سابقاً', 'Paid so far')}</span>
                <strong>{formatNum(partialPromptTarget.paidBeforeEgp)} {t('ج.م', 'EGP')}</strong>
              </div>
              <div>
                <span>{t('متبقي', 'Remaining')}</span>
                <strong className="is-warn">{formatNum(partialPromptTarget.remainingEgp)} {t('ج.م', 'EGP')}</strong>
              </div>
            </div>
            <div className="tr-partial-actions">
              <button
                type="button"
                className="aw-primary"
                onClick={() => {
                  const target = partialPromptTarget;
                  setPartialPromptTarget(null);
                  openEgyptPaymentModal(target.item, target.targetMonth, false);
                }}
              >
                <Check size={16} />
                <span>{t('نعم، دفع الباقي', 'Yes, pay remaining')}</span>
              </button>
              <button
                type="button"
                className="aw-secondary"
                onClick={() => {
                  const target = partialPromptTarget;
                  setPartialPromptTarget(null);
                  settleEgyptRemainingInFull(target.item, target.targetMonth);
                }}
              >
                <Check size={16} />
                <span>{t('لا، خلاص مش هندفع الباقي — اعتماد المدفوع بالكامل', 'No, will not pay remaining — settle paid in full')}</span>
              </button>
              <button
                type="button"
                className="aw-secondary"
                onClick={() => {
                  const target = partialPromptTarget;
                  setPartialPromptTarget(null);
                  revertEgyptItemMonth(target.item, target.targetMonth);
                  const cleanOccurrences: Record<string, EgyptTransferOccurrence> = { ...(target.item.occurrences ?? {}) };
                  delete cleanOccurrences[target.targetMonth];
                  const cleanItem: EgyptTransferItem = {
                    ...target.item,
                    status: getItemRecurrence(target.item) === 'once' ? 'planned' : target.item.status,
                    occurrences: cleanOccurrences,
                  };
                  openEgyptPaymentModal(cleanItem, target.targetMonth, true);
                }}
              >
                <span>{t('لا، جعله غير مدفوع والدفع من الأول', 'No, reset as unpaid & pay from scratch')}</span>
              </button>
              <button type="button" className="aw-secondary" onClick={() => setPartialPromptTarget(null)}>
                {t('إلغاء', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
