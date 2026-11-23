import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  buildFinancialContextForAI,
  computeCurrencyTotals,
  computeMonthlyCashFlow,
  isRecordOpen,
  readCreditCardStore,
  type FinanceRecord,
} from './domain/finance-selectors';
import { STORAGE_KEYS, useCloudSync } from './lib/cloud-sync';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  Activity, ArrowDownLeft, ArrowUpLeft, Bell, CalendarDays, CalendarClock, Boxes,
  ChevronLeft, ChevronUp, ChevronDown, FileText, Globe2, Heart,
  Home, Menu, Moon, Plus, Settings2, ShieldCheck,
  Sparkles, Sun, Target, Wallet, Gem, X, Send, Bot, LoaderCircle, User,
  Banknote, ChartNoAxesCombined, Coins, Download, FolderOpen,
  Landmark, Receipt, RefreshCw, SlidersHorizontal,
  Users, Eye, EyeOff, LogOut, Star
} from 'lucide-react';

const PrayerModule = lazy(() => import('./modules/PrayerModule'));
const WorkspaceModule = lazy(() => import('./modules/WorkspaceModule'));
const ControlCenterModule = lazy(() => import('./modules/ControlCenterModule'));

type Language = 'ar' | 'en';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Section = 'home' | 'finance' | 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'islamic' | 'assistant' | 'settings' | 'account';
type Entry = { id: number; title: string; amount: string; date: string; category: string };
const APP_VERSION = '0.1.5';
const APP_BUILD = '2026.11.22-01';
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
const DEFAULT_DASHBOARD_ORDER = ['finance','goals','people','wealth','family','documents'];
function readDashboardOrder(): string[] {
  const raw = readPreference<unknown>('aamaly-dashboard-order-v1', DEFAULT_DASHBOARD_ORDER);
  const saved = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : DEFAULT_DASHBOARD_ORDER;
  return [...saved.filter(id => DEFAULT_DASHBOARD_ORDER.includes(id)), ...DEFAULT_DASHBOARD_ORDER.filter(id => !saved.includes(id))];
}
function readDashboardHiddenModules(): string[] {
  const raw = readPreference<unknown>('aamaly-dashboard-hidden-cards', []);
  const saved = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [];
  try {
    if (localStorage.getItem('aamaly-wealth-home-hidden-v1') !== '1') {
      localStorage.setItem('aamaly-wealth-home-hidden-v1', '1');
      return saved.includes('wealth') ? saved : [...saved, 'wealth'];
    }
  } catch { /* Keep the current preference when storage is unavailable. */ }
  return saved;
}

function readPreference<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored) as T;
  } catch {
    return fallback;
  }
}

