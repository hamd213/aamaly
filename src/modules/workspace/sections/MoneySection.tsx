import { useEffect, useState } from 'react';
import { CirclePlus, Landmark, MoreHorizontal, Pencil, Plus, Search, Trash2, Upload, Wallet, X } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import { sumMoneyValues, type FinanceRecord } from '../../../domain/finance-selectors';
import { parseWarbaSms } from '../../../domain/warba-sms';
import { applyStatementImport, getBankAccountStatementRows } from '../../../domain/bank-statement-accounting';
import WarbaStatementImporter from '../../WarbaStatementImporter';
import { c } from '../constants';
import type { RecordItem } from '../types';
import { formatCardMoney, today } from '../utils';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function MoneyHeader({ ctrl }: { ctrl: WorkspaceController }) {
  const {
    language,
    text,
    cfg,
    all,
    setAll,
    records,
    availableBalances,
    moneySearchOpen,
    setMoneySearchOpen,
    query,
    setQuery,
    openCreate,
    moneyCategories,
    setMoneyCategories,
    statementMemory,
    setStatementMemory,
    handleCreateMoneyCategory,
    handleCreateEntity,
    setSelectedAccountId,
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

      <WarbaStatementImporter
        language={language}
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
    bankSmsText,
    setBankSmsText,
    bankSmsFeedback,
    setBankSmsFeedback,
    showAllAccountMoves,
    setShowAllAccountMoves,
    openCreate,
    openEdit,
    remove,
    openReclassifyMove,
    setBankMoveDeleteTarget,
  } = ctrl;

  const Icon = cfg.icon;
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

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
    const outflow = sumMoneyValues(outgoingRows.map(row => row.amount || 0));
    const current = availableBalances[account.id] ?? sumMoneyValues([opening, inflow, -outflow]);
    return { opening, inflow, outflow, current, movements };
  };

  const activeAccount = visible.find(acc => acc.id === selectedAccountId) ?? visible[0] ?? null;
  const activeAccountStats = activeAccount ? accountStatsFor(activeAccount) : null;

  const importWarbaMessages = () => {
    if (!activeAccount || activeAccount.kind !== 'bank' || activeAccount.currency !== 'KWD') {
      setBankSmsFeedback(text(c('اختر حساب وربة بالدينار الكويتي أولاً.', 'Select a Warba KWD bank account first.')));
      return;
    }
    const messageBlocks = bankSmsText
      .split(/\n\s*\n/)
      .map(value => value.trim())
      .filter(Boolean);
    if (!messageBlocks.length) {
      setBankSmsFeedback(text(c('الصق نص رسالة البنك أولاً.', 'Paste the bank SMS text first.')));
      return;
    }
    const parsed = messageBlocks
      .map(rawMessage => parseWarbaSms(rawMessage))
      .filter((item): item is NonNullable<ReturnType<typeof parseWarbaSms>> => Boolean(item));
    if (!parsed.length) {
      setBankSmsFeedback(text(c('لم أتعرف على رسائل وربة. تأكد من نسخ نص الرسالة كاملاً.', 'No recognized Warba messages. Make sure you copied the full SMS text.')));
      return;
    }
    const bankAccounts = (all.money ?? []).filter(row => !row.isDemo && row.kind === 'bank' && row.currency === 'KWD');
    const additions: RecordItem[] = [];
    const matchedManualIds: Record<string, string> = {};
    let unmapped = 0;
    let duplicates = 0;
    let matchedExisting = 0;
    const normalizedText = (value: string) =>
      value
        .toLocaleLowerCase()
        .replace(/[إأآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const classifyTransaction = (description: string, direction: 'debit' | 'credit') => {
      const value = normalizedText(description);
      if (/تحويل|ومض|transfer|حوالة/.test(value)) {
        return { kind: 'transfer', category: direction === 'debit' ? 'تحويل صادر' : 'تحويل وارد' };
      }
      if (direction === 'credit') {
        if (/راتب|salary|payroll/.test(value)) return { kind: 'income', category: 'راتب' };
        if (/استرداد|refund|مرتجع/.test(value)) return { kind: 'income', category: 'استرداد' };
        return { kind: 'income', category: 'إيرادات أخرى' };
      }
      if (/قسط|قرض|تمويل|بطاقه|بطاقة|سداد|loan|installment|credit card/.test(value)) {
        return { kind: 'transfer', category: 'سداد التزامات' };
      }
      if (/بنزين|وقود|fuel|petrol|gas station/.test(value)) return { kind: 'expense', category: 'وقود ومواصلات' };
      if (/مطعم|مطاعم|كافيه|قهوه|مقهى|restaurant|cafe|coffee/.test(value)) return { kind: 'expense', category: 'مطاعم ومقاهي' };
      if (/جمعيه|سوبرماركت|بقاله|تموين|grocery|supermarket|market/.test(value)) return { kind: 'expense', category: 'مشتريات منزلية' };
      if (/كهرباء|ماء|مياه|انترنت|اتصالات|هاتف|electricity|water|telecom|internet/.test(value)) return { kind: 'expense', category: 'فواتير وخدمات' };
      if (/صيدليه|دواء|مستشفى|عياده|pharmacy|hospital|clinic/.test(value)) return { kind: 'expense', category: 'صحة ودواء' };
      if (/ملابس|تسوق|shopping|clothing/.test(value)) return { kind: 'expense', category: 'تسوق وملابس' };
      return { kind: 'expense', category: 'مصروفات أخرى' };
    };
    for (const transaction of parsed) {
      const suffix = (transaction.accountSuffix || '').replace(/\D/g, '');
      const matchingAccounts = suffix
        ? bankAccounts.filter(account => (account.accountNumber || '').replace(/\D/g, '').endsWith(suffix))
        : [];
      const activeDigits = (activeAccount.accountNumber || '').replace(/\D/g, '');
      const targetAccount = suffix
        ? matchingAccounts.find(account => account.id === activeAccount.id) ||
          (matchingAccounts.length === 1 ? matchingAccounts[0] : !activeDigits ? activeAccount : null)
        : activeAccount;
      if (!targetAccount) {
        unmapped += 1;
        continue;
      }
      if (
        (all.money ?? []).some(row => row.bankSmsFingerprint === transaction.fingerprint) ||
        additions.some(row => row.bankSmsFingerprint === transaction.fingerprint)
      ) {
        duplicates += 1;
        continue;
      }
      const description = transaction.description || (transaction.direction === 'debit' ? 'خصم من حساب وربة' : 'إيداع في حساب وربة');
      const classification = classifyTransaction(description, transaction.direction);
      const amount = transaction.amount.toFixed(3);
      const descriptionKey = normalizedText(description);
      const existingManual = (all.money ?? []).find(row => {
        if (row.isDemo || row.bankSmsFingerprint || row.kind === 'bank' || row.kind === 'cash') return false;
        if (row.accountId !== targetAccount.id || row.currency !== 'KWD' || row.date !== today()) return false;
        if (row.kind !== classification.kind || parseFlexibleNumber(row.amount || 0).toFixed(3) !== amount) return false;
        const existingText = normalizedText([row.title, row.details, row.related].filter(Boolean).join(' '));
        return descriptionKey.length >= 3 && existingText.length >= 3 && (existingText.includes(descriptionKey) || descriptionKey.includes(existingText));
      });
      if (existingManual) {
        matchedManualIds[existingManual.id] = transaction.fingerprint;
        matchedExisting += 1;
        duplicates += 1;
        continue;
      }
      additions.push({
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `warba-${Date.now()}-${additions.length}`,
        title: description,
        amount,
        currency: 'KWD',
        date: today(),
        status: 'completed',
        details: transaction.rawMessage,
        related: description,
        kind: classification.kind,
        category: classification.category,
        paymentMethod: 'bank',
        accountId: targetAccount.id,
        accountName: targetAccount.title,
        ...(classification.kind === 'transfer' && transaction.direction === 'debit'
          ? { fromAccount: targetAccount.title, fromAccountId: targetAccount.id, toAccount: description }
          : classification.kind === 'transfer'
            ? { toAccount: targetAccount.title, toAccountId: targetAccount.id, fromAccount: description }
            : {}),
        bankName: 'وربة',
        bankSmsFingerprint: transaction.fingerprint,
        bankSmsImported: true,
      });
    }
    if (additions.length || Object.keys(matchedManualIds).length) {
      setAll(previous => ({
        ...previous,
        money: [
          ...additions,
          ...(previous.money ?? []).map(row =>
            matchedManualIds[row.id] ? { ...row, bankSmsFingerprint: matchedManualIds[row.id], bankName: row.bankName || 'وربة' } : row
          ),
        ],
      }));
    }
    const rejected = messageBlocks.length - parsed.length;
    setBankSmsFeedback(
      language === 'ar'
        ? `تمت إضافة ${additions.length} حركة جديدة، وربط ${matchedExisting} حركة مسجلة مسبقاً برسائل البنك دون تكرار. تم تجاهل ${duplicates - matchedExisting} رسالة مكررة${unmapped ? `، وتعذر ربط ${unmapped} رسالة بحساب محدد` : ''}${rejected ? `، ولم يتم التعرف على ${rejected} رسالة` : ''}.`
        : `Added ${additions.length} new transactions and matched ${matchedExisting} existing entries without duplicating them. Ignored ${duplicates - matchedExisting} duplicate messages${unmapped ? `; ${unmapped} could not be matched to an account` : ''}${rejected ? `; ${rejected} messages were not recognized` : ''}.`
    );
    if ((additions.length || matchedExisting) && !unmapped && !rejected) setBankSmsText('');
  };

  if (!visible.length) {
    return (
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
            <button type="button" className="fc-panel-edit-btn" onClick={() => openEdit(activeAccount)}>
              <Pencil size={14} />
              <span>{text(c('تعديل الحساب', 'Edit account'))}</span>
            </button>
          </div>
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
          {activeAccount.kind === 'bank' && activeAccount.currency === 'KWD' && (
            <div className="fc-panel" style={{ marginBottom: 16 }}>
              <div className="fc-panel-head">
                <div>
                  <h2>{text(c('استيراد الرسائل', 'Import messages'))}</h2>
                  <p className="fc-panel-sub">
                    {text(
                      c(
                        'الصق رسائل وربة النصية هنا. راجعها قبل استيراد الحركات.',
                        'Paste your Warba bank SMS messages here. Review them before importing.'
                      )
                    )}
                  </p>
                </div>
              </div>
              <textarea
                value={bankSmsText}
                onChange={event => {
                  setBankSmsText(event.target.value);
                  setBankSmsFeedback('');
                }}
                rows={5}
                placeholder={text(c('الصق رسائل وربة هنا...', 'Paste Warba SMS messages here...'))}
                aria-label={text(c('رسائل البنك', 'Bank messages'))}
                style={{
                  width: '100%',
                  minHeight: 112,
                  resize: 'vertical',
                  boxSizing: 'border-box',
                  padding: 12,
                  borderRadius: 12,
                  border: '1px solid var(--aw-border, #d8d0d5)',
                  background: 'var(--aw-surface, #fff)',
                  color: 'inherit',
                  font: 'inherit',
                  marginTop: 10,
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <button
                  type="button"
                  className="aw-commitment-btn"
                  onClick={async () => {
                    try {
                      if (!navigator.clipboard?.readText) throw new Error('clipboard-unavailable');
                      const pasted = await navigator.clipboard.readText();
                      if (!pasted.trim()) {
                        setBankSmsFeedback(text(c('الحافظة فارغة. انسخ رسالة البنك أولاً.', 'Clipboard is empty. Copy the bank message first.')));
                        return;
                      }
                      setBankSmsText(previous => (previous.trim() ? previous + '\n\n' + pasted.trim() : pasted.trim()));
                      setBankSmsFeedback(
                        text(
                          c(
                            'تم لصق نص الحافظة. راجعه ثم اضغط تحليل وإضافة الحركات.',
                            'Clipboard text pasted. Review it, then tap Analyze & import transactions.'
                          )
                        )
                      );
                    } catch {
                      setBankSmsFeedback(
                        text(
                          c(
                            'لم تسمح iOS بقراءة الحافظة تلقائياً. اضغط داخل مربع الرسائل ثم اختر لصق.',
                            'iOS did not allow automatic clipboard access. Tap the message box and choose Paste.'
                          )
                        )
                      );
                    }
                  }}
                >
                  {text(c('لصق من الحافظة', 'Paste from clipboard'))}
                </button>
                <button type="button" className="aw-primary" onClick={importWarbaMessages}>
                  <Upload size={16} />
                  {text(c('استيراد الرسائل', 'Import messages'))}
                </button>
              </div>
              {bankSmsFeedback && (
                <p className="fc-panel-sub" role="status" aria-live="polite" style={{ marginTop: 10 }}>
                  {bankSmsFeedback}
                </p>
              )}
            </div>
          )}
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
              <div className="fc-table-wrap">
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
                      const displayAmount = isIncomingTransfer ? move.convertedAmount || move.amount : move.amount;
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
                          <td>{move.date || '—'}</td>
                          <td>
                            <div>{move.title || move.category || '—'}</div>
                            {subMeta && <small className="aw-footnote">{subMeta}</small>}
                          </td>
                          <td>{pendingLabel + kindLabel}</td>
                          <td className={isDebit ? 'fc-amt-out' : 'fc-amt-in'} dir="ltr">
                            {(isDebit ? '− ' : '+ ') + formatCardMoney(parseFlexibleNumber(displayAmount || 0), displayCurrency)}
                          </td>
                          <td>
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
    </>
  );
}
