import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Check, ChevronDown, CircleAlert, Clock3, FileText, House, LoaderCircle, Pencil, Plus, Trash2, Wallet, X } from 'lucide-react';
import { buildInstallments, type Installment, type InstallmentStatus } from '../domain/commitments';
import { formatMoney, parseMoney, type CurrencyCode } from '../domain/money';
import { deleteInstallmentSchedule, listInstallmentSchedules, saveInstallmentSchedule, type SavedInstallmentSchedule } from '../data/installmentRepository';
import './installments-workspace.css';

type Language = 'ar' | 'en';
type OwnerType = 'property' | 'commitment';
type Copy = { ar: string; en: string };
const copy = (ar: string, en: string): Copy => ({ ar, en });
const currencies: CurrencyCode[] = ['KWD', 'EGP', 'USD', 'EUR', 'SAR'];
const today = () => new Date().toISOString().slice(0, 10);
const textFor = (value: Copy, language: Language) => value[language];

const messages = {
  title: copy('جدول الأقساط', 'Installment schedules'),
  subtitle: copy('تابع كل قسط بقيمته وتاريخه وحالة سداده، مع ربط الجدول بالعقار أو الالتزام.', 'Track every payment by amount, due date, and status, linked to its property or commitment.'),
  create: copy('إنشاء جدول', 'Create schedule'),
  schedules: copy('الجداول المسجلة', 'Saved schedules'),
  empty: copy('لسه مفيش جداول أقساط', 'No installment schedules yet'),
  emptyHint: copy('أنشئ أول جدول، وسيتم حفظه على هذا الجهاز تلقائياً.', 'Create your first schedule. It will be saved locally on this device.'),
  total: copy('إجمالي قيمة الجداول', 'Total scheduled'),
  remaining: copy('المتبقي للسداد', 'Outstanding'),
  next: copy('أقرب استحقاق', 'Next due'),
  final: copy('آخر قسط', 'Final installment'),
  name: copy('اسم الجدول أو العقار', 'Schedule or property name'),
  owner: copy('نوع الارتباط', 'Linked to'),
  property: copy('عقار / وحدة', 'Property / unit'),
  commitment: copy('التزام آخر', 'Other commitment'),
  totalAmount: copy('إجمالي قيمة العقد', 'Contract total'),
  regularAmount: copy('قيمة القسط الدوري', 'Regular installment'),
  count: copy('عدد الأقساط', 'Number of installments'),
  firstDate: copy('تاريخ أول قسط', 'First due date'),
  frequency: copy('دورية السداد', 'Payment frequency'),
  monthly: copy('شهري', 'Monthly'),
  quarterly: copy('ربع سنوي', 'Quarterly'),
  yearly: copy('سنوي', 'Yearly'),
  currency: copy('العملة', 'Currency'),
  preview: copy('معاينة الجدول قبل الحفظ', 'Preview before saving'),
  save: copy('حفظ الجدول', 'Save schedule'),
  cancel: copy('إلغاء', 'Cancel'),
  dueDate: copy('تاريخ الاستحقاق', 'Due date'),
  amount: copy('قيمة القسط', 'Amount'),
  status: copy('الحالة', 'Status'),
  upcoming: copy('قادم', 'Upcoming'),
  paid: copy('مدفوع', 'Paid'),
  overdue: copy('متأخر', 'Overdue'),
  skipped: copy('مستبعد', 'Skipped'),
  markPaid: copy('تسجيل السداد', 'Mark paid'),
  edit: copy('تعديل القسط', 'Edit installment'),
  delete: copy('حذف الجدول', 'Delete schedule'),
  noDue: copy('لا يوجد استحقاق قادم', 'No upcoming due date'),
  finalNote: copy('القسط الأخير محسوب تلقائياً بالمتبقي، ويمكن تعديله منفرداً بعد الحفظ.', 'The final installment uses the remaining balance and can be edited independently after saving.'),
  loading: copy('جارٍ تحميل الجداول...', 'Loading schedules...'),
  storageError: copy('تعذر الوصول إلى قاعدة البيانات المحلية.', 'Could not access the local database.'),
  confirmDelete: copy('هل تريد حذف جدول الأقساط بالكامل؟', 'Delete this entire installment schedule?'),
  frequencyHint: copy('يمكنك تعديل تاريخ وقيمة أي قسط بعد إنشاء الجدول.', 'You can edit the amount and date of any installment after creation.'),
} as const;

