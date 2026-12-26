import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Copy,
  Croissant,
  Download,
  FileText,
  FolderOpen,
  FolderPlus,
  HeartPulse,
  Home,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Radio,
  Receipt,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { parseFlexibleNumber } from '../domain/money';
import { readCreditCardStore, shiftYearMonth } from '../domain/finance-selectors';
import {
  buildHouseholdDisplayRows,
  renameHouseholdGroup,
  type HouseholdGroupKind,
} from '../domain/household-groups';
import {
  allocateReceiptNetTotal,
  extractHouseholdBudgetFromSalaryPlan,
  normalizeParsedReceipt,
  type HouseholdCategoryId,
  type ParsedReceiptItem,
  type SalaryBudgetSourceRow,
} from '../domain/installment-currency';
import {
  buildHouseholdExpenseLedgerEntry,
  pickDefaultBankAccount,
  type BankAccountOption,
  type BankExpenseRemovalFilter,
  type TableLedgerEntry,
} from '../domain/table-payment-posting';
import { Capacitor } from '@capacitor/core';
import { OtaKit } from '@otakit/capacitor-updater';
import { recordDeletedIds, useCloudSync } from '../lib/cloud-sync';
import { CREDIT_CARDS_KEY } from './workspace/constants';
import { HomeRequests } from './HomeRequests';
import type { CreditCardAccount } from './workspace/types';
import { canUseDirectNativeIosCamera } from '../lib/ota-guard';
import { extractSupabaseFunctionError, isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  buildHouseholdExpensesReportPdf,
  buildStyledSheetsExcelBlob,
  shareOrDownloadBlob,
  type HouseholdReportItemInput,
  type StyledPdfSummaryMetric,
} from '../lib/styled-export';

const STORAGE_KEY = 'aamaly-household-expenses-v1';

export interface HouseholdExpenseItem {
  id: string;
  month: string; // YYYY-MM
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  /** Original line total before a receipt-level discount was allocated. */
  originalAmount?: number;
  currency: string;
  date: string;
  merchant?: string;
  status: 'paid' | 'planned';
  settledInFull?: boolean;
  source: 'manual' | 'receipt';
  notes?: string;
  accountId?: string;
  accountName?: string;
  ledgerEntryId?: string;
  payments?: Array<{ id: string; amount: number; accountDebitAmount: number; accountCurrency: string; accountId?: string; accountName?: string; paymentMethod?: string; date: string; ledgerEntryId?: string; groupPaymentId?: string; groupLedgerItemId?: string }>;
  updatedAt?: string;
}

const householdPaidTotal = (item: HouseholdExpenseItem) => item.status === 'paid'
  ? Number(item.amount) || 0
  : item.payments?.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0) ?? 0;

export interface HouseholdCategoryDef {
  id: string;
  ar: string;
  en: string;
  examples?: string;
  isCustom?: boolean;
}

export interface HouseholdMonthBudget {
  budgetAmount: number;
  carBudgetAmount?: number;
  currency: string;
  manualOverride?: boolean;
  updatedAt?: string;
}

interface HouseholdStore {
  months: Record<string, HouseholdMonthBudget>;
  items: HouseholdExpenseItem[];
  linkedSalaryIds?: string[];
  groupHeaders?: Record<string, string>;
  groupHeadersUpdatedAt?: Record<string, string>;
  customCategories?: HouseholdCategoryDef[];
}

type WorkspaceLikeRecord = SalaryBudgetSourceRow;

interface ReviewReceiptItem extends Omit<ParsedReceiptItem, 'category'> {
  id: string;
  category: string;
  selected: boolean;
  /** Gross line total before allocating the receipt-level coupon. */
  originalAmount?: number;
}

const HOUSEHOLD_CATEGORIES: HouseholdCategoryDef[] = [
  { id: 'groceries', ar: 'تموين ومطبخ', en: 'Groceries & pantry', examples: 'زيت، سكر، أرز، شاي' },
  { id: 'produce', ar: 'خضار وفواكه', en: 'Produce', examples: 'طماطم، بطاطس، فاكهة' },
  { id: 'meat_dairy', ar: 'لحوم وألبان', en: 'Meat & dairy', examples: 'دجاج، لحم، حليب، جبن، بيض' },
  { id: 'bakery_drinks', ar: 'مخبوزات ومشروبات', en: 'Bakery & drinks', examples: 'خبز، مياه، عصائر' },
  { id: 'household', ar: 'منظفات ومنزل', en: 'Home & cleaning', examples: 'منظفات، مناديل، مستلزمات بيت' },
  { id: 'car', ar: 'السيارة والوقود', en: 'Car & fuel', examples: 'بنزين، غسيل، تغيير زيت، صيانة' },
  { id: 'health', ar: 'صحة وصيدلية', en: 'Health & pharmacy', examples: 'أدوية، عناية شخصية' },
  { id: 'other', ar: 'أخرى', en: 'Other', examples: 'مصاريف متنوعة' },
];

const QUICK_ITEMS: { ar: string; category: HouseholdCategoryId }[] = [
  { ar: 'بنزين سيارة', category: 'car' },
  { ar: 'غسيل / صيانة سيارة', category: 'car' },
  { ar: 'زيت طعام', category: 'groceries' },
  { ar: 'سكر وأرز', category: 'groceries' },
  { ar: 'خضار وفواكه', category: 'produce' },
  { ar: 'لحوم ودواجن', category: 'meat_dairy' },
  { ar: 'حليب وأجبان وبيض', category: 'meat_dairy' },
  { ar: 'منظفات للمنزل', category: 'household' },
];

const currentYearMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

// Household budget cycles run from the 28th through the 27th of the next month.
// The cycle is named after the month in which it starts (e.g. Nov 28–Dec 27 = November).
const householdCycleMonthForDate = (date: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return currentYearMonth();
  const [year, month, day] = date.split('-').map(Number);
  const cycleStart = new Date(year, month - 1 - (day < 28 ? 1 : 0), 1);
  return `${cycleStart.getFullYear()}-${String(cycleStart.getMonth() + 1).padStart(2, '0')}`;
};

const currentHouseholdCycleMonth = () => householdCycleMonthForDate(todayIso());

const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const readStore = (): HouseholdStore => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { months: {}, items: [] };
    const parsed = JSON.parse(raw) as Partial<HouseholdStore>;
    return {
      months: parsed.months && typeof parsed.months === 'object' ? parsed.months : {},
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item) => ({
            ...item,
            // Reclassify legacy calendar-month entries into the 28th-to-27th budget cycle.
            month: householdCycleMonthForDate(
              typeof item.date === 'string' && item.date ? item.date : `${item.month || currentYearMonth()}-28`,
            ),
          }))
        : [],
      linkedSalaryIds: Array.isArray(parsed.linkedSalaryIds)
        ? parsed.linkedSalaryIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : undefined,
      groupHeaders:
        parsed.groupHeaders && typeof parsed.groupHeaders === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.groupHeaders).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0,
              ),
            )
          : {},
      groupHeadersUpdatedAt:
        parsed.groupHeadersUpdatedAt && typeof parsed.groupHeadersUpdatedAt === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.groupHeadersUpdatedAt).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0,
              ),
            )
          : undefined,
      customCategories: Array.isArray(parsed.customCategories)
        ? parsed.customCategories
            .filter(
              (c): c is HouseholdCategoryDef =>
                Boolean(c && typeof c === 'object' && typeof c.id === 'string' && typeof c.ar === 'string' && c.ar.trim()),
            )
            .map((c) => ({ ...c, isCustom: true }))
        : [],
    };
  } catch {
    return { months: {}, items: [], customCategories: [] };
  }
};

const formatAmt = (val: number, cur: string) => {
  const safe = Number.isFinite(val) ? val : 0;
  const decimals = cur === 'KWD' ? 3 : 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
};

async function fileToBase64Payload(file: File): Promise<{ mimeType: string; dataBase64: string; previewUrl?: string }> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (isPdf) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read PDF file'));
      reader.readAsDataURL(file);
    });
    const base64 = dataUrl.split(',')[1] || '';
    return { mimeType: 'application/pdf', dataBase64: base64 };
  }

  // Compress/resize camera photo via canvas so receipt upload is fast and crisp
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image'));
      el.src = dataUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const compressed = canvas.toDataURL('image/jpeg', 0.84);
      return {
        mimeType: 'image/jpeg',
        dataBase64: compressed.split(',')[1] || '',
        previewUrl: compressed,
      };
    }
  } catch {
    // Fall back to original image payload if canvas decode fails (e.g., HEIC on some browsers)
  }

  return {
    mimeType: file.type || 'image/jpeg',
    dataBase64: dataUrl.split(',')[1] || '',
    previewUrl: dataUrl,
  };
}

