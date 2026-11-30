import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, CreditCard, Plus, Trash2 } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  allocateKfhCardPayment,
  isCardFeeRecord,
  readCreditCardStore,
  reverseCreditCardMove,
  sumMoneyValues,
  type FinanceRecord,
} from '../../../domain/finance-selectors';
import { appendAuditEntries, AUDIT_LOG_KEY, buildWorkspaceAuditEntries, readAuditLog } from '../../../lib/audit-log';
import { recordDeletedIds } from '../../../lib/cloud-sync';
import { CARD_COMMITMENT_PREFIX, CREDIT_CARDS_KEY, STORAGE_KEY } from '../constants';
import { readActiveCardPlanRows, syncCardFeeCommitments, updateCardCommitments } from '../storage';
import { creditCardBrand, formatCardMoney, today } from '../utils';
import type { CreditCardAccount, CreditCardMove, Lang, RecordItem } from '../types';

export function CreditCardsPanel({ language }: { language: Lang }) {
  const CARD_FORM_DRAFT_KEY = 'aamaly-credit-card-form-draft-v1';
  const savedCardForm = (() => {
    try {
      return JSON.parse(localStorage.getItem(CARD_FORM_DRAFT_KEY) || '{}') as Partial<{
        selected: string;
        showAddCard: boolean;
        newCardName: string;
        newCardLimit: string;
        newCardRepayment: 'full' | 'capped';
        newCardMonthlyCap: string;
        newCardAnnualFee: string;
        newCardMonthlyFee: string;
        newCardAnnualFeeMonth: string;
        newCardOneTimeFee: string;
        newCardOneTimeFeeDate: string;
        scheduleAmount: string;
        scheduleMonths: string;
        scheduleInterest: string;
        moveKind: 'purchase' | 'payment';
        paymentAccountId: string;
        amount: string;
        date: string;
        note: string;
      }>;
    } catch {
      return {};
    }
  })();
  const rtl = language === 'ar';
  const text = (ar: string, en: string) => (rtl ? ar : en);
  const [cards, setCards] = useState<CreditCardAccount[]>(() => {
    try {
      const raw = localStorage.getItem(CREDIT_CARDS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed?.cards)
        ? (parsed.cards as CreditCardAccount[]).map(card => ({
            ...card,
            monthlyCap: card.monthlyCap ?? 0,
            monthlyFee: card.monthlyFee ?? 0,
            annualFee: card.annualFee ?? 0,
            annualFeeMonth:
              creditCardBrand(card) === 'kfh' && Number(card.annualFee) === 25 && Number(card.annualFeeMonth) === 1
                ? 2
                : (card.annualFeeMonth ?? 2),
            active: card.active !== false,
          }))
        : [];
    } catch {
      return [];
    }
  });
  const [moves, setMoves] = useState<CreditCardMove[]>(() => {
    try {
      const raw = localStorage.getItem(CREDIT_CARDS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed?.moves) ? parsed.moves : [];
    } catch {
      return [];
    }
  });
  const [selected, setSelected] = useState(savedCardForm.selected || '');
  const [showAddCard, setShowAddCard] = useState(savedCardForm.showAddCard === true);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [newCardName, setNewCardName] = useState(savedCardForm.newCardName || '');
  const [newCardLimit, setNewCardLimit] = useState(savedCardForm.newCardLimit || '');
  const [newCardRepayment, setNewCardRepayment] = useState<'full' | 'capped'>(savedCardForm.newCardRepayment || 'full');
  const [newCardMonthlyCap, setNewCardMonthlyCap] = useState(savedCardForm.newCardMonthlyCap || '');
  const [newCardAnnualFee, setNewCardAnnualFee] = useState(savedCardForm.newCardAnnualFee || '0');
  const [newCardMonthlyFee, setNewCardMonthlyFee] = useState(savedCardForm.newCardMonthlyFee || '0');
  const [newCardAnnualFeeMonth, setNewCardAnnualFeeMonth] = useState(savedCardForm.newCardAnnualFeeMonth || '2');
  const [newCardOneTimeFee, setNewCardOneTimeFee] = useState(savedCardForm.newCardOneTimeFee || '0');
  const [newCardOneTimeFeeDate, setNewCardOneTimeFeeDate] = useState(savedCardForm.newCardOneTimeFeeDate || today());
  const [closeChoice, setCloseChoice] = useState<CreditCardAccount | null>(null);
  const [scheduleAmount, setScheduleAmount] = useState(savedCardForm.scheduleAmount || '');
  const [scheduleMonths, setScheduleMonths] = useState(savedCardForm.scheduleMonths || '3');
  const [scheduleInterest, setScheduleInterest] = useState(savedCardForm.scheduleInterest || '0');
  const [moveKind, setMoveKind] = useState<'purchase' | 'payment'>(savedCardForm.moveKind || 'purchase');
  const [paymentAccountId, setPaymentAccountId] = useState(savedCardForm.paymentAccountId || '');
  const [amount, setAmount] = useState(savedCardForm.amount || '');
  const [date, setDate] = useState(savedCardForm.date || today());
  const [note, setNote] = useState(savedCardForm.note || '');
  const [notice, setNotice] = useState('');
  const [planRevision, setPlanRevision] = useState(0);
  const skipCardStoreWriteRef = useRef(false);
  const previousCardStoreRef = useRef({ cards, moves });
  useEffect(() => {
    const refreshFromCloud = () => {
      const latest = readCreditCardStore();
      skipCardStoreWriteRef.current = true;
      setCards(latest.cards as CreditCardAccount[]);
      setMoves(latest.moves as CreditCardMove[]);
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
  }, []);
  useEffect(() => {
    if (skipCardStoreWriteRef.current) {
      skipCardStoreWriteRef.current = false;
      previousCardStoreRef.current = { cards, moves };
      return;
    }
    try {
      const auditEntries = buildWorkspaceAuditEntries(
        { cards: previousCardStoreRef.current.cards, moves: previousCardStoreRef.current.moves },
        { cards, moves } as unknown as Record<string, unknown>
      );
      if (auditEntries.length) localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(appendAuditEntries(readAuditLog(), auditEntries)));
      previousCardStoreRef.current = { cards, moves };
      localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({ cards, moves }));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    } catch {
      setNotice(text('تعذر حفظ بيانات البطاقات على الجهاز.', 'Could not save card data on this device.'));
    }
  }, [cards, moves]);
  useEffect(() => {
    if (!cards.length) {
      if (selected) setSelected('');
      return;
    }
    if (!selected || !cards.some(card => card.id === selected)) {
      setSelected(cards[0].id);
    }
  }, [cards, selected]);
  useEffect(() => {
    syncCardFeeCommitments(cards);
  }, [cards]);
  useEffect(() => {
    try {
      localStorage.setItem(
        CARD_FORM_DRAFT_KEY,
        JSON.stringify({
          selected,
          showAddCard,
          newCardName,
          newCardLimit,
          newCardRepayment,
          newCardMonthlyCap,
          newCardAnnualFee,
          newCardMonthlyFee,
          newCardAnnualFeeMonth,
          newCardOneTimeFee,
          newCardOneTimeFeeDate,
          scheduleAmount,
          scheduleMonths,
          scheduleInterest,
          moveKind,
          paymentAccountId,
          amount,
          date,
          note,
        })
      );
    } catch {
      /* Card form drafts must not block card data saves. */
    }
  }, [
    selected,
    showAddCard,
    newCardName,
    newCardLimit,
    newCardRepayment,
    newCardMonthlyCap,
    newCardAnnualFee,
    newCardMonthlyFee,
    newCardAnnualFeeMonth,
    newCardOneTimeFee,
    newCardOneTimeFeeDate,
    scheduleAmount,
    scheduleMonths,
    scheduleInterest,
    moveKind,
    paymentAccountId,
    amount,
    date,
    note,
  ]);
  const balanceFor = (id: string) =>
    sumMoneyValues(moves.filter(m => m.cardId === id).map(m => (m.kind === 'purchase' ? m.amount : -m.amount)));
  const fmt = (n: number) => formatCardMoney(n, 'KWD');
  const submitMove = (e: FormEvent) => {
    e.preventDefault();
    const value = parseFlexibleNumber(amount);
    const card = cards.find(c => c.id === selected);
    if (!card || card.active === false) {
      setNotice(text('البطاقة مغلقة. أعد تفعيلها قبل تسجيل حركة.', 'This card is closed. Reactivate it before recording activity.'));
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setNotice(text('أدخل مبلغًا صحيحًا.', 'Enter a valid amount.'));
      return;
    }
    const outstanding = Math.max(0, balanceFor(card.id));
    if (moveKind === 'purchase' && value > card.limit - outstanding + 0.0001) {
      setNotice(text('المبلغ يتجاوز المتاح من الحد الائتماني.', 'Amount exceeds the available credit limit.'));
      return;
    }
    if (moveKind === 'payment' && value > outstanding + 0.0001) {
      setNotice(text('مبلغ السداد أكبر من المديونية الحالية.', 'Payment exceeds the current outstanding balance.'));
      return;
    }
    const accounts = (() => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        return (Array.isArray(data.money) ? data.money : []).filter(
          (row: RecordItem) => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.currency === 'KWD'
        );
      } catch {
        return [];
      }
    })();
    const fundingAccount = moveKind === 'payment' ? accounts.find((row: RecordItem) => row.id === paymentAccountId) : undefined;
    if (moveKind === 'payment' && !fundingAccount) {
      setNotice(text('اختار الحساب البنكي أو الكاش الذي تم السداد منه.', 'Choose the bank account or cash wallet used for this payment.'));
      return;
    }
    const moveId = 'cc-' + Date.now();
    const move: CreditCardMove = {
      id: moveId,
      cardId: card.id,
      kind: moveKind,
      amount: value,
      date,
      note: note.trim(),
      updatedAt: new Date().toISOString(),
      ...(fundingAccount ? { accountId: fundingAccount.id } : {}),
    };
    if (moveKind === 'payment' && fundingAccount) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        const ledger = Array.isArray(data.money) ? data.money : [];
        const expense: RecordItem = {
          id: 'card-payment-' + moveId,
          sourceCardMoveId: moveId,
          sourceCardId: card.id,
          title: 'سداد ' + card.bank,
          amount: value.toFixed(3),
          currency: 'KWD',
          date,
          status: 'completed',
          details: 'سداد بطاقة ائتمانية · ' + (note.trim() || card.bank),
          related: card.bank,
          kind: 'expense',
          category: 'سداد بطاقة ائتمانية',
          accountId: fundingAccount.id,
          accountName: fundingAccount.title,
        };
        data.money = [expense, ...ledger];
        const allocation = allocateKfhCardPayment(
          Array.isArray(data.commitments) ? (data.commitments as RecordItem[]) : [],
          CARD_COMMITMENT_PREFIX + card.id + ':',
          value,
          date,
          fundingAccount.id
        );
        data.commitments = allocation.nextCommitments;
        move.kfhAllocations = allocation.allocations;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        window.dispatchEvent(new Event('aamaly-workspace-updated'));
      } catch {
        setNotice(
          text(
            'تم إيقاف تسجيل السداد لأن ربطه بالحساب لم يكتمل. لم تُسجل حركة البطاقة.',
            'Payment was not recorded because the linked account update failed.'
          )
        );
        return;
      }
    }
    setMoves(prev => [move, ...prev]);
    setAmount('');
    setNote('');
    setDate(today());
    setPaymentAccountId('');
    setNotice(text('تم تسجيل الحركة بنجاح.', 'Transaction recorded.'));
  };
  const removeMove = (id: string) => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const workspace = raw ? (JSON.parse(raw) as Record<string, RecordItem[]>) : {};
      const reversed = reverseCreditCardMove(moves, workspace, id);
      recordDeletedIds([id, 'card-payment-' + id]);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reversed.nextWorkspaceData));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setMoves(reversed.nextMoves);
      setNotice(
        text(
          'تم حذف الحركة وعكس السداد المرتبط بها إن وجد.',
          'The card movement was removed and its linked payment was reversed when applicable.'
        )
      );
    } catch {
      setNotice(
        text(
          'تعذر عكس الحركة. لم يتم حذفها حتى لا تتعارض الأرصدة.',
          'Could not reverse this movement. It was not deleted to avoid inconsistent balances.'
        )
      );
    }
  };
  const warbaSchedule = (() => {
    const monthKey = today().slice(0, 7);
    const sorted = moves
      .filter(move => move.cardId === 'warba-credit')
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));
    let balance = sumMoneyValues(
      sorted.filter(move => move.date.slice(0, 7) < monthKey).map(move => (move.kind === 'purchase' ? move.amount : -move.amount))
    );
    balance = Math.max(0, balance);
    const [year, month] = monthKey.split('-').map(Number);
    return Array.from({ length: 12 }, (_, index) => {
      const d = new Date(year, month - 1 + index, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const activity = sorted.filter(move => move.date.slice(0, 7) === key);
      const purchases = sumMoneyValues(activity.filter(move => move.kind === 'purchase').map(move => move.amount));
      const paid = sumMoneyValues(activity.filter(move => move.kind === 'payment').map(move => move.amount));
      const opening = balance;
      const card = cards.find(item => item.id === 'warba-credit');
      const monthlyCap = Math.max(0, Number(card?.monthlyCap) || 0);
      const due = Math.min(Math.max(0, sumMoneyValues([opening, purchases])), monthlyCap);
      const remaining = Math.max(0, sumMoneyValues([due, -paid]));
      const projectedPayment = key === monthKey ? paid : Math.max(paid, due);
      balance = Math.max(0, sumMoneyValues([opening, purchases, -projectedPayment]));
      return { month: key, opening, purchases, due, paid, remaining, closing: balance };
    });
  })();
  return (
    <section className="aw-section fc-section" dir={rtl ? 'rtl' : 'ltr'}>
      <header className="fc-header">
        <div className="fc-header-copy">
          <span className="fc-eyebrow">{text('إدارة البطاقات الائتمانية', 'CREDIT CARD MANAGEMENT')}</span>
          <h1>{text('الفيز', 'Credit cards')}</h1>
          <p>{text('تابع الحد الائتماني والمستخدم والمتاح ومواعيد السداد والرسوم.', 'Track credit limits, usage, available credit, repayments and fees.')}</p>
        </div>
        <button
          type="button"
          className="fc-add-btn"
          onClick={() => {
            setEditingCardId(null);
            setNewCardName('');
            setNewCardLimit('');
            setNewCardRepayment('full');
            setNewCardMonthlyCap('');
            setNewCardMonthlyFee('0');
            setNewCardAnnualFee('0');
            setNewCardAnnualFeeMonth('2');
            setNewCardOneTimeFee('0');
            setNewCardOneTimeFeeDate(today());
            setShowAddCard(true);
          }}
        >
          <Plus size={16} />
          <span>{text('إضافة فيزا', 'Add credit card')}</span>
        </button>
      </header>

      {showAddCard && (
        <div
          className="fc-modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setShowAddCard(false);
          }}
        >
          <form
            className="fc-panel"
            role="dialog"
            aria-modal="true"
            onSubmit={event => {
              event.preventDefault();
              const limit = Number(newCardLimit);
              const annualFee = Number(newCardAnnualFee);
              const monthlyFee = Number(newCardMonthlyFee);
              const annualFeeMonth = Number(newCardAnnualFeeMonth);
              const oneTimeFee = Number(newCardOneTimeFee);
              const cap = Number(newCardMonthlyCap || 0);
              if (
                !newCardName.trim() ||
                !Number.isFinite(limit) ||
                limit <= 0 ||
                !Number.isFinite(annualFee) ||
                annualFee < 0 ||
                !Number.isFinite(monthlyFee) ||
                monthlyFee < 0 ||
                !Number.isFinite(oneTimeFee) ||
                oneTimeFee < 0 ||
                !/^\d{4}-\d{2}-\d{2}$/.test(newCardOneTimeFeeDate) ||
                !Number.isInteger(annualFeeMonth) ||
                annualFeeMonth < 0 ||
                annualFeeMonth > 12 ||
                (newCardRepayment === 'capped' && (!Number.isFinite(cap) || cap <= 0))
              ) {
                setNotice(text('راجع بيانات البطاقة.', 'Check the card details.'));
                return;
              }
              const existingCard = editingCardId ? cards.find(item => item.id === editingCardId) : undefined;
              const id = existingCard?.id || 'card-' + Date.now();
              const card: CreditCardAccount = {
                ...existingCard,
                id,
                bank: newCardName.trim(),
                limit,
                repayment: newCardRepayment,
                monthlyCap: newCardRepayment === 'capped' ? cap : 0,
                monthlyFee,
                annualFee,
                annualFeeMonth,
                oneTimeFee,
                oneTimeFeeDate: newCardOneTimeFeeDate,
                active: existingCard?.active !== false,
                updatedAt: new Date().toISOString(),
              };
              setCards(prev => (existingCard ? prev.map(item => (item.id === id ? card : item)) : [...prev, card]));
              setSelected(id);
              setNewCardName('');
              setNewCardLimit('');
              setNewCardMonthlyCap('');
              setNewCardAnnualFee('0');
              setNewCardMonthlyFee('0');
              setNewCardAnnualFeeMonth('2');
              setNewCardOneTimeFee('0');
              setNewCardOneTimeFeeDate(today());
              setNewCardRepayment('full');
              setEditingCardId(null);
              setShowAddCard(false);
              setNotice(text(existingCard ? 'تم تحديث بيانات البطاقة.' : 'تمت إضافة البطاقة.', existingCard ? 'Card details updated.' : 'Card added.'));
            }}
          >
            <div className="fc-panel-head">
              <h2>{text(editingCardId ? 'تعديل بيانات الفيزا' : 'إضافة فيزا جديدة', editingCardId ? 'Edit credit card' : 'Add a credit card')}</h2>
              <button type="button" className="fc-panel-edit-btn" onClick={() => setShowAddCard(false)}>
                {text('إغلاق', 'Close')}
              </button>
            </div>
            <label className="fc-field">
              <span>{text('اسم البنك / البطاقة', 'Bank / card name')}</span>
              <input required value={newCardName} onChange={event => setNewCardName(event.target.value)} />
            </label>
            <label className="fc-field">
              <span>{text('الحد الائتماني (د.ك)', 'Credit limit (KWD)')}</span>
              <input required type="number" min="0.001" step="0.001" value={newCardLimit} onChange={event => setNewCardLimit(event.target.value)} />
            </label>
            <label className="fc-field">
              <span>{text('طريقة السداد', 'Repayment method')}</span>
              <select value={newCardRepayment} onChange={event => setNewCardRepayment(event.target.value as 'full' | 'capped')}>
                <option value="full">{text('كامل المديونية', 'Full balance')}</option>
                <option value="capped">{text('حد أقصى شهري', 'Monthly cap')}</option>
              </select>
            </label>
            {newCardRepayment === 'capped' && (
              <label className="fc-field">
                <span>{text('قيمة السداد الشهري', 'Monthly repayment cap')}</span>
                <input required type="number" min="0.001" step="0.001" value={newCardMonthlyCap} onChange={event => setNewCardMonthlyCap(event.target.value)} />
              </label>
            )}
            <label className="fc-field">
              <span>{text('المصروفات الشهرية المتكررة (د.ك)', 'Recurring monthly expenses (KWD)')}</span>
              <input type="number" min="0" step="0.001" value={newCardMonthlyFee} onChange={event => setNewCardMonthlyFee(event.target.value)} />
              <small>{text('تتوقع لمدة 12 شهرًا وتتجدد تلقائيًا طالما البطاقة نشطة.', 'Forecast for 12 months and renew automatically while the card remains active.')}</small>
            </label>
            <label className="fc-field">
              <span>{text('مصروفات دفعة واحدة (د.ك)', 'One-time expense (KWD)')}</span>
              <input type="number" min="0" step="0.001" value={newCardOneTimeFee} onChange={event => setNewCardOneTimeFee(event.target.value)} />
            </label>
            <label className="fc-field">
              <span>{text('تاريخ استحقاق الدفعة الواحدة', 'One-time expense due date')}</span>
              <input type="date" value={newCardOneTimeFeeDate} onChange={event => setNewCardOneTimeFeeDate(event.target.value)} />
            </label>
            <label className="fc-field">
              <span>{text('المصروفات السنوية (د.ك)', 'Annual expenses (KWD)')}</span>
              <input type="number" min="0" step="0.001" value={newCardAnnualFee} onChange={event => setNewCardAnnualFee(event.target.value)} />
            </label>
            <label className="fc-field">
              <span>{text('شهر استحقاق المصروفات السنوية', 'Annual expense month')}</span>
              <select value={newCardAnnualFeeMonth} onChange={event => setNewCardAnnualFeeMonth(event.target.value)}>
                <option value="0">{text('غير محدد', 'Not specified')}</option>
                {Array.from({ length: 12 }, (_, index) => (
                  <option key={index + 1} value={String(index + 1)}>
                    {new Date(2026, index, 1).toLocaleString(rtl ? 'ar-KW' : 'en-US', { month: 'long' })}
                  </option>
                ))}
              </select>
            </label>
            <div className="fc-modal-actions">
              <button type="submit" className="fc-submit-btn">
                <Plus size={16} />
                {text(editingCardId ? 'حفظ التعديلات' : 'حفظ وإضافة البطاقة', editingCardId ? 'Save changes' : 'Save card')}
              </button>
            </div>
          </form>
        </div>
      )}

      {cards.length === 0 ? (
        <div className="fc-panel fc-empty-cards" role="status">
          <h2>{text('لا توجد بطاقات ائتمانية', 'No credit cards yet')}</h2>
          <p>
            {text(
              'تم حذف البطاقة وسجلاتها المرتبطة. أضف بطاقة جديدة لبدء تسجيل المشتريات والسداد ومتابعة الأقساط.',
              'The card and its linked records were deleted. Add a new card to record purchases, repayments and installment plans.'
            )}
          </p>
          {notice && <p className="aw-notice">{notice}</p>}
          <button type="button" className="fc-add-btn" onClick={() => setShowAddCard(true)}>
            <Plus size={16} />
            <span>{text('إضافة فيزا جديدة', 'Add a credit card')}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="fc-carousel" role="list" aria-label={text('البطاقات الائتمانية', 'Credit cards')}>
            {cards.map(card => {
              const outstanding = Math.max(0, balanceFor(card.id));
              const available = Math.max(0, card.limit - outstanding);
              const isActive = card.active !== false;
              const activePlanRows = readActiveCardPlanRows(card.id);
              const scheduledPrincipal = Math.min(
                outstanding,
                sumMoneyValues(activePlanRows.map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0)))
              );
              const currentMonth = today().slice(0, 7);
              const scheduledDueThisMonth = sumMoneyValues(
                activePlanRows
                  .filter(row => String(row.date || '').slice(0, 7) === currentMonth)
                  .map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0))
              );
              const due = Math.max(0, outstanding - scheduledPrincipal) + scheduledDueThisMonth;
              const brand = creditCardBrand(card);
              const isKfh = brand === 'kfh';
              const isWarba = brand === 'warba';
              const isSelected = selected === card.id;
              const usedPct = card.limit > 0 ? Math.min(100, (outstanding / card.limit) * 100) : 0;
              const annualMonth =
                card.annualFeeMonth > 0
                  ? new Date(2026, card.annualFeeMonth - 1, 1).toLocaleString(rtl ? 'ar-KW' : 'en-US', { month: 'long' })
                  : text('غير محدد', 'Not specified');
              const feeText =
                text('رسوم شهرية: ', 'Monthly fee: ') +
                fmt(card.monthlyFee) +
                ' · ' +
                text('رسوم سنوية: ', 'Annual fee: ') +
                fmt(card.annualFee) +
                ' · ' +
                text('شهر الاستحقاق: ', 'Due month: ') +
                annualMonth;

              return (
                <article
                  key={card.id}
                  role="listitem"
                  className={`fc-widget fc-visa-widget${isSelected ? ' is-selected' : ''}${!isActive ? ' is-card-closed' : ''}`}
                  onClick={() => setSelected(card.id)}
                >
                  <div className="fc-widget-head">
                    <div className="fc-widget-identity">
                      <span className="fc-widget-icon fc-visa-icon">
                        <CreditCard size={17} />
                      </span>
                      <div>
                        <h2>{card.bank}</h2>
                        <p>
                          {text(isActive ? 'بطاقة ائتمانية · نشطة' : 'بطاقة مغلقة', isActive ? 'Credit card · Active' : 'Card closed')} ·{' '}
                          {isKfh ? 'KFH' : isWarba ? 'Mastercard World' : text('ائتمانية', 'Credit')}
                        </p>
                      </div>
                    </div>
                    <span className="fc-widget-currency">KWD</span>
                  </div>
                  <div className="fc-widget-primary">
                    <span>{text('السداد المطلوب', 'Repayment due')}</span>
                    <strong dir="ltr">{fmt(due)}</strong>
                  </div>
                  <div className="fc-widget-stats fc-visa-stats">
                    <div>
                      <span>{text('الحد الائتماني', 'Credit limit')}</span>
                      <strong dir="ltr">{fmt(card.limit)}</strong>
                    </div>
                    <div>
                      <span>{text('المتاح', 'Available')}</span>
                      <strong dir="ltr">{fmt(available)}</strong>
                    </div>
                    <div>
                      <span>{text('المستخدم', 'Used')}</span>
                      <strong dir="ltr">{fmt(outstanding)}</strong>
                    </div>
                  </div>
                  <div className="fc-widget-usage" aria-label={text('نسبة استخدام الحد الائتماني', 'Credit utilization')}>
                    <span style={{ width: `${Math.max(0, Math.min(100, usedPct))}%` }} />
                  </div>
                  <div className="fc-widget-foot">
                    <span>
                      {feeText}
                      {Number(card.annualFeeMonth) === Number(currentMonth) && card.annualFee > 0
                        ? ' · ' + text('مستحقة هذا الشهر', 'due this month')
                        : ''}
                    </span>
                    <div className="fc-widget-actions">
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setEditingCardId(card.id);
                          setNewCardName(card.bank);
                          setNewCardLimit(String(card.limit));
                          setNewCardRepayment(card.repayment);
                          setNewCardMonthlyCap(String(card.monthlyCap || ''));
                          setNewCardMonthlyFee(String(card.monthlyFee || 0));
                          setNewCardAnnualFee(String(card.annualFee || 0));
                          setNewCardAnnualFeeMonth(String(card.annualFeeMonth || 0));
                          setNewCardOneTimeFee(String(card.oneTimeFee || 0));
                          setNewCardOneTimeFeeDate(card.oneTimeFeeDate || today());
                          setShowAddCard(true);
                        }}
                      >
                        {text('تعديل البيانات', 'Edit')}
                      </button>
                      <button
                        type="button"
                        className={isSelected ? 'is-selected' : ''}
                        onClick={e => {
                          e.stopPropagation();
                          setSelected(card.id);
                        }}
                      >
                        {!isActive ? text('مغلقة', 'Closed') : isSelected ? text('محدد', 'Selected') : text('تسجيل حركة', 'Record activity')}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {cards.length > 1 && (
            <div className="fc-dots" role="tablist" aria-label={text('التبديل بين البطاقات', 'Switch credit cards')}>
              {cards.map(card => (
                <button
                  key={card.id}
                  type="button"
                  role="tab"
                  aria-selected={selected === card.id}
                  aria-label={card.bank}
                  className={'fc-dot' + (selected === card.id ? ' is-active' : '')}
                  onClick={() => setSelected(card.id)}
                />
              ))}
            </div>
          )}

          <div className="fc-lower">
            <form className="fc-panel fc-form-panel" onSubmit={submitMove}>
              <h2>{text('تسجيل مشتريات أو سداد', 'Record purchase or repayment')}</h2>
              <div className="fc-seg-switch" role="tablist" aria-label={text('نوع الحركة', 'Transaction type')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={moveKind === 'purchase'}
                  className={moveKind === 'purchase' ? 'is-active' : ''}
                  onClick={() => setMoveKind('purchase')}
                >
                  {text('مشتريات / استخدام', 'Purchase / charge')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={moveKind === 'payment'}
                  className={moveKind === 'payment' ? 'is-active' : ''}
                  onClick={() => setMoveKind('payment')}
                >
                  {text('سداد مديونية', 'Repayment')}
                </button>
              </div>
              <div className="fc-form-grid">
                <label className="fc-field">
                  <span>{text('البطاقة', 'Card')}</span>
                  <select value={selected} onChange={e => setSelected(e.target.value)}>
                    {cards.map(card => (
                      <option key={card.id} value={card.id}>
                        {card.bank}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="fc-field">
                  <span>{text('المبلغ (KWD)', 'Amount (KWD)')}</span>
                  <input
                    required
                    type="number"
                    inputMode="decimal"
                    min="0.001"
                    step="0.001"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    placeholder="0.000"
                  />
                </label>
              </div>
              {moveKind === 'payment' && (
                <label className="fc-field">
                  <span>{text('السداد من حساب / كاش', 'Pay from bank / cash')}</span>
                  <select required value={paymentAccountId} onChange={e => setPaymentAccountId(e.target.value)}>
                    <option value="">{text('اختر الحساب الذي خرج منه المبلغ', 'Select the funding account')}</option>
                    {(() => {
                      try {
                        const raw = localStorage.getItem(STORAGE_KEY);
                        const data = raw ? JSON.parse(raw) : {};
                        return (Array.isArray(data.money) ? data.money : [])
                          .filter((row: RecordItem) => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.currency === 'KWD')
                          .map((row: RecordItem) => (
                            <option key={row.id} value={row.id}>
                              {row.title} · {row.currency}
                            </option>
                          ));
                      } catch {
                        return null;
                      }
                    })()}
                  </select>
                </label>
              )}
              <div className="fc-form-grid">
                <label className="fc-field">
                  <span>{text('التاريخ', 'Date')}</span>
                  <input type="date" value={date} onChange={e => setDate(e.target.value)} />
                </label>
                <label className="fc-field">
                  <span>{text('البيان (اختياري)', 'Note (optional)')}</span>
                  <input value={note} onChange={e => setNote(e.target.value)} placeholder={text('مثال: مشتريات سوبرماركت', 'e.g. Groceries')} />
                </label>
              </div>
              {notice && (
                <p className="aw-notice" role="status">
                  {notice}
                </p>
              )}
              <button className="fc-submit-btn" type="submit">
                <Check size={16} strokeWidth={2.4} />
                <span>{text('حفظ الحركة', 'Save transaction')}</span>
              </button>
            </form>

            <aside className="fc-panel fc-rules-panel">
              <h2>{text('قواعد السداد', 'Repayment rules')}</h2>
              {cards.filter(card => card.active !== false).length === 0 ? (
                <p>{text('أضف بطاقة لعرض قواعد السداد الخاصة بها.', 'Add a card to see its repayment rules.')}</p>
              ) : (
                cards
                  .filter(card => card.active !== false)
                  .map(card => {
                    const brand = creditCardBrand(card);
                    const monthlyCap = Math.max(0, Number(card.monthlyCap) || 0);
                    const monthlyFee = Math.max(0, Number(card.monthlyFee) || 0);
                    const annualFee = Math.max(0, Number(card.annualFee) || 0);
                    const annualMonth = Number(card.annualFeeMonth);
                    const dueMonth =
                      annualMonth >= 1 && annualMonth <= 12
                        ? new Date(2026, annualMonth - 1, 1).toLocaleString(rtl ? 'ar-KW' : 'en-US', { month: 'long' })
                        : '';
                    return (
                      <div className="fc-rule-item" key={card.id}>
                        <strong>{card.bank}</strong>
                        <p>
                          {text(
                            'الحد الائتماني: ' + fmt(Math.max(0, Number(card.limit) || 0)) + ' د.ك. ',
                            'Credit limit: ' + fmt(Math.max(0, Number(card.limit) || 0)) + ' KWD. '
                          )}
                          {brand === 'kfh'
                            ? text(
                                'يُحدد السداد من جدول الأقساط الذي تنشئه لهذه البطاقة، ويظهر كل قسط في شهر استحقاقه مع فصل أصل المبلغ عن الفوائد أو الرسوم البنكية.',
                                'Repayment follows the installment schedule created for this card. Each installment appears in its due month, separating principal from bank interest or fees.'
                              )
                            : card.repayment === 'capped'
                              ? text(
                                  'السداد الشهري لا يتجاوز الأقل من الرصيد القائم والحد الشهري المسجل (' + fmt(monthlyCap) + ' د.ك).',
                                  'Monthly repayment is limited to the lower of the outstanding balance and the registered monthly cap (' + fmt(monthlyCap) + ' KWD).'
                                )
                              : text('يتم سداد كامل الرصيد القائم للبطاقة.', 'The full outstanding card balance is repaid.')}
                          {monthlyFee > 0 ? ' ' + text('الرسوم الشهرية: ' + fmt(monthlyFee) + ' د.ك.', 'Monthly fee: ' + fmt(monthlyFee) + ' KWD.') : ''}
                          {annualFee > 0
                            ? ' ' +
                              text(
                                'الرسوم السنوية: ' + fmt(annualFee) + ' د.ك، تُسدد مرة واحدة' + (dueMonth ? ' في ' + dueMonth : '') + '.',
                                'Annual fee: ' + fmt(annualFee) + ' KWD, charged once' + (dueMonth ? ' in ' + dueMonth : '') + '.'
                              )
                            : ''}
                        </p>
                      </div>
                    );
                  })
              )}
            </aside>
          </div>

          <div className="fc-panel fc-rules-panel">
            <h2>{text('إدارة البطاقة وجدول السداد', 'Card management & repayment schedule')}</h2>
            <div className="fc-form-grid">
              <label className="fc-field">
                <span>{text('البطاقة', 'Card')}</span>
                <select value={selected} onChange={e => setSelected(e.target.value)}>
                  {cards.map(card => (
                    <option key={card.id} value={card.id}>
                      {card.bank}
                    </option>
                  ))}
                </select>
              </label>
              <label className="fc-field">
                <span>{text('حالة البطاقة', 'Card status')}</span>
                <button
                  type="button"
                  className="fc-submit-btn"
                  disabled={!cards.some(x => x.id === selected)}
                  onClick={() => {
                    const card = cards.find(x => x.id === selected);
                    if (card) setCloseChoice(card);
                  }}
                >
                  {text(cards.find(x => x.id === selected)?.active === false ? 'إعادة تفعيل البطاقة' : 'إغلاق البطاقة', 'Close / reactivate card')}
                </button>
              </label>
              <label className="fc-field">
                <span>{text('حذف البطاقة', 'Delete card')}</span>
                <button
                  type="button"
                  className="fc-submit-btn"
                  disabled={!cards.some(x => x.id === selected)}
                  onClick={() => {
                    const card = cards.find(x => x.id === selected);
                    if (!card) return;
                    if (
                      !window.confirm(
                        text(
                          'سيتم حذف البطاقة وحركاتها وجدول أقساطها والرسوم المستقبلية غير المسددة. هل تريد المتابعة؟',
                          'This deletes the card, its transactions, repayment schedule and unpaid future fees. Continue?'
                        )
                      )
                    )
                      return;
                    const deletedMoveIds = moves.filter(move => move.cardId === card.id).map(move => move.id);
                    const deletedIds = [card.id, ...deletedMoveIds];
                    setCards(prev => prev.filter(item => item.id !== card.id));
                    setMoves(prev => prev.filter(move => move.cardId !== card.id));
                    setSelected(cards.find(item => item.id !== card.id)?.id || '');
                    setCloseChoice(null);
                    try {
                      const raw = localStorage.getItem(STORAGE_KEY);
                      const all = raw ? JSON.parse(raw) : {};
                      const existingCommitments: RecordItem[] = Array.isArray(all.commitments) ? all.commitments : [];
                      const removedCommitmentIds = existingCommitments
                        .filter(
                          (row: RecordItem) => row.sourceCardId === card.id || row.related?.startsWith(CARD_COMMITMENT_PREFIX + card.id)
                        )
                        .map((row: RecordItem) => row.id);
                      deletedIds.push(...removedCommitmentIds);
                      all.commitments = existingCommitments.filter(
                        (row: RecordItem) => row.sourceCardId !== card.id && !row.related?.startsWith(CARD_COMMITMENT_PREFIX + card.id)
                      );
                      recordDeletedIds(deletedIds);
                      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
                      window.dispatchEvent(new Event('aamaly-workspace-updated'));
                    } catch {
                      recordDeletedIds(deletedIds);
                    }
                    setNotice(text('تم حذف البطاقة وسجلاتها المرتبطة.', 'Card and linked records deleted.'));
                  }}
                >
                  {text('حذف البطاقة نهائيًا', 'Delete card permanently')}
                </button>
              </label>
            </div>
            {selected === 'warba-credit' && (
              <div className="fc-form-grid">
                <button
                  type="button"
                  className="fc-submit-btn"
                  onClick={() => {
                    setCards(prev =>
                      prev.map(card =>
                        card.id === 'warba-credit'
                          ? { ...card, repaymentScheduleCreated: !card.repaymentScheduleCreated, updatedAt: new Date().toISOString() }
                          : card
                      )
                    );
                    setNotice(
                      text(
                        cards.find(card => card.id === 'warba-credit')?.repaymentScheduleCreated
                          ? 'تم إخفاء جدول السداد.'
                          : 'تم إنشاء جدول السداد.',
                        'Repayment schedule visibility updated.'
                      )
                    );
                  }}
                >
                  {text(
                    cards.find(card => card.id === 'warba-credit')?.repaymentScheduleCreated ? 'إخفاء جدول السداد' : 'إنشاء جدول السداد',
                    'Create / hide repayment schedule'
                  )}
                </button>
              </div>
            )}
            {cards.length > 0 &&
              (() => {
                const selectedCard = cards.find(item => item.id === selected);
                const selectedOutstanding = selectedCard ? Math.max(0, balanceFor(selectedCard.id)) : 0;
                const savedPlans = (() => {
                  void planRevision;
                  if (!selectedCard) return [];
                  try {
                    const raw = localStorage.getItem(STORAGE_KEY);
                    const allData = raw ? (JSON.parse(raw) as Record<string, RecordItem[]>) : {};
                    const rows = Array.isArray(allData.commitments) ? allData.commitments : [];
                    const planRows = rows.filter(
                      row =>
                        !isCardFeeRecord(row as unknown as FinanceRecord) &&
                        (row.sourceCardId === selectedCard.id ||
                          String(row.related || '').startsWith(CARD_COMMITMENT_PREFIX + selectedCard.id + ':')) &&
                        (String(row.related || '').includes(':card-repayment-plan:') ||
                          String(row.related || '').includes(':kfh-card-plan:') ||
                          String(row.scheduleId || '').startsWith('card-repayment-plan:') ||
                          String(row.scheduleId || '').startsWith('kfh-card-plan:'))
                    );
                    const groups = new Map<string, { key: string; rows: RecordItem[]; total: number; monthly: number; unpaidCount: number }>();
                    for (const row of planRows) {
                      const key = row.scheduleId || row.related || row.id;
                      const entry = groups.get(key) ?? { key, rows: [], total: 0, monthly: 0, unpaidCount: 0 };
                      const amt = parseFlexibleNumber(row.amount || 0);
                      entry.rows.push(row);
                      entry.total = sumMoneyValues([entry.total, amt]);
                      if (entry.monthly <= 0 && amt > 0) entry.monthly = amt;
                      if (row.status !== 'paid' && row.status !== 'completed') entry.unpaidCount += 1;
                      groups.set(key, entry);
                    }
                    return [...groups.values()];
                  } catch {
                    return [];
                  }
                })();
                const deleteCardPlan = (planKey: string) => {
                  try {
                    const raw = localStorage.getItem(STORAGE_KEY);
                    const allData = raw ? (JSON.parse(raw) as Record<string, RecordItem[]>) : {};
                    const rows = Array.isArray(allData.commitments) ? allData.commitments : [];
                    const toDelete = rows.filter(
                      row =>
                        (row.scheduleId || row.related || row.id) === planKey ||
                        row.scheduleId === planKey + ':fees' ||
                        String(row.related || '') === CARD_COMMITMENT_PREFIX + selected + ':' + planKey + ':fees'
                    );
                    const deleteIds = toDelete.map(row => row.id);
                    allData.commitments = rows.filter(row => !deleteIds.includes(row.id));
                    recordDeletedIds(deleteIds);
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(allData));
                    window.dispatchEvent(new Event('aamaly-workspace-updated'));
                    setPlanRevision(v => v + 1);
                    setNotice(
                      text(
                        'تم حذف جدول الأقساط للبطاقة وإزالته من جدول الراتب.',
                        'Card repayment schedule deleted and removed from the salary plan.'
                      )
                    );
                  } catch {
                    setNotice(text('تعذر حذف جدول الأقساط.', 'Could not delete the schedule.'));
                  }
                };
                return (
                  <>
                    {savedPlans.length > 0 && (
                      <div className="fc-saved-plans">
                        {savedPlans.map(plan => (
                          <div key={plan.key} className="fc-saved-plan-row">
                            <div className="fc-saved-plan-info">
                              <strong>
                                {text(
                                  `جدول تقسيط (${plan.rows.length} أقساط · القسط ${fmt(plan.monthly)})`,
                                  `Installment plan (${plan.rows.length} installments · ${fmt(plan.monthly)}/mo)`
                                )}
                              </strong>
                              <span>
                                {text(
                                  `الإجمالي: ${fmt(plan.total)} · غير المدفوع: ${plan.unpaidCount}`,
                                  `Total: ${fmt(plan.total)} · Unpaid: ${plan.unpaidCount}`
                                )}
                                {selectedOutstanding <= 0.0005
                                  ? ' · ' +
                                    text(
                                      'المستخدم على البطاقة صفر (مُعطّل تلقائياً في جدول الراتب)',
                                      'Card used balance is zero (automatically excluded from Salary Plan)'
                                    )
                                  : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="fc-row-del-btn"
                              onClick={() => deleteCardPlan(plan.key)}
                              title={text('حذف الجدول', 'Delete plan')}
                            >
                              <Trash2 size={15} />
                              <span>{text('حذف الجدول', 'Delete')}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <form
                      className="fc-form-grid"
                      onSubmit={e => {
                        e.preventDefault();
                        const card = cards.find(item => item.id === selected);
                        const value = Number(scheduleAmount);
                        const months = Math.max(1, Math.floor(Number(scheduleMonths)));
                        const interest = Number(scheduleInterest);
                        if (
                          !card ||
                          !Number.isFinite(value) ||
                          value <= 0 ||
                          !Number.isInteger(months) ||
                          months < 1 ||
                          months > 60 ||
                          !Number.isFinite(interest) ||
                          interest < 0
                        ) {
                          setNotice(text('راجع البطاقة ومبلغ وجدول السداد.', 'Check the card, amount and schedule.'));
                          return;
                        }
                        const currentUsed = Math.max(0, balanceFor(card.id));
                        if (currentUsed <= 0.0005) {
                          setNotice(
                            text(
                              'لا يوجد رصيد مستخدم على هذه البطاقة لتقسيطه حالياً (المستخدم: 0). سجّل حركة مشتريات أولاً.',
                              'There is no used balance on this card to schedule (Used: 0). Record a purchase first.'
                            )
                          );
                          return;
                        }
                        if (value > currentUsed + 0.0005) {
                          setNotice(
                            text(
                              'المبلغ المراد تقسيطه (' + fmt(value) + ') أكبر من الرصيد المستخدم الفعلي (' + fmt(currentUsed) + ').',
                              'Amount to schedule (' + fmt(value) + ') exceeds the actual used balance (' + fmt(currentUsed) + ').'
                            )
                          );
                          return;
                        }
                        try {
                          const raw = localStorage.getItem(STORAGE_KEY);
                          const all = raw ? JSON.parse(raw) : {};
                          const rows = Array.isArray(all.commitments) ? all.commitments : [];
                          const id = 'card-repayment-plan:' + card.id + ':' + Date.now();
                          const startDate = new Date(date + 'T12:00:00');
                          const startDay = startDate.getDate();
                          const principalInstallment = value / months;
                          const roundedPrincipal = Number(principalInstallment.toFixed(3));
                          const roundedFee = Number((interest / months).toFixed(3));
                          const generated = Array.from({ length: months }, (_, i) => {
                            const d = new Date(startDate);
                            d.setDate(1);
                            d.setMonth(d.getMonth() + i);
                            const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
                            d.setDate(Math.min(startDay, lastDay));
                            const dueDate = [
                              d.getFullYear(),
                              String(d.getMonth() + 1).padStart(2, '0'),
                              String(d.getDate()).padStart(2, '0'),
                            ].join('-');
                            const principalDue = i === months - 1 ? value - roundedPrincipal * (months - 1) : roundedPrincipal;
                            const feeDue = i === months - 1 ? interest - roundedFee * (months - 1) : roundedFee;
                            return [
                              {
                                id: id + ':' + i,
                                scheduleId: id,
                                title: 'أصل قسط فيزا ' + card.bank,
                                amount: principalDue.toFixed(3),
                                currency: 'KWD',
                                date: dueDate,
                                status: 'expected',
                                related: CARD_COMMITMENT_PREFIX + card.id + ':' + id,
                                category: 'سداد أصل بطاقات ائتمانية',
                                plannerType: 'commitment',
                                plannerCategory: 'أصل سداد بطاقة ائتمانية',
                                recurrence: 'once',
                                startDate: dueDate,
                                dueDay: d.getDate(),
                                priority: 'essential',
                                sourceCardId: card.id,
                                principalAmount: principalDue.toFixed(3),
                                feeAmount: '0.000',
                                details: 'أصل المبلغ فقط · القسط ' + (i + 1) + ' من ' + months,
                              },
                              ...(feeDue > 0
                                ? [
                                    {
                                      id: id + ':fee:' + i,
                                      scheduleId: id + ':fees',
                                      title: 'فوائد/رسوم خطة فيزا ' + card.bank,
                                      amount: feeDue.toFixed(3),
                                      currency: 'KWD',
                                      date: dueDate,
                                      status: 'expected',
                                      related: CARD_COMMITMENT_PREFIX + card.id + ':' + id + ':fees',
                                      category: 'رسوم بطاقات ائتمانية',
                                      plannerType: 'commitment',
                                      plannerCategory: 'رسوم خطة بطاقة',
                                      recurrence: 'once',
                                      startDate: dueDate,
                                      dueDay: d.getDate(),
                                      priority: 'important',
                                      sourceCardId: card.id,
                                      feeAmount: feeDue.toFixed(3),
                                      details: 'رسوم/فوائد الخطة منفصلة عن أصل القسط',
                                    },
                                  ]
                                : []),
                            ];
                          }).flat();
                          all.commitments = [...rows, ...generated];
                          localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
                          window.dispatchEvent(new Event('aamaly-workspace-updated'));
                          setPlanRevision(v => v + 1);
                          setNotice(
                            text(
                              'تم إنشاء جدول الأقساط للبطاقة وإضافته لخطة الراتب.',
                              'Installment schedule created and added to the salary plan.'
                            )
                          );
                          setScheduleAmount('');
                          setScheduleMonths('3');
                          setScheduleInterest('0');
                          setDate(today());
                        } catch {
                          setNotice(text('تعذر حفظ جدول الأقساط.', 'Could not save the schedule.'));
                        }
                      }}
                    >
                      <label className="fc-field">
                        <span>{text('المبلغ المراد تقسيطه (من المستخدم فقط)', 'Amount to schedule (from used balance)')}</span>
                        <input
                          required
                          type="number"
                          min="0.001"
                          step="0.001"
                          max={selectedOutstanding > 0 ? selectedOutstanding : undefined}
                          value={scheduleAmount}
                          onChange={e => setScheduleAmount(e.target.value)}
                          placeholder={selectedOutstanding > 0 ? selectedOutstanding.toFixed(3) : '0.000'}
                        />
                      </label>
                      <label className="fc-field">
                        <span>{text('عدد الشهور', 'Number of months')}</span>
                        <input required type="number" min="1" max="60" value={scheduleMonths} onChange={e => setScheduleMonths(e.target.value)} />
                      </label>
                      <label className="fc-field">
                        <span>
                          {text(
                            'إجمالي الفوائد/الرسوم البنكية (تُسجل كبند منفصل عن أصل القسط)',
                            'Total bank interest / fees (recorded separately from principal)'
                          )}
                        </span>
                        <input type="number" min="0" step="0.001" value={scheduleInterest} onChange={e => setScheduleInterest(e.target.value)} />
                      </label>
                      <label className="fc-field">
                        <span>{text('تاريخ أول قسط', 'First installment date')}</span>
                        <input type="date" value={date} onChange={e => setDate(e.target.value)} />
                      </label>
                      <button type="submit" className="fc-submit-btn">
                        {text('إنشاء جدول الأقساط', 'Create repayment schedule')}
                      </button>
                    </form>
                  </>
                );
              })()}
          </div>
          {closeChoice && (
            <div className="fc-modal-backdrop" role="presentation">
              <div className="fc-panel" role="dialog" aria-modal="true" aria-label={text('إدارة حالة البطاقة', 'Manage card status')}>
                <h2>
                  {text(closeChoice.active === false ? 'إعادة تفعيل البطاقة' : 'إغلاق البطاقة', closeChoice.active === false ? 'Reactivate card' : 'Close card')} ·{' '}
                  {closeChoice.bank}
                </h2>
                <p>
                  {text(
                    closeChoice.active === false
                      ? 'عند إعادة التفعيل، تستأنف المصروفات الشهرية والرسوم وفق إعدادات البطاقة.'
                      : 'إغلاق البطاقة يوقف مصروفاتها المستقبلية فقط، مع الاحتفاظ بكل أقساط المديونية والسجلات السابقة والمدفوعة.',
                    'Reactivating resumes fees using the card settings. Closing stops future card fees only; all repayment installments and past/paid records are preserved.'
                  )}
                </p>
                <div className="fc-form-grid">
                  <button
                    type="button"
                    className="fc-submit-btn"
                    onClick={() => {
                      const next = cards.map(card =>
                        card.id === closeChoice.id ? { ...card, active: closeChoice.active === false, updatedAt: new Date().toISOString() } : card
                      );
                      setCards(next);
                      if (closeChoice.active !== false) updateCardCommitments(closeChoice.id, true);
                      setCloseChoice(null);
                      setNotice(text('تم تحديث حالة البطاقة.', 'Card status updated.'));
                    }}
                  >
                    {text(
                      closeChoice.active === false ? 'إعادة تفعيل البطاقة واستئناف المصروفات' : 'إغلاق البطاقة وإيقاف المصروفات المستقبلية',
                      closeChoice.active === false ? 'Reactivate card and resume fees' : 'Close card and stop future fees'
                    )}
                  </button>
                  <button type="button" className="fc-submit-btn" onClick={() => setCloseChoice(null)}>
                    {text('رجوع', 'Cancel')}
                  </button>
                </div>
              </div>
            </div>
          )}
          {selected === 'warba-credit' && cards.find(card => card.id === 'warba-credit')?.repaymentScheduleCreated && (
            <div className="fc-panel fc-rules-panel fc-warba-schedule">
              <h2>{text('جدول سداد فيزا وربة المرن', 'Warba flexible repayment schedule')}</h2>
              <p>
                {text(
                  'يعرض الرصيد الافتتاحي والمشتريات والسداد الفعلي والمبلغ المطلوب والمتبقي، ويعيد حساب الرصيد تلقائيًا عند سداد مبلغ أكبر من الحد الشهري المسجل للبطاقة.',
                  'Tracks opening balance, purchases, actual payments, required repayment and remaining due. Payments above the configured monthly cap automatically reduce the next months’ balance.'
                )}
              </p>
              <div className="fc-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{text('الشهر', 'Month')}</th>
                      <th>{text('الرصيد أول الشهر', 'Opening balance')}</th>
                      <th>{text('مشتريات', 'Purchases')}</th>
                      <th>{text('المطلوب', 'Required')}</th>
                      <th>{text('المدفوع فعليًا', 'Actually paid')}</th>
                      <th>{text('المتبقي من المطلوب', 'Due remaining')}</th>
                      <th>{text('الرصيد المتوقع آخر الشهر', 'Projected closing')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {warbaSchedule.map(row => (
                      <tr key={row.month}>
                        <td>{row.month}</td>
                        <td dir="ltr">{fmt(row.opening)}</td>
                        <td dir="ltr">{fmt(row.purchases)}</td>
                        <td dir="ltr">{fmt(row.due)}</td>
                        <td dir="ltr">{fmt(row.paid)}</td>
                        <td dir="ltr">{fmt(row.remaining)}</td>
                        <td dir="ltr">{fmt(row.closing)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="fc-panel fc-history-panel">
            <div className="fc-panel-head">
              <h2>{text('سجل الحركات', 'Activity history')}</h2>
              {moves.length > 0 && <span className="fc-history-count">{moves.length}</span>}
            </div>
            {moves.length === 0 ? (
              <p className="fc-empty-copy">{text('لا توجد حركات مسجلة حتى الآن.', 'No activity recorded yet.')}</p>
            ) : (
              <div className="fc-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{text('التاريخ', 'Date')}</th>
                      <th>{text('البطاقة', 'Card')}</th>
                      <th>{text('الحركة', 'Activity')}</th>
                      <th>{text('المبلغ', 'Amount')}</th>
                      <th>{text('البيان', 'Note')}</th>
                      <th aria-label={text('إجراء', 'Action')} />
                    </tr>
                  </thead>
                  <tbody>
                    {moves.map(move => (
                      <tr key={move.id}>
                        <td>{move.date}</td>
                        <td>{cards.find(card => card.id === move.cardId)?.bank ?? '—'}</td>
                        <td>{move.kind === 'purchase' ? text('مشتريات', 'Purchase') : text('سداد', 'Repayment')}</td>
                        <td className={move.kind === 'purchase' ? 'fc-amt-out' : 'fc-amt-in'} dir="ltr">
                          {(move.kind === 'purchase' ? '+ ' : '− ') + fmt(move.amount)}
                        </td>
                        <td>{move.note || '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="fc-row-del-btn"
                            onClick={() => removeMove(move.id)}
                            aria-label={text('حذف الحركة', 'Delete transaction')}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
