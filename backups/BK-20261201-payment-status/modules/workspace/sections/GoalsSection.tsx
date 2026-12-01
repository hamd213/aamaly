import { Fragment } from 'react';
import { BarChart2, CheckCircle2, List, Plus, Search, Target, X } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import { shiftYearMonth, type SmartGoalOption } from '../../../domain/finance-selectors';
import { c } from '../constants';
import { currencyFormat, today } from '../utils';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function GoalsHeader({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    language,
    rtl,
    text,
    cfg,
    count,
    paid,
    totals,
    visible,
    query,
    setQuery,
    notice,
    openCreate,
    goalPlanning,
    goalOptionCompletionDate,
    goalPlanConfirmation,
    goalPlanStartDates,
    setGoalPlanStartDates,
    goalPlanMonthlyAmounts,
    setGoalPlanMonthlyAmounts,
    adoptGoalPlan,
  } = ctrl;

  const renderCurrencyMap = (map: Record<string, number>) => {
    const entries = Object.entries(map);
    if (!entries.length) return '—';
    return entries.map(([cur, val], idx) => (
      <Fragment key={cur}>
        {idx > 0 ? ' · ' : null}
        <bdi dir="ltr">{currencyFormat(String(val), cur, language)}</bdi>
      </Fragment>
    ));
  };
  const totalRecordedEntries = Object.entries(totals);

  return (
    <div className="gp-shell">
      <header className="gp-hero">
        <div className="gp-hero-top">
          <div className="gp-hero-icon" aria-hidden="true">
            <Target size={25} />
          </div>
          <div className="gp-hero-copy">
            <span className="gp-hero-kicker">{text(cfg.eyebrow)}</span>
            <h1>{text(cfg.title)}</h1>
            <p>{text(cfg.description)}</p>
          </div>
        </div>
        <div className="gp-hero-footer">
          <button type="button" className="gp-hero-cta" onClick={openCreate}>
            <Plus size={17} />
            <span>{text(cfg.action)}</span>
          </button>
        </div>
      </header>

      <section className="gp-kpi-grid" aria-label={text(c('ملخص الأهداف المالية', 'Financial goals summary'))}>
        <div className="gp-kpi-stack">
          <article className="gp-kpi-mini">
            <span className="gp-kpi-mini-icon" aria-hidden="true">
              <List size={16} />
            </span>
            <span className="gp-kpi-mini-label">
              {text(c('إجمالي السجلات', 'Total records'))}: <strong>{count}</strong>
            </span>
          </article>
          <article className="gp-kpi-mini">
            <span className="gp-kpi-mini-icon" aria-hidden="true">
              <CheckCircle2 size={16} />
            </span>
            <span className="gp-kpi-mini-label">
              {text(c('المكتمل', 'Completed'))}: <strong>{paid}</strong>
            </span>
          </article>
        </div>
        <article className="gp-kpi-total">
          <span>{text(c('إجمالي القيم المسجلة', 'Total recorded value'))}</span>
          <strong>
            {totalRecordedEntries.length
              ? totalRecordedEntries.map(([cur, amount], idx) => (
                  <Fragment key={cur}>
                    {idx > 0 ? ' · ' : null}
                    <bdi dir="ltr">{currencyFormat(String(amount), cur, language)}</bdi>
                  </Fragment>
                ))
              : '—'}
          </strong>
        </article>
      </section>

      <div className="gp-search-row">
        <label className="gp-search-box">
          <Search size={18} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder={text(c('ابحث في السجلات...', 'Search records...'))} />
          {query && (
            <button type="button" className="gp-search-clear" onClick={() => setQuery('')} aria-label={text(c('مسح البحث', 'Clear search'))}>
              <X size={14} />
            </button>
          )}
        </label>
        <span className="gp-search-count" dir="ltr">
          {visible.length}/{count}
        </span>
      </div>

      {notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}

      <section className="gp-planner">
        <div className="gp-planner-head">
          <span className="gp-planner-icon" aria-hidden="true">
            <BarChart2 size={18} />
          </span>
          <h2>{text(c('المخطط الذكي للأهداف', 'Smart goal planner'))}</h2>
        </div>
        <p className="gp-planner-desc">
          {text(
            c(
              goalPlanning.egpConsolidatedToKwd
                ? 'يعتمد على متوسط خطة الراتب والالتزامات والأقساط خلال 12 شهراً (بما فيها التزامات مصر المحوّلة بسعر الصرف الحالي)، ويوزّع الفائض الحقيقي حسب الأولوية والموعد المطلوب.'
                : 'يعتمد على متوسط خطة الراتب والالتزامات والأقساط خلال 12 شهراً، ويوزّع الفائض الحقيقي حسب أولوية كل هدف وقرب موعده. كل عملة تُحسب بشكل مستقل.',
              goalPlanning.egpConsolidatedToKwd
                ? 'Based on your 12-month average salary, commitments, and installments (including EGP obligations converted at the live exchange rate), allocating real surplus by priority and target date.'
                : 'Based on your 12-month average salary, commitments, and installments, allocating real surplus by priority and deadline urgency. Each currency is planned separately.'
            )
          )}
        </p>

        <div className="gp-stat-pair">
          <article className="gp-stat-box">
            <span>{text(c('متوسط الدخل الشهري (12 شهراً)', 'Avg. monthly income (12 mo)'))}</span>
            <strong>{renderCurrencyMap(goalPlanning.horizonIncome)}</strong>
          </article>
          <article className="gp-stat-box">
            <span>{text(c('متوسط الالتزامات والأقساط شهرياً (12 شهراً)', 'Avg. monthly obligations & installments (12 mo)'))}</span>
            <strong>{renderCurrencyMap(goalPlanning.horizonObligations)}</strong>
          </article>
        </div>

        <div className="gp-surplus-banner">
          <span className="gp-surplus-label">
            <CheckCircle2 size={17} aria-hidden="true" />
            <span>{text(c('الفائض الشهري الحقيقي القابل للتوزيع', 'Real monthly surplus available to allocate'))}</span>
          </span>
          <strong className="gp-surplus-value">{renderCurrencyMap(goalPlanning.surplus)}</strong>
        </div>

        <div className="gp-summary-rows">
          <div className="gp-summary-row">
            <span>{text(c('الأرصدة النقدية الحالية (غير مضافة للفائض)', 'Current cash balances (not added to surplus)'))}</span>
            <strong>{renderCurrencyMap(goalPlanning.cash)}</strong>
          </div>
          <div className="gp-summary-row">
            <span>{text(c('الكاش المتاح بعد احتياطي الطوارئ', 'Deployable cash after emergency reserve'))}</span>
            <strong>{renderCurrencyMap(goalPlanning.deployableCash)}</strong>
          </div>
        </div>

        {goalPlanConfirmation && (
          <p className="gp-plan-status is-good" role="status" aria-live="polite">
            ✓ {goalPlanConfirmation}
          </p>
        )}
        {goalPlanning.plans.length ? (
          <div className="gp-plan-list">
            {goalPlanning.plans.map(plan => (
              <article className="gp-plan-item" key={plan.goal.id}>
                <div className="gp-plan-item-head">
                  <div className="gp-plan-item-title">
                    <h3>{plan.goal.title}</h3>
                    <span className="gp-plan-meta">
                      {text(c('الإنجاز', 'Progress'))}: {plan.progressPercent.toFixed(1)}% · {text(c('المدخر', 'Saved'))}:{' '}
                      <bdi dir="ltr">{currencyFormat(String(plan.saved), plan.currency, language)}</bdi> · {text(c('المتبقي', 'Remaining'))}:{' '}
                      <bdi dir="ltr">{currencyFormat(String(plan.remaining), plan.currency, language)}</bdi>
                    </span>
                  </div>
                  <div className="gp-plan-suggested">
                    <span>{text(c('المقترح شهرياً', 'Suggested monthly'))}</span>
                    <strong>
                      <bdi dir="ltr">{currencyFormat(String(plan.monthlyAmount), plan.currency, language)}</bdi>
                    </strong>
                  </div>
                </div>
                <div className="gp-progress-track" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, Math.max(0, plan.progressPercent))}%` }} />
                </div>
                <p className="gp-plan-details">
                  {text(c('الأولوية', 'Priority'))}:{' '}
                  {text(
                    c(
                      plan.goal.priority === 'essential' ? 'أساسي' : plan.goal.priority === 'flexible' ? 'مرن' : 'مهم',
                      plan.goal.priority === 'essential' ? 'Essential' : plan.goal.priority === 'flexible' ? 'Flexible' : 'Important'
                    )
                  )}
                  {plan.deadline ? ' · ' + text(c('الموعد المطلوب', 'Target date')) + ': ' + plan.deadline : ' · ' + text(c('لا يوجد موعد مستهدف', 'No target date'))}
                  {plan.monthsLeft ? ' · ' + text(c('المطلوب شهرياً', 'Required monthly')) + ': ' : ''}
                  {plan.monthsLeft ? <bdi dir="ltr">{currencyFormat(String(plan.requiredMonthly), plan.currency, language)}</bdi> : null}
                  {plan.completion ? ' · ' + text(c('الإنجاز المتوقع بالمقترح', 'Projected completion')) + ': ' + plan.completion.toLocaleDateString(rtl ? 'ar-KW' : 'en-KW') : ''}
                </p>
                <p className={'gp-plan-status' + (plan.remaining <= 0 ? ' is-done' : plan.deadline && !plan.deadlineFeasible ? ' is-risk' : ' is-good')}>
                  {plan.remaining <= 0 ? (
                    text(c('تم الوصول إلى الهدف', 'Target reached'))
                  ) : plan.deadline && !plan.deadlineFeasible ? (
                    <>
                      {text(c('معرض للتأخير؛ يلزم زيادة الادخار الشهري بمقدار ', 'At risk; monthly savings need to increase by '))}
                      <bdi dir="ltr">{currencyFormat(String(plan.shortfallMonthly), plan.currency, language)}</bdi>
                    </>
                  ) : plan.deadline ? (
                    text(c('الموعد قابل للتحقيق وفق التوزيع المقترح', 'Target date is feasible with the proposed allocation'))
                  ) : (
                    text(c('موعد الإنجاز تقديري لعدم تحديد موعد مستهدف', 'Completion date is estimated because no deadline was set'))
                  )}
                </p>
                <label className="gp-start-date-field">
                  {text(c('تاريخ بداية الادخار', 'Savings start date'))}
                  <input
                    type="date"
                    value={goalPlanStartDates[plan.goal.id] || today()}
                    onChange={event => setGoalPlanStartDates(prev => ({ ...prev, [plan.goal.id]: event.target.value }))}
                  />
                </label>
                <div className="gp-custom-amount-field">
                  <label>
                    {text(c('مبلغ الادخار الشهري من اختيارك', 'Your own monthly savings amount'))}
                    <input
                      type="number"
                      min="0"
                      step={plan.currency === 'KWD' ? '0.001' : '0.01'}
                      inputMode="decimal"
                      value={goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || '')}
                      onChange={event => setGoalPlanMonthlyAmounts(prev => ({ ...prev, [plan.goal.id]: event.target.value }))}
                      placeholder={String(plan.monthlyAmount || 0)}
                    />
                  </label>
                  <small>
                    {text(
                      c(
                        'تقدر تختار مبلغ أقل أو أكبر من المقترح. تاريخ الإنجاز هيتحسب تلقائياً حسب المبلغ.',
                        'Choose an amount below or above the suggestion. The estimated completion date updates automatically.'
                      )
                    )}
                  </small>
                  {(() => {
                    const customAmount = parseFlexibleNumber(goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || 0));
                    const customMonths = customAmount > 0 ? Math.ceil(plan.remaining / customAmount) : null;
                    const customOption: SmartGoalOption = {
                      tier: 'balanced',
                      upfrontFromCash: 0,
                      monthlyContribution: customAmount,
                      months: customMonths,
                      estimatedCompletion:
                        customMonths === null
                          ? null
                          : shiftYearMonth((goalPlanStartDates[plan.goal.id] || today()).slice(0, 7), Math.max(0, customMonths - 1)),
                    };
                    const customEnd = goalOptionCompletionDate(customOption, goalPlanStartDates[plan.goal.id] || today());
                    return (
                      <small className="gp-custom-completion">
                        {text(c('الإنجاز المتوقع بالمبلغ المختار: ', 'Estimated completion with your amount: '))}
                        {customEnd
                          ? new Date(customEnd + 'T12:00:00').toLocaleDateString(rtl ? 'ar-KW' : 'en-KW', {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            })
                          : text(c('أدخل مبلغاً أكبر من صفر', 'Enter an amount above zero'))}
                      </small>
                    );
                  })()}
                  <button
                    type="button"
                    className="gp-adopt-btn is-primary"
                    disabled={parseFlexibleNumber(goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || 0)) <= 0 || plan.remaining <= 0}
                    onClick={() => {
                      const customAmount = parseFlexibleNumber(goalPlanMonthlyAmounts[plan.goal.id] ?? String(plan.monthlyAmount || 0));
                      const customMonths = Math.ceil(plan.remaining / customAmount);
                      const startDate = goalPlanStartDates[plan.goal.id] || today();
                      const customOption: SmartGoalOption = {
                        tier: 'balanced',
                        upfrontFromCash: 0,
                        monthlyContribution: customAmount,
                        months: customMonths,
                        estimatedCompletion: shiftYearMonth(startDate.slice(0, 7), Math.max(0, customMonths - 1)),
                      };
                      adoptGoalPlan(plan, customOption, startDate);
                    }}
                  >
                    {text(c('اعتماد المبلغ الذي اخترته', 'Adopt my chosen amount'))}
                  </button>
                </div>
                <div className="gp-plan-options-summary">
                  {plan.options.map(opt => (
                    <div className="gp-option-line" key={opt.tier}>
                      <strong>
                        {text(
                          c(
                            opt.tier === 'comfortable' ? 'المريحة' : opt.tier === 'cash_boosted' ? 'المعززة' : 'المتوازنة',
                            opt.tier === 'comfortable' ? 'Comfortable' : opt.tier === 'cash_boosted' ? 'Cash-boosted' : 'Balanced'
                          )
                        )}
                        :
                      </strong>{' '}
                      <bdi dir="ltr">{currencyFormat(String(opt.monthlyContribution), plan.currency, language)}</bdi>/{text(c('شهر', 'mo'))}
                      {opt.upfrontFromCash > 0 ? (
                        <>
                          {' '}
                          (+<bdi dir="ltr">{currencyFormat(String(opt.upfrontFromCash), plan.currency, language)}</bdi>{' '}
                          {text(c('دفعة كاش', 'upfront'))})
                        </>
                      ) : null}
                      {' · '}
                      {text(c('ينتهي متوقعاً', 'Est. completion'))}:{' '}
                      {goalOptionCompletionDate(opt, goalPlanStartDates[plan.goal.id] || today())
                        ? new Date(goalOptionCompletionDate(opt, goalPlanStartDates[plan.goal.id] || today()) + 'T12:00:00').toLocaleDateString(
                            rtl ? 'ar-KW' : 'en-KW',
                            { day: 'numeric', month: 'long', year: 'numeric' }
                          )
                        : text(c('غير محدد لعدم وجود فائض', 'Not available: no surplus'))}
                      {opt.estimatedCompletion && plan.deadline
                        ? opt.estimatedCompletion <= plan.deadline.slice(0, 7)
                          ? ' · ' + text(c('قبل الموعد المطلوب', 'Before deadline'))
                          : ' · ' + text(c('بعد الموعد المطلوب', 'After deadline'))
                        : ''}
                    </div>
                  ))}
                </div>
                <div className="gp-plan-actions">
                  {plan.options.map(option => (
                    <button
                      key={option.tier}
                      type="button"
                      className={'gp-adopt-btn' + (option.tier === 'balanced' ? ' is-primary' : '')}
                      disabled={option.monthlyContribution <= 0 && option.upfrontFromCash <= 0}
                      onClick={() => adoptGoalPlan(plan, option, goalPlanStartDates[plan.goal.id] || today())}
                    >
                      {text(c('اعتماد ', 'Adopt '))}
                      {text(
                        c(
                          option.tier === 'comfortable' ? 'المريحة' : option.tier === 'cash_boosted' ? 'المعززة' : 'المتوازنة',
                          option.tier === 'comfortable' ? 'comfortable' : option.tier === 'cash_boosted' ? 'cash-boosted' : 'balanced'
                        )
                      )}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="gp-empty-note">{text(c('أضف هدفاً مالياً نشطاً لعرض خطة الادخار.', 'Add an active financial goal to see a savings plan.'))}</p>
        )}
        <p className="gp-footnote">
          {text(
            c(
              'الخطة اقتراحية فقط. الرصيد النقدي لا يُضاف للفائض حتى لا يُحتسب مرتين، ولا يتم تحويل أموال أو تعديل السجلات تلقائياً. حدّث خانة المدخر حالياً بعد تسجيل ادخارك الفعلي.',
              'This is a proposal only. Cash balances are kept separate from monthly surplus to avoid double counting. No transfers or records are changed automatically. Update the saved amount after recording actual savings.'
            )
          )}
        </p>
      </section>
    </div>
  );
}
