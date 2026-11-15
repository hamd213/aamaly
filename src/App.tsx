import { useMemo, useState } from 'react';
import {
  Activity, ArrowDownLeft, ArrowUpLeft, Bell, CalendarClock,
  ChevronLeft, CreditCard, FileText, Globe2, Heart, Home,
  Moon, Plus, Search, Settings2, ShieldCheck, Sparkles, Sun,
  Target, Wallet, Gem, Menu, X, Send, Bot, LoaderCircle, User
} from 'lucide-react';

type Language = 'ar' | 'en';
type ChatMessage = { role: 'user' | 'assistant'; content: string };
type Section = 'home' | 'money' | 'commitments' | 'wealth' | 'goals' | 'life' | 'documents' | 'assistant' | 'reports' | 'settings';

const copy = {
  ar: {
    greeting: 'مساء الخير',
    subtitle: 'صورة أوضح لمالك والتزاماتك وخطواتك القادمة.',
    overview: 'نظرة عامة',
    available: 'السيولة المتاحة',
    income: 'الدخل هذا الشهر',
    expenses: 'المصروفات هذا الشهر',
    netWorth: 'صافي الثروة',
    upcoming: 'القادم من التزاماتك',
    activity: 'آخر حركة مالية',
    goals: 'أهدافك',
    viewAll: 'عرض الكل',
    add: 'إضافة حركة',
    search: 'ابحث في أعمالك',
    emptyTitle: 'مساحتك جاهزة',
    emptyText: 'ابدأ بإضافة حساباتك والتزاماتك لتظهر صورتك المالية هنا بشكل دقيق.',
    start: 'إعداد حساباتي',
    nav: ['الرئيسية', 'المال', 'الالتزامات', 'الثروة', 'الأهداف', 'حياتي', 'المستندات', 'المساعد', 'التقارير', 'الإعدادات'],
    noData: 'لا توجد بيانات بعد',
    private: 'بياناتك خاصة وتحت سيطرتك',
    assistant: 'اسأل مساعد أعمالي',
    date: 'الأحد، ١٥ نوفمبر ٢٠٢٦',
    monthly: 'ملخص نوفمبر',
    cashflow: 'التدفق النقدي',
    planned: 'مخطط',
    actual: 'فعلي',
  },
  en: {
    greeting: 'Good evening',
    subtitle: 'A clearer view of your money, commitments, and next steps.',
    overview: 'Overview',
    available: 'Available liquidity',
    income: 'Income this month',
    expenses: 'Expenses this month',
    netWorth: 'Net worth',
    upcoming: 'Upcoming commitments',
    activity: 'Recent activity',
    goals: 'Your goals',
    viewAll: 'View all',
    add: 'Add transaction',
    search: 'Search Aamaly',
    emptyTitle: 'Your space is ready',
    emptyText: 'Add your accounts and commitments to build an accurate picture here.',
    start: 'Set up my accounts',
    nav: ['Home', 'Money', 'Commitments', 'Wealth', 'Goals', 'Life', 'Documents', 'Assistant', 'Reports', 'Settings'],
    noData: 'No data yet',
    private: 'Your data stays private and in your control',
    assistant: 'Ask Aamaly',
    date: 'Sunday, November 15, 2026',
    monthly: 'November overview',
    cashflow: 'Cash flow',
    planned: 'Planned',
    actual: 'Actual',
  },
};

const navItems = [
  { id: 'home', icon: Home }, { id: 'money', icon: Wallet },
  { id: 'commitments', icon: CalendarClock }, { id: 'wealth', icon: Gem },
  { id: 'goals', icon: Target }, { id: 'life', icon: Heart },
  { id: 'documents', icon: FileText }, { id: 'assistant', icon: Sparkles },
  { id: 'reports', icon: Activity }, { id: 'settings', icon: Settings2 },
] as const;

