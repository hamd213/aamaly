import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity, Banknote, CalendarClock, CalendarDays, Check, CirclePlus, FileText,
  Gem, Heart, Home, Pencil, Plus, Receipt, Search, ShieldCheck, Target, Trash2,
  Users, Wallet, X, Download, Upload, type LucideIcon
} from 'lucide-react';
import './workspace-modules.css';

type Section = 'money' | 'people' | 'commitments' | 'installments' | 'salary' | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'settings';
type Lang = 'ar' | 'en';
type RecordItem = {
  id: string; title: string; amount: string; currency: string; date: string;
  status: string; details: string; related: string; scheduleId?: string; isDemo?: boolean;
};
type Draft = Omit<RecordItem, 'id' | 'scheduleId'>;
type Copy = { ar: string; en: string };
const c = (ar: string, en: string): Copy => ({ ar, en });
const STORAGE_KEY = 'aamaly-workspace-v1';

const config: Record<Section, {
  icon: LucideIcon; accent: string; eyebrow: Copy; title: Copy; description: Copy;
  action: Copy; item: Copy; empty: Copy; fields: Copy; status: Copy[];
}> = {
  money: { icon: Wallet, accent: 'green', eyebrow: c('إدارة السيولة والحسابات','MONEY MANAGEMENT'), title: c('الحسابات والأموال','Money & accounts'), description: c('سجّل حساباتك وأرصدتك وحركاتك المالية في مكان واحد.','Keep your accounts, balances, and money activity organized in one place.'), action: c('إضافة سجل مالي','Add money record'), item: c('السجل المالي','Money record'), empty: c('ابدأ بإضافة أول حساب أو حركة مالية.','Add your first account or money record to get started.'), fields: c('الحساب أو الحركة','Account or transaction'), status: [c('نشط','Active'),c('مكتمل','Completed'),c('معلّق','Pending')] },
  people: { icon: Users, accent: 'blue', eyebrow: c('دفتر العلاقات','PEOPLE & LEDGERS'), title: c('الأشخاص والجهات','People & entities'), description: c('أنشئ بطاقة لكل شخص أو شركة واحتفظ ببيانات التعاملات.','Create a profile for each person or organization and keep relationship notes.'), action: c('إضافة جهة','Add entity'), item: c('الجهة','Entity'), empty: c('لا توجد جهات بعد. أضف أول شخص أو شركة.','No entities yet. Add your first person or company.'), fields: c('اسم الشخص أو الجهة','Person or organization'), status: [c('نشط','Active'),c('متوقف','Inactive'),c('معلّق','Pending')] },
  commitments: { icon: CalendarClock, accent: 'gold', eyebrow: c('المواعيد المالية','FINANCIAL OBLIGATIONS'), title: c('الالتزامات','Commitments'), description: c('تابع ما عليك وما لك مع المبالغ والعملات ومواعيد الاستحقاق.','Track what you owe and are owed, with amounts, currencies, and due dates.'), action: c('إضافة التزام','Add commitment'), item: c('الالتزام','Commitment'), empty: c('سجّل أول التزام أو مستحق حتى يظهر في قائمة المتابعة.','Add your first payable or receivable to start tracking.'), fields: c('اسم الالتزام','Commitment name'), status: [c('مستحق','Due'),c('مدفوع','Paid'),c('مستلم','Received')] },
  installments: { icon: CalendarDays, accent: 'blue', eyebrow: c('جداول السداد','PAYMENT SCHEDULES'), title: c('جدول الأقساط','Installment schedules'), description: c('أنشئ جدولاً بقيمة إجمالية وأقساط مستقلة، مع معالجة مختلفة لآخر قسط عند الحاجة.','Create a schedule with individual installments and a separately calculated final payment.'), action: c('إنشاء جدول أقساط','Create installment schedule'), item: c('القسط','Installment'), empty: c('لا توجد أقساط مسجلة. أنشئ جدولك الأول.','No installments yet. Create your first schedule.'), fields: c('اسم العقد أو الأصل','Contract or asset'), status: [c('قادم','Upcoming'),c('مدفوع','Paid'),c('متأخر','Overdue')] },
  salary: { icon: Banknote, accent: 'green', eyebrow: c('إدارة الدخل','INCOME PLANNING'), title: c('الراتب والتخطيط','Salary & planning'), description: c('سجّل دورات الراتب المتوقعة والفعلية والتوزيعات المرتبطة بها.','Track expected and received salary cycles and their allocations.'), action: c('إضافة دورة راتب','Add salary cycle'), item: c('دورة الراتب','Salary cycle'), empty: c('أضف دورة الراتب القادمة لبدء التخطيط.','Add your next salary cycle to begin planning.'), fields: c('اسم الدورة','Cycle name'), status: [c('متوقع','Expected'),c('مستلم','Received'),c('مغلق','Closed')] },
  wealth: { icon: Gem, accent: 'gold', eyebrow: c('سجل الممتلكات','ASSET REGISTER'), title: c('الثروة والأصول','Wealth & assets'), description: c('احتفظ بسجل الأصول وقيمتها وعملتها وتاريخ ومصدر التقييم.','Record assets with their value, currency, valuation date, and source.'), action: c('إضافة أصل','Add asset'), item: c('الأصل','Asset'), empty: c('أضف أول أصل لتكوين سجل ثروتك.','Add your first asset to build your wealth register.'), fields: c('اسم الأصل','Asset name'), status: [c('مملوك','Owned'),c('قيد البيع','For sale'),c('مستبعد','Disposed')] },
  goals: { icon: Target, accent: 'blue', eyebrow: c('التخطيط للمستقبل','FUTURE PLANNING'), title: c('الأهداف المالية','Financial goals'), description: c('حدد هدفاً ومبلغاً وموعداً وتابع التقدم من خلال المساهمات.','Set a target, amount, and deadline, then track contributions.'), action: c('إضافة هدف','Add goal'), item: c('الهدف','Goal'), empty: c('ما أول هدف تريد الادخار من أجله؟','What is the first goal you want to save for?'), fields: c('اسم الهدف','Goal name'), status: [c('نشط','Active'),c('مكتمل','Completed'),c('متوقف','Paused')] },
  family: { icon: Heart, accent: 'rose', eyebrow: c('المساحة العائلية','FAMILY SPACE'), title: c('العائلة','Family'), description: c('نظّم ملفات الأسرة والمناسبات والملاحظات التي تختار حفظها.','Organize family profiles, events, and the notes you choose to keep.'), action: c('إضافة فرد أو مناسبة','Add member or event'), item: c('ملف عائلي','Family record'), empty: c('أنشئ أول سجل عائلي. البيانات اختيارية وتبقى على هذا الجهاز.','Create your first family record. Details are optional and stay on this device.'), fields: c('الاسم أو المناسبة','Name or event'), status: [c('نشط','Active'),c('قادم','Upcoming'),c('مكتمل','Completed')] },
  life: { icon: Home, accent: 'green', eyebrow: c('إدارة تفاصيل الحياة','LIFE ORGANIZATION'), title: c('الحياة والفواتير','Life & home'), description: c('تابع الفواتير ومواعيد التجديد والمهام المنزلية.','Track bills, renewals, and household tasks.'), action: c('إضافة فاتورة أو مهمة','Add bill or task'), item: c('الفاتورة أو المهمة','Bill or task'), empty: c('أضف فاتورة أو مهمة لتبدأ قائمة المتابعة.','Add a bill or task to start your list.'), fields: c('اسم الفاتورة أو المهمة','Bill or task name'), status: [c('قادم','Upcoming'),c('تم','Done'),c('متأخر','Overdue')] },
  documents: { icon: FileText, accent: 'gold', eyebrow: c('أرشيفك الشخصي','YOUR ARCHIVE'), title: c('المستندات','Documents'), description: c('أنشئ فهرساً للمستندات والعقود والإيصالات مع وصف وتاريخ.','Create an index of documents, contracts, and receipts with notes and dates.'), action: c('إضافة مستند للفهرس','Add document record'), item: c('المستند','Document'), empty: c('فهرس المستندات فارغ. أضف أول سجل.','Your document index is empty. Add your first record.'), fields: c('اسم المستند','Document name'), status: [c('ساري','Current'),c('منتهي','Expired'),c('مؤرشف','Archived')] },
  reports: { icon: Activity, accent: 'blue', eyebrow: c('قراءة بياناتك','YOUR DATA AT A GLANCE'), title: c('التقارير والتحليلات','Reports & insights'), description: c('ملخصات مبنية على السجلات التي أدخلتها على هذا الجهاز.','Summaries based on records entered on this device.'), action: c('تحديث الملخص','Refresh summary'), item: c('ملخص','Summary'), empty: c('أضف بيانات في الموديولات أولاً لعرض ملخصات ذات معنى.','Add data in your modules first to see meaningful summaries.'), fields: c('التقرير','Report'), status: [c('متاح','Available')] },
  settings: { icon: ShieldCheck, accent: 'green', eyebrow: c('التحكم والخصوصية','CONTROL & PRIVACY'), title: c('الإعدادات والنسخ الاحتياطي','Settings & backup'), description: c('بيانات أعمالي محفوظة محلياً في هذا المتصفح. يمكنك تصدير نسخة احتياطية أو استعادتها.','Aamaly data is stored locally in this browser. You can export or restore a backup.'), action: c('تصدير نسخة احتياطية','Export backup'), item: c('نسخة احتياطية','Backup'), empty: c('احتفظ بنسخة احتياطية دورية من بياناتك.','Keep a regular backup of your data.'), fields: c('النسخ الاحتياطي','Backup'), status: [c('محفوظ','Saved')] }
};

