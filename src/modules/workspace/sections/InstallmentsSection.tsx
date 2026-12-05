import { Building2, CalendarDays, Car, Home, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { computeInstallmentOwnerAmounts, type FinanceRecord } from '../../../domain/finance-selectors';
import { c } from '../constants';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function InstallmentsHeader({ ctrl }: { ctrl: WorkspaceController }) {
  const { text, count, paid, totals, installmentsFilter, setInstallmentsFilter, openCreate } = ctrl;

  const completionPct = count > 0 ? Math.round((paid / count) * 100) : 0;
  const ringRadius = 31;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - completionPct / 100);
  const currencyFlag = (cur: string) =>
    cur === 'EGP'
      ? '🇪🇬'
      : cur === 'KWD'
        ? '🇰🇼'
        : cur === 'SAR'
          ? '🇸🇦'
          : cur === 'AED'
            ? '🇦🇪'
            : cur === 'USD'
              ? '🇺🇸'
              : cur === 'EUR'
                ? '🇪🇺'
                : cur === 'GBP'
                  ? '🇬🇧'
                  : '💱';
  const currencyEntries = Object.entries(totals).filter(([, amount]) => amount > 0.0001);
  const primaryCur = currencyEntries.find(([cur]) => cur === 'KWD') || currencyEntries[0];
  const fmtCompactMetric = (val: number, cur: string) =>
    new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 3 : 0 }).format(val);

  return (
    <>
      <section className="ins-plan-card" aria-label={text(c('خطة الالتزامات', 'Obligations plan'))}>
        <div className="ins-plan-top">
          <div className="ins-plan-title-group">
            <h1>{text(c('الأقساط والجداول', 'Installments & schedules'))}</h1>
            <span className="ins-plan-brand">AAMALY - YOUR LIFE IN BALANCE</span>
          </div>
          <div className="ins-progress-ring" aria-label={`${completionPct}%`}>
            <svg viewBox="0 0 74 74" className="ins-ring-svg" aria-hidden="true">
              <defs>
                <linearGradient id="insBronzeRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#6D4B28" />
                  <stop offset="55%" stopColor="#B89060" />
                  <stop offset="100%" stopColor="#D7B88E" />
                </linearGradient>
              </defs>
              <circle cx="37" cy="37" r={ringRadius} className="ins-ring-track" />
              <circle
                cx="37"
                cy="37"
                r={ringRadius}
                className="ins-ring-fill"
                stroke="url(#insBronzeRingGrad)"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
              />
            </svg>
            <div className="ins-ring-center">
              <span className="ins-ring-eq" aria-hidden="true">
                =
              </span>
              <strong>{completionPct}%</strong>
              <small>{primaryCur ? primaryCur[0] : 'KWD'}</small>
            </div>
          </div>
        </div>
        <div className="ins-seg-tabs" role="tablist" aria-label={text(c('تصفية الجداول', 'Filter schedules'))}>
          <button
            type="button"
            role="tab"
            aria-selected={installmentsFilter === 'all'}
            className={'ins-seg-btn' + (installmentsFilter === 'all' ? ' is-active' : '')}
            onClick={() => setInstallmentsFilter('all')}
          >
            {text(c('الكل', 'All'))}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={installmentsFilter === 'property'}
            className={'ins-seg-btn' + (installmentsFilter === 'property' ? ' is-active' : '')}
            onClick={() => setInstallmentsFilter('property')}
          >
            {text(c('عقاري', 'Property'))}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={installmentsFilter === 'other'}
            className={'ins-seg-btn' + (installmentsFilter === 'other' ? ' is-active' : '')}
            onClick={() => setInstallmentsFilter('other')}
          >
            {text(c('أقساط وجمعيات', 'Other'))}
          </button>
        </div>
      </section>

      <header className="ins-hero-banner">
        <div className="ins-hero-copy">
          <h2>{text(c('جدول الأقساط', 'Installment Schedules'))}</h2>
          <p>
            {text(
              c(
                'أنشئ جدولاً بقيمة إجمالية وأقساط مستقلة، مع معالجة مختلفة لآخر قسط عند الحاجة.',
                'Create a schedule with a total value and independent installments, with custom handling for the final payment.'
              )
            )}
          </p>
        </div>
        <div className="ins-hero-action-row">
          <button type="button" className="ins-create-btn" onClick={openCreate}>
            <Plus size={17} strokeWidth={2.4} />
            <span>{text(c('إنشاء جدول التزامات جديد', 'Create new schedule'))}</span>
          </button>
        </div>
      </header>

      <section className="ins-metrics-strip" aria-label={text(c('ملخص الأقساط', 'Installments summary'))}>
        <span className="ins-metrics-kicker">{text(c('المبالغ المسجلة حسب العملة', 'Recorded amounts by currency'))}</span>
        <div className="ins-metrics-body">
          <div className="ins-metric-stat">
            <strong>{count}</strong>
            <span>{text(c('إجمالي السجلات', 'Total records'))}</span>
          </div>
          <div className="ins-metric-stat is-bronze">
            <strong>{paid}</strong>
            <span>{text(c('المكتمل', 'Completed'))}</span>
          </div>
          <div className="ins-metric-currencies">
            {currencyEntries.length ? (
              currencyEntries.map(([cur, amount]) => (
                <div key={cur} className="ins-cur-row">
                  <span className="ins-cur-flag" aria-hidden="true">
                    {currencyFlag(cur)}
                  </span>
                  <span className="ins-cur-code">{cur}</span>
                  <strong>{fmtCompactMetric(amount, cur)}</strong>
                </div>
              ))
            ) : (
              <span className="ins-cur-empty">—</span>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

export function InstallmentsBody({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    text,
    cfg,
    all,
    scheduleGroups,
    installmentsFilter,
    setSelectedScheduleId,
    dualCurrencyFormat,
    openEditSchedule,
    removeSchedule,
  } = ctrl;

  const Icon = cfg.icon;
  const filteredSchedules = scheduleGroups.filter(group => {
    const isProp = group.head.scheduleType === 'property';
    if (installmentsFilter === 'property') return isProp;
    if (installmentsFilter === 'other') return !isProp;
    return true;
  });
  let propIndex = 0;

  if (!filteredSchedules.length) {
    return (
      <div className="aw-empty">
        <div>
          <Icon size={27} />
        </div>
        <h2>{scheduleGroups.length ? text(c('لا توجد جداول في هذا التصنيف', 'No schedules in this category')) : text(cfg.empty)}</h2>
        <p>
          {scheduleGroups.length
            ? text(c('جرّب اختيار "الكل" أو أنشئ جدول التزامات جديداً.', 'Try switching to "All" or create a new schedule.'))
            : text(
                c(
                  'أضف جدول أقساط عقار أو جمعية أو التزامات مقسّطة لمتابعة الاستحقاقات والمدفوعات.',
                  'Create a property, association, or general installment schedule to track due dates and payments.'
                )
              )}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="ins-cards-list">
        {filteredSchedules.map(group => {
          const rawTitle =
            group.head.scheduleType === 'property'
              ? (all.wealth ?? []).find(asset => asset.id === group.head.assetId)?.title || group.head.related || group.head.title
              : group.head.title;
          const displayTitle = rawTitle.replace(/\s*[–\-·]\s*\d+\s*م²?\s*$/i, '').trim() || rawTitle;
          const hay = `${displayTitle} ${group.head.related || ''} ${group.head.scheduleType || ''}`.toLocaleLowerCase();
          const isAssociation = group.head.scheduleType === 'association' || /جمعي|association/.test(hay);
          const isCar = /سيار|مركب|عربي|car|vehicle|auto/.test(hay);
          const isProperty = !isCar && (group.head.scheduleType === 'property' || /شقة|شقه|عقار|فيلا|property|apartment/.test(hay));
          const currentPropIdx = isProperty ? propIndex++ : -1;
          const toneClass = isAssociation
            ? 'is-olive'
            : isCar
              ? 'is-blue'
              : isProperty
                ? currentPropIdx % 2 === 0
                  ? 'is-gold'
                  : 'is-terracotta'
                : 'is-bronze';
          const totalRows = group.rows.length;
          const isSharedGroup = group.ownerShare < 0.9999;
          const completedRows = group.ownerCompletedCount;
          const pct = totalRows > 0 ? Math.min(100, Math.round((completedRows / totalRows) * 100)) : 0;
          const isOwnerCompleted = totalRows > 0 && completedRows >= totalRows;
          const isAllCompleted = isSharedGroup ? isOwnerCompleted && group.partnerRemainingAmount <= 0.0005 : isOwnerCompleted;
          const sortedDates = group.rows.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
          const nextDue = sortedDates.find(r => !computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, group.ownerShare).isOwnerPaid);
          const keyDate = nextDue?.date || sortedDates[sortedDates.length - 1]?.date || group.head.date;
          return (
            <article className={'ins-card ' + toneClass} key={group.id} onClick={() => setSelectedScheduleId(group.id)}>
              <div className="ins-card-top">
                <div className="ins-card-ident">
                  <span className={'ins-card-badge ' + toneClass} aria-hidden="true">
                    {isAssociation ? (
                      <Users size={21} />
                    ) : isCar ? (
                      <Car size={21} />
                    ) : isProperty ? (
                      currentPropIdx % 2 === 0 ? (
                        <Building2 size={21} />
                      ) : (
                        <Home size={21} />
                      )
                    ) : (
                      <CalendarDays size={21} />
                    )}
                  </span>
                  <div className="ins-card-head-text">
                    <div className="ins-card-title-row">
                      <h3>{displayTitle}</h3>
                      {isSharedGroup && (
                        <span className="ins-share-badge">{text(c(`نصيبك ${group.ownershipPercent}%`, `${group.ownershipPercent}% share`))}</span>
                      )}
                      {group.head.isDemo && <span className="aw-demo-tag">{text(c('تجريبي', 'DEMO'))}</span>}
                    </div>
                    <span className="ins-card-sub">
                      {isOwnerCompleted
                        ? text(c(`${completedRows} من ${totalRows} مكتملة`, `${completedRows} of ${totalRows} completed`))
                        : `${totalRows} ${text(c('أقساط/شهر', 'installments/mo'))}`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="ins-open-btn"
                  onClick={e => {
                    e.stopPropagation();
                    setSelectedScheduleId(group.id);
                  }}
                >
                  {text(c('فتح', 'Open'))}
                </button>
              </div>

              <div className="ins-card-bottom">
                <div className="ins-card-meta-col">
                  {isOwnerCompleted ? (
                    <div className="ins-completed-row">
                      <span className="ins-pill-done">
                        {isAllCompleted
                          ? text(c('مكتملة', 'Completed'))
                          : text(c('حصتك مكتملة · متبقي على الشريك', 'Your share paid · partner due'))}
                      </span>
                      {keyDate && <span className="ins-card-date">{keyDate}</span>}
                    </div>
                  ) : (
                    <>
                      <div className="ins-progress-meta">
                        <span>{text(c(`${completedRows} من ${totalRows} مكتملة`, `${completedRows} of ${totalRows} completed`))}</span>
                        {keyDate && <span className="ins-card-date">{keyDate}</span>}
                      </div>
                      <div className="ins-progress-track" aria-hidden="true">
                        <span className={'ins-progress-bar ' + toneClass} style={{ width: `${Math.max(pct, completedRows > 0 ? 8 : 0)}%` }} />
                      </div>
                    </>
                  )}
                  <div className="ins-amounts-line">
                    <span>
                      {text(c(isSharedGroup ? 'نصيبك: ' : 'الإجمالي: ', isSharedGroup ? 'Your share: ' : 'Total: '))}
                      <strong>{dualCurrencyFormat(group.ownerTotalAmount, group.head.currency)}</strong>
                    </span>
                    <span>
                      {text(c('المدفوع: ', 'Paid: '))}
                      <strong>{dualCurrencyFormat(group.ownerPaidAmount, group.head.currency)}</strong>
                    </span>
                  </div>
                </div>
                <div className="ins-card-tools" onClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    className="ins-tool-btn"
                    onClick={() => openEditSchedule(group)}
                    aria-label={text(c('تعديل الجدول', 'Edit schedule'))}
                    title={text(c('تعديل', 'Edit'))}
                  >
                    <Pencil size={13} />
                    <span>{text(c('تعديل', 'Edit'))}</span>
                  </button>
                  <button
                    type="button"
                    className="ins-tool-btn is-danger"
                    onClick={() => removeSchedule(group)}
                    aria-label={text(c('إزالة الجدول', 'Remove schedule'))}
                    title={text(c('إزالة', 'Remove'))}
                  >
                    <Trash2 size={13} />
                    <span>{text(c('إزالة', 'Remove'))}</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <p className="ins-bottom-note">
        {text(
          c(
            'كل قسط محفوظ كسجل مستقل يمكنك تعديل قيمته أو حالته في أي وقت.',
            'Each installment is stored independently so you can edit its amount or status anytime.'
          )
        )}
      </p>
    </>
  );
}
