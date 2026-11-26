import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Copy,
  Download,
  FileText,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { parseFlexibleNumber } from '../domain/money';
import { shiftYearMonth } from '../domain/finance-selectors';
import { extractEgyptTransferFromSalaryPlan, type SalaryBudgetSourceRow } from '../domain/installment-currency';
import { useCloudSync } from '../lib/cloud-sync';
import {
  buildStyledSheetsExcelBlob,
  buildStyledTablePdfBlob,
  type StyledPdfSummaryMetric,
  type StyledPdfTableRow,
} from '../lib/styled-export';

const STORAGE_KEY = 'aamaly-egypt-transfer-v1';

export type EgyptTransferCategory =
  | 'family'
  | 'installments'
  | 'bills'
  | 'education'
  | 'health'
  | 'maintenance'
  | 'savings'
  | 'other';

export interface EgyptTransferItem {
  id: string;
  month: string; // YYYY-MM
  title: string;
  recipient: string;
  category: EgyptTransferCategory;
  amountEgp: number;
  amountKwd?: number;
  date: string;
  status: 'paid' | 'planned';
  notes?: string;
  updatedAt?: string;
}

export interface EgyptTransferMonthBudget {
  budgetKwd: number;
  budgetEgp: number;
  fxRateEgpPerKwd: number; // e.g., 160 EGP per 1 KWD
  transferDate?: string;
  transferChannel?: string;
  notes?: string;
  manualOverride?: boolean;
}

interface EgyptTransferStore {
  months: Record<string, EgyptTransferMonthBudget>;
  items: EgyptTransferItem[];
  linkedSalaryIds?: string[];
}

type WorkspaceLikeRecord = SalaryBudgetSourceRow;

const CATEGORIES: { id: EgyptTransferCategory; ar: string; en: string }[] = [
  { id: 'family', ar: 'مصروف الأهل والأسرة', en: 'Family support' },
  { id: 'installments', ar: 'أقساط وجمعيات مصر', en: 'Installments & savings circles' },
  { id: 'bills', ar: 'فواتير وكهرباء وإنترنت', en: 'Bills & utilities' },
  { id: 'education', ar: 'تعليم ومدارس', en: 'Education' },
  { id: 'health', ar: 'صحة وعلاج', en: 'Health & medical' },
  { id: 'maintenance', ar: 'صيانة وشقة مصر', en: 'Property & maintenance' },
  { id: 'savings', ar: 'ادخار واستثمار في مصر', en: 'Savings & investment' },
  { id: 'other', ar: 'بنود أخرى', en: 'Other' },
];

const QUICK_SUGGESTIONS = [
  { ar: 'مصروف الأهل الشهري', category: 'family' as const },
  { ar: 'كهرباء ومياه وغاز', category: 'bills' as const },
  { ar: 'إنترنت وهواتف', category: 'bills' as const },
  { ar: 'قسط شقة / جمعية', category: 'installments' as const },
  { ar: 'علاج وأدوية', category: 'health' as const },
  { ar: 'صيانة ومصاريف شقة', category: 'maintenance' as const },
];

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
      items: Array.isArray(parsed.items) ? parsed.items : [],
      linkedSalaryIds: Array.isArray(parsed.linkedSalaryIds)
        ? parsed.linkedSalaryIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : undefined,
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