function App() {
  const [language, setLanguage] = useState<Language>('ar');
  const [dark, setDark] = useState(false);
  const [active, setActive] = useState<Section>('home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const sendChat = async () => {
    const message = chatDraft.trim();
    if (!message || chatSending) return;
    const nextMessages: ChatMessage[] = [...chatMessages, { role: 'user', content: message }];
    setChatMessages(nextMessages);
    setChatDraft('');
    setChatError('');
    setChatSending(true);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || (rtl ? 'تعذر الاتصال بالمساعد.' : 'The assistant could not connect.'));
      setChatMessages([...nextMessages, { role: 'assistant', content: data.reply }]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : (rtl ? 'حدث خطأ غير متوقع.' : 'An unexpected error occurred.'));
    } finally {
      setChatSending(false);
    }
  };
  const t = copy[language];
  const rtl = language === 'ar';
  const navLabels = useMemo(() => t.nav, [t.nav]);

  return (
    <div className={`app-shell ${dark ? 'theme-dark' : 'theme-light'}`} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <div className="brand-mark"><span>A</span></div>
          <div><strong>Aamaly</strong><small>أعمالي</small></div>
          <button className="icon-button mobile-close" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <div className="workspace-label">{rtl ? 'مساحتك الشخصية' : 'PERSONAL WORKSPACE'}</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map((item, index) => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-item ${active === item.id ? 'active' : ''}`} onClick={() => { setActive(item.id); setMenuOpen(false); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{navLabels[index]}</span>
              {active === item.id && <span className="nav-indicator" />}
            </button>;
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-note"><ShieldCheck size={17} /><span>{t.private}</span></div>
          <div className="profile-chip"><div className="avatar">م</div><div><strong>{rtl ? 'مساحتك' : 'My workspace'}</strong><small>{rtl ? 'حساب شخصي' : 'Personal account'}</small></div><ChevronLeft size={16} /></div>
        </div>
      </aside>

      {menuOpen && <button className="scrim" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <div className="breadcrumb">{rtl ? 'أعمالي' : 'Aamaly'} <ChevronLeft size={14} /> <span>{navLabels[navItems.findIndex(n => n.id === active)]}</span></div>
          <div className="top-actions">
            <label className="search-box"><Search size={16} /><input placeholder={t.search} aria-label={t.search} /><kbd>⌘ K</kbd></label>
            <button className="icon-button" aria-label="Notifications"><Bell size={18} /><i /></button>
            <button className="icon-button" onClick={() => setLanguage(rtl ? 'en' : 'ar')} aria-label="Switch language"><Globe2 size={18} /><span className="tiny-label">{rtl ? 'EN' : 'ع'}</span></button>
            <button className="icon-button" onClick={() => setDark(v => !v)} aria-label="Toggle theme">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div><div className="eyebrow">{t.date}</div><h1>{t.greeting} <span>{rtl ? '👋' : '👋'}</span></h1><p>{t.subtitle}</p></div>
            <button className="primary-button" onClick={() => setActive('money')}><Plus size={17} />{t.add}</button>
          </section>

          {active === 'home' ? <>
            <div className="section-heading"><div><span className="eyebrow">{t.monthly}</span><h2>{t.overview}</h2></div><button className="text-button">{t.viewAll}<ChevronLeft size={15} /></button></div>
            <section className="metric-grid">
              <article className="metric-card featured"><div className="metric-top"><span>{t.available}</span><Wallet size={19} /></div><strong>— <small>KWD</small></strong><div className="metric-foot"><span className="metric-dot" />{t.noData}</div></article>
              <article className="metric-card"><div className="metric-top"><span>{t.income}</span><ArrowDownLeft size={18} /></div><strong>— <small>KWD</small></strong><div className="metric-foot">{t.noData}</div></article>
              <article className="metric-card"><div className="metric-top"><span>{t.expenses}</span><ArrowUpLeft size={18} /></div><strong>— <small>KWD</small></strong><div className="metric-foot">{t.noData}</div></article>
              <article className="metric-card"><div className="metric-top"><span>{t.netWorth}</span><Gem size={18} /></div><strong>— <small>KWD</small></strong><div className="metric-foot">{t.noData}</div></article>
            </section>

            <section className="content-grid">
              <article className="panel cashflow-panel"><div className="panel-heading"><div><span className="eyebrow">{t.monthly}</span><h3>{t.cashflow}</h3></div><button className="icon-button"><Activity size={17} /></button></div>
                <div className="chart-placeholder"><div className="chart-lines"><i /><i /><i /><i /></div><div className="chart-empty"><div className="chart-symbol"><Activity size={23} /></div><strong>{t.emptyTitle}</strong><span>{t.emptyText}</span></div></div>
                <div className="legend"><span><i className="legend-income" />{t.income}</span><span><i className="legend-expense" />{t.expenses}</span></div>
              </article>
              <article className="panel"><div className="panel-heading"><div><span className="eyebrow">{rtl ? 'متابعة قريبة' : 'UP NEXT'}</span><h3>{t.upcoming}</h3></div><CalendarClock size={18} /></div>
                <div className="empty-panel"><div className="empty-icon"><CalendarClock size={22} /></div><strong>{t.noData}</strong><span>{t.emptyText}</span></div>
              </article>
              <article className="panel"><div className="panel-heading"><div><span className="eyebrow">{rtl ? 'آخر التحديثات' : 'LATEST UPDATES'}</span><h3>{t.activity}</h3></div><Activity size={18} /></div>
                <div className="empty-panel compact"><div className="empty-icon"><CreditCard size={21} /></div><strong>{t.noData}</strong></div>
              </article>
              <article className="panel"><div className="panel-heading"><div><span className="eyebrow">{rtl ? 'خططك للمستقبل' : 'LOOKING AHEAD'}</span><h3>{t.goals}</h3></div><Target size={18} /></div>
                <div className="empty-panel compact"><div className="empty-icon"><Target size={21} /></div><strong>{t.noData}</strong></div>
              </article>
            </section>
          </> : active === 'assistant' ? <section className="assistant-page">
            <div className="assistant-intro">
              <div className="assistant-orb"><Sparkles size={22} /></div>
              <div><span className="eyebrow">{rtl ? 'مساعدك الذكي' : 'YOUR AI ASSISTANT'}</span><h2>{rtl ? 'خلّينا نفكر في خطواتك المالية معًا' : 'Let’s think through your finances together'}</h2><p>{rtl ? 'اسأل عن التخطيط والميزانية والالتزامات والمفاهيم المالية.' : 'Ask about planning, budgeting, commitments, and financial concepts.'}</p></div>
            </div>
            <div className="chat-disclosure"><ShieldCheck size={15} /><span>{rtl ? 'المساعد لا يرى حساباتك أو سجلاتك المالية حاليًا. لا ترسل بيانات حساسة أو أرقام حسابات.' : 'The assistant cannot access your accounts or financial records yet. Do not send sensitive details or account numbers.'}</span></div>
            <div className="chat-window" aria-live="polite">
              {chatMessages.length === 0 ? <div className="chat-welcome"><div className="chat-welcome-icon"><Bot size={24} /></div><strong>{rtl ? 'أهلًا بك في مساعد أعمالي' : 'Welcome to Aamaly Assistant'}</strong><span>{rtl ? 'ابدأ بسؤال، وسأساعدك في فهم الخيارات وترتيب أفكارك.' : 'Start with a question and I’ll help you understand your options.'}</span><div className="chat-suggestions">{(rtl ? ['كيف أبدأ ميزانية شهرية؟', 'اشرح لي صافي الثروة', 'كيف أرتب سداد الالتزامات؟'] : ['How do I start a monthly budget?', 'Explain net worth', 'How should I prioritize commitments?']).map(s => <button key={s} onClick={() => setChatDraft(s)}>{s}</button>)}</div></div> :
                <div className="chat-thread">{chatMessages.map((m, i) => <div key={i} className={`chat-message ${m.role}`}><div className="chat-avatar">{m.role === 'assistant' ? <Bot size={16} /> : <User size={16} />}</div><div className="chat-bubble">{m.content}</div></div>)}{chatSending && <div className="chat-message assistant"><div className="chat-avatar"><Bot size={16} /></div><div className="chat-bubble typing"><LoaderCircle size={15} />{rtl ? 'يفكر...' : 'Thinking...'}</div></div>}</div>}
            </div>
            {chatError && <p className="chat-error" role="alert">{chatError}</p>}
            <form className="chat-composer" onSubmit={e => { e.preventDefault(); void sendChat(); }}>
              <textarea value={chatDraft} onChange={e => setChatDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendChat(); } }} placeholder={rtl ? 'اكتب سؤالك هنا...' : 'Write your question...'} rows={2} disabled={chatSending} />
              <button type="submit" disabled={!chatDraft.trim() || chatSending} aria-label={rtl ? 'إرسال' : 'Send'}><Send size={17} /></button>
            </form>
            <div className="chat-footnote">{rtl ? 'قد يخطئ الذكاء الاصطناعي. راجع المعلومات المهمة قبل اتخاذ قرارات مالية.' : 'AI can make mistakes. Verify important information before making financial decisions.'}</div>
          </section> : <section className="module-placeholder"><div className="module-icon"><Sparkles size={24} /></div><span className="eyebrow">{rtl ? 'قيد البناء' : 'IN PROGRESS'}</span><h2>{navLabels[navItems.findIndex(n => n.id === active)]}</h2><p>{rtl ? 'هذه الوحدة ستُبنى على نموذج بيانات واضح واختبارات مستقلة قبل ربطها ببقية التطبيق.' : 'This module will be built on a clear domain model with independent tests before integration.'}</p><button className="secondary-button" onClick={() => setActive('home')}><Home size={16} />{rtl ? 'العودة للرئيسية' : 'Back home'}</button></section>}
        </div>
        <footer className="app-footer"><span>© 2026 Aamaly</span><span><ShieldCheck size={14} />{t.private}</span><span>v0.1 · Foundation</span></footer>
      </main>
      <button className="assistant-fab" onClick={() => setActive('assistant')} aria-label={t.assistant}><Sparkles size={20} /><span>{t.assistant}</span></button>
    </div>
  );
}

export default App;
