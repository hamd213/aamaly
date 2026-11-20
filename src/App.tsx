import { useEffect, useMemo, useState } from 'react';
import { useCloudSync } from './lib/cloud-sync';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import PrayerModule from './modules/PrayerModule';
import WorkspaceModule from './modules/WorkspaceModule';
import {
  Activity, AlertTriangle, ArrowDownLeft, ArrowUpLeft, Bell, CalendarDays, CalendarClock,
  ChevronLeft, FileText, Globe2, Heart,
  Home, Menu, Moon, Plus, Settings2, ShieldCheck,
  Sparkles, Sun, Target, Trash2, Wallet, Gem, X, Send, Bot, LoaderCircle, User,
  Banknote, ChartNoAxesCombined, Coins, Download, FolderOpen,
  Landmark, Receipt, RefreshCw, SlidersHorizontal,
  Users, Eye, EyeOff, LogOut
} from 'lucide-react';

type Language = 'ar' | 'en';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Section = 'home' | 'finance' | 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'islamic' | 'assistant' | 'settings' | 'account';
type Entry = { id: number; title: string; amount: string; date: string; category: string };

const APP_VERSION = '0.2.0';
const APP_BUILD = '2026.11.20-01';

const labels: Record<Section, [string, string]> = {
  home: ['الرئيسية', 'Home'],
  finance: ['الإدارة المالية', 'Finance'],
  money: ['الحسابات والأموال', 'Money & accounts'],
  people: ['الأشخاص والجهات', 'People & entities'],
  commitments: ['الالتزامات', 'Commitments'],
  installments: ['جدول الأقساط', 'Installments'],
  salary: ['الراتب والتخطيط', 'Salary & planning'],
  wealth: ['الثروة والأصول', 'Wealth & assets'],
  goals: ['الأهداف المالية', 'Financial goals'],
  family: ['العائلة', 'Family'],
  life: ['الحياة والفواتير', 'Life & bills'],
  documents: ['المستندات', 'Documents'],
  reports: ['التقارير', 'Reports'],
  islamic: ['الصلاة والعبادات', 'Prayer & worship'],
  assistant: ['المساعد الذكي', 'AI assistant'],
  settings: ['الإعدادات', 'Settings'],
  account: ['مساحتك', 'Your space'],
};

function readPreference<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored) as T;
  } catch {
    return fallback;
  }
}

