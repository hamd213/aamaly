import {
  CalendarClock,
  CalendarDays,
  Car,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Home,
  Pencil,
  Plus,
  Repeat,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import { computeCommitmentSummaryTotals } from '../../../domain/payment-sync';
import { c, statusValues } from '../constants';
import { currencyFormat, today } from '../utils';
import type { WorkspaceController } from '../hooks/useWorkspaceController';
import './payment-progress.css';

export function CommitmentsHeader({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    text,
    cfg,
    commitmentGroups,
    commitmentFilter,
    setCommitmentFilter,
    commitmentSearchOpen,
    setCommitmentSearchOpen,
    query,
    setQuery,
    openCreate,
  } = ctrl;

  const currentMonth = today().slice(0, 7);
  const allOccurrences = commitmentGroups.flatMap(g => g.occurrences);
  const summaryTotals = computeCommitmentSummaryTotals(
    allOccurrences.map(item => ({
      currency: item.record.currency || 'KWD',
      amount: parseFlexibleNumber(item.amount || 0),
      remainingAmount: typeof item.remainingAmount === 'number' ? item.remainingAmount : parseFlexibleNumber(item.amount || 0),
      status: item.status,
      month: (item.date || '').slice(0, 7),
    })),
    currentMonth
  );
  const thisMonthByCurrency = summaryTotals.thisMonthByCurrency;
  const futureUnpaidByCurrency = summaryTotals.futureUnpaidByCurrency;
  const fallbackUnpaidByCurrency = Object.keys(futureUnpaidByCurrency).length
    ? futureUnpaidByCurrency
    : summaryTotals.totalUnpaidByCurrency;
  const fmtBannerTotal = (map: Record<string, number>) => {
    const entries = Object.entries(map).filter(([, val]) => val > 0.0001);
    if (!entries.length) return '0 KWD';
    return entries
      .map(([cur, val]) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 2 : 0 }).format(val)} ${cur}`)
      .join(' · ');
  };

  return (
    <>
      <div className="cm-summary-banner" role="region" aria-label={text(c('ملخص الالتزامات', 'Obligations summary'))}>
        <div className="cm-summary-col">
          <span className="cm-summary-label">{text(c('إجمالي التزامات قادمة:', 'Upcoming obligations:'))}</span>
          <strong className="cm-summary-value">{fmtBannerTotal(fallbackUnpaidByCurrency)}</strong>
        </div>
        <div className="cm-summary-divider" aria-hidden="true">
          <span />
        </div>
        <div className="cm-summary-col">
          <span className="cm-summary-label">{text(c('إجمالي التزامات هذا الشهر:', 'This month obligations:'))}</span>
          <strong className="cm-summary-value">{fmtBannerTotal(thisMonthByCurrency)}</strong>
        </div>
      </div>
      <div className="cm-controls-row">
        <div className="cm-filter-pills" role="tablist" aria-label={text(c('تصفية الالتزامات', 'Filter commitments'))}>
          <button
            type="button"
            role="tab"
            aria-selected={commitmentFilter === 'all'}
            className={'cm-filter-btn' + (commitmentFilter === 'all' ? ' is-active' : '')}
            onClick={() => setCommitmentFilter('all')}
          >
            {text(c('الكل', 'All'))}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={commitmentFilter === 'property'}
            className={'cm-filter-btn' + (commitmentFilter === 'property' ? ' is-active' : '')}
            onClick={() => setCommitmentFilter('property')}
          >
            {text(c('عقاري', 'Property'))}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={commitmentFilter === 'other'}
            className={'cm-filter-btn' + (commitmentFilter === 'other' ? ' is-active' : '')}
            onClick={() => setCommitmentFilter('other')}
          >
            {text(c('أخرى', 'Other'))}
          </button>
        </div>
        <div className="cm-controls-actions">
          <button
            type="button"
            className={'cm-search-toggle' + (commitmentSearchOpen || query ? ' is-active' : '')}
            aria-label={text(c('بحث', 'Search'))}
            onClick={() => {
              setCommitmentSearchOpen(prev => {
                if (prev) setQuery('');
                return !prev;
              });
            }}
          >
            <Search size={16} />
          </button>
          <button type="button" className="cm-add-btn" onClick={openCreate}>
            <Plus size={16} />
            <span>{text(cfg.action)}</span>
          </button>
        </div>
      </div>
      {(commitmentSearchOpen || query) && (
        <div className="aw-toolbar cm-search-bar">
          <label className="aw-search">
            <Search size={16} />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={text(c('ابحث في الالتزامات...', 'Search commitments...'))}
            />
          </label>
          {query && (
            <button type="button" className="cm-search-clear" onClick={() => setQuery('')} aria-label={text(c('مسح البحث', 'Clear search'))}>
              <X size={14} />
            </button>
          )}
        </div>
      )}
    </>
  );
}

export function CommitmentsBody({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    language,
    rtl,
    text,
    cfg,
    all,
    commitmentGroups,
    commitmentFilter,
    selectedCommitmentKey,
    setSelectedCommitmentKey,
    openCreate,
    openEdit,
    requestCommitmentDelete,
  } = ctrl;

  const Icon = cfg.icon;
  const isCarGroup = (group: (typeof commitmentGroups)[number]) => {
    const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
    return /سيار|عربي|مركب|مواصلات|car|vehicle|auto/.test(hay);
  };
  const isHousingExpenseGroup = (group: (typeof commitmentGroups)[number]) => {
    const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
    return !group.records.some(r => r.scheduleType === 'property') && /مصاريف السكن|إيجار|ايجار|سكن|مرافق|housing|rent/.test(hay);
  };
  const isPropertyGroup = (group: (typeof commitmentGroups)[number]) => {
    if (isCarGroup(group) || isHousingExpenseGroup(group)) return false;
    const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
    return (
      group.records.some(r => r.scheduleType === 'property') ||
      /عقار|شقة|شقه|فيلا|وديعة صيانة|مقدم|property|apartment|villa/.test(hay)
    );
  };
  const isScheduleGroup = (group: (typeof commitmentGroups)[number]) => {
    const hay = `${group.category} ${group.title}`.toLocaleLowerCase();
    return (
      group.records.some(r => r.sourceInstallmentId || r.scheduleType === 'association') ||
      /جمعي|قسط|أقساط|installment|association/.test(hay)
    );
  };
  const formatShortDate = (iso?: string) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  };
  const filteredCommitmentGroups = commitmentGroups.filter(group => {
    if (commitmentFilter === 'property') return isPropertyGroup(group);
    if (commitmentFilter === 'other') return !isPropertyGroup(group);
    return true;
  });

  if (!filteredCommitmentGroups.length) {
    return (
      <div className="aw-empty">
        <div>
          <Icon size={27} />
        </div>
        <h2>{commitmentGroups.length ? text(c('لا توجد التزامات في هذا التصنيف', 'No commitments in this filter')) : text(cfg.empty)}</h2>
        <p>
          {commitmentGroups.length
            ? text(c('جرّب اختيار "الكل" أو أضف التزاماً جديداً.', 'Try switching to "All" or add a new commitment.'))
            : text(c('أضف أول التزام لمتابعة مواعيده وتكراراته.', 'Add your first commitment to track its due dates and recurrences.'))}
        </p>
        <button className="aw-primary" onClick={openCreate}>
          <CirclePlus size={17} />
          {text(cfg.action)}
        </button>
      </div>
    );
  }

  return (
    <div className="cm-list">
      {filteredCommitmentGroups.map((group, idx) => {
        const isOpen = selectedCommitmentKey === group.key;
        const primaryRecord = group.records[0];
        const isInstallmentBacked = group.records.some(r => Boolean(r.sourceInstallmentId));
        const hasRecurrence =
          group.occurrences.length > 1 || group.records.some(r => r.recurrence === 'monthly' || r.recurrence === 'yearly');
        const recurrenceLabel =
          primaryRecord?.recurrence === 'yearly'
            ? text(c('يتكرر سنوياً', 'Repeats yearly'))
            : primaryRecord?.recurrence === 'monthly'
              ? text(c('يتكرر شهرياً', 'Repeats monthly'))
              : group.occurrences.length > 1
                ? `${group.occurrences.length} ${text(c('دفعات / أقساط', 'payments'))}`
                : text(c('مرة واحدة', 'One time'));
        const priorityLabel = !isInstallmentBacked
          ? primaryRecord?.priority === 'essential'
            ? text(c('أساسي', 'Essential'))
            : primaryRecord?.priority === 'important'
              ? text(c('مهم', 'Important'))
              : primaryRecord?.priority === 'flexible'
                ? text(c('مرن', 'Flexible'))
                : ''
          : '';
        const isPrimarySalary = primaryRecord
          ? (all.salary ?? []).some(row => row.id === primaryRecord.id && row.plannerType === 'commitment')
          : false;
        const isPrimaryEditable = Boolean(
          primaryRecord && !isPrimarySalary && !primaryRecord.sourceInstallmentId && primaryRecord.kind !== 'expense'
        );
        const normTitle = group.title.trim().toLocaleLowerCase();
        const uniqueRelated = [
          ...new Set(
            group.records
              .map(r => (r.related || '').trim())
              .filter(val => val && !normTitle.includes(val.toLocaleLowerCase()))
          ),
        ].join(' · ');
        const uniqueDetails = [
          ...new Set(
            group.records
              .flatMap(r => (r.details || '').split('·').map(part => part.trim()))
              .filter(part => {
                if (!part) return false;
                const low = part.toLocaleLowerCase();
                if (low === 'من جدول الأقساط' || low === 'from installment schedule') return false;
                if (low === normTitle || normTitle.includes(low)) return false;
                if (uniqueRelated && uniqueRelated.toLocaleLowerCase().includes(low)) return false;
                return true;
              })
          ),
        ].join(' · ');
        const nextOccurrence = group.occurrences.find(item => item.status !== 'paid') || group.occurrences[0];
        const nextDateText = formatShortDate(nextOccurrence?.date || primaryRecord?.date);
        const totalRemaining = group.occurrences
          .filter(item => item.status !== 'paid')
          .reduce((sum, item) => sum + parseFlexibleNumber(item.amount || 0), 0);
        const singleAmount = parseFlexibleNumber(nextOccurrence?.amount || primaryRecord?.amount || 0);
        const cardPaidAmount = typeof nextOccurrence?.paidAmount === 'number'
          ? Math.max(0, Math.min(singleAmount, nextOccurrence.paidAmount))
          : nextOccurrence?.status === 'paid' ? singleAmount : 0;
        const cardRemainingAmount = typeof nextOccurrence?.remainingAmount === 'number'
          ? Math.max(0, nextOccurrence.remainingAmount)
          : Math.max(0, singleAmount - cardPaidAmount);
        const cardProgress = singleAmount > 0 ? Math.min(100, Math.max(0, (cardPaidAmount / singleAmount) * 100)) : 0;
        const subMeta =
          group.occurrences.length > 1
            ? `${group.occurrences.length} ${text(c('تكرار', 'recurrences'))} · ${nextDateText}`
            : `${nextDateText} · ${currencyFormat(primaryRecord?.amount || '0', group.currency, language)}`;
        const propMatch = isPropertyGroup(group);
        const housingMatch = isHousingExpenseGroup(group);
        const carMatch = isCarGroup(group);
        const schedMatch = isScheduleGroup(group);
        const iconToneClass = carMatch
          ? idx % 2 === 0
            ? 'is-car-blue'
            : 'is-car-red'
          : propMatch || housingMatch
            ? 'is-home'
            : 'is-calendar';
        return (
          <article className={'cm-card' + (isOpen ? ' is-open' : '')} key={group.key}>
            <span className="cm-card-edge" aria-hidden="true" />
            <div
              className="cm-card-head"
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              onClick={() => setSelectedCommitmentKey(current => (current === group.key ? null : group.key))}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedCommitmentKey(current => (current === group.key ? null : group.key));
                }
              }}
            >
              <span className="cm-card-chevron" aria-hidden="true">
                {isOpen ? <ChevronDown size={17} /> : rtl ? <ChevronLeft size={17} /> : <ChevronRight size={17} />}
              </span>
              <div className="cm-card-main">
                <h3>{group.title}</h3>
                <p className="cm-card-sub">{subMeta}</p>
                <div className="aw-payment-progress aw-payment-progress--card" aria-label={text(c('تفاصيل السداد', 'Payment details'))}>
                  <div className="aw-payment-progress-values">
                    <span className="is-paid">{text(c('المدفوع', 'Paid'))}: <strong>{currencyFormat(String(cardPaidAmount), group.currency, language)}</strong></span>
                    <span className="is-remaining">{text(c('المتبقي', 'Remaining'))}: <strong>{currencyFormat(String(cardRemainingAmount), group.currency, language)}</strong></span>
                  </div>
                  <div className="aw-payment-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(cardProgress)}>
                    <span style={{ width: `${cardProgress}%` }} />
                  </div>
                </div>
              </div>
              <span className="cm-cat-tag">{group.category}</span>
              <span className={'cm-card-icon ' + iconToneClass} aria-hidden="true">
                {carMatch ? (
                  <Car size={18} />
                ) : propMatch || housingMatch ? (
                  <Home size={18} />
                ) : schedMatch ? (
                  <CalendarDays size={18} />
                ) : (
                  <CalendarClock size={18} />
                )}
              </span>
            </div>
            {isOpen && (
              <div className="cm-card-body">
                <div className="aw-report-list aw-commitment-detail-list">
                  <div>
                    <span>{text(group.occurrences.length > 1 ? c('قيمة القسط / الدفعة', 'Installment / cycle amount') : c('القيمة', 'Amount'))}</span>
                    <strong>{currencyFormat(String(singleAmount), group.currency, language)}</strong>
                  </div>
                  {group.occurrences.length > 1 && totalRemaining > 0 && (
                    <div>
                      <span>{text(c('إجمالي المتبقي', 'Remaining total'))}</span>
                      <strong>{currencyFormat(String(totalRemaining), group.currency, language)}</strong>
                    </div>
                  )}
                  <div>
                    <span>{text(c('التكرار', 'Recurrence'))}</span>
                    <strong>
                      {recurrenceLabel}
                      {primaryRecord?.recurrence && primaryRecord.recurrence !== 'once' && primaryRecord.dueDay
                        ? ` · ${text(c('يوم', 'Day'))} ${primaryRecord.dueDay}`
                        : ''}
                    </strong>
                  </div>
                  <div>
                    <span>{text(c('الاستحقاق القادم', 'Next due date'))}</span>
                    <strong>{nextDateText}</strong>
                  </div>
                  {primaryRecord?.endDate && (
                    <div>
                      <span>{text(c('ينتهي التكرار في', 'Repeats until'))}</span>
                      <strong>{formatShortDate(primaryRecord.endDate)}</strong>
                    </div>
                  )}
                  {priorityLabel && (
                    <div>
                      <span>{text(c('الأولوية', 'Priority'))}</span>
                      <strong>{priorityLabel}</strong>
                    </div>
                  )}
                  {uniqueRelated && (
                    <div>
                      <span>{text(c('مرتبط بـ', 'Related to'))}</span>
                      <strong>{uniqueRelated}</strong>
                    </div>
                  )}
                  {uniqueDetails && (
                    <div>
                      <span>{text(c('ملاحظات', 'Notes'))}</span>
                      <strong>{uniqueDetails}</strong>
                    </div>
                  )}
                </div>
                {hasRecurrence && (
                  <div className="aw-commitment-sub">
                    <div className="aw-commitment-sub-head">
                      <h4>
                        <Repeat size={13} />
                        <span>{text(c('التكرارات ومواعيد الاستحقاق', 'Recurrences & due dates'))}</span>
                      </h4>
                      <span className="aw-status">{group.occurrences.length}</span>
                    </div>
                    <div className="aw-report-list aw-commitment-occ-list">
                      {group.occurrences.map((item, occIdx) => {
                        const occLabel = item.record.sourceInstallmentId
                          ? item.record.title.trim().toLocaleLowerCase() !== normTitle
                            ? item.record.title
                            : `${text(c('قسط', 'Payment'))} #${occIdx + 1}`
                          : item.record.recurrence === 'yearly'
                            ? text(c('تكرار سنوي', 'Yearly'))
                            : item.record.recurrence === 'monthly'
                              ? text(c('تكرار شهري', 'Monthly'))
                              : `${text(c('دفعة', 'Due'))} #${occIdx + 1}`;
                        const occurrenceAmount = parseFlexibleNumber(item.amount || 0);
                        const occurrencePaid = typeof item.paidAmount === 'number'
                          ? Math.max(0, Math.min(occurrenceAmount, item.paidAmount))
                          : item.status === 'paid' ? occurrenceAmount : 0;
                        const occurrenceRemaining = typeof item.remainingAmount === 'number'
                          ? Math.max(0, item.remainingAmount)
                          : Math.max(0, occurrenceAmount - occurrencePaid);
                        const occurrenceProgress = occurrenceAmount > 0
                          ? Math.min(100, Math.max(0, (occurrencePaid / occurrenceAmount) * 100))
                          : 0;
                        return (
                          <div key={item.id}>
                            <span>
                              <strong>{formatShortDate(item.date)}</strong>
                              <small>{occLabel}</small>
                              <div className="aw-payment-progress" aria-label={text(c('تفاصيل السداد', 'Payment details'))}>
                                <div className="aw-payment-progress-values">
                                  <span className="is-paid">{text(c('المدفوع', 'Paid'))}: <strong>{currencyFormat(String(occurrencePaid), item.record.currency, language)}</strong></span>
                                  <span className="is-remaining">{text(c('المتبقي', 'Remaining'))}: <strong>{currencyFormat(String(occurrenceRemaining), item.record.currency, language)}</strong></span>
                                </div>
                                <div className="aw-payment-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(occurrenceProgress)}>
                                  <span style={{ width: `${occurrenceProgress}%` }} />
                                </div>
                              </div>
                            </span>
                            <div className="aw-commitment-occ-right">
                              <span className={'aw-status ' + (item.status === 'partial' ? 'paid' : item.status)}>
                                {text(
                                  c(
                                    item.status === 'paid' || item.status === 'partial'
                                      ? 'مدفوع'
                                      : item.status === 'overdue'
                                        ? 'متأخر'
                                        : 'مستحق',
                                    item.status === 'paid' || item.status === 'partial'
                                      ? 'Paid'
                                      : item.status === 'overdue'
                                        ? 'Overdue'
                                        : 'Due'
                                  )
                                )}
                              </span>
                              <strong>{currencyFormat(item.amount, item.record.currency, language)}</strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="aw-commitment-actions">
                  {isPrimaryEditable && primaryRecord && (
                    <button type="button" className="aw-commitment-btn" onClick={() => openEdit(primaryRecord)}>
                      <Pencil size={14} />
                      <span>{text(c('تعديل الالتزام', 'Edit commitment'))}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="aw-commitment-btn is-danger"
                    onClick={() => requestCommitmentDelete(group.title, group.records, group.key)}
                  >
                    <Trash2 size={14} />
                    <span>{text(c('حذف الالتزام', 'Delete commitment'))}</span>
                  </button>
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

export function CommitmentsModal({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    rtl,
    text,
    cfg,
    modal,
    setModal,
    closeModal,
    editing,
    draft,
    setDraft,
    save,
    commitmentCategories,
    commitmentFormExtraOpen,
    setCommitmentFormExtraOpen,
    notice,
  } = ctrl;

  if (!modal) return null;

  const catEmoji: Record<string, string> = {
    سكن: '🏠',
    'قسط سيارة': '🚗',
    'قسط عقار': '🏢',
    'قسط عقاري': '🏢',
    جمعية: '🤝',
    'تحويل لمصر': '🌍',
    مرافق: '💡',
    تعليم: '📚',
    أسرة: '👨‍👩‍👧',
    غذاء: '🛒',
    مواصلات: '🚌',
    تأمين: '🛡️',
    ادخار: '💰',
    أخرى: '📌',
  };

  return (
    <div
      className="aw-backdrop cm-modal-backdrop"
      role="presentation"
      onMouseDown={e => {
        if (e.target === e.currentTarget) setModal(false);
      }}
    >
      <form className="cm-modal" onSubmit={save} dir={rtl ? 'rtl' : 'ltr'}>
        <header className="cm-modal-head">
          <div className="cm-modal-title-group">
            <h2>{text(editing ? c('تعديل مصروف أو التزام', 'Edit expense or commitment') : c('إضافة مصروف أو التزام', 'Add expense or commitment'))}</h2>
            <span>AAMALY - YOUR LIFE IN BALANCE</span>
          </div>
          <button type="button" className="cm-modal-close" onClick={() => setModal(false)} aria-label={text(c('إغلاق', 'Close'))}>
            <X size={18} />
          </button>
        </header>

        <label className="cm-field-title-box">
          <span>{text(c('اسم المصروف أو الالتزام', 'Expense or commitment name'))}</span>
          <input
            autoFocus
            required
            value={draft.title}
            onChange={e => setDraft({ ...draft, title: e.target.value })}
            placeholder={text(c('اكتب هنا...', 'write here'))}
          />
        </label>

        <div className="cm-form-row">
          <label className="cm-field">
            <span>{text(c('العملة', 'Currency'))}</span>
            <div className="cm-control">
              <select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>
                {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </div>
          </label>
          <label className="cm-field">
            <span>{text(c('المبلغ', 'Amount'))}</span>
            <div className="cm-control">
              <input
                inputMode="decimal"
                type="number"
                min="0"
                step="0.001"
                value={draft.amount}
                onChange={e => setDraft({ ...draft, amount: e.target.value })}
                placeholder={draft.currency || '0'}
              />
            </div>
          </label>
        </div>

        <div className="cm-form-row">
          <label className="cm-field">
            <span>{text(c('التاريخ / الاستحقاق', 'Date / due date'))}</span>
            <div className="cm-control cm-control-date">
              <input
                type="date"
                value={draft.date}
                onChange={e => setDraft({ ...draft, date: e.target.value, startDate: e.target.value, dueDay: Number(e.target.value.slice(-2)) || 1 })}
              />
            </div>
          </label>
          <label className="cm-field">
            <span>{text(c('الحالة', 'Status'))}</span>
            <div className="cm-control">
              <select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>
                {cfg.status.map((s, i) => (
                  <option key={i} value={statusValues.commitments[i] ?? 'due'}>
                    {text(s)}
                  </option>
                ))}
              </select>
            </div>
          </label>
        </div>

        <div className="cm-form-row">
          <label className="cm-field">
            <span>{text(c('التصنيف', 'Category'))}</span>
            <div className="cm-control">
              <select
                value={draft.category || draft.plannerCategory || 'سكن'}
                onChange={e => setDraft({ ...draft, category: e.target.value, plannerCategory: e.target.value })}
              >
                {commitmentCategories.map(item => (
                  <option key={item} value={item}>
                    {(catEmoji[item] ? `${catEmoji[item]} ` : '') + text(c(item, item))}
                  </option>
                ))}
              </select>
            </div>
          </label>
          <label className="cm-field">
            <span>{text(c('تكرار الالتزام', 'Recurrence'))}</span>
            <div className="cm-control">
              <select
                value={draft.recurrence || 'monthly'}
                onChange={e =>
                  setDraft({
                    ...draft,
                    recurrence: e.target.value as 'once' | 'monthly' | 'yearly',
                    endDate: e.target.value === 'once' ? '' : draft.endDate || '',
                  })
                }
              >
                <option value="monthly">{text(c('شهرياً', 'Monthly'))}</option>
                <option value="once">{text(c('مرة واحدة', 'One time'))}</option>
                <option value="yearly">{text(c('سنوياً', 'Yearly'))}</option>
              </select>
            </div>
          </label>
        </div>

        <div className="cm-form-row">
          <label className="cm-field">
            <span>{text(c('الأولوية', 'Priority'))}</span>
            <div className="cm-control cm-control-icon">
              <Star size={14} className="cm-field-star" />
              <select
                value={draft.priority || 'essential'}
                onChange={e => setDraft({ ...draft, priority: e.target.value as 'essential' | 'important' | 'flexible' })}
              >
                <option value="essential">{text(c('أساسي', 'Essential'))}</option>
                <option value="important">{text(c('مهم', 'Important'))}</option>
                <option value="flexible">{text(c('مرن', 'Flexible'))}</option>
              </select>
            </div>
          </label>
          <label className="cm-field">
            <span>{text(c('يوم الاستحقاق من الشهر', 'Due day of month'))}</span>
            <div className={'cm-control' + (draft.recurrence === 'once' ? ' is-disabled' : '')}>
              <input
                type="number"
                min="1"
                max="31"
                value={draft.dueDay ?? (Number((draft.date || '').slice(-2)) || 1)}
                onChange={e => setDraft({ ...draft, dueDay: Number(e.target.value) })}
                disabled={draft.recurrence === 'once'}
              />
            </div>
          </label>
        </div>

        {draft.recurrence !== 'once' && (
          <label className="cm-field cm-field-full">
            <span>{text(c('فترة التكرار', 'Recurrence period'))}</span>
            <div className="cm-control cm-control-enddate">
              <input
                type="date"
                min={draft.date}
                value={draft.endDate || ''}
                onChange={e => setDraft({ ...draft, endDate: e.target.value })}
                aria-label={text(c('ينتهي التكرار في', 'Repeat until'))}
              />
              {!draft.endDate && (
                <span className="cm-enddate-hint">{text(c('ينتهي التكرار في (اتركه فارغاً لو مستمر)', 'Ends on (leave empty if ongoing)'))}</span>
              )}
            </div>
          </label>
        )}

        <button type="button" className="cm-extra-toggle" onClick={() => setCommitmentFormExtraOpen(prev => !prev)}>
          {commitmentFormExtraOpen ? <ChevronDown size={14} /> : <Plus size={14} />}
          <span>
            {text(
              c(
                commitmentFormExtraOpen ? 'إخفاء الملاحظات' : 'إضافة ملاحظة أو جهة مرتبطة (اختياري)',
                commitmentFormExtraOpen ? 'Hide notes' : 'Add note or related entity (optional)'
              )
            )}
          </span>
        </button>

        {commitmentFormExtraOpen && (
          <div className="cm-form-row">
            <label className="cm-field">
              <span>{text(c('مرتبط بـ', 'Related to'))}</span>
              <div className="cm-control">
                <input
                  value={draft.related}
                  onChange={e => setDraft({ ...draft, related: e.target.value })}
                  placeholder={text(c('اختياري', 'Optional'))}
                />
              </div>
            </label>
            <label className="cm-field">
              <span>{text(c('ملاحظات', 'Notes'))}</span>
              <div className="cm-control">
                <input
                  value={draft.details}
                  onChange={e => setDraft({ ...draft, details: e.target.value })}
                  placeholder={text(c('اختياري', 'Optional'))}
                />
              </div>
            </label>
          </div>
        )}

        {notice && (
          <p className="aw-notice cm-modal-notice" role="alert">
            {notice}
          </p>
        )}

        <footer className="cm-modal-actions">
          <button type="button" className="cm-btn-cancel" onClick={closeModal}>
            {text(c('إلغاء', 'Cancel'))}
          </button>
          <button type="submit" className="cm-btn-save">
            <Check size={17} strokeWidth={2.6} />
            <span>{text(c('حفظ', 'Save'))}</span>
          </button>
        </footer>
      </form>
    </div>
  );
}