export function HouseholdExpensesTracker({
  language,
  egpToKwd,
  salaryDay = 25,
  workspaceRecords,
  bankAccounts = [],
  onPostBankExpense,
  onRemoveBankExpense,
}: {
  language: 'ar' | 'en';
  egpToKwd: number | null;
  salaryDay?: number;
  workspaceRecords: Record<string, WorkspaceLikeRecord[]>;
  bankAccounts?: BankAccountOption[];
  onPostBankExpense?: (entry: TableLedgerEntry) => void;
  onRemoveBankExpense?: (filter: BankExpenseRemovalFilter) => void;
}) {
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => (rtl ? ar : en);
  const { syncNow } = useCloudSync();

  const [month, setMonth] = useState<string>(() => currentHouseholdCycleMonth());
  const [tableStartMonth, setTableStartMonth] = useState<string>(() => shiftYearMonth(currentYearMonth(), -1));
  const [tableEndMonth, setTableEndMonth] = useState<string>(() => currentYearMonth());
  const [store, setStore] = useState<HouseholdStore>(() => readStore());
  const [creditCards, setCreditCards] = useState<CreditCardAccount[]>(() => readCreditCardStore().cards as CreditCardAccount[]);
  useEffect(() => {
    const refreshCreditCards = () => setCreditCards(readCreditCardStore().cards as CreditCardAccount[]);
    window.addEventListener('aamaly-workspace-updated', refreshCreditCards);
    window.addEventListener('aamaly-cloud-data-updated', refreshCreditCards);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', refreshCreditCards);
      window.removeEventListener('aamaly-cloud-data-updated', refreshCreditCards);
    };
  }, []);
  const paymentSourceOptions = useMemo<BankAccountOption[]>(
    () => [
      ...bankAccounts,
      ...creditCards
        .filter(card => card.active !== false)
        .map(card => ({
          id: `credit-card:${card.id}`,
          title: /وربة|warba/i.test(card.bank) ? 'فيزا وربة' : /بيت التمويل|kfh|kuwait finance/i.test(card.bank) ? 'فيزا بيت التمويل' : `فيزا ${card.bank}`,
          currency: 'KWD',
          kind: 'card',
          country: 'KW' as const,
          bankName: card.bank,
        })),
    ],
    [bankAccounts, creditCards]
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedReceiptGroups, setExpandedReceiptGroups] = useState<Set<string>>(() => new Set());
  const [addingCategoryInCard, setAddingCategoryInCard] = useState(false);
  const [addingCategoryInModal, setAddingCategoryInModal] = useState(false);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [editingGroup, setEditingGroup] = useState<{
    key: string;
    kind: HouseholdGroupKind;
    itemIds: string[];
    title: string;
  } | null>(null);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportPdfNotice, setExportPdfNotice] = useState('');

  // Payment source confirmation modal ("مدفوع منين؟")
  const [paymentTarget, setPaymentTarget] = useState<{
    item: HouseholdExpenseItem;
    settlementMode?: 'full' | 'partial';
    amount: string;
    accountId: string;
    convertedDebitAmount: string;
    paidDate: string;
    paymentSessionId?: string;
    overpayConfirmed?: boolean;
  } | null>(null);

  const [groupPaymentTarget, setGroupPaymentTarget] = useState<{
    items: HouseholdExpenseItem[];
    totalAmount: number;
    accountId: string;
    convertedDebitAmount: string;
    paidDate: string;
    paymentSessionId: string;
  } | null>(null);

  const [partialPromptTarget, setPartialPromptTarget] = useState<{
    item: HouseholdExpenseItem;
    plannedAmount: number;
    paidSoFar: number;
    remaining: number;
  } | null>(null);

  // Budget modal state
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetAmountDraft, setBudgetAmountDraft] = useState('');
  const [carBudgetDraft, setCarBudgetDraft] = useState('');
  const [budgetCurrencyDraft, setBudgetCurrencyDraft] = useState('KWD');
  const [linkedIdsDraft, setLinkedIdsDraft] = useState<string[]>([]);

  // Manual item modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftCategory, setDraftCategory] = useState<string>('groceries');
  const [draftQuantity, setDraftQuantity] = useState('1');
  const [draftAmount, setDraftAmount] = useState('');
  const [draftMerchant, setDraftMerchant] = useState('');
  const [draftDate, setDraftDate] = useState(todayIso());
  const [draftBudgetMonth, setDraftBudgetMonth] = useState<string>(() => currentHouseholdCycleMonth());
  const [draftStatus, setDraftStatus] = useState<'paid' | 'planned'>('paid');
  const [draftNotes, setDraftNotes] = useState('');

  // Receipt Scanner modal state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanFileName, setScanFileName] = useState('');
  const [scanPreviewUrl, setScanPreviewUrl] = useState<string | null>(null);
  const [scanMerchant, setScanMerchant] = useState('');
  const [scanDate, setScanDate] = useState(todayIso());
  const [scanBudgetMonth, setScanBudgetMonth] = useState<string>(() => currentHouseholdCycleMonth());
  const [scanCurrency, setScanCurrency] = useState('KWD');
  const [scanDiscount, setScanDiscount] = useState('0');
  const [scanFinalTotal, setScanFinalTotal] = useState('');
  const [scanItems, setScanItems] = useState<ReviewReceiptItem[]>([]);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isNativeIos = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
  const [nativeIosCameraReady, setNativeIosCameraReady] = useState(!isNativeIos);

  useEffect(() => {
    if (!isNativeIos) return;
    let cancelled = false;
    void OtaKit.getState()
      .then((state) => {
        if (!cancelled) {
          setNativeIosCameraReady(canUseDirectNativeIosCamera(state.builtinVersion));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNativeIosCameraReady(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isNativeIos]);

  const persistPendingRef = useRef(false);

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
      window.dispatchEvent(new Event('aamaly-household-expenses-updated'));
      syncNow();
    } catch {
      // Ignore quota errors
    }
  }, [store, syncNow]);

  const persistStore = (updater: (prev: HouseholdStore) => HouseholdStore) => {
    persistPendingRef.current = true;
    setStore(updater);
  };

  // Auto-pull monthly Household & Car budget directly from the Salary Plan for the active month
  // Uses Expected by default and auto-switches to Actual whenever recorded for this month.
  const detectedBudget = useMemo(
    () =>
      extractHouseholdBudgetFromSalaryPlan({
        month,
        salaryRecords: workspaceRecords.salary ?? [],
        commitmentRecords: workspaceRecords.commitments ?? [],
        moneyRecords: workspaceRecords.money ?? [],
        salaryDay,
        egpToKwd,
        linkedIds: store.linkedSalaryIds,
      }),
    [month, workspaceRecords, salaryDay, egpToKwd, store.linkedSalaryIds],
  );

  const savedMonthBudget = store.months[month];
  const isUsingSalaryAutoBudget = !savedMonthBudget?.manualOverride;

  const monthBudget: HouseholdMonthBudget = useMemo(() => {
    if (!isUsingSalaryAutoBudget && savedMonthBudget) return savedMonthBudget;
    return {
      budgetAmount: detectedBudget.totalBudget,
      carBudgetAmount: detectedBudget.carBudget,
      currency: 'KWD',
      manualOverride: false,
    };
  }, [isUsingSalaryAutoBudget, savedMonthBudget, detectedBudget]);

  const activeCurrency = monthBudget.currency || 'KWD';

  // Helper to convert an item's amount to the active month's currency without mixing incompatible currencies
  const toActiveCurrency = (amount: number, itemCurrency: string) => {
    const from = (itemCurrency || activeCurrency).toUpperCase();
    const to = activeCurrency.toUpperCase();
    if (from === to) return amount;
    if (egpToKwd && egpToKwd > 0) {
      if (from === 'EGP' && to === 'KWD') return amount * egpToKwd;
      if (from === 'KWD' && to === 'EGP') return amount / egpToKwd;
    }
    return 0;
  };

  const monthItems = useMemo(
    () =>
      store.items
        .filter((item) => item.month === month)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [store.items, month],
  );

  const visibleItems = useMemo(
    () => store.items
      .filter((item) => item.month >= (tableStartMonth <= tableEndMonth ? tableStartMonth : tableEndMonth) && item.month <= (tableStartMonth <= tableEndMonth ? tableEndMonth : tableStartMonth))
      .filter((item) => categoryFilter === 'all' || item.category === categoryFilter)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [store.items, tableStartMonth, tableEndMonth, categoryFilter],
  );

  // Keep receipt & merchant groups collapsed by default for a clean scannable ledger;
  // tapping + or the group header expands all child items inline.
  const displayRows = useMemo(
    () => buildHouseholdDisplayRows(visibleItems, {
      rtl,
      groupHeaders: store.groupHeaders,
    }),
    [visibleItems, rtl, store.groupHeaders],
  );
  const collapsibleGroupKeys = displayRows
    .filter((row) => row.type !== 'item')
    .map((row) => row.key);

  const allGroupsExpanded = collapsibleGroupKeys.length > 0
    && collapsibleGroupKeys.every((key) => expandedReceiptGroups.has(key));

  const toggleAllGroups = () => {
    const visibleKeys = new Set(collapsibleGroupKeys);
    setExpandedReceiptGroups((prev) => {
      const next = new Set(prev);
      if (allGroupsExpanded) {
        visibleKeys.forEach((key) => next.delete(key));
      } else {
        visibleKeys.forEach((key) => next.add(key));
      }
      return next;
    });
  };

  const kpis = useMemo(() => {
    const totalLogged = monthItems.reduce((sum, item) => sum + toActiveCurrency(item.amount, item.currency), 0);
    const totalPaid = monthItems.reduce((sum, item) => sum + toActiveCurrency(householdPaidTotal(item), item.currency), 0);
    const carTotal = monthItems
      .filter((item) => item.category === 'car')
      .reduce((sum, item) => sum + toActiveCurrency(item.amount, item.currency), 0);
    const carCount = monthItems.filter((item) => item.category === 'car').length;
    const homeOnlyTotal = Math.max(0, totalLogged - carTotal);
    const budget = monthBudget.budgetAmount || 0;
    const remaining = budget - totalPaid;
    const usedPct = budget > 0 ? Math.min(100, Math.round((totalPaid / budget) * 100)) : 0;
    const receiptCount = monthItems.filter((item) => item.source === 'receipt').length;

    return {
      budget,
      totalLogged,
      totalPaid,
      carTotal,
      carCount,
      homeOnlyTotal,
      remaining,
      usedPct,
      receiptCount,
    };
  }, [monthItems, monthBudget, activeCurrency, egpToKwd]);

  const allCategories = useMemo<HouseholdCategoryDef[]>(() => {
    const custom = (store.customCategories ?? []).map((c) => ({ ...c, isCustom: true }));
    return [...HOUSEHOLD_CATEGORIES, ...custom];
  }, [store.customCategories]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { total: number; count: number }>();
    for (const item of monthItems) {
      const prev = map.get(item.category) ?? { total: 0, count: 0 };
      prev.total += toActiveCurrency(item.amount, item.currency);
      prev.count += 1;
      map.set(item.category, prev);
    }
    return allCategories.map((cat) => ({
      ...cat,
      ...(map.get(cat.id) ?? { total: 0, count: 0 }),
    }));
  }, [monthItems, allCategories, activeCurrency, egpToKwd]);

  const formatMonthLabel = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    if (!y || !m) return ym;
    return new Intl.DateTimeFormat(rtl ? 'ar-EG' : 'en-US', {
      month: 'long',
      year: 'numeric',
    }).format(new Date(y, m - 1, 15));
  };

  const getCategoryLabel = (id: string) => {
    const found = allCategories.find((cat) => cat.id === id);
    return found ? (rtl ? found.ar : found.en) : id;
  };

  const handleAddCustomCategory = (rawName: string, selectInModal: boolean) => {
    const label = rawName.trim();
    if (!label) {
      setNotice(t('أدخل اسم التصنيف الجديد أولاً.', 'Enter a category name first.'));
      return;
    }
    const duplicate = allCategories.find(
      (cat) => cat.ar.trim().toLowerCase() === label.toLowerCase() || cat.en.trim().toLowerCase() === label.toLowerCase(),
    );
    if (duplicate) {
      if (selectInModal) {
        setDraftCategory(duplicate.id);
        setAddingCategoryInModal(false);
      } else {
        setAddingCategoryInCard(false);
      }
      setNewCategoryDraft('');
      setNotice(t('هذا التصنيف موجود بالفعل.', 'This category already exists.'));
      return;
    }
    const created: HouseholdCategoryDef = {
      id: `hh-cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ar: label,
      en: label,
      isCustom: true,
    };
    persistStore((prev) => ({
      ...prev,
      customCategories: [...(prev.customCategories ?? []), created],
    }));
    if (selectInModal) {
      setDraftCategory(created.id);
      setAddingCategoryInModal(false);
    } else {
      setAddingCategoryInCard(false);
    }
    setNewCategoryDraft('');
    setNotice(t(`تم إضافة تصنيف "${label}" بنجاح.`, `Category "${label}" added.`));
  };

  const handleDeleteCustomCategory = (catId: string) => {
    persistStore((prev) => ({
      ...prev,
      customCategories: (prev.customCategories ?? []).filter((c) => c.id !== catId),
      items: prev.items.map((item) => (item.category === catId ? { ...item, category: 'other' } : item)),
    }));
    if (categoryFilter === catId) setCategoryFilter('all');
    if (draftCategory === catId) setDraftCategory('other');
    setNotice(t('تم حذف التصنيف المخصص ونقل بنوده إلى "أخرى".', 'Custom category removed; its items moved to "Other".'));
  };

  const openBudgetEditor = () => {
    setBudgetAmountDraft(monthBudget.budgetAmount ? String(monthBudget.budgetAmount) : '');
    setCarBudgetDraft(monthBudget.carBudgetAmount ? String(monthBudget.carBudgetAmount) : '');
    setBudgetCurrencyDraft(activeCurrency);
    const initialLinked =
      store.linkedSalaryIds && store.linkedSalaryIds.length > 0
        ? store.linkedSalaryIds
        : detectedBudget.candidates.filter((c) => c.isHomeMatch || c.isCarMatch).map((c) => c.id);
    setLinkedIdsDraft(initialLinked);
    setEditingBudget(true);
  };

  const toggleLinkedSalaryCandidate = (id: string) => {
    setLinkedIdsDraft((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      const nextTotal = Math.round(
        detectedBudget.candidates
          .filter((c) => next.includes(c.id))
          .reduce((sum, c) => sum + c.expectedKwd, 0) * 1000,
      ) / 1000;
      const nextCar = Math.round(
        detectedBudget.candidates
          .filter((c) => next.includes(c.id) && c.isCarMatch)
          .reduce((sum, c) => sum + c.expectedKwd, 0) * 1000,
      ) / 1000;
      setBudgetAmountDraft(nextTotal > 0 ? String(nextTotal) : '');
      setCarBudgetDraft(nextCar > 0 ? String(nextCar) : '');
      return next;
    });
  };

  const syncBudgetFromSalaryPlan = () => {
    const nextLinked = linkedIdsDraft.length > 0 ? linkedIdsDraft : undefined;
    persistStore((prev) => {
      const nextMonths = { ...prev.months };
      delete nextMonths[month];
      return {
        ...prev,
        months: nextMonths,
        linkedSalaryIds: nextLinked,
      };
    });
    setEditingBudget(false);
    setNotice(t('تم ربط ميزانية مصاريف البيت تلقائياً بجدول الراتب.', 'Household budget is now auto-synced from the Salary Plan.'));
  };

  const saveBudget = (e: FormEvent) => {
    e.preventDefault();
    const budgetAmount = Math.max(0, parseFlexibleNumber(budgetAmountDraft));
    const carBudgetAmount = Math.max(0, parseFlexibleNumber(carBudgetDraft));
    const nextLinked = linkedIdsDraft.length > 0 ? linkedIdsDraft : undefined;
    const autoSum = Math.round(
      detectedBudget.candidates
        .filter((c) => (nextLinked ? nextLinked.includes(c.id) : c.isHomeMatch || c.isCarMatch))
        .reduce((sum, c) => sum + c.expectedKwd, 0) * 1000,
    ) / 1000;
    const matchesSalaryAuto = (budgetCurrencyDraft || 'KWD') === 'KWD' && autoSum > 0 && Math.abs(budgetAmount - autoSum) < 0.001;

    persistStore((prev) => {
      const nextMonths = { ...prev.months };
      if (matchesSalaryAuto) {
        delete nextMonths[month];
      } else {
        nextMonths[month] = {
          budgetAmount,
          carBudgetAmount,
          currency: budgetCurrencyDraft || 'KWD',
          manualOverride: true,
          updatedAt: new Date().toISOString(),
        };
      }
      return {
        ...prev,
        months: nextMonths,
        linkedSalaryIds: nextLinked,
      };
    });
    setEditingBudget(false);
    setNotice(
      matchesSalaryAuto
        ? t('تم ربط ميزانية مصاريف البيت تلقائياً بجدول الراتب.', 'Household budget linked automatically to the Salary Plan.')
        : t('تم حفظ ميزانية مصاريف البيت والسيارة.', 'Household & car budget saved.'),
    );
  };

  const openAddModal = (presetName = '', presetCat: string = 'groceries') => {
    setAddingCategoryInModal(false);
    setNewCategoryDraft('');
    setEditingId(null);
    setDraftName(presetName);
    setDraftCategory(presetCat);
    setDraftQuantity('1');
    setDraftAmount('');
    setDraftMerchant('');
    setDraftDate(month === currentHouseholdCycleMonth() ? todayIso() : `${month}-28`);
    setDraftBudgetMonth(month);
    setDraftStatus('paid');
    setDraftNotes('');
    setModalOpen(true);
  };

  const openEditModal = (item: HouseholdExpenseItem) => {
    setEditingId(item.id);
    setDraftName(item.name);
    setDraftCategory(item.category);
    setDraftQuantity(String(item.quantity || 1));
    setDraftAmount(String(item.amount));
    setDraftMerchant(item.merchant || '');
    setDraftDate(item.date || `${month}-01`);
    setDraftBudgetMonth(item.month || month);
    setDraftStatus(item.status);
    setDraftNotes(item.notes || '');
    setModalOpen(true);
  };

  const saveManualItem = (e: FormEvent) => {
    e.preventDefault();
    const name = draftName.trim();
    const amount = parseFlexibleNumber(draftAmount);
    const qty = Math.max(0.01, parseFlexibleNumber(draftQuantity) || 1);
    if (!name || !Number.isFinite(amount) || amount <= 0) {
      setNotice(t('أدخل اسم الصنف والمبلغ بشكل صحيح.', 'Enter a valid item name and amount.'));
      return;
    }

    const existing = editingId ? store.items.find((i) => i.id === editingId) : undefined;
    const roundedAmount = Math.round(amount * 1000) / 1000;
    if (existing && householdPaidTotal(existing) > roundedAmount + 0.0005) {
      setNotice(t('لا يمكن تخفيض إجمالي البند إلى أقل من المبلغ الذي تم سداده بالفعل.', 'The total cannot be reduced below the amount already paid.'));
      return;
    }
    const itemDate = draftDate || `${month}-01`;
    const budgetMonth = /^\d{4}-\d{2}$/.test(draftBudgetMonth) ? draftBudgetMonth : householdCycleMonthForDate(itemDate);
    const needsBankPosting =
      draftStatus === 'paid' && (!existing?.ledgerEntryId || !existing?.accountId) && bankAccounts.length > 0 && Boolean(onPostBankExpense);
    const shouldRemoveExistingBank = Boolean(existing && existing.status === 'paid' && draftStatus === 'planned');
    const shouldUpdateExistingBank = Boolean(existing && draftStatus === 'paid' && !needsBankPosting && existing.accountId && onPostBankExpense);

    let nextAccountId = draftStatus === 'paid' && !needsBankPosting ? existing?.accountId : undefined;
    let nextAccountName = draftStatus === 'paid' && !needsBankPosting ? existing?.accountName : undefined;
    let nextLedgerEntryId = draftStatus === 'paid' && !needsBankPosting ? existing?.ledgerEntryId : undefined;

    const recordId = editingId || `hh-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now()}`;

    if (shouldRemoveExistingBank && onRemoveBankExpense && existing) {
      onRemoveBankExpense({
        ledgerEntryId: existing.ledgerEntryId,
        sourceHouseholdItemId: existing.id,
      });
    } else if (shouldUpdateExistingBank && existing?.accountId && onPostBankExpense) {
      const linkedAccount = bankAccounts.find((acc) => acc.id === existing.accountId);
      if (linkedAccount) {
        const itemCur = activeCurrency.toUpperCase();
        const accCur = (linkedAccount.currency || itemCur).toUpperCase();
        let debitInAcc = roundedAmount;
        if (accCur !== itemCur && egpToKwd && egpToKwd > 0) {
          if (itemCur === 'EGP' && accCur === 'KWD') debitInAcc = Number((roundedAmount * egpToKwd).toFixed(3));
          else if (itemCur === 'KWD' && accCur === 'EGP') debitInAcc = Math.round(roundedAmount / egpToKwd);
        }
        const catDef = allCategories.find((cat) => cat.id === draftCategory);
        const updatedEntry = {
          ...buildHouseholdExpenseLedgerEntry({
          itemId: recordId,
          month: budgetMonth,
          title: name,
          categoryLabel: catDef ? (rtl ? catDef.ar : catDef.en) : t('مصاريف البيت', 'Household expenses'),
          merchant: draftMerchant.trim(),
          amountInAccountCurrency: debitInAcc,
          date: itemDate,
          account: linkedAccount,
          rtl,
          }),
          // Editing a paid item must update its existing bank movement, not create a second debit.
          id: existing.ledgerEntryId!,
        };
        // Remove any duplicate movements left by earlier edits, but retain the linked payment.
        onRemoveBankExpense?.({
          sourceHouseholdItemId: existing.id,
          excludeLedgerEntryId: updatedEntry.id,
        });
        nextAccountId = linkedAccount.id;
        nextAccountName = linkedAccount.title;
        nextLedgerEntryId = updatedEntry.id;
        onPostBankExpense(updatedEntry);
      }
    }

    const paidSoFar = existing ? householdPaidTotal(existing) : 0;
    const isNowFull = draftStatus === 'paid' && !needsBankPosting
      ? true
      : Boolean(existing?.payments?.length && (existing?.settledInFull || paidSoFar + 0.0005 >= roundedAmount));
    const record: HouseholdExpenseItem = {
      id: recordId,
      ...(existing?.originalAmount !== undefined && Math.abs(existing.amount - roundedAmount) < 0.0005 ? { originalAmount: existing.originalAmount } : {}),
      month: budgetMonth,
      name,
      category: draftCategory,
      quantity: qty,
      unitPrice: Math.round((roundedAmount / qty) * 1000) / 1000,
      amount: roundedAmount,
      currency: activeCurrency,
      date: itemDate,
      merchant: draftMerchant.trim(),
      status: needsBankPosting ? 'planned' : isNowFull ? 'paid' : 'planned',
      ...(existing?.settledInFull && isNowFull ? { settledInFull: true } : {}),
      source: existing?.source || 'manual',
      notes: draftNotes.trim(),
      ...(existing?.payments?.length ? { payments: existing.payments } : {}),
      ...(nextAccountId ? { accountId: nextAccountId, accountName: nextAccountName, ledgerEntryId: nextLedgerEntryId } : {}),
      updatedAt: new Date().toISOString(),
    };

    persistStore((prev) => ({
      ...prev,
      items: editingId
        ? prev.items.map((item) => (item.id === editingId ? record : item))
        : [record, ...prev.items],
    }));

    setModalOpen(false);
    if (needsBankPosting) {
      const defaultAccount = pickDefaultBankAccount(bankAccounts, {
        preferredCurrency: record.currency || 'KWD',
        preferredCountry: (record.currency || 'KWD').toUpperCase() === 'EGP' ? 'EG' : 'KW',
      });
      const itemCur = (record.currency || 'KWD').toUpperCase();
      const accCur = (defaultAccount?.currency || itemCur).toUpperCase();
      const autoConverted =
        defaultAccount && accCur !== itemCur && egpToKwd && egpToKwd > 0
          ? itemCur === 'EGP' && accCur === 'KWD'
            ? (record.amount * egpToKwd).toFixed(3)
            : itemCur === 'KWD' && accCur === 'EGP'
              ? String(Math.round(record.amount / egpToKwd))
              : ''
          : '';
      setPaymentTarget({
        item: record,
        settlementMode: 'full',
        amount: String(record.amount),
        accountId: defaultAccount?.id ?? '',
        convertedDebitAmount: autoConverted,
        paidDate: itemDate || todayIso(),
        paymentSessionId: `hh-pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        overpayConfirmed: false,
      });
      setNotice(t('تم حفظ البند. أكّد حساب الخصم لتسجيل السداد في البنك.', 'Item saved. Confirm the debit account to post the payment to the bank.'));
      return;
    }
    setNotice(editingId ? t('تم تحديث البند بنجاح.', 'Item updated.') : t('تمت إضافة البند إلى مصاريف البيت.', 'Item added to household expenses.'));
  };

  const openHouseholdGroupPaymentModal = (items: HouseholdExpenseItem[]) => {
    const eligibleItems = items.filter((item) => {
      const remaining = Math.max(0, Number(item.amount) - householdPaidTotal(item));
      return remaining > ((item.currency || 'KWD').toUpperCase() === 'EGP' ? 0.5 : 0.0005);
    });
    if (!eligibleItems.length) return;
    const currencies = new Set(eligibleItems.map((item) => (item.currency || 'KWD').toUpperCase()));
    if (currencies.size !== 1) {
      setNotice(t('لا يمكن سداد مجموعة تحتوي على أكثر من عملة في عملية واحدة.', 'A receipt group with multiple currencies cannot be paid in one operation.'));
      return;
    }
    const currency = [...currencies][0];
    const totalAmount = eligibleItems.reduce((sum, item) => sum + Math.max(0, Number(item.amount) - householdPaidTotal(item)), 0);
    const defaultAccount = pickDefaultBankAccount(bankAccounts, {
      preferredCurrency: currency,
      preferredCountry: currency === 'EGP' ? 'EG' : 'KW',
    });
    const accountCurrency = (defaultAccount?.currency || currency).toUpperCase();
    const convertedDebitAmount = defaultAccount && accountCurrency !== currency && egpToKwd && egpToKwd > 0
      ? currency === 'EGP' && accountCurrency === 'KWD'
        ? (totalAmount * egpToKwd).toFixed(3)
        : currency === 'KWD' && accountCurrency === 'EGP'
          ? String(Math.round(totalAmount / egpToKwd))
          : ''
      : '';
    setGroupPaymentTarget({
      items: eligibleItems,
      totalAmount: Math.round(totalAmount * 1000) / 1000,
      accountId: defaultAccount?.id ?? '',
      convertedDebitAmount,
      paidDate: todayIso(),
      paymentSessionId: `hh-receipt-pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    });
    setNotice('');
  };

  const confirmHouseholdGroupPayment = (event: FormEvent) => {
    event.preventDefault();
    if (!groupPaymentTarget) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(groupPaymentTarget.paidDate)) {
      setNotice(t('أدخل تاريخ السداد الفعلي.', 'Enter the actual payment date.'));
      return;
    }
    const items = groupPaymentTarget.items;
    const currency = (items[0]?.currency || 'KWD').toUpperCase();
    const selectedAccount = groupPaymentTarget.accountId
      ? paymentSourceOptions.find((account) => account.id === groupPaymentTarget.accountId)
      : undefined;
    const selectedCard = selectedAccount?.kind === 'card'
      ? creditCards.find((card) => `credit-card:${card.id}` === selectedAccount.id)
      : undefined;
    let totalDebitInAccountCurrency = groupPaymentTarget.totalAmount;
    if (selectedAccount && selectedAccount.currency.toUpperCase() !== currency) {
      const converted = parseFlexibleNumber(groupPaymentTarget.convertedDebitAmount);
      if (!Number.isFinite(converted) || converted <= 0) {
        setNotice(t(`أدخل قيمة الخصم الفعلية بعملة الحساب (${selectedAccount.currency}).`, `Enter the actual debit amount in the account currency (${selectedAccount.currency}).`));
        return;
      }
      totalDebitInAccountCurrency = converted;
    }
    const accountCurrency = (selectedAccount?.currency || currency).toUpperCase();
    const accountDecimals = accountCurrency === 'KWD' ? 3 : accountCurrency === 'EGP' ? 0 : 2;
    const accountFactor = 10 ** accountDecimals;
    totalDebitInAccountCurrency = Math.round(totalDebitInAccountCurrency * accountFactor) / accountFactor;

    if (selectedCard) {
      const cardStore = readCreditCardStore();
      const outstanding = cardStore.moves
        .filter((move) => move.cardId === selectedCard.id)
        .reduce((sum, move) => sum + (move.kind === 'payment' || move.kind === 'transfer_in' ? -move.amount : move.amount), 0);
      if (totalDebitInAccountCurrency > selectedCard.limit - outstanding + 0.0001) {
        setNotice(t('المبلغ يتجاوز المتاح من الحد الائتماني للبطاقة.', 'Amount exceeds the available credit limit on this card.'));
        return;
      }
    }

    const cardMoves: ReturnType<typeof readCreditCardStore>['moves'] = [];
    const groupPaymentId = groupPaymentTarget.paymentSessionId;
    const ledgerAnchorItem = items[0];
    const receiptTitle = t(
      `فاتورة ${ledgerAnchorItem.merchant || 'مشتريات البيت'}`,
      `Receipt ${ledgerAnchorItem.merchant || 'household purchase'}`,
    );
    let postedEntry: TableLedgerEntry | null = null;

    if (selectedCard) {
      cardMoves.push({
        id: `hh-card-purchase-${groupPaymentId}`,
        cardId: selectedCard.id,
        kind: 'purchase',
        amount: Math.round(totalDebitInAccountCurrency * accountFactor) / accountFactor,
        date: groupPaymentTarget.paidDate,
        note: receiptTitle,
      });
    } else if (selectedAccount && onPostBankExpense) {
      const categories = [...new Set(items.map((item) => {
        const category = allCategories.find((entry) => entry.id === item.category);
        return category ? (rtl ? category.ar : category.en) : t('مصاريف البيت', 'Household expenses');
      }))];
      postedEntry = buildHouseholdExpenseLedgerEntry({
        itemId: ledgerAnchorItem.id,
        paymentId: groupPaymentId,
        month: ledgerAnchorItem.month || month,
        title: receiptTitle,
        categoryLabel: categories.length === 1 ? categories[0] : t('مشتريات متنوعة', 'Mixed household purchases'),
        merchant: ledgerAnchorItem.merchant,
        amountInAccountCurrency: totalDebitInAccountCurrency,
        date: groupPaymentTarget.paidDate,
        account: selectedAccount,
        rtl,
      });
      onPostBankExpense(postedEntry);
    }

    let allocatedDebitSoFar = 0;
    const nextItems = items.map((item, index) => {
      const remaining = Math.max(0, Number(item.amount) - householdPaidTotal(item));
      const itemDebit = index === items.length - 1
        ? Math.max(0, Math.round((totalDebitInAccountCurrency - allocatedDebitSoFar) * accountFactor) / accountFactor)
        : Math.round((totalDebitInAccountCurrency * remaining / groupPaymentTarget.totalAmount) * accountFactor) / accountFactor;
      allocatedDebitSoFar += itemDebit;
      const paymentId = `${groupPaymentId}-${item.id}`;
      const payment = {
        id: paymentId,
        amount: Math.round(remaining * 1000) / 1000,
        accountDebitAmount: itemDebit,
        accountCurrency: selectedAccount?.currency || currency,
        ...(selectedAccount ? { accountId: selectedAccount.id, accountName: selectedAccount.title } : {}),
        paymentMethod: selectedAccount ? 'account' : 'cash',
        date: groupPaymentTarget.paidDate,
        ...(postedEntry && item.id === ledgerAnchorItem.id ? { ledgerEntryId: postedEntry.id } : {}),
        groupPaymentId,
        groupLedgerItemId: ledgerAnchorItem.id,
      };
      return {
        ...item,
        payments: [...(item.payments ?? []), payment],
        date: groupPaymentTarget.paidDate,
        status: 'paid' as const,
        settledInFull: true,
        ...(selectedAccount ? { accountId: selectedAccount.id, accountName: selectedAccount.title } : {}),
        ...(postedEntry && item.id === ledgerAnchorItem.id ? { ledgerEntryId: postedEntry.id } : {}),
        updatedAt: new Date().toISOString(),
      };
    });
    if (selectedCard && cardMoves.length) {
      const cardStore = readCreditCardStore();
      localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({
        ...cardStore,
        moves: [...cardStore.moves, ...cardMoves],
      }));
      window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    }
    const updatedById = new Map(nextItems.map((item) => [item.id, item]));
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) => updatedById.get(item.id) ?? item),
    }));
    setGroupPaymentTarget(null);
    setNotice(
      selectedAccount
        ? t(`تم سداد الفاتورة بالكامل من «${selectedAccount.title}» وتحديث ${nextItems.length} صنف.`, `Receipt fully paid from "${selectedAccount.title}"; ${nextItems.length} items updated.`)
        : t(`تم سداد الفاتورة نقداً وتحديث ${nextItems.length} صنف.`, `Receipt paid in cash; ${nextItems.length} items updated.`),
    );
  };

  const revertHouseholdItem = (targetId: string) => {
    const target = store.items.find((item) => item.id === targetId);
    const groupPaymentIds = new Set((target?.payments ?? []).map((payment) => payment.groupPaymentId).filter((id): id is string => Boolean(id)));
    const groupedItems = store.items.filter((item) =>
      (item.payments ?? []).some((payment) => payment.groupPaymentId && groupPaymentIds.has(payment.groupPaymentId)),
    );
    const affectedIds = new Set([targetId, ...groupedItems.map((item) => item.id)]);
    const ledgerSourceIds = new Set<string>([targetId]);
    groupedItems.forEach((item) => {
      (item.payments ?? []).forEach((payment) => {
        if (payment.groupPaymentId && groupPaymentIds.has(payment.groupPaymentId) && payment.groupLedgerItemId) {
          ledgerSourceIds.add(payment.groupLedgerItemId);
        }
      });
    });
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        affectedIds.has(item.id)
          ? { ...item, status: 'planned', settledInFull: undefined, payments: undefined, accountId: undefined, accountName: undefined, ledgerEntryId: undefined, updatedAt: new Date().toISOString() }
          : item
      ),
    }));
    ledgerSourceIds.forEach((sourceHouseholdItemId) => onRemoveBankExpense?.({ sourceHouseholdItemId }));

    const groupCardMoveIds = new Set<string>();
    groupedItems.forEach((item) => {
      (item.payments ?? []).forEach((payment) => {
        if (
          payment.groupPaymentId &&
          groupPaymentIds.has(payment.groupPaymentId) &&
          payment.accountId?.startsWith('credit-card:')
        ) {
          groupCardMoveIds.add(`hh-card-purchase-${payment.groupPaymentId}`);
        }
      });
    });
    if (groupCardMoveIds.size) {
      const cardStore = readCreditCardStore();
      localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({
        ...cardStore,
        moves: cardStore.moves.filter((move) => !groupCardMoveIds.has(move.id)),
      }));
      window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    }
  };

  const settleHouseholdRemainingInFull = (targetId: string) => {
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === targetId
          ? {
              ...item,
              status: 'paid',
              settledInFull: true,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    }));
    setNotice(
      t(
        'تم اعتماد المدفوع بالكامل وإغلاق المتبقي دون تغيير في رصيد البنك/الكاش.',
        'Paid amount settled in full and remaining balance closed without changing bank/cash balance.',
      ),
    );
  };

  const openHouseholdPaymentModal = (target: HouseholdExpenseItem, overridePaidZero = false) => {
    const paidSoFar = overridePaidZero ? 0 : householdPaidTotal(target);
    const remaining = Math.max(0, Number(target.amount) - paidSoFar);
    const defaultAccount = pickDefaultBankAccount(bankAccounts, {
      preferredCurrency: target.currency || 'KWD',
      preferredCountry: (target.currency || 'KWD').toUpperCase() === 'EGP' ? 'EG' : 'KW',
    });
    const itemCur = (target.currency || 'KWD').toUpperCase();
    const accCur = (defaultAccount?.currency || itemCur).toUpperCase();
    const autoConverted =
      defaultAccount && accCur !== itemCur && egpToKwd && egpToKwd > 0
        ? itemCur === 'EGP' && accCur === 'KWD'
          ? (remaining * egpToKwd).toFixed(3)
          : itemCur === 'KWD' && accCur === 'EGP'
            ? String(Math.round(remaining / egpToKwd))
            : ''
        : '';

    setNotice('');
    setPaymentTarget({
      item: target,
      settlementMode: 'full',
      amount: String(remaining),
      accountId: defaultAccount?.id ?? '',
      convertedDebitAmount: autoConverted,
      paidDate: todayIso(),
      paymentSessionId: `hh-pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      overpayConfirmed: false,
    });
  };

  const toggleItemStatus = (id: string) => {
    const target = store.items.find((item) => item.id === id);
    if (!target) return;
    const paidSoFar = householdPaidTotal(target);
    const remaining = Math.max(0, Number(target.amount) - paidSoFar);
    const isAlreadySettled = Boolean(target.settledInFull || target.status === 'paid' || remaining <= 0.0005);
    if (isAlreadySettled) {
      revertHouseholdItem(id);
      setNotice(t('تم التراجع عن جميع دفعات هذا البند وإعادته لمتوقع.', 'All payments were reversed and the item returned to planned.'));
      return;
    }

    if (paidSoFar > 0.0005) {
      setPartialPromptTarget({
        item: target,
        plannedAmount: Number(target.amount),
        paidSoFar,
        remaining,
      });
      return;
    }

    openHouseholdPaymentModal(target, false);
  };

  const confirmHouseholdPayment = (e: FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const parsedAmount = parseFlexibleNumber(paymentTarget.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setNotice(t('أدخل مبلغاً صحيحاً أكبر من صفر.', 'Enter a valid amount greater than zero.'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentTarget.paidDate)) {
      setNotice(t('أدخل تاريخ السداد الفعلي.', 'Enter the actual payment date.'));
      return;
    }
    const itemCur = (paymentTarget.item.currency || 'KWD').toUpperCase();
    const remainingAmount = Math.max(0, Number(paymentTarget.item.amount) - householdPaidTotal(paymentTarget.item));
    const eps = itemCur === 'EGP' ? 0.5 : 0.0005;
    const overpayDiff = remainingAmount > 0 ? parsedAmount - remainingAmount : 0;
    if (overpayDiff > eps && !paymentTarget.overpayConfirmed) {
      setNotice(
        t(
          'المبلغ المدخل أكبر من المستحق — فعّل خيار اعتماد الزيادة للمتابعة.',
          'Entered amount exceeds remaining balance — check the approval box to proceed.',
        ),
      );
      return;
    }
    const selectedAccount = paymentTarget.accountId
      ? paymentSourceOptions.find((acc) => acc.id === paymentTarget.accountId)
      : undefined;
    const selectedCard = selectedAccount?.kind === 'card'
      ? creditCards.find(card => `credit-card:${card.id}` === selectedAccount.id)
      : undefined;

    let debitInAccCurrency = parsedAmount;
    if (selectedAccount && selectedAccount.currency.toUpperCase() !== itemCur) {
      const parsedConv = parseFlexibleNumber(paymentTarget.convertedDebitAmount);
      if (Number.isFinite(parsedConv) && parsedConv > 0) {
        debitInAccCurrency = parsedConv;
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

    if (selectedCard) {
      const cardStore = readCreditCardStore();
      const outstanding = cardStore.moves
        .filter(move => move.cardId === selectedCard.id)
        .reduce((sum, move) => sum + (move.kind === 'payment' || move.kind === 'transfer_in' ? -move.amount : move.amount), 0);
      if (parsedAmount > selectedCard.limit - outstanding + 0.0001) {
        setNotice(t('المبلغ يتجاوز المتاح من الحد الائتماني للبطاقة.', 'Amount exceeds the available credit limit on this card.'));
        return;
      }
    }

    const roundedItemAmount = Math.round(parsedAmount * 1000) / 1000;
    const duplicatePayment = !paymentTarget.paymentSessionId
      ? (paymentTarget.item.payments ?? []).find(payment =>
          Math.abs(payment.amount - roundedItemAmount) <= 0.0005 &&
          payment.date === paymentTarget.paidDate &&
          (payment.accountId || '') === (selectedAccount?.id || '')
        )
      : undefined;
    const paymentId = paymentTarget.paymentSessionId || duplicatePayment?.id || `hh-payment-${paymentTarget.item.id}-${Date.now()}`;
    let postedEntry: TableLedgerEntry | null = null;
    if (selectedCard) {
      const cardStore = readCreditCardStore();
      const cardMoveId = `hh-card-purchase-${paymentId}`;
      const cardMove = {
        id: cardMoveId,
        cardId: selectedCard.id,
        kind: 'purchase' as const,
        amount: roundedItemAmount,
        date: paymentTarget.paidDate,
        note: `${paymentTarget.item.name}${paymentTarget.item.merchant ? ` · ${paymentTarget.item.merchant}` : ''}`,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({
        ...cardStore,
        moves: [...cardStore.moves.filter(move => move.id !== cardMoveId), cardMove],
      }));
      window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    }

    if (selectedAccount && selectedAccount.kind !== 'card' && onPostBankExpense) {
      const catDef = allCategories.find((cat) => cat.id === paymentTarget.item.category);
      postedEntry = buildHouseholdExpenseLedgerEntry({
        itemId: paymentTarget.item.id,
        paymentId,
        month: paymentTarget.item.month || month,
        title: paymentTarget.item.name,
        categoryLabel: catDef ? (rtl ? catDef.ar : catDef.en) : t('مصاريف البيت', 'Household expenses'),
        merchant: paymentTarget.item.merchant,
        amountInAccountCurrency: debitInAccCurrency,
        date: paymentTarget.paidDate,
        account: selectedAccount,
        rtl,
      });
      onPostBankExpense(postedEntry);
    }

    const payment = { id: paymentId, amount: roundedItemAmount, accountDebitAmount: debitInAccCurrency, accountCurrency: selectedAccount?.currency || itemCur, ...(selectedAccount ? { accountId: selectedAccount.id, accountName: selectedAccount.title } : {}), date: paymentTarget.paidDate, ...(postedEntry ? { ledgerEntryId: postedEntry.id } : {}) };
    const existingPaymentHistory = paymentTarget.item.payments ?? [];
    const paymentHistory = existingPaymentHistory.some(existingPayment => existingPayment.id === paymentId)
      ? existingPaymentHistory.map(existingPayment => existingPayment.id === paymentId ? payment : existingPayment)
      : [...existingPaymentHistory, payment];
    const totalAfter = householdPaidTotal({ ...paymentTarget.item, payments: paymentHistory });
    const isFull = Boolean(paymentTarget.settlementMode === 'full' || totalAfter + 0.0005 >= Number(paymentTarget.item.amount));
    persistStore((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === paymentTarget.item.id
          ? {
              ...item,
              payments: paymentHistory,
              date: paymentTarget.paidDate,
              status: isFull ? 'paid' : 'planned',
              ...(isFull ? { settledInFull: paymentTarget.settlementMode === 'full' || totalAfter + 0.0005 >= Number(item.amount) } : { settledInFull: undefined }),
              accountId: selectedAccount?.id,
              accountName: selectedAccount?.title,
              ledgerEntryId: postedEntry?.id,
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    }));

    setPaymentTarget(null);
    setNotice(
      selectedAccount && postedEntry
        ? t(
            `تم تأكيد السداد وتثبيت حركة المصروف داخل «${selectedAccount.title}».`,
            `Payment confirmed and expense posted inside "${selectedAccount.title}".`,
          )
        : t('تم تحديث حالة السداد في الجدول.', 'Payment status updated in table.'),
    );
  };

  const deleteItem = (id: string) => {
    recordDeletedIds([id]);
    if (onRemoveBankExpense) {
      onRemoveBankExpense({ sourceHouseholdItemId: id });
    }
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
      setNotice(t('لا توجد بنود في الشهر السابق لنسخها.', 'No items in the previous month to copy.'));
      return;
    }
    const existingKeys = new Set(monthItems.map((i) => `${i.name.trim().toLowerCase()}|${i.category}`));
    const toAdd: HouseholdExpenseItem[] = prevItems
      .filter((item) => !existingKeys.has(`${item.name.trim().toLowerCase()}|${item.category}`))
      .map((item, idx) => ({
        ...item,
        id: `hh-copy-${Date.now()}-${idx}`,
        month,
        date: `${month}-${(item.date || '2026-01-05').slice(8, 10)}`,
        status: 'planned',
        updatedAt: new Date().toISOString(),
      }));

    if (!toAdd.length) {
      setNotice(t('جميع بنود الشهر السابق مضافة بالفعل في هذا الشهر.', 'Previous month items are already added.'));
      return;
    }
    persistStore((prev) => ({ ...prev, items: [...toAdd, ...prev.items] }));
    setNotice(t(`تم نسخ ${toAdd.length} بند من الشهر السابق بحالة "متوقع".`, `Copied ${toAdd.length} items from previous month.`));
  };

  // Receipt scanning handler
  const openReceiptScanner = () => {
    setScanError('');
    setScanFileName('');
    setScanPreviewUrl(null);
    setScanMerchant('');
    setScanDate(month === currentHouseholdCycleMonth() ? todayIso() : `${month}-28`);
    setScanBudgetMonth(month);
    setScanCurrency(activeCurrency);
    setScanDiscount('0');
    setScanFinalTotal('');
    setScanItems([]);
    setScannerOpen(true);
  };

  const handleReceiptFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setScanError('');
    setScanFileName(file.name);
    setScanning(true);
    setScanDiscount('0');
    setScanFinalTotal('');
    setScanItems([]);

    try {
      const payload = await fileToBase64Payload(file);
      if (!payload.dataBase64 || payload.dataBase64.length < 32) {
        throw new Error(
          t(
            'تعذر قراءة الملف المرفق أو أنه فارغ. جرّب اختيار ملف أو صورة أخرى.',
            'Could not read the selected file or it is empty. Please try another file.',
          ),
        );
      }
      if (payload.dataBase64.length > 14_000_000) {
        throw new Error(
          t(
            'حجم الفاتورة كبير جداً (الحد الأقصى ~10 ميجابايت). يرجى تصغير حجم الملف أو تصوير الفاتورة مباشرة.',
            'The receipt file is too large (max ~10 MB). Please reduce its size and try again.',
          ),
        );
      }

      setScanPreviewUrl(payload.previewUrl || null);

      const requestBody = {
        mimeType: payload.mimeType,
        dataBase64: payload.dataBase64,
        defaultCurrency: activeCurrency,
      };

      const genericReadError = t(
        'تعذر قراءة الفاتورة حالياً. تأكد من وضوح الملف وحاول مجدداً.',
        'Could not read the receipt. Please try a clearer image or PDF.',
      );

      const parseViaHttpApi = async (accessToken?: string) => {
        const publicBase = Capacitor.isNativePlatform()
          ? (((import.meta.env.VITE_PUBLIC_APP_URL as string | undefined) || 'https://aamaly.vercel.app').replace(/\/+$/, ''))
          : '';
        const endpoint = `${publicBase}/api/parse-receipt`;
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
        });
        const responseData = (await response.json().catch(() => ({}))) as { error?: unknown; message?: unknown };
        if (!response.ok) {
          const serverMsg =
            typeof responseData?.error === 'string' && responseData.error.trim()
              ? responseData.error.trim()
              : typeof responseData?.message === 'string' && responseData.message.trim()
                ? responseData.message.trim()
                : genericReadError;
          throw new Error(serverMsg);
        }
        return responseData;
      };

      let data: unknown;

      if (isSupabaseConfigured) {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session) {
          throw new Error(t('انتهت جلسة الدخول. سجّل الدخول مرة أخرى.', 'Your session expired. Please sign in again.'));
        }

        const { data: fnData, error: fnError } = await supabase.functions.invoke('parse-receipt', {
          body: requestBody,
        });

        if (fnError) {
          const errDetails = await extractSupabaseFunctionError(fnError, genericReadError);
          if (errDetails.isFetchOrNotFound) {
            throw new Error(
              t(
                'تعذر الاتصال بخدمة قراءة الفواتير. تحقق من اتصال الإنترنت وحاول مرة أخرى.',
                'Could not connect to the receipt-reading service. Check your internet connection and try again.',
              ),
            );
          }
          throw new Error(errDetails.message);
        } else {
          data = fnData;
        }
      } else {
        data = await parseViaHttpApi();
      }

      const normalized = normalizeParsedReceipt(data, activeCurrency);
      if (!normalized.items.length) {
        throw new Error(
          t(
            'لم يتم العثور على بنود واضحة داخل الفاتورة. جرّب تصوير الفاتورة بإضاءة أوضح أو إضافة البنود يدوياً.',
            'No clear line items were detected on this receipt. Try a clearer photo or add items manually.',
          ),
        );
      }

      setScanMerchant(normalized.merchant);
      if (normalized.date) {
        setScanDate(normalized.date);
        setScanBudgetMonth(householdCycleMonthForDate(normalized.date));
      }
      const resolvedCur = normalized.currency || activeCurrency;
      setScanCurrency(resolvedCur);
      const decs = resolvedCur === 'KWD' ? 3 : 2;
      setScanDiscount(normalized.discount > 0 ? normalized.discount.toFixed(decs) : '0');
      setScanFinalTotal(normalized.total > 0 ? normalized.total.toFixed(decs) : '');
      const parsedItemsSum = normalized.items.reduce((sum, item) => sum + item.totalPrice, 0);
      const grossScale = normalized.subtotal > parsedItemsSum && parsedItemsSum > 0
        ? normalized.subtotal / parsedItemsSum
        : 1;
      setScanItems(
        normalized.items.map((item, idx) => ({
          ...item,
          id: `scan-${Date.now()}-${idx}`,
          selected: true,
          originalAmount: Math.round(item.totalPrice * grossScale * 1000) / 1000,
        })),
      );
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : t('حدث خطأ أثناء قراءة الفاتورة.', 'An error occurred while reading the receipt.'),
      );
    } finally {
      setScanning(false);
    }
  };

  const updateScanItem = (id: string, patch: Partial<ReviewReceiptItem>) => {
    setScanItems((prev) => {
      const next = prev.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, ...patch };
        const amountChanged = ['totalPrice', 'unitPrice', 'quantity'].some((key) => key in patch);
        return amountChanged
          ? { ...updated, originalAmount: Math.round(Number(updated.totalPrice || 0) * 1000) / 1000 }
          : updated;
      });
      const nextSum = next.filter((i) => i.selected).reduce((s, i) => s + (Number(i.totalPrice) || 0), 0);
      const disc = Math.max(0, parseFlexibleNumber(scanDiscount || 0));
      const decs = (scanCurrency || activeCurrency) === 'KWD' ? 3 : 2;
      setScanFinalTotal(Math.max(0, nextSum - disc).toFixed(decs));
      return next;
    });
  };

  const addBlankScanItem = () => {
    setScanItems((prev) => [
      ...prev,
      {
        id: `scan-manual-${Date.now()}`,
        name: '',
        category: 'groceries',
        quantity: 1,
        unitPrice: 0,
        totalPrice: 0,
        selected: true,
      },
    ]);
  };

  const commitScannedItems = () => {
    const selected = scanItems.filter((item) => item.selected && item.name.trim() && item.totalPrice > 0);
    if (!selected.length) {
      setScanError(t('اختر بنداً واحداً على الأقل بمبلغ صحيح قبل الحفظ.', 'Select at least one valid item to save.'));
      return;
    }

    const effectiveDate = /^\d{4}-\d{2}-\d{2}$/.test(scanDate) ? scanDate : `${month}-05`;
    const targetMonth = /^\d{4}-\d{2}$/.test(scanBudgetMonth) ? scanBudgetMonth : householdCycleMonthForDate(effectiveDate);
    const nowIso = new Date().toISOString();
    const cur = scanCurrency || activeCurrency;
    const decimals = cur === 'KWD' ? 3 : 2;
    const rawSelectedSum = Math.round(selected.reduce((s, i) => s + (Number(i.totalPrice) || 0), 0) * 1000) / 1000;
    const parsedDisc = Math.max(0, parseFlexibleNumber(scanDiscount || 0));
    const parsedFinal = parseFlexibleNumber(scanFinalTotal || 0);
    const targetNet =
      parsedFinal > 0
        ? parsedFinal
        : parsedDisc > 0
          ? Math.max(0, rawSelectedSum - parsedDisc)
          : rawSelectedSum;
    const hasAdjustedNet = Math.abs(targetNet - rawSelectedSum) > (cur === 'KWD' ? 0.001 : 0.01);
    const finalAllocatedItems = hasAdjustedNet
      ? allocateReceiptNetTotal(selected, targetNet, decimals)
      : selected;
    const receiptGroupKeyNotes = [
      scanFileName ? `${t('فاتورة:', 'Receipt:')} ${scanFileName}` : '',
      parsedDisc > 0
        ? `${t('خصم الفاتورة:', 'Receipt discount:')} ${formatAmt(parsedDisc, cur)} ${cur}`
        : hasAdjustedNet
          ? `${t('صافي المدفوع:', 'Net paid:')} ${formatAmt(targetNet, cur)} ${cur}`
          : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const newRecords: HouseholdExpenseItem[] = finalAllocatedItems.map((item, idx) => ({
      id: `hh-rcpt-${Date.now()}-${idx}`,
      ...((Number(selected[idx]?.originalAmount ?? selected[idx]?.totalPrice) > Number(item.totalPrice) + (cur === 'KWD' ? 0.001 : 0.01))
        ? { originalAmount: Math.round(Number(selected[idx]?.originalAmount ?? selected[idx]?.totalPrice) * 1000) / 1000 }
        : {}),
      month: targetMonth,
      name: item.name.trim(),
      category: item.category,
      quantity: item.quantity > 0 ? item.quantity : 1,
      unitPrice: item.unitPrice > 0 ? item.unitPrice : item.totalPrice,
      amount: Math.round(item.totalPrice * 1000) / 1000,
      currency: cur,
      date: effectiveDate,
      merchant: scanMerchant.trim(),
      status: 'planned',
      source: 'receipt',
      notes: receiptGroupKeyNotes,
      updatedAt: nowIso,
    }));

    persistStore((prev) => ({
      ...prev,
      items: [...newRecords, ...prev.items],
    }));

    if (targetMonth !== month) setMonth(targetMonth);
    setScannerOpen(false);
    openHouseholdGroupPaymentModal(newRecords);
  };

  const existingMerchants = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of store.items) {
      const m = (item.merchant || '').trim();
      if (!m || seen.has(m)) continue;
      seen.add(m);
      list.push(m);
    }
    return list;
  }, [store.items]);

  const openRenameGroupModal = (group: {
    key: string;
    kind: HouseholdGroupKind;
    items: HouseholdExpenseItem[];
    title: string;
  }) => {
    setEditingGroup({
      key: group.key,
      kind: group.kind,
      itemIds: group.items.map((item) => item.id),
      title: group.title,
    });
    setGroupTitleDraft(group.title);
  };

  const saveRenamedGroup = (event: FormEvent) => {
    event.preventDefault();
    if (!editingGroup) return;
    const trimmed = groupTitleDraft.trim();
    if (!trimmed) {
      setNotice(t('أدخل اسم عنوان المجموعة أولاً.', 'Enter a group header title first.'));
      return;
    }

    let resolvedNewKey = editingGroup.key;
    persistStore((prev) => {
      const nowIso = new Date().toISOString();
      const result = renameHouseholdGroup({
        allItems: prev.items,
        groupItemIds: editingGroup.itemIds,
        oldGroupKey: editingGroup.key,
        kind: editingGroup.kind,
        newTitle: trimmed,
        groupHeaders: prev.groupHeaders,
      });
      resolvedNewKey = result.newGroupKey;
      const nextGroupHeadersUpdatedAt: Record<string, string> = { ...(prev.groupHeadersUpdatedAt ?? {}) };
      if (resolvedNewKey !== editingGroup.key) {
        delete nextGroupHeadersUpdatedAt[editingGroup.key];
      }
      nextGroupHeadersUpdatedAt[resolvedNewKey] = nowIso;
      return {
        ...prev,
        items: result.items.map((item) =>
          editingGroup.itemIds.includes(item.id) ? { ...item, updatedAt: nowIso } : item,
        ),
        groupHeaders: result.groupHeaders,
        groupHeadersUpdatedAt: nextGroupHeadersUpdatedAt,
      };
    });

    if (resolvedNewKey !== editingGroup.key) {
      setExpandedReceiptGroups((prev) => {
        if (!prev.has(editingGroup.key)) return prev;
        const next = new Set(prev);
        next.delete(editingGroup.key);
        next.add(resolvedNewKey);
        return next;
      });
    }

    setEditingGroup(null);
    setNotice(t(`تم تغيير عنوان المجموعة إلى "${trimmed}".`, `Group header renamed to "${trimmed}".`));
  };

  const toggleGroupExpanded = (groupKey: string) => {
    setExpandedReceiptGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const resolveLedgerIcon = (label: string, category?: string, kind?: 'receipt' | 'merchant') => {
    const text = `${label || ''} ${category || ''}`.toLowerCase();
    if (/co-?op|جمعيه|جمعية|سوبر|ماركت|لولو|lulu|كارفور|carrefour|سلطان|sultan|بقالة|تموين|grocer/.test(text)) {
      if (kind === 'merchant') return <FolderOpen size={17} />;
      return <ShoppingCart size={17} />;
    }
    if (/مخبز|خبز|فطير|جاتو|كيك|معجنات|bakery/.test(text)) {
      return <Croissant size={17} />;
    }
    if (/افارول|بيبي|بيبى|اطفال|أطفال|ملابس|قميص|بنطلون|تيشيرت|shirt|baby|kids/.test(text)) {
      return <Shirt size={17} />;
    }
    if (/فاشن|fashion|مول|mall|حذاء|شنطة|تسوق|shop|store/.test(text)) {
      return <ShoppingBag size={17} />;
    }
    if (/اوريدو|أوريدو|ooredoo|زين|zain|stc|انترنت|إنترنت|اتصالات|تليفون|جوال|wifi|mobile/.test(text)) {
      return <Radio size={17} />;
    }
    if (/بنزين|وقود|سيارة|صيانة|غسيل|car|fuel|petrol/.test(text) || category === 'car') {
      return <Car size={17} />;
    }
    if (/صيدلية|دواء|علاج|طبيب|صحة|health|pharm/.test(text) || category === 'health') {
      return <HeartPulse size={17} />;
    }
    if (category === 'household') {
      return <Home size={17} />;
    }
    if (kind === 'merchant') return <FolderOpen size={17} />;
    return <Receipt size={17} />;
  };

  const renderHouseholdExpenseRow = (
    item: HouseholdExpenseItem,
    receiptGroupItems?: HouseholdExpenseItem[],
    isChild = false,
  ) => {
    const paidAmount = householdPaidTotal(item);
    const isPaid = Boolean(item.settledInFull || item.status === 'paid' || paidAmount + 0.0005 >= Number(item.amount));
    const isPartial = paidAmount > 0.0005 && !isPaid;
    const remainingAmt = isPaid ? 0 : Math.max(0, Number(item.amount) - paidAmount);
    const curUnit = item.currency === 'KWD' ? t('د.ك', 'KWD') : item.currency === 'EGP' ? t('ج.م', 'EGP') : item.currency;
    const displayAmt = (isPaid || isPartial) && paidAmount > 0.0005 ? paidAmount : Number(item.amount);
    const discountMatch = item.notes?.match(/(?:خصم الفاتورة|Receipt discount)\s*[:：]\s*([\d.,]+)/i);
    const receiptDiscount = discountMatch ? Math.max(0, parseFlexibleNumber(discountMatch[1])) : 0;
    const receiptNetTotal = (receiptGroupItems ?? []).reduce((sum, receiptItem) => sum + Number(receiptItem.amount || 0), 0);
    const derivedOriginalAmount = item.originalAmount ?? (
      receiptDiscount > 0 && receiptNetTotal > 0
        ? Math.round((Number(item.amount) + receiptDiscount * Number(item.amount) / receiptNetTotal) * 1000) / 1000
        : undefined
    );
    const paymentSources = [...new Set([
      ...(item.payments ?? []).map(payment => payment.accountName || ''),
      item.accountName || '',
    ].map(value => value.trim()).filter(Boolean))];
    const paymentSourceLabel = paymentSources.length
      ? paymentSources.join(' · ')
      : item.status === 'paid' ? t('غير محدد', 'Not specified') : '—';

    const metaParts = [
      item.date || null,
      getCategoryLabel(item.category),
      String(item.quantity || 1),
      !isChild && item.merchant ? item.merchant : null,
    ].filter(Boolean);

    return (
      <div
        key={item.id}
        className={`hh-ledger-card ${isChild ? 'is-child' : 'is-item'}`}
      >
        {/* Col 1: Item & Details */}
        <div className="hh-col-details">
          <span className="hh-row-icon" aria-hidden="true">
            {resolveLedgerIcon(`${item.name} ${item.merchant || ''}`, item.category)}
          </span>
          <div className="hh-row-text">
            <strong className="hh-row-title">{item.name}</strong>
            <span className="hh-row-meta">{metaParts.join(' · ')}</span>
            {derivedOriginalAmount !== undefined && derivedOriginalAmount > Number(item.amount) + 0.0005 && (
              <span className="hh-row-discount-note">
                {t('الأصل:', 'Orig:')} <span dir="ltr">{formatAmt(derivedOriginalAmount, item.currency)} {item.currency}</span>
              </span>
            )}
          </div>
        </div>

        {/* Col 2: Payment source / Qty */}
        <div className="hh-col-source">
          <span>{paymentSourceLabel}</span>
        </div>

        {/* Col 3: Amount & Actions */}
        <div className="hh-col-amount-actions">
          <button
            type="button"
            className={`hh-amt-pill ${isPaid ? 'is-paid' : isPartial ? 'is-partial' : 'is-planned'}`}
            onClick={() => toggleItemStatus(item.id)}
            aria-pressed={isPaid}
            title={t('اضغط لتغيير حالة الدفع', 'Tap to toggle payment status')}
          >
            <span className="hh-amt-val" dir="ltr">
              {formatAmt(displayAmt, item.currency)} {item.currency}
            </span>
            <span className="hh-amt-state">
              {isPaid
                ? t('✓ مدفوع', '✓ Paid')
                : isPartial
                  ? t(`متبقي ${formatAmt(remainingAmt, item.currency)} ${curUnit}`, `Left ${formatAmt(remainingAmt, item.currency)}`)
                  : t('متوقع', 'Planned')}
            </span>
          </button>

          <div className="hh-row-actions">
            <button
              type="button"
              className="hh-sq-btn"
              onClick={() => openEditModal(item)}
              aria-label={t('تعديل', 'Edit')}
              title={t('تعديل', 'Edit')}
            >
              <Pencil size={15} />
            </button>
            <button
              type="button"
              className="hh-sq-btn is-danger"
              onClick={() => deleteItem(item.id)}
              aria-label={t('حذف', 'Delete')}
              title={t('حذف', 'Delete')}
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const exportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    setExportPdfNotice(t('جاري تجهيز ملف PDF…', 'Preparing PDF…'));
    try {
    const summaryMetrics: StyledPdfSummaryMetric[] = [
      { label: t('ميزانية البيت الشهرية', 'Monthly budget'), value: `${formatAmt(kpis.budget, activeCurrency)} ${activeCurrency}`, tone: 'bronze' },
      { label: t('إجمالي المصروف الفعلي', 'Total spent'), value: `${formatAmt(kpis.totalPaid, activeCurrency)} ${activeCurrency}`, tone: 'ink' },
      { label: t('مصاريف السيارة والوقود', 'Car & fuel'), value: `${formatAmt(kpis.carTotal, activeCurrency)} ${activeCurrency}`, tone: 'bronze' },
      { label: t('المتبقي من الميزانية', 'Remaining'), value: `${formatAmt(kpis.remaining, activeCurrency)} ${activeCurrency}`, tone: kpis.remaining >= 0 ? 'green' : 'red' },
    ];
    const reportItems: HouseholdReportItemInput[] = monthItems.map((item) => {
      const amountValue = toActiveCurrency(item.amount, item.currency);
      const paidValue = toActiveCurrency(householdPaidTotal(item), item.currency);
      const original = (item.currency || activeCurrency).toUpperCase() !== activeCurrency.toUpperCase()
        ? `\n${formatAmt(item.amount, item.currency)} ${item.currency}`
        : '';
      return {
        name: item.name,
        categoryId: item.category,
        categoryLabel: getCategoryLabel(item.category),
        merchant: item.merchant,
        quantity: item.quantity || 1,
        date: item.date,
        amountText: `${formatAmt(amountValue, activeCurrency)} ${activeCurrency}${original}`,
        amountValue,
        paidValue,
        statusLabel: item.status === 'paid'
          ? t('مدفوع', 'Paid')
          : paidValue > 0
            ? t('جزئي', 'Partial')
            : t('متوقع', 'Planned'),
        paid: item.status === 'paid',
      };
    });
      const { blob, pageImages } = await buildHouseholdExpensesReportPdf({
        title: t('تقرير مصاريف البيت والسيارة', 'Household & Car Expenses Report'),
        subtitle: formatMonthLabel(month),
        summaryMetrics,
        items: reportItems,
        currency: activeCurrency,
        formatAmount: (value) => formatAmt(value, activeCurrency),
        rtl,
      });
      setExportPdfNotice(t('تم تجهيز التقرير، جارٍ حفظه وفتحه…', 'Report ready. Saving and opening…'));
      await shareOrDownloadBlob(
        blob,
        `household-expenses-${month}.pdf`,
        t('تقرير مصاريف البيت والسيارة (PDF)', 'Household & Car Expenses PDF'),
        pageImages,
      );
      setExportPdfNotice('');
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error ?? '');
      setExportPdfNotice(
        t('فشل تصدير PDF: ', 'PDF export failed: ') + (detail || t('سبب غير معروف', 'Unknown error')),
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const exportExcel = async () => {
    try {
      const blob = await buildStyledSheetsExcelBlob({
        rtl,
        sheets: [
          {
            name: t('مصاريف البيت', 'Household'),
            title: t('جدول مصاريف البيت والسيارة', 'Household & Car Expenses'),
            subtitle: formatMonthLabel(month),
            headers: [
              t('البند', 'Item'),
              t('التصنيف', 'Category'),
              t('المتجر / المحطة', 'Merchant'),
              t('الكمية', 'Qty'),
              t('التاريخ', 'Date'),
              t('المبلغ', 'Amount'),
              t('العملة', 'Currency'),
              t('الحالة', 'Status'),
              t('المصدر', 'Source'),
            ],
            rows: monthItems.map((item) => [
              item.name,
              getCategoryLabel(item.category),
              item.merchant || '—',
              item.quantity || 1,
              item.date || '—',
              item.amount,
              item.currency,
              item.status === 'paid' ? t('مدفوع', 'Paid') : t('متوقع', 'Planned'),
              item.source === 'receipt' ? t('فاتورة ممسوحة', 'Scanned receipt') : t('يدوي', 'Manual'),
            ]),
            totalsRow: [
              t('الإجمالي', 'Total'),
              '',
              '',
              '',
              '',
              Math.round(kpis.totalLogged * 1000) / 1000,
              activeCurrency,
              `${kpis.usedPct}%`,
              '',
            ],
            statusColIndex: 7,
          },
        ],
      });
      await shareOrDownloadBlob(
        blob,
        `household-expenses-${month}.xlsx`,
        t('جدول مصاريف البيت والسيارة (Excel)', 'Household & Car Expenses Excel'),
      );
    } catch {
      setNotice(t('تعذر تصدير ملف Excel حالياً. حاول مرة أخرى.', 'Could not export Excel right now. Please try again.'));
    }
  };

  const scanSelectedTotal = useMemo(
    () => scanItems.filter((i) => i.selected).reduce((sum, i) => sum + (Number(i.totalPrice) || 0), 0),
    [scanItems],
  );

  return (
    <section className="aw-workspace aw-salary sp-salary-screen tr-tracker-screen" dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sp-hero">
        <div className="sp-hero-copy">
          <span className="sp-hero-eyebrow">{t('ميزانية المنزل والسيارة', 'HOUSEHOLD & CAR BUDGET')}</span>
          <div className="sp-hero-title-row">
            <span className="sp-hero-icon" aria-hidden="true">
              <Home size={20} strokeWidth={2.1} />
            </span>
            <h1>{t('مصاريف البيت والسيارة', 'Household & Car')}</h1>
          </div>
          <p>
            {t(
              'تابع مصروف البيت ومصاريف السيارة الشهرية بنداً ببند، أو صوّر أي فاتورة أو ارفع PDF ليقوم النظام بقراءتها وتبنيدها تلقائياً.',
              'Track household groceries and monthly car expenses item by item, or scan any photo/PDF receipt for automatic itemization.',
            )}
          </p>
        </div>
        <div className="tr-hero-actions">
          <button type="button" className="sp-hero-cta" onClick={openReceiptScanner}>
            <Camera size={18} strokeWidth={2.2} />
            <span>{t('مسح فاتورة (كاميرا / PDF)', 'Scan receipt (Camera / PDF)')}</span>
          </button>
          <button type="button" className="tr-secondary-cta" onClick={() => openAddModal()}>
            <CirclePlus size={16} />
            <span>{t('إضافة بند يدوي', 'Add manual item')}</span>
          </button>
          <button type="button" className="tr-secondary-cta" onClick={openBudgetEditor}>
            <Pencil size={15} />
            <span>{t('تعديل الميزانية', 'Edit budget')}</span>
          </button>
        </div>
      </header>

      {notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}

      <HomeRequests language={language} />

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
                {monthItems.length} {t('بند مسجل', 'logged items')}
                {kpis.receiptCount > 0 ? ` · ${kpis.receiptCount} ${t('من الفواتير', 'from receipts')}` : ''}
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
        {detectedBudget.matchedTitles.length > 0 && isUsingSalaryAutoBudget && (
          <p className="tr-autodetect-hint">
            {t(
              `ميزانية الشهر مرتبطة بالمبلغ المخطط في جدول الراتب (${formatAmt(detectedBudget.totalBudget, 'KWD')} KWD). تسجيل المصروفات الفعلية لا يغيّر الميزانية.`,
              `Monthly budget is linked to the planned Salary Plan amount (${formatAmt(detectedBudget.totalBudget, 'KWD')} KWD). Recording actual expenses does not change the budget.`,
            )}
          </p>
        )}
        {detectedBudget.matchedTitles.length === 0 && isUsingSalaryAutoBudget && detectedBudget.candidates.length > 0 && (
          <p className="tr-autodetect-hint">
            {t(
              'لم يتم العثور على بند باسم "مصروفات البيت" في جدول الراتب لهذا الشهر. اضغط "تعديل الميزانية" لاختيار البند المرتبط من جدول الراتب.',
              'No "Household expenses" row was auto-matched in this month’s Salary Plan. Open "Edit budget" to link the matching Salary Plan row.',
            )}
          </p>
        )}
      </div>

      {/* 2x2 KPI Grid */}
      <div className="sp-kpi-grid">
        <article className="sp-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('ميزانية البيت الشهرية', 'Monthly budget')}</span>
            <span className="sp-kpi-currency">{activeCurrency}</span>
          </div>
          <strong className="sp-kpi-value">{formatAmt(kpis.budget, activeCurrency)}</strong>
          <span className="sp-kpi-sub">
            {isUsingSalaryAutoBudget && detectedBudget.matchedTitles.length > 0
              ? t(
                  `${detectedBudget.usingActual ? 'فعلي من جدول الراتب' : 'متوقع من جدول الراتب'} · المصروف ${kpis.usedPct}%`,
                  `${detectedBudget.usingActual ? 'Actual · Salary Plan' : 'Expected · Salary Plan'} · ${kpis.usedPct}% spent`,
                )
              : t(`المصروف منه ${kpis.usedPct}%`, `${kpis.usedPct}% spent`)}
          </span>
        </article>

        <article className="sp-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('إجمالي المصروف الفعلي', 'Total spent')}</span>
            <span className="sp-kpi-currency">{activeCurrency}</span>
          </div>
          <strong className="sp-kpi-value">{formatAmt(kpis.totalPaid, activeCurrency)}</strong>
          <span className="sp-kpi-sub">
            {t('مصاريف البيت:', 'Home:')} {formatAmt(kpis.homeOnlyTotal, activeCurrency)}
          </span>
        </article>

        <article className="sp-kpi-card tr-car-kpi-card">
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">
              <Car size={15} style={{ display: 'inline', verticalAlign: '-2px', marginInlineEnd: 5 }} />
              {t('مصاريف السيارة الشهرية', 'Monthly car expenses')}
            </span>
            <span className="sp-kpi-currency">{activeCurrency}</span>
          </div>
          <strong className="sp-kpi-value">{formatAmt(kpis.carTotal, activeCurrency)}</strong>
          <span className="sp-kpi-sub">
            {kpis.carCount} {t('حركة (بنزين / صيانة / غسيل)', 'entries (fuel / service)')}
          </span>
        </article>

        <article className={'sp-kpi-card ' + (kpis.remaining >= 0 ? 'is-net-good' : 'is-net-bad')}>
          <div className="sp-kpi-head">
            <span className="sp-kpi-label">{t('المتبقي من الميزانية', 'Remaining budget')}</span>
            <span className="sp-kpi-currency">{activeCurrency}</span>
          </div>
          <strong className={'sp-kpi-value ' + (kpis.remaining >= 0 ? 'is-good' : 'is-bad')}>
            {formatAmt(kpis.remaining, activeCurrency)}
          </strong>
          <span className="sp-kpi-sub">
            {kpis.remaining >= 0 ? t('ضمن الميزانية المحددة', 'Within budget') : t('تجاوز الميزانية', 'Over budget')}
          </span>
        </article>
      </div>

      {/* Category Breakdown & Filter Card */}
      <article className="sp-cashflow-card">
        <div className="sp-cashflow-head">
          <div>
            <h2>{t('توزيع المصروفات حسب الفئة', 'Spending by category')}</h2>
            <p className="sp-cashflow-sub">
              {t(
                'اضغط على أي فئة (مثل التموين أو السيارة) لتصفية الجدول أدناه ومعرفة مصروفها الشهري.',
                'Tap any category (such as groceries or car) to filter the table below.',
              )}
            </p>
          </div>
          <strong className="tr-pct-readout">{kpis.usedPct}%</strong>
        </div>
        <div className="tr-progress-track" role="progressbar" aria-valuenow={kpis.usedPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="tr-progress-fill" style={{ width: `${Math.min(100, kpis.usedPct)}%` }} />
        </div>
        <div className="tr-cat-header-bar">
          <span className="tr-cat-header-title">{t('تصنيفات مصاريف البيت', 'Expense categories')}</span>
          <button
            type="button"
            className="tr-cat-add-btn"
            onClick={() => {
              setAddingCategoryInCard((v) => !v);
              setNewCategoryDraft('');
            }}
          >
            <FolderPlus size={14} />
            <span>{t('إضافة تصنيف جديد', 'Add category')}</span>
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
              placeholder={t('اسم التصنيف الجديد (مثال: مطاعم، ألعاب أطفال، اشتراكات...)', 'New category name...')}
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

        <div className="tr-cat-summary-grid">
          <button
            type="button"
            className={'tr-cat-summary-item' + (categoryFilter === 'all' ? ' is-active' : '')}
            onClick={() => setCategoryFilter('all')}
          >
            <span>{t('الكل (البيت + السيارة)', 'All (Home + Car)')}</span>
            <strong>{formatAmt(kpis.totalLogged, activeCurrency)} {activeCurrency}</strong>
          </button>
          {categoryBreakdown
            .filter((cat) => cat.isCustom || cat.count > 0 || cat.id === 'car' || cat.id === 'groceries')
            .map((cat) => (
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
                  <strong>{formatAmt(cat.total, activeCurrency)} {activeCurrency}</strong>
                </button>
                {cat.isCustom && (
                  <button
                    type="button"
                    className="tr-cat-del-btn"
                    title={t('حذف هذا التصنيف المخصص', 'Delete custom category')}
                    aria-label={t('حذف التصنيف', 'Delete category')}
                    onClick={() => handleDeleteCustomCategory(cat.id)}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}
        </div>
      </article>

      {/* Quick add chips */}
      <div className="tr-quick-chips" aria-label={t('إضافة سريعة', 'Quick add')}>
        <span className="tr-quick-label">{t('إضافة سريعة:', 'Quick add:')}</span>
        {QUICK_ITEMS.map((item) => (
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

      {/* Main Salary-style Itemized Table */}
      <section className="sp-budget-section" aria-label={t('جدول بنود مصاريف البيت والسيارة', 'Household & car itemized table')}>
        <div className="sp-budget-head">
          <div className="sp-budget-title-group">
            <span className="sp-budget-kicker">{t('تفاصيل المشتريات والسيارة', 'ITEMIZED TRACKING')}</span>
            <h2>{t('جدول مصاريف البيت والسيارة', 'Household & Car Ledger')}</h2>
            <span className="sp-budget-brand">
              {formatMonthLabel(month)}
              {categoryFilter !== 'all' ? ` · ${getCategoryLabel(categoryFilter)}` : ''}
            </span>
          </div>
          <div className="sp-budget-tools">
            <div className="sp-budget-exports">
              <button type="button" className="sp-export-btn" onClick={() => void exportPdf()} disabled={isExportingPdf}>
                <FileText size={14} />
                <span>{isExportingPdf ? t('جاري التجهيز…', 'Preparing…') : 'PDF'}</span>
              </button>
              <button type="button" className="sp-export-btn" onClick={() => void exportExcel()}>
                <Download size={14} />
                <span>Excel</span>
              </button>
              {exportPdfNotice && (
                <div className="aw-notice" role="status" aria-live="polite" style={{ marginTop: 8, overflowWrap: 'anywhere' }}>
                  {exportPdfNotice}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="tr-month-range-filters" style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap',margin:'8px 0'}} aria-label={t('تصفية نطاق الشهور', 'Filter month range')}>
          <label style={{display:'flex',alignItems:'center',gap:5,fontSize:12}}>{t('من', 'From')} <input type="month" style={{width:132,padding:'5px 7px',fontSize:12}} value={tableStartMonth} onChange={e => setTableStartMonth(e.target.value)} /></label>
          <label style={{display:'flex',alignItems:'center',gap:5,fontSize:12}}>{t('إلى', 'To')} <input type="month" style={{width:132,padding:'5px 7px',fontSize:12}} value={tableEndMonth} onChange={e => setTableEndMonth(e.target.value)} /></label>
          {visibleItems.length > 0 && (
            <button
              type="button"
              className="aw-secondary"
              onClick={toggleAllGroups}
              disabled={collapsibleGroupKeys.length === 0}
              title={collapsibleGroupKeys.length === 0
                ? t('لا توجد مجموعات قابلة للفتح في النطاق الحالي', 'No collapsible groups in the current range')
                : undefined}
            >
              {allGroupsExpanded ? <Minus size={14} /> : <Plus size={14} />}
              <span>{allGroupsExpanded
                ? t('طي كل المجموعات', 'Collapse all groups')
                : t('فتح كل المجموعات', 'Expand all groups')}</span>
            </button>
          )}
        </div>
        {visibleItems.length === 0 ? (
          <div className="tr-empty-state">
            <h3>{t('لا توجد بنود مسجلة في هذا العرض', 'No items recorded in this view')}</h3>
            <p>
              {t(
                'صوّر فاتورة الجمعية أو محطة الوقود أو ارفع ملف PDF ليقرأ النظام كل صنف (زيت، سكر، بنزين...) تلقائياً، أو أضف البند يدوياً.',
                'Snap a supermarket or fuel receipt photo, upload a PDF, or add an item manually.',
              )}
            </p>
            <div className="tr-empty-actions">
              <button type="button" className="aw-primary" onClick={openReceiptScanner}>
                <Camera size={16} />
                <span>{t('مسح فاتورة (كاميرا / PDF)', 'Scan receipt (Camera / PDF)')}</span>
              </button>
              <button type="button" className="aw-secondary" onClick={() => openAddModal()}>
                <CirclePlus size={16} />
                <span>{t('إضافة بند يدوي', 'Add manually')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="hh-ledger-shell">
            {/* Dark Navy 3-Column Header Bar */}
            <div className="hh-ledger-head" role="row">
              <span className="hh-head-details">{t('البند والتفاصيل', 'Item & Details')}</span>
              <span className="hh-head-source">{t('جهة الدفع / الكمية', 'Payment / Qty')}</span>
              <span className="hh-head-amount">{t('المبلغ والإجراء', 'Amount & Action')}</span>
            </div>

            {/* Stacked Rounded Ledger Cards */}
            <div className="hh-ledger-list">
              {displayRows.map((row) => {
                if (row.type === 'item') return renderHouseholdExpenseRow(row.item);

                const expanded = expandedReceiptGroups.has(row.key);
                const total = row.items.reduce(
                  (sum, item) => sum + toActiveCurrency(item.amount, item.currency),
                  0,
                );
                const isReceiptGroup = row.kind === 'receipt';
                const hasUnpaidItems = isReceiptGroup && row.items.some(
                  (item) =>
                    Number(item.amount) - householdPaidTotal(item) >
                    ((item.currency || 'KWD').toUpperCase() === 'EGP' ? 0.5 : 0.0005),
                );
                const groupSources = [
                  ...new Set(
                    row.items
                      .flatMap((item) => [
                        ...(item.payments ?? []).map((payment) => payment.accountName || ''),
                        item.accountName || '',
                      ])
                      .map((value) => value.trim())
                      .filter(Boolean),
                  ),
                ];
                const groupSourceLabel = groupSources.length ? groupSources.join(' · ') : '—';
                const groupMeta = `${row.dateLabel} · ${isReceiptGroup ? t('فاتورة', 'Receipt') : t('مجموعة', 'Group')} · ${t(`صنف ${row.items.length}`, `${row.items.length} items`)}`;

                return (
                  <Fragment key={row.key}>
                    <div className={`hh-ledger-group-wrap ${expanded ? 'is-expanded' : ''}`}>
                      <div className={`hh-ledger-card is-group ${expanded ? 'is-expanded' : ''}`}>
                        {/* Col 1: Group Icon + Title + Meta */}
                        <button
                          type="button"
                          className="hh-col-details hh-group-trigger"
                          onClick={() => toggleGroupExpanded(row.key)}
                          aria-expanded={expanded}
                        >
                          <span className="hh-row-icon" aria-hidden="true">
                            {resolveLedgerIcon(row.title, row.items[0]?.category, row.kind)}
                          </span>
                          <div className="hh-row-text">
                            <strong className="hh-row-title">{row.title}</strong>
                            <span className="hh-row-meta">{groupMeta}</span>
                          </div>
                        </button>

                        {/* Col 2: Payment Source(s) */}
                        <div className="hh-col-source">
                          <span>{groupSourceLabel}</span>
                        </div>

                        {/* Col 3: Total Amount + Expand/Edit Square Buttons */}
                        <div className="hh-col-amount-actions">
                          <div className="hh-group-amt-stack">
                            <strong className="hh-group-amt" dir="ltr">
                              {formatAmt(total, activeCurrency)} {activeCurrency}
                            </strong>
                            {hasUnpaidItems && (
                              <button
                                type="button"
                                className="hh-pay-group-btn"
                                onClick={() => openHouseholdGroupPaymentModal(row.items)}
                              >
                                <Check size={12} />
                                <span>{t('سداد الفاتورة', 'Pay receipt')}</span>
                              </button>
                            )}
                          </div>

                          <div className="hh-row-actions">
                            <button
                              type="button"
                              className="hh-sq-btn"
                              onClick={() => toggleGroupExpanded(row.key)}
                              aria-label={expanded ? t('طي المجموعة', 'Collapse group') : t('فتح المجموعة', 'Expand group')}
                              aria-expanded={expanded}
                            >
                              {expanded ? <Minus size={15} /> : <Plus size={15} />}
                            </button>
                            <button
                              type="button"
                              className="hh-sq-btn"
                              onClick={() => openRenameGroupModal(row)}
                              aria-label={t('تعديل عنوان المجموعة', 'Rename group header')}
                              title={t('تعديل عنوان المجموعة', 'Rename group header')}
                            >
                              <Pencil size={15} />
                            </button>
                          </div>
                        </div>
                      </div>

                      {expanded && (
                        <div className="hh-ledger-children">
                          {row.items.map((item) => renderHouseholdExpenseRow(item, row.items, true))}
                        </div>
                      )}
                    </div>
                  </Fragment>
                );
              })}

              {/* Summary Footer Card */}
              <div className="hh-ledger-total-card">
                <div className="hh-total-label">
                  <strong>{t('إجمالي البنود المعروضة', 'Total shown')}</strong>
                  <span>
                    {visibleItems.length} {t('بند', 'items')} · {kpis.usedPct}%
                  </span>
                </div>
                <strong className="hh-total-amount" dir="ltr">
                  {formatAmt(
                    visibleItems.reduce((sum, item) => sum + toActiveCurrency(item.amount, item.currency), 0),
                    activeCurrency,
                  )}{' '}
                  {activeCurrency}
                </strong>
              </div>
            </div>
          </div>
        )}
        <p className="sp-budget-note">
          {t(
            'اضغط ضغطة واحدة على خلية المبلغ لتأكيد الدفع أو تغييره إلى متوقع. يمكنك مسح فواتير الجمعية والسوبر ماركت والبنزين بالكاميرا أو PDF.',
            'Tap any amount cell once to toggle paid status. Scan grocery, market, or fuel receipts via camera or PDF.',
          )}
        </p>
      </section>

      {/* Edit Budget Modal */}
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
                <span className="aw-eyebrow">{t('ميزانية الشهر', 'MONTHLY BUDGET')}</span>
                <h2>{t('ميزانية مصاريف البيت والسيارة · ', 'Household budget · ')}{formatMonthLabel(month)}</h2>
              </div>
              <button type="button" onClick={() => setEditingBudget(false)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            {detectedBudget.candidates.length > 0 && (
              <div className="tr-salary-link-box">
                <span className="tr-salary-link-title">
                  {t('البنود المسحوبة تلقائياً من جدول الراتب لهذا الشهر:', 'Linked Salary Plan rows for this month:')}
                </span>
                <div className="tr-salary-link-list">
                  {detectedBudget.candidates.map((cand) => {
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
                        <strong dir="ltr">{formatAmt(cand.amountKwd, 'KWD')} KWD</strong>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="aw-form-grid">
              <label>
                {t('إجمالي ميزانية البيت (شاملة السيارة)', 'Total monthly budget (incl. car)')}
                <input
                  type="text"
                  inputMode="decimal"
                  value={budgetAmountDraft}
                  onChange={(e) => setBudgetAmountDraft(e.target.value)}
                  placeholder="250"
                />
              </label>
              <label>
                {t('العملة', 'Currency')}
                <select value={budgetCurrencyDraft} onChange={(e) => setBudgetCurrencyDraft(e.target.value)}>
                  <option value="KWD">KWD</option>
                  <option value="EGP">EGP</option>
                  <option value="SAR">SAR</option>
                  <option value="AED">AED</option>
                  <option value="USD">USD</option>
                </select>
              </label>
            </div>
            <label>
              {t('الحد الشهري المقترح لمصاريف السيارة (اختياري)', 'Target monthly car budget (optional)')}
              <input
                type="text"
                inputMode="decimal"
                value={carBudgetDraft}
                onChange={(e) => setCarBudgetDraft(e.target.value)}
                placeholder="45"
              />
            </label>
            <footer>
              {!isUsingSalaryAutoBudget && detectedBudget.totalBudget > 0 && (
                <button type="button" className="aw-secondary" onClick={syncBudgetFromSalaryPlan}>
                  {t('سحب تلقائي من جدول الراتب', 'Auto-sync from Salary Plan')}
                </button>
              )}
              <button type="button" className="aw-secondary" onClick={() => setEditingBudget(false)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                <span>{t('حفظ الميزانية', 'Save budget')}</span>
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* Manual Item Add / Edit Modal */}
      {modalOpen && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form className="aw-modal" onSubmit={saveManualItem} noValidate dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{t('مصروف منزلي / سيارة', 'HOUSEHOLD / CAR ITEM')}</span>
                <h2>{editingId ? t('تعديل البند', 'Edit item') : t('إضافة بند جديد', 'Add expense item')}</h2>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            <label>
              {t('المصروف يخص شهر', 'Expense budget month')}
              <input type="month" value={draftBudgetMonth} onChange={(e) => setDraftBudgetMonth(e.target.value)} />
            </label>
            <label>
              {t('اسم الصنف / البند', 'Item name')}
              <input
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder={t('مثال: زيت عافية 1.5 لتر، سكر، بنزين خصوصي...', 'e.g. Cooking oil, sugar, petrol...')}
                autoFocus
              />
            </label>
            <div className="aw-form-grid">
              <label>
                <span className="tr-modal-cat-label-row">
                  <span>{t('التصنيف', 'Category')}</span>
                  <button
                    type="button"
                    className="tr-cat-inline-link"
                    onClick={() => {
                      setAddingCategoryInModal((v) => !v);
                      setNewCategoryDraft('');
                    }}
                  >
                    + {t('تصنيف جديد', 'New category')}
                  </button>
                </span>
                <select
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value)}
                >
                  {allCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {rtl ? (cat.examples ? `${cat.ar} (${cat.examples})` : cat.ar) : cat.en}
                    </option>
                  ))}
                </select>
                {addingCategoryInModal && (
                  <div className="tr-cat-add-row is-compact">
                    <input
                      type="text"
                      value={newCategoryDraft}
                      onChange={(e) => setNewCategoryDraft(e.target.value)}
                      placeholder={t('اسم التصنيف الجديد...', 'New category name...')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomCategory(newCategoryDraft, true);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="aw-primary"
                      onClick={() => handleAddCustomCategory(newCategoryDraft, true)}
                    >
                      <Check size={14} />
                    </button>
                  </div>
                )}
              </label>
              <label>
                {t('الكمية', 'Quantity')}
                <input
                  type="text"
                  inputMode="decimal"
                  value={draftQuantity}
                  onChange={(e) => setDraftQuantity(e.target.value)}
                  placeholder="1"
                />
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {t(`المبلغ الإجمالي (${activeCurrency})`, `Total amount (${activeCurrency})`)}
                <input
                  type="text"
                  inputMode="decimal"
                  value={draftAmount}
                  onChange={(e) => setDraftAmount(e.target.value)}
                  placeholder="0.000"
                />
              </label>
              <label>
                {t('المتجر / المجموعة (اختياري)', 'Store / group (optional)')}
                <input
                  list="household-merchant-suggestions"
                  value={draftMerchant}
                  onChange={(e) => setDraftMerchant(e.target.value)}
                  placeholder={t('مثال: البقالة، الجمعية، لولو، محطة ألفا', 'e.g. Grocery, Co-op, Fuel station')}
                />
                <datalist id="household-merchant-suggestions">
                  {existingMerchants.map((merchant) => (
                    <option key={merchant} value={merchant} />
                  ))}
                </datalist>
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {t('التاريخ', 'Date')}
                <input type="date" value={draftDate} onChange={(e) => {
                const nextDate = e.target.value;
                setDraftDate(nextDate);
                setDraftBudgetMonth(householdCycleMonthForDate(nextDate));
              }} />
              </label>
              <label>
                {t('الحالة', 'Status')}
                <select value={draftStatus} onChange={(e) => setDraftStatus(e.target.value as 'paid' | 'planned')}>
                  <option value="paid">{t('مدفوع فعلياً', 'Paid')}</option>
                  <option value="planned">{t('متوقع / مخطط', 'Planned')}</option>
                </select>
              </label>
            </div>
            <label>
              {t('ملاحظات (اختياري)', 'Notes (optional)')}
              <input value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} />
            </label>
            <footer>
              <button type="button" className="aw-secondary" onClick={() => setModalOpen(false)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                <span>{editingId ? t('حفظ التعديل', 'Save changes') : t('إضافة البند', 'Save item')}</span>
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* Camera / PDF Receipt Scanner Modal */}
      {scannerOpen && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !scanning) setScannerOpen(false);
          }}
        >
          <section className="aw-modal tr-receipt-modal" role="dialog" aria-modal="true" dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{t('قراءة وتبنيد الفواتير تلقائياً', 'SMART RECEIPT ITEMIZER')}</span>
                <h2>{t('مسح فاتورة بالكاميرا أو PDF', 'Scan receipt (Camera or PDF)')}</h2>
              </div>
              <button
                type="button"
                onClick={() => !scanning && setScannerOpen(false)}
                aria-label={t('إغلاق', 'Close')}
              >
                <X size={20} />
              </button>
            </header>

            {nativeIosCameraReady && (
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={(e) => void handleReceiptFileSelected(e)}
              />
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf,.pdf"
              style={{ display: 'none' }}
              onChange={(e) => void handleReceiptFileSelected(e)}
            />

            <div className="tr-scan-upload-grid">
              <button
                type="button"
                className="tr-scan-source-btn is-primary"
                disabled={scanning}
                onClick={() => {
                  if (nativeIosCameraReady && cameraInputRef.current) {
                    cameraInputRef.current.click();
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
              >
                <Camera size={22} />
                <strong>
                  {nativeIosCameraReady
                    ? t('تصوير فاتورة بالكاميرا', 'Take receipt photo')
                    : t('اختيار صورة فاتورة من الصور', 'Pick receipt photo')}
                </strong>
                <span>
                  {nativeIosCameraReady
                    ? t('فاتورة جمعية، سوبر ماركت، بنزين، صيانة', 'Supermarket, fuel, or service receipt')
                    : t('آمن على النسخة المثبتة — صوّر الفاتورة ثم اخترها من المعرض', 'Safe on installed iOS build — pick from Photo Library')}
                </span>
              </button>
              <button
                type="button"
                className="tr-scan-source-btn"
                disabled={scanning}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={22} />
                <strong>{t('اختيار صورة أو ملف PDF', 'Upload photo or PDF')}</strong>
                <span>{t('يدعم JPG / PNG / WEBP / PDF', 'Supports JPG, PNG, WEBP, PDF')}</span>
              </button>
            </div>

            {isNativeIos && !nativeIosCameraReady && (
              <p className="aw-notice" style={{ marginTop: 10 }}>
                {t(
                  'ملاحظة: نسخة iOS المثبتة حالياً لا تحتوي على إذن الكاميرا المباشر، لذلك تم تحويل الزر لاختيار الصور بأمان لمنع إغلاق التطبيق. بعد تثبيت ملف IPA المحدّث سيعمل فتح الكاميرا مباشرة.',
                  'Note: Your currently installed iOS IPA does not include the camera permission yet, so this button safely opens the photo/file picker to prevent a crash. Install the updated IPA to enable direct camera capture.',
                )}
              </p>
            )}

            {scanning && (
              <div className="tr-scan-loading" role="status">
                <Loader2 size={24} className="tr-spin" />
                <div>
                  <strong>{t('جاري قراءة الفاتورة وتبنيد الأصناف...', 'Reading receipt & itemizing lines...')}</strong>
                  <p>{t('يتم استخراج كل بند (زيت، سكر، خضار، بنزين...) وتصنيفه تلقائياً.', 'Extracting every item, quantity, price, and category.')}</p>
                </div>
              </div>
            )}

            {scanError && (
              <p className="aw-notice tr-scan-error" role="alert">
                {scanError}
              </p>
            )}

            {scanItems.length > 0 && !scanning && (
              <div className="tr-scan-results">
                <div className="tr-scan-meta-bar">
                  {scanPreviewUrl && (
                    <img src={scanPreviewUrl} alt={t('معاينة الفاتورة', 'Receipt preview')} className="tr-scan-thumb" />
                  )}
                  <div className="tr-scan-meta-fields">
                    <label>
                      {t('المتجر / المحطة', 'Merchant')}
                      <input
                        value={scanMerchant}
                        onChange={(e) => setScanMerchant(e.target.value)}
                        placeholder={t('اسم المتجر', 'Store name')}
                      />
                    </label>
                    <label>
                      {t('تاريخ الفاتورة', 'Receipt date')}
                      <input type="date" value={scanDate} onChange={(e) => {
                        const nextDate = e.target.value;
                        setScanDate(nextDate);
                        setScanBudgetMonth(householdCycleMonthForDate(nextDate));
                      }} />
                    </label>
                    <label>
                      {t('المصروف يخص شهر', 'Expense budget month')}
                      <input type="month" value={scanBudgetMonth} onChange={(e) => setScanBudgetMonth(e.target.value)} />
                    </label>
                    <label>
                      {t('العملة', 'Currency')}
                      <select value={scanCurrency} onChange={(e) => setScanCurrency(e.target.value)}>
                        <option value="KWD">KWD</option>
                        <option value="EGP">EGP</option>
                        <option value="SAR">SAR</option>
                        <option value="AED">AED</option>
                        <option value="USD">USD</option>
                      </select>
                    </label>
                    <label>
                      {t('الخصم', 'Discount')}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={scanDiscount}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setScanDiscount(raw);
                          const disc = Math.max(0, parseFlexibleNumber(raw || 0));
                          const decs = scanCurrency === 'KWD' ? 3 : 2;
                          setScanFinalTotal(Math.max(0, scanSelectedTotal - disc).toFixed(decs));
                        }}
                        placeholder="0"
                      />
                    </label>
                    <label>
                      {t('المبلغ النهائي المدفوع', 'Final paid total')}
                      <input
                        type="text"
                        inputMode="decimal"
                        value={scanFinalTotal}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setScanFinalTotal(raw);
                          const net = Math.max(0, parseFlexibleNumber(raw || 0));
                          const decs = scanCurrency === 'KWD' ? 3 : 2;
                          setScanDiscount(Math.max(0, scanSelectedTotal - net).toFixed(decs));
                        }}
                        placeholder={formatAmt(scanSelectedTotal, scanCurrency)}
                      />
                    </label>
                  </div>
                </div>

                <div className="tr-scan-items-head">
                  <strong>
                    <Sparkles size={15} />
                    <span>
                      {t(`تم استخراج ${scanItems.length} بند — راجع وعدّل قبل الحفظ`, `Extracted ${scanItems.length} items — review before saving`)}
                    </span>
                  </strong>
                  <button type="button" className="tr-add-scan-row-btn" onClick={addBlankScanItem}>
                    + {t('بند إضافي', 'Add line')}
                  </button>
                </div>

                <div className="tr-scan-items-list">
                  {scanItems.map((item) => (
                    <div key={item.id} className={'tr-scan-item-row' + (item.selected ? '' : ' is-unchecked')}>
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={(e) => updateScanItem(item.id, { selected: e.target.checked })}
                        aria-label={t('تضمين البند', 'Include item')}
                      />
                      <input
                        className="tr-scan-name-input"
                        value={item.name}
                        onChange={(e) => updateScanItem(item.id, { name: e.target.value })}
                        placeholder={t('اسم الصنف', 'Item name')}
                      />
                      <select
                        className="tr-scan-cat-select"
                        value={item.category}
                        onChange={(e) => updateScanItem(item.id, { category: e.target.value })}
                      >
                        {allCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {rtl ? cat.ar : cat.en}
                          </option>
                        ))}
                      </select>
                      <input
                        className="tr-scan-qty-input"
                        type="text"
                        inputMode="decimal"
                        value={String(item.quantity)}
                        onChange={(e) =>
                          updateScanItem(item.id, { quantity: Math.max(0.01, parseFlexibleNumber(e.target.value) || 1) })
                        }
                        aria-label={t('الكمية', 'Quantity')}
                      />
                      <input
                        className="tr-scan-price-input"
                        type="text"
                        inputMode="decimal"
                        value={String(item.totalPrice)}
                        onChange={(e) =>
                          updateScanItem(item.id, { totalPrice: Math.max(0, parseFlexibleNumber(e.target.value)) })
                        }
                        aria-label={t('السعر', 'Price')}
                      />
                      <button
                        type="button"
                        className="tr-icon-btn is-danger"
                        onClick={() => setScanItems((prev) => prev.filter((row) => row.id !== item.id))}
                        aria-label={t('حذف السطر', 'Remove line')}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="tr-scan-summary-bar">
                  <div>
                    <span>
                      {t('البنود المختارة:', 'Selected items:')} {scanItems.filter((i) => i.selected).length}
                    </span>
                    {parseFlexibleNumber(scanDiscount || 0) > 0 && (
                      <small style={{ display: 'block', fontSize: 11, opacity: 0.78 }}>
                        {t('قبل الخصم:', 'Before discount:')} {formatAmt(scanSelectedTotal, scanCurrency)} ·{' '}
                        {t('الخصم:', 'Discount:')} −{formatAmt(parseFlexibleNumber(scanDiscount || 0), scanCurrency)}
                      </small>
                    )}
                  </div>
                  <strong dir="ltr">
                    {formatAmt(
                      parseFlexibleNumber(scanFinalTotal || 0) > 0
                        ? parseFlexibleNumber(scanFinalTotal || 0)
                        : Math.max(0, scanSelectedTotal - Math.max(0, parseFlexibleNumber(scanDiscount || 0))),
                      scanCurrency,
                    )}{' '}
                    {scanCurrency}
                  </strong>
                </div>
              </div>
            )}

            <footer>
              <button type="button" className="aw-secondary" disabled={scanning} onClick={() => setScannerOpen(false)}>
                {t('إغلاق', 'Close')}
              </button>
              {scanItems.length > 0 && !scanning && (
                <button type="button" className="aw-primary" onClick={commitScannedItems}>
                  <Check size={16} />
                  <span>
                    {t(
                      `حفظ ${scanItems.filter((i) => i.selected).length} بند في مصاريف البيت`,
                      `Save ${scanItems.filter((i) => i.selected).length} items`,
                    )}
                  </span>
                </button>
              )}
            </footer>
          </section>
        </div>
      )}

      {/* Rename Group Header Modal */}
      {editingGroup && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingGroup(null);
          }}
        >
          <form className="aw-modal" onSubmit={saveRenamedGroup} noValidate dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{t('تعديل عنوان المجموعة', 'RENAME EXPENSE GROUP')}</span>
                <h2>{t('تغيير هيدر مجموعة المصروفات', 'Edit group header')}</h2>
              </div>
              <button type="button" onClick={() => setEditingGroup(null)} aria-label={t('إغلاق', 'Close')}>
                <X size={20} />
              </button>
            </header>
            <label>
              {t('اسم الهيدر الجديد للمجموعة', 'New group header title')}
              <input
                value={groupTitleDraft}
                onChange={(e) => setGroupTitleDraft(e.target.value)}
                placeholder={t('مثال: البقالة، جمعية الجهراء، مقاضي الشهر...', 'e.g. Grocery, Co-op, Monthly shopping...')}
                autoFocus
              />
            </label>
            <p className="sp-budget-note" style={{ marginTop: 4 }}>
              {t(
                `سيتم تطبيق هذا العنوان على جميع البنود داخل المجموعة (${editingGroup.itemIds.length} صنف).`,
                `This header will apply to all ${editingGroup.itemIds.length} items inside this group.`,
              )}
            </p>
            <footer>
              <button type="button" className="aw-secondary" onClick={() => setEditingGroup(null)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                <span>{t('حفظ العنوان', 'Save header')}</span>
              </button>
            </footer>
          </form>
        </div>
      )}

      {/* Payment Source Modal ("مدفوع منين؟") */}
      {paymentTarget && (() => {
        const itemCur = (paymentTarget.item.currency || 'KWD').toUpperCase();
        const selectedAcc = paymentTarget.accountId
          ? paymentSourceOptions.find((acc) => acc.id === paymentTarget.accountId)
          : undefined;
        const needsCrossCurrency = Boolean(selectedAcc && selectedAcc.currency.toUpperCase() !== itemCur);
        return (
          <div
            className="aw-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPaymentTarget(null);
            }}
          >
            <form className="aw-modal" onSubmit={confirmHouseholdPayment} noValidate dir={rtl ? 'rtl' : 'ltr'}>
              <header>
                <div>
                  <span className="aw-eyebrow">{t('تأكيد سداد مصروف', 'CONFIRM PAYMENT')}</span>
                  <h2>{t('مدفوع منين؟', 'Paid from which account?')} — {paymentTarget.item.name}</h2>
                </div>
                <button type="button" onClick={() => setPaymentTarget(null)} aria-label={t('إغلاق', 'Close')}>
                  <X size={20} />
                </button>
              </header>

              <label>
                {t('مصدر الدفع', 'Payment source')}
                <select
                  value={paymentTarget.accountId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextAcc = paymentSourceOptions.find((acc) => acc.id === nextId);
                    const amt = parseFlexibleNumber(paymentTarget.amount);
                    const nextCur = (nextAcc?.currency || itemCur).toUpperCase();
                    const autoConv =
                      nextAcc && nextCur !== itemCur && egpToKwd && egpToKwd > 0 && amt > 0
                        ? itemCur === 'EGP' && nextCur === 'KWD'
                          ? (amt * egpToKwd).toFixed(3)
                          : itemCur === 'KWD' && nextCur === 'EGP'
                            ? String(Math.round(amt / egpToKwd))
                            : ''
                        : '';
                    setPaymentTarget({
                      ...paymentTarget,
                      accountId: nextId,
                      convertedDebitAmount: autoConv,
                    });
                  }}
                >
                  {paymentSourceOptions.filter(acc => acc.kind !== 'card' || itemCur === 'KWD').map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.title} · {acc.currency} ({acc.kind === 'cash' ? t('كاش', 'Cash') : acc.kind === 'card' ? t('بطاقة ائتمانية', 'Credit card') : t('بنك', 'Bank')})
                    </option>
                  ))}
                  <option value="">
                    {t('بدون ربط بحساب (تحديث الجدول فقط)', 'No account link (update table only)')}
                  </option>
                </select>
              </label>


              {(() => {
                const paidBefore = householdPaidTotal(paymentTarget.item);
                const remBefore = Math.max(0, Number(paymentTarget.item.amount) - paidBefore);
                const enteredVal = Math.max(0, parseFlexibleNumber(paymentTarget.amount || 0));
                const eps = itemCur === 'EGP' ? 0.5 : 0.0005;
                const excessVal = remBefore > 0 ? enteredVal - remBefore : 0;
                const isOverpay = excessVal > eps;
                const underpayVal = remBefore > 0 ? remBefore - enteredVal : 0;
                const isUnderpay = !isOverpay && enteredVal > 0 && underpayVal > eps;
                const remAfter = (paymentTarget.settlementMode ?? 'full') === 'full' || isOverpay ? 0 : Math.max(0, remBefore - enteredVal);
                const curUnit = itemCur === 'KWD' ? t('د.ك', 'KWD') : itemCur === 'EGP' ? t('ج.م', 'EGP') : itemCur;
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
                              const nextVal = String(remBefore > 0 ? remBefore : paymentTarget.item.amount);
                              const nextCur = (selectedAcc?.currency || itemCur).toUpperCase();
                              const amtNum = parseFlexibleNumber(nextVal);
                              const autoConv =
                                selectedAcc && nextCur !== itemCur && egpToKwd && egpToKwd > 0 && amtNum > 0
                                  ? itemCur === 'EGP' && nextCur === 'KWD'
                                    ? (amtNum * egpToKwd).toFixed(3)
                                    : itemCur === 'KWD' && nextCur === 'EGP'
                                      ? String(Math.round(amtNum / egpToKwd))
                                      : ''
                                  : '';
                              setNotice('');
                              setPaymentTarget({
                                ...paymentTarget,
                                settlementMode: 'full',
                                amount: nextVal,
                                overpayConfirmed: false,
                                convertedDebitAmount: autoConv || paymentTarget.convertedDebitAmount,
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
                        {t(`المبلغ الفعلي (${itemCur})`, `Actual amount (${itemCur})`)}
                        <input
                          required
                          type="text"
                          inputMode="decimal"
                          value={paymentTarget.amount}
                          onChange={(e) => {
                            const val = e.target.value;
                            const numVal = parseFlexibleNumber(val);
                            const nextMode: 'full' | 'partial' =
                              numVal > 0 && remBefore > 0 && numVal + eps < remBefore
                                ? 'partial'
                                : numVal > 0 && (remBefore <= 0 || numVal + eps >= remBefore)
                                  ? 'full'
                                  : paymentTarget.settlementMode ?? 'full';
                            const nextCur = (selectedAcc?.currency || itemCur).toUpperCase();
                            const autoConv =
                              selectedAcc && nextCur !== itemCur && egpToKwd && egpToKwd > 0 && numVal > 0
                                ? itemCur === 'EGP' && nextCur === 'KWD'
                                  ? (numVal * egpToKwd).toFixed(3)
                                  : itemCur === 'KWD' && nextCur === 'EGP'
                                    ? String(Math.round(numVal / egpToKwd))
                                    : ''
                                : '';
                            setNotice('');
                            setPaymentTarget({
                              ...paymentTarget,
                              amount: val,
                              settlementMode: nextMode,
                              overpayConfirmed: false,
                              convertedDebitAmount: autoConv || paymentTarget.convertedDebitAmount,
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
                            `المبلغ أقل من المتوقع (الفرق ${formatAmt(underpayVal, itemCur)} ${curUnit}) — هل هندفع الباقي لاحقاً؟`,
                            `Amount is less than expected (${formatAmt(underpayVal, itemCur)} ${itemCur} short) — will you pay the remaining later?`,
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
                            {t(`نعم، هندفع الباقي (متبقي ${formatAmt(underpayVal, itemCur)} ${curUnit})`, `Yes, keep ${formatAmt(underpayVal, itemCur)} ${itemCur} remaining`)}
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
                        <span>{t(`المدفوع سابقاً: ${formatAmt(paidBefore, itemCur)} ${curUnit}`, `Paid so far: ${formatAmt(paidBefore, itemCur)} ${itemCur}`)}</span>
                        <span>{t(`المتبقي بعد الدفعة: ${formatAmt(remAfter, itemCur)} ${curUnit}`, `Remaining after payment: ${formatAmt(remAfter, itemCur)} ${itemCur}`)}</span>
                      </div>
                    )}

                    {isOverpay && (
                      <div className="tr-overpay-warning" role="alert">
                        <p>
                          {t(
                            `تنبيه: المبلغ المدخل أكبر من المستحق بـ ${formatAmt(excessVal, itemCur)} ${curUnit}. يمكنك اعتماده وسيتم خصمه بالكامل من الحساب وإغلاق البند.`,
                            `Warning: Entered amount exceeds due balance by ${formatAmt(excessVal, itemCur)} ${itemCur}. Approve below to post the full deduction and settle the item.`,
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
                          `قيمة الخصم الفعلية من الحساب (${selectedAcc.currency})`,
                          `Actual debit from account (${selectedAcc.currency})`,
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
                            `سيتم تثبيت حركة مصروف داخل «${selectedAcc.title}» وخصمها من رصيده تلقائياً.`,
                            `An expense entry will be posted inside "${selectedAcc.title}" and deducted from its balance automatically.`,
                          )
                        : t(
                            'لم تختر حساباً؛ سيتم تحديث حالة البند في الجدول فقط دون قيد بنكي.',
                            'No account selected; only the table status will be updated without a bank entry.',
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
                            revertHouseholdItem(paymentTarget.item.id);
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

      {groupPaymentTarget && (() => {
        const currency = (groupPaymentTarget.items[0]?.currency || 'KWD').toUpperCase();
        const selectedAccount = paymentSourceOptions.find((account) => account.id === groupPaymentTarget.accountId);
        const needsConversion = Boolean(selectedAccount && selectedAccount.currency.toUpperCase() !== currency);
        return (
          <div className="aw-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setGroupPaymentTarget(null);
          }}>
            <form className="aw-modal" onSubmit={confirmHouseholdGroupPayment} noValidate dir={rtl ? 'rtl' : 'ltr'}>
              <header>
                <div>
                  <span className="aw-eyebrow">{t('سداد فاتورة مجمعة', 'RECEIPT PAYMENT')}</span>
                  <h2>{t('سداد الفاتورة بالكامل', 'Pay the full receipt')}</h2>
                </div>
                <button type="button" onClick={() => setGroupPaymentTarget(null)} aria-label={t('إغلاق', 'Close')}><X size={20} /></button>
              </header>
              <div className="tr-partial-summary">
                <div><span>{t('عدد الأصناف', 'Items')}</span><strong>{groupPaymentTarget.items.length}</strong></div>
                <div><span>{t('إجمالي المتبقي', 'Remaining total')}</span><strong>{formatAmt(groupPaymentTarget.totalAmount, currency)} {currency}</strong></div>
              </div>
              <label>
                {t('مدفوع منين؟', 'Payment source')}
                <select value={groupPaymentTarget.accountId} onChange={(event) => {
                  const accountId = event.target.value;
                  const account = paymentSourceOptions.find((entry) => entry.id === accountId);
                  const accountCurrency = (account?.currency || currency).toUpperCase();
                  const converted = account && accountCurrency !== currency && egpToKwd && egpToKwd > 0
                    ? currency === 'EGP' && accountCurrency === 'KWD'
                      ? (groupPaymentTarget.totalAmount * egpToKwd).toFixed(3)
                      : currency === 'KWD' && accountCurrency === 'EGP'
                        ? String(Math.round(groupPaymentTarget.totalAmount / egpToKwd))
                        : ''
                    : '';
                  setGroupPaymentTarget({ ...groupPaymentTarget, accountId, convertedDebitAmount: converted });
                }}>
                  <option value="">{t('كاش', 'Cash')}</option>
                  {paymentSourceOptions.map((account) => <option key={account.id} value={account.id}>{account.title} · {account.currency}</option>)}
                </select>
              </label>
              {needsConversion && selectedAccount && (
                <label>
                  {t(`قيمة الخصم الفعلية بعملة الحساب (${selectedAccount.currency})`, `Actual debit in account currency (${selectedAccount.currency})`)}
                  <input type="text" inputMode="decimal" value={groupPaymentTarget.convertedDebitAmount}
                    onChange={(event) => setGroupPaymentTarget({ ...groupPaymentTarget, convertedDebitAmount: event.target.value })} />
                </label>
              )}
              <label>
                {t('تاريخ السداد', 'Payment date')}
                <input type="date" required value={groupPaymentTarget.paidDate}
                  onChange={(event) => setGroupPaymentTarget({ ...groupPaymentTarget, paidDate: event.target.value })} />
              </label>
              <p className="aw-footnote">{t(
                'سيتم تسجيل حركة خصم واحدة بإجمالي الفاتورة من الحساب أو البطاقة المختارة، مع تحديث حالة كل الأصناف.',
                'One total receipt debit will be posted to the selected account or card, and every receipt item will be updated.',
              )}</p>
              {notice && <p className="aw-notice" role="alert">{notice}</p>}
              <footer>
                <button type="button" className="aw-secondary" onClick={() => setGroupPaymentTarget(null)}>{t('إلغاء', 'Cancel')}</button>
                <button type="submit" className="aw-primary"><Check size={16} /><span>{t('تأكيد سداد الفاتورة', 'Confirm receipt payment')}</span></button>
              </footer>
            </form>
          </div>
        );
      })()}

      {partialPromptTarget && (() => {
        const curKey = (partialPromptTarget.item.currency || 'KWD').toUpperCase();
        const curLabel = curKey === 'KWD' ? t('د.ك', 'KWD') : curKey === 'EGP' ? t('ج.م', 'EGP') : curKey;
        return (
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
                  <h2>{t('هل تريد دفع الباقي؟', 'Pay the remaining balance?')} — {partialPromptTarget.item.name}</h2>
                </div>
                <button type="button" onClick={() => setPartialPromptTarget(null)} aria-label={t('إغلاق', 'Close')}>
                  <X size={20} />
                </button>
              </header>
              <div className="tr-partial-summary">
                <div>
                  <span>{t('المبلغ الأساسي', 'Original amount')}</span>
                  <strong>{formatAmt(partialPromptTarget.plannedAmount, curKey)} {curLabel}</strong>
                </div>
                <div>
                  <span>{t('المدفوع سابقاً', 'Paid so far')}</span>
                  <strong>{formatAmt(partialPromptTarget.paidSoFar, curKey)} {curLabel}</strong>
                </div>
                <div>
                  <span>{t('متبقي', 'Remaining')}</span>
                  <strong className="is-warn">{formatAmt(partialPromptTarget.remaining, curKey)} {curLabel}</strong>
                </div>
              </div>
              <div className="tr-partial-actions">
                <button
                  type="button"
                  className="aw-primary"
                  onClick={() => {
                    const target = partialPromptTarget;
                    setPartialPromptTarget(null);
                    openHouseholdPaymentModal(target.item, false);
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
                    settleHouseholdRemainingInFull(target.item.id);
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
                    revertHouseholdItem(target.item.id);
                    const cleanItem: HouseholdExpenseItem = {
                      ...target.item,
                      status: 'planned',
                      settledInFull: undefined,
                      payments: undefined,
                      accountId: undefined,
                      accountName: undefined,
                      ledgerEntryId: undefined,
                    };
                    openHouseholdPaymentModal(cleanItem, true);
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
        );
      })()}
    </section>
  );
}