const localDate = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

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
  const [active, setActive] = useState<Section>(() => {
    const saved = readPreference<unknown>('aamaly-last-section', 'home');
    const valid: Section[] = ['home', 'finance', 'money', 'people', 'commitments', 'installments', 'salary', 'wealth', 'goals', 'family', 'life', 'documents', 'reports', 'islamic', 'assistant', 'settings', 'account'];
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
  const [clearAllConfirmOpen, setClearAllConfirmOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [pendingCloudRestoreId, setPendingCloudRestoreId] = useState<string | null>(null);
  const [readAlertIds, setReadAlertIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-read-alerts');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [workspaceData, setWorkspaceData] = useState<Record<string, Array<{ id: string; title: string; amount: string; currency: string; date: string; status: string; kind?: string; related?: string; details?: string; isDemo?: boolean }>>>(() => {
    try {
      const raw = localStorage.getItem('aamaly-workspace-v1');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [entries, setEntries] = useState<Entry[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-demo-entries');
      return saved ? JSON.parse(saved) as Entry[] : [];
    } catch {
      return [];
    }
  });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-chat-messages');
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? parsed.filter((m): m is ChatMessage => !!m && typeof m === 'object' && ['user', 'assistant'].includes((m as ChatMessage).role) && typeof (m as ChatMessage).content === 'string')
        : [];
    } catch {
      return [];
    }
  });
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [settingsNotice, setSettingsNotice] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [cloudBackups, setCloudBackups] = useState<Array<{ id: string; created_at: string; label: string; byte_size: number }>>([]);
  const [hiddenDashboardModules, setHiddenDashboardModules] = useState<string[]>(() => readPreference<string[]>('aamaly-dashboard-hidden-cards', []));
  const [fxInfo, setFxInfo] = useState<{ rate: number; updatedAt: string; provider?: string } | null>(() => readPreference<{ rate: number; updatedAt: string; provider?: string } | null>('aamaly-fx-egp-kwd-v1', null));

  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;

  useEffect(() => {
    try {
      localStorage.setItem('aamaly-read-alerts', JSON.stringify(readAlertIds));
    } catch { /* ignore */ }
  }, [readAlertIds]);

  useEffect(() => {
    const refreshWorkspace = () => {
      try {
        const raw = localStorage.getItem('aamaly-workspace-v1');
        const parsed = raw ? JSON.parse(raw) : {};
        setWorkspaceData(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        setWorkspaceData({});
      }
    };
    window.addEventListener('aamaly-workspace-updated', refreshWorkspace);
    window.addEventListener('focus', refreshWorkspace);
    const refreshFromCloud = () => {
      try {
        const saved = localStorage.getItem('aamaly-demo-entries');
        setEntries(saved ? JSON.parse(saved) as Entry[] : []);
        setLanguage(readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
        setDark(readPreference<unknown>('aamaly-dark-theme', false) === true);
        refreshWorkspace();
      } catch { /* Keep current view if remote data is malformed. */ }
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => {
      window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
      window.removeEventListener('aamaly-workspace-updated', refreshWorkspace);
      window.removeEventListener('focus', refreshWorkspace);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('aamaly-demo-entries', JSON.stringify(entries));
      syncNow();
    } catch { /* storage may be unavailable */ }
  }, [entries, syncNow]);

  useEffect(() => {
    writePreference('aamaly-language', language);
    writePreference('aamaly-dark-theme', dark);
    syncNow();
  }, [language, dark, syncNow]);

  useEffect(() => { writePreference('aamaly-show-balances', showBalance); syncNow(); }, [showBalance, syncNow]);
  useEffect(() => { writePreference('aamaly-dashboard-hidden-cards', hiddenDashboardModules); syncNow(); }, [hiddenDashboardModules, syncNow]);
  useEffect(() => { try { localStorage.setItem('aamaly-chat-messages', JSON.stringify(chatMessages)); } catch { /* optional local history */ } }, [chatMessages]);

  useEffect(() => {
    const locked = menuOpen || quickAddOpen || assistantOpen || clearAllConfirmOpen || pendingCloudRestoreId !== null;
    document.body.classList.toggle('aamaly-scroll-locked', locked);
    return () => document.body.classList.remove('aamaly-scroll-locked');
  }, [menuOpen, quickAddOpen, assistantOpen, clearAllConfirmOpen, pendingCloudRestoreId]);

  useEffect(() => {
    if (active === 'settings') {
      void loadCloudBackups();
    }
  }, [active]);

  const navItems = useMemo(() => [
    { id: 'home' as Section, icon: Home },
    { id: 'finance' as Section, icon: Wallet },
    { id: 'installments' as Section, icon: CalendarDays },
    { id: 'wealth' as Section, icon: Gem },
    { id: 'goals' as Section, icon: Target },
    { id: 'people' as Section, icon: Users },
    { id: 'family' as Section, icon: Heart },
    { id: 'life' as Section, icon: Receipt },
    { id: 'documents' as Section, icon: FolderOpen },
    { id: 'reports' as Section, icon: Activity },
    { id: 'islamic' as Section, icon: Moon },
    { id: 'assistant' as Section, icon: Sparkles },
    { id: 'settings' as Section, icon: Settings2 },
  ], []);

  const navGroups = useMemo(() => [
    { id: 'overview', ar: 'نظرة عامة', en: 'OVERVIEW', items: navItems.filter(item => item.id === 'home') },
    { id: 'finance', ar: 'المال والثروة', en: 'FINANCE & WEALTH', items: navItems.filter(item => ['finance', 'installments', 'wealth', 'goals', 'people'].includes(item.id)) },
    { id: 'life', ar: 'الحياة والعبادات', en: 'LIFE & WORSHIP', items: navItems.filter(item => ['family', 'life', 'documents', 'reports', 'islamic'].includes(item.id)) },
    { id: 'system', ar: 'النظام', en: 'SYSTEM', items: navItems.filter(item => ['assistant', 'settings'].includes(item.id)) },
  ], [navItems]);

  const dashboardStats = useMemo(() => {
    const parseVal = (value: string) => Number(String(value ?? '').replace(/[^\d.-]/g, '')) || 0;
    const realRows = (section: string) => (workspaceData[section] ?? []).filter(row => !row.isDemo);
    const moneyRows = realRows('money');
    const balanceRows = moneyRows.filter(row => row.kind === 'bank' || row.kind === 'cash');
    const balanceFor = (account: typeof balanceRows[number]) => {
      const accountName = account.title.trim().toLocaleLowerCase();
      const linkedMovements = moneyRows.filter(row =>
        row.currency === account.currency &&
        (row.related ?? '').trim().toLocaleLowerCase() === accountName &&
        (row.kind === 'income' || row.kind === 'expense')
      );
      return parseVal(account.amount) + linkedMovements.reduce((sum, row) =>
        sum + (row.kind === 'income' ? parseVal(row.amount) : -parseVal(row.amount)), 0);
    };
    const kwdBalance = balanceRows.filter(row => row.currency === 'KWD').reduce((sum, row) => sum + balanceFor(row), 0);
    const egpBalance = balanceRows.filter(row => row.currency === 'EGP').reduce((sum, row) => sum + balanceFor(row), 0);
    const counts = Object.fromEntries(
      ['money', 'people', 'commitments', 'installments', 'salary', 'wealth', 'goals', 'family', 'life', 'documents']
        .map(section => [section, realRows(section).length])
    ) as Record<string, number>;
    const isOpen = (row: { status?: string }) => !['paid', 'received', 'done', 'completed', 'closed', 'collected'].includes((row.status ?? '').toLowerCase());
    const activeInstallments = realRows('installments').filter(isOpen);
    const activeObligations = [...realRows('commitments'), ...realRows('installments')].filter(isOpen);
    const dueRows = [...realRows('commitments'), ...realRows('installments')].filter(row => row.date && isOpen(row)).sort((a, b) => a.date.localeCompare(b.date));
    const today = new Date().toISOString().slice(0, 10);
    const nearestDue = dueRows.find(row => row.date >= today) ?? dueRows[0] ?? null;
    const totalIncome = entries.filter(entry => entry.category === 'دخل').reduce((sum, entry) => sum + parseVal(entry.amount), 0);
    const totalExpense = entries.filter(entry => entry.category === 'مصروف').reduce((sum, entry) => sum + parseVal(entry.amount), 0);
    const totalRecords = Object.values(counts).reduce((sum, n) => sum + n, 0) + entries.length;
    return { kwdBalance, egpBalance, counts, installmentsCount: activeInstallments.length, totalIncome, totalExpense, totalObligationsCount: activeObligations.length, goalsCount: counts.goals ?? 0, nearestDue, totalRecords };
  }, [workspaceData, entries]);

  const smartAlerts = useMemo(() => {
    const list: { id: string; title: string; detail: string; section: Section }[] = [];
    if (dashboardStats.installmentsCount > 0) {
      list.push({
        id: `inst-${dashboardStats.installmentsCount}`,
        title: t('أقساط مسجلة للمتابعة', 'Active installments'),
        detail: t(`لديك ${dashboardStats.installmentsCount} قسط مفتوح في جدولك`, `You have ${dashboardStats.installmentsCount} open installments`),
        section: 'installments',
      });
    }
    if (dashboardStats.totalExpense > dashboardStats.totalIncome && dashboardStats.totalExpense > 0) {
      list.push({
        id: `exp-${dashboardStats.totalExpense}`,
        title: t('تنبيه التدفق النقدي', 'Cash flow alert'),
        detail: t('المصروفات المسجلة تتجاوز الدخل الحالي', 'Recorded expenses exceed current income'),
        section: 'reports',
      });
    }
    if (list.length === 0) {
      list.push({
        id: 'welcome-synced',
        title: t('مساحتك جاهزة ومزامنة', 'Workspace synced & ready'),
        detail: t('لا توجد تنبيهات إضافية الآن. أضف حركة مالية أو قسطًا لمتابعته هنا.', 'No additional alerts right now. Add a transaction or installment to track it here.'),
        section: 'finance',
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

  const collectBackupData = () => {
    const data: Record<string, string> = {};
    Object.keys(localStorage).filter(key => key.startsWith('aamaly-')).sort().forEach(key => {
      const value = localStorage.getItem(key);
      if (value !== null) data[key] = value;
    });
    return data;
  };

  const restoreBackupData = async (data: unknown) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(t('محتوى النسخة الاحتياطية غير صالح.', 'Backup contents are invalid.'));
    const pairEntries = Object.entries(data as Record<string, unknown>);
    if (!pairEntries.length || pairEntries.some(([key, value]) => !key.startsWith('aamaly-') || typeof value !== 'string')) {
      throw new Error(t('ملف النسخة لا يحتوي على بيانات أعمالي الصحيحة.', 'The backup does not contain valid Aamaly data.'));
    }
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) throw new Error(t('سجّل الدخول قبل استعادة النسخة حتى تتزامن بياناتك بأمان.', 'Sign in before restoring so your data can be synced safely.'));
    const cloudData: Record<string, unknown> = {};
    pairEntries.forEach(([key, value]) => {
      try { cloudData[key] = JSON.parse(value as string); } catch { cloudData[key] = value; }
    });
    const { error: cloudError } = await supabase.from('user_data').upsert({ user_id: authData.user.id, data: cloudData, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (cloudError) throw cloudError;
    Object.keys(localStorage).filter(key => key.startsWith('aamaly-')).forEach(key => localStorage.removeItem(key));
    pairEntries.forEach(([key, value]) => localStorage.setItem(key, value as string));
    window.location.reload();
  };

  const clearAllAppData = async () => {
    if (clearingAll) return;
    setClearingAll(true);
    setSettingsNotice('');
    try {
      const preservedKeys = new Set([
        'aamaly-language',
        'aamaly-dark-theme',
        'aamaly-show-balances',
        'aamaly-local-auth-session',
        'aamaly-last-section',
        'aamaly-dashboard-hidden-cards',
        'aamaly-fx-egp-kwd-v1',
      ]);

      Object.keys(localStorage)
        .filter(key => key.startsWith('aamaly-') && !preservedKeys.has(key))
        .forEach(key => localStorage.removeItem(key));

      localStorage.setItem('aamaly-workspace-v1', JSON.stringify({}));
      localStorage.setItem('aamaly-demo-entries', JSON.stringify([]));
      localStorage.setItem('aamaly-chat-messages', JSON.stringify([]));
      localStorage.setItem('aamaly-read-alerts', JSON.stringify([]));

      setWorkspaceData({});
      setEntries([]);
      setChatMessages([]);
      setReadAlertIds([]);

      try {
        const { data: authData } = await supabase.auth.getUser();
        if (authData?.user) {
          const cleanCloudPayload: Record<string, unknown> = {
            'aamaly-language': language,
            'aamaly-dark-theme': dark,
            'aamaly-dashboard-hidden-cards': hiddenDashboardModules,
            'aamaly-show-balances': showBalance,
            'aamaly-fx-egp-kwd-v1': fxInfo,
            'aamaly-read-alerts': [],
            'aamaly-chat-messages': [],
            'aamaly-demo-entries': [],
            'aamaly-workspace-v1': {},
          };
          await supabase.from('user_data').upsert(
            { user_id: authData.user.id, data: cleanCloudPayload, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' }
          );
        }
      } catch {
        // Local wipe succeeded; cloud sync will reconcile on next sync.
      }

      syncNow();
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setClearAllConfirmOpen(false);
      setSettingsNotice(t('تم مسح جميع البيانات المدخلة في البرنامج بنجاح. البرنامج الآن فارغ وجاهز للبدء من جديد.', 'All entered app data has been erased. Your workspace is now clean and ready for a fresh start.'));
    } catch (error) {
      setSettingsNotice(error instanceof Error ? error.message : t('تعذر مسح البيانات. حاول مرة أخرى.', 'Could not erase data. Please try again.'));
    } finally {
      setClearingAll(false);
    }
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
      setSettingsNotice(t('تم تنزيل ملف النسخة الاحتياطية على جهازك بنجاح.', 'Backup file downloaded to your device.'));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setSettingsNotice(t('تعذر إنشاء النسخة الاحتياطية. حاول مرة أخرى.', 'Could not create the backup. Please try again.'));
    }
  };

  const loadCloudBackups = async () => {
    setBackupBusy(true);
    try {
      const { data, error } = await supabase.from('user_backups').select('id,created_at,label,byte_size').order('created_at', { ascending: false }).limit(20);
      if (error) throw error;
      setCloudBackups((data ?? []) as Array<{ id: string; created_at: string; label: string; byte_size: number }>);
    } catch {
      setCloudBackups([]);
    } finally {
      setBackupBusy(false);
    }
  };

  const createCloudBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setSettingsNotice('');
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error(t('سجّل الدخول أولاً لإنشاء نسخة سحابية.', 'Sign in first to create a cloud backup.'));
      const data = collectBackupData();
      const backup = { format: 'aamaly-backup', version: 1, createdAt: new Date().toISOString(), data };
      const serialized = JSON.stringify(backup);
      const { error } = await supabase.from('user_backups').insert({ user_id: userData.user.id, label: t('نسخة احتياطية يدوية', 'Manual backup'), data: backup, byte_size: new Blob([serialized]).size });
      if (error) throw error;
      setSettingsNotice(t('تم حفظ نسخة احتياطية بنجاح.', 'Backup saved successfully.'));
      await loadCloudBackups();
    } catch (error) {
      setSettingsNotice(error instanceof Error ? error.message : t('فشل إنشاء النسخة السحابية.', 'Cloud backup failed.'));
    } finally {
      setBackupBusy(false);
    }
  };

  const executeCloudRestore = async (id: string) => {
    setPendingCloudRestoreId(null);
    setBackupBusy(true);
    setSettingsNotice('');
    try {
      const { data, error } = await supabase.from('user_backups').select('data').eq('id', id).single();
      if (error) throw error;
      const backup = data?.data as { format?: string; data?: unknown } | undefined;
      if (!backup || backup.format !== 'aamaly-backup') throw new Error(t('النسخة السحابية غير صالحة.', 'Cloud backup is invalid.'));
      await restoreBackupData(backup.data);
    } catch (error) {
      setSettingsNotice(error instanceof Error ? error.message : t('تعذرت استعادة النسخة السحابية.', 'Could not restore cloud backup.'));
      setBackupBusy(false);
    }
  };

  const restoreLocalBackup = async (file?: File) => {
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text()) as { format?: string; data?: unknown };
      if (backup.format !== 'aamaly-backup') {
        throw new Error(t('ملف النسخة الاحتياطية غير صالح.', 'Backup file is invalid.'));
      }
      await restoreBackupData(backup.data);
    } catch (error) {
      setSettingsNotice(error instanceof Error ? error.message : t('ملف النسخة الاحتياطية غير صالح.', 'Backup file is invalid.'));
    }
  };

  const refreshExchangeRate = async () => {
    setBackupBusy(true);
    setSettingsNotice('');
    try {
      const response = await fetch('https://open.er-api.com/v6/latest/USD');
      if (!response.ok) throw new Error('Exchange rate request failed');
      const result = await response.json() as { rates?: Record<string, number>; time_last_update_utc?: string; time_next_update_unix?: number };
      const rate = (result.rates?.KWD ?? 0) / (result.rates?.EGP ?? 0);
      if (!Number.isFinite(rate) || rate <= 0) throw new Error('Invalid exchange rate');
      const updatedAt = result.time_last_update_utc || new Date().toISOString();
      const info = { rate, updatedAt, nextUpdateUnix: result.time_next_update_unix || Math.floor(Date.now() / 1000) + 86400, provider: 'ExchangeRate-API Open Access' };
      localStorage.setItem('aamaly-fx-egp-kwd-v1', JSON.stringify(info));
      setFxInfo(info);
      syncNow();
      setSettingsNotice(t('تم تحديث سعر الصرف بنجاح.', 'Exchange rate updated successfully.'));
    } catch {
      setSettingsNotice(t('تعذر تحديث سعر الصرف. سيظل آخر سعر محفوظ مستخدماً.', 'Could not refresh the exchange rate. The last saved rate remains in use.'));
    } finally {
      setBackupBusy(false);
    }
  };

  const sendChat = async () => {
    const message = chatDraft.trim();
    if (!message || chatSending) return;
    const userMessage: ChatMessage = { role: 'user', content: message };
    const nextMessages = [...chatMessages, userMessage];
    setChatMessages(nextMessages);
    setChatDraft('');
    setChatError('');
    setChatSending(true);
    const liveContext = {
      role: 'system',
      content: t(
        `ملخص بيانات أعمالي المسجلة حاليًا (لا تفترض بيانات غير موجودة):
- أرصدة الحسابات البنكية والكاش المسجلة بالكويت: ${dashboardStats.kwdBalance.toFixed(3)} د.ك
- أرصدة الحسابات البنكية والكاش المسجلة بمصر: ${dashboardStats.egpBalance.toFixed(2)} ج.م
- عدد الالتزامات والأقساط المفتوحة: ${dashboardStats.totalObligationsCount}
- عدد الأهداف المالية: ${dashboardStats.goalsCount}
- عدد الأصول المسجلة: ${dashboardStats.counts.wealth ?? 0}
استخدم هذه الأرقام فقط عند السؤال عن البيانات المسجلة، ووضح أنها الأرصدة المدخلة في التطبيق.`,
        `Current recorded Aamaly summary (do not assume missing data):
- Kuwait bank and cash balances: ${dashboardStats.kwdBalance.toFixed(3)} KWD
- Egypt bank and cash balances: ${dashboardStats.egpBalance.toFixed(2)} EGP
- Open commitments and installments: ${dashboardStats.totalObligationsCount}
- Financial goals: ${dashboardStats.goalsCount}
- Recorded assets: ${dashboardStats.counts.wealth ?? 0}
Use these figures only for questions about recorded data and clarify they are balances entered in the app.`
      ),
    };
    try {
      if (!isSupabaseConfigured) {
        throw new Error(t('المساعد السحابي غير مفعّل في الوضع المحلي. أضف إعدادات Supabase وخدمة المحادثة لتفعيله.', 'The cloud assistant is unavailable in local mode. Configure Supabase and the chat API to enable it.'));
      }
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (sessionError || !accessToken) throw new Error(t('انتهت جلسة الدخول. سجّل الدخول مرة أخرى.', 'Your session expired. Please sign in again.'));
      const response = await fetch('https://aamaly.vercel.app/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ context: liveContext.content, messages: nextMessages }),
      });
      const data: { reply?: unknown; error?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : t('تعذر الاتصال بالمساعد.', 'The assistant could not connect.'));
      if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error(t('وصل رد غير صالح من المساعد. حاول مرة أخرى.', 'The assistant returned an invalid response. Please try again.'));
      setChatMessages(current => [...current, { role: 'assistant', content: (data.reply as string).trim() }]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : t('حدث خطأ غير متوقع.', 'An unexpected error occurred.'));
    } finally {
      setChatSending(false);
    }
  };

  const switchTo = (id: Section) => {
    setMenuOpen(false);
    if (id === 'assistant') {
      setAssistantOpen(true);
      return;
    }
    setActive(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navTitle = (id: Section) => labels[id][rtl ? 0 : 1];

  const renderHome = () => {
    const cleanModules: { id: Section; ar: string; en: string; metricAr: string; metricEn: string; subAr: string; subEn: string; icon: typeof Home; tone: string }[] = [
      { id: 'finance', ar: 'الإدارة المالية', en: 'Finance hub', metricAr: `${dashboardStats.counts.money + dashboardStats.counts.commitments + dashboardStats.counts.installments + dashboardStats.counts.salary} سجل`, metricEn: `${dashboardStats.counts.money + dashboardStats.counts.commitments + dashboardStats.counts.installments + dashboardStats.counts.salary} records`, subAr: 'الحسابات والالتزامات والأقساط والراتب', subEn: 'Accounts, obligations, installments & salary', icon: Wallet, tone: 'mint' },
      { id: 'installments', ar: 'جداول الأقساط', en: 'Installments', metricAr: `${dashboardStats.installmentsCount} مفتوح`, metricEn: `${dashboardStats.installmentsCount} open`, subAr: 'إنشاء وتعديل ومتابعة دفعات العقار والجمعيات', subEn: 'Build, edit & track property and group schedules', icon: CalendarDays, tone: 'gold' },
      { id: 'wealth', ar: 'الثروة والأصول', en: 'Wealth & assets', metricAr: `${dashboardStats.counts.wealth} أصل`, metricEn: `${dashboardStats.counts.wealth} assets`, subAr: 'العقارات والسيارات والاستثمارات', subEn: 'Properties, vehicles & investments', icon: Gem, tone: 'gold' },
      { id: 'goals', ar: 'الأهداف المالية', en: 'Financial goals', metricAr: `${dashboardStats.goalsCount} هدف`, metricEn: `${dashboardStats.goalsCount} goals`, subAr: 'خطط الادخار ونسب الإنجاز', subEn: 'Savings targets & completion tracking', icon: Target, tone: 'blue' },
      { id: 'people', ar: 'الأشخاص والجهات', en: 'People & entities', metricAr: `${dashboardStats.counts.people} جهة`, metricEn: `${dashboardStats.counts.people} entities`, subAr: 'ما لك وما عليك مع الأفراد والشركات', subEn: 'Receivables & payables ledger', icon: Users, tone: 'blue' },
      { id: 'family', ar: 'العائلة والحياة', en: 'Family & life', metricAr: `${dashboardStats.counts.family + dashboardStats.counts.life} بند`, metricEn: `${dashboardStats.counts.family + dashboardStats.counts.life} items`, subAr: 'مصروفات الأسرة والفواتير والمستندات', subEn: 'Family expenses, bills & reminders', icon: Heart, tone: 'rose' },
    ];
    const due = dashboardStats.nearestDue;

    return (
      <div className="am-home am-home-v2 screen-enter">
        <section className="am-hero-card">
          <div className="am-hero-head">
            <div>
              <span className="am-hero-eyebrow">{t('الرصيد المتاح المسجل', 'RECORDED AVAILABLE BALANCE')}</span>
              <small className="am-hero-sub">{t('من أرصدة الحسابات البنكية والكاش المسجلة فقط', 'Calculated from recorded bank and cash balances')}</small>
            </div>
            <button
              type="button"
              className="am-visibility-btn"
              onClick={() => setShowBalance(v => !v)}
              aria-label={t('إظهار أو إخفاء الرصيد', 'Toggle balance visibility')}
            >
              {showBalance ? <Eye size={16} /> : <EyeOff size={16} />}
              <span>{showBalance ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}</span>
            </button>
          </div>

          <div className="am-hero-balances">
            <div className="am-balance-col">
              <span className="am-balance-label">{t('الكويت', 'KUWAIT')} · KWD</span>
              <strong className="am-balance-value">
                {showBalance ? dashboardStats.kwdBalance.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : '••••••'}
                <em>{t('د.ك', 'KWD')}</em>
              </strong>
            </div>
            <div className="am-balance-sep" aria-hidden="true" />
            <div className="am-balance-col">
              <span className="am-balance-label">{t('مصر', 'EGYPT')} · EGP</span>
              <strong className="am-balance-value">
                {showBalance ? dashboardStats.egpBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '••••••'}
                <em>{t('ج.م', 'EGP')}</em>
              </strong>
            </div>
          </div>

          <div className="am-hero-actions">
            <button type="button" className="am-hero-action primary" onClick={() => setQuickAddOpen(true)}>
              <Plus size={15} />
              <span>{t('إضافة سريعة', 'Quick add')}</span>
            </button>
            <button type="button" className="am-hero-action" onClick={() => switchTo('installments')}>
              <CalendarDays size={15} />
              <span>{t('جداول الأقساط', 'Installments')}</span>
            </button>
            <button type="button" className="am-hero-action" onClick={() => switchTo('salary')}>
              <Banknote size={15} />
              <span>{t('تخطيط الراتب', 'Salary plan')}</span>
            </button>
          </div>
        </section>

        <section className="am-kpi-strip" aria-label={t('ملخص سريع', 'Quick metrics')}>
          <button type="button" className="am-kpi-tile" onClick={() => switchTo('commitments')}>
            <span>{t('الالتزامات والأقساط', 'Open obligations')}</span>
            <strong>{dashboardStats.totalObligationsCount}</strong>
          </button>
          <button type="button" className="am-kpi-tile" onClick={() => switchTo('installments')}>
            <span>{t('الأقساط المفتوحة', 'Open installments')}</span>
            <strong>{dashboardStats.installmentsCount}</strong>
          </button>
          <button type="button" className="am-kpi-tile" onClick={() => switchTo('wealth')}>
            <span>{t('الأصول المسجلة', 'Recorded assets')}</span>
            <strong>{dashboardStats.counts.wealth ?? 0}</strong>
          </button>
          <button type="button" className="am-kpi-tile" onClick={() => switchTo('goals')}>
            <span>{t('الأهداف المالية', 'Financial goals')}</span>
            <strong>{dashboardStats.goalsCount}</strong>
          </button>
        </section>

        <section className="am-focus-row">
          <div className="am-focus-card am-next-due-v2" onClick={() => switchTo(due ? 'installments' : 'commitments')} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchTo(due ? 'installments' : 'commitments'); } }}>
            <div className="am-focus-icon"><CalendarClock size={18} /></div>
            <div className="am-focus-copy">
              <span className="am-focus-label">{t('أقرب استحقاق قادم', 'NEXT UPCOMING DUE')}</span>
              <strong>{due ? due.title : t('لا توجد استحقاقات قادمة حالياً', 'No upcoming obligations')}</strong>
              <small>
                {due
                  ? `${due.date} · ${due.amount ? `${due.amount} ${due.currency ?? ''}` : t('المبلغ غير مسجل', 'Amount not set')}`
                  : t('أضف قسطاً أو التزاماً لمتابعة موعد سداده هنا', 'Add an installment or commitment to track its due date')}
              </small>
            </div>
            <ChevronLeft size={16} className="am-focus-arrow" />
          </div>

          <div className="am-focus-card am-shortcuts-v2">
            <span className="am-focus-label">{t('وصول مباشر', 'DIRECT ACCESS')}</span>
            <div className="am-shortcuts-row">
              <button type="button" onClick={() => switchTo('islamic')}>
                <Moon size={15} /><span>{t('الصلاة', 'Prayer')}</span>
              </button>
              <button type="button" onClick={() => switchTo('documents')}>
                <FolderOpen size={15} /><span>{t('المستندات', 'Docs')}</span>
              </button>
              <button type="button" onClick={() => switchTo('reports')}>
                <ChartNoAxesCombined size={15} /><span>{t('التقارير', 'Reports')}</span>
              </button>
              <button type="button" onClick={() => setAssistantOpen(true)}>
                <Sparkles size={15} /><span>{t('المساعد', 'Assistant')}</span>
              </button>
            </div>
          </div>
        </section>

        <div className="am-section-header-v2">
          <div>
            <span>{t('مساحة العمل الموحدة', 'UNIFIED WORKSPACE')}</span>
            <h2>{t('أقسام أعمالي', 'Aamaly modules')}</h2>
          </div>
          <button type="button" className="am-link-btn" onClick={() => switchTo('reports')}>
            <ChartNoAxesCombined size={14} />
            <span>{t('التقارير والتحليلات', 'Reports & insights')}</span>
          </button>
        </div>

        <div className="am-module-grid-v2">
          {cleanModules.filter(m => !hiddenDashboardModules.includes(m.id)).map(m => {
            const Icon = m.icon;
            return (
              <button key={m.id} type="button" className={'am-mod-card tone-' + m.tone} onClick={() => switchTo(m.id)}>
                <div className="am-mod-top">
                  <span className="am-mod-icon"><Icon size={18} /></span>
                  <span className="am-mod-metric">{rtl ? m.metricAr : m.metricEn}</span>
                </div>
                <strong>{rtl ? m.ar : m.en}</strong>
                <small>{rtl ? m.subAr : m.subEn}</small>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const renderAssistant = () => (
    <section className="assistant-page screen-enter">
      <div className="assistant-intro">
        <div className="assistant-orb"><Sparkles size={22} /></div>
        <div>
          <span className="eyebrow">{t('مساعدك الذكي', 'YOUR AI ASSISTANT')}</span>
          <h2>{t('خلّينا نفكر في خطواتك المالية معًا', 'Let’s think through your finances together')}</h2>
          <p>{t('اسأل عن التخطيط والميزانية والالتزامات والمفاهيم المالية.', 'Ask about planning, budgeting, commitments, and financial concepts.')}</p>
        </div>
      </div>
      <div className="chat-disclosure">
        <ShieldCheck size={15} />
        <span>{t('المساعد لا يرى سجلاتك المالية تلقائياً حتى الآن. لا ترسل بيانات حساسة.', 'The assistant cannot access your financial records automatically yet. Do not send sensitive details.')}</span>
      </div>
      <div className="chat-window" aria-live="polite">
        {chatMessages.length === 0 ? (
          <div className="chat-welcome">
            <div className="chat-welcome-icon"><Bot size={24} /></div>
            <strong>{t('أهلاً بك في مساعد أعمالي', 'Welcome to Aamaly Assistant')}</strong>
            <span>{t('ابدأ بسؤال، وسأساعدك في فهم الخيارات وترتيب أفكارك.', 'Start with a question and I’ll help you explore your options.')}</span>
            <div className="chat-suggestions">
              {(rtl
                ? ['كيف أبدأ ميزانية شهرية؟', 'اشرح لي صافي الثروة', 'كيف أرتب الالتزامات؟']
                : ['How do I start a budget?', 'Explain net worth', 'How should I prioritize commitments?']
              ).map(s => <button type="button" key={s} onClick={() => setChatDraft(s)}>{s}</button>)}
            </div>
          </div>
        ) : (
          <div className="chat-thread">
            {chatMessages.map((m, i) => (
              <div key={i} className={'chat-message ' + m.role}>
                <div className="chat-avatar">{m.role === 'assistant' ? <Bot size={16} /> : <User size={16} />}</div>
                <div className="chat-bubble">{m.content}</div>
              </div>
            ))}
            {chatSending && (
              <div className="chat-message assistant">
                <div className="chat-avatar"><Bot size={16} /></div>
                <div className="chat-bubble typing"><LoaderCircle size={15} />{t('يفكر...', 'Thinking...')}</div>
              </div>
            )}
          </div>
        )}
      </div>
      {chatError && <p className="chat-error" role="alert">{chatError}</p>}
      <form className="chat-composer" onSubmit={e => { e.preventDefault(); void sendChat(); }}>
        <textarea
          value={chatDraft}
          onChange={e => setChatDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendChat(); } }}
          placeholder={t('اكتب سؤالك هنا...', 'Write your question...')}
          rows={2}
          disabled={chatSending}
        />
        <button type="submit" disabled={!chatDraft.trim() || chatSending} aria-label={t('إرسال', 'Send')}>
          <Send size={17} />
        </button>
      </form>
      <div className="chat-footnote">{t('قد يخطئ الذكاء الاصطناعي. راجع المعلومات المهمة قبل اتخاذ قرارات مالية.', 'AI can make mistakes. Verify important information before making financial decisions.')}</div>
    </section>
  );

  const renderSettings = () => (
    <section className="am-settings-page screen-enter">
      <header className="am-page-hero">
        <div className="am-page-hero-icon"><Settings2 size={22} /></div>
        <div>
          <span className="am-page-eyebrow">{t('إعدادات البرنامج', 'APPLICATION SETTINGS')}</span>
          <h1>{t('الإعدادات والبيانات', 'Settings & data')}</h1>
          <p>{t('تحكم في اللغة والمظهر والخصوصية والنسخ الاحتياطي وإدارة بيانات البرنامج بالكامل.', 'Manage language, theme, privacy, backups, and full workspace data.')}</p>
        </div>
      </header>

      {settingsNotice && (
        <div className="am-settings-banner" role="status">
          <ShieldCheck size={16} />
          <span>{settingsNotice}</span>
          <button type="button" onClick={() => setSettingsNotice('')} aria-label={t('إغلاق', 'Close')}><X size={15} /></button>
        </div>
      )}

      <div className="am-settings-grid">
        <article className="am-settings-card">
          <div className="am-settings-card-head">
            <Globe2 size={18} />
            <div>
              <h2>{t('اللغة والمظهر', 'Language & appearance')}</h2>
              <small>{t('تخصيص لغة الواجهة والوضع الفاتح أو الداكن', 'Switch interface language and light or dark mode')}</small>
            </div>
          </div>
          <div className="am-settings-row">
            <span>{t('لغة التطبيق', 'Language')}</span>
            <div className="am-seg-control">
              <button type="button" className={language === 'ar' ? 'is-active' : ''} onClick={() => setLanguage('ar')}>العربية</button>
              <button type="button" className={language === 'en' ? 'is-active' : ''} onClick={() => setLanguage('en')}>English</button>
            </div>
          </div>
          <div className="am-settings-row">
            <span>{t('المظهر', 'Theme')}</span>
            <div className="am-seg-control">
              <button type="button" className={!dark ? 'is-active' : ''} onClick={() => setDark(false)}><Sun size={14} />{t('فاتح', 'Light')}</button>
              <button type="button" className={dark ? 'is-active' : ''} onClick={() => setDark(true)}><Moon size={14} />{t('داكن', 'Dark')}</button>
            </div>
          </div>
        </article>

        <article className="am-settings-card">
          <div className="am-settings-card-head">
            <ShieldCheck size={18} />
            <div>
              <h2>{t('الخصوصية والأمان', 'Privacy & security')}</h2>
              <small>{t('إخفاء الأرصدة على الشاشة وإدارة جلسة الدخول', 'Control balance visibility and account session')}</small>
            </div>
          </div>
          <div className="am-settings-row">
            <div>
              <strong>{t('عرض الأرصدة في الرئيسية', 'Show balances on home')}</strong>
              <small>{t('إخفاء الأرقام مؤقتاً دون تعديل البيانات', 'Mask balances on screen without changing records')}</small>
            </div>
            <button type="button" className={'am-switch-btn' + (showBalance ? ' is-on' : '')} onClick={() => setShowBalance(v => !v)}>
              {showBalance ? t('ظاهرة', 'Visible') : t('مخفية', 'Hidden')}
            </button>
          </div>
          <div className="am-settings-row">
            <div>
              <strong>{t('جلسة الحساب', 'Account session')}</strong>
              <small>{t('تسجيل الخروج الآمن من هذا الجهاز', 'Sign out safely from this device')}</small>
            </div>
            <button type="button" className="am-outline-btn" onClick={() => window.dispatchEvent(new Event('aamaly:signout'))}>
              <LogOut size={14} />
              <span>{t('تسجيل الخروج', 'Sign out')}</span>
            </button>
          </div>
        </article>

        <article className="am-settings-card">
          <div className="am-settings-card-head">
            <Coins size={18} />
            <div>
              <h2>{t('العملات وسعر الصرف', 'Currencies & FX rate')}</h2>
              <small>{t('تحديث سعر التحويل بين الجنيه المصري والدينار الكويتي', 'Refresh EGP to KWD conversion rate')}</small>
            </div>
          </div>
          <div className="am-fx-box">
            <span>{t('سعر التحويل الحالي', 'Current rate')}</span>
            <strong>{fxInfo?.rate ? `1 EGP = ${fxInfo.rate.toFixed(6)} KWD` : t('لم يتم التحديث بعد', 'Not loaded yet')}</strong>
            <small>{fxInfo?.updatedAt || t('اضغط تحديث لجلب أحدث سعر', 'Click refresh to fetch latest rate')}</small>
          </div>
          <button type="button" className="am-primary-btn" disabled={backupBusy} onClick={() => void refreshExchangeRate()}>
            <RefreshCw size={15} />
            <span>{backupBusy ? t('جارٍ التحديث…', 'Refreshing…') : t('تحديث سعر الصرف الآن', 'Refresh exchange rate')}</span>
          </button>
        </article>

        <article className="am-settings-card">
          <div className="am-settings-card-head">
            <SlidersHorizontal size={18} />
            <div>
              <h2>{t('تخصيص الشاشة الرئيسية', 'Customize home screen')}</h2>
              <small>{t('أظهر أو أخفِ الأقسام التي تظهر في الصفحة الرئيسية', 'Show or hide modules displayed on the home dashboard')}</small>
            </div>
          </div>
          <div className="am-toggle-list">
            {[
              ['finance', 'الإدارة المالية', 'Finance hub'],
              ['installments', 'جداول الأقساط', 'Installments'],
              ['wealth', 'الثروة والأصول', 'Wealth & assets'],
              ['goals', 'الأهداف المالية', 'Financial goals'],
              ['people', 'الأشخاص والجهات', 'People & entities'],
              ['family', 'العائلة والحياة', 'Family & life'],
            ].map(([id, ar, en]) => {
              const visible = !hiddenDashboardModules.includes(id);
              return (
                <div className="am-toggle-row" key={id}>
                  <span>{t(ar, en)}</span>
                  <button
                    type="button"
                    className={'am-switch-btn' + (visible ? ' is-on' : '')}
                    onClick={() => setHiddenDashboardModules(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])}
                  >
                    {visible ? t('ظاهر', 'Visible') : t('مخفي', 'Hidden')}
                  </button>
                </div>
              );
            })}
          </div>
        </article>

        <article className="am-settings-card am-span-2">
          <div className="am-settings-card-head">
            <Download size={18} />
            <div>
              <h2>{t('النسخ الاحتياطي والاستعادة', 'Backup & restore')}</h2>
              <small>{t('احفظ نسخة من بياناتك محلياً على جهازك أو في حسابك واستعدها في أي وقت', 'Save a copy locally or to your cloud account and restore anytime')}</small>
            </div>
          </div>
          <div className="am-backup-actions">
            <button type="button" className="am-primary-btn" onClick={() => void exportBackup()}>
              <Download size={15} />
              <span>{t('تنزيل نسخة احتياطية (JSON)', 'Download backup (JSON)')}</span>
            </button>
            <button type="button" className="am-outline-btn" disabled={backupBusy} onClick={() => void createCloudBackup()}>
              <ShieldCheck size={15} />
              <span>{backupBusy ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ نسخة سحابية', 'Save cloud backup')}</span>
            </button>
            <label className="am-file-btn">
              <span>{t('استعادة من ملف', 'Restore from file')}</span>
              <input type="file" accept="application/json,.json" onChange={e => void restoreLocalBackup(e.target.files?.[0])} />
            </label>
          </div>
          {cloudBackups.length > 0 && (
            <div className="am-cloud-backups">
              <div className="am-cloud-backups-head">
                <strong>{t('النسخ السحابية المحفوظة', 'Saved cloud backups')}</strong>
                <button type="button" className="am-link-btn" disabled={backupBusy} onClick={() => void loadCloudBackups()}>
                  <RefreshCw size={13} /><span>{t('تحديث', 'Refresh')}</span>
                </button>
              </div>
              <div className="am-cloud-backup-list">
                {cloudBackups.map(item => (
                  <div className="am-cloud-backup-row" key={item.id}>
                    <div>
                      <strong>{new Date(item.created_at).toLocaleString(rtl ? 'ar-KW' : 'en-KW')}</strong>
                      <small>{item.label} · {(item.byte_size / 1024).toFixed(1)} KB</small>
                    </div>
                    <button type="button" className="am-outline-btn" disabled={backupBusy} onClick={() => setPendingCloudRestoreId(item.id)}>
                      {t('استعادة', 'Restore')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </article>

        <article className="am-settings-card am-danger-zone am-span-2">
          <div className="am-danger-body">
            <div className="am-danger-icon"><AlertTriangle size={20} /></div>
            <div className="am-danger-copy">
              <span className="am-danger-eyebrow">{t('منطقة الخطر', 'DANGER ZONE')}</span>
              <h2>{t('مسح كل حاجة وإعادة ضبط البيانات', 'Erase all app data')}</h2>
              <p>{t('سيتم مسح جميع الحسابات والالتزامات وجداول الأقساط والأصول والأهداف والأشخاص والفواتير والمستندات والرواتب والمحادثات التي أدخلتها على البرنامج. تبقى إعدادات اللغة والمظهر كما هي.', 'Permanently erases all accounts, obligations, installment schedules, assets, goals, people, bills, documents, salary plans, and chats you entered. Language and theme preferences remain untouched.')}</p>
            </div>
            <button
              type="button"
              className="am-danger-btn"
              onClick={() => setClearAllConfirmOpen(true)}
            >
              <Trash2 size={16} />
              <span>{t('مسح كل حاجة', 'Clear everything')}</span>
            </button>
          </div>
        </article>
      </div>

      <div className="am-version-bar">
        <span><strong>{t('أعمالي', 'Aamaly')}</strong> · v{APP_VERSION} ({APP_BUILD})</span>
        <span>{t(`إجمالي السجلات الحالية: ${dashboardStats.totalRecords}`, `Current recorded items: ${dashboardStats.totalRecords}`)}</span>
      </div>
    </section>
  );

  const renderModule = () => {
    if (active === 'account') {
      return (
        <section className="account-page screen-enter">
          <div className="account-hero">
            <span className="account-avatar"><User size={26} /></span>
            <div>
              <span className="eyebrow">{t('مركزك الشخصي', 'YOUR PERSONAL SPACE')}</span>
              <h2>{t('مساحتك', 'Your space')}</h2>
              <p>{t('مكان واحد لإدارة إعداداتك ومستنداتك ومتابعة تقاريرك وأمان حسابك.', 'One place for your preferences, documents, reports, and account security.')}</p>
            </div>
          </div>
          <div className="account-shortcut-grid">
            <button type="button" className="submodule-card" onClick={() => switchTo('settings')}><Settings2 size={20} /><strong>{t('الإعدادات والبيانات', 'Settings & data')}</strong><ChevronLeft size={16} /></button>
            <button type="button" className="submodule-card" onClick={() => switchTo('documents')}><FolderOpen size={20} /><strong>{t('مستنداتك', 'Your documents')}</strong><ChevronLeft size={16} /></button>
            <button type="button" className="submodule-card" onClick={() => switchTo('reports')}><ChartNoAxesCombined size={20} /><strong>{t('تقاريرك', 'Your reports')}</strong><ChevronLeft size={16} /></button>
          </div>
          <div className="surface-card account-actions">
            <div>
              <ShieldCheck size={20} />
              <div>
                <strong>{t('أمان الحساب', 'Account security')}</strong>
                <p>{t('يمكنك تسجيل الخروج من هذا الجهاز في أي وقت.', 'You can sign out from this device at any time.')}</p>
              </div>
            </div>
            <button type="button" className="account-signout-button" onClick={() => window.dispatchEvent(new Event('aamaly:signout'))}>
              {t('تسجيل الخروج', 'Sign out')} <ChevronLeft size={16} />
            </button>
          </div>
        </section>
      );
    }
    if (active === 'islamic') return <PrayerModule language={language} />;
    if (active === 'assistant') return renderAssistant();
    if (active === 'settings') return renderSettings();
    return (
      <WorkspaceModule
        section={active as Exclude<Section, 'home' | 'islamic' | 'assistant' | 'account' | 'settings'>}
        language={language}
        openCreateSignal={quickAddSignal}
        quickAddType={quickAddType}
      />
    );
  };

  return (
    <div className={'app-shell ' + (dark ? 'theme-dark' : 'theme-light')} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
      <aside className={'sidebar ' + (menuOpen ? 'sidebar-open' : '')}>
        <div className="brand">
          <div className="brand-mark"><img src="/aamaly-mark.svg" alt={t('شعار أعمالي', 'Aamaly logo')} /></div>
          <div>
            <strong>{t('أعمالي', 'Aamaly')}</strong>
            <small>AAMALY · LIFE IN BALANCE</small>
          </div>
          <button type="button" className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label={t('إغلاق القائمة', 'Close menu')}>
            <X size={18} />
          </button>
        </div>

        <nav className="side-nav" aria-label={t('القائمة الرئيسية', 'Main navigation')}>
          {navGroups.map(group => (
            <section className="side-nav-group" key={group.id}>
              <h2 className="side-nav-group-title">{t(group.ar, group.en)}</h2>
              {group.items.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={'nav-item ' + (active === item.id ? 'active' : '')}
                    onClick={() => switchTo(item.id)}
                    aria-label={navTitle(item.id)}
                    title={navTitle(item.id)}
                    aria-current={active === item.id ? 'page' : undefined}
                  >
                    <span className="drawer-icon"><Icon size={17} /></span>
                    <span className="drawer-label">{navTitle(item.id)}</span>
                    {active === item.id && <span className="nav-indicator" />}
                  </button>
                );
              })}
            </section>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button type="button" className="profile-chip" onClick={() => switchTo('account')}>
            <span className="drawer-avatar">م</span>
            <div>
              <strong>{t('مساحتك الشخصية', 'Personal space')}</strong>
              <small>{t('الحساب · الأمان · الخروج', 'Account · Security')}</small>
            </div>
            <ChevronLeft size={15} />
          </button>
        </div>
      </aside>

      {menuOpen && <button type="button" className="scrim" onClick={() => setMenuOpen(false)} aria-label={t('إغلاق القائمة', 'Close navigation')} />}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-right-group">
            <button type="button" className="icon-button mobile-menu" onClick={() => setMenuOpen(true)} aria-label={t('القائمة', 'Open menu')}>
              <Menu size={19} />
            </button>
            <div className="topbar-title-group">
              <span className="topbar-kicker">{active === 'home' ? t('يومك مبارك ✦ أهلاً بك', 'Welcome back ✦') : t('أعمالي', 'Aamaly')}</span>
              <strong className="topbar-heading">{navTitle(active)}</strong>
            </div>
          </div>

          <div className="top-actions">
            <button type="button" className="topbar-quick-add" onClick={() => setQuickAddOpen(true)}>
              <Plus size={15} />
              <span>{t('إضافة', 'Add')}</span>
            </button>
            <button
              type="button"
              className="icon-button notification-button"
              onClick={() => setNotificationsOpen(v => !v)}
              aria-label={t('التنبيهات', 'Notifications')}
            >
              <Bell size={17} />
              {unreadAlertsCount > 0 && <span className="notif-dot" />}
            </button>
            <button type="button" className="icon-button" onClick={() => setLanguage(rtl ? 'en' : 'ar')} aria-label={t('تغيير اللغة', 'Switch language')}>
              <span className="tiny-label">{rtl ? 'EN' : 'ع'}</span>
            </button>
            <button type="button" className="icon-button" onClick={() => setDark(v => !v)} aria-label={t('تبديل المظهر', 'Toggle theme')}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button type="button" className="icon-button topbar-account-btn" onClick={() => switchTo('account')} aria-label={t('مساحتك', 'Account')}>
              <User size={17} />
            </button>
          </div>
        </header>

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
                  <button type="button" className="notif-close-btn" onClick={() => setNotificationsOpen(false)} aria-label={t('إغلاق', 'Close')}>
                    <X size={16} />
                  </button>
                </div>
              </div>
              <div className="notif-list">
                {smartAlerts.map(item => {
                  const isRead = readAlertIds.includes(item.id);
                  return (
                    <button
                      type="button"
                      key={item.id}
                      className={`notif-item ${isRead ? 'is-read' : 'is-unread'}`}
                      onClick={() => {
                        markAlertRead(item.id);
                        setNotificationsOpen(false);
                        switchTo(item.section);
                      }}
                    >
                      <span className="notif-badge"><Bell size={14} /></span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>{item.detail}</small>
                      </div>
                      {!isRead && <span className="notif-item-unread-dot" aria-hidden="true" />}
                      <ChevronLeft size={15} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="page-content">{active === 'home' ? renderHome() : renderModule()}</div>

        <footer className="app-footer">
          <span>© 2026 Aamaly</span>
          <span><ShieldCheck size={14} />{t('بياناتك خاصة وتحت سيطرتك', 'Your data stays in your control')}</span>
          <span>v{APP_VERSION}</span>
        </footer>
      </main>

      <nav className="mobile-tabbar" aria-label={t('التنقل الرئيسي', 'Primary navigation')}>
        <div className="mobile-tabbar-items" dir={rtl ? 'rtl' : 'ltr'}>
          <button type="button" className={active === 'home' ? 'selected' : ''} aria-current={active === 'home' ? 'page' : undefined} onClick={() => switchTo('home')}>
            <Home size={20} strokeWidth={1.8} /><span dir="auto">{t('الرئيسية', 'Home')}</span>
          </button>
          <button type="button" className={active === 'finance' || active === 'installments' ? 'selected' : ''} aria-current={active === 'finance' ? 'page' : undefined} onClick={() => switchTo('finance')}>
            <Wallet size={20} strokeWidth={1.8} /><span dir="auto">{t('المالية', 'Finance')}</span>
          </button>
          <button type="button" className="tab-add" onClick={() => setQuickAddOpen(true)} aria-label={t('إضافة جديدة', 'Add new')} title={t('إضافة جديدة', 'Add new')}>
            <Plus size={22} strokeWidth={2.4} />
          </button>
          <button type="button" className={active === 'life' || active === 'islamic' ? 'selected' : ''} aria-current={active === 'life' ? 'page' : undefined} onClick={() => switchTo('life')}>
            <Heart size={20} strokeWidth={1.8} /><span dir="auto">{t('الحياة', 'Life')}</span>
          </button>
          <button type="button" className={active === 'settings' ? 'selected' : ''} aria-current={active === 'settings' ? 'page' : undefined} onClick={() => switchTo('settings')}>
            <Settings2 size={20} strokeWidth={1.8} /><span dir="auto">{t('الإعدادات', 'Settings')}</span>
          </button>
        </div>
        <div className="mobile-home-indicator" aria-hidden="true"><span /></div>
      </nav>

      {quickAddOpen && (
        <div className="quick-add-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setQuickAddOpen(false); }}>
          <section className="quick-add-sheet" role="dialog" aria-modal="true" aria-label={t('إضافة جديدة', 'Quick add')}>
            <div className="quick-add-heading">
              <div>
                <span>{t('إضافة سريعة', 'QUICK CREATE')}</span>
                <h2>{t('ماذا تريد أن تضيف؟', 'What would you like to add?')}</h2>
              </div>
              <button type="button" onClick={() => setQuickAddOpen(false)} aria-label={t('إغلاق', 'Close')}><X size={19} /></button>
            </div>
            <div className="quick-add-grid">
              {[
                { type: 'bank', section: 'finance' as Section, ar: 'حساب بنكي', en: 'Bank account', icon: Landmark },
                { type: 'cash', section: 'finance' as Section, ar: 'حساب كاش', en: 'Cash account', icon: Banknote },
                { type: 'expense', section: 'finance' as Section, ar: 'مصروف', en: 'Expense', icon: ArrowDownLeft },
                { type: 'income', section: 'finance' as Section, ar: 'إيراد', en: 'Income', icon: ArrowUpLeft },
                { type: 'installment', section: 'installments' as Section, ar: 'جدول أقساط', en: 'Installment schedule', icon: CalendarDays },
                { type: 'association', section: 'installments' as Section, ar: 'جمعية', en: 'Association', icon: Users },
                { type: 'asset', section: 'wealth' as Section, ar: 'أصل جديد', en: 'Asset', icon: Gem },
                { type: 'commitment', section: 'finance' as Section, ar: 'التزام', en: 'Commitment', icon: CalendarClock },
                { type: 'goal', section: 'goals' as Section, ar: 'هدف مالي', en: 'Financial goal', icon: Target },
                { type: 'person', section: 'people' as Section, ar: 'شخص أو جهة', en: 'Person or entity', icon: Users },
                { type: 'bill', section: 'life' as Section, ar: 'فاتورة أو مهمة', en: 'Bill or task', icon: Receipt },
                { type: 'document', section: 'documents' as Section, ar: 'مستند', en: 'Document', icon: FileText },
                { type: 'family', section: 'family' as Section, ar: 'مناسبة عائلية', en: 'Family event', icon: Heart },
              ].map(item => {
                const Icon = item.icon;
                return (
                  <button
                    type="button"
                    key={item.type}
                    onClick={() => {
                      setQuickAddType(item.type);
                      setActive(item.section);
                      setQuickAddOpen(false);
                      setQuickAddSignal(v => v + 1);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    <span><Icon size={18} /></span>
                    <strong>{t(item.ar, item.en)}</strong>
                    <ChevronLeft size={15} />
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {assistantOpen && (
        <div className="assistant-overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setAssistantOpen(false); }}>
          <section className="assistant-floating" role="dialog" aria-modal="true" aria-label={t('المساعد الذكي', 'AI assistant')}>
            <header className="assistant-floating-header">
              <div><Sparkles size={18} /><strong>{t('مساعد أعمالي', 'Aamaly Assistant')}</strong></div>
              <div><button type="button" onClick={() => setAssistantOpen(false)} aria-label={t('إغلاق', 'Close')}>×</button></div>
            </header>
            {renderAssistant()}
          </section>
        </div>
      )}

      {clearAllConfirmOpen && (
        <div className="am-confirm-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !clearingAll) setClearAllConfirmOpen(false); }}>
          <div className="am-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="clear-all-title">
            <div className="am-confirm-icon danger"><AlertTriangle size={24} /></div>
            <h3 id="clear-all-title">{t('تأكيد مسح كل البيانات؟', 'Erase all entered data?')}</h3>
            <p>{t('سيتم حذف جميع البيانات التي أدخلتها على البرنامج نهائياً (الحسابات، الأقساط، الالتزامات، الرواتب، الأصول، الأهداف، الأشخاص، الفواتير، المستندات، وسجل المحادثات). لا يمكن التراجع عن هذه الخطوة إلا إذا كنت قد حفظت نسخة احتياطية.', 'This permanently deletes everything you entered (accounts, installments, commitments, salaries, assets, goals, people, bills, documents, and chat history). This cannot be undone unless you have a backup.')}</p>
            <div className="am-confirm-actions">
              <button type="button" className="am-outline-btn" disabled={clearingAll} onClick={() => setClearAllConfirmOpen(false)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="button" className="am-danger-btn" disabled={clearingAll} onClick={() => void clearAllAppData()}>
                <Trash2 size={15} />
                <span>{clearingAll ? t('جارٍ المسح…', 'Erasing…') : t('نعم، امسح كل حاجة', 'Yes, erase everything')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingCloudRestoreId && (
        <div className="am-confirm-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setPendingCloudRestoreId(null); }}>
          <div className="am-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="restore-backup-title">
            <div className="am-confirm-icon"><ShieldCheck size={24} /></div>
            <h3 id="restore-backup-title">{t('استعادة النسخة السحابية؟', 'Restore cloud backup?')}</h3>
            <p>{t('سيتم استبدال بيانات أعمالي الحالية بمحتوى هذه النسخة الاحتياطية.', 'Current Aamaly data will be replaced by the contents of this backup.')}</p>
            <div className="am-confirm-actions">
              <button type="button" className="am-outline-btn" onClick={() => setPendingCloudRestoreId(null)}>
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="button" className="am-primary-btn" onClick={() => void executeCloudRestore(pendingCloudRestoreId)}>
                {t('استعادة الآن', 'Restore now')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
