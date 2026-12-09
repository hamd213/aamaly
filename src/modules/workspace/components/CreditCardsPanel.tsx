import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, CreditCard, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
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
        moveKind: 'purchase' | 'payment' | 'cash_advance' | 'transfer_in';
        advanceAccountId: string;
        advanceCardId: string;
        advanceCounterpartyId: string;
        paymentAccountId: string;
        paymentCounterpartyId: string;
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
  const [moveKind, setMoveKind] = useState<'purchase' | 'payment' | 'cash_advance' | 'transfer_in'>(savedCardForm.moveKind || 'purchase');
  const [advanceAccountId, setAdvanceAccountId] = useState(savedCardForm.advanceAccountId || '');
  const [advanceCardId, setAdvanceCardId] = useState(savedCardForm.advanceCardId || '');
  const [advanceCounterpartyId, setAdvanceCounterpartyId] = useState(savedCardForm.advanceCounterpartyId || '');
  const [paymentAccountId, setPaymentAccountId] = useState(savedCardForm.paymentAccountId || '');
  const [paymentCounterpartyId, setPaymentCounterpartyId] = useState(savedCardForm.paymentCounterpartyId || '');
  const [amount, setAmount] = useState(savedCardForm.amount || '');
  const [date, setDate] = useState(savedCardForm.date || today());
  const [note, setNote] = useState(savedCardForm.note || '');
  const [notice, setNotice] = useState('');
  const [people, setPeople] = useState<RecordItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return Array.isArray(data.people) ? data.people : [];
    } catch { return []; }
  });
  useEffect(() => {
    const refreshPeople = () => {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        setPeople(Array.isArray(data.people) ? data.people : []);
      } catch { setPeople([]); }
    };
    window.addEventListener('aamaly-workspace-updated', refreshPeople);
    window.addEventListener('aamaly-cloud-data-updated', refreshPeople);
    window.addEventListener('storage', refreshPeople);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', refreshPeople);
      window.removeEventListener('aamaly-cloud-data-updated', refreshPeople);
      window.removeEventListener('storage', refreshPeople);
    };
  }, []);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [planRevision, setPlanRevision] = useState(0);
  const skipCardStoreWriteRef = useRef(false);
  const previousCardStoreRef = useRef({ cards, moves });
  useEffect(() => {
    // Repair only the uniquely identifiable KFH KWD 4.994 payment entered as a transfer.
    const rawCards = localStorage.getItem(CREDIT_CARDS_KEY);
    const rawWorkspace = localStorage.getItem(STORAGE_KEY);
    if (!rawCards || !rawWorkspace) return;
    try {
      const cardStore = JSON.parse(rawCards) as { cards?: CreditCardAccount[]; moves?: CreditCardMove[] };
      const workspace = JSON.parse(rawWorkspace) as { money?: RecordItem[]; commitments?: RecordItem[] };
      const storedCards = Array.isArray(cardStore.cards) ? cardStore.cards : [];
      const storedMoves = Array.isArray(cardStore.moves) ? cardStore.moves : [];
      const money = Array.isArray(workspace.money) ? workspace.money : [];
      const commitments = Array.isArray(workspace.commitments) ? workspace.commitments : [];
      const kfhCards = new Map(storedCards.filter(item => creditCardBrand(item) === 'kfh').map(item => [item.id, item]));
      const candidates = storedMoves.filter(move =>
        move.kind === 'payment' &&
        kfhCards.has(move.cardId) &&
        Math.abs(Number(move.amount) - 4.994) < 0.0005
      );
      if (candidates.length !== 1) return;
      const target = candidates[0];
      const linkedLedger = money.find(row =>
        row.sourceCardMoveId === target.id || row.id === 'card-payment-' + target.id
      );
      if (!linkedLedger || linkedLedger.kind !== 'expense' || !linkedLedger.accountId) return;
      const card = kfhCards.get(target.cardId);
      if (!card) return;

      const allocationById = new Map((target.kfhAllocations || []).map(item => [item.commitmentId, item] as const));
      const restoredCommitments = commitments.map(row => {
        const snapshot = allocationById.get(row.id);
        if (!snapshot) return row;
        return {
          ...row,
          status: snapshot.previousStatus,
          amount: snapshot.previousAmount,
          actualAmount: snapshot.previousActualAmount,
          paidDate: snapshot.previousPaidDate,
          accountId: snapshot.previousAccountId,
          ...(snapshot.previousPrincipalAmount !== undefined ? { principalAmount: snapshot.previousPrincipalAmount } : {}),
          ...(snapshot.previousFeeAmount !== undefined ? { feeAmount: snapshot.previousFeeAmount } : {}),
        };
      });
      const nextMoves = storedMoves.map(move => {
        if (move.id !== target.id) return move;
        const repairedMove = { ...move, kind: 'transfer_in' as const, note: move.note || 'تحويل من الحساب إلى البطاقة' };
        delete repairedMove.kfhAllocations;
        return repairedMove;
      });
      const nextMoney = money.map(row => row.id !== linkedLedger.id ? row : {
        ...row,
        title: 'تحويل إلى ' + card.bank,
        details: 'تحويل من الحساب إلى البطاقة' + (row.details?.includes('·') ? ' · ' + row.details.split('·').slice(1).join('·').trim() : ''),
        kind: 'transfer',
        category: 'تحويل إلى بطاقة ائتمانية',
        fromAccount: row.accountName || money.find(account => account.id === row.accountId)?.title || '',
        fromAccountId: row.accountId,
        toAccount: 'بطاقة ائتمانية · ' + card.bank,
      });

      try {
        localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({ ...cardStore, moves: nextMoves }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...workspace, money: nextMoney, commitments: restoredCommitments }));
      } catch (storageError) {
        localStorage.setItem(CREDIT_CARDS_KEY, rawCards);
        localStorage.setItem(STORAGE_KEY, rawWorkspace);
        throw storageError;
      }
      skipCardStoreWriteRef.current = true;
      previousCardStoreRef.current = { cards: storedCards, moves: nextMoves };
      setMoves(nextMoves);
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    } catch {
      // Do not modify data unless the complete repair succeeds.
    }
  }, []);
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
    const refreshLinkedMoneyMoves = () => {
      const latest = readCreditCardStore();
      skipCardStoreWriteRef.current = true;
      setCards(latest.cards as CreditCardAccount[]);
      setMoves(latest.moves as CreditCardMove[]);
    };
    window.addEventListener('aamaly-linked-money-updated', refreshLinkedMoneyMoves);
    return () => window.removeEventListener('aamaly-linked-money-updated', refreshLinkedMoneyMoves);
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
          advanceAccountId,
          advanceCardId,
          advanceCounterpartyId,
          paymentAccountId,
          paymentCounterpartyId,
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
    advanceAccountId,
    advanceCardId,
    advanceCounterpartyId,
    paymentAccountId,
    paymentCounterpartyId,
    amount,
    date,
    note,
  ]);
  const balanceFor = (id: string) =>
    sumMoneyValues(moves.filter(m => m.cardId === id).map(m => (m.kind === 'payment' || m.kind === 'transfer_in' ? -m.amount : m.amount)));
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
    const availableCredit = Math.max(0, card.limit - balanceFor(card.id));
    if ((moveKind === 'purchase' || moveKind === 'cash_advance') && value > availableCredit + 0.0001) {
      setNotice(text('المبلغ يتجاوز المتاح من الحد الائتماني.', 'Amount exceeds the available credit limit.'));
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
    const fundingAccount = moveKind === 'payment' || moveKind === 'transfer_in' ? accounts.find((row: RecordItem) => row.id === paymentAccountId) : undefined;
    const receivingAccount = moveKind === 'cash_advance' ? accounts.find((row: RecordItem) => row.id === advanceAccountId) : undefined;
    const receivingCard = moveKind === 'cash_advance' ? cards.find(row => row.id === advanceCardId) : undefined;
    const externalRecipient = people.find(person => person.id === advanceCounterpartyId);
    if (moveKind === 'cash_advance' && !receivingAccount && !receivingCard && !externalRecipient) {
      setNotice(text('اختر حساباً أو فيزا أو شخصاً مسجلاً لاستلام المبلغ.', 'Choose a receiving account, card, or registered person.'));
      return;
    }
    if (moveKind === 'cash_advance' && [Boolean(receivingAccount), Boolean(receivingCard), Boolean(externalRecipient)].filter(Boolean).length !== 1) {
      setNotice(text('اختر وجهة واحدة فقط: حساب أو فيزا أو شخص.', 'Choose one destination only: account, card, or person.'));
      return;
    }
    const externalPayer = moveKind === 'payment' ? people.find(person => person.id === paymentCounterpartyId) : undefined;
    if (moveKind === 'payment' && !fundingAccount && !externalPayer) {
      setNotice(text('اختر حساب السداد أو شخصاً مسجلاً.', 'Choose a payment account or a registered person.'));
      return;
    }
    if (moveKind === 'payment' && fundingAccount && externalPayer) {
      setNotice(text('اختر مصدر سداد واحداً فقط: حساب أو شخص.', 'Choose only one payment source: an account or a person.'));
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
      ...(externalPayer ? { counterpartyName: externalPayer.title, counterpartyId: externalPayer.id } : {}),
    };
    if (moveKind === 'transfer_in' && !fundingAccount) {
      setNotice(text('اختر الحساب البنكي الذي تم التحويل منه.', 'Choose the bank account used for this transfer.'));
      return;
    }
    if (moveKind === 'cash_advance' && receivingCard && receivingCard.id === card.id) {
      setNotice(text('لا يمكن التحويل إلى نفس البطاقة.', 'Cannot transfer to the same card.'));
      return;
    }
    if (moveKind === 'cash_advance') {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        const ledger = Array.isArray(data.money) ? data.money : [];
        const entry: RecordItem = {
          id: 'card-advance-' + moveId,
          sourceCardMoveId: moveId,
          sourceCardId: card.id,
          title: receivingAccount ? 'سحب نقدي من ' + card.bank : receivingCard ? 'تحويل من ' + card.bank + ' إلى ' + receivingCard.bank : 'تحويل من ' + card.bank + ' إلى ' + (externalRecipient?.title || ''),
          amount: value.toFixed(3), currency: 'KWD', date, status: 'completed',
          details: note.trim() || 'تحويل / سحب نقدي من بطاقة ائتمانية',
          related: receivingAccount ? card.bank : receivingCard ? receivingCard.bank : (externalRecipient?.title || ''),
          kind: receivingAccount || receivingCard ? 'transfer' : externalRecipient?.entityType === 'company' ? 'company_funds' : 'person_ledger',
          category: 'تحويل من بطاقة ائتمانية',
          ...(receivingAccount ? { fromAccount: 'بطاقة ائتمانية · ' + card.bank, toAccount: receivingAccount.title, toAccountId: receivingAccount.id, toCurrency: 'KWD' } : receivingCard ? { counterpartyName: receivingCard.bank } : { counterpartyName: externalRecipient?.title, counterpartyId: externalRecipient?.id, counterpartyType: externalRecipient?.entityType === 'company' ? 'company' as const : 'person' as const, accountingType: externalRecipient?.entityType === 'company' ? 'company_receivable' as const : 'person_receivable' as const, movementDirection: 'out' as const }),
        };
        data.money = receivingCard ? ledger : [entry, ...ledger];
        if (receivingCard) {
          const currentStoreRaw = localStorage.getItem(CREDIT_CARDS_KEY);
          const currentStore = currentStoreRaw ? JSON.parse(currentStoreRaw) : {};
          const currentMoves = Array.isArray(currentStore.moves) ? currentStore.moves : [];
          currentStore.moves = [...currentMoves, { id: moveId + '-destination', cardId: receivingCard.id, kind: 'transfer_in', amount: value, date, note: 'تحويل من ' + card.bank, accountId: undefined, transferPairId: moveId, updatedAt: new Date().toISOString() }];
          localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify(currentStore));
          setMoves(prev => [...prev, { id: moveId + '-destination', cardId: receivingCard.id, kind: 'transfer_in', amount: value, date, note: 'تحويل من ' + card.bank, transferPairId: moveId, updatedAt: new Date().toISOString() }]);
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        window.dispatchEvent(new Event('aamaly-workspace-updated'));
      } catch {
        setNotice(text('تعذر ربط التحويل بالدفتر المالي، ولم تُسجل حركة البطاقة.', 'Could not link the transfer to the financial ledger. The card movement was not saved.'));
        return;
      }
    }
    if (moveKind === 'payment' && externalPayer) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        const ledger = Array.isArray(data.money) ? data.money : [];
        const entry: RecordItem = {
          id: 'card-person-payment-' + moveId,
          sourceCardMoveId: moveId,
          sourceCardId: card.id,
          title: 'سداد ' + card.bank + ' بواسطة ' + externalPayer.title,
          amount: value.toFixed(3), currency: 'KWD', date, status: 'completed',
          details: note.trim() || 'سداد مباشر للبطاقة بواسطة شخص / جهة', related: externalPayer.title,
          kind: externalPayer.entityType === 'company' ? 'company_funds' : 'person_ledger', category: 'سداد بطاقة بواسطة طرف خارجي',
          counterpartyName: externalPayer.title, counterpartyId: externalPayer.id, counterpartyType: externalPayer.entityType === 'company' ? 'company' : 'person', accountingType: externalPayer.entityType === 'company' ? 'company_advance' : 'person_payable', movementDirection: 'in',
        };
        data.money = [entry, ...ledger];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        window.dispatchEvent(new Event('aamaly-workspace-updated'));
      } catch {
        setNotice(text('تعذر تسجيل سداد الطرف الخارجي، ولم تُسجل حركة البطاقة.', 'Could not record the external payment. The card movement was not saved.'));
        return;
      }
    }
    if (moveKind === 'transfer_in' && fundingAccount) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : {};
        const ledger = Array.isArray(data.money) ? data.money : [];
        const transfer: RecordItem = {
          id: 'card-transfer-in-' + moveId,
          sourceCardMoveId: moveId,
          sourceCardId: card.id,
          title: 'تحويل إلى ' + card.bank,
          amount: value.toFixed(3),
          currency: 'KWD',
          date,
          status: 'completed',
          details: 'تحويل من الحساب إلى البطاقة · ' + (note.trim() || card.bank),
          related: card.bank,
          kind: 'transfer',
          category: 'تحويل إلى بطاقة ائتمانية',
          fromAccount: fundingAccount.title,
          fromAccountId: fundingAccount.id,
          toAccount: 'بطاقة ائتمانية · ' + card.bank,
        };
        data.money = [transfer, ...ledger];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        window.dispatchEvent(new Event('aamaly-workspace-updated'));
      } catch {
        setNotice(text('تعذر تسجيل التحويل من الحساب، ولم تُسجل حركة البطاقة.', 'Could not record the account transfer. The card movement was not saved.'));
        return;
      }
    }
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
    setAdvanceCounterpartyId('');
    setAdvanceCardId('');
    setPaymentCounterpartyId('');
    setDate(today());
    setPaymentAccountId('');
    setNotice(text('تم تسجيل الحركة بنجاح.', 'Transaction recorded.'));
  };
  const removeMove = (id: string) => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const workspace = raw ? (JSON.parse(raw) as Record<string, RecordItem[]>) : {};
      const reversed = reverseCreditCardMove(moves, workspace, id);
      const targetMove = moves.find(move => move.id === id);
      const pairedMove = moves.find(move => move.transferPairId === id || move.id === targetMove?.transferPairId);
      const pairedId = pairedMove?.id || targetMove?.transferPairId || id;
      recordDeletedIds([id, pairedId, 'card-payment-' + id, 'card-payment-' + pairedId, 'card-transfer-in-' + id, 'card-transfer-in-' + pairedId]);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reversed.nextWorkspaceData));
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
      setMoves(reversed.nextMoves);
      setNotice(
        text(
          'تم حذف الحركة وعكس التحويل أو السداد المرتبط بها إن وجد.',
          'The card movement was removed and its linked transfer or payment was reversed when applicable.'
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
      sorted.filter(move => move.date.slice(0, 7) < monthKey).map(move => (move.kind === 'payment' || move.kind === 'transfer_in' ? -move.amount : move.amount))
    );
    balance = Math.max(0, balance);
    const [year, month] = monthKey.split('-').map(Number);
    return Array.from({ length: 12 }, (_, index) => {
      const d = new Date(year, month - 1 + index, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const activity = sorted.filter(move => move.date.slice(0, 7) === key);
      const purchases = sumMoneyValues(activity.filter(move => move.kind === 'purchase' || move.kind === 'cash_advance').map(move => move.amount));
      const paid = sumMoneyValues(activity.filter(move => move.kind === 'payment').map(move => move.amount));
      const transfersIn = sumMoneyValues(activity.filter(move => move.kind === 'transfer_in').map(move => move.amount));
      const opening = balance;
      const card = cards.find(item => item.id === 'warba-credit');
      const monthlyCap = Math.max(0, Number(card?.monthlyCap) || 0);
      const due = Math.min(Math.max(0, sumMoneyValues([opening, purchases, -transfersIn])), monthlyCap);
      const remaining = Math.max(0, sumMoneyValues([due, -paid]));
      const projectedPayment = key === monthKey ? paid : Math.max(paid, due);
      balance = Math.max(0, sumMoneyValues([opening, purchases, -transfersIn, -projectedPayment]));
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
            {cards.map((card, index) => {
              const available = Math.max(0, card.limit - balanceFor(card.id));
              const isActive = card.active !== false;
              const isSelected = selected === card.id;
              const isMenuOpen = openMenuId === card.id;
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
              const wave = sparklinePaths[index % sparklinePaths.length];

              return (
                <article
                  key={card.id}
                  role="listitem"
                  className={`fc-widget fc-visa-widget${isSelected ? ' is-selected' : ''}${!isActive ? ' is-card-closed' : ''}${isMenuOpen ? ' is-menu-open' : ''}`}
                  onClick={() => {
                    setOpenMenuId(null);
                    setSelected(card.id);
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
                        <CreditCard size={14} strokeWidth={2} />
                      </span>
                      <h2 title={card.bank}>{card.bank}</h2>
                    </div>
                    <div className="fc-bank-menu-wrap" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        className="fc-bank-menu-btn"
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        aria-label={text('إجراءات البطاقة', 'Card actions')}
                        onClick={() => setOpenMenuId(prev => (prev === card.id ? null : card.id))}
                      >
                        <MoreHorizontal size={15} />
                      </button>
                      {isMenuOpen && (
                        <div className="fc-bank-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setSelected(card.id);
                              setOpenMenuId(null);
                            }}
                          >
                            <CreditCard size={13} />
                            <span>{text('تسجيل حركة / التفاصيل', 'Record activity / Details')}</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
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
                            <Pencil size={13} />
                            <span>{text('تعديل البيانات', 'Edit card')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="fc-bank-balance">
                    <strong dir="ltr">{fmt(available)}</strong>
                    <span>{isActive ? text('المتاح', 'Available credit') : text('بطاقة مغلقة', 'Card closed')}</span>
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

          {(() => {
              const selectedCard = cards.find(c => c.id === selected) ?? cards[0];
              if (!selectedCard) return null;
              const selBalance = balanceFor(selectedCard.id);
              const selOutstanding = Math.max(0, selBalance);
              const selAvailable = Math.max(0, selectedCard.limit - selBalance);
              const activePlanRows = readActiveCardPlanRows(selectedCard.id);
              const scheduledPrincipal = Math.min(
                selOutstanding,
                sumMoneyValues(activePlanRows.map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0)))
              );
              const currentMonth = today().slice(0, 7);
              const scheduledDueThisMonth = sumMoneyValues(
                activePlanRows
                  .filter(row => String(row.date || '').slice(0, 7) === currentMonth)
                  .map(row => parseFlexibleNumber(row.principalAmount || row.amount || 0))
              );
              const selRequiredDue = selectedCard.id === 'warba-credit' || (selectedCard.repayment === 'full' && creditCardBrand(selectedCard) !== 'kfh') ? selOutstanding : Math.max(0, selOutstanding - scheduledPrincipal) + scheduledDueThisMonth;
              const selUsedPct = selectedCard.limit > 0 ? Math.min(100, (selOutstanding / selectedCard.limit) * 100) : 0;
              const selBrand = creditCardBrand(selectedCard);
              const selMonthNum = Number(today().slice(5, 7));
              const selAnnualMonth =
                selectedCard.annualFeeMonth > 0
                  ? new Date(2026, selectedCard.annualFeeMonth - 1, 1).toLocaleString(rtl ? 'ar-KW' : 'en-US', { month: 'long' })
                  : text('غير محدد', 'Not specified');
              return (
                <section className="fc-panel fc-visa-summary-panel" aria-label={text('ملخص البطاقة المختارة', 'Selected card summary')}>
                  <div className="fc-panel-head">
                    <div>
                      <h2>
                        {selectedCard.bank} ·{' '}
                        {selBrand === 'kfh' ? 'KFH' : selBrand === 'warba' ? 'Mastercard World' : text('ائتمانية', 'Credit')}
                      </h2>
                      <p className="fc-panel-sub">
                        {text('رسوم شهرية: ', 'Monthly fee: ') +
                          fmt(selectedCard.monthlyFee) +
                          ' · ' +
                          text('رسوم سنوية: ', 'Annual fee: ') +
                          fmt(selectedCard.annualFee) +
                          ' · ' +
                          text('شهر الاستحقاق: ', 'Due month: ') +
                          selAnnualMonth +
                          (Number(selectedCard.annualFeeMonth) === selMonthNum && selectedCard.annualFee > 0
                            ? ' · ' + text('مستحقة هذا الشهر', 'due this month')
                            : '')}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="fc-panel-edit-btn"
                      onClick={() => {
                        setEditingCardId(selectedCard.id);
                        setNewCardName(selectedCard.bank);
                        setNewCardLimit(String(selectedCard.limit));
                        setNewCardRepayment(selectedCard.repayment);
                        setNewCardMonthlyCap(String(selectedCard.monthlyCap || ''));
                        setNewCardMonthlyFee(String(selectedCard.monthlyFee || 0));
                        setNewCardAnnualFee(String(selectedCard.annualFee || 0));
                        setNewCardAnnualFeeMonth(String(selectedCard.annualFeeMonth || 0));
                        setNewCardOneTimeFee(String(selectedCard.oneTimeFee || 0));
                        setNewCardOneTimeFeeDate(selectedCard.oneTimeFeeDate || today());
                        setShowAddCard(true);
                      }}
                    >
                      <Pencil size={14} />
                      <span>{text('تعديل البيانات', 'Edit')}</span>
                    </button>
                  </div>
                  <div className="fc-account-mini-stats">
                    <div>
                      <span>{text('الحد الائتماني', 'Credit limit')}</span>
                      <strong dir="ltr">{fmt(selectedCard.limit)}</strong>
                    </div>
                    <div>
                      <span>{text('المتاح', 'Available')}</span>
                      <strong dir="ltr">{fmt(selAvailable)}</strong>
                    </div>
                    <div>
                      <span>{text('السداد المطلوب', 'Repayment due')}</span>
                      <strong dir="ltr">{fmt(selRequiredDue)}</strong>
                    </div>
                  </div>
                  <div className="fc-widget-usage" aria-label={text('نسبة استخدام الحد الائتماني', 'Credit utilization')}>
                    <span style={{ width: `${Math.max(0, Math.min(100, selUsedPct))}%` }} />
                  </div>
                </section>
              );
            })()}

          <form className="fc-panel fc-form-panel fc-form-panel--compact" onSubmit={submitMove}>
            <div className="fc-panel-head fc-compact-head">
              <h2>{text('حركة البطاقة', 'Card activity')}</h2>
              <div className="fc-seg-switch fc-seg-switch--compact" role="tablist" aria-label={text('نوع الحركة', 'Transaction type')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={moveKind === 'purchase'}
                  className={moveKind === 'purchase' ? 'is-active' : ''}
                  onClick={() => setMoveKind('purchase')}
                >
                  {text('مشتريات / استخدام', 'Purchase / charge')}
                </button>
                <button type="button" role="tab" aria-selected={moveKind === 'cash_advance'} className={moveKind === 'cash_advance' ? 'is-active' : ''} onClick={() => setMoveKind('cash_advance')}>
                  {text('تحويل من الفيزا', 'Transfer from card')}
                </button>
                <button type="button" role="tab" aria-selected={moveKind === 'transfer_in'} className={moveKind === 'transfer_in' ? 'is-active' : ''} onClick={() => setMoveKind('transfer_in')}>
                  {text('تحويل إلى الفيزا', 'Transfer to card')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={moveKind === 'payment'}
                  className={moveKind === 'payment' ? 'is-active' : ''}
                  onClick={() => setMoveKind('payment')}
                >
                  {text('من الحساب إلى الفيزا · سداد', 'Account to card · Repayment')}
                </button>
              </div>
            </div>
            <div className="fc-form-grid fc-form-grid--compact">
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
              <label className="fc-field">
                <span>{text('التاريخ', 'Date')}</span>
                <input type="date" value={date} onChange={e => setDate(e.target.value)} />
              </label>
              <label className="fc-field">
                <span>{text('البيان (اختياري)', 'Note (optional)')}</span>
                <input value={note} onChange={e => setNote(e.target.value)} placeholder={text('مثال: مشتريات سوبرماركت', 'e.g. Groceries')} />
              </label>
            </div>
            {moveKind === 'cash_advance' && (
              <div className="fc-form-grid fc-form-grid--compact">
                <label className="fc-field">
                  <span>{text('إلى فيزا أخرى (اختياري)', 'To another credit card (optional)')}</span>
                  <select value={advanceCardId} onChange={e => setAdvanceCardId(e.target.value)}>
                    <option value="">{text('بدون — اختر حساباً أو شخصاً', 'None — choose account or person')}</option>
                    {cards.filter(row => row.id !== selected && row.active !== false).map(row => <option key={row.id} value={row.id}>{row.bank}</option>)}
                  </select>
                </label>
                <label className="fc-field">
                  <span>{text('إلى حساب / كاش (اختياري)', 'To bank / cash (optional)')}</span>
                  <select value={advanceAccountId} onChange={e => setAdvanceAccountId(e.target.value)}>
                    <option value="">{text('بدون حساب — تحويل لشخص / جهة', 'No account — send to a person / entity')}</option>
                    {(() => { try { const raw = localStorage.getItem(STORAGE_KEY); const data = raw ? JSON.parse(raw) : {}; return (Array.isArray(data.money) ? data.money : []).filter((row: RecordItem) => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.currency === 'KWD').map((row: RecordItem) => <option key={row.id} value={row.id}>{row.title} · {row.currency}</option>); } catch { return null; } })()}
                  </select>
                </label>
                <label className="fc-field">
                  <span>{text('إلى شخص / شركة مسجلة', 'To registered person / company')}</span>
                  <select value={advanceCounterpartyId} onChange={e => setAdvanceCounterpartyId(e.target.value)}><option value="">{text('اختر شخصاً أو شركة من الدليل', 'Select a person or company')}</option>{people.map(person => {
                  const isCompany = person.entityType === 'company' || person.counterpartyType === 'company' ||
                    person.category === 'شركة / جهة' || String(person.details || '').includes('حساب شركة');
                  return <option key={person.id} value={person.id}>{person.title}{isCompany ? text(' · شركة', ' · Company') : text(' · شخص', ' · Person')}</option>;
                })}</select>
                </label>
              </div>
            )}
            {(moveKind === 'payment' || moveKind === 'transfer_in') && (
              <label className="fc-field">
                <span>{moveKind === 'transfer_in' ? text('تحويل من حساب / كاش', 'Transfer from bank / cash') : text('سداد من حساب / كاش', 'Pay from bank / cash')}</span>
                <select value={paymentAccountId} onChange={e => { setPaymentAccountId(e.target.value); if (e.target.value) setPaymentCounterpartyId(''); }}>
                  <option value="">{moveKind === 'transfer_in' ? text('اختر الحساب البنكي', 'Choose a bank account') : text('بدون حساب — شخص / شركة تسدد مباشرة', 'No account — person / company pays directly')}</option>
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
                {moveKind === 'payment' && <><span>{text('أو السداد بواسطة شخص / شركة مسجلة', 'Or paid by a registered person / company')}</span><select value={paymentCounterpartyId} onChange={e => { setPaymentCounterpartyId(e.target.value); if (e.target.value) setPaymentAccountId(''); }}><option value="">{text('اختر شخصاً أو شركة (اختياري)', 'Select a person or company (optional)')}</option>{people.map(person => <option key={person.id} value={person.id}>{person.title}{person.entityType === 'company' ? text(' · شركة', ' · Company') : text(' · شخص', ' · Person')}</option>)}</select></>}
              </label>
            )}
            {notice && (
              <p className="aw-notice" role="status">
                {notice}
              </p>
            )}
            <div className="fc-compact-submit-row">
              <button className="fc-submit-btn fc-submit-btn--compact" type="submit">
                <Check size={15} strokeWidth={2.4} />
                <span>{text('حفظ الحركة', 'Save transaction')}</span>
              </button>
            </div>
          </form>

          <div className="fc-panel fc-rules-panel fc-manage-compact">
            <div className="fc-panel-head fc-compact-head">
              <h2>{text('إدارة البطاقة وجدول السداد', 'Card management & repayment schedule')}</h2>
              {selected === 'warba-credit' && (
                <button
                  type="button"
                  className="fc-compact-action-btn"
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
                    'Create / hide schedule'
                  )}
                </button>
              )}
            </div>
            <div className="fc-compact-card-bar">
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
              <button
                type="button"
                className="fc-compact-action-btn"
                disabled={!cards.some(x => x.id === selected)}
                onClick={() => {
                  const card = cards.find(x => x.id === selected);
                  if (card) setCloseChoice(card);
                }}
              >
                {text(cards.find(x => x.id === selected)?.active === false ? 'إعادة تفعيل البطاقة' : 'إغلاق البطاقة', 'Close / reactivate')}
              </button>
              <button
                type="button"
                className="fc-compact-action-btn is-danger"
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
                {text('حذف البطاقة', 'Delete card')}
              </button>
            </div>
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
                      className="fc-form-grid fc-form-grid--compact"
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
                        <span>{text('المبلغ المراد تقسيطه', 'Amount to schedule')}</span>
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
                        <span>{text('عدد الشهور', 'Months')}</span>
                        <input required type="number" min="1" max="60" value={scheduleMonths} onChange={e => setScheduleMonths(e.target.value)} />
                      </label>
                      <label className="fc-field">
                        <span>{text('الفوائد/الرسوم (منفصلة)', 'Interest / fees')}</span>
                        <input type="number" min="0" step="0.001" value={scheduleInterest} onChange={e => setScheduleInterest(e.target.value)} />
                      </label>
                      <label className="fc-field">
                        <span>{text('تاريخ أول قسط', 'First installment')}</span>
                        <input type="date" value={date} onChange={e => setDate(e.target.value)} />
                      </label>
                      <div className="fc-compact-submit-row fc-compact-submit-span">
                        <button type="submit" className="fc-submit-btn fc-submit-btn--compact">
                          {text('إنشاء جدول الأقساط', 'Create schedule')}
                        </button>
                      </div>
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
            <div className="fc-panel fc-rules-panel fc-warba-schedule fc-warba-schedule--compact">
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
                        <td>{move.kind === 'purchase' ? text('مشتريات', 'Purchase') : move.kind === 'cash_advance' ? text('تحويل من البطاقة', 'Transfer from card') : move.kind === 'transfer_in' ? text('تحويل إلى البطاقة', 'Transfer to card') : text('سداد من حساب / شخص', 'Account / person repayment')}</td>
                        <td className={move.kind === 'payment' || move.kind === 'transfer_in' ? 'fc-amt-in' : 'fc-amt-out'} dir="ltr">
                          {(move.kind === 'payment' || move.kind === 'transfer_in' ? '− ' : '+ ') + fmt(move.amount)}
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
          <aside className="fc-panel fc-rules-panel fc-rules-bottom">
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
        </>
      )}
    </section>
  );
}