function statusLabel(status: InstallmentStatus, language: Language): string {
  return textFor({
    upcoming: messages.upcoming,
    paid: messages.paid,
    overdue: messages.overdue,
    skipped: messages.skipped,
  }[status], language);
}

function getStatus(installment: Installment): InstallmentStatus {
  if (installment.status === 'paid' || installment.status === 'skipped') return installment.status;
  return installment.dueDate < today() ? 'overdue' : 'upcoming';
}

function currencyTotals(schedules: SavedInstallmentSchedule[], remainingOnly = false): Map<CurrencyCode, bigint> {
  const totals = new Map<CurrencyCode, bigint>();
  for (const schedule of schedules) {
    for (const installment of schedule.installments) {
      if (remainingOnly && getStatus(installment) === 'paid') continue;
      totals.set(installment.currency, (totals.get(installment.currency) ?? 0n) + installment.amountMinor);
    }
  }
  return totals;
}

export default function InstallmentsWorkspace({ language }: { language: Language }) {
  const rtl = language === 'ar';
  const [schedules, setSchedules] = useState<SavedInstallmentSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ scheduleId: string; installmentId: string } | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState('');
  const [form, setForm] = useState({
    title: '', ownerType: 'property' as OwnerType, ownerId: '',
    total: '', regular: '', count: '12', firstDueDate: today(),
    frequency: '1', currency: 'KWD' as CurrencyCode,
  });

  const load = async () => {
    setLoading(true);
    try {
      setSchedules(await listInstallmentSchedules());
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : textFor(messages.storageError, language));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const preview = useMemo(() => {
    if (!form.total || !form.regular || !form.count || !form.firstDueDate) return { rows: [] as Installment[], error: '' };
    try {
      return {
        rows: buildInstallments({
          totalMinor: parseMoney(form.total, form.currency),
          regularMinor: parseMoney(form.regular, form.currency),
          count: Number(form.count),
          firstDueDate: form.firstDueDate,
          frequencyMonths: Number(form.frequency),
          currency: form.currency,
          idPrefix: 'preview',
          ...(form.ownerType === 'property' && form.ownerId.trim() ? { propertyId: form.ownerId.trim() } : {}),
        }),
        error: '',
      };
    } catch (cause) {
      return { rows: [] as Installment[], error: cause instanceof Error ? cause.message : 'Invalid schedule.' };
    }
  }, [form]);

  const totalByCurrency = useMemo(() => currencyTotals(schedules), [schedules]);
  const remainingByCurrency = useMemo(() => currencyTotals(schedules, true), [schedules]);
  const upcoming = schedules.flatMap(schedule => schedule.installments.map(installment => ({ schedule, installment, status: getStatus(installment) })))
    .filter(row => row.status === 'upcoming' || row.status === 'overdue')
    .sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate));
  const nextDue = upcoming[0];

  const updateForm = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }));

  const createSchedule = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.title.trim() || !form.ownerId.trim() || preview.rows.length === 0 || preview.error) return;
    setSaving(true);
    try {
      const id = crypto.randomUUID();
      const rows = preview.rows.map(row => ({ ...row, id: row.id.replace('preview', id), canonicalId: row.canonicalId.replace('preview', id) }));
      await saveInstallmentSchedule({
        id, title: form.title.trim(), ownerType: form.ownerType, ownerId: form.ownerId.trim(),
        installments: rows, createdAt: new Date().toISOString(),
      });
      setForm({ title: '', ownerType: 'property', ownerId: '', total: '', regular: '', count: '12', firstDueDate: today(), frequency: '1', currency: 'KWD' });
      setShowForm(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : textFor(messages.storageError, language));
    } finally {
      setSaving(false);
    }
  };

  const updateInstallment = async (schedule: SavedInstallmentSchedule, installment: Installment, changes: Partial<Installment>) => {
    try {
      const updated = { ...schedule, installments: schedule.installments.map(row => row.id === installment.id ? { ...row, ...changes } : row) };
      await saveInstallmentSchedule(updated);
      setSchedules(current => current.map(row => row.id === schedule.id ? updated : row));
      setEditing(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : textFor(messages.storageError, language));
    }
  };

  const startEditing = (scheduleId: string, installment: Installment) => {
    setEditing({ scheduleId, installmentId: installment.id });
    setEditAmount(formatMoney(installment.amountMinor, installment.currency).split(' ')[0]);
    setEditDate(installment.dueDate);
  };

  const removeSchedule = async (id: string) => {
    if (!window.confirm(textFor(messages.confirmDelete, language))) return;
    try {
      await deleteInstallmentSchedule(id);
      setSchedules(current => current.filter(schedule => schedule.id !== id));
      if (expanded === id) setExpanded(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : textFor(messages.storageError, language));
    }
  };

  const renderMoney = (values: Map<CurrencyCode, bigint>) => [...values.entries()].map(([currency, amount]) =>
    <span className="iw-money" key={currency}>{formatMoney(amount, currency)}</span>);

  return <main className="iw-page" dir={rtl ? 'rtl' : 'ltr'}>
    <header className="iw-heading">
      <div><span className="iw-kicker">{rtl ? 'التزامات على مراحل' : 'PAYMENTS OVER TIME'}</span><h1>{textFor(messages.title, language)}</h1><p>{textFor(messages.subtitle, language)}</p></div>
      <button className="iw-primary" onClick={() => setShowForm(value => !value)}><Plus size={17}/>{textFor(messages.create, language)}</button>
    </header>

    <section className="iw-stats">
      <article><span>{textFor(messages.total, language)}</span><strong>{renderMoney(totalByCurrency).length ? renderMoney(totalByCurrency) : '—'}</strong></article>
      <article><span>{textFor(messages.remaining, language)}</span><strong>{renderMoney(remainingByCurrency).length ? renderMoney(remainingByCurrency) : '—'}</strong></article>
      <article><span>{textFor(messages.next, language)}</span><strong>{nextDue ? <>{nextDue.installment.dueDate}<small>{formatMoney(nextDue.installment.amountMinor, nextDue.installment.currency)}</small></> : '—'}</strong></article>
      <article><span>{textFor(messages.schedules, language)}</span><strong>{schedules.length.toLocaleString(language === 'ar' ? 'ar-KW' : 'en-US')}</strong></article>
    </section>

    {error && <div className="iw-error" role="alert"><CircleAlert size={17}/>{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={15}/></button></div>}

    {showForm && <form className="iw-form" onSubmit={createSchedule}>
      <div className="iw-form-heading"><div><span className="iw-kicker">{rtl ? 'جدول جديد' : 'NEW SCHEDULE'}</span><h2>{textFor(messages.create, language)}</h2></div><button type="button" className="iw-icon-button" onClick={() => setShowForm(false)} aria-label="Close"><X size={18}/></button></div>
      <div className="iw-fields">
        <label className="iw-wide">{textFor(messages.name, language)}<input required value={form.title} onChange={event => updateForm('title', event.target.value)} placeholder={rtl ? 'مثال: شقة القاهرة الجديدة' : 'e.g. New Cairo apartment'}/></label>
        <label>{textFor(messages.owner, language)}<select value={form.ownerType} onChange={event => updateForm('ownerType', event.target.value)}><option value="property">{textFor(messages.property, language)}</option><option value="commitment">{textFor(messages.commitment, language)}</option></select></label>
        <label>{form.ownerType === 'property' ? (rtl ? 'معرّف العقار / الوحدة' : 'Property / unit ID') : (rtl ? 'معرّف الالتزام' : 'Commitment ID')}<input required value={form.ownerId} onChange={event => updateForm('ownerId', event.target.value)} placeholder={rtl ? 'مثال: شقة-القاهرة-01' : 'e.g. apartment-01'}/></label>
        <label>{textFor(messages.totalAmount, language)}<input required inputMode="decimal" value={form.total} onChange={event => updateForm('total', event.target.value)} placeholder={form.currency === 'KWD' ? '1,000.000' : '100,000.00'}/></label>
        <label>{textFor(messages.regularAmount, language)}<input required inputMode="decimal" value={form.regular} onChange={event => updateForm('regular', event.target.value)} placeholder={form.currency === 'KWD' ? '100.000' : '10,000.00'}/></label>
        <label>{textFor(messages.count, language)}<input required type="number" min="1" max="360" step="1" value={form.count} onChange={event => updateForm('count', event.target.value)}/></label>
        <label>{textFor(messages.firstDate, language)}<input required type="date" value={form.firstDueDate} onChange={event => updateForm('firstDueDate', event.target.value)}/></label>
        <label>{textFor(messages.frequency, language)}<select value={form.frequency} onChange={event => updateForm('frequency', event.target.value)}><option value="1">{textFor(messages.monthly, language)}</option><option value="3">{textFor(messages.quarterly, language)}</option><option value="12">{textFor(messages.yearly, language)}</option></select></label>
        <label>{textFor(messages.currency, language)}<select value={form.currency} onChange={event => updateForm('currency', event.target.value)}>{currencies.map(currency => <option key={currency}>{currency}</option>)}</select></label>
      </div>
      <p className="iw-hint"><FileText size={15}/>{textFor(messages.frequencyHint, language)}</p>
      {preview.error && <div className="iw-error"><CircleAlert size={16}/>{preview.error}</div>}
      {preview.rows.length > 0 && <div className="iw-preview"><h3>{textFor(messages.preview, language)}</h3><div className="iw-table-wrap"><table><thead><tr><th>#</th><th>{textFor(messages.dueDate, language)}</th><th>{textFor(messages.amount, language)}</th><th>{textFor(messages.status, language)}</th></tr></thead><tbody>{preview.rows.map((row, index) => <tr key={row.id} className={index === preview.rows.length - 1 ? 'iw-final-row' : ''}><td>{index + 1}</td><td>{row.dueDate}</td><td>{formatMoney(row.amountMinor, row.currency)}{index === preview.rows.length - 1 && <small>{textFor(messages.final, language)}</small>}</td><td>{textFor(messages.upcoming, language)}</td></tr>)}</tbody></table></div></div>}
      <div className="iw-form-actions"><button type="button" className="iw-secondary" onClick={() => setShowForm(false)}>{textFor(messages.cancel, language)}</button><button type="submit" className="iw-primary" disabled={saving || preview.rows.length === 0 || Boolean(preview.error) || !form.title.trim() || !form.ownerId.trim()}>{saving ? <LoaderCircle size={16} className="iw-spin"/> : <Check size={16}/ >}{textFor(messages.save, language)}</button></div>
    </form>}

    <section className="iw-schedules">
      <div className="iw-section-title"><div><span className="iw-kicker">{rtl ? 'سجلاتك المحفوظة' : 'YOUR RECORDS'}</span><h2>{textFor(messages.schedules, language)}</h2></div><span>{schedules.length.toString().padStart(2, '0')}</span></div>
      {loading ? <div className="iw-empty"><LoaderCircle className="iw-spin" size={24}/>{textFor(messages.loading, language)}</div> : schedules.length === 0 ? <div className="iw-empty"><CalendarDays size={30}/><h3>{textFor(messages.empty, language)}</h3><p>{textFor(messages.emptyHint, language)}</p><button className="iw-primary" onClick={() => setShowForm(true)}><Plus size={16}/>{textFor(messages.create, language)}</button></div> : <div className="iw-list">
        {schedules.map(schedule => {
          const isOpen = expanded === schedule.id;
          const paid = schedule.installments.filter(row => getStatus(row) === 'paid').length;
          const scheduleTotal = schedule.installments.reduce((sum, row) => sum + row.amountMinor, 0n);
          const scheduleRemaining = schedule.installments.filter(row => getStatus(row) !== 'paid').reduce((sum, row) => sum + row.amountMinor, 0n);
          return <article className="iw-schedule" key={schedule.id}>
            <button className="iw-schedule-head" onClick={() => setExpanded(isOpen ? null : schedule.id)} aria-expanded={isOpen}>
              <span className="iw-schedule-icon">{schedule.ownerType === 'property' ? <House size={19}/> : <Wallet size={19}/>}</span>
              <span className="iw-schedule-main"><strong>{schedule.title}</strong><small>{schedule.ownerId} · {schedule.ownerType === 'property' ? textFor(messages.property, language) : textFor(messages.commitment, language)}</small><span className="iw-progress"><i style={{ width: `${schedule.installments.length ? paid / schedule.installments.length * 100 : 0}%` }}/></span></span>
              <span className="iw-schedule-amounts"><strong>{formatMoney(scheduleTotal, schedule.installments[0].currency)}</strong><small>{rtl ? 'المتبقي' : 'Remaining'}: {formatMoney(scheduleRemaining, schedule.installments[0].currency)}</small><small>{paid}/{schedule.installments.length} {rtl ? 'مدفوع' : 'paid'}</small></span>
              <ChevronDown className={isOpen ? 'iw-rotated' : ''} size={18}/>
            </button>
            {isOpen && <div className="iw-detail">
              <div className="iw-detail-top"><span>{textFor(messages.finalNote, language)}</span><button className="iw-delete" onClick={() => void removeSchedule(schedule.id)}><Trash2 size={15}/>{textFor(messages.delete, language)}</button></div>
              <div className="iw-table-wrap"><table><thead><tr><th>#</th><th>{textFor(messages.dueDate, language)}</th><th>{textFor(messages.amount, language)}</th><th>{textFor(messages.status, language)}</th><th/></tr></thead><tbody>{schedule.installments.map((row, index) => {
                const status = getStatus(row);
                const isEditing = editing?.scheduleId === schedule.id && editing.installmentId === row.id;
                return <tr key={row.id} className={index === schedule.installments.length - 1 ? 'iw-final-row' : ''}>
                  <td>{index + 1}{index === schedule.installments.length - 1 && <small>{textFor(messages.final, language)}</small>}</td>
                  <td>{isEditing ? <input type="date" value={editDate} onChange={event => setEditDate(event.target.value)}/> : row.dueDate}</td>
                  <td>{isEditing ? <input className="iw-edit-amount" inputMode="decimal" value={editAmount} onChange={event => setEditAmount(event.target.value)}/> : formatMoney(row.amountMinor, row.currency)}</td>
                  <td><span className={`iw-status iw-status-${status}`}>{statusLabel(status, language)}</span></td>
                  <td className="iw-row-actions">{isEditing ? <><button aria-label="Save" onClick={() => { try { const amountMinor = parseMoney(editAmount, row.currency); if (amountMinor <= 0n || !editDate) throw new Error('Amount and date must be positive.'); void updateInstallment(schedule, row, { amountMinor, dueDate: editDate }); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid amount.'); } }}><Check size={15}/></button><button aria-label="Cancel" onClick={() => setEditing(null)}><X size={15}/></button></> : <><button aria-label="Edit installment" onClick={() => startEditing(schedule.id, row)}><Pencil size={15}/></button>{status !== 'paid' && <button aria-label="Mark paid" onClick={() => void updateInstallment(schedule, row, { status: 'paid', paidDate: today() })}><Check size={15}/></button>}</>}</td>
                </tr>;
              })}</tbody></table></div>
            </div>}
          </article>;
        })}
      </div>}
    </section>
    <aside className="iw-principle"><Clock3 size={18}/><span>{rtl ? 'مهم: كل قسط له قيمة وتاريخ مستقلان. الأقساط المرتبطة بالعقارات والالتزامات تحتفظ بمعرّف مرجعي لمنع التكرار مستقبلاً.' : 'Each installment keeps its own amount and date. Property and commitment schedules retain a canonical reference to prevent future duplication.'}</span></aside>
  </main>;
}
