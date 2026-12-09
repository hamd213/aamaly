import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { recordDeletedIds, replaceCloudSnapshot, restoreDeletedIds, STORAGE_KEYS, useCloudSync } from './lib/cloud-sync';
import { readAutoBackupPref, runDailyAutoBackupIfNeeded, writeAutoBackupPref, type AutoBackupPref } from './lib/auto-backup';
import { readAuditLog } from './lib/audit-log';
import { parseAndValidateBackupData } from './lib/backup-validation';
import { applyUndoEntry, readUndoHistory, removeUndoEntry, UNDO_HISTORY_KEY } from './lib/workspace-undo';
import { buildFinancialContextForAI, computeAccountBalances, computeCumulativeActualCashFlow, computeInstallmentOwnerAmounts, computePropertyFinancials, isPersonalIncomeOrExpense, isRecordOpen, resolveInstallmentOwnerShare, sumMoneyValues, readCreditCardStore, type FinanceRecord } from './domain/finance-selectors';
import { resolveNextUnpaidCommitmentDue } from './domain/payment-sync';
import { parseFlexibleNumber } from './domain/money';
import { syncFinanceSnapshotToIosWidget } from './domain/finance-widget-service';
import { syncPrayerWidgetFromStorage } from './domain/prayer/notifications-service';
import { extractSupabaseFunctionError, isSupabaseConfigured, supabase } from './lib/supabase';
import { readOtaAutoCheckPref, shouldRunAutoOtaCheck, writeOtaAutoCheckPref, type OtaAutoCheckPref } from './lib/ota-guard';
import PrayerModule from './modules/PrayerModule';
const WorkspaceModule = lazy(() => import('./modules/WorkspaceModule'));
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpLeft, Bell, Building2, CalendarDays, CalendarClock,
  ChevronLeft, FileText, Globe2, Heart,
  Home, Menu, Moon, Plus, Settings2, ShieldCheck,
  Sparkles, Sun, Target, TrendingUp, Wallet, Gem, X, Send, Bot, LoaderCircle, User,
  Banknote, ChartNoAxesCombined, Coins, Download, FolderOpen,
  Landmark, Receipt, RefreshCw, SlidersHorizontal,
  Users, Eye, EyeOff, LogOut, Trash2
} from 'lucide-react';

type Language = 'ar' | 'en';
type ChatMessage = { id?: string; createdAt?: string; role: 'user' | 'assistant'; content: string };
type Section = 'home' | 'finance' | 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'islamic' | 'assistant' | 'settings' | 'account';
type Entry = { id: number; title: string; amount: string; date: string; category: string };
const APP_VERSION = typeof __APP_PKG_VERSION__ === 'string' ? __APP_PKG_VERSION__ : '1.6.3';
const APP_BUILD = '2026.11.25-02';
const OTA_BUILD_ORIGIN = typeof __OTA_BUILD_ORIGIN__ === 'string' ? __OTA_BUILD_ORIGIN__ : 'local';
const modules: { id: Section; ar: string; en: string; desc: string; icon: typeof Home; tone: string }[] = [
  { id: 'finance', ar: 'الإدارة المالية', en: 'Finance management', desc: 'الحسابات والأرصدة والالتزامات والأقساط والرواتب والتخطيط النقدي', icon: Wallet, tone: 'mint' },
  { id: 'people', ar: 'الأشخاص والجهات', en: 'People & entities', desc: 'دفاتر الأفراد والشركات وكشوف الحساب والتسويات', icon: Users, tone: 'blue' },
  { id: 'wealth', ar: 'الأصول', en: 'Assets', desc: 'العقارات والسيارات والاستثمارات وصافي الثروة', icon: Gem, tone: 'gold' },
  { id: 'goals', ar: 'الأهداف المالية', en: 'Financial goals', desc: 'أهداف الادخار ومتابعة الإنجاز', icon: Target, tone: 'blue' },
  { id: 'family', ar: 'العائلة', en: 'Family', desc: 'أفراد الأسرة والمناسبات والمصروفات العائلية', icon: Users, tone: 'rose' },
  { id: 'life', ar: 'الحياة والفواتير', en: 'Life & home', desc: 'الفواتير والتذكيرات ومخزون المنزل', icon: Home, tone: 'mint' },
  { id: 'documents', ar: 'المستندات', en: 'Documents', desc: 'العقود والفواتير والإيصالات والملفات', icon: FolderOpen, tone: 'gold' },
  { id: 'reports', ar: 'التقارير والتحليلات', en: 'Reports & insights', desc: 'تقارير شهرية وسنوية وتوقعات مالية', icon: ChartNoAxesCombined, tone: 'blue' },
  { id: 'settings', ar: 'الإعدادات', en: 'Settings', desc: 'اللغة والمظهر والعملة والخصوصية والنسخ الاحتياطي', icon: Settings2, tone: 'mint' },
  { id: 'islamic', ar: 'الصلاة والعبادات', en: 'Prayer & worship', desc: 'مواقيت الصلاة والصلوات اليومية والقبلة والأذكار', icon: Moon, tone: 'mint' },
  { id: 'assistant', ar: 'المساعد الذكي', en: 'AI assistant', desc: 'اسأل وحلل وضعك المالي بمعلوماتك المصرح بها', icon: Sparkles, tone: 'mint' },
  { id: 'account', ar: 'حسابي', en: 'My account', desc: 'إدارة حسابك وتسجيل الخروج بأمان', icon: User, tone: 'blue' },
];
const labels: Record<Section, [string, string]> = {
  home: ['الرئيسية', 'Home'], finance: ['الإدارة المالية', 'Finance management'], money: ['الحسابات والأموال', 'Money & accounts'], people: ['الأشخاص والجهات', 'People & entities'], commitments: ['الالتزامات', 'Commitments'],
  installments: ['جدول الأقساط', 'Installments'], salary: ['الراتب والتخطيط', 'Salary & planning'], wealth: ['الأصول', 'Assets'],
  goals: ['الأهداف المالية', 'Financial goals'], family: ['العائلة', 'Family'], life: ['الحياة والفواتير', 'Life & home'], documents: ['المستندات', 'Documents'],
  reports: ['التقارير', 'Reports'], islamic: ['الصلاة والعبادات', 'Prayer & worship'], assistant: ['المساعد الذكي', 'AI assistant'], settings: ['الإعدادات', 'Settings'], account: ['مساحتك', 'Your space'],
};
function readPreference<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored) as T;
  } catch {
    return fallback;
  }
}

const localDate = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); };

function writePreference(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Preferences are optional; storage can be unavailable or full.
  }
}