type ControlAppearance = { fontFamily: string; fontSize: number; accent: string; radius: number; fontWeight: number; background: string };
type ControlModuleStyle = Partial<ControlAppearance> & { cardBackground?: string; borderColor?: string };
type ControlNavigationPreferences = { hiddenNavigation: string[]; order: string[] };
type HomeCustomSection = { id: string; name: string; archived?: boolean; hiddenHome?: boolean; order?: number; color?: string; icon?: string; background?: string; parentId?: string };
const DEFAULT_NAVIGATION_ORDER = ['finance','people','goals','family','life','documents','reports','islamic','assistant','settings'];
function readHomeCustomSections(): HomeCustomSection[] {
  try {
    const raw = localStorage.getItem('aamaly-control-center-v1');
    const sections = raw ? (JSON.parse(raw) as { sections?: HomeCustomSection[] }).sections : [];
    return Array.isArray(sections) ? sections.filter(section => section && typeof section.id === 'string' && typeof section.name === 'string' && !section.archived && !section.hiddenHome).sort((a,b) => (a.order ?? 0) - (b.order ?? 0)) : [];
  } catch { return []; }
}
function readControlNavigationPreferences(): ControlNavigationPreferences {
  try {
    const raw = localStorage.getItem('aamaly-control-center-v1');
    const modules = raw ? (JSON.parse(raw) as { modules?: Partial<ControlNavigationPreferences> }).modules : undefined;
    const hiddenNavigation = Array.isArray(modules?.hiddenNavigation) ? modules.hiddenNavigation.filter(id => DEFAULT_NAVIGATION_ORDER.includes(id) && id !== 'settings') : [];
    const order = Array.isArray(modules?.order) ? [...modules.order.filter(id => DEFAULT_NAVIGATION_ORDER.includes(id)), ...DEFAULT_NAVIGATION_ORDER.filter(id => !modules.order?.includes(id))] : DEFAULT_NAVIGATION_ORDER;
    return { hiddenNavigation, order };
  } catch { return { hiddenNavigation: [], order: DEFAULT_NAVIGATION_ORDER }; }
}
const DEFAULT_CONTROL_APPEARANCE: ControlAppearance = { fontFamily: 'system', fontSize: 16, accent: '#1b8f79', radius: 16, fontWeight: 400, background: '#FAF7F0' };
function readControlModuleStyles(): Record<string, ControlModuleStyle> {
  try {
    const raw = localStorage.getItem('aamaly-control-center-v1');
    const parsed = raw ? JSON.parse(raw) as { moduleStyles?: Record<string, unknown> } : {};
    const source = parsed.moduleStyles;
    if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
    const allowed = new Set(['finance','money','people','commitments','installments','salary','wealth','goals','family','life','documents','reports']);
    const validColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    const clean: Record<string, ControlModuleStyle> = {};
    for (const [moduleId, rawStyle] of Object.entries(source)) {
      if (!allowed.has(moduleId) || !rawStyle || typeof rawStyle !== 'object' || Array.isArray(rawStyle)) continue;
      const style = rawStyle as Record<string, unknown>;
      const value: ControlModuleStyle = {};
      if (validColor(style.accent)) value.accent = style.accent as string;
      if (validColor(style.background)) value.background = style.background as string;
      if (validColor(style.cardBackground)) value.cardBackground = style.cardBackground as string;
      if (validColor(style.borderColor)) value.borderColor = style.borderColor as string;
      if (Number.isInteger(style.radius) && Number(style.radius) >= 6 && Number(style.radius) <= 28) value.radius = Number(style.radius);
      if (Number.isInteger(style.fontSize) && Number(style.fontSize) >= 13 && Number(style.fontSize) <= 22) value.fontSize = Number(style.fontSize);
      if (typeof style.fontFamily === 'string' && ['system','Arial, sans-serif','"Tahoma", sans-serif','"Georgia", serif'].includes(style.fontFamily)) value.fontFamily = style.fontFamily;
      if ([400,500,600,700,800].includes(Number(style.fontWeight))) value.fontWeight = Number(style.fontWeight);
      if (Object.keys(value).length) clean[moduleId] = value;
    }
    return clean;
  } catch { return {}; }
}
function readControlAppearance(): ControlAppearance {
  try {
    const raw = localStorage.getItem('aamaly-control-center-v1');
    const parsed = raw ? JSON.parse(raw) as { appearance?: Partial<ControlAppearance> } : {};
    const value = { ...DEFAULT_CONTROL_APPEARANCE, ...(parsed.appearance || {}) };
    return {
      fontFamily: typeof value.fontFamily === 'string' ? value.fontFamily : DEFAULT_CONTROL_APPEARANCE.fontFamily,
      fontSize: Number.isFinite(value.fontSize) ? Math.min(22, Math.max(13, value.fontSize)) : 16,
      accent: /^#[0-9a-f]{6}$/i.test(value.accent) ? value.accent : DEFAULT_CONTROL_APPEARANCE.accent,
      radius: Number.isFinite(value.radius) ? Math.min(28, Math.max(6, value.radius)) : 16,
      fontWeight: [400,500,600,700,800].includes(value.fontWeight) ? value.fontWeight : 400,
      background: /^#[0-9a-f]{6}$/i.test(value.background) ? value.background : '#FAF7F0',
    };
  } catch { return DEFAULT_CONTROL_APPEARANCE; }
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
  const { syncNow } = useCloudSync();
  const [language, setLanguage] = useState<Language>(() => readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
  const [dark, setDark] = useState(() => readPreference<unknown>('aamaly-dark-theme', false) === true);
  const [controlAppearance, setControlAppearance] = useState<ControlAppearance>(readControlAppearance);
  const [controlModuleStyles, setControlModuleStyles] = useState<Record<string, ControlModuleStyle>>(readControlModuleStyles);
  const [controlNavigation, setControlNavigation] = useState<ControlNavigationPreferences>(readControlNavigationPreferences);
  const [homeCustomSections, setHomeCustomSections] = useState<HomeCustomSection[]>(readHomeCustomSections);
  const [controlSectionToOpen, setControlSectionToOpen] = useState('');
  // Always start on the home dashboard after a fresh app launch.
  const [active, setActive] = useState<Section>('home');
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
  const [workspaceData, setWorkspaceData] = useState<Record<string, FinanceRecord[]>>(() => {
    try { const raw = localStorage.getItem('aamaly-workspace-v1'); const parsed = raw ? JSON.parse(raw) : {}; return parsed && typeof parsed === 'object' ? parsed : {}; } catch { return {}; }
  });
  const [entries, setEntries] = useState<Entry[]>(() => { try { const saved = localStorage.getItem('aamaly-demo-entries'); return saved ? JSON.parse(saved) as Entry[] : []; } catch { return []; } });
  const [userDisplayName, setUserDisplayName] = useState<string>('');
  const [modal, setModal] = useState<'add' | 'edit' | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [form, setForm] = useState({ title: '', amount: '', date: localDate(), category: 'مصروف' });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => { try { const saved = localStorage.getItem('aamaly-chat-messages'); const parsed: unknown = saved ? JSON.parse(saved) : []; return Array.isArray(parsed) ? parsed.filter((m): m is ChatMessage => !!m && typeof m === 'object' && ['user','assistant'].includes((m as ChatMessage).role) && typeof (m as ChatMessage).content === 'string') : []; } catch { return []; } });
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [settingsPanel, setSettingsPanel] = useState<string | null>(null);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [cloudBackupConfirmed, setCloudBackupConfirmed] = useState(false);
  const [cloudBackups, setCloudBackups] = useState<Array<{id:string;created_at:string;label:string;byte_size:number}>>([]);
  const [hiddenDashboardModules, setHiddenDashboardModules] = useState<string[]>(readDashboardHiddenModules);
  const [dashboardOrder, setDashboardOrder] = useState<string[]>(readDashboardOrder);
  const [fxInfo, setFxInfo] = useState<{rate:number;updatedAt:string;provider?:string} | null>(() => readPreference<{rate:number;updatedAt:string;provider?:string} | null>('aamaly-fx-egp-kwd-v1', null));
  const didMountSyncRef = useRef(false);
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  const resolvedUserName = userDisplayName || t('مساحتك المالية', 'Your workspace');
  const userAvatarInitial = (resolvedUserName.trim().charAt(0) || (rtl ? 'أ' : 'A')).toUpperCase();

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured) return;
    supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      const meta = data.user.user_metadata as Record<string, unknown> | undefined;
      const metaName = typeof meta?.full_name === 'string' && meta.full_name.trim()
        ? meta.full_name.trim()
        : typeof meta?.name === 'string' && meta.name.trim()
          ? meta.name.trim()
          : '';
      const emailPrefix = data.user.email ? data.user.email.split('@')[0] : '';
      setUserDisplayName(metaName || emailPrefix);
    }).catch(() => { /* fallback greeting remains active */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('aamaly-read-alerts', JSON.stringify(readAlertIds));
    } catch { /* ignore */ }
  }, [readAlertIds]);
  useEffect(() => {
    const refreshAppearance = () => { setControlAppearance(readControlAppearance()); setControlModuleStyles(readControlModuleStyles()); setControlNavigation(readControlNavigationPreferences()); setHomeCustomSections(readHomeCustomSections()); setShowBalance(readPreference<boolean>('aamaly-show-balances', true)); setHiddenDashboardModules(readDashboardHiddenModules()); setDashboardOrder(readDashboardOrder()); };
    refreshAppearance();
    window.addEventListener('aamaly-workspace-updated', refreshAppearance);
    window.addEventListener('aamaly-cloud-data-updated', refreshAppearance);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', refreshAppearance);
      window.removeEventListener('aamaly-cloud-data-updated', refreshAppearance);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const moduleStyle = controlModuleStyles[active] || {};
    const appearance = { ...controlAppearance, ...moduleStyle };
    root.style.setProperty('--aamaly-user-font', appearance.fontFamily === 'system' ? 'Cairo, system-ui, sans-serif' : appearance.fontFamily);
    root.style.setProperty('--aamaly-user-font-size', appearance.fontSize + 'px');
    root.style.setProperty('--aamaly-user-accent', appearance.accent);
    root.style.setProperty('--aamaly-user-radius', appearance.radius + 'px');
    root.style.setProperty('--aamaly-user-font-weight', String(appearance.fontWeight));
    root.style.setProperty('--aamaly-user-bg', controlAppearance.background);
    root.style.setProperty('--aamaly-module-bg', appearance.background);
  }, [controlAppearance, controlModuleStyles, active]);
  useEffect(() => {
    const refreshWorkspace = () => {
      try { const raw = localStorage.getItem('aamaly-workspace-v1'); const parsed = raw ? JSON.parse(raw) : {}; setWorkspaceData(parsed && typeof parsed === 'object' ? parsed : {}); } catch { setWorkspaceData({}); }
    };
    window.addEventListener('aamaly-workspace-updated', refreshWorkspace);
    window.addEventListener('focus', refreshWorkspace);
    const refreshFromCloud = () => {
      try {
        refreshWorkspace();
        const saved = localStorage.getItem('aamaly-demo-entries');
        setEntries(saved ? JSON.parse(saved) as Entry[] : []);
        setLanguage(readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
        setDark(readPreference<unknown>('aamaly-dark-theme', false) === true);
        setShowBalance(readPreference<boolean>('aamaly-show-balances', true));
        setHiddenDashboardModules(readDashboardHiddenModules());
        setDashboardOrder(readDashboardOrder());
        setFxInfo(readPreference<{rate:number;updatedAt:string;provider?:string} | null>('aamaly-fx-egp-kwd-v1', null));
        const savedAlerts = localStorage.getItem('aamaly-read-alerts');
        if (savedAlerts) setReadAlertIds(JSON.parse(savedAlerts) as string[]);
      } catch { /* Keep current view if remote data is malformed. */ }
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => { window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud); window.removeEventListener('aamaly-workspace-updated', refreshWorkspace); window.removeEventListener('focus', refreshWorkspace); };
  }, []);
  useEffect(() => {
    try { localStorage.setItem('aamaly-demo-entries', JSON.stringify(entries)); } catch { /* storage may be unavailable */ }
    writePreference('aamaly-language', language);
    writePreference('aamaly-dark-theme', dark);
    writePreference('aamaly-show-balances', showBalance);
    writePreference('aamaly-dashboard-hidden-cards', hiddenDashboardModules);
    writePreference('aamaly-dashboard-order-v1', dashboardOrder);
    if (!didMountSyncRef.current) {
      didMountSyncRef.current = true;
      return;
    }
    syncNow();
  }, [entries, language, dark, showBalance, hiddenDashboardModules, dashboardOrder, syncNow]);
  useEffect(() => { try { localStorage.setItem('aamaly-chat-messages', JSON.stringify(chatMessages)); } catch { /* optional local history */ } }, [chatMessages]);
  useEffect(() => {
    const locked = menuOpen || quickAddOpen || assistantOpen;
    document.body.classList.toggle('aamaly-scroll-locked', locked);
    return () => document.body.classList.remove('aamaly-scroll-locked');
  }, [menuOpen, quickAddOpen, assistantOpen]);
  const navItems = useMemo(() => {
    const items = [
      { id: 'home' as Section, icon: Home }, { id: 'finance' as Section, icon: Wallet },
      { id: 'people' as Section, icon: Users },
      { id: 'goals' as Section, icon: Target }, { id: 'family' as Section, icon: Users },
      { id: 'life' as Section, icon: Home }, { id: 'documents' as Section, icon: FileText }, { id: 'reports' as Section, icon: Activity },
      { id: 'islamic' as Section, icon: Moon }, { id: 'assistant' as Section, icon: Sparkles }, { id: 'settings' as Section, icon: Settings2 },
    ];
    return items.filter(item => item.id === 'home' || !controlNavigation.hiddenNavigation.includes(item.id)).sort((a, b) => {
      if (a.id === 'home') return b.id === 'home' ? 0 : -1;
      if (b.id === 'home') return 1;
      const ai = controlNavigation.order.indexOf(a.id); const bi = controlNavigation.order.indexOf(b.id);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
  }, [controlNavigation]);
  const navGroups = useMemo(() => [
    { id: 'overview', ar: 'الرئيسية', en: 'OVERVIEW', items: navItems.filter(item => item.id === 'home') },
    { id: 'finance', ar: 'الإدارة المالية', en: 'FINANCIAL', items: navItems.filter(item => ['finance','people','wealth','goals'].includes(item.id)) },
    { id: 'life', ar: 'الحياة والخدمات', en: 'LIFE & SERVICES', items: navItems.filter(item => ['family','life','documents','reports','islamic','assistant'].includes(item.id)) },
    { id: 'preferences', ar: 'التفضيلات', en: 'PREFERENCES', items: navItems.filter(item => item.id === 'settings') },
  ], [navItems]);
  const dashboardStats = useMemo(() => {
    const realRows = (section: string) => (workspaceData[section] ?? []).filter(row => !row.isDemo);
    const moneyRows = realRows('money');
    const currencyTotals = computeCurrencyTotals(moneyRows);
    const kwdBalance = currencyTotals.KWD ?? 0;
    const egpBalance = currencyTotals.EGP ?? 0;
    const counts = Object.fromEntries(['money','people','commitments','installments','salary','wealth','goals','family','life','documents'].map(section => [section,realRows(section).length])) as Record<string,number>;
    const activeInstallments = realRows('installments').filter(isRecordOpen);
    const activeObligations = [...realRows('commitments'), ...realRows('installments')].filter(isRecordOpen);
    const dueRows = [...realRows('commitments'), ...realRows('installments')].filter(row => row.date && isRecordOpen(row)).sort((a,b) => a.date.localeCompare(b.date));
    const todayStr = localDate();
    const nearestDue = dueRows.find(row => row.date >= todayStr) ?? dueRows[0] ?? null;
    const monthlyCashFlow = computeMonthlyCashFlow(moneyRows, todayStr.slice(0, 7));
    const primaryFlow = monthlyCashFlow.byCurrency.KWD ?? Object.values(monthlyCashFlow.byCurrency)[0] ?? { income: 0, expense: 0, net: 0 };
    return {
      kwdBalance,
      egpBalance,
      counts,
      installmentsCount: activeInstallments.length,
      totalIncome: primaryFlow.income,
      totalExpense: primaryFlow.expense,
      totalObligationsCount: activeObligations.length,
      goalsCount: counts.goals ?? 0,
      nearestDue,
    };
  }, [workspaceData]);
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
    if (dashboardStats.totalExpense > dashboardStats.totalIncome && dashboardStats.totalExpense > 0) {
      list.push({
        id: 'cash-flow-alert',
        title: t('تنبيه التدفق النقدي', 'Cash flow alert'),
        detail: t('المصروفات المسجلة تتجاوز الدخل الحالي', 'Recorded expenses exceed current income'),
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

  const moveDashboardModule = (id: string, offset: -1 | 1) => setDashboardOrder(current => {
    const order = [...current]; const from = order.indexOf(id); const to = from + offset;
    if (from < 0 || to < 0 || to >= order.length) return current;
    [order[from], order[to]] = [order[to], order[from]];
    return order;
  });

  const markAlertRead = (id: string) => {
    setReadAlertIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  };

  const markAllAlertsRead = () => {
    setReadAlertIds(prev => Array.from(new Set([...prev, ...smartAlerts.map(a => a.id)])));
  };

  const openAdd = () => { setEditing(null); setForm({ title: '', amount: '', date: new Date().toISOString().slice(0, 10), category: 'مصروف' }); setModal('add'); };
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
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(t('محتوى النسخة الاحتياطية غير صالح.','Backup contents are invalid.'));
    const entries = Object.entries(data as Record<string, unknown>);
    const allowedKeys = new Set<string>(STORAGE_KEYS);
    if (!entries.length || entries.some(([key,value]) => !allowedKeys.has(key) || typeof value !== 'string')) {
      throw new Error(t('ملف النسخة يحتوي على مفاتيح غير معروفة أو بيانات غير صالحة. لم يتم تغيير أي بيانات.','The backup contains unknown keys or invalid values. No data was changed.'));
    }
    const totalBytes = entries.reduce((total, [key, value]) => total + new Blob([key, value as string]).size, 0);
    if (totalBytes > 25 * 1024 * 1024) throw new Error(t('حجم النسخة الاحتياطية أكبر من الحد المسموح (25 ميجابايت).','Backup exceeds the 25 MB safety limit.'));
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) throw new Error(t('سجّل الدخول قبل استعادة النسخة حتى تتزامن بياناتك بأمان.','Sign in before restoring so your data can be synced safely.'));

    // Save an independent cloud safety snapshot before touching either local or cloud data.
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

    const cloudData: Record<string, unknown> = {};
    entries.forEach(([key,value]) => { try { cloudData[key] = JSON.parse(value as string); } catch { cloudData[key] = value; } });
    const originalData = currentData;
    try {
      // Stage the validated snapshot locally first; retain the current owner/session metadata.
      for (const key of STORAGE_KEYS) localStorage.removeItem(key);
      entries.forEach(([key,value]) => localStorage.setItem(key, value as string));
      const { error: cloudError } = await supabase.from('user_data').upsert({
        user_id: authData.user.id,
        data: cloudData,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });
      if (cloudError) throw cloudError;
      localStorage.removeItem('aamaly-cloud-dirty-v1');
      localStorage.removeItem('aamaly-local-clear-mode');
      window.location.reload();
    } catch (error) {
      // If local staging or the cloud write fails, restore this device's prior snapshot.
      try {
        for (const key of STORAGE_KEYS) localStorage.removeItem(key);
        Object.entries(originalData).forEach(([key,value]) => localStorage.setItem(key, value));
      } catch { /* Best effort rollback; the cloud safety snapshot remains available. */ }
      throw error;
    }
  };
  const clearAllLocalData = () => {
    if (!cloudBackupConfirmed) {
      setSettingsNotice(t('يجب تنفيذ النسخ الاحتياطي أونلاين بنجاح قبل مسح البيانات.','A successful online backup is required before clearing data.'));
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
  const loadCloudBackups = async () => {
    setBackupBusy(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) {
        setCloudBackups([]);
        return;
      }
      const { data, error } = await supabase
        .from('user_backups')
        .select('id,created_at,label,byte_size')
        .eq('user_id', authData.user.id)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      setCloudBackups((data ?? []) as Array<{id:string;created_at:string;label:string;byte_size:number}>);
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('تعذر تحميل النسخ السحابية.','Could not load cloud backups.')); }
    finally { setBackupBusy(false); }
  };
  const createCloudBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true); setSettingsNotice('');
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error(t('سجّل الدخول أولاً لإنشاء نسخة سحابية.','Sign in first to create a cloud backup.'));
      const data = collectBackupData();
      const backup = { format: 'aamaly-backup', version: 1, createdAt: new Date().toISOString(), data };
      const serialized = JSON.stringify(backup);
      const { error: dataError } = await supabase.from('user_data').upsert({ user_id: userData.user.id, data: Object.fromEntries(Object.entries(data).map(([key,value]) => { try { return [key, JSON.parse(value)]; } catch { return [key, value]; } })), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      if (dataError) throw dataError;
      const { error } = await supabase.from('user_backups').insert({ user_id: userData.user.id, label: t('نسخة احتياطية يدوية','Manual backup'), data: backup, byte_size: new Blob([serialized]).size });
      if (error) throw error;
      setCloudBackupConfirmed(true);
      setSettingsNotice(t('تم تحديث بيانات السحابة وحفظ نسخة احتياطية مستقلة بنجاح.','Cloud data updated and a separate backup copy was saved successfully.'));
      await loadCloudBackups();
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('فشل إنشاء النسخة السحابية.','Cloud backup failed.')); }
    finally { setBackupBusy(false); }
  };
  const restoreCloudBackup = async (id: string) => {
    setBackupBusy(true); setSettingsNotice('');
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error(t('سجّل الدخول أولاً لاستعادة النسخة السحابية.','Sign in first to restore a cloud backup.'));
      const { data, error } = await supabase
        .from('user_backups')
        .select('id,created_at,label,byte_size,data')
        .eq('id', id)
        .eq('user_id', authData.user.id)
        .single();
      if (error) throw error;
      const backup = data?.data as {format?:string;data?:unknown;createdAt?:string} | undefined;
      if (!backup || backup.format !== 'aamaly-backup') throw new Error(t('النسخة السحابية غير صالحة.','Cloud backup is invalid.'));
      const details = `${data.label || t('نسخة احتياطية','Backup')} · ${new Date(data.created_at).toLocaleString(rtl?'ar-KW':'en-KW')} · ${(Number(data.byte_size || 0)/1024).toFixed(1)} KB`;
      if (!window.confirm(t('سيتم استعادة النسخة التالية بعد حفظ نسخة أمان من بياناتك الحالية:\n','The following backup will be restored after saving a safety copy of your current data:\n') + details + '\n' + t('هل تريد المتابعة؟','Continue?'))) { setBackupBusy(false); return; }
      await restoreBackupData(backup.data);
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('تعذرت استعادة النسخة السحابية.','Could not restore cloud backup.')); setBackupBusy(false); }
  };
  const restoreLocalBackup = async (file?: File) => {
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text()) as {format?:string;data?:unknown};
      if (backup.format !== 'aamaly-backup' || !window.confirm(t('سيتم استبدال بيانات أعمالي الحالية بمحتوى الملف. هل تريد المتابعة؟','Current Aamaly data will be replaced by this file. Continue?'))) return;
      await restoreBackupData(backup.data);
    } catch (error) { setSettingsNotice(error instanceof Error ? error.message : t('ملف النسخة الاحتياطية غير صالح.','Backup file is invalid.')); }
  };
  const refreshExchangeRate = async () => {
    setBackupBusy(true); setSettingsNotice('');
    try {
      const response = await fetch('https://open.er-api.com/v6/latest/USD');
      if (!response.ok) throw new Error('Exchange rate request failed');
      const result = await response.json() as { rates?: Record<string, number>; time_last_update_utc?: string; time_next_update_unix?: number };
      const rate = (result.rates?.KWD ?? 0) / (result.rates?.EGP ?? 0);
      if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid exchange rate');
      const updatedAt = result.time_last_update_utc || new Date().toISOString();
      const info = { rate, updatedAt, nextUpdateUnix: result.time_next_update_unix || Math.floor(Date.now()/1000)+86400, provider: 'ExchangeRate-API Open Access' };
      localStorage.setItem('aamaly-fx-egp-kwd-v1', JSON.stringify(info)); setFxInfo(info); syncNow();
      setSettingsNotice(t('تم تحديث سعر الصرف بنجاح.','Exchange rate updated successfully.'));
    } catch { setSettingsNotice(t('تعذر تحديث سعر الصرف. سيظل آخر سعر محفوظ مستخدماً.','Could not refresh the exchange rate. The last saved rate remains in use.')); }
    finally { setBackupBusy(false); }
  };
  const startNewChat = () => {
    if (chatSending) return;
    setChatMessages([]);
    setChatError('');
    setChatDraft('');
  };
  const sendChat = async () => {
    const message = chatDraft.trim();
    if (!message || chatSending) return;
    const previousMessages = chatMessages;
    const userMessage: ChatMessage = { role: 'user', content: message };
    const nextMessages = [...previousMessages, userMessage];
    const outgoingMessages = nextMessages.slice(-10);
    setChatMessages(nextMessages); setChatDraft(''); setChatError(''); setChatSending(true);
    const financialContext = buildFinancialContextForAI(workspaceData, readCreditCardStore(), language, localDate());
    try {
      if (!isSupabaseConfigured) {
        throw new Error(t('إعدادات Supabase غير موجودة في نسخة التطبيق. أعد بناء التطبيق بإعدادات Supabase ثم جرّب مرة أخرى.', 'Supabase is not configured in this app build. Rebuild the app with Supabase settings and try again.'));
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error(t('انتهت جلسة الدخول. سجّل الدخول مرة أخرى.', 'Your session expired. Please sign in again.'));
      const { data, error } = await supabase.functions.invoke<{ reply?: unknown; error?: unknown }>('assistant-chat', {
        body: { context: financialContext, messages: outgoingMessages },
      });
      if (error) {
        let message = error.message || t('تعذر الاتصال بالمساعد.', 'The assistant could not connect.');
        const responseContext = (error as { context?: unknown }).context;
        if (responseContext instanceof Response) {
          const payload = await responseContext.clone().json().catch(() => ({})) as { error?: unknown };
          if (typeof payload.error === 'string') message = payload.error;
        }
        throw new Error(message);
      }
      const reply = data?.reply;
      if (typeof reply !== 'string' || !reply.trim()) {
        throw new Error(t('وصل رد غير صالح من المساعد. حاول مرة أخرى.', 'The assistant returned an invalid response. Please try again.'));
      }
      setChatMessages(current => [...current, { role: 'assistant', content: reply.trim() }]);
    } catch (error) {
      setChatMessages(previousMessages);
      setChatDraft(message);
      setChatError(error instanceof Error ? error.message : t('حدث خطأ غير متوقع.', 'An unexpected error occurred.'));
    } finally { setChatSending(false); }
  };
  const switchTo = (id: Section) => { setMenuOpen(false); if (id === 'assistant') { setAssistantOpen(true); return; } if (id === 'wealth') { try { localStorage.setItem('aamaly-finance-last-tab', JSON.stringify('wealth')); } catch { /* navigation preference is optional */ } setActive('finance'); } else setActive(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const navTitle = (id: Section) => labels[id][rtl ? 0 : 1];
  const renderHome = () => {
    const cleanModules: { id: Section; ar: string; en: string; metricAr: string; metricEn: string; subAr: string; subEn: string; icon: typeof Home; tone: string }[] = [
      { id: 'finance', ar: 'الإدارة المالية', en: 'Finance management', metricAr: `${dashboardStats.counts.money + dashboardStats.counts.commitments + dashboardStats.counts.installments + dashboardStats.counts.salary} سجل`, metricEn: `${dashboardStats.counts.money + dashboardStats.counts.commitments + dashboardStats.counts.installments + dashboardStats.counts.salary} records`, subAr: 'الحسابات والالتزامات والأقساط والرواتب', subEn: 'Accounts, obligations, installments and salary', icon: Wallet, tone: 'mint' },
      { id: 'goals', ar: 'الأهداف المالية', en: 'Financial goals', metricAr: `${dashboardStats.goalsCount} هدف`, metricEn: `${dashboardStats.goalsCount} goals`, subAr: 'الادخار ومتابعة الإنجاز', subEn: 'Savings and progress', icon: Target, tone: 'blue' },
      { id: 'people', ar: 'الأشخاص والجهات', en: 'People & entities', metricAr: `${dashboardStats.counts.people} جهة`, metricEn: `${dashboardStats.counts.people} entities`, subAr: 'ما لك وما عليك مع الآخرين', subEn: 'Receivables and payables', icon: Users, tone: 'gold' },
      { id: 'wealth', ar: 'الأصول والثروة', en: 'Assets & wealth', metricAr: `${dashboardStats.counts.wealth} أصل`, metricEn: `${dashboardStats.counts.wealth} assets`, subAr: 'العقارات والسيارات والاستثمارات', subEn: 'Properties, vehicles and investments', icon: Gem, tone: 'gold' },
      { id: 'family', ar: 'العائلة والحياة', en: 'Family & life', metricAr: `${dashboardStats.counts.family + dashboardStats.counts.life} بند`, metricEn: `${dashboardStats.counts.family + dashboardStats.counts.life} items`, subAr: 'العائلة والفواتير والتذكيرات', subEn: 'Family, bills and reminders', icon: Heart, tone: 'rose' },
      { id: 'documents', ar: 'المستندات والفواتير', en: 'Documents & receipts', metricAr: `${dashboardStats.counts.documents} ملف`, metricEn: `${dashboardStats.counts.documents} files`, subAr: 'العقود والإيصالات والفواتير', subEn: 'Contracts, receipts and invoices', icon: FolderOpen, tone: 'mint' },
    ];
    const due = dashboardStats.nearestDue;
    return <div className="am-home am-home-redesign screen-enter">
      <section className="am-wealth-card am-liquidity-card">
        <div className="am-wealth-ornament am-ornament-one">✧</div><div className="am-wealth-ornament am-ornament-two">✦</div>
        <div className="am-wealth-top"><span>{t('الرصيد المتاح المسجل','RECORDED AVAILABLE BALANCE')}</span><button className="am-visibility" onClick={() => setShowBalance(v => !v)} aria-label={t('إظهار أو إخفاء الرصيد','Toggle balance')}>{showBalance ? <Eye size={16}/> : <EyeOff size={16}/>}</button></div>
        <div className="am-dual-balances">
          <div className="am-currency-box"><small>{t('الكويت','KUWAIT')} · KWD</small><strong>{showBalance ? dashboardStats.kwdBalance.toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3}) : '••••••'} <span>د.ك</span></strong></div>
          <div className="am-currency-divider"/>
          <div className="am-currency-box"><small>{t('مصر','EGYPT')} · EGP</small><strong>{showBalance ? dashboardStats.egpBalance.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) : '••••••'} <span>ج.م</span></strong></div>
        </div>
        <div className="am-liquidity-note">{t('من أرصدة الحسابات البنكية والكاش المسجلة فقط','From recorded bank and cash account balances only')}</div>
      </section>
      <section className="am-dashboard-strip am-dashboard-strip-redesign">
        <button onClick={() => switchTo('commitments')}><strong>{dashboardStats.totalObligationsCount}</strong><span>{t('الالتزامات والأقساط','Obligations')}</span></button>
        <button onClick={() => switchTo('goals')}><strong>{dashboardStats.goalsCount}</strong><span>{t('الأهداف المالية','Financial goals')}</span></button>
        <button className="am-strip-ai" onClick={() => { setAssistantOpen(true); }}><strong><Sparkles size={17}/></strong><span>{t('اسأل أعمالي','Ask Aamaly')}</span></button>
      </section>
      <section className="am-next-due">
        <div className="am-next-due-icon"><CalendarClock size={19}/></div>
        <div className="am-next-due-copy"><span>{t('أقرب استحقاق','NEXT DUE')}</span><strong>{due ? due.title : t('لا توجد استحقاقات مسجلة','No upcoming obligations recorded')}</strong><small>{due ? `${due.date} · ${due.amount ? due.amount + ' ' + (due.currency ?? '') : t('المبلغ غير مسجل','Amount not recorded')}` : t('ستظهر الأقساط والالتزامات هنا','Installments and commitments will appear here')}</small></div>
        <button onClick={() => switchTo('commitments')} aria-label={t('عرض الالتزامات','View obligations')}><ChevronLeft size={17}/></button>
      </section>
      <div className="am-section-heading am-home-modules-heading"><div><span>{t('مساحة العمل الموحدة','UNIFIED WORKSPACE')}</span><h2>{t('أقسام أعمالي','Aamaly modules')}</h2></div><button className="report-action-chip" onClick={() => switchTo('reports')}><ChartNoAxesCombined size={14}/> {t('التقارير','Reports')}</button></div>
      <div className="am-module-grid am-module-grid-redesign">
        {cleanModules.filter(m => !hiddenDashboardModules.includes(m.id)).sort((a,b) => dashboardOrder.indexOf(a.id) - dashboardOrder.indexOf(b.id)).map((m,i) => { const Icon=m.icon; return <button key={m.id} className={'am-module-card am-tone-'+m.tone} style={{animationDelay:(i*25)+'ms'}} onClick={() => switchTo(m.id)}>
          <span className="am-medallion"><Icon size={19}/></span><span className="am-module-copy"><span className="am-module-tag">{rtl ? m.metricAr : m.metricEn}</span><strong>{rtl ? m.ar : m.en}</strong><small>{rtl ? m.subAr : m.subEn}</small></span><ChevronLeft className="am-module-arrow" size={15}/>
        </button>; })}
      </div>
      {homeCustomSections.length > 0 && <section className="am-custom-sections"><div className="am-section-heading"><div><span>{t('مساحتك الخاصة','YOUR CUSTOM SPACE')}</span><h2>{t('أقسامك المخصصة','Your custom sections')}</h2></div></div><div className="am-module-grid">{homeCustomSections.map(section => <button type="button" key={section.id} className="am-module-card" style={{background:section.background || undefined}} onClick={() => { setControlSectionToOpen(section.id); setSettingsPanel('control-center'); setActive('settings'); window.scrollTo({top:0,behavior:'smooth'}); }}><span className="am-medallion" style={{color:section.color || 'var(--green)'}}>{(() => { const CustomIcon = ({ boxes: Boxes, wallet: Wallet, home: Home, users: Users, folder: FolderOpen, target: Target, calendar: CalendarDays, star: Star } as const)[(section.icon || 'boxes') as 'boxes' | 'wallet' | 'home' | 'users' | 'folder' | 'target' | 'calendar' | 'star'] || Boxes; return <CustomIcon size={19}/>; })()}</span><span className="am-module-copy"><strong>{section.parentId ? '↳ ' : ''}{section.name}</strong><small>{t('افتح سجلات هذا القسم','Open this section’s records')}</small></span><ChevronLeft className="am-module-arrow" size={15}/></button>)}</div></section>}
    </div>;
  };
  const renderAssistant = () => <section className="assistant-page screen-enter"><div className="assistant-intro"><div className="assistant-orb"><Sparkles size={22}/></div><div><span className="eyebrow">{t('مساعدك الذكي','YOUR AI ASSISTANT')}</span><h2>{t('خلّينا نفكر في خطواتك المالية معًا','Let’s think through your finances together')}</h2><p>{t('يحلل المساعد سجلاتك المالية المسموح بها، مع إحصاءات مجمعة للأقسام الشخصية، لتقديم إجابات وتقارير أدق.','The assistant analyzes permitted financial records and aggregate statistics from personal modules to provide grounded answers and reports.')}</p></div>{chatMessages.length > 0 && <button type="button" className="settings-choice" onClick={startNewChat} disabled={chatSending}><RefreshCw size={14}/>{t('محادثة جديدة','New chat')}</button>}</div><div className="chat-disclosure"><ShieldCheck size={15}/><span>{t('عند إرسال سؤالك، تُرسل تفاصيل مالية محددة وإحصاءات مجمعة عبر Supabase إلى Groq لمعالجة الرد. لا تُرسل الملاحظات الخاصة أو محتويات المستندات أو تفاصيل الأسرة أو أرقام الحسابات والبطاقات الكاملة.','When you ask a question, selected financial records and aggregate statistics are sent through Supabase to Groq to generate a reply. Private notes, document contents, family details, account numbers, and full card numbers are excluded.')}</span></div><div className="chat-window" aria-live="polite">{chatMessages.length === 0 ? <div className="chat-welcome"><div className="chat-welcome-icon"><Bot size={24}/></div><strong>{t('أهلاً بك في مساعد أعمالي','Welcome to Aamaly Assistant')}</strong><span>{t('اسأل عن أرصدتك أو مصروفات الشهر أو التزاماتك القادمة وسأجيبك من واقع سجلاتك.','Ask about your balances, monthly spending, or upcoming obligations and I will answer from your recorded data.')}</span><div className="chat-suggestions">{(rtl ? ['كم إجمالي أرصدتي الحالية؟','أعطني ملخص مصروفات هذا الشهر ومقارنته بالشهر السابق','ما هي التزاماتي وأقساطي القادمة؟'] : ['What are my total current balances?','Summarize this month expenses vs last month','What are my upcoming obligations and installments?']).map(s => <button key={s} onClick={() => setChatDraft(s)}>{s}</button>)}</div></div> : <div className="chat-thread">{chatMessages.map((m,i)=><div key={i} className={'chat-message '+m.role}><div className="chat-avatar">{m.role === 'assistant' ? <Bot size={16}/> : <User size={16}/>}</div><div className="chat-bubble">{m.content}</div></div>)}{chatSending && <div className="chat-message assistant"><div className="chat-avatar"><Bot size={16}/></div><div className="chat-bubble typing"><LoaderCircle size={15}/>{t('يفكر...','Thinking...')}</div></div>}</div>}</div>{chatError && <p className="chat-error" role="alert">{chatError}</p>}<form className="chat-composer" onSubmit={e => { e.preventDefault(); void sendChat(); }}><textarea value={chatDraft} onChange={e => setChatDraft(e.target.value)} onKeyDown={e => { if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void sendChat();} }} placeholder={t('اكتب سؤالك هنا...','Write your question...')} rows={2} disabled={chatSending}/><button type="submit" disabled={!chatDraft.trim()||chatSending} aria-label={t('إرسال','Send')}><Send size={17}/></button></form><div className="chat-footnote">{t('قد يخطئ الذكاء الاصطناعي. راجع المعلومات المهمة قبل اتخاذ قرارات مالية.','AI can make mistakes. Verify important information before making financial decisions.')}</div></section>;
  const renderModule = () => {
    const module = modules.find(m => m.id === active);
    if (active === 'account') return <section className="account-page screen-enter"><div className="account-hero"><span className="account-avatar"><User size={28}/></span><div><span className="eyebrow">{t('مركزك الشخصي','YOUR PERSONAL SPACE')}</span><h2>{t('مساحتك','Your space')}</h2><p>{t('مكان واحد لإدارة إعداداتك ومستنداتك ومتابعة تقاريرك وأمان حسابك.','One place for your preferences, documents, reports, and account security.')}</p></div></div><div className="account-shortcut-grid"><button className="submodule-card" onClick={() => switchTo('settings')}><Settings2 size={20}/><strong>{t('الإعدادات والخصوصية','Settings & privacy')}</strong><ChevronLeft size={16}/></button><button className="submodule-card" onClick={() => switchTo('documents')}><FolderOpen size={20}/><strong>{t('مستنداتك','Your documents')}</strong><ChevronLeft size={16}/></button><button className="submodule-card" onClick={() => switchTo('reports')}><ChartNoAxesCombined size={20}/><strong>{t('تقاريرك','Your reports')}</strong><ChevronLeft size={16}/></button></div><div className="surface-card account-actions"><div><ShieldCheck size={20}/><div><strong>{t('أمان الحساب','Account security')}</strong><p>{t('يمكنك تسجيل الخروج من هذا الجهاز في أي وقت.','You can sign out from this device at any time.')}</p></div></div><button className="account-signout-button" onClick={() => window.dispatchEvent(new Event('aamaly:signout'))}>{t('تسجيل الخروج','Sign out')} <ChevronLeft size={16}/></button></div></section>;
    if (active === 'islamic') return <PrayerModule language={language}/>;
    if (active === 'assistant') return renderAssistant();
    if (['finance', 'money', 'people', 'commitments', 'installments', 'salary', 'wealth', 'goals', 'family', 'life', 'documents', 'reports'].includes(active)) {
      const moduleStyle = controlModuleStyles[active] || {};
      const moduleAppearance = { ...controlAppearance, ...moduleStyle };
      return <div className="aamaly-module-theme" style={{ background: moduleAppearance.background, color: 'inherit', fontFamily: moduleAppearance.fontFamily === 'system' ? 'Cairo, system-ui, sans-serif' : moduleAppearance.fontFamily, fontSize: moduleAppearance.fontSize, fontWeight: moduleAppearance.fontWeight, borderRadius: moduleAppearance.radius, ['--aamaly-user-accent' as string]: moduleAppearance.accent, ['--aamaly-user-radius' as string]: moduleAppearance.radius + 'px', ['--surface' as string]: moduleAppearance.cardBackground || '#FFFFFF', ['--line' as string]: moduleAppearance.borderColor || '#E2E8F0' } as CSSProperties}><WorkspaceModule section={active as Exclude<Section, 'home' | 'islamic' | 'assistant' | 'account'>} language={language} openCreateSignal={quickAddSignal} quickAddType={quickAddType}/></div>;
    }
    const intro = module ? (rtl ? module.desc : moduleDescriptions[active]) : '';
    return <section className="module-workspace screen-enter"><div className="module-hero"><div className={'module-icon large '+(module?.tone || 'mint')}>{module && <module.icon size={26}/>}</div><div><span className="eyebrow">{t('مساحة أعمالي','AAMALY WORKSPACE')}</span><h2>{navTitle(active)}</h2><p>{intro}</p></div>{active !== 'settings' && <button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إضافة جديد','Add new')}</button>}</div>
      {active === 'settings' && <>
        <div className="submodule-grid">{[
          ['language','اللغة','Language',Globe2],['appearance','المظهر','Appearance',Moon],['privacy','الخصوصية والأمان','Privacy & security',ShieldCheck],['backup','النسخ الاحتياطي','Backup & restore',Download],['currency','العملات وأسعار الصرف','Currencies & rates',Coins],['dashboard','تخصيص لوحة التحكم','Dashboard preferences',SlidersHorizontal],['control-center','مركز التحكم الشامل','Complete Control Center',SlidersHorizontal]
        ].map(([key,ar,en,Icon])=>{const I=Icon as typeof Home;return <button type="button" className={'submodule-card'+(settingsPanel===key?' selected':'')} key={String(key)} onClick={()=>{setSettingsPanel(String(key));setSettingsNotice('');if(key==='control-center')setControlSectionToOpen('');if(key==='backup')void loadCloudBackups();}}><I size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>;})}</div>
        {settingsNotice && <p className="settings-notice" role="status">{settingsNotice}</p>}
        {settingsPanel && <section className="surface-card feature-panel settings-detail">
          <div className="card-heading"><div><span className="eyebrow">{t('إعدادات أعمالي','AAMALY PREFERENCES')}</span><h3>{({language:t('اللغة','Language'),appearance:t('المظهر','Appearance'),privacy:t('الخصوصية والأمان','Privacy & security'),backup:t('النسخ الاحتياطي والاستعادة','Backup & restore'),currency:t('العملات وأسعار الصرف','Currencies & exchange rates'),dashboard:t('تخصيص لوحة التحكم','Dashboard preferences'),'control-center':t('مركز التحكم الشامل','Complete Control Center')} as Record<string,string>)[settingsPanel]}</h3></div><button type="button" className="icon-button" onClick={()=>setSettingsPanel(null)} aria-label={t('إغلاق','Close')}><X size={18}/></button></div>
          {settingsPanel==='language' && <div className="settings-choice-row"><button type="button" className={'settings-choice'+(language==='ar'?' active':'')} onClick={()=>setLanguage('ar')}>العربية</button><button type="button" className={'settings-choice'+(language==='en'?' active':'')} onClick={()=>setLanguage('en')}>English</button></div>}
          {settingsPanel==='appearance' && <div className="settings-choice-row"><button type="button" className={'settings-choice'+(!dark?' active':'')} onClick={()=>setDark(false)}><Sun size={17}/>{t('المظهر الفاتح','Light')}</button><button type="button" className={'settings-choice'+(dark?' active':'')} onClick={()=>setDark(true)}><Moon size={17}/>{t('المظهر الداكن','Dark')}</button></div>}
          {settingsPanel==='privacy' && <><div className="settings-option-row"><div><strong>{t('إخفاء الأرصدة في الشاشة الرئيسية','Hide balances on home')}</strong><small>{t('يخفي الأرقام من الشاشة فقط دون تغيير بيانات الحسابات.','Hides figures on screen without changing account data.')}</small></div><button type="button" className={'settings-toggle'+(!showBalance?' active':'')} onClick={()=>setShowBalance(v=>!v)}>{showBalance?t('ظاهرة','Visible'):t('مخفية','Hidden')}</button></div><div className="settings-option-row"><div><strong>{t('جلسة الحساب','Account session')}</strong><small>{t('تسجيل الخروج من هذا الجهاز عند الانتهاء.','Sign out from this device when finished.')}</small></div><button type="button" className="settings-choice" onClick={()=>window.dispatchEvent(new Event('aamaly:signout'))}>{t('تسجيل الخروج','Sign out')}</button></div></>}
          {settingsPanel==='backup' && <><p>{t('احتفظ بنسخة على جهازك ونسخة منفصلة في حسابك السحابي. النسخ السحابية خاصة بحسابك فقط.','Keep one copy on your device and a separate copy in your private cloud account.')}</p><div className="settings-choice-row"><button type="button" className="primary-button" onClick={()=>void exportBackup()}><Download size={17}/>{t('نسخ احتياطي محلي','Local backup')}</button><button type="button" className="primary-button" disabled={backupBusy} onClick={()=>void createCloudBackup()}><ShieldCheck size={17}/>{backupBusy?t('جارٍ الحفظ…','Saving…'):t('نسخ احتياطي أونلاين','Back up online')}</button></div><div className="settings-option-row settings-danger-zone"><div><strong>{t('مسح كل الداتا','Clear all data')}</strong><small>{t('يمسح بيانات هذا الجهاز فقط بعد نجاح النسخ الاحتياطي أونلاين. لن يحذف بيانات السحابة.','Clears this device only after a successful online backup. Cloud data is not deleted.')}</small></div><button type="button" className="settings-choice" disabled={!cloudBackupConfirmed || backupBusy} onClick={clearAllLocalData}>{t('مسح كل الداتا','Clear all data')}</button></div><label className="settings-file-choice">{t('استعادة من ملف على الجهاز','Restore from local file')}<input type="file" accept="application/json,.json" onChange={e=>void restoreLocalBackup(e.target.files?.[0])}/></label><div className="settings-backups-heading"><strong>{t('النسخ السحابية المحفوظة','Saved cloud backups')}</strong><button type="button" className="settings-choice" disabled={backupBusy} onClick={()=>void loadCloudBackups()}><RefreshCw size={15}/>{t('تحديث','Refresh')}</button></div>{cloudBackups.length===0?<p className="settings-muted">{t('لا توجد نسخ سحابية محفوظة بعد.','No cloud backups saved yet.')}</p>:<div className="settings-backup-list">{cloudBackups.map(item=><div className="settings-backup-item" key={item.id}><div><strong>{new Date(item.created_at).toLocaleString(rtl?'ar-KW':'en-KW')}</strong><small>{item.label} · {(item.byte_size/1024).toFixed(1)} KB</small></div><button type="button" className="settings-choice" disabled={backupBusy} onClick={()=>void restoreCloudBackup(item.id)}>{t('استعادة','Restore')}</button></div>)}</div>}</>}
          {settingsPanel==='currency' && <><p>{t('تُحفظ المعاملات بعملتها الأصلية. يستخدم التطبيق أحدث سعر متاح لتحويل الجنيه المصري إلى الدينار الكويتي في الجداول التي تحتاج ذلك.','Transactions remain in their original currency. The app uses the latest available rate for EGP-to-KWD conversions where needed.')}</p><div className="settings-rate-card"><span>{t('سعر التحويل الحالي','Current conversion rate')}</span><strong>{fxInfo?.rate?`1 EGP = ${fxInfo.rate.toFixed(6)} KWD`:'—'}</strong><small>{fxInfo?.updatedAt||t('لم يتم تحميل السعر بعد','No rate loaded yet')} · {fxInfo?.provider||'ExchangeRate-API'}</small></div><button type="button" className="primary-button" disabled={backupBusy} onClick={()=>void refreshExchangeRate()}><RefreshCw size={17}/>{backupBusy?t('جارٍ التحديث…','Refreshing…'):t('تحديث سعر الصرف الآن','Refresh exchange rate')}</button></>}
          {settingsPanel==='dashboard' && <><p>{t('اختر الأقسام التي تريد إظهارها في الشاشة الرئيسية. يمكنك إظهارها مرة أخرى في أي وقت.','Choose which modules appear on the home dashboard. You can show them again at any time.')}</p><div className="settings-backup-list">{dashboardOrder.map((id,index)=>{const item=({finance:['الإدارة المالية','Finance management'],goals:['الأهداف المالية','Financial goals'],people:['الأشخاص والجهات','People & entities'],wealth:['الأصول والثروة','Assets & wealth'],family:['العائلة والحياة','Family & life'],documents:['المستندات والفواتير','Documents & bills']} as Record<string,[string,string]>)[id];if(!item)return null;return <div className="settings-backup-item" key={id}><strong>{t(item[0],item[1])}</strong><div style={{display:'flex',alignItems:'center',gap:5}}><button type="button" className="settings-choice" disabled={index===0} onClick={()=>moveDashboardModule(id,-1)} aria-label={t('تحريك لأعلى','Move up')}><ChevronUp size={14}/></button><button type="button" className="settings-choice" disabled={index===dashboardOrder.length-1} onClick={()=>moveDashboardModule(id,1)} aria-label={t('تحريك لأسفل','Move down')}><ChevronDown size={14}/></button><button type="button" className={'settings-toggle'+(!hiddenDashboardModules.includes(id)?' active':'')} onClick={()=>setHiddenDashboardModules(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])}>{hiddenDashboardModules.includes(id)?t('مخفي','Hidden'):t('ظاهر','Visible')}</button></div></div>})}</div></>}
           {settingsPanel==='control-center' && <ControlCenterModule language={language} initialSectionId={controlSectionToOpen}/>}
        </section>}
        <div className="app-version-card"><div className="app-version-icon"><ShieldCheck size={19}/></div><div className="app-version-copy"><strong>{t('إصدار التطبيق','App version')}</strong><span>{t('أعمالي · نسخة التطبيق المثبتة','Aamaly · Installed app build')}</span></div><div className="app-version-number"><strong>v{APP_VERSION}</strong><small>{APP_BUILD}</small></div><button type="button" className="settings-choice" onClick={()=>{ if (Capacitor.isNativePlatform()) { window.dispatchEvent(new Event('aamaly-ota-open')); } else { setSettingsNotice(t(`أنت تستخدم نسخة الويب الحديثة (v${APP_VERSION}). التحديثات الهوائية OTA متاحة داخل تطبيق الآيفون المثبّت.`, `You are running the latest web build (v${APP_VERSION}). OTA updates apply to the installed iOS app.`)); } }}>{t('فحص التحديثات','Check updates')}</button></div>
      </>}
      {active !== 'settings' && <section className="surface-card module-note"><ShieldCheck size={19}/><span>{t('الموديول قيد التأسيس. لن نعرض بيانات مالية افتراضية على أنها بيانات حقيقية.','This module is being established. Sample figures will never be presented as real financial data.')}</span></section>}
    </section>;
  };
  return <div className={'app-shell '+(dark ? 'theme-dark' : 'theme-light')} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    <aside className={'sidebar '+(menuOpen ? 'sidebar-open' : '')}>
      <div className="brand"><div className="brand-mark"><img src="/aamaly-mark.svg" alt="شعار أعمالي"/></div><div><strong>أعمالي</strong><small>AAMALY · YOUR LIFE IN BALANCE</small></div><button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label={t('إغلاق القائمة','Close menu')}><X size={18}/></button></div>
      <section className="drawer-focus" aria-label={t('مساحتك الشخصية','Your personal space')}>
        <div className="drawer-focus-copy"><strong>{t('مساحتك الشخصية','Your personal space')}</strong><small>{t('إدارة أموالك وحياتك من مكان واحد','Manage your money and life in one place')}</small></div>
        <div className="drawer-focus-mark" aria-hidden="true">{userAvatarInitial}</div>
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
<div className="topbar-greeting"><span className="topbar-avatar">{userAvatarInitial}</span><div><span>{t('يومك مبارك ومشرق ✦','A bright and blessed day ✦')}</span><strong>{resolvedUserName}</strong></div></div></div>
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
      <div className="page-content"><Suspense fallback={<div className="auth-loading" role="status"><span className="auth-spinner"/><p>{t('جارٍ تحميل القسم…','Loading section…')}</p></div>}>{active==='home'?renderHome():renderModule()}</Suspense></div>
      <footer className="app-footer"><span>© 2026 Aamaly</span><span><ShieldCheck size={14}/>{t('بياناتك خاصة وتحت سيطرتك','Your data stays in your control')}</span><span>v{APP_VERSION} · {APP_BUILD}</span></footer>
    </main>
    <nav className="mobile-tabbar" aria-label={t('التنقل الرئيسي','Primary navigation')}>
      <div className="mobile-tabbar-items" dir={rtl ? 'rtl' : 'ltr'}>
        <button type="button" className={active==='home'?'selected':''} aria-current={active==='home'?'page':undefined} onClick={()=>switchTo('home')}>
          <Home size={20} strokeWidth={1.7}/><span dir="auto">{t('الرئيسية','Home')}</span>
        </button>
        {!controlNavigation.hiddenNavigation.includes('finance') && <button type="button" className={active==='finance'?'selected':''} aria-current={active==='finance'?'page':undefined} onClick={()=>switchTo('finance')}>
          <Wallet size={20} strokeWidth={1.7}/><span dir="auto">{t('الإدارة المالية','Financial Management')}</span>
        </button>}
        <button type="button" className="tab-add" onClick={()=>setQuickAddOpen(true)} aria-label={t('إضافة جديدة','Add new')} title={t('إضافة جديدة','Add new')}>
          <Plus size={24} strokeWidth={2.2}/>
        </button>
        {!controlNavigation.hiddenNavigation.includes('life') && <button type="button" className={active==='life'?'selected':''} aria-current={active==='life'?'page':undefined} onClick={()=>switchTo('life')}>
          <Heart size={20} strokeWidth={1.7}/><span dir="auto">{t('الحياة','Life')}</span>
        </button>}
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
            {type:'installment',section:'finance' as Section,ar:'جدول أقساط',en:'Installment schedule',icon:CalendarDays},
            {type:'association',section:'finance' as Section,ar:'جمعية',en:'Association',icon:Users},
            {type:'asset',section:'finance' as Section,ar:'أصل جديد',en:'Asset',icon:Gem},
            {type:'commitment',section:'finance' as Section,ar:'التزام',en:'Commitment',icon:CalendarClock},
            {type:'goal',section:'goals' as Section,ar:'هدف مالي',en:'Financial goal',icon:Target},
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
