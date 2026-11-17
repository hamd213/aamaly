import { useEffect, useMemo, useState } from 'react';
import { useCloudSync } from './lib/cloud-sync';
import PrayerModule from './modules/PrayerModule';
import WorkspaceModule from './modules/WorkspaceModule';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpLeft, Bell, CalendarDays, CalendarClock,
  ChevronLeft, CreditCard, FileText, Globe2, Heart,
  Home, Menu, Moon, Plus, Settings2, ShieldCheck,
  Sparkles, Sun, Target, Wallet, Gem, X, Send, Bot, LoaderCircle, User, Pencil, Trash2,
  Banknote, Car, ChartNoAxesCombined, Coins, Download, FolderOpen,
  HandCoins, Landmark, PiggyBank, Plane, Receipt, RefreshCw, SlidersHorizontal,
  Users, BriefcaseBusiness, BadgeDollarSign, House, Eye, EyeOff, LogOut
} from 'lucide-react';

type Language = 'ar' | 'en';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Section = 'home' | 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'islamic' | 'assistant' | 'settings' | 'account';
type Entry = { id: number; title: string; amount: string; date: string; category: string };
const modules: { id: Section; ar: string; en: string; desc: string; icon: typeof Home; tone: string }[] = [
  { id: 'money', ar: 'الحسابات والأموال', en: 'Money & accounts', desc: 'الحسابات البنكية والنقدية والحركات والتحويلات', icon: Wallet, tone: 'mint' },
  { id: 'people', ar: 'الأشخاص والجهات', en: 'People & entities', desc: 'دفاتر الأفراد والشركات وكشوف الحساب والتسويات', icon: Users, tone: 'blue' },
  { id: 'commitments', ar: 'الالتزامات', en: 'Commitments', desc: 'الديون والمستحقات والدفعات المتكررة', icon: CalendarClock, tone: 'gold' },
  { id: 'installments', ar: 'جدول الأقساط', en: 'Installment schedule', desc: 'إنشاء الجداول ومتابعة كل قسط على حدة', icon: CalendarDays, tone: 'blue' },
  { id: 'salary', ar: 'الراتب والتخطيط', en: 'Salary & planning', desc: 'الراتب والإجازات والتوفير ونهاية الخدمة', icon: BriefcaseBusiness, tone: 'mint' },
  { id: 'wealth', ar: 'الثروة والأصول', en: 'Wealth & assets', desc: 'العقارات والسيارات والاستثمارات وصافي الثروة', icon: Gem, tone: 'gold' },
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
  home: ['الرئيسية', 'Home'], money: ['الحسابات والأموال', 'Money & accounts'], people: ['الأشخاص والجهات', 'People & entities'], commitments: ['الالتزامات', 'Commitments'],
  installments: ['جدول الأقساط', 'Installments'], salary: ['الراتب والتخطيط', 'Salary & planning'], wealth: ['الثروة والأصول', 'Wealth & assets'],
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
  const { syncNow } = useCloudSync();
  const [language, setLanguage] = useState<Language>(() => readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
  const [dark, setDark] = useState(() => readPreference<unknown>('aamaly-dark-theme', false) === true);
  const [active, setActive] = useState<Section>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const [quickAddType, setQuickAddType] = useState('');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMinimized, setAssistantMinimized] = useState(false);
  const [showBalance, setShowBalance] = useState(true);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readAlertIds, setReadAlertIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-read-alerts');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [workspaceData, setWorkspaceData] = useState<Record<string, Array<{id:string;title:string;amount:string;currency:string;date:string;status:string;isDemo?:boolean}>>>(() => {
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
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  useEffect(() => {
    try {
      localStorage.setItem('aamaly-read-alerts', JSON.stringify(readAlertIds));
    } catch { /* ignore */ }
  }, [readAlertIds]);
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
  useEffect(() => { try { localStorage.setItem('aamaly-chat-messages', JSON.stringify(chatMessages)); } catch { /* optional local history */ } }, [chatMessages]);
  useEffect(() => {
    const locked = menuOpen || quickAddOpen || assistantOpen;
    document.body.classList.toggle('aamaly-scroll-locked', locked);
    return () => document.body.classList.remove('aamaly-scroll-locked');
  }, [menuOpen, quickAddOpen, assistantOpen]);
  const navItems = useMemo(() => [
    { id: 'home' as Section, icon: Home }, { id: 'money' as Section, icon: Wallet },
    { id: 'people' as Section, icon: Users }, { id: 'commitments' as Section, icon: CalendarClock }, { id: 'installments' as Section, icon: CalendarDays },
    { id: 'salary' as Section, icon: BriefcaseBusiness }, { id: 'wealth' as Section, icon: Gem },
    { id: 'goals' as Section, icon: Target }, { id: 'family' as Section, icon: Users },
    { id: 'life' as Section, icon: Home }, { id: 'documents' as Section, icon: FileText }, { id: 'reports' as Section, icon: Activity },
    { id: 'islamic' as Section, icon: Moon }, { id: 'assistant' as Section, icon: Sparkles }, { id: 'settings' as Section, icon: Settings2 },
  ], []);
  const dashboardStats = useMemo(() => {
    const parseVal = (value: string) => Number(String(value ?? '').replace(/[^\d.-]/g, '')) || 0;
    const totalIncome = entries.filter(e => e.category === 'دخل').reduce((sum,e) => sum + parseVal(e.amount),0);
    const totalExpense = entries.filter(e => e.category === 'مصروف').reduce((sum,e) => sum + parseVal(e.amount),0);
    const realRows = (section: string) => (workspaceData[section] ?? []).filter(row => !row.isDemo);
    const counts = Object.fromEntries(['money','people','commitments','installments','salary','wealth','goals','family','life','documents'].map(section => [section,realRows(section).length])) as Record<string,number>;
    return {totalIncome,totalExpense,netBalance:totalIncome-totalExpense,installmentsCount:counts.installments??0,goalsCount:counts.goals??0,totalCount:entries.length,counts};
  },[entries,workspaceData]);
  const smartAlerts = useMemo(() => {
    const list: { id: string; title: string; detail: string; section: Section }[] = [];
    if (dashboardStats.installmentsCount > 0) {
      list.push({
        id: `inst-${dashboardStats.installmentsCount}`,
        title: t('أقساط مسجلة للمتابعة', 'Active installments'),
        detail: t(`لديك ${dashboardStats.installmentsCount} قسط مسجل في جدولك`, `You have ${dashboardStats.installmentsCount} recorded installments`),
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

  const openAdd = () => { setEditing(null); setForm({ title: '', amount: '', date: new Date().toISOString().slice(0, 10), category: 'مصروف' }); setModal('add'); };
  const openEdit = (entry: Entry) => { setEditing(entry); setForm({ title: entry.title, amount: entry.amount, date: entry.date, category: entry.category }); setModal('edit'); };
  const saveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.amount.trim()) return;
    if (modal === 'edit' && editing) setEntries(old => old.map(x => x.id === editing.id ? { ...x, ...form } : x));
    else setEntries(old => [{ id: Date.now(), ...form }, ...old]);
    setModal(null); setEditing(null);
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
    try {
      const response = await fetch('https://aamaly.vercel.app/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages }),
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
  const switchTo = (id: Section) => { setMenuOpen(false); if (id === 'assistant') { setAssistantOpen(true); setAssistantMinimized(false); return; } setActive(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const navTitle = (id: Section) => labels[id][rtl ? 0 : 1];
  const renderHome = () => {
    const reportModules: {id:Section;ar:string;en:string;metricAr:string;metricEn:string;subAr:string;subEn:string;icon:typeof Home;tone:string}[] = [
      {id:'money',ar:'الحسابات والأموال',en:'Money & accounts',metricAr:`${dashboardStats.counts.money} سجل`,metricEn:`${dashboardStats.counts.money} records`,subAr:`دخل ${dashboardStats.totalIncome} · مصروف ${dashboardStats.totalExpense}`,subEn:`In ${dashboardStats.totalIncome} · Out ${dashboardStats.totalExpense}`,icon:Wallet,tone:'mint'},
      {id:'installments',ar:'جدول الأقساط',en:'Installments',metricAr:`${dashboardStats.counts.installments} جدول`,metricEn:`${dashboardStats.counts.installments} schedules`,subAr:'جداول السداد المسجلة',subEn:'Saved payment schedules',icon:CalendarDays,tone:'blue'},
      {id:'commitments',ar:'الالتزامات والديون',en:'Commitments',metricAr:`${dashboardStats.counts.commitments} سجل`,metricEn:`${dashboardStats.counts.commitments} records`,subAr:'الالتزامات المسجلة',subEn:'Saved commitments',icon:CalendarClock,tone:'gold'},
      {id:'wealth',ar:'الثروة والأصول',en:'Wealth & assets',metricAr:`${dashboardStats.counts.wealth} أصل`,metricEn:`${dashboardStats.counts.wealth} assets`,subAr:'الأصول المسجلة',subEn:'Recorded assets',icon:Gem,tone:'gold'},
      {id:'salary',ar:'الراتب والتخطيط',en:'Salary & planning',metricAr:`${dashboardStats.counts.salary} سجل`,metricEn:`${dashboardStats.counts.salary} records`,subAr:'دورات الراتب والتخطيط',subEn:'Salary planning records',icon:BriefcaseBusiness,tone:'mint'},
      {id:'goals',ar:'الأهداف المالية',en:'Financial goals',metricAr:`${dashboardStats.goalsCount} هدف`,metricEn:`${dashboardStats.goalsCount} goals`,subAr:'الأهداف المسجلة',subEn:'Saved financial goals',icon:Target,tone:'blue'},
      {id:'people',ar:'الأشخاص والجهات',en:'People & entities',metricAr:`${dashboardStats.counts.people} جهة`,metricEn:`${dashboardStats.counts.people} entities`,subAr:'دفتر الأشخاص والجهات',subEn:'People and entities',icon:Users,tone:'blue'},
      {id:'family',ar:'العائلة',en:'Family',metricAr:`${dashboardStats.counts.family} سجل`,metricEn:`${dashboardStats.counts.family} records`,subAr:'السجلات العائلية',subEn:'Family records',icon:Heart,tone:'rose'},
      {id:'life',ar:'الحياة والفواتير',en:'Life & bills',metricAr:`${dashboardStats.counts.life} سجل`,metricEn:`${dashboardStats.counts.life} records`,subAr:'الفواتير والمهام المنزلية',subEn:'Bills and home tasks',icon:Home,tone:'mint'},
      {id:'documents',ar:'المستندات',en:'Documents',metricAr:`${dashboardStats.counts.documents} مستند`,metricEn:`${dashboardStats.counts.documents} records`,subAr:'فهرس المستندات',subEn:'Document index',icon:FolderOpen,tone:'gold'}
    ];
    return <div className="am-home screen-enter">
      <section className="am-wealth-card"><div className="am-wealth-ornament am-ornament-one">✧</div><div className="am-wealth-ornament am-ornament-two">✦</div>
        <div className="am-wealth-top"><span>{t('✦ صافي الحركات المسجلة','✦ RECORDED CASH FLOW')}</span><button className="am-visibility" onClick={()=>setShowBalance(v=>!v)} aria-label={t('إظهار أو إخفاء الرصيد','Toggle balance')}>{showBalance?<Eye size={16}/>:<EyeOff size={16}/>}</button></div>
        <div className="am-wealth-value">{showBalance?dashboardStats.netBalance.toLocaleString(rtl?'ar-KW':'en-KW',{minimumFractionDigits:2,maximumFractionDigits:2}):'••••••'} <small>{t('د.ك','KWD')}</small></div><div className="am-wealth-divider"/>
        <div className="am-wealth-bottom"><span>{t(`الدخل: ${dashboardStats.totalIncome} · المصروف: ${dashboardStats.totalExpense}`,`In: ${dashboardStats.totalIncome} · Out: ${dashboardStats.totalExpense}`)}</span><strong>{t(`${dashboardStats.totalCount} حركة مالية سريعة`,`${dashboardStats.totalCount} quick entries`)}</strong></div><div className="am-mihrab" aria-hidden="true"><span>✦</span></div>
      </section>
      <section className="am-dashboard-strip">
        <button onClick={()=>switchTo('installments')}><strong>{dashboardStats.installmentsCount}</strong><span>{t('جداول الأقساط','Installment schedules')}</span></button>
        <button onClick={()=>switchTo('commitments')}><strong>{dashboardStats.counts.commitments}</strong><span>{t('الالتزامات','Commitments')}</span></button>
        <button onClick={()=>switchTo('goals')}><strong>{dashboardStats.goalsCount}</strong><span>{t('الأهداف','Goals')}</span></button>
      </section>
      <div className="am-section-heading"><div><span>{t('لوحة المتابعة الحية','LIVE EXECUTIVE REPORT')}</span><h2>{t('ملخص أعمالي الشامل','Aamaly executive overview')}</h2></div><button className="report-action-chip" onClick={()=>switchTo('reports')}><ChartNoAxesCombined size={14}/>{t('التحليل التفصيلي','Full analytics')}</button></div>
      <div className="am-module-grid">{reportModules.map((m,i)=>{const Icon=m.icon;return <button key={m.id} className={'am-module-card am-tone-'+m.tone} style={{animationDelay:(i*25)+'ms'}} onClick={()=>switchTo(m.id)}>
        <span className="am-medallion"><img className="am-medallion-base" src="/assets/figma/ornate-medallion.svg" alt=""/><img className="am-rosette-image" src="/assets/figma/eight-point-rosette.svg" alt=""/><Icon size={19}/></span>
        <span className="am-module-copy"><span className="am-module-tag">{rtl?m.metricAr:m.metricEn}</span><strong>{rtl?m.ar:m.en}</strong><small>{rtl?m.subAr:m.subEn}</small></span><ChevronLeft className="am-module-arrow" size={15}/>
      </button>;})}</div>
      {entries.length>0&&<section className="am-recent"><div className="am-section-heading"><div><span>{t('آخر التحديثات','RECENT UPDATES')}</span><h2>{t('أحدث الحركات المالية','Recent activity')}</h2></div><button onClick={()=>switchTo('money')}>{t('سجل الحركات','Ledger')}</button></div><div className="entry-list">{entries.slice(0,3).map(entry=><EntryRow key={entry.id} entry={entry} rtl={rtl} onEdit={()=>openEdit(entry)} onDelete={()=>setEntries(old=>old.filter(x=>x.id!==entry.id))}/>)}</div></section>}
      <div className="am-quick-actions"><button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('تسجيل حركة جديدة','Record entry')}</button><button className="secondary-button" onClick={()=>switchTo('assistant')}><Sparkles size={17}/>{t('تحليل بالمساعد الذكي','AI analysis')}</button></div>
    </div>;
  };
  const renderAssistant = () => <section className="assistant-page screen-enter"><div className="assistant-intro"><div className="assistant-orb"><Sparkles size={22}/></div><div><span className="eyebrow">{t('مساعدك الذكي','YOUR AI ASSISTANT')}</span><h2>{t('خلّينا نفكر في خطواتك المالية معًا','Let’s think through your finances together')}</h2><p>{t('اسأل عن التخطيط والميزانية والالتزامات والمفاهيم المالية.','Ask about planning, budgeting, commitments, and financial concepts.')}</p></div></div><div className="chat-disclosure"><ShieldCheck size={15}/><span>{t('المساعد لا يرى سجلاتك المالية تلقائياً حتى الآن. لا ترسل بيانات حساسة.','The assistant cannot access your financial records automatically yet. Do not send sensitive details.')}</span></div><div className="chat-window" aria-live="polite">{chatMessages.length === 0 ? <div className="chat-welcome"><div className="chat-welcome-icon"><Bot size={24}/></div><strong>{t('أهلاً بك في مساعد أعمالي','Welcome to Aamaly Assistant')}</strong><span>{t('ابدأ بسؤال، وسأساعدك في فهم الخيارات وترتيب أفكارك.','Start with a question and I’ll help you explore your options.')}</span><div className="chat-suggestions">{(rtl ? ['كيف أبدأ ميزانية شهرية؟','اشرح لي صافي الثروة','كيف أرتب الالتزامات؟'] : ['How do I start a budget?','Explain net worth','How should I prioritize commitments?']).map(s => <button key={s} onClick={() => setChatDraft(s)}>{s}</button>)}</div></div> : <div className="chat-thread">{chatMessages.map((m,i)=><div key={i} className={'chat-message '+m.role}><div className="chat-avatar">{m.role === 'assistant' ? <Bot size={16}/> : <User size={16}/>}</div><div className="chat-bubble">{m.content}</div></div>)}{chatSending && <div className="chat-message assistant"><div className="chat-avatar"><Bot size={16}/></div><div className="chat-bubble typing"><LoaderCircle size={15}/>{t('يفكر...','Thinking...')}</div></div>}</div>}</div>{chatError && <p className="chat-error" role="alert">{chatError}</p>}<form className="chat-composer" onSubmit={e => { e.preventDefault(); void sendChat(); }}><textarea value={chatDraft} onChange={e => setChatDraft(e.target.value)} onKeyDown={e => { if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void sendChat();} }} placeholder={t('اكتب سؤالك هنا...','Write your question...')} rows={2} disabled={chatSending}/><button type="submit" disabled={!chatDraft.trim()||chatSending} aria-label={t('إرسال','Send')}><Send size={17}/></button></form><div className="chat-footnote">{t('قد يخطئ الذكاء الاصطناعي. راجع المعلومات المهمة قبل اتخاذ قرارات مالية.','AI can make mistakes. Verify important information before making financial decisions.')}</div></section>;
  const renderModule = () => {
    const module = modules.find(m => m.id === active);
    if (active === 'account') return <section className="account-page screen-enter"><div className="account-hero"><span className="account-avatar"><User size={28}/></span><div><span className="eyebrow">{t('مركزك الشخصي','YOUR PERSONAL SPACE')}</span><h2>{t('مساحتك','Your space')}</h2><p>{t('مكان واحد لإدارة إعداداتك ومستنداتك ومتابعة تقاريرك وأمان حسابك.','One place for your preferences, documents, reports, and account security.')}</p></div></div><div className="account-shortcut-grid"><button className="submodule-card" onClick={() => switchTo('settings')}><Settings2 size={20}/><strong>{t('الإعدادات والخصوصية','Settings & privacy')}</strong><ChevronLeft size={16}/></button><button className="submodule-card" onClick={() => switchTo('documents')}><FolderOpen size={20}/><strong>{t('مستنداتك','Your documents')}</strong><ChevronLeft size={16}/></button><button className="submodule-card" onClick={() => switchTo('reports')}><ChartNoAxesCombined size={20}/><strong>{t('تقاريرك','Your reports')}</strong><ChevronLeft size={16}/></button></div><div className="surface-card account-actions"><div><ShieldCheck size={20}/><div><strong>{t('أمان الحساب','Account security')}</strong><p>{t('يمكنك تسجيل الخروج من هذا الجهاز في أي وقت.','You can sign out from this device at any time.')}</p></div></div><button className="account-signout-button" onClick={() => window.dispatchEvent(new Event('aamaly:signout'))}>{t('تسجيل الخروج','Sign out')} <ChevronLeft size={16}/></button></div></section>;
    if (active === 'islamic') return <PrayerModule language={language}/>;
    if (active === 'assistant') return renderAssistant();
    if (['money', 'people', 'commitments', 'installments', 'salary', 'wealth', 'goals', 'family', 'life', 'documents', 'reports', 'settings'].includes(active)) {
      return <WorkspaceModule section={active as Exclude<Section, 'home' | 'islamic' | 'assistant' | 'account'>} language={language} openCreateSignal={quickAddSignal} quickAddType={quickAddType}/>;
    }
    const intro = module ? (rtl ? module.desc : moduleDescriptions[active]) : '';
    return <section className="module-workspace screen-enter"><div className="module-hero"><div className={'module-icon large '+(module?.tone || 'mint')}>{module && <module.icon size={26}/>}</div><div><span className="eyebrow">{t('مساحة أعمالي','AAMALY WORKSPACE')}</span><h2>{navTitle(active)}</h2><p>{intro}</p></div><button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إضافة جديد','Add new')}</button></div>
      {active === 'salary' && <div className="submodule-grid">{[['الراتب والدخل','Salary & income',Banknote],['إدارة الإجازات','Leave management',CalendarDays],['المصروفات المتوقعة','Expected expenses',Receipt],['التخطيط النقدي','Cash-flow planning',ChartNoAxesCombined],['نهاية الخدمة','End of service',BadgeDollarSign],['سيناريو مغادرة الكويت','Kuwait departure plan',Plane]].map(([ar,en,Icon])=><button className="submodule-card" key={String(ar)}><Icon size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>)}</div>}
      {active === 'installments' && <div className="surface-card feature-panel"><div className="card-heading"><div><span className="eyebrow">{t('إدارة الجداول','SCHEDULE BUILDER')}</span><h3>{t('إنشاء جدول أقساط','Create an installment schedule')}</h3></div><CalendarDays size={20}/></div><p>{t('إنشاء تلقائي للأقساط الشهرية أو الربع سنوية أو السنوية، مع إمكانية تعديل قيمة وتاريخ كل قسط والقسط الأخير المختلف.','Generate monthly, quarterly, or annual installments, then edit each amount and due date — including a different final installment.')}</p><div className="feature-pills"><span>{t('معاينة قبل الحفظ','Preview before saving')}</span><span>{t('ربط بالعقار أو الالتزام','Link to property or commitment')}</span><span>{t('منع التكرار','Duplicate protection')}</span></div><button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إنشاء جدول جديد','Create schedule')}</button></div>}
      {active === 'family' && <div className="surface-card feature-panel"><div className="card-heading"><div><span className="eyebrow">{t('مساحة الأسرة','FAMILY SPACE')}</span><h3>{t('كل ما يخص عائلتك','Everything about your family')}</h3></div><Users size={20}/></div><div className="family-feature-grid">{[[Heart,'أفراد الأسرة','Family members'],[CalendarDays,'المناسبات والتواريخ','Events & dates'],[HandCoins,'المصروفات العائلية','Family expenses'],[FileText,'السجلات والمستندات','Family records']].map(([Icon,ar,en])=><div className="family-feature" key={String(ar)}><Icon size={21}/><strong>{t(String(ar),String(en))}</strong></div>)}</div><p>{t('مساحة منظمة لأفراد الأسرة والبيانات والمناسبات والمصروفات المرتبطة بهم، مع تحكم كامل في الخصوصية.','A dedicated space for family members, records, events, and related expenses, with privacy controls.')}</p></div>}
      {active === 'reports' && <div className="submodule-grid">{[['ملخص شهري','Monthly summary',CalendarDays],['مقارنة سنوية','Yearly comparison',ChartNoAxesCombined],['فعلي مقابل مخطط','Actual vs forecast',Activity],['الادخار التراكمي','Cumulative savings',PiggyBank],['تصدير البيانات','Export data',Download],['تقرير مخصص','Custom report',SlidersHorizontal]].map(([ar,en,Icon])=><button className="submodule-card" key={String(ar)}><Icon size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>)}</div>}
      {active === 'money' && <div className="submodule-grid">{[['الحسابات البنكية','Bank accounts',Landmark],['المحافظ النقدية','Cash wallets',Wallet],['الدخل والمصروفات','Income & expenses',ArrowLeftRight],['التحويلات','Transfers',RefreshCw],['الأشخاص والجهات','People & entities',Users],['الميزانيات','Budgets',SlidersHorizontal]].map(([ar,en,Icon])=><button className="submodule-card" key={String(ar)}><Icon size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>)}</div>}
      {active === 'wealth' && <div className="submodule-grid">{[['العقارات','Real estate',House],['السيارات','Vehicles',Car],['الذهب والاستثمارات','Gold & investments',Coins],['تقييم الأصول','Asset valuation',Gem]].map(([ar,en,Icon])=><button className="submodule-card" key={String(ar)}><Icon size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>)}</div>}
      {active === 'commitments' && <div className="submodule-grid">{[['الديون','Debts',CreditCard],['المستحقات للغير','Payables',ArrowUpLeft],['المبالغ لدى الغير','Receivables',ArrowDownLeft],['الدفعات المتكررة','Recurring payments',RefreshCw]].map(([ar,en,Icon])=><button className="submodule-card" key={String(ar)}><Icon size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>)}</div>}
      {active === 'goals' && <div className="surface-card feature-panel"><div className="card-heading"><div><span className="eyebrow">{t('خطط للمستقبل','PLAN AHEAD')}</span><h3>{t('أهدافك تبدأ بخطوة','Every goal starts with a step')}</h3></div><Target size={20}/></div><p>{t('حدد قيمة الهدف والعملة والموعد المستهدف، وتابع المساهمات ونسبة الإنجاز.','Set a target amount, currency, and date, then track contributions and progress.')}</p><button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إضافة هدف','Add a goal')}</button></div>}
      {active === 'documents' && <div className="surface-card feature-panel"><div className="empty-row"><FolderOpen size={25}/><strong>{t('مكتبة مستنداتك','Your document library')}</strong><span>{t('العقود والفواتير والإيصالات والملفات المرتبطة بأصولك والتزاماتك.','Contracts, invoices, receipts, and files linked to assets and commitments.')}</span></div><button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إضافة مستند','Add document')}</button></div>}
      {active === 'settings' && <div className="submodule-grid">{[['اللغة','Language',Globe2],['المظهر','Appearance',Moon],['الخصوصية والأمان','Privacy & security',ShieldCheck],['النسخ الاحتياطي','Backup & restore',Download],['العملات وأسعار الصرف','Currencies & rates',Coins],['تخصيص لوحة التحكم','Dashboard preferences',SlidersHorizontal]].map(([ar,en,Icon])=><button className="submodule-card" key={String(ar)}><Icon size={20}/><strong>{t(String(ar),String(en))}</strong><ChevronLeft size={16}/></button>)}</div>}
      <section className="surface-card module-note"><ShieldCheck size={19}/><span>{t('الموديول قيد التأسيس. لن نعرض بيانات مالية افتراضية على أنها بيانات حقيقية.','This module is being established. Sample figures will never be presented as real financial data.')}</span></section>
    </section>;
  };
  return <div className={'app-shell '+(dark ? 'theme-dark' : 'theme-light')} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    <aside className={'sidebar '+(menuOpen ? 'sidebar-open' : '')}><div className="brand"><div className="brand-mark"><img src="/aamaly-mark.svg" alt="شعار أعمالي"/></div><div><strong>أعمالي</strong><small>AAMALY · YOUR LIFE IN BALANCE</small></div><button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18}/></button></div><div className="workspace-label">{t('القائمة الرئيسية','MAIN MENU')}</div><nav className="side-nav" aria-label="Main navigation">{navItems.map(item=>{const Icon=item.icon;return <button key={item.id} className={'nav-item '+(active===item.id?'active':'')} onClick={()=>switchTo(item.id)}><Icon size={18}/><span>{navTitle(item.id)}</span>{active===item.id&&<span className="nav-indicator"/>}</button>;})}</nav><div className="sidebar-bottom"><div className="privacy-note"><ShieldCheck size={17}/><span>{t('بياناتك خاصة وتحت سيطرتك','Private by design')}</span></div><button type="button" className="profile-chip" onClick={() => switchTo('account')}><div className="avatar">م</div><div><strong>{t('محمد حمدي', 'Mohamed Hamdy')}</strong><small>{t('إدارة الحساب والأمان', 'Account & security')}</small></div><ChevronLeft size={16}/></button></div></aside>
    {menuOpen && <button className="scrim" onClick={()=>setMenuOpen(false)} aria-label="Close navigation"/>}
    <main className="main-area"><header className="topbar"><div className="topbar-right-group">
<button className="icon-button mobile-menu" onClick={()=>setMenuOpen(true)} aria-label="Open menu"><Menu size={19}/></button>
<div className="topbar-greeting"><span className="topbar-avatar">م</span><div><span>{t('يومك مبارك ومشرق ✦','A bright and blessed day ✦')}</span><strong>{t('أهلاً محمد','Welcome back')}</strong></div></div></div>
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
      <footer className="app-footer"><span>© 2026 Aamaly</span><span><ShieldCheck size={14}/>{t('بياناتك خاصة وتحت سيطرتك','Your data stays in your control')}</span><span>v0.2 · Experience foundation</span></footer>
    </main>
    <nav className="mobile-tabbar" aria-label="Primary navigation">
      <button className={active==='home'?'selected':''} onClick={()=>switchTo('home')}><Home size={20}/><span>{t('الرئيسية','Home')}</span></button>
      <button className={active==='islamic'?'selected':''} onClick={()=>switchTo('islamic')}><Moon size={20}/><span>{t('الصلاة','Prayer')}</span></button>
      <button className={active==='installments'?'selected':''} onClick={()=>switchTo('installments')}><CalendarDays size={20}/><span>{t('الأقساط','Installments')}</span></button>
      <button className={active==='money'?'selected':''} onClick={()=>switchTo('money')}><Wallet size={20}/><span>{t('الأموال','Money')}</span></button>
      <button className={active==='account'?'selected':''} onClick={()=>switchTo('account')}><User size={20}/><span>{t('مساحتك','Your space')}</span></button>
    </nav>

    <button
      type="button"
      className="floating-quick-add"
      onClick={() => setQuickAddOpen(true)}
      aria-label={t('إضافة سريعة', 'Quick add')}
    >
      <Plus size={17} strokeWidth={2.5} />
      <span>{t('إضافة', 'Add')}</span>
    </button>
    {quickAddOpen && <div className="quick-add-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setQuickAddOpen(false);}}>
      <section className="quick-add-sheet" role="dialog" aria-modal="true" aria-label={t('إضافة جديدة','Quick add')}>
        <div className="quick-add-heading"><div><span>{t('إضافة سريعة','QUICK CREATE')}</span><h2>{t('ماذا تريد أن تضيف؟','What would you like to add?')}</h2></div><button onClick={()=>setQuickAddOpen(false)} aria-label={t('إغلاق','Close')}><X size={19}/></button></div>
        <div className="quick-add-grid">
          {[
            {type:'bank',section:'money' as Section,ar:'حساب بنكي',en:'Bank account',icon:Landmark},
            {type:'expense',section:'money' as Section,ar:'مصروف',en:'Expense',icon:ArrowDownLeft},
            {type:'income',section:'money' as Section,ar:'إيراد',en:'Income',icon:ArrowUpLeft},
            {type:'installment',section:'installments' as Section,ar:'جدول أقساط',en:'Installment schedule',icon:CalendarDays},
            {type:'association',section:'installments' as Section,ar:'جمعية',en:'Association',icon:Users},
            {type:'asset',section:'wealth' as Section,ar:'أصل جديد',en:'Asset',icon:Gem},
            {type:'commitment',section:'commitments' as Section,ar:'التزام',en:'Commitment',icon:CalendarClock},
            {type:'goal',section:'goals' as Section,ar:'هدف مالي',en:'Financial goal',icon:Target},
            {type:'person',section:'people' as Section,ar:'شخص أو جهة',en:'Person or entity',icon:Users},
            {type:'bill',section:'life' as Section,ar:'فاتورة أو مهمة',en:'Bill or task',icon:Receipt},
            {type:'document',section:'documents' as Section,ar:'مستند',en:'Document',icon:FileText},
            {type:'family',section:'family' as Section,ar:'مناسبة عائلية',en:'Family event',icon:Heart},
          ].map(item=>{const Icon=item.icon;return <button key={item.type} onClick={()=>{setQuickAddType(item.type);setActive(item.section);setQuickAddOpen(false);setQuickAddSignal(v=>v+1);window.scrollTo({top:0,behavior:'smooth'});}}><span><Icon size={19}/></span><strong>{t(item.ar,item.en)}</strong><ChevronLeft size={15}/></button>;})}
        </div>
      </section>
    </div>}
    {!assistantMinimized && <button className="assistant-fab" onClick={()=>{setAssistantOpen(true);setAssistantMinimized(false);}} aria-label={t('المساعد الذكي','AI assistant')}><Sparkles size={19}/><span>{t('اسأل أعمالي','Ask Aamaly')}</span></button>}
    {assistantMinimized && <button className="assistant-mini" onClick={()=>{setAssistantOpen(true);setAssistantMinimized(false);}}><Sparkles size={16}/>{t('المساعد الذكي','Aamaly Assistant')}</button>}
    {assistantOpen && !assistantMinimized && <div className="assistant-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setAssistantOpen(false);}}>
      <section className="assistant-floating" role="dialog" aria-modal="true" aria-label={t('المساعد الذكي','AI assistant')}>
        <header className="assistant-floating-header"><div><Sparkles size={18}/><strong>{t('مساعد أعمالي','Aamaly Assistant')}</strong></div><div><button type="button" onClick={()=>setAssistantMinimized(true)} aria-label={t('تصغير','Minimize')}>−</button><button type="button" onClick={()=>setAssistantOpen(false)} aria-label={t('إغلاق','Close')}>×</button></div></header>
        {renderAssistant()}
      </section>
    </div>}
    {modal && <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><form className="entry-modal" onSubmit={saveEntry}><div className="modal-heading"><div><span className="eyebrow">{t('إدارة بياناتك','MANAGE YOUR DATA')}</span><h3>{modal==='edit'?t('تعديل السجل','Edit record'):t('إضافة سجل جديد','Add a record')}</h3></div><button type="button" className="icon-button" onClick={()=>setModal(null)} aria-label="Close"><X size={18}/></button></div><label>{t('البيان','Description')}<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder={t('مثال: مصروف المنزل','e.g. Household expense')}/></label><div className="form-two"><label>{t('المبلغ','Amount')}<input required inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.000"/></label><label>{t('النوع','Type')}<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option>مصروف</option><option>دخل</option><option>تحويل</option><option>قسط</option><option>هدف</option></select></label></div><label>{t('التاريخ','Date')}<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label><div className="modal-actions"><button type="button" className="secondary-button" onClick={()=>setModal(null)}>{t('إلغاء','Cancel')}</button><button className="primary-button" type="submit">{t('حفظ','Save')}</button></div></form></div>}
  </div>;
}
const moduleDescriptions: Record<string,string> = {
 money:'Accounts, transactions, transfers, and budgets',people:'People, companies, statements, and settlements',life:'Bills, reminders, and home inventory',settings:'Language, theme, currency, privacy, and backups',commitments:'Debts, receivables, and recurring obligations',installments:'Build schedules and manage each installment',salary:'Salary, leave, forecasts, and end-of-service',wealth:'Properties, vehicles, investments, and net worth',goals:'Savings targets and progress',family:'Family members, events, and shared records',documents:'Contracts, invoices, receipts, and files',reports:'Monthly, yearly, and custom financial reports',islamic:'Prayer times and daily worship tools',assistant:'Ask questions and explore financial scenarios'
};
function EntryRow({entry,rtl,onEdit,onDelete}:{entry:Entry;rtl:boolean;onEdit:()=>void;onDelete:()=>void}) {
  return <div className="entry-row"><span className="entry-mark"><Receipt size={16}/></span><div className="entry-main"><strong>{entry.title}</strong><small>{entry.category} · {entry.date}</small></div><b>{entry.amount}</b><button className="icon-plain" onClick={onEdit} aria-label={rtl?'تعديل':'Edit'}><Pencil size={15}/></button><button className="icon-plain danger" onClick={()=>{if(window.confirm(rtl?'هل تريد حذف هذا السجل؟':'Delete this record?'))onDelete();}} aria-label={rtl?'حذف':'Delete'}><Trash2 size={15}/></button></div>;
}
export default App;