function App() {
  const { ready: cloudReady, offline: cloudOffline, syncNow } = useCloudSync();
  const [language, setLanguage] = useState<Language>(() => readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
  const [dark, setDark] = useState(() => readPreference<unknown>('aamaly-dark-theme', false) === true);
  const [active, setActive] = useState<Section>(() => {
    const saved = readPreference<unknown>('aamaly-last-section', 'home');
    const valid: Section[] = ['home','finance','money','people','commitments','installments','salary','wealth','goals','family','life','documents','reports','islamic','assistant','settings','account'];
    if (saved === 'wealth' || saved === 'goals') {
      try { localStorage.setItem('aamaly-finance-last-tab', saved); } catch { /* optional */ }
      return 'finance';
    }
    return typeof saved === 'string' && valid.includes(saved as Section) ? saved as Section : 'home';
  });
  useEffect(() => { writePreference('aamaly-last-section', active); }, [active]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const [quickAddType, setQuickAddType] = useState('');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [showBalance, setShowBalance] = useState(() => readPreference<boolean>('aamaly-show-balances', true));
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readAlertIds, setReadAlertIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-read-alerts');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [workspaceData, setWorkspaceData] = useState<Record<string, Array<{id:string;title:string;amount:string;currency:string;date:string;status:string;kind?:string;related?:string;details?:string;isDemo?:boolean}>>>(() => {
    try { const raw = localStorage.getItem('aamaly-workspace-v1'); const parsed = raw ? JSON.parse(raw) : {}; return parsed && typeof parsed === 'object' ? parsed : {}; } catch { return {}; }
  });
  const [entries, setEntries] = useState<Entry[]>(() => { try { const saved = localStorage.getItem('aamaly-demo-entries'); return saved ? JSON.parse(saved) as Entry[] : []; } catch { return []; } });
  const [modal, setModal] = useState<'add' | 'edit' | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [form, setForm] = useState({ title: '', amount: '', date: localDate(), category: 'مصروف' });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => { try { const saved = localStorage.getItem('aamaly-chat-messages'); const parsed: unknown = saved ? JSON.parse(saved) : []; return Array.isArray(parsed) ? parsed.filter((m): m is ChatMessage => !!m && typeof m === 'object' && ['user','assistant'].includes((m as ChatMessage).role) && typeof (m as ChatMessage).content === 'string') : []; } catch { return []; } });
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [settingsPanel, setSettingsPanel] = useState<string | null>(null);
  const [auditRefresh, setAuditRefresh] = useState(0);
  const auditEntries = useMemo(() => readAuditLog(), [auditRefresh]);
  const undoEntries = useMemo(() => readUndoHistory(), [auditRefresh]);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [cloudBackupSnapshotHash, setCloudBackupSnapshotHash] = useState('');
  const [cloudBackups, setCloudBackups] = useState<Array<{id:string;created_at:string;label:string;byte_size:number}>>([]);
  const [autoBackupPref, setAutoBackupPref] = useState<AutoBackupPref>(() => readAutoBackupPref());
  const autoBackupInFlightRef = useRef(false);
  const [hiddenDashboardModules, setHiddenDashboardModules] = useState<string[]>(() => readPreference<string[]>('aamaly-dashboard-hidden-cards', []));
  const [otaAutoCheckPref, setOtaAutoCheckPref] = useState<OtaAutoCheckPref>(() => readOtaAutoCheckPref());
  const otaAutoCheckEnabled = shouldRunAutoOtaCheck({ buildOrigin: OTA_BUILD_ORIGIN, userPreference: otaAutoCheckPref });
  const toggleOtaAutoCheck = () => {
    const next: OtaAutoCheckPref = otaAutoCheckEnabled ? 'off' : 'on';
    writeOtaAutoCheckPref(next);
    setOtaAutoCheckPref(next);
  };
  const [fxInfo, setFxInfo] = useState<{rate:number;updatedAt:string;provider?:string} | null>(() => {
    const saved = readPreference<{rate:number;updatedAt:string;provider?:string} | null>('aamaly-fx-egp-kwd-v1', null);
    return saved && Number.isFinite(saved.rate) && saved.rate > 0 ? saved : null;
  });
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  useEffect(() => {
    try {
      const serialized = JSON.stringify(readAlertIds);
      if (localStorage.getItem('aamaly-read-alerts') !== serialized) {
        localStorage.setItem('aamaly-read-alerts', serialized);
        syncNow();
      }
    } catch { /* ignore */ }
  }, [readAlertIds, syncNow]);
  useEffect(() => {
    const refreshWorkspace = () => {
      try { const raw = localStorage.getItem('aamaly-workspace-v1'); const parsed = raw ? JSON.parse(raw) : {}; setWorkspaceData(parsed && typeof parsed === 'object' ? parsed : {}); } catch { setWorkspaceData({}); }
    };
    window.addEventListener('aamaly-workspace-updated', refreshWorkspace);
    window.addEventListener('focus', refreshWorkspace);
    const refreshFromCloud = () => {
      try {
        const saved = localStorage.getItem('aamaly-demo-entries');
        setEntries(saved ? JSON.parse(saved) as Entry[] : []);
        setLanguage(readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
        setDark(readPreference<unknown>('aamaly-dark-theme', false) === true);
        setShowBalance(readPreference<boolean>('aamaly-show-balances', true));
        setHiddenDashboardModules(readPreference<string[]>('aamaly-dashboard-hidden-cards', []));
        const syncedFx = readPreference<{rate:number;updatedAt:string;provider?:string}|null>('aamaly-fx-egp-kwd-v1', null);
        setFxInfo(syncedFx && Number.isFinite(syncedFx.rate) && syncedFx.rate > 0 ? syncedFx : null);
        const alerts = localStorage.getItem('aamaly-read-alerts');
        const parsedAlerts: unknown = alerts ? JSON.parse(alerts) : [];
        setReadAlertIds(Array.isArray(parsedAlerts) ? parsedAlerts.filter((id): id is string => typeof id === 'string') : []);
        const messages = localStorage.getItem('aamaly-chat-messages');
        const parsedMessages: unknown = messages ? JSON.parse(messages) : [];
        setChatMessages(Array.isArray(parsedMessages)
          ? parsedMessages.filter((item): item is ChatMessage => !!item && typeof item === 'object' && ['user','assistant'].includes((item as ChatMessage).role) && typeof (item as ChatMessage).content === 'string')
          : []);
      } catch { /* Keep current view if remote data is malformed. */ }
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => { window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud); window.removeEventListener('aamaly-workspace-updated', refreshWorkspace); window.removeEventListener('focus', refreshWorkspace); };
  }, []);
  useEffect(() => { try { localStorage.setItem('aamaly-demo-entries', JSON.stringify(entries)); syncNow(); } catch { /* storage may be unavailable */ } }, [entries, syncNow]);
  useEffect(() => {
    writePreference('aamaly-language', language);
    writePreference('aamaly-dark-theme', dark);
    syncNow();
  }, [language, dark, syncNow]);
  useEffect(() => { writePreference('aamaly-show-balances', showBalance); syncNow(); }, [showBalance, syncNow]);

  useEffect(() => {
    const syncWidgets = () => {
      void syncFinanceSnapshotToIosWidget();
      void syncPrayerWidgetFromStorage();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncWidgets();
    };
    syncWidgets();
    window.addEventListener('aamaly-workspace-updated', syncWidgets);
    window.addEventListener('aamaly-cloud-data-updated', syncWidgets);
    window.addEventListener('focus', syncWidgets);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', syncWidgets);
      window.removeEventListener('aamaly-cloud-data-updated', syncWidgets);
      window.removeEventListener('focus', syncWidgets);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [showBalance]);
  useEffect(() => { writePreference('aamaly-dashboard-hidden-cards', hiddenDashboardModules); syncNow(); }, [hiddenDashboardModules, syncNow]);
  useEffect(() => {
    try {
      const serialized = JSON.stringify(chatMessages);
      if (localStorage.getItem('aamaly-chat-messages') !== serialized) {
        localStorage.setItem('aamaly-chat-messages', serialized);
        syncNow();
      }
    } catch { /* optional local history */ }
  }, [chatMessages, syncNow]);
  useEffect(() => {
    if (!assistantOpen) return;
    const root = document.documentElement;
    const viewport = window.visualViewport;
    const updateAssistantViewport = () => {
      const vv = window.visualViewport;
      if (!vv) {
        root.style.setProperty('--assistant-keyboard-top', 'calc(44px + var(--safe-top))');
        root.style.setProperty('--assistant-keyboard-bottom', 'calc(54px + var(--safe-bottom))');
        return;
      }
      const keyboardInset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      const keyboardOpen = keyboardInset > 100 && document.activeElement instanceof HTMLElement
        && document.activeElement.closest('.assistant-floating') !== null;
      if (keyboardOpen) {
        root.style.setProperty('--assistant-keyboard-top', `${Math.max(0, vv.offsetTop)}px`);
        root.style.setProperty('--assistant-keyboard-bottom', `${keyboardInset}px`);
      } else {
        root.style.setProperty('--assistant-keyboard-top', 'calc(44px + var(--safe-top))');
        root.style.setProperty('--assistant-keyboard-bottom', 'calc(54px + var(--safe-bottom))');
      }
    };
    updateAssistantViewport();
    viewport?.addEventListener('resize', updateAssistantViewport);
    viewport?.addEventListener('scroll', updateAssistantViewport);
    document.addEventListener('focusin', updateAssistantViewport);
    document.addEventListener('focusout', updateAssistantViewport);
    window.addEventListener('orientationchange', updateAssistantViewport);
    return () => {
      viewport?.removeEventListener('resize', updateAssistantViewport);
      viewport?.removeEventListener('scroll', updateAssistantViewport);
      document.removeEventListener('focusin', updateAssistantViewport);
      document.removeEventListener('focusout', updateAssistantViewport);
      window.removeEventListener('orientationchange', updateAssistantViewport);
      root.style.removeProperty('--assistant-keyboard-top');
      root.style.removeProperty('--assistant-keyboard-bottom');
    };
  }, [assistantOpen]);
  useEffect(() => {
    const locked = menuOpen || quickAddOpen || assistantOpen;
    document.body.classList.toggle('aamaly-scroll-locked', locked);
    return () => document.body.classList.remove('aamaly-scroll-locked');
  }, [menuOpen, quickAddOpen, assistantOpen]);
  const navItems = useMemo(() => [
    { id: 'home' as Section, icon: Home }, { id: 'finance' as Section, icon: Wallet },
    { id: 'people' as Section, icon: Users }, { id: 'wealth' as Section, icon: Gem },
    { id: 'family' as Section, icon: Users },
    { id: 'life' as Section, icon: Home }, { id: 'documents' as Section, icon: FileText }, { id: 'reports' as Section, icon: Activity },
    { id: 'islamic' as Section, icon: Moon }, { id: 'assistant' as Section, icon: Sparkles }, { id: 'settings' as Section, icon: Settings2 },
  ], []);
  const navGroups = useMemo(() => [
    { id: 'overview', ar: 'الرئيسية', en: 'OVERVIEW', items: navItems.filter(item => item.id === 'home') },
    { id: 'finance', ar: 'الإدارة المالية', en: 'FINANCIAL', items: navItems.filter(item => ['finance','people','wealth'].includes(item.id)) },
    { id: 'life', ar: 'الحياة والخدمات', en: 'LIFE & SERVICES', items: navItems.filter(item => ['family','life','documents','reports','islamic','assistant'].includes(item.id)) },
    { id: 'preferences', ar: 'التفضيلات', en: 'PREFERENCES', items: navItems.filter(item => item.id === 'settings') },
  ], [navItems]);
  const dashboardStats = useMemo(() => {
    const realRows = (section: string) => (workspaceData[section] ?? []).filter(row => !row.isDemo);
    const moneyRows = realRows('money') as unknown as FinanceRecord[];
    const balanceRows = moneyRows.filter(row => row.kind === 'bank' || row.kind === 'cash');
    const accountBalances = computeAccountBalances(moneyRows);
    const kwdBalance = sumMoneyValues(balanceRows.filter(row => row.currency === 'KWD').map(row => accountBalances[row.id] ?? 0));
    const egpBalance = sumMoneyValues(balanceRows.filter(row => row.currency === 'EGP').map(row => accountBalances[row.id] ?? 0));
    const counts = Object.fromEntries(['money','people','commitments','installments','salary','wealth','goals','family','life','documents'].map(section => [section,realRows(section).length])) as Record<string,number>;
    const wealthRows = realRows('wealth') as unknown as FinanceRecord[];
    const todayIso = localDate();
    const salaryRows = realRows('salary') as unknown as FinanceRecord[];
    const salaryDay = (() => {
      const salaryRow = salaryRows.find(r => r.plannerType === 'income' && Number(r.dueDay) >= 1 && Number(r.dueDay) <= 31);
      return salaryRow?.dueDay ? Number(salaryRow.dueDay) : 25;
    })();
    const closedDueStatuses = ['settled', 'repaid'];
    const activeCommitments = (realRows('commitments') as unknown as FinanceRecord[])
      .filter(row => {
        const status = String(row.status || '').trim().toLowerCase();
        return isRecordOpen(row) && !closedDueStatuses.includes(status);
      })
      .map(row => resolveNextUnpaidCommitmentDue(row, salaryDay, todayIso, moneyRows, salaryRows))
      .filter((row): row is FinanceRecord => row !== null);
    const activeInstallments = (realRows('installments') as unknown as FinanceRecord[]).filter(row => {
      if (!isRecordOpen(row) || closedDueStatuses.includes(String(row.status || '').trim().toLowerCase())) return false;
      const { share } = resolveInstallmentOwnerShare(row, wealthRows);
      return !computeInstallmentOwnerAmounts(row, share).isOwnerPaid;
    });
    const activeObligations = [...activeCommitments, ...activeInstallments];
    const dueRows = activeObligations
      .filter(row => Boolean(row.date))
      .sort((a,b) => a.date.localeCompare(b.date));
    const today = localDate();
    const nearestDue = dueRows.find(row => row.date >= today) ?? dueRows[0] ?? null;
    const assetRows = realRows('wealth').filter(row => row.status !== 'disposed') as unknown as FinanceRecord[];
    const installmentRows = realRows('installments') as unknown as FinanceRecord[];
    const wealthGrossByCurrency: Record<string, number> = {};
    const wealthNetByCurrency: Record<string, number> = {};
    let propertyNetKwdEq = 0;
    let otherAssetsNetKwdEq = 0;
    const fxEgpToKwd = fxInfo?.rate && fxInfo.rate > 0 ? fxInfo.rate : 0.0063;
    for (const asset of assetRows) {
      const currency = asset.currency || 'KWD';
      const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
      const linked = installmentRows.filter(row => row.scheduleType === 'property' && (row.assetId === asset.id || (row.related || '').trim().toLowerCase() === asset.title.trim().toLowerCase()));
      const property = computePropertyFinancials(asset, linked);
      const ownedValue = sumMoneyValues([property.propertyValue * share]);
      const netVal = sumMoneyValues([ownedValue, -property.ownerLiability]);
      wealthGrossByCurrency[currency] = sumMoneyValues([wealthGrossByCurrency[currency] || 0, ownedValue]);
      wealthNetByCurrency[currency] = sumMoneyValues([wealthNetByCurrency[currency] || 0, netVal]);
      const netKwd = Math.max(0, currency === 'EGP' ? netVal * fxEgpToKwd : netVal);
      if (asset.assetType === 'property' || linked.length > 0) {
        propertyNetKwdEq += netKwd;
      } else {
        otherAssetsNetKwdEq += netKwd;
      }
    }
    const cashFlowByCurrency: Record<string, { income: string[]; expense: string[] }> = {};
    for (const row of moneyRows) {
      if (row.status === 'pending' || !isPersonalIncomeOrExpense(row)) continue;
      const currency = row.currency || 'KWD';
      if (!cashFlowByCurrency[currency]) cashFlowByCurrency[currency] = { income: [], expense: [] };
      const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      cashFlowByCurrency[currency][isIncome ? 'income' : 'expense'].push(row.amount || '0');
    }
    const cashFlowAlerts = Object.entries(cashFlowByCurrency)
      .map(([currency, totals]) => ({ currency, income: sumMoneyValues(totals.income), expense: sumMoneyValues(totals.expense) }))
      .filter(item => item.expense > item.income && item.expense > 0);
    const cumulativeCashFlow = computeCumulativeActualCashFlow(moneyRows, todayIso).byCurrency;
    const goalRows = realRows('goals') as unknown as FinanceRecord[];
    const activeGoals = goalRows.filter(row => row.status !== 'completed');
    const primaryGoalRow = activeGoals[0] ?? goalRows[0] ?? null;
    const goalsTargetTotal = sumMoneyValues(goalRows.map(g => g.amount || '0'));
    const goalsSavedTotal = sumMoneyValues(goalRows.map(g => g.goalSavedAmount || '0'));
    const goalsPercent = goalsTargetTotal > 0
      ? Math.min(100, Math.max(0, Math.round((goalsSavedTotal / goalsTargetTotal) * 100)))
      : 0;
    const primaryGoal = primaryGoalRow
      ? {
          title: primaryGoalRow.title,
          target: parseFlexibleNumber(primaryGoalRow.amount || '0'),
          saved: parseFlexibleNumber(primaryGoalRow.goalSavedAmount || '0'),
          currency: primaryGoalRow.currency || 'KWD',
          percent: parseFlexibleNumber(primaryGoalRow.amount || '0') > 0
            ? Math.min(100, Math.max(0, Math.round((parseFlexibleNumber(primaryGoalRow.goalSavedAmount || '0') / parseFlexibleNumber(primaryGoalRow.amount || '0')) * 100)))
            : 0,
        }
      : null;
    const cashNetKwdEq = Math.max(0, kwdBalance) + Math.max(0, egpBalance) * fxEgpToKwd;
    const allocationTotal = propertyNetKwdEq + otherAssetsNetKwdEq + cashNetKwdEq;
    const wealthAllocation = {
      propertyKwd: propertyNetKwdEq,
      investmentsKwd: otherAssetsNetKwdEq,
      cashKwd: cashNetKwdEq,
      propertyPct: allocationTotal > 0 ? Math.round((propertyNetKwdEq / allocationTotal) * 100) : 0,
      investmentsPct: allocationTotal > 0 ? Math.round((otherAssetsNetKwdEq / allocationTotal) * 100) : 0,
      cashPct: allocationTotal > 0
        ? Math.max(0, 100 - Math.round((propertyNetKwdEq / allocationTotal) * 100) - Math.round((otherAssetsNetKwdEq / allocationTotal) * 100))
        : 0,
      hasData: allocationTotal > 0,
    };
    return {
      kwdBalance,
      egpBalance,
      counts,
      installmentsCount: activeInstallments.length,
      cashFlowAlerts,
      totalObligationsCount: activeObligations.length,
      goalsCount: counts.goals ?? 0,
      nearestDue,
      wealthGrossByCurrency,
      wealthNetByCurrency,
      wealthAllocation,
      cumulativeCashFlow,
      goalsPercent,
      primaryGoal,
    };
  }, [workspaceData, fxInfo]);
  const smartAlerts = useMemo(() => {
    const list: { id: string; title: string; detail: string; section: Section }[] = [];
    if (dashboardStats.installmentsCount > 0) {
      list.push({
        id: 'active-installments',
        title: t('أقساط مسجلة للمتابعة', 'Active installments'),
        detail: t(`لديك ${dashboardStats.installmentsCount} قسط مسجل في جدولك`, `You have ${dashboardStats.installmentsCount} recorded installments`),
        section: 'installments',
      });
    }
    if (dashboardStats.cashFlowAlerts.length > 0) {
      const currencies = dashboardStats.cashFlowAlerts
        .map(item => {
          const decimals = item.currency === 'KWD' ? 3 : 2;
          return item.currency + ': ' + item.expense.toFixed(decimals) + ' > ' + item.income.toFixed(decimals);
        })
        .join(' · ');
      list.push({
        id: 'cash-flow-alert',
        title: t('تنبيه التدفق النقدي', 'Cash flow alert'),
        detail: t('المصروفات المسجلة تتجاوز الدخل في: ', 'Recorded expenses exceed income in: ') + currencies,
        section: 'reports',
      });
    }
    if (list.length === 0) {
      list.push({
        id: 'welcome-synced',
        title: t('حسابك جاهز ومزامن', 'Workspace synced & ready'),
        detail: t('لا توجد تنبيهات إضافية الآن. أضف حركة مالية أو قسطًا لمتابعته هنا.', 'No additional alerts right now. Add a transaction or installment to track it here.'),
        section: 'money',
      });
    }
    return list;
  }, [dashboardStats, rtl]);

  const unreadAlertsCount = useMemo(
    () => smartAlerts.filter(a => !readAlertIds.includes(a.id)).length,
    [smartAlerts, readAlertIds]
  );

  const markAlertRead = (id: string) => {
    setReadAlertIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  };

  const markAllAlertsRead = () => {
    setReadAlertIds(prev => Array.from(new Set([...prev, ...smartAlerts.map(a => a.id)])));
  };

  const openAdd = () => { setEditing(null); setForm({ title: '', amount: '', date: localDate(), category: 'مصروف' }); setModal('add'); };
  const saveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.amount.trim()) return;
    if (modal === 'edit' && editing) setEntries(old => old.map(x => x.id === editing.id ? { ...x, ...form } : x));
    else setEntries(old => [{ id: Date.now(), ...form }, ...old]);
    setModal(null); setEditing(null);
  };
  const collectBackupData = () => {
    const data: Record<string, string> = {};
    [...STORAGE_KEYS].sort().forEach(key => {
      const value = localStorage.getItem(key);
      if (value !== null) data[key] = value;
    });
    return data;
  };
  const restoreBackupData = async (data: unknown) => {
    let validatedBackup: ReturnType<typeof parseAndValidateBackupData>;
    try {
      validatedBackup = parseAndValidateBackupData(data, STORAGE_KEYS);
    } catch (error) {
      throw new Error(t('النسخة الاحتياطية غير صالحة: ','Backup validation failed: ') + (error instanceof Error ? error.message : 'Invalid backup data.'));
    }
    const entries = Object.entries(validatedBackup.rawData);
    const totalBytes = entries.reduce((total, [key, value]) => total + new Blob([key, value as string]).size, 0);
    if (totalBytes > 25 * 1024 * 1024) throw new Error(t('حجم النسخة الاحتياطية أكبر من الحد المسموح (25 ميجابايت).','Backup exceeds the 25 MB safety limit.'));
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) throw new Error(t('سجّل الدخول قبل استعادة النسخة حتى تتزامن بياناتك بأمان.','Sign in before restoring so your data can be synced safely.'));
    const currentData = collectBackupData();
    if (Object.keys(currentData).length) {
      const safetySnapshot = { format: 'aamaly-backup', version: 1, createdAt: new Date().toISOString(), data: currentData };
      const { error: safetyError } = await supabase.from('user_backups').insert({
        user_id: authData.user.id,
        label: t('نسخة أمان قبل الاستعادة','Safety snapshot before restore'),
        data: safetySnapshot,
        byte_size: new Blob([JSON.stringify(safetySnapshot)]).size
      });
      if (safetyError) throw new Error(t('تعذر حفظ نسخة أمان من بياناتك الحالية؛ لم تتم الاستعادة.','Could not save a safety snapshot of current data; restore was cancelled.'));
    }
    const cloudData = validatedBackup.parsedData;
    try {
      // Pause background sync while the local restore and cloud compare-and-swap are in progress.
      localStorage.setItem('aamaly-local-clear-mode', '1');
      for (const key of STORAGE_KEYS) localStorage.removeItem(key);
      entries.forEach(([key,value]) => localStorage.setItem(key, value as string));
      await replaceCloudSnapshot(authData.user.id, cloudData);
      localStorage.removeItem('aamaly-cloud-dirty-v1');
      localStorage.removeItem('aamaly-local-clear-mode');
      window.location.reload();
    } catch (error) {
      try {
        for (const key of STORAGE_KEYS) localStorage.removeItem(key);
        Object.entries(currentData).forEach(([key,value]) => localStorage.setItem(key, value));
        localStorage.removeItem('aamaly-local-clear-mode');
      } catch { /* Best effort rollback; the cloud safety snapshot remains available. */ }
      throw error;
    }
  };
  const clearAllLocalData = () => {
    const currentBackupHash = JSON.stringify(collectBackupData());
    if (!cloudBackupSnapshotHash || currentBackupHash !== cloudBackupSnapshotHash) {
      setSettingsNotice(t('البيانات تغيرت بعد آخر نسخة احتياطية. أنشئ نسخة أونلاين جديدة قبل مسحها.','Your data changed after the last backup. Create a fresh online backup before clearing it.'));
      return;
    }
    const confirmed = window.confirm(t('سيتم مسح كل بيانات أعمالي من هذا الجهاز فقط. ستظل بيانات السحابة والنسخة الاحتياطية محفوظة. هل تريد المتابعة؟','This will erase all Aamaly data from this device only. Cloud data and the backup will remain intact. Continue?'));
    if (!confirmed) return;
    Object.keys(localStorage).filter(key => key.startsWith('aamaly-')).forEach(key => localStorage.removeItem(key));
    localStorage.setItem('aamaly-local-clear-mode', '1');
    window.location.reload();
  };
  const exportBackup = async () => {
    try {
      const data = collectBackupData();
      const backup = { format: 'aamaly-backup', version: 1, createdAt: new Date().toISOString(), data };
      const file = new File([JSON.stringify(backup, null, 2)], `aamaly-backup-${localDate()}.json`, { type: 'application/json' });
      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Aamaly backup' });
        return;
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setSettingsNotice(t('تم تجهيز النسخة الاحتياطية. احفظ الملف في تطبيق الملفات أو iCloud Drive.','Backup file created. Save it to Files or iCloud Drive.'));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setSettingsNotice(t('تعذر إنشاء النسخة الاحتياطية. حاول مرة أخرى.','Could not create the backup. Please try again.'));
    }
  };
  const undoWorkspaceChange = (entry: ReturnType<typeof readUndoHistory>[number]) => {
    try {
      const raw = localStorage.getItem('aamaly-workspace-v1');
      const current = raw ? JSON.parse(raw) as Record<string, unknown> : {};
      const restored = applyUndoEntry(current, entry);
      if (!restored) {
        setSettingsNotice(t('لم يتم التراجع لأن السجل تغيّر بعد هذه العملية. راجع آخر تعديل أولاً.','Undo was not applied because the record changed after this operation. Review the latest change first.'));
        return;
      }
      const removedByUndo = entry.changes.filter(change => !change.before && !!change.after).map(change => change.recordId);
      const restoredByUndo = entry.changes.filter(change => !!change.before && !change.after).map(change => change.recordId);
      if (removedByUndo.length) recordDeletedIds(removedByUndo);
      if (restoredByUndo.length) restoreDeletedIds(restoredByUndo);
      localStorage.setItem('aamaly-undo-skip-next-v1', String(Date.now()));
      localStorage.setItem('aamaly-workspace-v1', JSON.stringify(restored));
      localStorage.setItem(UNDO_HISTORY_KEY, JSON.stringify(removeUndoEntry(readUndoHistory(), entry.id)));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setAuditRefresh(value => value + 1);
      setSettingsNotice(t('تم التراجع عن التعديل المحدد.','The selected change was undone.'));
    } catch {
      setSettingsNotice(t('تعذر تنفيذ التراجع. لم يتم تغيير البيانات.','Undo failed. No data was changed.'));
    }
  };
  const loadCloudBackups = useCallback(async () => {
    setBackupBusy(true);
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error(t('سجّل الدخول أولاً لعرض النسخ السحابية.','Sign in first to load cloud backups.'));
      const { data, error } = await supabase.from('user_backups').select('id,created_at,label,byte_size').eq('user_id', userData.user.id).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      setCloudBackups((data ?? []) as Array<{id:string;created_at:string;label:string;byte_size:number}>);
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('تعذر تحميل النسخ السحابية.','Could not load cloud backups.')); }
    finally { setBackupBusy(false); }
  }, [rtl]);

  const triggerDailyAutoBackup = useCallback(async () => {
    if (autoBackupInFlightRef.current) return;
    autoBackupInFlightRef.current = true;
    try {
      const result = await runDailyAutoBackupIfNeeded({
        client: supabase,
        storageKeys: STORAGE_KEYS,
        cloudReady,
        cloudOffline,
        rtl,
      });
      if (result.status !== 'skipped') {
        setAutoBackupPref(result.pref);
      }
      if (result.status === 'created') {
        setCloudBackupSnapshotHash(result.snapshotHash);
        if (settingsPanel === 'backup') {
          void loadCloudBackups();
        }
      }
    } finally {
      autoBackupInFlightRef.current = false;
    }
  }, [cloudReady, cloudOffline, rtl, settingsPanel, loadCloudBackups]);

  const toggleAutoBackup = () => {
    const nextPref: AutoBackupPref = {
      ...autoBackupPref,
      enabled: !autoBackupPref.enabled,
      lastRetryAtMs: undefined,
    };
    writeAutoBackupPref(nextPref);
    setAutoBackupPref(nextPref);
    if (nextPref.enabled) {
      window.setTimeout(() => {
        void triggerDailyAutoBackup();
      }, 0);
    }
  };

  useEffect(() => {
    if (!cloudReady || !autoBackupPref.enabled) return;
    void triggerDailyAutoBackup();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void triggerDailyAutoBackup();
      }
    };
    const onFocusOrOnline = () => {
      void triggerDailyAutoBackup();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);
    const intervalId = window.setInterval(() => {
      void triggerDailyAutoBackup();
    }, 30 * 60 * 1000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
      window.clearInterval(intervalId);
    };
  }, [cloudReady, autoBackupPref.enabled, triggerDailyAutoBackup]);
  const createCloudBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true); setSettingsNotice('');
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error(t('سجّل الدخول أولاً لإنشاء نسخة سحابية.','Sign in first to create a cloud backup.'));
      const data = collectBackupData();
      const backup = { format: 'aamaly-backup', version: 1, createdAt: new Date().toISOString(), data };
      const serialized = JSON.stringify(backup);
      const { error } = await supabase.from('user_backups').insert({ user_id: userData.user.id, label: t('نسخة احتياطية يدوية','Manual backup'), data: backup, byte_size: new Blob([serialized]).size });
      if (error) throw error;
      setCloudBackupSnapshotHash(JSON.stringify(data));
      setSettingsNotice(t('تم حفظ نسخة احتياطية مستقلة من بيانات هذا الجهاز بنجاح. تظل مزامنة بيانات السحابة الأساسية منفصلة.','A separate backup of this device’s current data was saved. Primary cloud sync remains separate.'));
      await loadCloudBackups();
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('فشل إنشاء النسخة السحابية.','Cloud backup failed.')); }
    finally { setBackupBusy(false); }
  };
  const restoreCloudBackup = async (id: string) => {
    setBackupBusy(true); setSettingsNotice('');
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error(t('سجّل الدخول أولاً لاستعادة النسخة السحابية.','Sign in first to restore a cloud backup.'));
      const { data, error } = await supabase.from('user_backups').select('id,created_at,label,byte_size,data').eq('id', id).eq('user_id', userData.user.id).single();
      if (error) throw error;
      const backup = data?.data as {format?:string;version?:number;data?:unknown;createdAt?:string} | undefined;
      if (!backup || backup.format !== 'aamaly-backup' || backup.version !== 1) throw new Error(t('النسخة السحابية غير صالحة أو إصدارها غير مدعوم.','Cloud backup is invalid or uses an unsupported version.'));
      const details = `${data.label || t('نسخة احتياطية','Backup')} · ${new Date(data.created_at).toLocaleString(rtl?'ar-KW':'en-KW')} · ${(Number(data.byte_size || 0)/1024).toFixed(1)} KB`;
      if (!window.confirm(t('سيتم استعادة النسخة التالية بعد حفظ نسخة أمان من بياناتك الحالية:\n','The following backup will be restored after saving a safety copy of your current data:\n') + details + '\n' + t('هل تريد المتابعة؟','Continue?'))) { setBackupBusy(false); return; }
      await restoreBackupData(backup.data);
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('تعذرت استعادة النسخة السحابية.','Could not restore cloud backup.')); setBackupBusy(false); }
  };
  const restoreLocalBackup = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error(t('حجم الملف أكبر من الحد المسموح (25 ميجابايت).','Backup file exceeds the 25 MB safety limit.'));
      const backup = JSON.parse(await file.text()) as {format?:string;version?:number;data?:unknown};
      if (backup.format !== 'aamaly-backup' || backup.version !== 1) throw new Error(t('ملف النسخة الاحتياطية غير صالح أو إصدارها غير مدعوم.','Backup file is invalid or uses an unsupported version.'));
      if (!window.confirm(t('سيتم استبدال بيانات أعمالي الحالية بمحتوى الملف. هل تريد المتابعة؟','Current Aamaly data will be replaced by this file. Continue?'))) return;
      await restoreBackupData(backup.data);
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('ملف النسخة الاحتياطية غير صالح.','Backup file is invalid.')); }
  };
  const refreshExchangeRate = async () => {
    setBackupBusy(true); setSettingsNotice('');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
      if (!response.ok) throw new Error('Exchange rate request failed');
      const result = await response.json() as { rates?: Record<string, number>; time_last_update_utc?: string; time_next_update_unix?: number };
      const rate = (result.rates?.KWD ?? 0) / (result.rates?.EGP ?? 0);
      if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid exchange rate');
      const updatedAt = result.time_last_update_utc || new Date().toISOString();
      const info = { rate, updatedAt, nextUpdateUnix: result.time_next_update_unix || Math.floor(Date.now()/1000)+86400, provider: 'ExchangeRate-API Open Access' };
      localStorage.setItem('aamaly-fx-egp-kwd-v1', JSON.stringify(info)); setFxInfo(info); syncNow();
      setSettingsNotice(t('تم تحديث سعر الصرف بنجاح.','Exchange rate updated successfully.'));
    } catch { setSettingsNotice(t('تعذر تحديث سعر الصرف. سيظل آخر سعر محفوظ مستخدماً.','Could not refresh the exchange rate. The last saved rate remains in use.')); }
    finally { window.clearTimeout(timer); setBackupBusy(false); }
  };
  const sendChat = async () => {
    const message = chatDraft.trim();
    if (!message || chatSending) return;
    const userMessage: ChatMessage = { id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), createdAt: new Date().toISOString(), role: 'user', content: message };
    const nextMessages = [...chatMessages, userMessage];
    setChatMessages(nextMessages); setChatDraft(''); setChatError(''); setChatSending(true);
    try {
      if (!isSupabaseConfigured) throw new Error(t('إعدادات Supabase غير موجودة في نسخة التطبيق.','Supabase is not configured in this app build.'));
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session) throw new Error(t('انتهت جلسة الدخول. سجّل الدخول مرة أخرى.','Your session expired. Please sign in again.'));
      const financialContext = buildFinancialContextForAI(
        workspaceData as unknown as Record<string, FinanceRecord[]>,
        readCreditCardStore(),
        language,
        localDate(),
        (() => {
          try {
            const raw = localStorage.getItem('aamaly-salary-day-v1');
            const value = raw ? Number(JSON.parse(raw)) : 25;
            return Number.isInteger(value) && value >= 1 && value <= 31 ? value : 25;
          } catch { return 25; }
        })()
      );
      const outgoingMessages = nextMessages.slice(-10).map(item => ({
        role: item.role,
        content: item.content.slice(-1600),
      }));
      const { data, error } = await supabase.functions.invoke('assistant-chat', {
        body: { context: financialContext, messages: outgoingMessages },
      });
      if (error) {
        const details = await extractSupabaseFunctionError(
          error,
          t('تعذر الاتصال بالمساعد.', 'The assistant could not connect.'),
        );
        throw new Error(details.message);
      }
      const reply = (data as { reply?: unknown } | null)?.reply;
      if (typeof reply !== 'string' || !reply.trim()) throw new Error(t('وصل رد غير صالح من المساعد. حاول مرة أخرى.','The assistant returned an invalid response. Please try again.'));
      setChatMessages(current => [...current, { id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), createdAt: new Date().toISOString(), role: 'assistant', content: reply.trim() }]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : t('حدث خطأ غير متوقع.','An unexpected error occurred.'));
    } finally { setChatSending(false); }
  };
  const clearChat = () => {
    if (chatSending) return;
    if (!window.confirm(t('هل تريد مسح كل رسائل المحادثة؟ لا يمكن التراجع عن هذا الإجراء.','Clear all chat messages? This cannot be undone.'))) return;
    setChatMessages([]);
    setChatDraft('');
    setChatError('');
  };
  const switchTo = (id: Section) => {
    setMenuOpen(false);
    if (id === 'assistant') { setAssistantOpen(true); return; }
    if (id === 'wealth' || id === 'goals') {
      try { localStorage.setItem('aamaly-finance-last-tab', id); syncNow(); } catch { /* navigation preference is optional */ }
      setActive('finance');
      window.dispatchEvent(new Event('aamaly-finance-tab-request'));
    } else {
      setActive(id);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const navTitle = (id: Section) => id === 'wealth' ? (rtl ? 'الثروة والأصول' : 'Wealth & assets') : labels[id][rtl ? 0 : 1];
  const navigateFinanceView = (targetTab: string, targetSubview: string) => {
    try {
      localStorage.setItem('aamaly-finance-last-tab', targetTab);
      localStorage.setItem('aamaly-finance-last-subview', targetSubview);
      syncNow();
    } catch {
      /* optional navigation preference */
    }
    setActive('finance');
    window.dispatchEvent(new Event('aamaly-finance-tab-request'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const renderHome = () => {
    const quickTiles: { key: string; ar: string; en: string; icon: typeof Home; colorClass: string; onClick: () => void }[] = [
      {
        key: 'salary-plan',
        ar: 'جدول الراتب',
        en: 'Salary plan',
        icon: Wallet,
        colorClass: 'is-teal',
        onClick: () => navigateFinanceView('salary', 'planning'),
      },
      {
        key: 'household',
        ar: 'مصاريف البيت',
        en: 'Household',
        icon: Home,
        colorClass: 'is-coral',
        onClick: () => navigateFinanceView('commitments', 'household'),
      },
      {
        key: 'egypt-expenses',
        ar: 'مصاريف مصر',
        en: 'Egypt expenses',
        icon: Banknote,
        colorClass: 'is-amber',
        onClick: () => navigateFinanceView('commitments', 'egypt-transfer'),
      },
      {
        key: 'reports',
        ar: 'التقارير',
        en: 'Reports',
        icon: ChartNoAxesCombined,
        colorClass: 'is-sky',
        onClick: () => switchTo('reports'),
      },
    ];
    const due = dashboardStats.nearestDue;
    const kwdActual = dashboardStats.cumulativeCashFlow.KWD ?? { income: 0, expense: 0, net: 0 };
    const egpActual = dashboardStats.cumulativeCashFlow.EGP ?? { income: 0, expense: 0, net: 0 };
    const formatNum = (val: number, cur: string) =>
      val.toLocaleString('en-US', {
        minimumFractionDigits: cur === 'KWD' ? 3 : 2,
        maximumFractionDigits: cur === 'KWD' ? 3 : 2,
      });

    // Exact 3-segment donut proportions from real user wealth & liquidity
    const alloc = dashboardStats.wealthAllocation;
    const r = 36;
    const circ = 2 * Math.PI * r;
    const p1 = alloc.hasData ? Math.max(alloc.propertyPct > 0 ? 0.05 : 0, alloc.propertyPct / 100) : 0.55;
    const p2 = alloc.hasData ? Math.max(alloc.investmentsPct > 0 ? 0.05 : 0, alloc.investmentsPct / 100) : 0.25;
    const p3 = alloc.hasData ? Math.max(alloc.cashPct > 0 ? 0.05 : 0, alloc.cashPct / 100) : 0.20;
    const pNorm = p1 + p2 + p3 || 1;
    const d1 = (p1 / pNorm) * circ;
    const d2 = (p2 / pNorm) * circ;
    const d3 = (p3 / pNorm) * circ;

    return <div className="am-home am-home-redesign fg-home screen-enter">
      {/* 1. Hero Overlapping Liquidity Showcase — Exact Figma Make Composition */}
      <section className="fg-hero-overlap" aria-label={t('السيولة المتوفرة','Available liquidity')}>
        <button
          type="button"
          className="fg-plant-backdrop"
          onClick={() => switchTo('wealth')}
          aria-label={t('الأصول ونمو الثروة','Assets and wealth growth')}
        >
          <svg className="fg-plant-svg" viewBox="0 0 120 150" fill="none" aria-hidden="true">
            <path d="M18 46L20 51L25 53L20 55L18 60L16 55L11 53L16 51Z" fill="#E8C66D"/>
            <path d="M88 30L89.5 33.5L93 35L89.5 36.5L88 40L86.5 36.5L83 35L86.5 33.5Z" fill="#E8C66D"/>
            <g transform="rotate(-14 66 24)">
              <ellipse cx="66" cy="24" rx="12" ry="15" fill="#F0C75E"/>
              <ellipse cx="66" cy="24" rx="8.5" ry="11" stroke="#C89226" strokeWidth="1.5"/>
              <text x="66" y="28" textAnchor="middle" fontSize="11" fontWeight="800" fill="#9A690E">$</text>
            </g>
            <g transform="rotate(24 23 102)">
              <ellipse cx="23" cy="102" rx="9" ry="7" fill="#F0C75E"/>
              <text x="23" y="105" textAnchor="middle" fontSize="8" fontWeight="800" fill="#9A690E">$</text>
            </g>
            <path d="M62 112V48" stroke="#3E7C5D" strokeWidth="4.2" strokeLinecap="round"/>
            <path d="M62 96C40 97 22 86 20 75C34 71 51 78 62 96Z" fill="#5DA87C"/>
            <path d="M62 88C82 86 96 72 95 59C81 59 68 70 62 88Z" fill="#469268"/>
            <path d="M62 72C44 68 32 55 34 43C48 44 58 55 62 72Z" fill="#77BE92"/>
            <path d="M62 64C76 60 85 48 82 37C70 39 63 50 62 64Z" fill="#58A377"/>
            <path d="M62 52C54 45 52 35 58 29C65 34 66 44 62 52Z" fill="#82C99E"/>
            <ellipse cx="62" cy="113" rx="22" ry="5" fill="#8B6352"/>
            <path d="M40 113H84L79 144C78.5 147 76 149 73 149H51C48 149 45.5 147 45 144L40 113Z" fill="#C7A58F"/>
            <path d="M40 113H84L82.5 121H41.5L40 113Z" fill="#B59079"/>
          </svg>
        </button>

        <div className="fg-hero-card am-wealth-card">
          <div className="fg-hero-stripes" aria-hidden="true"/>
          <div className="fg-hero-blob fg-blob-a" aria-hidden="true"/>
          <div className="fg-hero-blob fg-blob-b" aria-hidden="true"/>
          <button
            type="button"
            className="fg-eye-btn"
            onClick={() => setShowBalance(v => !v)}
            aria-label={t('إظهار أو إخفاء الرصيد','Toggle balance')}
          >
            {showBalance ? <Eye size={15}/> : <EyeOff size={15}/>}
          </button>
          <span className="fg-hero-title">{t('السيولة المتوفرة','Available liquidity')}</span>
          <button type="button" className="fg-hero-amount-btn" onClick={() => switchTo('finance')}>
            <strong className="fg-hero-big">
              {showBalance ? formatNum(dashboardStats.kwdBalance, 'KWD') : '••••••'}
              <span className="fg-hero-cur"> {t('د.ك','KWD')}</span>
            </strong>
          </button>
          <div className="fg-hero-egp-row">
            <span className="fg-trend-arrow" aria-hidden="true">↗</span>
            <strong>{showBalance ? formatNum(dashboardStats.egpBalance, 'EGP') : '••••••'}</strong>
            <span>{t('ج.م','EGP')}</span>
            <span className="fg-flag-badge" aria-hidden="true">🇰🇼</span>
          </div>
        </div>
      </section>

      {/* 2. الدخل والمصاريف — Exact Mint & Coral Cards with Smooth Dark-Navy Wavy Sparkline */}
      <section className="fg-section">
        <div className="fg-section-head">
          <h2>{t('الدخل والمصاريف','Income & expenses')}</h2>
        </div>
        <div className="fg-cashflow-grid">
          <button type="button" className="fg-cf-card is-income" onClick={() => switchTo('finance')}>
            <span className="fg-cf-label">{t('الدخل','Income')}</span>
            <strong className="fg-cf-amount">
              {showBalance ? formatNum(kwdActual.income, 'KWD') : '••••'} <small>{t('د.ك','KWD')}</small>
            </strong>
            {egpActual.income > 0 && (
              <span className="fg-cf-sub">
                {showBalance ? `${formatNum(egpActual.income, 'EGP')} ${t('ج.م','EGP')}` : '••••'}
              </span>
            )}
            <svg className="fg-sparkline" viewBox="0 0 200 38" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 30 C 18 10, 36 10, 52 24 C 68 36, 84 14, 102 22 C 122 30, 140 16, 162 24 C 178 30, 190 18, 200 22 L 200 38 L 0 38 Z" fill="rgba(22,34,56,0.08)"/>
              <path d="M0 30 C 18 10, 36 10, 52 24 C 68 36, 84 14, 102 22 C 122 30, 140 16, 162 24 C 178 30, 190 18, 200 22" stroke="#162238" strokeWidth="1.9" fill="none" strokeLinecap="round"/>
            </svg>
          </button>

          <button type="button" className="fg-cf-card is-expense" onClick={() => switchTo('finance')}>
            <span className="fg-cf-label">{t('المصاريف','Expenses')}</span>
            <strong className="fg-cf-amount">
              {showBalance ? formatNum(kwdActual.expense, 'KWD') : '••••'} <small>{t('د.ك','KWD')}</small>
            </strong>
            {egpActual.expense > 0 && (
              <span className="fg-cf-sub">
                {showBalance ? `${formatNum(egpActual.expense, 'EGP')} ${t('ج.م','EGP')}` : '••••'}
              </span>
            )}
            <svg className="fg-sparkline" viewBox="0 0 200 38" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 28 C 20 12, 38 14, 56 26 C 72 34, 88 18, 108 20 C 128 22, 142 36, 162 22 C 178 12, 190 22, 200 28 L 200 38 L 0 38 Z" fill="rgba(22,34,56,0.10)"/>
              <path d="M0 28 C 20 12, 38 14, 56 26 C 72 34, 88 18, 108 20 C 128 22, 142 36, 162 22 C 178 12, 190 22, 200 28" stroke="#162238" strokeWidth="1.9" fill="none" strokeLinecap="round"/>
            </svg>
          </button>
        </div>
      </section>

      {/* 3. الوصول السريع — Exact 5 Overlapping Tilted Tiles (تحويل، حصالة، الفواتير، الاستثمار، التقارير) */}
      <section className="fg-section">
        <div className="fg-section-head">
          <h2>{t('الوصول السريع','Quick access')}</h2>
        </div>
        <div className="fg-quick-wave">
          {quickTiles.map((tile, idx) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.key}
                type="button"
                className={`fg-quick-tile ${tile.colorClass} fg-wave-${idx + 1}`}
                onClick={tile.onClick}
              >
                <Icon size={20} strokeWidth={2}/>
                <strong>{t(tile.ar, tile.en)}</strong>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. الثروة والأصول — Exact Pure-White Card with Hollow 3-Color Donut & Square Icon Rows */}
      {!hiddenDashboardModules.includes('wealth') && (
        <section className="fg-wealth-card-shell">
          <div className="fg-wealth-card-head">
            <h2>{t('الثروة والأصول','Wealth & assets')}</h2>
            <button type="button" className="fg-link-btn" onClick={() => switchTo('wealth')}>
              <span>{t('عرض الكل','View all')}</span>
              <ChevronLeft size={14}/>
            </button>
          </div>
          <div className="fg-wealth-body">
            <div className="fg-wealth-list">
              <button type="button" className="fg-wealth-row" onClick={() => switchTo('wealth')}>
                <span className="fg-wealth-sq is-teal"><Building2 size={15}/></span>
                <div className="fg-wealth-inline">
                  <strong>{t('العقارات','Real estate')} {alloc.propertyPct}%</strong>
                  {showBalance && alloc.propertyKwd > 0 && (
                    <small>{formatNum(alloc.propertyKwd, 'KWD')} {t('د.ك','KWD')}</small>
                  )}
                </div>
              </button>
              <button type="button" className="fg-wealth-row" onClick={() => switchTo('wealth')}>
                <span className="fg-wealth-sq is-coral"><TrendingUp size={15}/></span>
                <div className="fg-wealth-inline">
                  <strong>{t('الأسهم والأصول','Investments')} {alloc.investmentsPct}%</strong>
                  {showBalance && alloc.investmentsKwd > 0 && (
                    <small>{formatNum(alloc.investmentsKwd, 'KWD')} {t('د.ك','KWD')}</small>
                  )}
                </div>
              </button>
              <button type="button" className="fg-wealth-row" onClick={() => switchTo('finance')}>
                <span className="fg-wealth-sq is-emerald"><Banknote size={15}/></span>
                <div className="fg-wealth-inline">
                  <strong>{t('الكاش','Cash')} {alloc.cashPct}%</strong>
                  {showBalance && alloc.cashKwd > 0 && (
                    <small>{formatNum(alloc.cashKwd, 'KWD')} {t('د.ك','KWD')}</small>
                  )}
                </div>
              </button>
            </div>

            <div className="fg-donut-wrap" aria-hidden="true">
              <svg viewBox="0 0 100 100" className="fg-donut-svg">
                <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface-soft)" strokeWidth="18"/>
                <circle
                  cx="50" cy="50" r={r} fill="none" stroke="#18BDC2" strokeWidth="18"
                  strokeDasharray={`${d1} ${circ}`} strokeDashoffset={0}
                  transform="rotate(-90 50 50)"
                />
                <circle
                  cx="50" cy="50" r={r} fill="none" stroke="#FF745C" strokeWidth="18"
                  strokeDasharray={`${d2} ${circ}`} strokeDashoffset={-d1}
                  transform="rotate(-90 50 50)"
                />
                <circle
                  cx="50" cy="50" r={r} fill="none" stroke="#FFD24C" strokeWidth="18"
                  strokeDasharray={`${d3} ${circ}`} strokeDashoffset={-(d1 + d2)}
                  transform="rotate(-90 50 50)"
                />
              </svg>
            </div>
          </div>
        </section>
      )}

      {/* 5. الالتزامات والأهداف — Exact Yellow + Turquoise Side-by-Side Cards */}
      <section className="fg-section">
        <div className="fg-section-head">
          <h2>{t('الالتزامات والأهداف','Obligations & goals')}</h2>
        </div>
        <div className="fg-duo-grid">
          <button type="button" className="fg-duo-card is-amber" onClick={() => switchTo('commitments')}>
            <div className="fg-duo-head">
              <span className="fg-duo-badge">{dashboardStats.totalObligationsCount}</span>
              <CalendarClock size={18}/>
            </div>
            <strong>{t('الأقساط القادمة','Upcoming obligations')}</strong>
            <p>
              {due
                ? `${due.title}${due.amount ? ` · ${due.amount} ${due.currency ?? ''}` : ''}`
                : t('لا توجد استحقاقات مسجلة','No upcoming obligations recorded')}
            </p>
            <small>{due ? due.date : t('اضغط لإدارة الالتزامات','Tap to manage obligations')}</small>
          </button>

          <button type="button" className="fg-duo-card is-teal" onClick={() => switchTo('goals')}>
            <div className="fg-duo-head">
              <span className="fg-duo-badge">{dashboardStats.goalsCount}</span>
              <Target size={18}/>
            </div>
            <strong>{dashboardStats.primaryGoal ? dashboardStats.primaryGoal.title : t('الأهداف المالية','Financial goals')}</strong>
            <p>
              {dashboardStats.primaryGoal
                ? (showBalance
                    ? `${formatNum(dashboardStats.primaryGoal.saved, dashboardStats.primaryGoal.currency)} / ${formatNum(dashboardStats.primaryGoal.target, dashboardStats.primaryGoal.currency)} ${dashboardStats.primaryGoal.currency}`
                    : '•••• / ••••')
                : t('الادخار ومتابعة الإنجاز','Savings and target progress')}
            </p>
            <div className="fg-goal-progress">
              <div className="fg-goal-track">
                <span style={{ width: `${dashboardStats.primaryGoal ? dashboardStats.primaryGoal.percent : dashboardStats.goalsPercent}%` }}/>
              </div>
              <small>{dashboardStats.primaryGoal ? dashboardStats.primaryGoal.percent : dashboardStats.goalsPercent}%</small>
            </div>
          </button>
        </div>
      </section>
    </div>;
  };
  const renderAssistant = () => <section className="assistant-page screen-enter"><div className="assistant-intro"><div className="assistant-orb"><Sparkles size={22}/></div><div className="assistant-intro-copy"><span className="eyebrow">{t('مساعدك الذكي','YOUR AI ASSISTANT')}</span><h2>{t('خلّينا نفكر في خطواتك المالية معًا','Let’s think through your finances together')}</h2><p>{t('اسأل عن التخطيط والميزانية والالتزامات والمفاهيم المالية.','Ask about planning, budgeting, commitments, and financial concepts.')}</p></div><button type="button" className="chat-clear-button" onClick={clearChat} disabled={chatSending || chatMessages.length===0} aria-label={t('مسح الشات','Clear chat')}><Trash2 size={15}/><span>{t('مسح الشات','Clear chat')}</span></button></div><div className="chat-disclosure"><ShieldCheck size={15}/><span>{t('عند إرسال سؤالك، نرسل للمساعد ملخصاً من بياناتك المالية المسجلة لمساعدتك في التحليل. لا ترسل كلمات مرور أو بيانات بطاقات كاملة أو معلومات شديدة الحساسية.','When you send a question, a summary of your saved financial data is sent to the Aamaly server and then to the Groq AI provider for analysis. Do not send passwords, full card details, or highly sensitive information.')}</span></div><div className="chat-window" aria-live="polite">{chatMessages.length === 0 ? <div className="chat-welcome"><div className="chat-welcome-icon"><Bot size={24}/></div><strong>{t('أهلاً بك في مساعد أعمالي','Welcome to Aamaly Assistant')}</strong><span>{t('ابدأ بسؤال، وسأساعدك في فهم الخيارات وترتيب أفكارك.','Start with a question and I’ll help you explore your options.')}</span><div className="chat-suggestions">{(rtl ? ['كيف أبدأ ميزانية شهرية؟','اشرح لي صافي الثروة','كيف أرتب الالتزامات؟'] : ['How do I start a budget?','Explain net worth','How should I prioritize commitments?']).map(s => <button key={s} onClick={() => setChatDraft(s)}>{s}</button>)}</div></div> : <div className="chat-thread">{chatMessages.map((m,i)=><div key={i} className={'chat-message '+m.role}><div className="chat-avatar">{m.role === 'assistant' ? <Bot size={16}/> : <User size={16}/>}</div><div className="chat-bubble">{m.content}</div></div>)}{chatSending && <div className="chat-message assistant"><div className="chat-avatar"><Bot size={16}/></div><div className="chat-bubble typing"><LoaderCircle size={15}/>{t('يفكر...','Thinking...')}</div></div>}</div>}</div>{chatError && <p className="chat-error" role="alert">{chatError}</p>}<form className="chat-composer" onSubmit={e => { e.preventDefault(); void sendChat(); }}><textarea value={chatDraft} onChange={e => setChatDraft(e.target.value)} onKeyDown={e => { if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void sendChat();} }} placeholder={t('اكتب سؤالك هنا...','Write your question...')} rows={2} disabled={chatSending}/><button type="submit" disabled={!chatDraft.trim()||chatSending} aria-label={t('إرسال','Send')}><Send size={17}/></button></form><div className="chat-footnote">{t('قد يخطئ الذكاء الاصطناعي. راجع المعلومات المهمة قبل اتخاذ قرارات مالية.','AI can make mistakes. Verify important information before making financial decisions.')}</div></section>;
  const renderModule = () => {
    const module = modules.find(m => m.id === active);
    if (active === 'account') return <section className="account-page screen-enter"><div className="account-hero"><span className="account-avatar"><User size={28}/></span><div><span className="eyebrow">{t('مركزك الشخصي','YOUR PERSONAL SPACE')}</span><h2>{t('مساحتك','Your space')}</h2><p>{t('مكان واحد لإدارة إعداداتك ومستنداتك ومتابعة تقاريرك وأمان حسابك.','One place for your preferences, documents, reports, and account security.')}</p></div></div><div className="account-shortcut-grid"><button className="submodule-card" onClick={() => switchTo('settings')}><Settings2 size={20}/><strong>{t('الإعدادات والخصوصية','Settings & privacy')}</strong><ChevronLeft size={16}/></button><button className="submodule-card" onClick={() => switchTo('documents')}><FolderOpen size={20}/><strong>{t('مستنداتك','Your documents')}</strong><ChevronLeft size={16}/></button><button className="submodule-card" onClick={() => switchTo('reports')}><ChartNoAxesCombined size={20}/><strong>{t('تقاريرك','Your reports')}</strong><ChevronLeft size={16}/></button></div><div className="surface-card account-actions"><div><ShieldCheck size={20}/><div><strong>{t('أمان الحساب','Account security')}</strong><p>{t('يمكنك تسجيل الخروج من هذا الجهاز في أي وقت.','You can sign out from this device at any time.')}</p></div></div><button className="account-signout-button" onClick={() => window.dispatchEvent(new Event('aamaly:signout'))}>{t('تسجيل الخروج','Sign out')} <ChevronLeft size={16}/></button></div></section>;
    if (active === 'islamic') return <PrayerModule language={language}/>;
    if (active === 'assistant') return renderAssistant();
    if (['finance', 'money', 'people', 'commitments', 'installments', 'salary', 'wealth', 'goals', 'family', 'life', 'documents', 'reports'].includes(active)) {
      return <Suspense fallback={<div className="app-loading" role="status">{language === 'ar' ? 'جارٍ تحميل القسم...' : 'Loading section...'}</div>}><WorkspaceModule section={active as Exclude<Section, 'home' | 'islamic' | 'assistant' | 'account'>} language={language} openCreateSignal={quickAddSignal} quickAddType={quickAddType} onCreateSignalHandled={signal=>{if(signal===quickAddSignal){setQuickAddSignal(0);setQuickAddType('');}}}/></Suspense>;
    }
    const intro = module ? (rtl ? module.desc : moduleDescriptions[active]) : '';
    return <section className="module-workspace screen-enter"><div className="module-hero"><div className={'module-icon large '+(module?.tone || 'mint')}>{module && <module.icon size={26}/>}</div><div><span className="eyebrow">{t('مساحة أعمالي','AAMALY WORKSPACE')}</span><h2>{navTitle(active)}</h2><p>{intro}</p></div>{active !== 'settings' && <button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إضافة جديد','Add new')}</button>}</div>
      {active === 'settings' && <>
        <div className="submodule-grid">{[
          ['language','اللغة','Language',Globe2],['appearance','المظهر','Appearance',Moon],['privacy','الخصوصية والأمان','Privacy & security',ShieldCheck],['backup','النسخ الاحتياطي','Backup & restore',Download],['currency','العملات وأسعار الصرف','Currencies & rates',Coins],['dashboard','تخصيص لوحة التحكم','Dashboard preferences',SlidersHorizontal]
        ].map(([key,ar,en,Icon])=>{const I=Icon as typeof Home;return <button type="button" className={'submodule-card'+(settingsPanel===key?' selected':'')} key={String(key)} onClick={()=>{setSettingsPanel(String(key));setSettingsNotice('');if(key==='backup')void loadCloudBackups();}}><I size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>;})}</div>
        {settingsNotice && <p className="settings-notice" role="status">{settingsNotice}</p>}
        {settingsPanel && <section className="surface-card feature-panel settings-detail">
          <div className="card-heading"><div><span className="eyebrow">{t('إعدادات أعمالي','AAMALY PREFERENCES')}</span><h3>{({language:t('اللغة','Language'),appearance:t('المظهر','Appearance'),privacy:t('الخصوصية والأمان','Privacy & security'),backup:t('النسخ الاحتياطي والاستعادة','Backup & restore'),currency:t('العملات وأسعار الصرف','Currencies & exchange rates'),dashboard:t('تخصيص لوحة التحكم','Dashboard preferences')} as Record<string,string>)[settingsPanel]}</h3></div><button type="button" className="icon-button" onClick={()=>setSettingsPanel(null)} aria-label={t('إغلاق','Close')}><X size={18}/></button></div>
          {settingsPanel==='language' && <div className="settings-choice-row"><button type="button" className={'settings-choice'+(language==='ar'?' active':'')} onClick={()=>setLanguage('ar')}>العربية</button><button type="button" className={'settings-choice'+(language==='en'?' active':'')} onClick={()=>setLanguage('en')}>English</button></div>}
          {settingsPanel==='appearance' && <div className="settings-choice-row"><button type="button" className={'settings-choice'+(!dark?' active':'')} onClick={()=>setDark(false)}><Sun size={17}/>{t('المظهر الفاتح','Light')}</button><button type="button" className={'settings-choice'+(dark?' active':'')} onClick={()=>setDark(true)}><Moon size={17}/>{t('المظهر الداكن','Dark')}</button></div>}
          {settingsPanel==='privacy' && <><div className="settings-option-row"><div><strong>{t('إخفاء الأرصدة في الشاشة الرئيسية','Hide balances on home')}</strong><small>{t('يخفي الأرقام من الشاشة فقط دون تغيير بيانات الحسابات.','Hides figures on screen without changing account data.')}</small></div><button type="button" className={'settings-toggle'+(!showBalance?' active':'')} onClick={()=>setShowBalance(v=>!v)}>{showBalance?t('ظاهرة','Visible'):t('مخفية','Hidden')}</button></div><div className="settings-option-row"><div><strong>{t('جلسة الحساب','Account session')}</strong><small>{t('تسجيل الخروج من هذا الجهاز عند الانتهاء.','Sign out from this device when finished.')}</small></div><button type="button" className="settings-choice" onClick={()=>window.dispatchEvent(new Event('aamaly:signout'))}>{t('تسجيل الخروج','Sign out')}</button></div></>}
          {settingsPanel==='backup' && <><p>{t('احتفظ بنسخة على جهازك ونسخة منفصلة في حسابك السحابي. النسخ السحابية خاصة بحسابك فقط.','Keep one copy on your device and a separate copy in your private cloud account.')}</p><div className="settings-option-row"><div><strong>{t('النسخ الاحتياطي الأونلاين التلقائي يومياً','Daily automatic online backup')}</strong><small>{autoBackupPref.enabled ? (autoBackupPref.lastAutoBackupAt ? t(`مفعّل — آخر نسخة تلقائية: ${new Date(autoBackupPref.lastAutoBackupAt).toLocaleString(rtl?'ar-KW':'en-KW')}`,`Enabled — Last auto backup: ${new Date(autoBackupPref.lastAutoBackupAt).toLocaleString('en-KW')}`) : t('مفعّل — سيحفظ التطبيق نسخة أونلاين تلقائياً مرة كل يوم فور توفر البيانات والاتصال.','Enabled — saves one automatic online backup per day when data and connection are available.')) : t('متوقف — يمكنك تفعيله لأخذ نسخة سحابية يومية تلقائياً دون تدخل منك.','Paused — enable to save a daily online backup automatically.')}{!isSupabaseConfigured ? t(' (يعمل حالياً على التخزين المحلي لعدم ربط خادم السحابة)',' (Preview mode: stored locally until cloud server keys are configured)') : ''}</small></div><button type="button" className={'settings-toggle'+(autoBackupPref.enabled?' active':'')} onClick={toggleAutoBackup}>{autoBackupPref.enabled?t('مفعّل','Enabled'):t('متوقف','Paused')}</button></div><div className="settings-choice-row"><button type="button" className="primary-button" onClick={()=>void exportBackup()}><Download size={17}/>{t('نسخ احتياطي محلي','Local backup')}</button><button type="button" className="primary-button" disabled={backupBusy} onClick={()=>void createCloudBackup()}><ShieldCheck size={17}/>{backupBusy?t('جارٍ الحفظ…','Saving…'):t('نسخ احتياطي أونلاين','Back up online')}</button></div><div className="settings-option-row settings-danger-zone"><div><strong>{t('مسح كل الداتا','Clear all data')}</strong><small>{t('يمسح بيانات هذا الجهاز فقط بعد نجاح النسخ الاحتياطي أونلاين. لن يحذف بيانات السحابة.','Clears this device only after a successful online backup. Cloud data is not deleted.')}</small></div><button type="button" className="settings-choice" disabled={!cloudBackupSnapshotHash || JSON.stringify(collectBackupData()) !== cloudBackupSnapshotHash || backupBusy} onClick={clearAllLocalData}>{t('مسح كل الداتا','Clear all data')}</button></div><label className="settings-file-choice">{t('استعادة من ملف على الجهاز','Restore from local file')}<input type="file" accept="application/json,.json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';void restoreLocalBackup(file);}}/></label><div className="settings-backups-heading"><strong>{t('النسخ السحابية المحفوظة','Saved cloud backups')}</strong><button type="button" className="settings-choice" disabled={backupBusy} onClick={()=>void loadCloudBackups()}><RefreshCw size={15}/>{t('تحديث','Refresh')}</button></div>{cloudBackups.length===0?<p className="settings-muted">{t('لا توجد نسخ سحابية محفوظة بعد.','No cloud backups saved yet.')}</p>:<div className="settings-backup-list">{cloudBackups.map(item=><div className="settings-backup-item" key={item.id}><div><strong>{new Date(item.created_at).toLocaleString(rtl?'ar-KW':'en-KW')}</strong><small>{item.label} · {(item.byte_size/1024).toFixed(1)} KB</small></div><button type="button" className="settings-choice" disabled={backupBusy} onClick={()=>void restoreCloudBackup(item.id)}>{t('استعادة','Restore')}</button></div>)}</div>}<div className="settings-backups-heading"><strong>{t('سجل التعديلات','Change history')}</strong><button type="button" className="settings-choice" onClick={()=>setAuditRefresh(v=>v+1)}>{t('تحديث السجل','Refresh log')}</button></div>{auditEntries.length ? <div className="settings-backup-list">{auditEntries.slice(0,30).map(entry=><div className="settings-backup-item" key={entry.id}><div><strong>{entry.recordLabel}</strong><small>{new Date(entry.at).toLocaleString(rtl?'ar-KW':'en-KW')} · {t(entry.action==='created'?'إضافة':entry.action==='updated'?'تعديل':'حذف',entry.action)} · {entry.changedFields.join('، ')}</small></div></div>)}</div> : <p className="settings-muted">{t('لا توجد تعديلات مسجلة بعد.','No changes have been recorded yet.')}</p>}<div className="settings-backups-heading"><strong>{t('سجل التراجع عن التعديلات','Undo history')}</strong></div>{undoEntries.length ? <div className="settings-backup-list">{undoEntries.slice(0,20).map(entry=><div className="settings-backup-item" key={entry.id}><div><strong>{entry.label}</strong><small>{new Date(entry.at).toLocaleString(rtl?'ar-KW':'en-KW')} · {entry.changes.length} {t('سجل متأثر','records affected')}</small></div><button type="button" className="settings-choice" onClick={()=>undoWorkspaceChange(entry)}>{t('تراجع','Undo')}</button></div>)}</div> : <p className="settings-muted">{t('لا توجد تعديلات قابلة للتراجع حالياً.','No undoable changes are available yet.')}</p>}</>}
          {settingsPanel==='currency' && <><p>{t('تُحفظ المعاملات بعملتها الأصلية. يستخدم التطبيق أحدث سعر متاح لتحويل الجنيه المصري إلى الدينار الكويتي في الجداول التي تحتاج ذلك.','Transactions remain in their original currency. The app uses the latest available rate for EGP-to-KWD conversions where needed.')}</p><div className="settings-rate-card"><span>{t('سعر التحويل الحالي','Current conversion rate')}</span><strong>{fxInfo?.rate?`1 EGP = ${fxInfo.rate.toFixed(6)} KWD`:'—'}</strong><small>{fxInfo?.updatedAt||t('لم يتم تحميل السعر بعد','No rate loaded yet')} · {fxInfo?.provider||'ExchangeRate-API'}</small></div><button type="button" className="primary-button" disabled={backupBusy} onClick={()=>void refreshExchangeRate()}><RefreshCw size={17}/>{backupBusy?t('جارٍ التحديث…','Refreshing…'):t('تحديث سعر الصرف الآن','Refresh exchange rate')}</button></>}
          {settingsPanel==='dashboard' && <><p>{t('اختر الأقسام التي تريد إظهارها في الشاشة الرئيسية. يمكنك إظهارها مرة أخرى في أي وقت.','Choose which modules appear on the home dashboard. You can show them again at any time.')}</p><div className="settings-backup-list">{[['finance','الإدارة المالية','Finance management'],['wealth','الأصول','Assets'],['goals','الأهداف المالية','Financial goals'],['people','الأشخاص والجهات','People & entities'],['family','العائلة والحياة','Family & life'],['documents','المستندات والفواتير','Documents & bills']].map(([id,ar,en])=><div className="settings-backup-item" key={id}><strong>{t(ar,en)}</strong><button type="button" className={'settings-toggle'+(!hiddenDashboardModules.includes(id)?' active':'')} onClick={()=>setHiddenDashboardModules(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])}>{hiddenDashboardModules.includes(id)?t('مخفي','Hidden'):t('ظاهر','Visible')}</button></div>)}</div></>}
        </section>}
        <div className="app-version-card"><div className="app-version-icon"><ShieldCheck size={19}/></div><div className="app-version-copy"><strong>{t('إصدار التطبيق','App version')}</strong><span>{t(OTA_BUILD_ORIGIN === 'local' ? 'أعمالي · نسخة مبنية محلياً (OTA التلقائي متوقف لحمايتها)' : 'أعمالي · نسخة التطبيق المثبتة', OTA_BUILD_ORIGIN === 'local' ? 'Aamaly · Local build (auto OTA paused)' : 'Aamaly · Installed app build')}</span></div><div className="app-version-number"><strong>v{APP_VERSION}</strong><small>{APP_BUILD}</small></div><button type="button" className="settings-choice" onClick={()=>window.dispatchEvent(new Event('aamaly-ota-open'))}>{t('فحص التحديثات','Check updates')}</button></div>
        <div className="surface-card settings-option-row" style={{ marginTop: 12 }}><div><strong>{t('الفحص التلقائي لتحديثات OTA','Automatic OTA update checks')}</strong><small>{t('يُوقف تلقائياً في نسخ الماك حتى لا يصلك تحديث قديم من Codemagic، ويمكنك تشغيله متى شئت.','Paused by default on local Mac builds so older Codemagic OTAs never override them.')}</small></div><button type="button" className={'settings-toggle'+(otaAutoCheckEnabled ? ' active' : '')} onClick={toggleOtaAutoCheck}>{otaAutoCheckEnabled ? t('مفعّل','Enabled') : t('متوقف','Paused')}</button></div>
      </>}
      {active !== 'settings' && <section className="surface-card module-note"><ShieldCheck size={19}/><span>{t('الموديول قيد التأسيس. لن نعرض بيانات مالية افتراضية على أنها بيانات حقيقية.','This module is being established. Sample figures will never be presented as real financial data.')}</span></section>}
    </section>;
  };
  return <div className={'app-shell '+(dark ? 'theme-dark' : 'theme-light')} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    <aside className={'sidebar '+(menuOpen ? 'sidebar-open' : '')}>
      <div className="brand"><div className="brand-mark"><img src="/aamaly-mark.svg" alt="شعار أعمالي"/></div><div><strong>أعمالي</strong><small>AAMALY · YOUR LIFE IN BALANCE</small></div><button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label={t('إغلاق القائمة','Close menu')}><X size={18}/></button></div>
      <section className="drawer-focus" aria-label={t('مساحتك الشخصية','Your personal space')}>
        <div className="drawer-focus-copy"><strong>{t('مساحتك الشخصية','Your personal space')}</strong><small>{t('إدارة أموالك وحياتك من مكان واحد','Manage your money and life in one place')}</small></div>
        <div className="drawer-focus-mark" aria-hidden="true">م</div>
      </section>
      <nav className="side-nav" aria-label={t('القائمة الرئيسية','Main navigation')}>
        {navGroups.map(group => <section className="side-nav-group" key={group.id}>
          <h2 className="side-nav-group-title">{t(group.ar, group.en)}</h2>
          {group.items.map(item => { const Icon=item.icon; return <button type="button" key={item.id} className={'nav-item '+(active===item.id?'active':'')} onClick={()=>switchTo(item.id)} aria-label={navTitle(item.id)} title={navTitle(item.id)} data-tooltip={navTitle(item.id)} aria-current={active===item.id?'page':undefined}><span className="drawer-icon"><Icon size={18}/></span><span className="drawer-label">{navTitle(item.id)}</span>{active===item.id&&<span className="nav-indicator"/>}</button>; })}
        </section>)}
      </nav>
      <div className="sidebar-bottom"><button type="button" className="profile-chip" onClick={() => switchTo('account')}><div><strong>{t('الإعدادات والحساب','Settings & account')}</strong><small>{t('الخصوصية · الأمان · التفضيلات','Privacy · Security · Preferences')}</small></div><span className="drawer-settings-icon" aria-hidden="true">⚙</span></button></div>
    </aside>
    {menuOpen && <button className="scrim" onClick={()=>setMenuOpen(false)} aria-label="Close navigation"/>}
    <main className="main-area"><header className="topbar"><div className="topbar-right-group">
<button className="icon-button mobile-menu" onClick={()=>setMenuOpen(true)} aria-label="Open menu"><Menu size={19}/></button>
<div className="topbar-greeting"><span className="topbar-avatar">م</span><div><strong className="topbar-name">{t('أهلاً، محمد! 👋','Welcome, Mohamed! 👋')}</strong><span>{t('يومك مبارك وسعيد','Have a blessed and joyful day')}</span></div></div></div>
<div className="top-actions">

<button
            className="icon-button notification-button"
            onClick={() => setNotificationsOpen(v => !v)}
            aria-label={t('التنبيهات', 'Notifications')}
          >
            <Bell size={17}/>
            {unreadAlertsCount > 0 && <span className="notif-dot"/>}
          </button>
<button className="icon-button" onClick={()=>setLanguage(rtl?'en':'ar')} aria-label="Switch language"><span className="tiny-label">{rtl?'EN':'ع'}</span></button>
<button className="icon-button" onClick={()=>setDark(v=>!v)} aria-label="Toggle theme">{dark?<Sun size={17}/>:<Moon size={17}/>}</button>
<button className="icon-button topbar-signout" onClick={()=>{if(window.confirm(t('هل تريد تسجيل الخروج؟','Sign out of your account?')))window.dispatchEvent(new Event('aamaly:signout'));}} aria-label={t('تسجيل الخروج','Sign out')} title={t('تسجيل الخروج','Sign out')}><LogOut size={17}/></button></div></header>
{notificationsOpen && (
        <div className="notif-popover-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setNotificationsOpen(false); }}>
          <div className="notif-popover" role="dialog" aria-label={t('التنبيهات', 'Notifications')}>
            <div className="notif-popover-head">
              <strong>
                {t('التنبيهات والتذكيرات', 'Alerts & Reminders')}
                {unreadAlertsCount > 0 && <span className="notif-count-pill">{unreadAlertsCount}</span>}
              </strong>
              <div className="notif-head-actions">
                {unreadAlertsCount > 0 && (
                  <button type="button" className="notif-mark-all" onClick={markAllAlertsRead}>
                    {t('تحديد الكل كمقروء', 'Mark all read')}
                  </button>
                )}
                <button type="button" className="notif-close-btn" onClick={() => setNotificationsOpen(false)} aria-label="Close">
                  <X size={16}/>
                </button>
              </div>
            </div>
            <div className="notif-list">
              {smartAlerts.map(item => {
                const isRead = readAlertIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    className={`notif-item ${isRead ? 'is-read' : 'is-unread'}`}
                    onClick={() => {
                      markAlertRead(item.id);
                      setNotificationsOpen(false);
                      switchTo(item.section);
                    }}
                  >
                    <span className="notif-badge"><Bell size={14}/></span>
                    <div>
                      <strong>{item.title}</strong>
                      <small>{item.detail}</small>
                    </div>
                    {!isRead && <span className="notif-item-unread-dot" aria-hidden="true"/>}
                    <ChevronLeft size={15}/>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <div className="page-content">{active==='home'?renderHome():renderModule()}</div>
      <footer className="app-footer"><span>© 2026 Aamaly</span><span><ShieldCheck size={14}/>{t('بياناتك خاصة وتحت سيطرتك','Your data stays in your control')}</span><span>v{APP_VERSION} · {APP_BUILD}</span></footer>
    </main>
    <nav className="mobile-tabbar" aria-label={t('التنقل الرئيسي','Primary navigation')}>
      <div className="mobile-tabbar-items" dir="rtl">
        <button type="button" className={active==='home'?'selected':''} aria-current={active==='home'?'page':undefined} onClick={()=>switchTo('home')}>
          <Home size={20} strokeWidth={1.7}/><span dir="auto">{t('الرئيسية','Home')}</span>
        </button>
        <button type="button" className={active==='finance'?'selected':''} aria-current={active==='finance'?'page':undefined} onClick={()=>switchTo('finance')}>
          <Wallet size={20} strokeWidth={1.7}/><span dir="auto">{t('الإدارة المالية','Financial Management')}</span>
        </button>
        <button type="button" className={'tab-add assistant-tab'+(assistantOpen?' selected':'')} onClick={()=>switchTo('assistant')} aria-label={t('المساعد الذكي','AI assistant')} title={t('المساعد الذكي','AI assistant')}>
          <Sparkles size={22} strokeWidth={2}/>
          <span dir="auto">{t('المساعد','Assistant')}</span>
        </button>
        <button type="button" className={active==='islamic'?'selected':''} aria-current={active==='islamic'?'page':undefined} onClick={()=>switchTo('islamic')}>
          <Moon size={20} strokeWidth={1.7}/><span dir="auto">{t('الصلاة والعبادات','Prayer & worship')}</span>
        </button>
        <button type="button" className={active==='settings'?'selected':''} aria-current={active==='settings'?'page':undefined} onClick={()=>switchTo('settings')}>
          <Settings2 size={20} strokeWidth={1.7}/><span dir="auto">{t('الإعدادات','Settings')}</span>
        </button>
      </div>
      <div className="mobile-home-indicator" aria-hidden="true"><span/></div>
    </nav>

    {quickAddOpen && <div className="quick-add-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setQuickAddOpen(false);}}>
      <section className="quick-add-sheet" role="dialog" aria-modal="true" aria-label={t('إضافة جديدة','Quick add')}>
        <div className="quick-add-heading"><div><span>{t('إضافة سريعة','QUICK CREATE')}</span><h2>{t('ماذا تريد أن تضيف؟','What would you like to add?')}</h2></div><button onClick={()=>setQuickAddOpen(false)} aria-label={t('إغلاق','Close')}><X size={19}/></button></div>
        <div className="quick-add-grid">
          {[
            {type:'bank',section:'finance' as Section,ar:'حساب بنكي',en:'Bank account',icon:Landmark},{type:'cash',section:'finance' as Section,ar:'حساب كاش',en:'Cash account',icon:Banknote},
            {type:'expense',section:'finance' as Section,ar:'مصروف',en:'Expense',icon:ArrowDownLeft},
            {type:'income',section:'finance' as Section,ar:'إيراد',en:'Income',icon:ArrowUpLeft},
            {type:'transfer',section:'finance' as Section,ar:'تحويل بين حسابات',en:'Account transfer',icon:ArrowLeftRight},
            {type:'installment',section:'finance' as Section,ar:'جدول أقساط',en:'Installment schedule',icon:CalendarDays},
            {type:'association',section:'finance' as Section,ar:'جمعية',en:'Association',icon:Users},
            {type:'asset',section:'finance' as Section,ar:'أصل جديد',en:'Asset',icon:Gem},
            {type:'commitment',section:'finance' as Section,ar:'التزام',en:'Commitment',icon:CalendarClock},
            {type:'goal',section:'finance' as Section,ar:'هدف مالي',en:'Financial goal',icon:Target},
            {type:'person',section:'people' as Section,ar:'شخص أو جهة',en:'Person or entity',icon:Users},
            {type:'bill',section:'life' as Section,ar:'فاتورة أو مهمة',en:'Bill or task',icon:Receipt},
            {type:'document',section:'documents' as Section,ar:'مستند',en:'Document',icon:FileText},
            {type:'family',section:'family' as Section,ar:'مناسبة عائلية',en:'Family event',icon:Heart},
          ].map(item=>{const Icon=item.icon;return <button key={item.type} onClick={()=>{setQuickAddType(item.type);setActive(item.section);setQuickAddOpen(false);setQuickAddSignal(v=>v+1);window.scrollTo({top:0,behavior:'smooth'});}}><span><Icon size={19}/></span><strong>{t(item.ar,item.en)}</strong><ChevronLeft size={15}/></button>;})}
        </div>
      </section>
    </div>}
    {assistantOpen && <div className="assistant-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setAssistantOpen(false);}}>
      <section className="assistant-floating" role="dialog" aria-modal="true" aria-label={t('المساعد الذكي','AI assistant')}>
        <header className="assistant-floating-header"><div><Sparkles size={18}/><strong>{t('مساعد أعمالي','Aamaly Assistant')}</strong></div><div><button type="button" onClick={()=>setAssistantOpen(false)} aria-label={t('إغلاق','Close')}>×</button></div></header>
        {renderAssistant()}
      </section>
    </div>}
    {modal && <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><form className="entry-modal" onSubmit={saveEntry}><div className="modal-heading"><div><span className="eyebrow">{t('إدارة بياناتك','MANAGE YOUR DATA')}</span><h3>{modal==='edit'?t('تعديل السجل','Edit record'):t('إضافة سجل جديد','Add a record')}</h3></div><button type="button" className="icon-button" onClick={()=>setModal(null)} aria-label="Close"><X size={18}/></button></div><label>{t('البيان','Description')}<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder={t('مثال: مصروف المنزل','e.g. Household expense')}/></label><div className="form-two"><label>{t('المبلغ','Amount')}<input required inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.000"/></label><label>{t('النوع','Type')}<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option>مصروف</option><option>دخل</option><option>تحويل</option><option>قسط</option><option>هدف</option></select></label></div><label>{t('التاريخ','Date')}<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label><div className="modal-actions"><button type="button" className="secondary-button" onClick={()=>setModal(null)}>{t('إلغاء','Cancel')}</button><button className="primary-button" type="submit">{t('حفظ','Save')}</button></div></form></div>}
  </div>;
}
const moduleDescriptions: Record<string,string> = {
 money:'Accounts, transactions, transfers, and budgets',people:'People, companies, statements, and settlements',life:'Bills, reminders, and home inventory',settings:'Language, theme, currency, privacy, and backups',commitments:'Debts, receivables, and recurring obligations',installments:'Build schedules and manage each installment',salary:'Salary, leave, forecasts, and end-of-service',wealth:'Properties, vehicles, investments, and net worth',goals:'Savings targets and progress',family:'Family members, events, and shared records',documents:'Contracts, invoices, receipts, and files',reports:'Monthly, yearly, and custom financial reports',islamic:'Prayer times and daily worship tools',assistant:'Ask questions and explore financial scenarios'
};
export default App;
