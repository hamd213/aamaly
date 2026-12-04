import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  computeCreditCardSummary,
  computeInstallmentOwnerAmounts,
  computeMonthlyCashFlow,
  isRecordOpen,
  readCreditCardStore,
  resolveInstallmentOwnerShare,
  type FinanceRecord,
} from './finance-selectors';

interface AamalyFinanceWidgetPlugin {
  syncFinanceSnapshot(options: { payload: string }): Promise<{ synced: boolean }>;
}

const FinanceWidgetBridge = registerPlugin<AamalyFinanceWidgetPlugin>('AamalyPrayerWidget');

type CurrencyAmount = { currency: string; amount: number };
type FinanceWidgetSnapshot = {
  updatedAt: string;
  showBalances: boolean;
  accounts: Array<{ currency: string; total: number; count: number }>;
  monthly: Array<{ currency: string; income: number; expense: number; net: number }>;
  installments: CurrencyAmount[];
  nextInstallment: { title: string; date: string; amount: number; currency: string } | null;
  cards: Array<{ bank: string; limit: number; available: number; outstanding: number }>;
};

function readObject(key: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

export async function syncFinanceSnapshotToIosWidget(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;

  const workspace = readObject('aamaly-workspace-v1');
  const money = (Array.isArray(workspace.money) ? workspace.money : []) as FinanceRecord[];
  const installmentsRows = (Array.isArray(workspace.installments) ? workspace.installments : []) as FinanceRecord[];
  const wealthRows = (Array.isArray(workspace.wealth) ? workspace.wealth : []) as FinanceRecord[];
  const showBalances = (() => {
    try {
      const raw = localStorage.getItem('aamaly-show-balances');
      return raw === null ? true : JSON.parse(raw) === true;
    } catch {
      return true;
    }
  })();

  const accountTotals = new Map<string, { total: number; count: number }>();
  for (const row of money) {
    if (row.isDemo || (row.kind !== 'bank' && row.kind !== 'cash')) continue;
    const currency = row.currency || 'KWD';
    const current = accountTotals.get(currency) || { total: 0, count: 0 };
    const balance = (() => {
      // Account openingBalance is the balance before the recorded movements.
      const opening = Number(String(row.openingBalance ?? row.amount ?? 0).replace(/,/g, '')) || 0;
      return opening;
    })();
    current.total += balance;
    current.count += 1;
    accountTotals.set(currency, current);
  }

  // Use the same account-balance selector as the Finance module for current balances.
  const { computeAccountBalanceList } = await import('./finance-selectors');
  const accountBalances = computeAccountBalanceList(money);
  accountTotals.clear();
  for (const account of accountBalances) {
    const current = accountTotals.get(account.currency) || { total: 0, count: 0 };
    current.total += account.balance;
    current.count += 1;
    accountTotals.set(account.currency, current);
  }

  const monthlyFlow = computeMonthlyCashFlow(money);
  const monthly = Object.entries(monthlyFlow.byCurrency).map(([currency, values]) => ({
    currency, income: values.income, expense: values.expense, net: values.net,
  }));

  const outstandingByCurrency = new Map<string, number>();
  const openInstallments = installmentsRows
    .filter(row => !row.isDemo && isRecordOpen(row))
    .map(row => {
      const { share } = resolveInstallmentOwnerShare(row, wealthRows);
      const amounts = computeInstallmentOwnerAmounts(row, share);
      return {
        title: row.title || row.related || 'قسط',
        date: row.date || '',
        amount: amounts.ownerRemaining,
        currency: row.currency || 'KWD',
        status: row.status || '',
      };
    })
    .filter(row => row.amount > 0.0005);
  for (const row of openInstallments) {
    outstandingByCurrency.set(row.currency, (outstandingByCurrency.get(row.currency) || 0) + row.amount);
  }
  const today = new Date().toISOString().slice(0, 10);
  const nextInstallment = [...openInstallments]
    .filter(row => row.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;

  const cardStore = readCreditCardStore();
  const cardSummary = computeCreditCardSummary(cardStore, (Array.isArray(workspace.commitments) ? workspace.commitments : []) as FinanceRecord[]);
  const cards = cardSummary.cards.filter(card => card.active).map(card => ({
    bank: card.bank,
    limit: card.limit,
    available: card.available,
    outstanding: card.outstanding,
  }));

  const snapshot: FinanceWidgetSnapshot = {
    updatedAt: new Date().toISOString(),
    showBalances,
    accounts: [...accountTotals.entries()].map(([currency, values]) => ({ currency, ...values })),
    monthly,
    installments: [...outstandingByCurrency.entries()].map(([currency, amount]) => ({ currency, amount })),
    nextInstallment: nextInstallment ? {
      title: nextInstallment.title,
      date: nextInstallment.date,
      amount: nextInstallment.amount,
      currency: nextInstallment.currency,
    } : null,
    cards,
  };

  const payload = JSON.stringify(snapshot);
  try { localStorage.setItem('aamaly-finance-widget-snapshot-v1', payload); } catch { /* Widget cache is optional. */ }
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const result = await FinanceWidgetBridge.syncFinanceSnapshot({ payload });
    return Boolean(result.synced);
  } catch {
    return false;
  }
}
