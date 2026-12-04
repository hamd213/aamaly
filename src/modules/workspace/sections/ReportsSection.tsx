import { useMemo, useState } from 'react';
import { c, config } from '../constants';
import { currencyFormat, today } from '../utils';
import { computeCreditCardSummary, isPersonalIncomeOrExpense, readCreditCardStore, sumMoneyValues, type FinanceRecord } from '../../../domain/finance-selectors';
import { parseFlexibleNumber } from '../../../domain/money';
import type { ModuleSection } from '../types';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function ReportsSection({ ctx }: { ctx: WorkspaceController }) {
  const {
    cfg,
    rtl,
    text,
    language,
    all,
    accountingLedgers,
    accountReconciliation,
    unlinkedMoneyTotals,
    incompleteTransferCount,
  } = ctx;
  const Icon = cfg.icon;
  const [period, setPeriod] = useState<'month' | 'quarter' | 'year' | 'all'>('all');
  const todayIso = today();
  const currentMonth = todayIso.slice(0, 7);
  const cardStore = readCreditCardStore();
  const cardSummary = computeCreditCardSummary(cardStore);
  const cardPurchaseRows = useMemo<FinanceRecord[]>(() => {
    const alreadyLinked = new Set(((all.money ?? []) as unknown as FinanceRecord[]).map(row => row.sourceCardMoveId).filter(Boolean));
    return cardStore.moves
      .filter(move => move.kind === 'purchase' && !alreadyLinked.has(move.id))
      .map(move => ({
        id: 'card-purchase-' + move.id,
        sourceCardMoveId: move.id,
        sourceCardId: move.cardId,
        title: 'شراء بالبطاقة ' + (cardStore.cards.find(card => card.id === move.cardId)?.bank || ''),
        amount: Number(move.amount || 0).toFixed(3),
        currency: 'KWD',
        date: move.date,
        status: 'completed',
        kind: 'expense',
        accountingType: 'personal_expense',
        category: 'مشتريات بطاقة ائتمانية',
        details: move.note || 'مشتريات مسجلة من سجل البطاقة',
      }));
  }, [all.money, cardStore]);
  const periodStart = useMemo(() => {
    if (period === 'all') return '';
    const monthsBack = period === 'quarter' ? 2 : 0;
    const [year, month] = currentMonth.split('-').map(Number);
    const start = new Date(year, month - 1 - monthsBack, 1);
    if (period === 'year') return `${todayIso.slice(0, 4)}-01-01`;
    return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
  }, [period, currentMonth, todayIso]);
  const personalRows = useMemo(
    () => [...((all.money ?? []) as unknown as FinanceRecord[]), ...cardPurchaseRows].filter(row =>
      !row.isDemo &&
      row.status !== 'pending' &&
      isPersonalIncomeOrExpense(row) &&
      (!row.date || row.date <= todayIso) &&
      (!periodStart || Boolean(row.date && row.date >= periodStart && row.date <= todayIso))
    ),
    [all.money, cardPurchaseRows, periodStart, todayIso]
  );
  const periodTotals = useMemo(() => {
    const totals: Record<string, { income: number; expense: number; net: number }> = {};
    for (const row of personalRows) {
      const currency = (row.currency || 'KWD').toUpperCase();
      const amount = parseFlexibleNumber(row.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      if (!totals[currency]) totals[currency] = { income: 0, expense: 0, net: 0 };
      const income = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      totals[currency][income ? 'income' : 'expense'] = sumMoneyValues([totals[currency][income ? 'income' : 'expense'], amount]);
      totals[currency].net = sumMoneyValues([totals[currency].income, -totals[currency].expense]);
    }
    return totals;
  }, [personalRows]);
  const monthlyTotals = useMemo(() => {
    const grouped: Record<string, { month: string; currency: string; income: number; expense: number }> = {};
    for (const row of personalRows) {
      if (!/^\d{4}-\d{2}/.test(row.date || '')) continue;
      const currency = (row.currency || 'KWD').toUpperCase();
      const month = row.date.slice(0, 7);
      const key = month + '|||' + currency;
      if (!grouped[key]) grouped[key] = { month, currency, income: 0, expense: 0 };
      const income = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      const amount = parseFlexibleNumber(row.amount || 0);
      grouped[key][income ? 'income' : 'expense'] = sumMoneyValues([grouped[key][income ? 'income' : 'expense'], amount]);
    }
    return Object.values(grouped).sort((a, b) => b.month.localeCompare(a.month) || a.currency.localeCompare(b.currency)).slice(0, 18);
  }, [personalRows]);
  const categoryTotals = useMemo(() => {
    const grouped: Record<string, { income: number; expense: number }> = {};
    for (const row of personalRows) {
      const currency = (row.currency || 'KWD').toUpperCase();
      const key = currency + '|||' + (row.category || 'غير مصنف');
      if (!grouped[key]) grouped[key] = { income: 0, expense: 0 };
      const income = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      const amount = parseFlexibleNumber(row.amount || 0);
      grouped[key][income ? 'income' : 'expense'] = sumMoneyValues([grouped[key][income ? 'income' : 'expense'], amount]);
    }
    return grouped;
  }, [personalRows]);
  const allMoneyRows = (all.money ?? []) as unknown as FinanceRecord[];
  const accounts = allMoneyRows.filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'));
  const unlinkedRows = allMoneyRows.filter(row => {
    if (row.isDemo || row.status === 'pending' || row.balanceEffect === 'statement_only') return false;
    if (row.sourceCardId && cardStore.cards.some(card => card.id === row.sourceCardId)) return false;
    if (!['income', 'expense', 'person_ledger', 'company_funds', 'custody', 'unclassified', 'transfer'].includes(String(row.kind))) return false;
    const has = (id?: string, name?: string, currency?: string) => accounts.some(account =>
      (account.currency || 'KWD') === (currency || 'KWD') &&
      (account.id === id || Boolean(name && name.trim().toLocaleLowerCase().includes((account.title || '').trim().toLocaleLowerCase())))
    );
    if (row.kind === 'transfer') {
      const incompleteFx = Boolean(row.toCurrency && row.toCurrency.toUpperCase() !== (row.currency || 'KWD').toUpperCase() && !row.convertedAmount);
      if (incompleteFx) return false;
      return !has(row.fromAccountId, row.fromAccount, row.currency) || !has(row.toAccountId, row.toAccount, row.toCurrency || row.currency);
    }
    return !has(row.accountId, [row.accountName, row.related, row.bankName, row.title].filter(Boolean).join(' '), row.currency);
  });
  const incompleteTransferRows = allMoneyRows.filter(row =>
    !row.isDemo &&
    row.status !== 'pending' &&
    row.kind === 'transfer' &&
    Boolean(row.toCurrency && row.toCurrency.toUpperCase() !== (row.currency || 'KWD').toUpperCase()) &&
    !row.convertedAmount
  );
  const receivables = { ...accountingLedgers.personalReceivablesByCurrency };
  const payables = { ...accountingLedgers.personalPayablesByCurrency };
  const periodLabel = period === 'month'
    ? text(c('الشهر الحالي حتى اليوم', 'Current month to date'))
    : period === 'quarter'
      ? text(c('آخر 3 أشهر حتى اليوم', 'Last 3 months to date'))
      : period === 'year'
        ? text(c('من بداية السنة حتى اليوم', 'Year to date'))
        : text(c('كل الفترات المسجلة', 'All recorded periods'));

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
      <div className="aw-panel aw-report-card">
        <div className="aw-report-toolbar">
          <div>
            <h2>{text(c('ملخص الدخل والمصروف الشخصي', 'Personal income and expense summary'))}</h2>
            <p className="aw-footnote">{periodLabel} · {personalRows.length} {text(c('حركة شخصية فعلية', 'posted personal movements'))}</p>
          </div>
          <select className="aw-report-period" value={period} onChange={event => setPeriod(event.target.value as typeof period)}>
            <option value="month">{text(c('الشهر الحالي', 'Current month'))}</option>
            <option value="quarter">{text(c('آخر 3 أشهر', 'Last 3 months'))}</option>
            <option value="year">{text(c('السنة الحالية', 'Current year'))}</option>
            <option value="all">{text(c('كل الفترات', 'All periods'))}</option>
          </select>
        </div>
        {Object.keys(periodTotals).length ? (
          <div className="aw-report-list aw-report-rows">
            {Object.entries(periodTotals).map(([currency, values]) => (
              <div key={currency}>
                <span><strong>{currency}</strong><small>{text(c('وارد: ', 'Inflows: '))}{currencyFormat(String(values.income), currency, language)} · {text(c('صادر: ', 'Outflows: '))}{currencyFormat(String(values.expense), currency, language)}</small></span>
                <strong>{text(c('الصافي: ', 'Net: '))}{currencyFormat(String(values.net), currency, language)}</strong>
              </div>
            ))}
          </div>
        ) : <p>{text(c('لا توجد حركات شخصية فعلية في الفترة المحددة.', 'No posted personal movements in the selected period.'))}</p>}
        <p className="aw-footnote">{text(c('لا يتم جمع العملات المختلفة معاً. لا تدخل الحركات المستقبلية أو المعلقة أو التجريبية في الملخص؛ والتفاصيل الشهرية تستبعد الحركات غير المؤرخة.', 'Currencies are never combined. Future, pending, and demo movements are excluded; monthly breakdowns also exclude undated movements. The selected period affects only personal cash-flow, monthly, and category reports; custody, entity ledgers, and account reconciliation remain cumulative.'))}</p>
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
                    {item.receivableBalance > 0 ? <> · {text(c('مستحقات لنا: ', 'Receivable: '))}{currencyFormat(String(item.receivableBalance), item.currency, language)}</> : null}
                    {item.advanceBalance > 0 ? <> · {text(c('سلفة مستلمة قائمة: ', 'Outstanding company advance received: '))}{currencyFormat(String(item.advanceBalance), item.currency, language)}</> : null}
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
                    {item.receivableBalance > 0 ? <> · {text(c('مستحق لنا: ', 'Receivable: '))}{currencyFormat(String(item.receivableBalance), item.currency, language)}</> : null}
                    {item.payableBalance > 0 ? <> · {text(c('مستحق عليه: ', 'Payable: '))}{currencyFormat(String(item.payableBalance), item.currency, language)}</> : null}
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
        <h2>{text(c('حسابات البطاقات الائتمانية', 'Credit card accounts'))}</h2>
        {cardSummary.cards.length ? (
          <>
            <div className="aw-report-list aw-report-rows">
              {cardSummary.cards.map(card => (
                <div key={card.id}>
                  <span>
                    <strong>{card.bank}</strong>
                    <small>{text(c('الحد الائتماني: ', 'Credit limit: '))}{currencyFormat(String(card.limit), 'KWD', language)} · {text(c('المتاح: ', 'Available: '))}{currencyFormat(String(card.available), 'KWD', language)} · {text(c('الحالة: ', 'Status: '))}{card.active ? text(c('نشطة', 'Active')) : text(c('مغلقة', 'Closed'))}</small>
                  </span>
                  <strong>{text(c('المديونية القائمة: ', 'Outstanding: '))}{currencyFormat(String(card.outstanding), 'KWD', language)}</strong>
                </div>
              ))}
            </div>
            <p className="aw-footnote">{text(c('مشتريات البطاقات تدخل في المصروف الشخصي مرة واحدة. سداد البطاقة يخفض المديونية ورصيد الحساب البنكي ولا يُعاد احتسابه كمصروف شخصي.', 'Card purchases count once as personal expenses. Repayments reduce card debt and bank cash without being counted again as personal expenses.'))}</p>
          </>
        ) : (
          <p>{text(c('لا توجد بطاقات ائتمانية مسجلة.', 'No credit cards are registered.'))}</p>
        )}
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('التدفق النقدي الشهري', 'Monthly cash flow'))}</h2>
        {monthlyTotals.length ? (
          <div className="aw-report-list aw-report-rows">
            {monthlyTotals.map(item => (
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
                    {currencyFormat(String(item.opening), item.currency, language)} · {text(c('حركات واردة مرتبطة: ', 'Linked inflows: '))}
                    {currencyFormat(String(item.linkedIncome), item.currency, language)} · {text(c('حركات صادرة مرتبطة: ', 'Linked outflows: '))}
                    {currencyFormat(String(item.linkedExpense), item.currency, language)} · {text(c('تحويلات واردة: ', 'Transfers in: '))}
                    {currencyFormat(String(item.incomingTransfers), item.currency, language)} · {text(c('تحويلات صادرة: ', 'Transfers out: '))}
                    {currencyFormat(String(item.outgoingTransfers), item.currency, language)}
                  </small>
                  {item.accounts.map(account => (
                    <small className="aw-report-account-line" key={account.id}>
                      <strong>{account.title}</strong>
                      {account.statementDate ? (
                        <> · {text(c('آخر كشف: ', 'Latest statement: '))}{account.statementDate} · {text(c('رصيد الكشف: ', 'Statement balance: '))}{currencyFormat(String(account.statementBalance), item.currency, language)} · {text(c('رصيد الدفتر بتاريخ الكشف: ', 'Book balance on statement date: '))}{currencyFormat(String(account.statementExpected), item.currency, language)} · {text(c('فرق الكشف: ', 'Statement difference: '))}{currencyFormat(String(account.statementDifference), item.currency, language)}</>
                      ) : (
                        <> · {text(c('لا يوجد كشف حساب مستورد للمقارنة', 'No imported statement available for reconciliation'))}</>
                      )}
                      {' · '}{text(c('الرصيد الدفتري الحالي: ', 'Current book balance: '))}{currencyFormat(String(account.ending), item.currency, language)}
                    </small>
                  ))}
                </span>
                <strong>
                  {text(c('إجمالي الرصيد الدفتري الحالي: ', 'Total current book balance: '))}
                  {currencyFormat(String(item.ending), item.currency, language)}
                  <small className="aw-footnote">{text(c('عدد الحسابات: ', 'Accounts: '))}{item.accountCount}</small>
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <p>{text(c('أضف حسابًا بنكيًا أو نقديًا لعرض المطابقة.', 'Add a bank or cash account to view reconciliation.'))}</p>
        )}
        <p className="aw-footnote">
          {text(c('تتم مقارنة رصيد الدفتر في تاريخ آخر كشف مستورد برصيد الكشف الفعلي لكل حساب. فرق الكشف = رصيد الدفتر في تاريخ الكشف − رصيد الكشف. إذا لم يوجد كشف مستورد فلن يظهر فرق مصطنع. إجمالي العملة لا يغني عن مراجعة كل حساب.', 'Each account compares its book balance on the latest imported statement date with the statement's actual balance. Difference = book balance on statement date − statement balance. No difference is fabricated when no statement is available. Currency totals do not replace account-level review.'))}
        </p>
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('حركات غير مرتبطة بحساب', 'Transactions not linked to an account'))}</h2>
        <p className="aw-footnote">{text(c('عدد الحركات التي تحتاج مراجعة ربط: ', 'Movements requiring account-link review: '))}{unlinkedRows.length} · {unlinkedRows.length > 12 ? text(c('يعرض أول 12 حركة فقط', 'showing first 12 only')) : null} · {text(c('تحويلات عملتها غير مكتملة: ', 'Incomplete cross-currency transfers: '))}{incompleteTransferCount}</p>
        {unlinkedRows.length > 0 && <div className="aw-report-list aw-report-rows">{unlinkedRows.slice(0, 12).map(row => <div key={row.id}><span><strong>{row.title || row.related || row.kind}</strong><small>{row.date || text(c('بدون تاريخ', 'Undated'))} · {row.currency || 'KWD'} · {text(c('الحركة: ', 'Type: '))}{row.kind}</small></span><strong>{currencyFormat(String(row.amount || 0), row.currency || 'KWD', language)}</strong></div>)}</div>}
        {incompleteTransferRows.length > 0 && <>
          <h3>{text(c('تحويلات بين عملتين تحتاج استكمال سعر التحويل', 'Cross-currency transfers missing converted amounts'))}</h3>
          <div className="aw-report-list aw-report-rows">{incompleteTransferRows.slice(0, 12).map(row => <div key={'fx-'+row.id}><span><strong>{row.title || text(c('تحويل عملات', 'Currency transfer'))}</strong><small>{row.date || text(c('بدون تاريخ', 'Undated'))} · {row.currency || 'KWD'} → {row.toCurrency} · {text(c('المبلغ المحول غير مسجل', 'Converted amount missing'))}</small></span><strong>{currencyFormat(String(row.amount || 0), row.currency || 'KWD', language)}</strong></div>)}</div>
        </>}
        {Object.keys(unlinkedMoneyTotals).length ? (
          <div className="aw-report-list aw-report-rows">
            {Object.entries(unlinkedMoneyTotals).map(([currency, values]) => (
              <div key={currency}>
                <span>
                  <strong>{currency}</strong>
                  <small>
                    {text(c('وارد: ', 'Inflows: '))}
                    {currencyFormat(String(values.income), currency, language)} · {text(c('صادر: ', 'Outflows: '))}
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
                'كل الحركات مرتبطة بحساب أو لا توجد حركات بعد.',
                'All movements are linked to accounts, or no transactions have been recorded yet.'
              )
            )}
          </p>
        )}
      </div>
      <div className="aw-panel aw-report-card">
        <h2>{text(c('الحركة حسب التصنيف والعملة', 'Activity by category and currency'))}</h2>
        {Object.keys(categoryTotals).length ? (
          <div className="aw-report-list aw-report-rows">
            {Object.entries(categoryTotals).map(([key, values]) => {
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
        <h2>{text(c('مستحقات والتزامات الأشخاص والشركات', 'Receivables and payables'))}</h2>
        <div className="aw-report-list aw-report-rows">
          {Object.keys(receivables).length + Object.keys(payables).length + accountingLedgers.companyLedgers.length + accountingLedgers.personLedgers.length > 0 ? (
            <>
              {Object.entries(receivables).map(([currency, amount]) => <div key={'rec-'+currency}><span><strong>{currency}</strong><small>{text(c('مستحقات لي لدى أشخاص أو شركات', 'Receivables due to me'))}</small></span><strong>{currencyFormat(String(amount), currency, language)}</strong></div>)}
              {Object.entries(payables).map(([currency, amount]) => <div key={'pay-'+currency}><span><strong>{currency}</strong><small>{text(c('التزامات لأشخاص', 'Payables owed to people'))}</small></span><strong>{currencyFormat(String(amount), currency, language)}</strong></div>)}
              {accountingLedgers.companyLedgers.filter(item => item.advanceBalance > 0).map(item => <div key={'adv-'+item.counterpartyId+'-'+item.currency}><span><strong>{item.counterpartyName}</strong><small>{item.currency} · {text(c('سلفة/عهدة شركة قائمة', 'Outstanding company advance'))}</small></span><strong>{currencyFormat(String(item.advanceBalance), item.currency, language)}</strong></div>)}
            </>
          ) : <p>{text(c('لا توجد مستحقات أو التزامات مسجلة.', 'No receivables or payables recorded.'))}</p>}
        </div>
        <p className="aw-footnote">{text(c('هذه أرصدة دفترية مستقلة وليست دخلاً أو مصروفاً جديداً. لا تُجمع مع الأمانات أو الأرصدة البنكية.', 'These are separate ledger balances, not new income or expenses. Do not add them to custody or bank balances.'))}</p>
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