const formatShortFxDate = (raw: string | undefined, rtl: boolean): string => {
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat(rtl ? 'ar-KW' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(parsed);
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
};

export function EgyptTransferTracker({
  language,
  egpToKwd,
  fxUpdatedAt,
  salaryDay = 25,
  workspaceRecords,
}: {
  language: 'ar' | 'en';
  egpToKwd: number | null;
  fxUpdatedAt?: string;
  salaryDay?: number;
  workspaceRecords: Record<string, WorkspaceLikeRecord[]>;
}) {
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => (rtl ? ar : en);
  const { syncNow } = useCloudSync();

  const [month, setMonth] = useState<string>(() => currentYearMonth());
  const [store, setStore] = useState<EgyptTransferStore>(() => readStore());
  const [categoryFilter, setCategoryFilter] = useState<EgyptTransferCategory | 'all'>('all');
  const [notice, setNotice] = useState<string>('');
  const [editingBudget, setEditingBudget] = useState(false);

  // Modal state for adding/editing an allocation item
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftRecipient, setDraftRecipient] = useState('');
  const [draftCategory, setDraftCategory] = useState<EgyptTransferCategory>('family');
  const [draftAmount, setDraftAmount] = useState('');
  const [draftInputCurrency, setDraftInputCurrency] = useState<'EGP' | 'KWD'>('EGP');
  const [draftDate, setDraftDate] = useState(todayIso());
  const [draftStatus, setDraftStatus] = useState<'paid' | 'planned'>('planned');
  const [draftNotes, setDraftNotes] = useState('');

  // Listen to cloud sync updates
  useEffect(() => {
    const refresh = () => setStore(readStore());
    window.addEventListener('aamaly-cloud-data-updated', refresh);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refresh);
  }, []);

  const persistStore = (updater: (prev: EgyptTransferStore) => EgyptTransferStore) => {
    setStore((prev) => {
      const next = updater(prev);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        syncNow();
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  };

  // Default FX rate: EGP per 1 KWD
  const liveEgpPerKwd = useMemo(() => {
    if (egpToKwd && egpToKwd > 0) return Math.round((1 / egpToKwd) * 100) / 100;
    return 160;
  }, [egpToKwd]);

  // Auto-detect monthly Egypt transfer budget strictly from this month's Salary Plan rows
  // Uses Expected by default and auto-switches to Actual whenever recorded for this month.
  const detectedFromSalary = useMemo(
    () =>
      extractEgyptTransferFromSalaryPlan({
        month,
        salaryRecords: workspaceRecords.salary ?? [],
        commitmentRecords: workspaceRecords.commitments ?? [],
        moneyRecords: workspaceRecords.money ?? [],
        salaryDay,
        egpToKwd,
        fxRateEgpPerKwd: liveEgpPerKwd,
        linkedIds: store.linkedSalaryIds,
      }),
    [workspaceRecords, month, salaryDay, egpToKwd, liveEgpPerKwd, store.linkedSalaryIds],
  );

  const savedMonthBudget = store.months[month];
  const isUsingSalaryAutoBudget = !savedMonthBudget?.manualOverride;

  const monthBudget: EgyptTransferMonthBudget = useMemo(() => {
    if (savedMonthBudget && savedMonthBudget.manualOverride) return savedMonthBudget;
    const fx = savedMonthBudget?.fxRateEgpPerKwd || liveEgpPerKwd;
    const kwd = detectedFromSalary.totalKwd;
    const egp = kwd > 0 ? Math.round(kwd * fx) : detectedFromSalary.totalEgp;
    return {
      budgetKwd: kwd,
      budgetEgp: egp,
      fxRateEgpPerKwd: fx,
      transferChannel: savedMonthBudget?.transferChannel || '',
      transferDate: savedMonthBudget?.transferDate || `${month}-01`,
      notes: savedMonthBudget?.notes || '',
      manualOverride: false,
    };
  }, [savedMonthBudget, month, liveEgpPerKwd, detectedFromSalary]);

  // Budget form drafts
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
      const sumKwd = Math.round(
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

    const linkedSumKwd = Math.round(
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

  const monthItems = useMemo(
    () =>
      store.items
        .filter((item) => item.month === month)
        .sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    [store.items, month],
  );

  const visibleItems = useMemo(
    () =>
      categoryFilter === 'all'
        ? monthItems
        : monthItems.filter((item) => item.category === categoryFilter),
    [monthItems, categoryFilter],
  );

  const kpis = useMemo(() => {
    const fx = monthBudget.fxRateEgpPerKwd || liveEgpPerKwd;
    const allocatedEgp = monthItems.reduce((sum, item) => sum + item.amountEgp, 0);
    const paidEgp = monthItems
      .filter((item) => item.status === 'paid')
      .reduce((sum, item) => sum + item.amountEgp, 0);
    const plannedOnlyEgp = Math.max(0, allocatedEgp - paidEgp);
    const budgetEgp = monthBudget.budgetEgp || Math.round(monthBudget.budgetKwd * fx);
    const remainingEgp = budgetEgp - paidEgp;
    const unallocatedEgp = budgetEgp - allocatedEgp;
    const paidPct = budgetEgp > 0 ? Math.min(100, Math.round((paidEgp / budgetEgp) * 100)) : 0;
    const paidCount = monthItems.filter((item) => item.status === 'paid').length;

    return {
      fx,
      budgetEgp,
      budgetKwd: monthBudget.budgetKwd || Math.round((budgetEgp / fx) * 1000) / 1000,
      allocatedEgp,
      allocatedKwd: Math.round((allocatedEgp / fx) * 1000) / 1000,
      paidEgp,
      paidKwd: Math.round((paidEgp / fx) * 1000) / 1000,
      plannedOnlyEgp,
      remainingEgp,
      remainingKwd: Math.round((remainingEgp / fx) * 1000) / 1000,
      unallocatedEgp,
      paidPct,
      paidCount,
    };
  }, [monthItems, monthBudget, liveEgpPerKwd]);

  const categoryTotals = useMemo(() => {
    const map = new Map<EgyptTransferCategory, { total: number; paid: number; count: number }>();
    for (const item of monthItems) {
      const prev = map.get(item.category) ?? { total: 0, paid: 0, count: 0 };
      prev.total += item.amountEgp;
      if (item.status === 'paid') prev.paid += item.amountEgp;
      prev.count += 1;
      map.set(item.category, prev);
    }
    return CATEGORIES.map((cat) => ({
      ...cat,
      ...(map.get(cat.id) ?? { total: 0, paid: 0, count: 0 }),
    })).filter((c) => c.count > 0);
  }, [monthItems]);

  const formatMonthLabel = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    if (!y || !m) return ym;
    return new Intl.DateTimeFormat(rtl ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
    }).format(new Date(y, m - 1, 15));
  };

  const openAddModal = (presetTitle = '', presetCat: EgyptTransferCategory = 'family') => {
    setEditingId(null);
    setDraftTitle(presetTitle);
    setDraftRecipient('');
    setDraftCategory(presetCat);
    setDraftAmount('');
    setDraftInputCurrency('EGP');
    setDraftDate(month === currentYearMonth() ? todayIso() : `${month}-05`);
    setDraftStatus('planned');
    setDraftNotes('');
    setModalOpen(true);
  };

  const openEditModal = (item: EgyptTransferItem) => {
    setEditingId(item.id);
    setDraftTitle(item.title);
    setDraftRecipient(item.recipient);
    setDraftCategory(item.category);
    setDraftAmount(String(item.amountEgp));
    setDraftInputCurrency('EGP');
    setDraftDate(item.date || `${month}-01`);
    setDraftStatus(item.status);
    setDraftNotes(item.notes || '');
    setModalOpen(true);
  };

  const saveItem = (e: FormEvent) => {
    e.preventDefault();
    const title = draftTitle.trim();
    const rawAmt = parseFlexibleNumber(draftAmount);
    if (!title || !Number.isFinite(rawAmt) || rawAmt <= 0) {
      setNotice(t('أدخل اسم البند والمبلغ بشكل صحيح.', 'Enter a valid item name and amount.'));
      return;
    }
    const fx = kpis.fx || 160;
    const amountEgp = draftInputCurrency === 'KWD' ? Math.round(rawAmt * fx) : Math.round(rawAmt * 100) / 100;
    const amountKwd = draftInputCurrency === 'KWD' ? Math.round(rawAmt * 1000) / 1000 : Math.round((amountEgp / fx) * 1000) / 1000;

    const record: EgyptTransferItem = {
      id: editingId || `eg-tr-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now()}`,
      month,
      title,
      recipient: draftRecipient.trim(),
      category: draftCategory,
      amountEgp,
      amountKwd,
      date: draftDate || `${month}-01`,
      status: draftStatus,
      notes: draftNotes.trim(),
      updatedAt: new Date().toISOString(),
    };

    persistStore((prev) => ({
      ...prev,
      items: editingId
        ? prev.items.map((item) => (item.id === editingId ? record : item))
        : [...prev.items, record],
    }));

    setModalOpen(false);
    setNotice(editingId ? t('تم تحديث البند بنجاح.', 'Item updated.') : t('تمت إضافة البند إلى جدول تحويل مصر.', 'Item added to Egypt transfer sheet.'));
  };

  const toggleItemStatus = (id: string) => {
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id
          ? {
              ...item,
              status: item.status === 'paid' ? 'planned' : 'paid',
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    }));
  };

  const deleteItem = (id: string) => {
    persistStore((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
    setNotice(t('تم حذف البند.', 'Item deleted.'));
  };

  const copyFromPreviousMonth = () => {
    const prevMonth = shiftYearMonth(month, -1);
    const prevItems = store.items.filter((item) => item.month === prevMonth);
    if (!prevItems.length) {
      setNotice(t('لا توجد بنود مسجلة في الشهر السابق لنسخها.', 'No items found in the previous month to copy.'));
      return;
    }
    const existingTitles = new Set(monthItems.map((i) => i.title.trim().toLowerCase()));
    const toAdd: EgyptTransferItem[] = prevItems
      .filter((item) => !existingTitles.has(item.title.trim().toLowerCase()))
      .map((item, idx) => ({
        ...item,
        id: `eg-tr-${Date.now()}-${idx}`,
        month,
        date: `${month}-${(item.date || '2026-01-05').slice(8, 10)}`,
        status: 'planned',
        updatedAt: new Date().toISOString(),
      }));

    if (!toAdd.length) {
      setNotice(t('جميع بنود الشهر السابق موجودة بالفعل في هذا الشهر.', 'All items from the previous month are already present.'));
      return;
    }

    persistStore((prev) => ({
      ...prev,
      months: prev.months[month]
        ? prev.months
        : prev.months[prevMonth]
          ? { ...prev.months, [month]: { ...prev.months[prevMonth], transferDate: `${month}-01` } }
          : prev.months,
      items: [...prev.items, ...toAdd],
    }));
    setNotice(t(`تم نسخ ${toAdd.length} بند من الشهر السابق بحالة "متوقع".`, `Copied ${toAdd.length} items from previous month.`));
  };

  const getCategoryLabel = (id: EgyptTransferCategory) => {
    const found = CATEGORIES.find((cat) => cat.id === id);
    return found ? (rtl ? found.ar : found.en) : id;
  };

  const exportPdf = async () => {
    const summaryMetrics: StyledPdfSummaryMetric[] = [
      { label: t('مبلغ التحويل الشهري', 'Monthly transfer'), value: `${formatNum(kpis.budgetEgp)} EGP (${formatNum(kpis.budgetKwd, 3)} KWD)`, tone: 'bronze' },
      { label: t('المصروف الفعلي', 'Actually spent'), value: `${formatNum(kpis.paidEgp)} EGP`, tone: 'green' },
      { label: t('المخطط / قيد الصرف', 'Planned'), value: `${formatNum(kpis.plannedOnlyEgp)} EGP`, tone: 'ink' },
      { label: t('المتبقي من التحويل', 'Remaining'), value: `${formatNum(kpis.remainingEgp)} EGP`, tone: kpis.remainingEgp >= 0 ? 'green' : 'red' },
    ];
    const headers = [
      t('البند', 'Item'),
      t('المستفيد', 'Recipient'),
      t('التصنيف', 'Category'),
      t('التاريخ', 'Date'),
      t('المبلغ (جنيه)', 'Amount (EGP)'),
      t('المقابل (د.ك)', 'Equiv. (KWD)'),
      t('الحالة', 'Status'),
    ];
    const rows: StyledPdfTableRow[] = monthItems.map((item) => ({
      cells: [
        item.title,
        item.recipient || '—',
        getCategoryLabel(item.category),
        item.date || '—',
        `${formatNum(item.amountEgp)} EGP`,
        `${formatNum(item.amountEgp / kpis.fx, 3)} KWD`,
        item.status === 'paid' ? t('مدفوع', 'Paid') : t('متوقع', 'Planned'),
      ],
    }));
    rows.push({
      kind: 'total',
      cells: [
        t('الإجمالي الموزّع', 'Total allocated'),
        '—',
        `${monthItems.length}`,
        '—',
        `${formatNum(kpis.allocatedEgp)} EGP`,
        `${formatNum(kpis.allocatedKwd, 3)} KWD`,
        `${kpis.paidPct}%`,
      ],
    });
    const blob = await buildStyledTablePdfBlob({
      title: t('متابعة تحويل مصر الشهري', 'Monthly Egypt Transfer Tracker'),
      subtitle: `${formatMonthLabel(month)} · 1 KWD = ${formatNum(kpis.fx, 2)} EGP`,
      summaryMetrics,
      headers,
      rows,
      statusColIndex: 6,
      rtl,
    });
    downloadBlob(blob, `egypt-transfer-${month}.pdf`);
  };

  const exportExcel = async () => {
    const blob = await buildStyledSheetsExcelBlob({
      rtl,
      sheets: [
        {
          name: t('تحويل مصر', 'Egypt Transfer'),
          title: t('متابعة تحويل مصر الشهري', 'Monthly Egypt Transfer Tracker'),
          subtitle: `${formatMonthLabel(month)} · ${formatNum(kpis.budgetKwd, 3)} KWD = ${formatNum(kpis.budgetEgp)} EGP`,
          headers: [
            t('البند', 'Item'),
            t('المستفيد', 'Recipient'),
            t('التصنيف', 'Category'),
            t('التاريخ', 'Date'),
            t('المبلغ (جنيه)', 'Amount (EGP)'),
            t('المقابل (د.ك)', 'Equiv. (KWD)'),
            t('الحالة', 'Status'),
            t('ملاحظات', 'Notes'),
          ],
          rows: monthItems.map((item) => [
            item.title,
            item.recipient || '—',
            getCategoryLabel(item.category),
            item.date || '—',
            item.amountEgp,
            Math.round((item.amountEgp / kpis.fx) * 1000) / 1000,
            item.status === 'paid' ? t('مدفوع', 'Paid') : t('متوقع', 'Planned'),
            item.notes || '',
          ]),
          totalsRow: [
            t('الإجمالي', 'Total'),
            '',
            '',
            '',
            kpis.allocatedEgp,
            kpis.allocatedKwd,
            `${kpis.paidCount}/${monthItems.length}`,
            '',
          ],
          statusColIndex: 6,
        },
      ],
    });
    downloadBlob(blob, `egypt-transfer-${month}.xlsx`);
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
              'تابع مبلغ التحويل الشهري لمصر وكل بند اتصرف فيه بالتفصيل مع المتبقي وسعر الصرف.',
              'Track your monthly Egypt remittance, see where every pound went, and monitor the remaining balance.',
            )}
          </p>
        </div>
        <div className="tr-hero-actions">
          <button type="button" className="sp-hero-cta" onClick={() => openAddModal()}>
            <CirclePlus size={18} strokeWidth={2.2} />
            <span>{t('إضافة بند صرف', 'Add spending item')}</span>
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

      {/* Month navigator card matching Salary & Planning */}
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
              <span>{t('نسخ الشهر السابق', 'Copy prev month')}</span>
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

      {/* 2x2 KPI Grid matching Salary & Planning */}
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
            {formatNum(kpis.paidKwd, 3)} KWD · {kpis.paidCount} / {monthItems.length} {t('بند مدفوع', 'paid')}
          </span>
        </article>

        <article className="sp-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('إجمالي الموزّع (مخطط + مدفوع)', 'Total allocated')}</span>
            <span className="sp-kpi-currency">EGP</span>
          </div>
          <strong className="sp-kpi-value">{formatNum(kpis.allocatedEgp)}</strong>
          <span className="sp-kpi-sub">
            {kpis.unallocatedEgp >= 0
              ? t(`متاح للتوزيع: ${formatNum(kpis.unallocatedEgp)} جنيه`, `Unallocated: ${formatNum(kpis.unallocatedEgp)} EGP`)
              : t(`زيادة عن التحويل: ${formatNum(Math.abs(kpis.unallocatedEgp))} جنيه`, `Over budget by ${formatNum(Math.abs(kpis.unallocatedEgp))} EGP`)}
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

      {/* Progress / Distribution Bar matching Salary cashflow card */}
      <article className="sp-cashflow-card">
        <div className="sp-cashflow-head">
          <div>
            <h2>{t('نسبة الصرف من التحويل الشهري', 'Transfer utilization')}</h2>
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
        {categoryTotals.length > 0 && (
          <div className="tr-cat-summary-grid">
            {categoryTotals.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={'tr-cat-summary-item' + (categoryFilter === cat.id ? ' is-active' : '')}
                onClick={() => setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))}
              >
                <span>{rtl ? cat.ar : cat.en}</span>
                <strong>{formatNum(cat.total)} EGP</strong>
              </button>
            ))}
          </div>
        )}
      </article>

      {/* Quick suggestions when empty or wanting quick add */}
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

      {/* Main Salary-style Table */}
      <section className="sp-budget-section" aria-label={t('جدول توزيع وصرف تحويل مصر', 'Egypt transfer breakdown table')}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{t('تفاصيل الصرف الشهري', 'TRANSFER BREAKDOWN')}</span>
            <h2>{t('جدول بنود تحويل مصر', 'Egypt Transfer Sheet')}</h2>
            <span className="sp-budget-brand">{formatMonthLabel(month)}</span>
          </div>
          <div className="sp-budget-tools">
            {categoryFilter !== 'all' && (
              <button type="button" className="tr-clear-filter-btn" onClick={() => setCategoryFilter('all')}>
                {t('عرض الكل', 'Show all')}
              </button>
            )}
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={() => void exportPdf()}>
                <FileText size={14} />
                <span>PDF</span>
              </button>
              <button type="button" className="sp-export-btn" onClick={() => void exportExcel()}>
                <Download size={14} />
                <span>Excel</span>
              </button>
            </div>
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div className="tr-empty-state">
            <h3>{t('لا توجد بنود صرف مسجلة لهذا الشهر', 'No transfer items recorded for this month')}</h3>
            <p>
              {t(
                'أضف البنود التي يُصرف فيها تحويل مصر (الأهل، الفواتير، الأقساط...) أو انسخ بنود الشهر السابق بضغطة واحدة.',
                'Add items paid from your Egypt transfer or copy last month’s breakdown in one tap.',
              )}
            </p>
            <div className="tr-empty-actions">
              <button type="button" className="aw-primary" onClick={() => openAddModal()}>
                <CirclePlus size={16} />
                <span>{t('إضافة أول بند', 'Add first item')}</span>
              </button>
              <button type="button" className="aw-secondary" onClick={copyFromPreviousMonth}>
                <Copy size={15} />
                <span>{t('نسخ من الشهر السابق', 'Copy from previous month')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="sp-table-frame">
            <div className="sp-table-scroll">
              <table className="sp-table tr-sheet-table">
                <thead>
                  <tr>
                    <th className="sp-sticky-col">{t('البند / المستفيد', 'Item / Recipient')}</th>
                    <th>{t('التصنيف', 'Category')}</th>
                    <th>{t('التاريخ', 'Date')}</th>
                    <th>{t('المبلغ (اضغط للتأكيد)', 'Amount (tap to toggle)')}</th>
                    <th>{t('بالمقابل الكويتي', 'KWD equiv.')}</th>
                    <th>{t('إجراء', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleItems.map((item) => {
                    const isPaid = item.status === 'paid';
                    return (
                      <tr key={item.id} className="sp-row-expense-item">
                        <th scope="row" className="sp-sticky-col">
                          <div className="tr-item-title-cell">
                            <strong>{item.title}</strong>
                            {(item.recipient || item.notes) && (
                              <small>{[item.recipient, item.notes].filter(Boolean).join(' · ')}</small>
                            )}
                          </div>
                        </th>
                        <td>{getCategoryLabel(item.category)}</td>
                        <td dir="ltr">{item.date || '—'}</td>
                        <td className="is-expense sp-tap-cell">
                          <button
                            type="button"
                            className={'sp-cell-tap-btn' + (isPaid ? ' is-paid' : '')}
                            onClick={() => toggleItemStatus(item.id)}
                            aria-pressed={isPaid}
                            title={
                              isPaid
                                ? t('مدفوع — اضغط لإعادته كمتوقع', 'Paid — tap to mark planned')
                                : t('متوقع — اضغط لتسجيله كمدفوع', 'Planned — tap to mark paid')
                            }
                          >
                            <span className="sp-cell-val" dir="ltr">
                              {formatNum(item.amountEgp)} EGP
                            </span>
                            <span className="sp-cell-state">
                              {isPaid ? t('مدفوع ✓', 'Paid ✓') : t('متوقع', 'Planned')}
                            </span>
                          </button>
                        </td>
                        <td dir="ltr" className="tr-kwd-cell">
                          {formatNum(item.amountEgp / kpis.fx, 3)} KWD
                        </td>
                        <td>
                          <div className="tr-row-actions">
                            <button
                              type="button"
                              className="tr-icon-btn"
                              onClick={() => openEditModal(item)}
                              aria-label={t('تعديل', 'Edit')}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="tr-icon-btn is-danger"
                              onClick={() => deleteItem(item.id)}
                              aria-label={t('حذف', 'Delete')}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="sp-row-net-total">
                    <th scope="row" className="sp-sticky-col">
                      {t('إجمالي البنود المعروضة', 'Total shown')}
                    </th>
                    <td>{visibleItems.length} {t('بند', 'items')}</td>
                    <td>—</td>
                    <td dir="ltr">
                      {formatNum(visibleItems.reduce((s, i) => s + i.amountEgp, 0))} EGP
                    </td>
                    <td dir="ltr">
                      {formatNum(visibleItems.reduce((s, i) => s + i.amountEgp / kpis.fx, 0), 3)} KWD
                    </td>
                    <td>{kpis.paidPct}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
        <p className="sp-budget-note">
          {t(
            'اضغط ضغطة واحدة مباشرة على خلية المبلغ لتحديد البند كمدفوع أو إعادته لحالة متوقع.',
            'Tap directly on any amount cell once to mark the item as paid or switch it back to planned.',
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

      {/* Add / Edit Item Modal */}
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
                <span className="aw-eyebrow">{t('بند صرف من تحويل مصر', 'EGYPT TRANSFER ITEM')}</span>
                <h2>{editingId ? t('تعديل البند', 'Edit item') : t('إضافة بند صرف جديد', 'Add spending item')}</h2>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            <label>
              {t('اسم البند', 'Item title')}
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder={t('مثال: مصروف البيت في مصر، فاتورة كهرباء...', 'e.g. Family allowance, utilities...')}
                autoFocus
              />
            </label>
            <div className="aw-form-grid">
              <label>
                {t('المبلغ', 'Amount')}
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
            <div className="aw-form-grid">
              <label>
                {t('التصنيف', 'Category')}
                <select
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value as EgyptTransferCategory)}
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {rtl ? cat.ar : cat.en}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('المستفيد / الجهة (اختياري)', 'Recipient (optional)')}
                <input
                  value={draftRecipient}
                  onChange={(e) => setDraftRecipient(e.target.value)}
                  placeholder={t('مثال: الوالدة / شقة القاهرة', 'e.g. Parents / Apartment')}
                />
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {t('التاريخ', 'Date')}
                <input type="date" value={draftDate} onChange={(e) => setDraftDate(e.target.value)} />
              </label>
              <label>
                {t('الحالة', 'Status')}
                <select value={draftStatus} onChange={(e) => setDraftStatus(e.target.value as 'paid' | 'planned')}>
                  <option value="planned">{t('متوقع / مخطط', 'Planned')}</option>
                  <option value="paid">{t('مدفوع فعلياً', 'Paid')}</option>
                </select>
              </label>
            </div>
            <label>
              {t('ملاحظات (اختياري)', 'Notes (optional)')}
              <input
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder={t('تفاصيل إضافية أو مرجع إنستاباي', 'Additional note or reference')}
              />
            </label>
            <footer>
              <button type="button" className="aw-secondary" onClick={() => setModalOpen(false)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="aw-primary">
                <CalendarDays size={15} />
                <span>{editingId ? t('حفظ التعديل', 'Save changes') : t('إضافة البند', 'Add item')}</span>
              </button>
            </footer>
          </form>
        </div>
      )}
    </section>
  );
}
