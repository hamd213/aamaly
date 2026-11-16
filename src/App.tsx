import { useEffect, useMemo, useState } from 'react';
import PrayerModule from './modules/PrayerModule';
import aamalyMark from './assets/aamaly-mark.svg';
import { useCloudSync } from './lib/cloud-sync';
import WorkspaceModule from './modules/WorkspaceModule';
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpLeft, Bell, CalendarDays, CalendarClock,
  ChevronLeft, CreditCard, FileText, Globe2, Heart,
  Home, Menu, Moon, MoreHorizontal, Plus, Search, Settings2, ShieldCheck,
  Sparkles, Sun, Target, Wallet, Gem, X, Send, Bot, LoaderCircle, User, Pencil, Trash2,
  Banknote, Car, ChartNoAxesCombined, Coins, Download, FolderOpen,
  HandCoins, Landmark, PiggyBank, Plane, Receipt, RefreshCw, SlidersHorizontal,
  Users, BriefcaseBusiness, BadgeDollarSign, House, Eye, EyeOff
} from 'lucide-react';

type Language = 'ar' | 'en';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Section = 'home' | 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'islamic' | 'assistant' | 'settings';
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

];
const labels: Record<Section, [string, string]> = {
  home: ['الرئيسية', 'Home'], money: ['الحسابات والأموال', 'Money & accounts'], people: ['الأشخاص والجهات', 'People & entities'], commitments: ['الالتزامات', 'Commitments'],
  installments: ['جدول الأقساط', 'Installments'], salary: ['الراتب والتخطيط', 'Salary & planning'], wealth: ['الثروة والأصول', 'Wealth & assets'],
  goals: ['الأهداف المالية', 'Financial goals'], family: ['العائلة', 'Family'], life: ['الحياة والفواتير', 'Life & home'], documents: ['المستندات', 'Documents'],
  reports: ['التقارير', 'Reports'], islamic: ['الصلاة والعبادات', 'Prayer & worship'], assistant: ['المساعد الذكي', 'AI assistant'], settings: ['الإعدادات', 'Settings'],
};
function readPreference<T>(key: string, fallback: T): T {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored) as T;
  } catch {
    return fallback;
  }
}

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
  const [showBalance, setShowBalance] = useState(true);
  const [period, setPeriod] = useState('month');
  const [customize, setCustomize] = useState(false);
  const [hiddenCards, setHiddenCards] = useState<string[]>(() => {
    const saved = readPreference<unknown>('aamaly-dashboard-hidden-cards', []);
    return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : [];
  });
  const [entries, setEntries] = useState<Entry[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-demo-entries');
      return saved ? JSON.parse(saved) as Entry[] : [];
    } catch { return []; }
  });
  useEffect(() => {
    const refreshFromCloud = () => {
      try {
        const savedEntries = localStorage.getItem('aamaly-demo-entries');
        setEntries(savedEntries ? JSON.parse(savedEntries) as Entry[] : []);
        setLanguage(readPreference<unknown>('aamaly-language', 'ar') === 'en' ? 'en' : 'ar');
        setDark(readPreference<unknown>('aamaly-dark-theme', false) === true);
        const savedHidden = readPreference<unknown>('aamaly-dashboard-hidden-cards', []);
        setHiddenCards(Array.isArray(savedHidden) ? savedHidden.filter((item): item is string => typeof item === 'string') : []);
      } catch { /* Keep the current view if a remote value is malformed. */ }
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
  }, []);
  const [modal, setModal] = useState<'add' | 'edit' | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [form, setForm] = useState({ title: '', amount: '', date: new Date().toISOString().slice(0, 10), category: 'مصروف' });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  useEffect(() => { try { localStorage.setItem('aamaly-demo-entries', JSON.stringify(entries)); syncNow(); } catch { /* storage may be unavailable */ } }, [entries, syncNow]);
  useEffect(() => {
    writePreference('aamaly-language', language);
    writePreference('aamaly-dark-theme', dark);
    writePreference('aamaly-dashboard-hidden-cards', hiddenCards);
    syncNow();
  }, [language, dark, hiddenCards, syncNow]);
  const navItems = useMemo(() => [
    { id: 'home' as Section, icon: Home }, { id: 'money' as Section, icon: Wallet },
    { id: 'people' as Section, icon: Users }, { id: 'commitments' as Section, icon: CalendarClock }, { id: 'installments' as Section, icon: CalendarDays },
    { id: 'salary' as Section, icon: BriefcaseBusiness }, { id: 'wealth' as Section, icon: Gem },
    { id: 'goals' as Section, icon: Target }, { id: 'family' as Section, icon: Users },
    { id: 'life' as Section, icon: Home }, { id: 'documents' as Section, icon: FileText }, { id: 'reports' as Section, icon: Activity },
    { id: 'islamic' as Section, icon: Moon }, { id: 'assistant' as Section, icon: Sparkles }, { id: 'settings' as Section, icon: Settings2 },
  ], []);
  const activeLabel = labels[active][rtl ? 0 : 1];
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
    const message = chatDraft.trim(); if (!message || chatSending) return;
    const next = [...chatMessages, { role: 'user' as const, content: message }];
    setChatMessages(next); setChatDraft(''); setChatError(''); setChatSending(true);
    try {
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: next }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || t('تعذر الاتصال بالمساعد.', 'The assistant could not connect.'));
      setChatMessages([...next, { role: 'assistant', content: data.reply }]);
    } catch (error) { setChatError(error instanceof Error ? error.message : t('حدث خطأ غير متوقع.', 'An unexpected error occurred.')); }
    finally { setChatSending(false); }
  };
  const switchTo = (id: Section) => { setActive(id); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const navTitle = (id: Section) => labels[id][rtl ? 0 : 1];
  const renderHome = () => <div className="screen-enter">
    <section className="hero-card">
      <div className="hero-top"><div><span className="eyebrow light">{t('ملخصك المالي','YOUR FINANCIAL OVERVIEW')}</span><h2>{t('أهلاً بك في أعمالي','Welcome to Aamaly')}</h2><p>{t('كل تفاصيل حياتك المالية في مكان واحد.','Your financial life, thoughtfully organized.')}</p></div><button className="visibility-button" onClick={() => setShowBalance(v => !v)} aria-label={t('إظهار أو إخفاء الأرصدة','Toggle balances')}>{showBalance ? <Eye size={18}/> : <EyeOff size={18}/>}</button></div>
      <div className="hero-balance-label">{t('صافي الثروة','NET WORTH')}</div><div className="hero-balance">{showBalance ? '— — —' : '••••••'} <small>{t('د.ك','KWD')}</small></div>
      <div className="hero-bottom"><div><span>{t('إجمالي الأصول','TOTAL ASSETS')}</span><strong>—</strong></div><div><span>{t('إجمالي الالتزامات','TOTAL LIABILITIES')}</span><strong>—</strong></div><div><span>{t('السيولة المتاحة','AVAILABLE CASH')}</span><strong>—</strong></div></div>
      <div className="hero-pattern" aria-hidden="true">✳</div>
    </section>
    <div className="section-title-row"><div><span className="eyebrow">{t('نظرة شاملة','AT A GLANCE')}</span><h2>{t('لوحة التحكم','Dashboard')}</h2></div><button className="subtle-button" onClick={() => setCustomize(v => !v)}><SlidersHorizontal size={16}/>{t('تخصيص','Customize')}</button></div>
    {customize && <div className="customize-panel"><strong>{t('خصص لوحة التحكم','Customize your dashboard')}</strong><span>{t('اخفِ البطاقات التي لا تحتاجها الآن.','Hide cards you do not need right now.')}</span><div className="chip-row">{['cash','income','expenses','upcoming','goals'].map(key => <button key={key} className={hiddenCards.includes(key) ? 'filter-chip selected' : 'filter-chip'} onClick={() => setHiddenCards(old => old.includes(key) ? old.filter(x => x !== key) : [...old, key])}>{t(({cash:'السيولة',income:'الدخل',expenses:'المصروفات',upcoming:'الاستحقاقات',goals:'الأهداف'} as Record<string,string>)[key], key)}</button>)}</div></div>}
    <div className="stat-grid">
      {!hiddenCards.includes('cash') && <StatCard icon={Wallet} title={t('السيولة المتاحة','Available liquidity')} value="—" suffix="KWD" tone="green" note={t('لا توجد حسابات مسجلة','No accounts recorded')}/>}
      {!hiddenCards.includes('income') && <StatCard icon={ArrowDownLeft} title={t('الدخل هذا الشهر','Income this month')} value="—" suffix="KWD" tone="mint" note={t('بانتظار تسجيل الدخل','Awaiting income records')}/>}
      {!hiddenCards.includes('expenses') && <StatCard icon={ArrowUpLeft} title={t('المصروفات هذا الشهر','Expenses this month')} value="—" suffix="KWD" tone="gold" note={t('بانتظار تسجيل المصروفات','Awaiting expense records')}/>}
      <StatCard icon={PiggyBank} title={t('المدخرات','Savings')} value="—" suffix="KWD" tone="blue" note={t('المتاح والمخصص','Free and allocated')}/>
    </div>
    <div className="dashboard-grid">
      <section className="surface-card cashflow-card"><div className="card-heading"><div><span className="eyebrow">{t('تحليل مالي','FINANCIAL ANALYSIS')}</span><h3>{t('التدفق النقدي','Cash flow')}</h3></div><select value={period} onChange={e => setPeriod(e.target.value)}><option value="month">{t('هذا الشهر','This month')}</option><option value="quarter">{t('3 أشهر','3 months')}</option><option value="year">{t('هذه السنة','This year')}</option></select></div><div className="chart-empty-state"><div className="chart-icon"><ChartNoAxesCombined size={24}/></div><strong>{t('ستظهر تحليلاتك هنا','Your analysis will appear here')}</strong><span>{t('أضف حساباتك وحركاتك لعرض مقارنة الدخل والمصروفات.','Add accounts and transactions to compare income and expenses.')}</span></div></section>
      <section className="surface-card"><div className="card-heading"><div><span className="eyebrow">{t('يحتاج انتباهك','NEEDS ATTENTION')}</span><h3>{t('الاستحقاقات القادمة','Upcoming items')}</h3></div><CalendarClock size={19}/></div><div className="empty-row"><CalendarDays size={22}/><span>{t('لا توجد استحقاقات مسجلة بعد','No upcoming items recorded')}</span></div></section>
      <section className="surface-card"><div className="card-heading"><div><span className="eyebrow">{t('آخر التحديثات','RECENT UPDATES')}</span><h3>{t('الحركات المالية','Recent activity')}</h3></div><button className="icon-plain" onClick={() => switchTo('money')}><ChevronLeft size={18}/></button></div>
        {entries.length ? <div className="entry-list">{entries.slice(0,4).map(entry => <EntryRow key={entry.id} entry={entry} rtl={rtl} onEdit={() => openEdit(entry)} onDelete={() => setEntries(old => old.filter(x => x.id !== entry.id))}/>)}</div> : <div className="empty-row"><Receipt size={22}/><span>{t('ستظهر هنا آخر الحركات التي تضيفها','Your latest entries will appear here')}</span></div>}</section>
      <section className="surface-card"><div className="card-heading"><div><span className="eyebrow">{t('خططك للمستقبل','LOOKING AHEAD')}</span><h3>{t('الأهداف المالية','Financial goals')}</h3></div><Target size={19}/></div><div className="empty-row"><Target size={22}/><span>{t('ابدأ بإضافة هدف مالي لمتابعة تقدمك','Add a goal to track your progress')}</span></div></section>
    </div>
    <div className="section-title-row modules-title"><div><span className="eyebrow">{t('مساحتك المتكاملة','YOUR WORKSPACE')}</span><h2>{t('كل موديولات أعمالي','Explore your modules')}</h2></div><span className="module-count">{modules.length} {t('موديول','modules')}</span></div>
    <div className="module-grid">{modules.map((m, i) => <button key={m.id} className="module-card" style={{ animationDelay: (i * 35) + 'ms' }} onClick={() => switchTo(m.id)}><span className={'module-icon '+m.tone}><m.icon size={21}/></span><span className="module-copy"><strong>{rtl ? m.ar : m.en}</strong><small>{rtl ? m.desc : moduleDescriptions[m.id]}</small></span><ChevronLeft className="module-arrow" size={17}/></button>)}</div>
    <div className="quick-actions"><button className="primary-button" onClick={openAdd}><Plus size={17}/>{t('إضافة حركة مالية','Add transaction')}</button><button className="secondary-button" onClick={() => switchTo('installments')}><CalendarDays size={17}/>{t('جدول الأقساط','Installments')}</button><button className="secondary-button" onClick={() => switchTo('reports')}><ChartNoAxesCombined size={17}/>{t('التقارير','Reports')}</button></div>
  </div>;
  const renderModule = () => {
    const module = modules.find(m => m.id === active);
    if (active === 'islamic') return <PrayerModule language={language}/>;
    if (active === 'assistant') return <section className="assistant-page screen-enter"><div className="assistant-intro"><div className="assistant-orb"><Sparkles size={22}/></div><div><span className="eyebrow">{t('مساعدك الذكي','YOUR AI ASSISTANT')}</span><h2>{t('خلّينا نفكر في خطواتك المالية معًا','Let’s think through your finances together')}</h2><p>{t('اسأل عن التخطيط والميزانية والالتزامات والمفاهيم المالية.','Ask about planning, budgeting, commitments, and financial concepts.')}</p></div></div><div className="chat-disclosure"><ShieldCheck size={15}/><span>{t('المساعد لا يرى سجلاتك المالية تلقائياً حتى الآن. لا ترسل بيانات حساسة.','The assistant cannot access your financial records automatically yet. Do not send sensitive details.')}</span></div><div className="chat-window" aria-live="polite">{chatMessages.length === 0 ? <div className="chat-welcome"><div className="chat-welcome-icon"><Bot size={24}/></div><strong>{t('أهلاً بك في مساعد أعمالي','Welcome to Aamaly Assistant')}</strong><span>{t('ابدأ بسؤال، وسأساعدك في فهم الخيارات وترتيب أفكارك.','Start with a question and I’ll help you explore your options.')}</span><div className="chat-suggestions">{(rtl ? ['كيف أبدأ ميزانية شهرية؟','اشرح لي صافي الثروة','كيف أرتب الالتزامات؟'] : ['How do I start a budget?','Explain net worth','How should I prioritize commitments?']).map(s => <button key={s} onClick={() => setChatDraft(s)}>{s}</button>)}</div></div> : <div className="chat-thread">{chatMessages.map((m,i)=><div key={i} className={'chat-message '+m.role}><div className="chat-avatar">{m.role === 'assistant' ? <Bot size={16}/> : <User size={16}/>}</div><div className="chat-bubble">{m.content}</div></div>)}{chatSending && <div className="chat-message assistant"><div className="chat-avatar"><Bot size={16}/></div><div className="chat-bubble typing"><LoaderCircle size={15}/>{t('يفكر...','Thinking...')}</div></div>}</div>}</div>{chatError && <p className="chat-error" role="alert">{chatError}</p>}<form className="chat-composer" onSubmit={e => { e.preventDefault(); void sendChat(); }}><textarea value={chatDraft} onChange={e => setChatDraft(e.target.value)} onKeyDown={e => { if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void sendChat();} }} placeholder={t('اكتب سؤالك هنا...','Write your question...')} rows={2} disabled={chatSending}/><button type="submit" disabled={!chatDraft.trim()||chatSending} aria-label={t('إرسال','Send')}><Send size={17}/></button></form><div className="chat-footnote">{t('قد يخطئ الذكاء الاصطناعي. راجع المعلومات المهمة قبل اتخاذ قرارات مالية.','AI can make mistakes. Verify important information before making financial decisions.')}</div></section>;
    if (['money', 'people', 'commitments', 'installments', 'salary', 'wealth', 'goals', 'family', 'life', 'documents', 'reports', 'settings'].includes(active)) {
      return <WorkspaceModule section={active as Exclude<Section, 'home' | 'islamic' | 'assistant'>} language={language}/>;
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
    <aside className={'sidebar '+(menuOpen ? 'sidebar-open' : '')}><div className="brand"><div className="brand-mark"><img src={aamalyMark} alt="" /></div><div><strong>أعمالي</strong><small>AAMALY · YOUR LIFE IN BALANCE</small></div><button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18}/></button></div><div className="workspace-label">{t('مساحتك الشخصية','PERSONAL WORKSPACE')}</div><nav className="side-nav" aria-label="Main navigation">{navItems.map(item=>{const Icon=item.icon;return <button key={item.id} className={'nav-item '+(active===item.id?'active':'')} onClick={()=>switchTo(item.id)}><Icon size={18}/><span>{navTitle(item.id)}</span>{active===item.id&&<span className="nav-indicator"/>}</button>;})}</nav><div className="sidebar-bottom"><div className="privacy-note"><ShieldCheck size={17}/><span>{t('بياناتك خاصة وتحت سيطرتك','Private by design')}</span></div><div className="profile-chip"><div className="avatar">م</div><div><strong>{t('مساحتك','Your workspace')}</strong><small>{t('حساب شخصي','Personal account')}</small></div><ChevronLeft size={16}/></div></div></aside>
    {menuOpen && <button className="scrim" onClick={()=>setMenuOpen(false)} aria-label="Close navigation"/>}
    <main className="main-area"><header className="topbar"><button className="icon-button mobile-menu" onClick={()=>setMenuOpen(true)} aria-label="Open menu"><Menu size={20}/></button><div className="breadcrumb"><span className="breadcrumb-brand">أعمالي</span><ChevronLeft size={14}/><span>{activeLabel}</span></div><div className="top-actions"><label className="search-box"><Search size={16}/><input placeholder={t('ابحث في أعمالك','Search Aamaly')} aria-label="Search"/></label><button className="icon-button notification-button" aria-label="Notifications"><Bell size={18}/></button><button className="icon-button" onClick={()=>setLanguage(rtl?'en':'ar')} aria-label="Switch language"><Globe2 size={18}/><span className="tiny-label">{rtl?'EN':'ع'}</span></button><button className="icon-button" onClick={()=>setDark(v=>!v)} aria-label="Toggle theme">{dark?<Sun size={18}/>:<Moon size={18}/>}</button></div></header>
      <div className="page-content">{active==='home'?renderHome():renderModule()}</div>
      <footer className="app-footer"><span>© 2026 Aamaly</span><span><ShieldCheck size={14}/>{t('بياناتك خاصة وتحت سيطرتك','Your data stays in your control')}</span><span>v0.2 · Experience foundation</span></footer>
    </main>
    <nav className="mobile-tabbar" aria-label="Primary navigation">{(['home','money','installments','islamic','life'] as Section[]).map(id=>{const Icon=navItems.find(n=>n.id===id)!.icon;return <button key={id} className={active===id?'selected':''} onClick={()=>switchTo(id)}><Icon size={19}/><span>{navTitle(id)}</span></button>;})}<button className="tab-more" onClick={()=>setMenuOpen(true)}><MoreHorizontal size={20}/><span>{t('المزيد','More')}</span></button></nav>
    {active!=='assistant'&&<button className="assistant-fab" onClick={()=>switchTo('assistant')} aria-label={t('المساعد الذكي','AI assistant')}><Sparkles size={19}/><span>{t('اسأل أعمالي','Ask Aamaly')}</span></button>}
    {modal && <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(null);}}><form className="entry-modal" onSubmit={saveEntry}><div className="modal-heading"><div><span className="eyebrow">{t('إدارة بياناتك','MANAGE YOUR DATA')}</span><h3>{modal==='edit'?t('تعديل السجل','Edit record'):t('إضافة سجل جديد','Add a record')}</h3></div><button type="button" className="icon-button" onClick={()=>setModal(null)} aria-label="Close"><X size={18}/></button></div><label>{t('البيان','Description')}<input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder={t('مثال: مصروف المنزل','e.g. Household expense')}/></label><div className="form-two"><label>{t('المبلغ','Amount')}<input required inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.000"/></label><label>{t('النوع','Type')}<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option>مصروف</option><option>دخل</option><option>تحويل</option><option>قسط</option><option>هدف</option></select></label></div><label>{t('التاريخ','Date')}<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label><div className="modal-actions"><button type="button" className="secondary-button" onClick={()=>setModal(null)}>{t('إلغاء','Cancel')}</button><button className="primary-button" type="submit">{t('حفظ','Save')}</button></div></form></div>}
  </div>;
}
const moduleDescriptions: Record<string,string> = {
 money:'Accounts, transactions, transfers, and budgets',people:'People, companies, statements, and settlements',life:'Bills, reminders, and home inventory',settings:'Language, theme, currency, privacy, and backups',commitments:'Debts, receivables, and recurring obligations',installments:'Build schedules and manage each installment',salary:'Salary, leave, forecasts, and end-of-service',wealth:'Properties, vehicles, investments, and net worth',goals:'Savings targets and progress',family:'Family members, events, and shared records',documents:'Contracts, invoices, receipts, and files',reports:'Monthly, yearly, and custom financial reports',islamic:'Prayer times and daily worship tools',assistant:'Ask questions and explore financial scenarios'
};
function StatCard({icon:Icon,title,value,suffix,tone,note}:{icon:typeof Wallet;title:string;value:string;suffix:string;tone:string;note:string}) {
  return <article className="stat-card"><div className="stat-card-top"><span className={'stat-icon '+tone}><Icon size={18}/></span><span className="stat-title">{title}</span></div><div className="stat-value">{value}<small>{suffix}</small></div><div className="stat-note">{note}</div></article>;
}
function EntryRow({entry,rtl,onEdit,onDelete}:{entry:Entry;rtl:boolean;onEdit:()=>void;onDelete:()=>void}) {
  return <div className="entry-row"><span className="entry-mark"><Receipt size={16}/></span><div className="entry-main"><strong>{entry.title}</strong><small>{entry.category} · {entry.date}</small></div><b>{entry.amount}</b><button className="icon-plain" onClick={onEdit} aria-label={rtl?'تعديل':'Edit'}><Pencil size={15}/></button><button className="icon-plain danger" onClick={()=>{if(window.confirm(rtl?'هل تريد حذف هذا السجل؟':'Delete this record?'))onDelete();}} aria-label={rtl?'حذف':'Delete'}><Trash2 size={15}/></button></div>;
}
export default App;