const today = () => new Date().toISOString().slice(0, 10);
const statusValues: Record<Section, string[]> = { money: ['active','completed','pending'], people: ['active','inactive','pending'], commitments: ['due','paid','received'], installments: ['upcoming','paid','overdue'], salary: ['expected','received','closed'], wealth: ['owned','for-sale','disposed'], goals: ['active','completed','paused'], family: ['active','upcoming','completed'], life: ['upcoming','done','overdue'], documents: ['current','expired','archived'], reports: ['available'], settings: ['saved'] };
const blankDraft = (): Draft => ({ title: '', amount: '', currency: 'KWD', date: today(), status: 'active', details: '', related: '' });
const demoDate = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const makeDemo = (id: string, title: string, amount: string, currency: string, offset: number, status: string, details: string, related = ''): RecordItem => ({ id: 'demo-' + id, title, amount, currency, date: demoDate(offset), status, details, related, isDemo: true });
const seedDemoData = (existing: Record<string, RecordItem[]>) => {
  const demo: Record<string, RecordItem[]> = {
    money: [makeDemo('money-1','حساب بنكي تجريبي','1250.000','KWD',0,'active','رصيد افتتاحي للاختبار'),makeDemo('money-2','تحويل إلى مصر','150.000','KWD',-4,'completed','ما يعادله 24,000 EGP بسعر صرف تجريبي')],
    people: [makeDemo('people-1','شركة النور العقارية','','KWD',0,'active','جهة تجريبية لكشف الحساب'),makeDemo('people-2','أحمد — مثال تجريبي','5000.000','EGP',-2,'pending','مبلغ مستحق للمراجعة')],
    commitments: [makeDemo('commit-1','قسط عقار في مصر','18000.000','EGP',8,'due','استحقاق تجريبي بالجنيه المصري','شقة القاهرة'),makeDemo('commit-2','فاتورة خدمات','25.000','KWD',-3,'paid','سجل مدفوع للاختبار')],
    installments: [makeDemo('inst-1','قسط شقة — أكتوبر','180.000','KWD',-20,'paid','قسط تجريبي مدفوع','شقة تجريبية'),makeDemo('inst-2','قسط شقة — نوفمبر','180.000','KWD',-2,'overdue','قسط تجريبي متأخر','شقة تجريبية'),makeDemo('inst-3','قسط شقة — ديسمبر','180.000','KWD',14,'upcoming','قسط تجريبي قادم','شقة تجريبية')],
    salary: [makeDemo('salary-1','راتب الكويت — دورة تجريبية','1015.000','KWD',-1,'received','استقطاع 10% = 101.500 KWD لمخصص التزامات مصر'),makeDemo('salary-2','مخصص مصر الشهري','101.500','KWD',5,'expected','توزيع تجريبي على الجمعية وأقساط العقار')],
    wealth: [makeDemo('wealth-1','شقة سكنية — مثال','850000.000','EGP',0,'owned','100 متر × 8,500 EGP للمتر · مقدم 150,000 · إداري 5,000 · وديعة صيانة 20,000','القاهرة — تجريبي'),makeDemo('wealth-2','سيارة — مثال تجريبي','4200.000','KWD',0,'owned','قيمة تقديرية للاختبار')],
    goals: [makeDemo('goal-1','صندوق تشطيب العقار','500000.000','EGP',180,'active','هدف ادخار تجريبي'),makeDemo('goal-2','احتياطي طوارئ','1500.000','KWD',365,'active','هدف تجريبي بالدينار')],
    family: [makeDemo('family-1','ميزانية الأسرة','120.000','KWD',0,'active','مصروف شهري تجريبي'),makeDemo('family-2','مناسبة عائلية','75.000','KWD',20,'upcoming','تذكير تجريبي')],
    life: [makeDemo('life-1','فاتورة الإنترنت','12.000','KWD',-5,'done','فاتورة تجريبية تم سدادها'),makeDemo('life-2','تجديد اشتراك','30.000','KWD',12,'upcoming','موعد تجريبي قادم')],
    documents: [makeDemo('doc-1','عقد شقة — نسخة تجريبية','','EGP',0,'current','فهرس مستند فقط — لا يوجد ملف مرفق'),makeDemo('doc-2','إيصال تحويل إلى مصر','','KWD',-10,'archived','إيصال تجريبي — لا يمثل تحويلًا حقيقيًا')]
  };
  const next = { ...existing };
  for (const [section, rows] of Object.entries(demo)) if (!(next[section] ?? []).some(row => row.isDemo)) next[section] = [...(next[section] ?? []), ...rows];
  return next;
};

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
const currencyFormat = (amount: string, currency: string, language: Lang) => {
  const n = Number(amount);
  if (!Number.isFinite(n)) return amount;
  try { return new Intl.NumberFormat(language === 'ar' ? 'ar-KW' : 'en-KW', { maximumFractionDigits: 3 }).format(n) + ' ' + currency; }
  catch { return amount + ' ' + currency; }
};

