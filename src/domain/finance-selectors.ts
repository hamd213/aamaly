import { parseFlexibleNumber } from './money';

export interface FinanceRecord {
  id: string;
  title: string;
  amount: string;
  currency: string;
  date: string;
  openingBalance?: string;
  status?: string;
  details?: string;
  related?: string;
  isDemo?: boolean;
  kind?: string;
  category?: string;
  accountId?: string;
  accountName?: string;
  fromAccount?: string;
  toAccount?: string;
  fromAccountId?: string;
  toAccountId?: string;
  scheduleId?: string;
  scheduleType?: 'property' | 'association' | 'other';
  assetId?: string;
  area?: string;
  pricePerMeter?: string;
  downPayment?: string;
  downPaymentStatus?: 'paid' | 'upcoming';
  maintenanceDeposit?: string;
  liabilityAmount?: string;
  plannerType?: 'income' | 'commitment';
  plannerCategory?: string;
  recurrence?: 'monthly' | 'yearly' | 'once';
  startDate?: string;
  endDate?: string;
  dueDay?: number;
  actualAmount?: string;
  occurrences?: Record<string, { status: string; actualAmount?: string; paidDate?: string; accountId?: string }>;
  tranches?: { id: string; amount: string; date: string; status: 'expected' | 'collected'; actualDate?: string }[];
  payments?: { id: string; amount: string; payer: 'owner' | 'partner'; date: string; accountId?: string }[];
  ownershipSharePercent?: string;
  sourceCardMoveId?: string;
  sourceCardId?: string;
}

export interface CreditCardAccountLite {
  id: string;
  bank: string;
  limit: number;
  repayment: 'full' | 'capped';
  monthlyCap: number;
  annualFee?: number;
  active?: boolean;
}

export interface CreditCardMoveLite {
  id: string;
  cardId: string;
  kind: 'purchase' | 'payment';
  amount: number;
  date: string;
  note?: string;
  accountId?: string;
}

export interface CreditCardStore {
  cards: CreditCardAccountLite[];
  moves: CreditCardMoveLite[];
}

export interface AccountBalanceItem {
  id: string;
  title: string;
  kind: string;
  currency: string;
  opening: number;
  balance: number;
}

const CLOSED_STATUSES = new Set(['paid', 'received', 'done', 'completed', 'closed', 'collected', 'disposed']);

export function isRecordOpen(row: { status?: string }): boolean {
  return !CLOSED_STATUSES.has((row.status ?? '').trim().toLowerCase());
}

/**
 * Single source of truth for bank and cash account balances.
 * Includes openingBalance ?? amount, income (+), expense (-), and same-currency transfers (-source / +destination),
 * matching by accountId / fromAccountId / toAccountId with case-insensitive accountName / related fallback.
 */
export function computeAccountBalances(moneyRows: FinanceRecord[]): Record<string, number> {
  const rows = (moneyRows ?? []).filter(row => !row.isDemo);
  const accounts = rows.filter(row => row.kind === 'bank' || row.kind === 'cash');
  const result: Record<string, number> = {};

  for (const account of accounts) {
    const accountName = (account.title ?? '').trim().toLocaleLowerCase();
    const opening = parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0);
    let delta = 0;

    for (const row of rows) {
      if (row.currency !== account.currency) continue;
      if (row.kind === 'income' || row.kind === 'expense') {
        const matches = row.accountId
          ? row.accountId === account.id
          : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === accountName;
        if (!matches) continue;
        const amt = parseFlexibleNumber(row.amount || 0);
        if (!Number.isFinite(amt)) continue;
        delta += row.kind === 'income' ? amt : -amt;
      } else if (row.kind === 'transfer') {
        const isSource = row.fromAccountId
          ? row.fromAccountId === account.id
          : (row.fromAccount ?? '').trim().toLocaleLowerCase() === accountName;
        const isDest = row.toAccountId
          ? row.toAccountId === account.id
          : (row.toAccount ?? '').trim().toLocaleLowerCase() === accountName;
        if (isSource === isDest) continue;
        const amt = parseFlexibleNumber(row.amount || 0);
        if (!Number.isFinite(amt)) continue;
        delta += isSource ? -amt : amt;
      }
    }

    result[account.id] = opening + delta;
  }

  return result;
}

export function computeAccountBalanceList(moneyRows: FinanceRecord[]): AccountBalanceItem[] {
  const balances = computeAccountBalances(moneyRows);
  return (moneyRows ?? [])
    .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
    .map(account => ({
      id: account.id,
      title: account.title,
      kind: account.kind || 'bank',
      currency: account.currency || 'KWD',
      opening: parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0),
      balance: balances[account.id] ?? 0,
    }));
}

