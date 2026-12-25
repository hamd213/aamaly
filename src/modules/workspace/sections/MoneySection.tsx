import { useEffect, useState } from 'react';
import { CirclePlus, Download, Landmark, MoreHorizontal, Pencil, Plus, Search, Trash2, Wallet, X } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import { sumMoneyValues, type FinanceRecord } from '../../../domain/finance-selectors';
import { applyStatementImport, getBankAccountStatementRows } from '../../../domain/bank-statement-accounting';
import WarbaStatementImporter from '../../WarbaStatementImporter';
import { c } from '../constants';
import type { RecordItem } from '../types';
import { formatCardMoney, shareStyledExcel, today } from '../utils';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function MoneyHeader({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    text,
    cfg,
    records,
    availableBalances,
    moneySearchOpen,
    setMoneySearchOpen,
    query,
    setQuery,
    openCreate,
  } = ctrl;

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
  const activeAccounts = records.filter(r => !r.isDemo && (r.kind === 'bank' || r.kind === 'cash'));
  const totalsByCurrency: Record<string, number> = {};
  for (const acc of activeAccounts) {
    const cur = acc.currency || 'KWD';
    const bal = availableBalances[acc.id] ?? parseFlexibleNumber(acc.openingBalance ?? acc.amount ?? 0);
    totalsByCurrency[cur] = (totalsByCurrency[cur] ?? 0) + bal;
  }
  const currencyEntries = Object.entries(totalsByCurrency);

  return (
    <>
      <header className="fc-header">
        <div className="fc-header-copy">
          <span className="fc-eyebrow">{text(c('إدارة الحسابات والسيولة', 'ACCOUNTS & LIQUIDITY'))}</span>
          <h1>{text(c('الحسابات', 'Accounts'))}</h1>
          <p>
            {text(
              c(
                'تابع حساباتك البنكية والنقدية وأرصدتها الحالية وحركاتها حسب العملة.',
                'Track your bank and cash accounts, current balances, and linked activity by currency.'
              )
            )}
          </p>
        </div>
        <div className="fc-header-actions">
          {activeAccounts.length > 1 && (
            <button
              type="button"
              className={'fc-icon-toggle' + (moneySearchOpen || query ? ' is-active' : '')}
              aria-label={text(c('بحث في الحسابات', 'Search accounts'))}
              onClick={() =>
                setMoneySearchOpen(prev => {
                  if (prev) setQuery('');
                  return !prev;
                })
              }
            >
              <Search size={16} />
            </button>
          )}
          <button type="button" className="fc-add-btn" onClick={openCreate}>
            <Plus size={16} strokeWidth={2.3} />
            <span>{text(cfg.action)}</span>
          </button>
        </div>
      </header>

      {activeAccounts.length > 0 && (
        <section className="fc-summary-strip" aria-label={text(c('ملخص السيولة حسب العملة', 'Liquidity summary by currency'))}>
          <div className="fc-summary-count">
            <span>{text(c('الحسابات النشطة', 'Active accounts'))}</span>
            <strong>{activeAccounts.length}</strong>
          </div>
          <div className="fc-summary-currencies">
            {currencyEntries.map(([cur, total]) => (
              <div key={cur} className="fc-summary-cur-item">
                <span className="fc-cur-flag" aria-hidden="true">
                  {currencyFlag(cur)}
                </span>
                <strong dir="ltr">{formatCardMoney(total, cur)}</strong>
              </div>
            ))}
          </div>
        </section>
      )}

      {(moneySearchOpen || query) && (
        <div className="aw-toolbar fc-search-bar">
          <label className="aw-search">
            <Search size={16} />
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={text(c('ابحث باسم البنك أو المحفظة...', 'Search by bank or wallet...'))}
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

export function MoneyBody({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    language,
    text,
    cfg,
    all,
    setAll,
    visible,
    availableBalances,
    selectedAccountId,
    setSelectedAccountId,
    showAllAccountMoves,
    setShowAllAccountMoves,
    openCreate,
    openEdit,
    remove,
    openReclassifyMove,
    setBankMoveDeleteTarget,
    moneyCategories,
    setMoneyCategories,
    statementMemory,
    setStatementMemory,
    handleCreateMoneyCategory,
    handleCreateEntity,
  } = ctrl;

  const Icon = cfg.icon;
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [isExportingStatement, setIsExportingStatement] = useState(false);
  const [statementExportNotice, setStatementExportNotice] = useState('');

  useEffect(() => {
    if (!openMenuId) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.fc-bank-menu-wrap')) return;
      setOpenMenuId(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuId]);

  const sparklinePaths = [
    {
      fill: 'M0 28 C 20 12, 38 14, 56 24 C 72 32, 88 18, 108 22 C 128 26, 142 32, 162 20 C 178 12, 190 22, 200 26 L 200 38 L 0 38 Z',
      stroke: 'M0 28 C 20 12, 38 14, 56 24 C 72 32, 88 18, 108 22 C 128 26, 142 32, 162 20 C 178 12, 190 22, 200 26',
    },
    {
      fill: 'M0 30 C 18 10, 36 10, 52 24 C 68 35, 84 14, 102 22 C 122 30, 140 16, 162 24 C 178 30, 190 18, 200 22 L 200 38 L 0 38 Z',
      stroke: 'M0 30 C 18 10, 36 10, 52 24 C 68 35, 84 14, 102 22 C 122 30, 140 16, 162 24 C 178 30, 190 18, 200 22',
    },
    {
      fill: 'M0 24 C 22 14, 42 32, 66 24 C 86 16, 104 28, 126 18 C 148 10, 168 30, 184 22 C 192 18, 196 18, 200 20 L 200 38 L 0 38 Z',
      stroke: 'M0 24 C 22 14, 42 32, 66 24 C 86 16, 104 28, 126 18 C 148 10, 168 30, 184 22 C 192 18, 196 18, 200 20',
    },
    {
      fill: 'M0 26 C 24 34, 42 12, 64 20 C 86 28, 106 12, 128 24 C 148 34, 170 16, 186 20 C 194 22, 197 24, 200 26 L 200 38 L 0 38 Z',
      stroke: 'M0 26 C 24 34, 42 12, 64 20 C 86 28, 106 12, 128 24 C 148 34, 170 16, 186 20 C 194 22, 197 24, 200 26',
    },
  ];

  const accountStatsFor = (account: RecordItem) => {
    const accountName = account.title.trim().toLocaleLowerCase();
    const opening = parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0);
    const movements = getBankAccountStatementRows(
      (all.money ?? []) as unknown as FinanceRecord[],
      account as unknown as FinanceRecord
    ) as unknown as RecordItem[];
    const postedMovements = movements.filter(row => row.status !== 'pending');
    const incomingRows = postedMovements.filter(
      row =>
        row.kind === 'income' ||
        (row.kind !== 'expense' && row.kind !== 'transfer' && row.movementDirection === 'in') ||
        (row.kind === 'transfer' &&
          (row.toCurrency || row.currency) === account.currency &&
          (row.toAccountId ? row.toAccountId === account.id : (row.toAccount ?? '').trim().toLocaleLowerCase() === accountName))
    );
    const outgoingRows = postedMovements.filter(
      row =>
        row.kind === 'expense' ||
        (row.kind !== 'income' && row.kind !== 'transfer' && row.movementDirection === 'out') ||
        (row.kind === 'transfer' &&
          row.currency === account.currency &&
          (row.fromAccountId ? row.fromAccountId === account.id : (row.fromAccount ?? '').trim().toLocaleLowerCase() === accountName))
    );
    const inflow = sumMoneyValues(
      incomingRows.map(row =>
        row.kind === 'transfer' && row.toCurrency && row.toCurrency !== row.currency ? row.convertedAmount || row.amount || 0 : row.amount || 0
      )
    );
    const outflow = sumMoneyValues(outgoingRows.map(row => row.kind === 'transfer'
      ? sumMoneyValues([row.amount || 0, row.transferFee || 0])
      : row.amount || 0));
    const current = availableBalances[account.id] ?? sumMoneyValues([opening, inflow, -outflow]);
    return { opening, inflow, outflow, current, movements };
  };

  const activeAccount = visible.find(acc => acc.id === selectedAccountId) ?? visible[0] ?? null;
  const activeAccountStats = activeAccount ? accountStatsFor(activeAccount) : null;

  const exportBankStatement = async () => {
    if (!activeAccount || !activeAccountStats || isExportingStatement) return;
    setIsExportingStatement(true);
    setStatementExportNotice('');
    try {
      const accountName = activeAccount.title.trim().toLocaleLowerCase();
      const chronological = activeAccountStats.movements
        .map((move, index) => ({ move, index }))
        .sort((a, b) => (a.move.date || '').localeCompare(b.move.date || '') || a.index - b.index);
      let runningBalance = activeAccountStats.opening;
      let totalDebits = 0;
      let totalCredits = 0;
      const rows: (string | number | null)[][] = [[
        activeAccount.date || '—',
        text(c('الرصيد الافتتاحي', 'Opening balance')),
        text(c('رصيد افتتاحي', 'Opening balance')),
        0,
        0,
        runningBalance,
        '',
        text(c('مرحل', 'Posted')),
        '',
      ]];
      for (const { move } of chronological) {
        const isOutgoingTransfer =
          move.kind === 'transfer' &&
          (move.fromAccountId ? move.fromAccountId === activeAccount.id : (move.fromAccount ?? '').trim().toLocaleLowerCase() === accountName);
        const isIncomingTransfer = move.kind === 'transfer' && !isOutgoingTransfer;
        const isDebit =
          move.kind === 'expense' ||
          isOutgoingTransfer ||
          (move.kind !== 'income' && move.kind !== 'transfer' && move.movementDirection === 'out');
        const amount = parseFlexibleNumber(
          isIncomingTransfer && move.toCurrency && move.toCurrency !== move.currency
            ? move.convertedAmount || move.amount || 0
            : isOutgoingTransfer
              ? sumMoneyValues([move.amount || 0, move.transferFee || 0])
              : move.amount || 0
        );
        const isPending = move.status === 'pending';
        const debit = !isPending && isDebit ? amount : 0;
        const credit = !isPending && !isDebit ? amount : 0;
        if (!isPending) {
          totalDebits += debit;
          totalCredits += credit;
          if (Number.isFinite(move.bankStatementBalance)) {
            runningBalance = Number(move.bankStatementBalance);
          } else if (move.balanceEffect !== 'statement_only') {
            runningBalance += credit - debit;
          }
        }
        const movementType = move.kind === 'transfer'
          ? (isOutgoingTransfer ? text(c('تحويل صادر', 'Transfer out')) : text(c('تحويل وارد', 'Transfer in')))
          : move.kind === 'income'
            ? text(c('إيداع', 'Deposit'))
            : move.kind === 'expense'
              ? text(c('مصروف', 'Expense'))
              : move.movementDirection === 'in'
                ? text(c('وارد', 'Incoming'))
                : move.movementDirection === 'out'
                  ? text(c('صادر', 'Outgoing'))
                  : text(c('حركة أخرى', 'Other movement'));
        rows.push([
          move.date || '—',
          move.title || move.related || '—',
          movementType,
          debit,
          credit,
          runningBalance,
          move.category || move.accountingType || '',
          isPending ? text(c('معلق', 'Pending')) : text(c('مرحل', 'Posted')),
          move.details || move.counterpartyName || '',
        ]);
      }
      const sheet = {
        name: 'كشف الحساب',
        title: text(c('كشف حساب بنكي', 'Bank Account Statement')),
        subtitle: [activeAccount.title, activeAccount.currency || 'KWD', text(c('حتى', 'Through')) + ' ' + today()].join(' · '),
        headers: [
          text(c('التاريخ', 'Date')),
          text(c('البيان', 'Description')),
          text(c('نوع الحركة', 'Movement type')),
          text(c('مدين', 'Debit')),
          text(c('دائن', 'Credit')),
          text(c('الرصيد التراكمي', 'Running balance')),
          text(c('التصنيف', 'Category')),
          text(c('الحالة', 'Status')),
          text(c('ملاحظات', 'Notes')),
        ],
        rows,
        totalsRow: [
          text(c('الإجمالي', 'TOTAL')),
          '',
          '',
          totalDebits,
          totalCredits,
          activeAccountStats.current,
          '',
          '',
          '',
        ],
        colWidths: [14, 34, 18, 14, 14, 19, 20, 14, 38],
      };
      const safeName = activeAccount.title.trim().replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '') || 'account';
      await shareStyledExcel(
        [sheet],
        'aamaly-bank-statement-' + safeName + '-' + today() + '.xlsx',
        text(c('كشف حساب ' + activeAccount.title, 'Bank statement - ' + activeAccount.title)),
        language === 'ar'
      );
    } catch {
      setStatementExportNotice(text(c('تعذر تصدير كشف الحساب إلى Excel. حاول مرة أخرى.', 'Could not export the bank statement to Excel. Please try again.')));
    } finally {
      setIsExportingStatement(false);
    }
  };

  const statementImporterNode = (
    <WarbaStatementImporter
      language={language}
      compactBottom
      accounts={(all.money ?? [])
        .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
        .map(row => ({
          id: row.id,
          title: row.title,
          accountNumber: row.accountNumber,
          currency: row.currency || 'KWD',
          currentBalance: availableBalances[row.id] ?? parseFlexibleNumber(row.openingBalance ?? row.amount ?? 0),
        }))}
      existingMoneyRows={(all.money ?? []) as unknown as FinanceRecord[]}
      existingPeopleRows={(all.people ?? []) as unknown as FinanceRecord[]}
      expenseCategories={moneyCategories.expense}
      incomeCategories={moneyCategories.income}
      classificationMemory={statementMemory}
      onCreateCategory={handleCreateMoneyCategory}
      onCreateEntity={handleCreateEntity}
      onImport={({ statement, selectedAccountId: chosenAccountId, reviewRows }) => {
        const importResult = applyStatementImport({
          statement,
          selectedAccountId: chosenAccountId,
          reviewRows,
          existingMoneyRows: (all.money ?? []) as unknown as FinanceRecord[],
          existingPeopleRows: (all.people ?? []) as unknown as FinanceRecord[],
          expenseCategories: moneyCategories.expense,
          incomeCategories: moneyCategories.income,
          memory: statementMemory,
        });
        if (!importResult.error) {
          setAll(previous => ({
            ...previous,
            money: importResult.nextMoneyRows as unknown as RecordItem[],
            people: importResult.nextPeopleRows as unknown as RecordItem[],
          }));
          setMoneyCategories({
            expense: importResult.nextExpenseCategories,
            income: importResult.nextIncomeCategories,
          });
          setStatementMemory(importResult.nextMemory);
          if (importResult.accountId) setSelectedAccountId(importResult.accountId);
        }
        return importResult;
      }}
    />
  );

  if (!visible.length) {
    return (
      <>
        <div className="aw-empty">
          <div>
            <Icon size={27} />
          </div>
          <h2>{text(cfg.empty)}</h2>
          <p>
            {text(
              c(
                'أضف حسابك البنكي أو محفظتك النقدية لمتابعة السيولة والحركات بوضوح.',
                'Add your bank account or cash wallet to track liquidity and linked transactions clearly.'
              )
            )}
          </p>
          <button className="aw-primary" onClick={openCreate}>
            <CirclePlus size={17} />
            {text(cfg.action)}
          </button>
        </div>
        {statementImporterNode}
      </>
    );
  }

  return (
    <>
      <div className="fc-carousel" role="list" aria-label={text(c('بطاقات الحسابات', 'Account cards'))}>
        {visible.map((record, index) => {
          const stats = accountStatsFor(record);
          const isSelected = activeAccount?.id === record.id;
          const isCash = record.kind === 'cash';
          const isMenuOpen = openMenuId === record.id;
          const wave = sparklinePaths[index % sparklinePaths.length];

          return (
            <article
              key={record.id}
              role="listitem"
              className={`fc-widget fc-account-widget${isSelected ? ' is-selected' : ''}${isMenuOpen ? ' is-menu-open' : ''}`}
              onClick={() => {
                setOpenMenuId(null);
                setSelectedAccountId(record.id);
              }}
            >
              <div className="fc-bank-wave-wrap" aria-hidden="true">
                <svg className="fg-sparkline fc-bank-sparkline" viewBox="0 0 200 38" preserveAspectRatio="none">
                  <path d={wave.fill} fill="rgba(22,34,56,0.08)" />
                  <path d={wave.stroke} stroke="#162238" strokeWidth="1.9" fill="none" strokeLinecap="round" />
                </svg>
              </div>

              <div className="fc-bank-head">
                <div className="fc-bank-identity">
                  <span className="fc-bank-icon" aria-hidden="true">
                    {isCash ? <Wallet size={14} strokeWidth={2} /> : <Landmark size={14} strokeWidth={2} />}
                  </span>
                  <h2 title={record.title}>{record.title}</h2>
                </div>
                <div className="fc-bank-menu-wrap" onClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    className="fc-bank-menu-btn"
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                    aria-label={text(c('إجراءات الحساب', 'Account actions'))}
                    onClick={() => setOpenMenuId(prev => (prev === record.id ? null : record.id))}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                  {isMenuOpen && (
                    <div className="fc-bank-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setSelectedAccountId(record.id);
                          setOpenMenuId(null);
                        }}
                      >
                        <Wallet size={13} />
                        <span>{text(c('عرض التفاصيل', 'View details'))}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          openEdit(record);
                        }}
                      >
                        <Pencil size={13} />
                        <span>{text(c('تعديل الحساب', 'Edit account'))}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="is-danger"
                        onClick={() => {
                          setOpenMenuId(null);
                          remove(record);
                        }}
                      >
                        <Trash2 size={13} />
                        <span>{text(c('حذف الحساب', 'Delete account'))}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="fc-bank-balance">
                <strong dir="ltr">{formatCardMoney(stats.current, record.currency)}</strong>
                <span>{text(c('الرصيد المتاح', 'Available balance'))}</span>
              </div>
            </article>
          );
        })}
      </div>

      {visible.length > 1 && (
        <div className="fc-dots" role="tablist" aria-label={text(c('التنقل بين الحسابات', 'Switch accounts'))}>
          {visible.map(acc => (
            <button
              key={acc.id}
              type="button"
              role="tab"
              aria-selected={activeAccount?.id === acc.id}
              aria-label={acc.title}
              className={'fc-dot' + (activeAccount?.id === acc.id ? ' is-active' : '')}
              onClick={() => setSelectedAccountId(acc.id)}
            />
          ))}
        </div>
      )}

      {activeAccount && activeAccountStats && (
        <section className="fc-panel fc-history-panel">
          <div className="fc-panel-head">
            <div>
              <h2>
                {text(c('حركات وتفاصيل الحساب', 'Account activity & details'))} · {activeAccount.title}
              </h2>
              <p className="fc-panel-sub">
                {[
                  activeAccount.kind === 'cash' ? text(c('محفظة نقدية', 'Cash wallet')) : text(c('حساب بنكي', 'Bank account')),
                  activeAccount.country === 'EG' ? text(c('مصر', 'Egypt')) : activeAccount.country === 'KW' ? text(c('الكويت', 'Kuwait')) : '',
                  activeAccount.accountNumber ? `•••• ${activeAccount.accountNumber}` : '',
                  activeAccount.details || '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button type="button" className="fc-panel-edit-btn" onClick={exportBankStatement} disabled={isExportingStatement}>
                <Download size={14} />
                <span>{isExportingStatement ? text(c('جاري التصدير...', 'Exporting...')) : text(c('تصدير Excel', 'Export Excel'))}</span>
              </button>
              <button type="button" className="fc-panel-edit-btn" onClick={() => openEdit(activeAccount)}>
                <Pencil size={14} />
                <span>{text(c('تعديل الحساب', 'Edit account'))}</span>
              </button>
            </div>
          </div>
          {statementExportNotice && <p className="aw-notice" role="alert">{statementExportNotice}</p>}
          <div className="fc-account-mini-stats" aria-label={text(c('ملخص الحساب', 'Account summary'))}>
            <div>
              <span>{text(c('الرصيد الافتتاحي', 'Opening balance'))}</span>
              <strong dir="ltr">{formatCardMoney(activeAccountStats.opening, activeAccount.currency)}</strong>
            </div>
            <div>
              <span>{text(c('إجمالي الإيداعات', 'Total inflows'))}</span>
              <strong dir="ltr">{formatCardMoney(activeAccountStats.inflow, activeAccount.currency)}</strong>
            </div>
            <div>
              <span>{text(c('إجمالي المصروفات', 'Total outflows'))}</span>
              <strong dir="ltr">{formatCardMoney(activeAccountStats.outflow, activeAccount.currency)}</strong>
            </div>
          </div>
          {activeAccountStats.movements.length === 0 ? (
            <p className="fc-empty-copy">
              {text(
                c(
                  'لا توجد حركات مالية مرتبطة بهذا الحساب حتى الآن. تظهر هنا الإيرادات والمصروفات والتحويلات والأمانات وحركات كشف الحساب تلقائياً.',
                  'No linked financial transactions for this account yet. Linked income, expenses, transfers, custody, and statement rows will appear here automatically.'
                )
              )}
            </p>
          ) : (
            <>
              <div className="fc-table-wrap fc-table-wrap--salary-style">
                <table>
                  <thead>
                    <tr>
                      <th>{text(c('التاريخ', 'Date'))}</th>
                      <th>{text(c('البيان', 'Description'))}</th>
                      <th>{text(c('التصنيف المحاسبي', 'Accounting class'))}</th>
                      <th>{text(c('المبلغ', 'Amount'))}</th>
                      <th>{text(c('إجراء', 'Action'))}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(showAllAccountMoves ? activeAccountStats.movements : activeAccountStats.movements.slice(0, 25)).map(move => {
                      const accountName = activeAccount.title.trim().toLocaleLowerCase();
                      const isOutgoingTransfer =
                        move.kind === 'transfer' &&
                        (move.fromAccountId ? move.fromAccountId === activeAccount.id : (move.fromAccount ?? '').trim().toLocaleLowerCase() === accountName);
                      const isIncomingTransfer = move.kind === 'transfer' && !isOutgoingTransfer;
                      const displayAmount = isIncomingTransfer
                        ? move.convertedAmount || move.amount
                        : isOutgoingTransfer
                          ? sumMoneyValues([move.amount || 0, move.transferFee || 0])
                          : move.amount;
                      const displayCurrency = isIncomingTransfer ? move.toCurrency || move.currency : move.currency;
                      const isDebit =
                        move.kind === 'expense' ||
                        isOutgoingTransfer ||
                        (move.kind !== 'income' && move.kind !== 'transfer' && move.movementDirection === 'out');
                      const pendingLabel = move.status === 'pending' ? text(c('معلّق · ', 'Pending · ')) : '';
                      const kindLabel =
                        move.accountingType === 'custody' || move.kind === 'custody'
                          ? text(c('أمانة للغير', 'Custody'))
                          : move.accountingType === 'company' || move.kind === 'company_funds'
                            ? text(c('أموال شركة', 'Company funds'))
                            : move.accountingType === 'person' || move.kind === 'person_ledger'
                              ? text(c('حساب شخص', 'Person ledger'))
                              : move.accountingType === 'unclassified' || move.kind === 'unclassified'
                                ? text(c('غير مصنف', 'Unclassified'))
                                : move.kind === 'income'
                                  ? text(c('إيراد شخصي', 'Personal income'))
                                  : move.kind === 'expense'
                                    ? text(c('مصروف شخصي', 'Personal expense'))
                                    : isOutgoingTransfer
                                      ? text(c('تحويل صادر', 'Transfer out'))
                                      : text(c('تحويل وارد', 'Transfer in'));
                      const subMeta = [
                        move.counterpartyName || move.category || '',
                        isOutgoingTransfer && parseFlexibleNumber(move.transferFee || 0) > 0
                          ? `${text(c('رسوم التحويل: ', 'Transfer fee: '))}${formatCardMoney(parseFlexibleNumber(move.transferFee || 0), move.currency)}`
                          : '',
                        move.bankStatementBalance !== undefined && Number.isFinite(move.bankStatementBalance)
                          ? `${text(c('رصيد الكشف: ', 'Stmt bal: '))}${formatCardMoney(move.bankStatementBalance, displayCurrency)}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      const isSystemLinkedMove = Boolean(
                        move.sourceSalaryId ||
                          move.sourceInstallmentId ||
                          move.sourceDownPaymentId ||
                          move.sourceEgyptItemId ||
                          move.sourceHouseholdItemId ||
                          move.sourceCardMoveId ||
                          move.sourcePropertyChargeId
                      );
                      return (
                        <tr key={move.id}>
                          <td data-label={text(c('التاريخ', 'Date'))}>{move.date || '—'}</td>
                          <td data-label={text(c('البيان', 'Description'))}>
                            <div>{move.title || move.category || '—'}</div>
                            {subMeta && <small className="aw-footnote">{subMeta}</small>}
                          </td>
                          <td data-label={text(c('التصنيف المحاسبي', 'Accounting class'))}>{pendingLabel + kindLabel}</td>
                          <td data-label={text(c('المبلغ', 'Amount'))} className={isDebit ? 'fc-amt-out' : 'fc-amt-in'} dir="ltr">
                            {(isDebit ? '− ' : '+ ') + formatCardMoney(parseFlexibleNumber(displayAmount || 0), displayCurrency)}
                          </td>
                          <td data-label={text(c('إجراء', 'Action'))}>
                            {!isSystemLinkedMove ? (
                              <div style={{ display: 'inline-flex', gap: 4 }}>
                                <button
                                  type="button"
                                  className="aw-commitment-btn"
                                  aria-label={text(c('تصنيف الحركة', 'Classify transaction'))}
                                  title={text(c('تصنيف الحركة', 'Classify transaction'))}
                                  onClick={() => openReclassifyMove(move, activeAccount.id)}
                                >
                                  <Pencil size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="aw-commitment-btn is-danger"
                                  aria-label={text(c('حذف الحركة', 'Delete transaction'))}
                                  title={text(c('حذف الحركة', 'Delete transaction'))}
                                  onClick={() => setBankMoveDeleteTarget(move)}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {activeAccountStats.movements.length > 25 && (
                <div style={{ marginTop: 10, display: 'flex', justifyContent: 'center' }}>
                  <button type="button" className="aw-secondary" onClick={() => setShowAllAccountMoves(prev => !prev)}>
                    {showAllAccountMoves
                      ? text(c('عرض أحدث 25 حركة فقط', 'Show latest 25 only'))
                      : text(c(`عرض كل الحركات (${activeAccountStats.movements.length})`, `Show all transactions (${activeAccountStats.movements.length})`))}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
      {statementImporterNode}
    </>
  );
}