export default function WorkspaceModule({ section, language }: { section: Section; language: Lang }) {
  const rtl = language === 'ar';
  const text = (v: Copy) => rtl ? v.ar : v.en;
  const cfg = config[section];
  const Icon = cfg.icon;
  const [all, setAll] = useState<Record<string, RecordItem[]>>(() => { const current = readAll(); try { if (localStorage.getItem('aamaly-demo-seeded-v1') === 'yes') return current; } catch { /* continue with local demo records when storage is unavailable */ } return seedDemoData(current); });
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<RecordItem | null>(null);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [schedule, setSchedule] = useState({ total: '', count: '12', frequency: 'monthly' });
  const [notice, setNotice] = useState('');
  const records = all[section] ?? [];
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(all)); localStorage.setItem('aamaly-demo-seeded-v1', 'yes'); } catch { setNotice(text(c('مساحة التخزين ممتلئة. صدّر نسخة احتياطية واحذف بيانات غير لازمة.','Storage is full. Export a backup and remove unnecessary data.'))); } }, [all]);
  const updateRecords = (next: RecordItem[]) => setAll(prev => ({ ...prev, [section]: next }));
  const demoCount = records.filter(r => r.isDemo).length;
  const clearDemo = () => { if (!window.confirm(text(c('سيتم حذف السجلات التجريبية من هذا الموديول فقط، ولن تتأثر سجلاتك الحقيقية. متابعة؟','Remove demo records from this module only? Your real records will not be affected.')))) return; updateRecords(records.filter(r => !r.isDemo)); setNotice(text(c('تم حذف البيانات التجريبية من هذا الموديول.','Demo data removed from this module.'))); };
  const visible = useMemo(() => records.filter(r => [r.title, r.details, r.related, r.status].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())), [records, query]);
  const totals = useMemo(() => records.reduce((acc, r) => {
    if (section === 'installments' && r.status === 'paid') return acc;
    if (r.amount.trim() && Number.isFinite(Number(r.amount))) acc[r.currency] = (acc[r.currency] ?? 0) + Number(r.amount);
    return acc;
  }, {} as Record<string, number>), [records, section]);
  const openCreate = () => {
    setEditing(null); setDraft(blankDraft()); setSchedule({ total: '', count: '12', frequency: 'monthly' }); setNotice(''); setModal(true);
  };
  const openEdit = (record: RecordItem) => {
    setEditing(record); setDraft({ title: record.title, amount: record.amount, currency: record.currency, date: record.date, status: record.status, details: record.details, related: record.related }); setModal(true);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    if (draft.amount.trim() && (!Number.isFinite(Number(draft.amount)) || Number(draft.amount) < 0)) { setNotice(text(c('أدخل مبلغاً صحيحاً غير سالب.','Enter a valid non-negative amount.'))); return; }
    const record: RecordItem = { ...draft, title: draft.title.trim(), id: editing?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())) };
    updateRecords(editing ? records.map(r => r.id === editing.id ? record : r) : [record, ...records]);
    setModal(false); setNotice('');
  };
  const createSchedule = (event: FormEvent) => {
    event.preventDefault();
    const total = Number(schedule.total), count = Number(schedule.count);
    if (!draft.title.trim() || !Number.isFinite(total) || total <= 0 || !Number.isInteger(count) || count < 1 || count > 600) { setNotice(text(c('راجع اسم الجدول والإجمالي وعدد الأقساط (من 1 إلى 600).','Check the schedule name, total, and installment count (1–600).'))); return; }
    const regular = Math.floor((total / count) * 1000) / 1000;
    const last = Math.round((total - regular * (count - 1)) * 1000) / 1000;
    const base = new Date(draft.date + 'T12:00:00');
    const rows: RecordItem[] = Array.from({ length: count }, (_, i) => {
      const due = new Date(base.getTime());
      if (schedule.frequency === 'monthly' || schedule.frequency === 'quarterly') {
        const day = base.getDate();
        const months = schedule.frequency === 'monthly' ? i : i * 3;
        due.setDate(1); due.setMonth(base.getMonth() + months);
        const lastDay = new Date(due.getFullYear(), due.getMonth() + 1, 0).getDate();
        due.setDate(Math.min(day, lastDay));
      } else {
        const month = base.getMonth(); const day = base.getDate();
        due.setDate(1); due.setFullYear(base.getFullYear() + i); due.setMonth(month);
        const lastDay = new Date(due.getFullYear(), month + 1, 0).getDate();
        due.setDate(Math.min(day, lastDay));
      }
      return { id: (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + i)), title: draft.title.trim(), amount: String(i === count - 1 ? last : regular.toFixed(3)), currency: draft.currency, date: due.toISOString().slice(0, 10), status: 'upcoming', details: i === count - 1 ? text(c('القسط الأخير — تمت تسوية فرق التقريب.','Final installment — rounding remainder applied.')) : text(c('قسط دوري','Regular installment')), related: draft.related, scheduleId: 'schedule-' + Date.now() };
    });
    updateRecords([...rows, ...records]); setModal(false); setNotice(text(c('تم إنشاء الجدول محلياً. يمكنك تعديل أي قسط منفرداً.','Schedule created locally. You can edit any installment individually.')));
  };
  const remove = (record: RecordItem) => {
    if (!window.confirm(text(c('هل تريد حذف هذا السجل؟','Delete this record?')))) return;
    updateRecords(records.filter(r => r.id !== record.id));
  };
  const exportBackup = () => {
    const blob = new Blob([JSON.stringify({ app: 'Aamaly', version: 1, exportedAt: new Date().toISOString(), data: all }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'aamaly-backup-' + today() + '.json'; a.click(); URL.revokeObjectURL(url);
  };
  const importBackup = async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || !('data' in parsed) || !parsed.data || typeof parsed.data !== 'object') throw new Error('invalid');
      if (!window.confirm(text(c('سيتم استبدال البيانات المحلية الحالية بمحتوى النسخة الاحتياطية. هل تريد المتابعة؟','This will replace current local data with the backup. Continue?')))) return;
      setAll(parsed.data as Record<string, RecordItem[]>); setNotice(text(c('تمت استعادة النسخة الاحتياطية.','Backup restored.')));
    } catch { setNotice(text(c('ملف النسخة الاحتياطية غير صالح.','The backup file is invalid.'))); }
  };
  const count = records.length;
  const paid = records.filter(r => ['paid','received','done','completed'].includes(r.status)).length;
  if (section === 'settings') return <section className={'aw-workspace aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
    <header className="aw-hero"><div className="aw-icon"><Icon size={25}/></div><div className="aw-heading"><span className="aw-eyebrow">{text(cfg.eyebrow)}</span><h1>{text(cfg.title)}</h1><p>{text(cfg.description)}</p></div></header>
    {demoCount > 0 && <div className="aw-notice" role="note"><strong>{text(c('🧪 بيانات تجريبية','🧪 DEMO DATA'))}</strong><span> — {text(c('السجلات التجريبية مميزة ويمكن حذفها دون التأثير على بياناتك الحقيقية.','Demo records are marked and can be removed without affecting your real data.'))}</span><button type="button" className="aw-secondary" onClick={clearDemo}>{text(c('حذف بيانات هذا الموديول التجريبية','Remove this module’s demo data'))}</button></div>}
    {notice && <p className="aw-notice" role="status">{notice}</p>}<div className="aw-settings-grid"><article className="aw-panel"><h2>{text(c('النسخ الاحتياطي','Backup'))}</h2><p>{text(c('صدّر جميع سجلات الموديولات إلى ملف JSON. احتفظ به في مكان آمن.','Export all module records to a JSON file and keep it somewhere safe.'))}</p><button className="aw-primary" onClick={exportBackup}><Download size={17}/>{text(cfg.action)}</button></article><article className="aw-panel"><h2>{text(c('استعادة البيانات','Restore data'))}</h2><p>{text(c('استعد نسخة سابقة. ستُستبدل البيانات المحلية الحالية بعد تأكيدك.','Restore a previous backup. Current local data is replaced only after confirmation.'))}</p><label className="aw-secondary aw-file"><Upload size={17}/>{text(c('اختيار ملف JSON','Choose JSON file'))}<input type="file" accept="application/json,.json" onChange={e => void importBackup(e.target.files?.[0])}/></label></article></div>
    <p className="aw-privacy"><ShieldCheck size={17}/>{text(c('البيانات حالياً محلية على هذا المتصفح/الجهاز، ولا تتم مزامنتها تلقائياً بين الأجهزة. احفظ نسخة احتياطية بانتظام.','Data is currently stored locally in this browser/device and is not automatically synced across devices. Back up regularly.'))}</p>
  </section>;
  if (section === 'reports') return <section className={'aw-workspace aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
    <header className="aw-hero"><div className="aw-icon"><Icon size={25}/></div><div className="aw-heading"><span className="aw-eyebrow">{text(cfg.eyebrow)}</span><h1>{text(cfg.title)}</h1><p>{text(cfg.description)}</p></div></header>
    <div className="aw-metrics"><article><span>{text(c('عدد السجلات','Records'))}</span><strong>{count}</strong></article><article><span>{text(c('حالات مكتملة','Completed'))}</span><strong>{paid}</strong></article><article><span>{text(c('سجلات قادمة','Upcoming'))}</span><strong>{records.filter(r => r.date >= today() && !['paid','done','completed'].includes(r.status)).length}</strong></article></div>
    <div className="aw-panel"><h2>{text(c('ملخص السجلات حسب الموديول','Records by module'))}</h2><div className="aw-report-list">{(Object.keys(config) as Section[]).filter(k => !['reports','settings'].includes(k)).map(k => <div key={k}><span>{text(config[k].title)}</span><strong>{(all[k] ?? []).length}</strong></div>)}</div><p className="aw-footnote">{text(c('لا يتم جمع مبالغ بعملات مختلفة في إجمالي واحد. هذه نسخة أولية من التقارير وليست قوائم مالية معتمدة.','Amounts in different currencies are never combined. This is an initial activity summary, not certified financial statements.'))}</p></div>
  </section>;
  return <section className={'aw-workspace aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
    <header className="aw-hero"><div className="aw-icon"><Icon size={25}/></div><div className="aw-heading"><span className="aw-eyebrow">{text(cfg.eyebrow)}</span><h1>{text(cfg.title)}</h1><p>{text(cfg.description)}</p></div><button className="aw-primary aw-head-action" onClick={openCreate}><Plus size={17}/>{text(cfg.action)}</button></header>
    <div className="aw-metrics"><article><span>{text(c('إجمالي السجلات','Total records'))}</span><strong>{count}</strong></article><article><span>{text(c('المكتمل','Completed'))}</span><strong>{paid}</strong></article><article className="aw-total"><span>{text(c('القيم المسجلة حسب العملة','Recorded amounts by currency'))}</span><strong>{Object.keys(totals).length ? Object.entries(totals).map(([cur, amount]) => currencyFormat(String(amount), cur, language)).join(' · ') : '—'}</strong></article></div>
    <div className="aw-toolbar"><label className="aw-search"><Search size={17}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث في السجلات...','Search records...'))}/></label><span>{visible.length} / {count}</span></div>
    {notice && <p className="aw-notice" role="status">{notice}</p>}
    {visible.length ? <div className="aw-records">{visible.map(record => <article className="aw-record" key={record.id}><div className="aw-record-icon"><Receipt size={19}/></div><div className="aw-record-main"><div className="aw-record-title"><h3>{record.title}</h3><span className={'aw-status ' + record.status}>{text(cfg.status[Math.max(0, statusValues[section].indexOf(record.status))] ?? c(record.status, record.status))}</span>{record.isDemo && <span className="aw-demo-tag">{text(c('تجريبي','DEMO'))}</span>}</div><p>{[record.related, record.details].filter(Boolean).join(' · ') || text(c('بدون تفاصيل إضافية','No additional details'))}</p><div className="aw-record-meta"><span><CalendarDays size={13}/>{record.date || '—'}</span>{record.amount && <strong>{currencyFormat(record.amount, record.currency, language)}</strong>}</div></div><div className="aw-record-actions"><button aria-label={text(c('تعديل','Edit'))} onClick={() => openEdit(record)}><Pencil size={16}/></button><button aria-label={text(c('حذف','Delete'))} onClick={() => remove(record)}><Trash2 size={16}/></button></div></article>)}</div> : <div className="aw-empty"><div><Icon size={27}/></div><h2>{text(cfg.empty)}</h2><p>{text(c('يمكنك إضافة سجل جديد من الزر أعلى الصفحة.','Use the action button above to add a new record.'))}</p><button className="aw-primary" onClick={openCreate}><CirclePlus size={17}/>{text(cfg.action)}</button></div>}
    {section === 'installments' && count > 0 && <p className="aw-footnote">{text(c('كل قسط محفوظ كسجل مستقل. يمكنك تعديل قيمة أو تاريخ أو حالة أي قسط، بما في ذلك القسط الأخير.','Each installment is stored independently. You can edit the amount, date, or status of any payment, including the final one.'))}</p>}
    {modal && <div className="aw-backdrop" role="presentation" onMouseDown={e => { if(e.target === e.currentTarget) setModal(false); }}><form className="aw-modal" onSubmit={section === 'installments' && !editing ? createSchedule : save} dir={rtl ? 'rtl' : 'ltr'}><header><div><span className="aw-eyebrow">{text(cfg.item)}</span><h2>{text(editing ? c('تعديل السجل','Edit record') : cfg.action)}</h2></div><button type="button" onClick={() => setModal(false)} aria-label={text(c('إغلاق','Close'))}><X size={20}/></button></header>
      <label>{text(cfg.fields)}<input autoFocus required value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder={text(c('اكتب الاسم هنا','Enter a name'))}/></label>
      {section === 'installments' && !editing ? <><label>{text(c('إجمالي قيمة العقد','Total contract amount'))}<input required inputMode="decimal" type="number" min="0.001" step="0.001" value={schedule.total} onChange={e => setSchedule({ ...schedule, total: e.target.value })}/></label><label>{text(c('العملة','Currency'))}<select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x => <option key={x}>{x}</option>)}</select></label><div className="aw-form-grid"><label>{text(c('عدد الأقساط','Number of installments'))}<input required type="number" min="1" max="600" step="1" value={schedule.count} onChange={e => setSchedule({ ...schedule, count: e.target.value })}/></label><label>{text(c('دورية السداد','Frequency'))}<select value={schedule.frequency} onChange={e => setSchedule({ ...schedule, frequency: e.target.value })}><option value="monthly">{text(c('شهري','Monthly'))}</option><option value="quarterly">{text(c('ربع سنوي','Quarterly'))}</option><option value="yearly">{text(c('سنوي','Yearly'))}</option></select></label></div><p className="aw-footnote">{text(c('سيتم توزيع الإجمالي على الأقساط، مع وضع فرق التقريب في القسط الأخير.','The total is distributed across installments, with any rounding remainder applied to the final payment.'))}</p></> : <><div className="aw-form-grid"><label>{text(c('المبلغ','Amount'))}<input inputMode="decimal" type="number" min="0" step="0.001" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })}/></label><label>{text(c('العملة','Currency'))}<select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>{['KWD','EGP','USD','SAR','AED','EUR','GBP'].map(x => <option key={x}>{x}</option>)}</select></label></div></>}
      <div className="aw-form-grid"><label>{text(c('التاريخ / الاستحقاق','Date / due date'))}<input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })}/></label>{!(section === 'installments' && !editing) && <label>{text(c('الحالة','Status'))}<select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>{cfg.status.map((s,i) => <option key={i} value={statusValues[section][i] ?? 'active'}>{text(s)}</option>)}</select></label>}</div>
      <label>{text(c('مرتبط بـ (اختياري)','Related to (optional)'))}<input value={draft.related} onChange={e => setDraft({ ...draft, related: e.target.value })} placeholder={text(c('عقار، شخص، حساب...','Property, person, account...'))}/></label><label>{text(c('ملاحظات','Notes'))}<textarea rows={3} value={draft.details} onChange={e => setDraft({ ...draft, details: e.target.value })}/></label>
      {notice && <p className="aw-notice" role="alert">{notice}</p>}<footer><button type="button" className="aw-secondary" onClick={() => setModal(false)}>{text(c('إلغاء','Cancel'))}</button><button type="submit" className="aw-primary"><Check size={16}/>{text(c('حفظ','Save'))}</button></footer>
    </form></div>}
  </section>;
}