export function computeCurrencyTotals(moneyRows: FinanceRecord[]): Record<string, number> {
  const list = computeAccountBalanceList(moneyRows);
  return list.reduce<Record<string, number>>((acc, item) => {
    acc[item.currency] = (acc[item.currency] ?? 0) + item.balance;
    return acc;
  }, {});
}

export function computeMonthlyCashFlow(moneyRows: FinanceRecord[], targetMonth?: string) {
  const month = targetMonth || new Date().toISOString().slice(0, 7);
  const byCurrency: Record<string, { income: number; expense: number; net: number }> = {};
  const expenseByCategory: Record<string, Record<string, number>> = {};

  for (const row of moneyRows ?? []) {
    if (row.isDemo) continue;
    if (row.kind !== 'income' && row.kind !== 'expense') continue;
    if ((row.date ?? '').slice(0, 7) !== month) continue;
    const amt = parseFlexibleNumber(row.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const cur = row.currency || 'KWD';
    if (!byCurrency[cur]) byCurrency[cur] = { income: 0, expense: 0, net: 0 };
    if (row.kind === 'income') {
      byCurrency[cur].income += amt;
      byCurrency[cur].net += amt;
    } else {
      byCurrency[cur].expense += amt;
      byCurrency[cur].net -= amt;
      const cat = (row.category || row.plannerCategory || 'غير مصنف').trim();
      if (!expenseByCategory[cur]) expenseByCategory[cur] = {};
      expenseByCategory[cur][cat] = (expenseByCategory[cur][cat] ?? 0) + amt;
    }
  }

  return { month, byCurrency, expenseByCategory };
}

export function readCreditCardStore(): CreditCardStore {
  try {
    const raw = localStorage.getItem('aamaly-credit-cards-v1');
    if (!raw) return { cards: [], moves: [] };
    const parsed = JSON.parse(raw) as Partial<CreditCardStore>;
    return {
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      moves: Array.isArray(parsed.moves) ? parsed.moves : [],
    };
  } catch {
    return { cards: [], moves: [] };
  }
}

export function computeCreditCardSummary(store: CreditCardStore) {
  const cards = (store.cards ?? []).map(card => {
    const outstanding = Math.max(
      0,
      (store.moves ?? [])
        .filter(m => m.cardId === card.id)
        .reduce((sum, m) => sum + (m.kind === 'purchase' ? m.amount : -m.amount), 0)
    );
    const available = Math.max(0, card.limit - outstanding);
    const due = card.repayment === 'full' ? outstanding : Math.min(outstanding, card.monthlyCap || 0);
    return {
      id: card.id,
      bank: card.bank,
      active: card.active !== false,
      limit: card.limit,
      outstanding,
      available,
      due,
    };
  });
  const totalOutstanding = cards.reduce((sum, c) => sum + c.outstanding, 0);
  const totalDue = cards.filter(c => c.active).reduce((sum, c) => sum + c.due, 0);
  return { cards, totalOutstanding, totalDue };
}

function fmtNum(value: number, currency: string): string {
  const digits = currency === 'KWD' ? 3 : 2;
  return `${value.toFixed(digits)} ${currency}`;
}

/**
 * Builds a complete, grounded, size-bounded financial snapshot for the AI assistant.
 * Covers accounts, currency totals, monthly cash flow & categories, recent transactions/transfers,
 * credit cards, open commitments & installments, salary items, wealth/net worth, and goals.
 */
export function buildFinancialContextForAI(
  workspaceData: Record<string, FinanceRecord[]>,
  cardStore: CreditCardStore,
  language: 'ar' | 'en'
): string {
  const ar = language === 'ar';
  const real = (sec: string) => (workspaceData[sec] ?? []).filter(r => !r.isDemo);
  const moneyRows = real('money');
  const accounts = computeAccountBalanceList(moneyRows);
  const currencyTotals = computeCurrencyTotals(moneyRows);
  const todayStr = new Date().toISOString().slice(0, 10);
  const currentMonth = todayStr.slice(0, 7);
  const cashFlow = computeMonthlyCashFlow(moneyRows, currentMonth);
  const cardSummary = computeCreditCardSummary(cardStore);

  const lines: string[] = [];
  lines.push(ar
    ? `لقطة مالية موثّقة من تطبيق أعمالي بتاريخ ${todayStr} (الشهر الحالي: ${currentMonth}):`
    : `Verified Aamaly financial snapshot as of ${todayStr} (current month: ${currentMonth}):`);

  // 1. Currency Totals & Per-Account Balances
  const totalEntries = Object.entries(currencyTotals);
  lines.push(ar ? '\n[1] إجمالي الأرصدة المتاحة حسب العملة:' : '\n[1] Total Available Balances by Currency:');
  if (totalEntries.length) {
    lines.push(totalEntries.map(([cur, val]) => `- ${fmtNum(val, cur)}`).join('\n'));
  } else {
    lines.push(ar ? '- لا توجد حسابات مسجلة.' : '- No accounts recorded.');
  }
  if (accounts.length) {
    lines.push(ar ? 'تفصيل الحسابات:' : 'Accounts breakdown:');
    for (const acc of accounts.slice(0, 12)) {
      lines.push(`- ${acc.title} (${acc.kind}): ${fmtNum(acc.balance, acc.currency)}`);
    }
  }

  // 2. Current Month Cash Flow & Expense Categories
  lines.push(ar ? `\n[2] التدفق النقدي للشهر ${currentMonth}:` : `\n[2] Cash Flow for ${currentMonth}:`);
  const cfEntries = Object.entries(cashFlow.byCurrency);
  if (cfEntries.length) {
    for (const [cur, totals] of cfEntries) {
      lines.push(ar
        ? `- ${cur}: دخل ${fmtNum(totals.income, cur)} | مصروف ${fmtNum(totals.expense, cur)} | صافي ${fmtNum(totals.net, cur)}`
        : `- ${cur}: Income ${fmtNum(totals.income, cur)} | Expense ${fmtNum(totals.expense, cur)} | Net ${fmtNum(totals.net, cur)}`);
      const cats = Object.entries(cashFlow.expenseByCategory[cur] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6);
      if (cats.length) {
        lines.push((ar ? '  أبرز فئات المصروف: ' : '  Top expense categories: ') + cats.map(([k, v]) => `${k}: ${fmtNum(v, cur)}`).join('، '));
      }
    }
  } else {
    lines.push(ar ? '- لا توجد حركات دخل أو مصروف مسجلة هذا الشهر.' : '- No income or expense transactions recorded this month.');
  }

  // 3. Recent Transactions & Transfers
  const recentMoves = moneyRows
    .filter(r => r.kind === 'income' || r.kind === 'expense' || r.kind === 'transfer')
    .slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 8);
  if (recentMoves.length) {
    lines.push(ar ? '\n[3] أحدث الحركات والتحويلات:' : '\n[3] Recent Transactions & Transfers:');
    for (const m of recentMoves) {
      const amt = parseFlexibleNumber(m.amount || 0);
      const label = m.kind === 'transfer'
        ? `${m.fromAccount || ''} -> ${m.toAccount || ''}`.trim() || m.title
        : m.title;
      lines.push(`- ${m.date} | ${m.kind} | ${label}: ${fmtNum(amt, m.currency || 'KWD')}`);
    }
  }

  // 4. Credit Cards
  lines.push(ar ? '\n[4] البطاقات الائتمانية (الفيز):' : '\n[4] Credit Cards:');
  if (cardSummary.cards.length) {
    for (const c of cardSummary.cards.slice(0, 8)) {
      lines.push(ar
        ? `- ${c.bank} (${c.active ? 'نشطة' : 'مغلقة'}): حد ${c.limit.toFixed(3)} | مستخدم ${c.outstanding.toFixed(3)} | متاح ${c.available.toFixed(3)} | مستحق السداد ${c.due.toFixed(3)} KWD`
        : `- ${c.bank} (${c.active ? 'active' : 'closed'}): limit ${c.limit.toFixed(3)} | used ${c.outstanding.toFixed(3)} | available ${c.available.toFixed(3)} | due ${c.due.toFixed(3)} KWD`);
    }
  } else {
    lines.push(ar ? '- لا توجد بطاقات ائتمانية مسجلة.' : '- No credit cards recorded.');
  }

  // 5. Open Commitments & Upcoming Installments
  const openCommitments = real('commitments').filter(isRecordOpen);
  const openInstallments = real('installments').filter(isRecordOpen);
  const upcomingAll = [...openCommitments, ...openInstallments]
    .filter(r => r.date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const overdueCount = upcomingAll.filter(r => r.date < todayStr).length;
  lines.push(ar
    ? `\n[5] الالتزامات والأقساط المفتوحة (${openCommitments.length} التزام، ${openInstallments.length} قسط، متأخر: ${overdueCount}):`
    : `\n[5] Open Obligations & Installments (${openCommitments.length} commitments, ${openInstallments.length} installments, overdue: ${overdueCount}):`);
  for (const row of upcomingAll.slice(0, 12)) {
    const amt = parseFlexibleNumber(row.amount || 0);
    const tag = row.date < todayStr ? (ar ? ' [متأخر]' : ' [OVERDUE]') : '';
    lines.push(`- ${row.date}${tag} | ${row.title}: ${fmtNum(amt, row.currency || 'KWD')}`);
  }

  // 6. Salary Plan
  const salaryRows = real('salary');
  if (salaryRows.length) {
    lines.push(ar ? '\n[6] بنود الراتب والتخطيط:' : '\n[6] Salary & Planning Items:');
    for (const s of salaryRows.slice(0, 8)) {
      const amt = parseFlexibleNumber(s.amount || 0);
      lines.push(`- ${s.title} (${s.plannerType || 'income'}, ${s.recurrence || 'monthly'}): ${fmtNum(amt, s.currency || 'KWD')}`);
    }
  }

  // 7. Wealth, Liabilities & Goals
  const assets = real('wealth').filter(r => r.status !== 'disposed');
  const assetsByCur: Record<string, number> = {};
  const liabByCur: Record<string, number> = {};
  const propertySchedules = real('installments').filter(r => r.scheduleType === 'property' && r.assetId);
  for (const asset of assets) {
    const cur = asset.currency || 'KWD';
    const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
    assetsByCur[cur] = (assetsByCur[cur] ?? 0) + parseFlexibleNumber(asset.amount || 0) * share;
    const linked = propertySchedules.filter(r => r.assetId === asset.id);
    let liab = parseFlexibleNumber(asset.liabilityAmount || 0) * share;
    if (linked.length) {
      const head = linked[0];
      const propVal = parseFlexibleNumber(head.area || asset.area || 0) * parseFlexibleNumber(head.pricePerMeter || asset.pricePerMeter || 0) || parseFlexibleNumber(asset.amount || 0);
      const maint = parseFlexibleNumber(head.maintenanceDeposit || asset.maintenanceDeposit || 0);
      const dp = parseFlexibleNumber(head.downPayment || asset.downPayment || 0);
      const dpPaid = head.downPaymentStatus === 'paid' || asset.downPaymentStatus === 'paid' ? dp * share : 0;
      const ownerPaid = linked.reduce((sum, row) => {
        if (row.payments?.length) return sum + row.payments.filter(payment => payment.payer === 'owner').reduce((part, payment) => part + parseFlexibleNumber(payment.amount || 0), 0);
        if (row.tranches?.length) return sum + row.tranches.filter(tranche => tranche.status === 'collected').reduce((part, tranche) => part + parseFlexibleNumber(tranche.amount || 0), 0) * share;
        return sum + (row.status === 'paid' ? parseFlexibleNumber(row.amount || 0) * share : 0);
      }, 0);
      liab = Math.max(0, (propVal + maint) * share - dpPaid - ownerPaid);
    }
    liabByCur[cur] = (liabByCur[cur] ?? 0) + liab;
  }
  const goals = real('goals');
  lines.push(ar ? '\n[7] الثروة والأصول والأهداف:' : '\n[7] Wealth, Liabilities & Goals:');
  const allWealthCurrencies = Array.from(new Set([...Object.keys(assetsByCur), ...Object.keys(liabByCur)]));
  if (allWealthCurrencies.length) {
    for (const cur of allWealthCurrencies) {
      const a = assetsByCur[cur] ?? 0;
      const l = liabByCur[cur] ?? 0;
      lines.push(ar
        ? `- ${cur}: أصول ${fmtNum(a, cur)} | التزامات عقارية ${fmtNum(l, cur)} | صافي الأصول ${fmtNum(a - l, cur)}`
        : `- ${cur}: Assets ${fmtNum(a, cur)} | Property Liabilities ${fmtNum(l, cur)} | Net Assets ${fmtNum(a - l, cur)}`);
    }
  } else {
    lines.push(ar ? '- لا توجد أصول مسجلة.' : '- No assets recorded.');
  }
  lines.push(ar ? `- عدد الأهداف المالية: ${goals.length}` : `- Financial goals count: ${goals.length}`);
  for (const g of goals.slice(0, 5)) {
    lines.push(`  * ${g.title}: ${fmtNum(parseFlexibleNumber(g.amount || 0), g.currency || 'KWD')} (${g.date || '-'})`);
  }

  const fullText = lines.join('\n');
  return fullText.length > 5500 ? fullText.slice(0, 5450) + '\n...' : fullText;
}
