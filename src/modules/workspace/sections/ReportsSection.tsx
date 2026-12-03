import { c, config } from '../constants';
import { currencyFormat, today } from '../utils';
import type { ModuleSection } from '../types';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function ReportsSection({ ctx }: { ctx: WorkspaceController }) {
  const {
    cfg,
    rtl,
    text,
    language,
    count,
    paid,
    records,
    all,
    moneyReportTotals,
    accountingLedgers,
    moneyMonthlyTotals,
    accountReconciliation,
    unlinkedMoneyTotals,
    moneyCategoryTotals,
  } = ctx;
  const Icon = cfg.icon;

  return (
    <section className={'aw-workspace aw-reports-page aw-' + cfg.accent} dir={rtl ? 'rtl' : 'ltr'}>
      <header className="aw-hero">
        <div className="aw-icon">
          <Icon size={25} />
        </div>
        <div className="aw-heading">
          <span className="aw-eyebrow">{text(cfg.eyebrow)}</span>
          <h1>{text(cfg.title)}</h1>
          <p>{text(cfg.description)}</p>
        </div>
      </header>
      <div className="aw-metrics aw-report-metrics">
        <article>
          <span>{text(c('عدد السجلات', 'Records'))}</span>
          <strong>{count}</strong>
        </article>
        <article>
          <span>{text(c('حالات مكتملة', 'Completed'))}</span>
          <strong>{paid}</strong>
        </article>
        <article>
          <span>{text(c('سجلات قادمة', 'Upcoming'))}</span>
          <strong>{records.filter(r => r.date >= today() && !['paid', 'done', 'completed'].includes(r.status)).length}</strong>
        </article>
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('ملخص الحركة المالية الشخصية حسب العملة', 'Personal financial activity by currency'))}</h2>
        {Object.keys(moneyReportTotals).length ? (
          <div className="aw-report-list aw-report-rows">
            {Object.entries(moneyReportTotals).map(([currency, values]) => (
              <div key={currency}>
                <span>
                  <strong>{currency}</strong>
                  <small>
                    {text(c('الدخل الشخصي', 'Personal income'))}: {currencyFormat(String(values.income), currency, language)} ·{' '}
                    {text(c('المصروفات الشخصية', 'Personal expenses'))}: {currencyFormat(String(values.expense), currency, language)}
                  </small>
                </span>
                <strong>
                  {text(c('الصافي: ', 'Net: '))}
                  {currencyFormat(String(values.net), currency, language)}
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p>{text(c('لا توجد حركات دخل أو مصروف شخصية لعرضها بعد.', 'No personal income or expense transactions have been recorded yet.'))}</p>
        )}
        <p className="aw-footnote">
          {text(
            c(
              'يشمل الدخل والمصروف الشخصي فقط، ويستبعد أموال الشركات والأمانات للغير وحركات الأشخاص والتحويلات بين الحسابات والحركات غير المصنفة.',
              'Includes personal income and expenses only, excluding company funds, third-party custody, person ledgers, internal transfers, and unclassified entries.'
            )
          )}
        </p>
      </div>
      <div className="aw-panel aw-report-card">
        <h2>
          {text(
            c(
              'أمانات وأموال للغير (التزامات مستبعدة من صافي الثروة)',
              'Third-party custody & trusts (liabilities excluded from personal net worth)'
            )
          )}
        </h2>
        {accountingLedgers.custodyLedgers.length ? (
          <div className="aw-report-list aw-report-rows">
            {accountingLedgers.custodyLedgers.map(item => (
              <div key={`rep-cust-${item.counterpartyId}-${item.currency}`}>
                <span>
                  <strong>{item.counterpartyName}</strong>
                  <small>
                    {item.currency} · {text(c('المستلم: ', 'Received: '))}
                    {currencyFormat(String(item.received), item.currency, language)} · {text(c('المردود/المصروف: ', 'Returned/spent: '))}
                    {currencyFormat(String(item.returnedOrSpent), item.currency, language)}
                  </small>
                </span>
                <strong>
                  {text(c('المتبقي لهم: ', 'Remaining owed: '))}
                  {currencyFormat(String(item.remainingBalance), item.currency, language)}
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p>{text(c('لا توجد أمانات أو أموال للغير مسجلة حالياً.', 'No third-party custody balances recorded yet.'))}</p>
        )}
        <p className="aw-footnote">
          {text(
            c(
              'تظهر هذه الأرصدة كالتزامات للغير ولا تدخل ضمن الدخل الشخصي أو المصروف الشخصي أو صافي الثروة الشخصية.',
              'Custody balances are tracked as third-party liabilities and never affect personal income, personal expenses, or personal net worth.'
            )
          )}
        </p>
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('حسابات الشركات والجهات المستقلة', 'Independent company & entity accounts'))}</h2>
        {accountingLedgers.companyLedgers.length ? (
          <div className="aw-report-list aw-report-rows">
            {accountingLedgers.companyLedgers.map(item => (
              <div key={`rep-comp-${item.counterpartyId}-${item.currency}`}>
                <span>
                  <strong>{item.counterpartyName}</strong>
                  <small>
                    {item.currency} · {text(c('وارد: ', 'Inflows: '))}
                    {currencyFormat(String(item.inflows), item.currency, language)} · {text(c('صادر: ', 'Outflows: '))}
                    {currencyFormat(String(item.outflows), item.currency, language)}
                  </small>
                </span>
                <strong>
                  {text(c('الرصيد المستقل: ', 'Independent balance: '))}
                  {currencyFormat(String(item.balance), item.currency, language)}
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p>{text(c('لا توجد حركات تخص شركات أو جهات مستقلة حتى الآن.', 'No independent company or entity transactions recorded yet.'))}</p>
        )}
        <p className="aw-footnote">
          {text(
            c(
              'أموال الشركات مفصولة محاسبياً بالكامل عن الدخل والمصروف وصافي الثروة الشخصية.',
              'Company funds are fully isolated from personal income, expenses, and personal net worth.'
            )
          )}
        </p>
      </div>
      {accountingLedgers.personLedgers.length > 0 && (
        <div className="aw-panel aw-report-card">
          <h2>{text(c('حسابات الأشخاص المرتبطة بكشوف الحساب', 'Person ledgers linked to statements'))}</h2>
          <div className="aw-report-list aw-report-rows">
            {accountingLedgers.personLedgers.map(item => (
              <div key={`rep-pers-${item.counterpartyId}-${item.currency}`}>
                <span>
                  <strong>{item.counterpartyName}</strong>
                  <small>
                    {item.currency} · {text(c('وارد: ', 'Received: '))}
                    {currencyFormat(String(item.received), item.currency, language)} · {text(c('صادر: ', 'Paid: '))}
                    {currencyFormat(String(item.paid), item.currency, language)}
                  </small>
                </span>
                <strong>
                  {text(c('الصافي: ', 'Net: '))}
                  {currencyFormat(String(item.netBalance), item.currency, language)}
                </strong>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="aw-panel aw-report-card">
        <h2>{text(c('التدفق النقدي الشهري', 'Monthly cash flow'))}</h2>
        {moneyMonthlyTotals.length ? (
          <div className="aw-report-list aw-report-rows">
            {moneyMonthlyTotals.map(item => (
              <div key={item.month + '-' + item.currency}>
                <span>
                  <strong>
                    {item.month} · {item.currency}
                  </strong>
                  <small>
                    {text(c('الدخل: ', 'Income: '))}
                    {currencyFormat(String(item.income), item.currency, language)} · {text(c('المصروفات: ', 'Expenses: '))}
                    {currencyFormat(String(item.expense), item.currency, language)}
                  </small>
                </span>
                <strong>
                  {text(c('صافي الشهر: ', 'Monthly net: '))}
                  {currencyFormat(String(item.income - item.expense), item.currency, language)}
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p>{text(c('ستظهر النتائج بعد تسجيل حركات مالية مؤرخة.', 'Monthly results will appear after dated financial transactions are recorded.'))}</p>
        )}
        <p className="aw-footnote">
          {text(
            c(
              'يعرض آخر 18 مجموعة شهر/عملة من الحركات الشخصية الفعلية، دون جمع عملات مختلفة أو احتساب التحويلات أو الأمانات أو أموال الشركات.',
              'Shows the latest 18 month/currency groups of personal transactions, excluding transfers, custody, and company funds.'
            )
          )}
        </p>
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('مطابقة أرصدة الحسابات', 'Account balance reconciliation'))}</h2>
        {accountReconciliation.length ? (
          <div className="aw-report-list aw-report-rows">
            {accountReconciliation.map(item => (
              <div key={item.currency}>
                <span>
                  <strong>{item.currency}</strong>
                  <small>
                    {text(c('رصيد افتتاحي: ', 'Opening: '))}
                    {currencyFormat(String(item.opening), item.currency, language)} · {text(c('دخل مرتبط: ', 'Linked income: '))}
                    {currencyFormat(String(item.linkedIncome), item.currency, language)} · {text(c('مصروف مرتبط: ', 'Linked expenses: '))}
                    {currencyFormat(String(item.linkedExpense), item.currency, language)}
                  </small>
                </span>
                <strong>
                  {text(c('الرصيد الحالي: ', 'Current balance: '))}
                  {currencyFormat(String(item.ending), item.currency, language)}
                  <small className="aw-footnote">
                    {text(c('فرق المطابقة: ', 'Reconciliation difference: '))}
                    {currencyFormat(String(item.difference), item.currency, language)}
                  </small>
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p>{text(c('أضف حسابًا بنكيًا أو نقديًا لعرض المطابقة.', 'Add a bank or cash account to view reconciliation.'))}</p>
        )}
        <p className="aw-footnote">
          {text(
            c(
              'تُطابق الأرصدة على مستوى الحسابات والحركات المرتبطة بها. التحويلات بين الحسابات لا تغيّر إجمالي الرصيد، والحركات غير المرتبطة بحساب تظهر منفصلة أدناه.',
              'Balances are reconciled across accounts and their linked transactions. Transfers do not change the combined balance; unlinked transactions are shown separately below.'
            )
          )}
        </p>
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('حركات غير مرتبطة بحساب', 'Transactions not linked to an account'))}</h2>
        {Object.keys(unlinkedMoneyTotals).length ? (
          <div className="aw-report-list aw-report-rows">
            {Object.entries(unlinkedMoneyTotals).map(([currency, values]) => (
              <div key={currency}>
                <span>
                  <strong>{currency}</strong>
                  <small>
                    {text(c('دخل: ', 'Income: '))}
                    {currencyFormat(String(values.income), currency, language)} · {text(c('مصروف: ', 'Expenses: '))}
                    {currencyFormat(String(values.expense), currency, language)}
                  </small>
                </span>
                <strong>{currencyFormat(String(values.income - values.expense), currency, language)}</strong>
              </div>
            ))}
          </div>
        ) : (
          <p>
            {text(
              c(
                'كل حركات الدخل والمصروف مرتبطة بحساب أو لا توجد حركات بعد.',
                'All income and expense entries are linked to accounts, or no transactions have been recorded yet.'
              )
            )}
          </p>
        )}
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('الحركة حسب التصنيف والعملة', 'Activity by category and currency'))}</h2>
        {Object.keys(moneyCategoryTotals).length ? (
          <div className="aw-report-list aw-report-rows">
            {Object.entries(moneyCategoryTotals).map(([key, values]) => {
              const [currency, category] = key.split('|||');
              return (
                <div key={key}>
                  <span>
                    <strong>{category}</strong>
                    <small>
                      {currency} · {text(c('دخل: ', 'Income: '))}
                      {currencyFormat(String(values.income), currency, language)} · {text(c('مصروف: ', 'Expenses: '))}
                      {currencyFormat(String(values.expense), currency, language)}
                    </small>
                  </span>
                  <strong>{currencyFormat(String(values.income - values.expense), currency, language)}</strong>
                </div>
              );
            })}
          </div>
        ) : (
          <p>{text(c('ستظهر التصنيفات بعد تسجيل حركات مالية.', 'Categories will appear after recording financial transactions.'))}</p>
        )}
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('ملخص السجلات حسب الموديول', 'Records by module'))}</h2>
        <div className="aw-report-list aw-report-rows">
          {(Object.keys(config) as ModuleSection[])
            .filter(k => !['reports', 'settings'].includes(k))
            .map(k => (
              <div key={k}>
                <span>{text(config[k].title)}</span>
                <strong>{(all[k] ?? []).length}</strong>
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}
