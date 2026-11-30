import { useCallback, useMemo } from 'react';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  computeAccountBalances,
  computeInstallmentOwnerAmounts,
  computePropertyFinancials,
  computeSmartGoalPlans,
  isBankImportedMoneyMovement,
  isPersonalIncomeOrExpense,
  readCreditCardStore,
  resolveInstallmentOwnerShare,
  shiftYearMonth,
  sumMoneyValues,
  type FinanceRecord,
  type SmartGoalOption,
} from '../../../domain/finance-selectors';
import { computeAccountingLedgers } from '../../../domain/bank-statement-accounting';
import {
  buildCommitmentRecords,
  buildExternalTableCommitments,
  computeInstallmentPaymentState,
  resolveOccurrenceForDueDate,
  type ProjectedCommitmentRow,
} from '../../../domain/payment-sync';
import type { EgyptTransferItem } from '../../../domain/egypt-transfer';
import { c } from '../constants';
import { today } from '../utils';
import type {
  CommitmentGroup,
  CommitmentOccurrence,
  Copy,
  Lang,
  ModuleSection,
  RecordItem,
  ScheduleGroup,
} from '../types';

export function useWorkspaceSelectors({
  all,
  section,
  language,
  query,
  egpToKwd,
  salaryDay,
  externalTableRevision,
  selectedScheduleId,
}: {
  all: Record<string, RecordItem[]>;
  section: ModuleSection;
  language: Lang;
  query: string;
  egpToKwd: number | null;
  salaryDay: number;
  externalTableRevision: number;
  selectedScheduleId: string | null;
}) {
  const rtl = language === 'ar';
  const text = useCallback((v: Copy) => (rtl ? v.ar : v.en), [rtl]);

  const workspaceSalaryDay = useMemo(() => {
    const row = (all.salary ?? []).find(
      r => !r.isDemo && r.plannerType === 'income' && Number(r.dueDay) >= 1 && Number(r.dueDay) <= 31
    );
    return row?.dueDay ? Number(row.dueDay) : 25;
  }, [all.salary]);

  const externalTableCommitments = useMemo<ProjectedCommitmentRow[]>(() => {
    let egyptItems: EgyptTransferItem[] = [];
    let householdItems: Array<{
      id: string;
      month?: string;
      title?: string;
      merchant?: string;
      category?: string;
      amount?: number | string;
      currency?: string;
      date?: string;
      status?: string;
      notes?: string;
    }> = [];
    try {
      const egyptRaw = localStorage.getItem('aamaly-egypt-transfer-v1');
      const egypt = egyptRaw ? (JSON.parse(egyptRaw) as { items?: EgyptTransferItem[] }) : {};
      if (Array.isArray(egypt.items)) egyptItems = egypt.items;
    } catch {
      /* Keep commitments usable if an auxiliary tracker store is malformed. */
    }
    try {
      const householdRaw = localStorage.getItem('aamaly-household-expenses-v1');
      const household = householdRaw ? (JSON.parse(householdRaw) as { items?: Array<Record<string, unknown>> }) : {};
      if (Array.isArray(household.items)) {
        householdItems = household.items
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map(item => ({
            id: typeof item.id === 'string' ? item.id : '',
            month: typeof item.month === 'string' ? item.month : undefined,
            title: typeof item.name === 'string' ? item.name : typeof item.title === 'string' ? item.title : '',
            merchant: typeof item.merchant === 'string' ? item.merchant : undefined,
            category: typeof item.category === 'string' ? item.category : undefined,
            amount: typeof item.amount === 'number' || typeof item.amount === 'string' ? item.amount : 0,
            currency: typeof item.currency === 'string' ? item.currency : 'KWD',
            date: typeof item.date === 'string' ? item.date : undefined,
            status: typeof item.status === 'string' ? item.status : undefined,
            payments: Array.isArray(item.payments) ? item.payments as Array<{ amount: number | string; accountDebitAmount?: number | string; date?: string; accountId?: string; ledgerEntryId?: string }> : undefined,
            notes: typeof item.notes === 'string' ? item.notes : undefined,
          }))
          .filter(item => Boolean(item.id && item.title));
      }
    } catch {
      /* Keep commitments usable if an auxiliary tracker store is malformed. */
    }
    return buildExternalTableCommitments({ egyptItems, householdItems, todayIso: today() });
  }, [externalTableRevision]);

  const records = useMemo<RecordItem[]>(() => {
    if (section === 'money') {
      return (all.money ?? []).filter(row => row.kind === 'bank' || row.kind === 'cash');
    }
    if (section === 'commitments') {
      return buildCommitmentRecords({
        workspace: {
          money: (all.money ?? []).filter(
            row => !isBankImportedMoneyMovement(row as unknown as FinanceRecord)
          ) as unknown as FinanceRecord[],
          commitments: (all.commitments ?? []) as unknown as FinanceRecord[],
          installments: (all.installments ?? []) as unknown as FinanceRecord[],
          salary: (all.salary ?? []) as unknown as FinanceRecord[],
          wealth: (all.wealth ?? []) as unknown as FinanceRecord[],
        },
        externalCommitments: externalTableCommitments,
        salaryDay: workspaceSalaryDay,
        todayIso: today(),
      }).map(row => {
        if (!row.sourceInstallmentId) return row as unknown as RecordItem;
        const hay = `${row.related || ''} ${row.title || ''} ${row.category || ''}`.toLocaleLowerCase();
        const resolvedCategory =
          row.rowType === 'maintenance'
            ? 'وديعة صيانة'
            : /سيار|عربي|مركب|موتوسيكل|car|vehicle|auto/.test(hay)
              ? 'قسط سيارة'
              : row.scheduleType === 'association' || /جمعي|association/.test(hay)
                ? 'جمعية'
                : /مصاريف السكن|إيجار|ايجار|كهرباء|مياه|إنترنت|انترنت|housing|rent/.test(hay) ||
                    (/سكن/.test(hay) && row.scheduleType !== 'property')
                  ? 'سكن'
                  : row.scheduleType === 'property' || /عقار|شقة|شقه|فيلا|وحدة|أرض|ارض|property|apartment|villa/.test(hay)
                    ? 'قسط عقاري'
                    : row.category || 'أقساط أخرى';
        return {
          ...(row as unknown as RecordItem),
          category: resolvedCategory,
          plannerCategory: resolvedCategory,
        };
      });
    }
    return all[section] ?? [];
  }, [all, section, externalTableCommitments, workspaceSalaryDay]);

  const availableBalances = useMemo(
    () => computeAccountBalances((all.money ?? []).filter(row => !row.isDemo) as unknown as FinanceRecord[]),
    [all.money]
  );

  const demoCount = records.filter(r => r.isDemo).length;

  const visible = useMemo(
    () =>
      records.filter(r =>
        [r.title, r.details, r.related, r.status].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())
      ),
    [records, query]
  );

  const goalPlanning = useMemo(() => {
    const smart = computeSmartGoalPlans(all, availableBalances, readCreditCardStore(), today(), 0.25, salaryDay, egpToKwd);
    return {
      ...smart,
      plans: smart.plans.map(plan => ({
        ...plan,
        deadline: plan.goal.goalDeadline || '',
        progressPercent: plan.target > 0 ? Math.min(100, (plan.saved / plan.target) * 100) : 0,
      })),
    };
  }, [all, availableBalances, egpToKwd, salaryDay]);

  const goalOptionCompletionDate = useCallback((option: SmartGoalOption, startDate: string) => {
    if (option.months === null) return '';
    const completionMonth = shiftYearMonth(startDate.slice(0, 7), Math.max(0, option.months - 1));
    const [year, month] = completionMonth.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    return `${completionMonth}-${String(lastDay).padStart(2, '0')}`;
  }, []);

  const commitmentOccurrences = useCallback(
    (record: RecordItem): CommitmentOccurrence[] => {
      const projected = record as unknown as ProjectedCommitmentRow;
      const moneyRows = (all.money ?? []) as unknown as FinanceRecord[];
      const todayIso = today();
      if (record.sourceInstallmentId) {
        const paidAmt = typeof projected.paidAmount === 'number' ? projected.paidAmount : 0;
        const remAmt =
          typeof projected.remainingAmount === 'number'
            ? projected.remainingAmount
            : parseFlexibleNumber(record.amount || 0);
        return [
          {
            id: record.id + '-' + (record.date || 'once'),
            date: record.date || '',
            amount: record.amount,
            status: record.status,
            paidAmount: paidAmt,
            remainingAmount: record.status === 'paid' ? 0 : remAmt,
            record,
          },
        ];
      }
      if (record.sourceDownPaymentId || !record.recurrence || record.recurrence === 'once') {
        const resolved = resolveOccurrenceForDueDate(
          record as unknown as FinanceRecord,
          record.date || '',
          workspaceSalaryDay,
          todayIso,
          moneyRows
        );
        return [
          {
            id: record.id + '-' + (record.date || 'once'),
            date: resolved.paidDate || record.date || '',
            amount: resolved.isPaid ? String(resolved.paidAmount) : String(resolved.remainingAmount),
            status: resolved.status,
            paidAmount: resolved.paidAmount,
            remainingAmount: resolved.remainingAmount,
            record,
          },
        ];
      }
      const startValue = record.startDate || record.date;
      if (!startValue) {
        const amt = parseFlexibleNumber(record.amount || 0);
        return [
          {
            id: record.id + '-undated',
            date: '',
            amount: record.amount,
            status: record.status,
            paidAmount: 0,
            remainingAmount: record.status === 'paid' ? 0 : amt,
            record,
          },
        ];
      }
      const start = new Date(startValue + 'T12:00:00');
      if (!Number.isFinite(start.getTime())) {
        const amt = parseFlexibleNumber(record.amount || 0);
        return [
          {
            id: record.id + '-undated',
            date: startValue,
            amount: record.amount,
            status: record.status,
            paidAmount: 0,
            remainingAmount: record.status === 'paid' ? 0 : amt,
            record,
          },
        ];
      }
      const end = record.endDate
        ? new Date(record.endDate + 'T12:00:00')
        : new Date(new Date().getFullYear(), new Date().getMonth() + 12, 1);
      const step = record.recurrence === 'yearly' ? 12 : 1;
      const dueDay = Math.max(1, Math.min(31, Number(record.dueDay) || start.getDate()));
      const rows: CommitmentOccurrence[] = [];
      for (
        let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
        cursor <= end && rows.length < 120;
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + step, 1)
      ) {
        const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
        const date =
          cursor.getFullYear() +
          '-' +
          String(cursor.getMonth() + 1).padStart(2, '0') +
          '-' +
          String(Math.min(dueDay, lastDay)).padStart(2, '0');
        const month = date.slice(0, 7);
        const resolved = resolveOccurrenceForDueDate(
          record as unknown as FinanceRecord,
          date,
          workspaceSalaryDay,
          todayIso,
          moneyRows
        );
        rows.push({
          id: record.id + '-' + month,
          date,
          amount: resolved.isPaid ? String(resolved.paidAmount) : String(resolved.remainingAmount),
          status: resolved.status,
          paidAmount: resolved.paidAmount,
          remainingAmount: resolved.remainingAmount,
          record,
        });
      }
      return rows;
    },
    [all.money, workspaceSalaryDay]
  );

  const commitmentGroups = useMemo<CommitmentGroup[]>(() => {
    if (section !== 'commitments') return [];
    const groups = new Map<string, CommitmentGroup>();
    for (const record of records) {
      const rawCategory = (record.category || record.plannerCategory || 'أخرى').trim();
      const titleHay = `${record.title || ''} ${record.related || ''}`.toLocaleLowerCase();
      const category =
        rawCategory === 'قسط عقاري' || rawCategory === 'قسط عقار'
          ? /سيار|عربي|مركب|موتوسيكل|car|vehicle|auto/.test(titleHay)
            ? 'قسط سيارة'
            : /مصاريف السكن|إيجار|ايجار|كهرباء|مياه|إنترنت|انترنت|سكن|housing|rent/.test(titleHay) &&
                record.scheduleType !== 'property'
              ? 'سكن'
              : rawCategory
          : rawCategory;
      const isInstallmentSchedule = !!record.sourceInstallmentId && !!record.scheduleId;
      const scheduleTitle = isInstallmentSchedule
        ? (record.related || record.title.replace(/^القسط\s+[^–-]+[–-]\s*/i, '')).trim()
        : record.title;
      const key = isInstallmentSchedule
        ? ['schedule', record.scheduleId, record.currency].join('|||')
        : [record.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase(), record.currency, category.toLocaleLowerCase()].join(
            '|||'
          );
      const title = isInstallmentSchedule ? text(c('أقساط ', 'Installments: ')) + scheduleTitle : record.title;
      const group = groups.get(key) ?? { key, title, currency: record.currency, category, records: [], occurrences: [] };
      group.records.push(record);
      group.occurrences.push(...commitmentOccurrences(record));
      groups.set(key, group);
    }
    return [...groups.values()]
      .filter(group =>
        [group.title, group.category, ...group.records.map(row => [row.details, row.related].join(' '))]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase())
      )
      .map(group => ({ ...group, occurrences: group.occurrences.slice().sort((a, b) => a.date.localeCompare(b.date)) }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [records, query, section, commitmentOccurrences, text]);

  const totals = useMemo(
    () =>
      records.reduce((acc, r) => {
        if (section === 'installments') {
          const { share } = resolveInstallmentOwnerShare(
            r as unknown as FinanceRecord,
            (all.wealth ?? []) as unknown as FinanceRecord[]
          );
          const { ownerRemaining } = computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share);
          if (ownerRemaining > 0.0005) acc[r.currency] = sumMoneyValues([acc[r.currency] ?? 0, ownerRemaining]);
          return acc;
        }
        if (String(r.amount ?? '').trim() && Number.isFinite(parseFlexibleNumber(r.amount))) {
          acc[r.currency] = sumMoneyValues([acc[r.currency] ?? 0, r.amount]);
        }
        return acc;
      }, {} as Record<string, number>),
    [records, section, all.wealth]
  );

  const wealthTotals = useMemo(
    () =>
      (all.wealth ?? [])
        .filter(asset => !asset.isDemo && asset.status !== 'disposed')
        .reduce((acc, asset) => {
          const currency = asset.currency || 'KWD';
          const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
          acc[currency] = sumMoneyValues([acc[currency] ?? 0, parseFlexibleNumber(asset.amount || 0) * share]);
          return acc;
        }, {} as Record<string, number>),
    [all.wealth]
  );

  const wealthLiabilities = useMemo(() => {
    const assets = (all.wealth ?? []).filter(asset => !asset.isDemo && asset.status !== 'disposed');
    return assets.reduce((acc, asset) => {
      const currency = asset.currency || 'KWD';
      const share = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100'))) / 100;
      let remaining = 0;
      if ((asset.assetType ?? 'property') === 'property') {
        const linkedRows = (all.installments ?? []).filter(
          row =>
            row.scheduleType === 'property' &&
            (row.assetId === asset.id || (row.related || '').trim().toLocaleLowerCase() === asset.title.trim().toLocaleLowerCase())
        );
        remaining = computePropertyFinancials(
          asset as unknown as FinanceRecord,
          linkedRows as unknown as FinanceRecord[]
        ).ownerLiability;
      } else {
        const linkedRows = (all.installments ?? []).filter(row => row.assetId === asset.id);
        if (linkedRows.length) {
          remaining = linkedRows.reduce((sum, row) => {
            const outstandingOwnerShare = computeInstallmentOwnerAmounts(
              row as unknown as FinanceRecord,
              share
            ).ownerRemaining;
            return sumMoneyValues([sum, outstandingOwnerShare]);
          }, 0);
        } else {
          remaining = Math.max(0, parseFlexibleNumber(asset.liabilityAmount || 0)) * share;
        }
      }
      acc[currency] = sumMoneyValues([acc[currency] ?? 0, remaining]);
      return acc;
    }, {} as Record<string, number>);
  }, [all.wealth, all.installments]);

  const wealthCashTotals = useMemo(
    () =>
      (all.money ?? [])
        .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
        .reduce((acc, account) => {
          const currency = account.currency || 'KWD';
          acc[currency] = sumMoneyValues([
            acc[currency] ?? 0,
            availableBalances[account.id] ?? parseFlexibleNumber(account.openingBalance ?? account.amount ?? 0),
          ]);
          return acc;
        }, {} as Record<string, number>),
    [all.money, availableBalances]
  );

  const accountingLedgers = useMemo(
    () => computeAccountingLedgers((all.money ?? []) as unknown as FinanceRecord[], (all.people ?? []) as unknown as FinanceRecord[]),
    [all.money, all.people]
  );

  const wealthNetWorth = useMemo(() => {
    const currencies = new Set([
      ...Object.keys(wealthTotals),
      ...Object.keys(wealthCashTotals),
      ...Object.keys(wealthLiabilities),
      ...Object.keys(accountingLedgers.nonPersonalCashByCurrency),
      ...Object.keys(accountingLedgers.personalReceivablesByCurrency),
      ...Object.keys(accountingLedgers.personalPayablesByCurrency),
    ]);
    return Object.fromEntries(
      [...currencies].map(currency => [
        currency,
        sumMoneyValues([
          wealthTotals[currency] ?? 0,
          wealthCashTotals[currency] ?? 0,
          -(wealthLiabilities[currency] ?? 0),
          -(accountingLedgers.nonPersonalCashByCurrency[currency] ?? 0),
          accountingLedgers.personalReceivablesByCurrency[currency] ?? 0,
          -(accountingLedgers.personalPayablesByCurrency[currency] ?? 0),
        ]),
      ])
    );
  }, [
    wealthTotals,
    wealthCashTotals,
    wealthLiabilities,
    accountingLedgers.nonPersonalCashByCurrency,
    accountingLedgers.personalReceivablesByCurrency,
    accountingLedgers.personalPayablesByCurrency,
  ]);

  const moneyReportTotals = useMemo(
    () =>
      (all.money ?? [])
        .filter(row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord))
        .reduce((acc, row) => {
          const amount = parseFlexibleNumber(row.amount || 0);
          if (!Number.isFinite(amount)) return acc;
          const currency = row.currency || 'KWD';
          if (!acc[currency]) acc[currency] = { income: 0, expense: 0, net: 0 };
          const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
          if (isIncome) acc[currency].income = sumMoneyValues([acc[currency].income, amount]);
          else acc[currency].expense = sumMoneyValues([acc[currency].expense, amount]);
          acc[currency].net = sumMoneyValues([acc[currency].income, -acc[currency].expense]);
          return acc;
        }, {} as Record<string, { income: number; expense: number; net: number }>),
    [all.money]
  );

  const accountReconciliation = useMemo(() => {
    const rows = (all.money ?? []).filter(row => !row.isDemo);
    const accounts = rows.filter(row => row.kind === 'bank' || row.kind === 'cash');
    const currencies = [...new Set(accounts.map(account => account.currency || 'KWD'))];
    return currencies.map(currency => {
      const currencyAccounts = accounts.filter(account => (account.currency || 'KWD') === currency);
      const openingValues = currencyAccounts.map(account => account.openingBalance ?? account.amount ?? 0);
      const opening = sumMoneyValues(openingValues);
      const ending = sumMoneyValues(currencyAccounts.map(account => availableBalances[account.id] ?? 0));
      const linked = rows.filter(
        row =>
          row.status !== 'pending' &&
          row.balanceEffect !== 'statement_only' &&
          row.currency === currency &&
          row.kind !== 'bank' &&
          row.kind !== 'cash' &&
          row.kind !== 'transfer' &&
          currencyAccounts.some(account =>
            row.accountId
              ? row.accountId === account.id
              : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()
          )
      );
      const incomeRows = linked.filter(row => row.kind === 'income' || (row.kind !== 'expense' && row.movementDirection === 'in'));
      const expenseRows = linked.filter(row => row.kind === 'expense' || (row.kind !== 'income' && row.movementDirection === 'out'));
      const linkedIncome = sumMoneyValues(incomeRows.map(row => row.amount || 0));
      const linkedExpense = sumMoneyValues(expenseRows.map(row => row.amount || 0));
      const outgoingTransferRows = rows.filter(
        row =>
          row.kind === 'transfer' &&
          row.status !== 'pending' &&
          row.balanceEffect !== 'statement_only' &&
          (!row.toCurrency || row.toCurrency === row.currency || Boolean(row.convertedAmount)) &&
          row.currency === currency &&
          currencyAccounts.some(account =>
            row.fromAccountId
              ? row.fromAccountId === account.id
              : (row.fromAccount ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()
          )
      );
      const incomingTransferRows = rows.filter(
        row =>
          row.kind === 'transfer' &&
          row.status !== 'pending' &&
          row.balanceEffect !== 'statement_only' &&
          (!row.toCurrency || row.toCurrency === row.currency || Boolean(row.convertedAmount)) &&
          (row.toCurrency || row.currency) === currency &&
          currencyAccounts.some(account =>
            row.toAccountId
              ? row.toAccountId === account.id
              : (row.toAccount ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()
          )
      );
      const outgoingTransfers = sumMoneyValues(outgoingTransferRows.map(row => row.amount || 0));
      const incomingTransfers = sumMoneyValues(
        incomingTransferRows.map(row =>
          row.toCurrency && row.toCurrency !== row.currency ? row.convertedAmount || row.amount || 0 : row.amount || 0
        )
      );
      const expected = sumMoneyValues([
        ...openingValues,
        ...incomeRows.map(row => row.amount || 0),
        ...incomingTransferRows.map(row =>
          row.toCurrency && row.toCurrency !== row.currency ? row.convertedAmount || row.amount || 0 : row.amount || 0
        ),
        ...expenseRows.map(row => -parseFlexibleNumber(row.amount || 0)),
        ...outgoingTransferRows.map(row => -parseFlexibleNumber(row.amount || 0)),
      ]);
      const difference = sumMoneyValues([ending, -expected]);
      return {
        currency,
        opening,
        linkedIncome,
        linkedExpense,
        outgoingTransfers,
        incomingTransfers,
        expected,
        ending,
        difference,
        accountCount: currencyAccounts.length,
      };
    });
  }, [all.money, availableBalances]);

  const moneyCategoryTotals = useMemo(
    () =>
      (all.money ?? [])
        .filter(row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord))
        .reduce((acc, row) => {
          const key = (row.currency || 'KWD') + '|||' + (row.category || 'غير مصنف');
          if (!acc[key]) acc[key] = { income: 0, expense: 0 };
          const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
          acc[key][isIncome ? 'income' : 'expense'] = sumMoneyValues([
            acc[key][isIncome ? 'income' : 'expense'],
            row.amount || 0,
          ]);
          return acc;
        }, {} as Record<string, { income: number; expense: number }>),
    [all.money]
  );

  const unlinkedMoneyTotals = useMemo(() => {
    const rows = (all.money ?? []).filter(
      row => !row.isDemo && row.status !== 'pending' && isPersonalIncomeOrExpense(row as unknown as FinanceRecord)
    );
    const accounts = (all.money ?? []).filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'));
    return rows
      .filter(
        row =>
          !accounts.some(account =>
            row.accountId
              ? row.accountId === account.id
              : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === account.title.trim().toLocaleLowerCase()
          )
      )
      .reduce((acc, row) => {
        const currency = row.currency || 'KWD';
        if (!acc[currency]) acc[currency] = { income: 0, expense: 0 };
        const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
        acc[currency][isIncome ? 'income' : 'expense'] = sumMoneyValues([
          acc[currency][isIncome ? 'income' : 'expense'],
          row.amount || 0,
        ]);
        return acc;
      }, {} as Record<string, { income: number; expense: number }>);
  }, [all.money]);

  const moneyMonthlyTotals = useMemo(() => {
    const grouped = (all.money ?? [])
      .filter(
        row =>
          !row.isDemo &&
          row.status !== 'pending' &&
          isPersonalIncomeOrExpense(row as unknown as FinanceRecord) &&
          /^\d{4}-\d{2}/.test(row.date || '')
      )
      .reduce((acc, row) => {
        const currency = row.currency || 'KWD';
        const month = row.date.slice(0, 7);
        const key = month + '|||' + currency;
        if (!acc[key]) acc[key] = { month, currency, income: 0, expense: 0 };
        const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
        acc[key][isIncome ? 'income' : 'expense'] = sumMoneyValues([
          acc[key][isIncome ? 'income' : 'expense'],
          row.amount || 0,
        ]);
        return acc;
      }, {} as Record<string, { month: string; currency: string; income: number; expense: number }>);
    return Object.values(grouped)
      .sort((a, b) => b.month.localeCompare(a.month) || a.currency.localeCompare(b.currency))
      .slice(0, 18);
  }, [all.money]);

  const count = records.length;
  const paid =
    section === 'installments'
      ? records.filter(r => {
          const { share } = resolveInstallmentOwnerShare(
            r as unknown as FinanceRecord,
            (all.wealth ?? []) as unknown as FinanceRecord[]
          );
          return computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share).isOwnerPaid;
        }).length
      : records.filter(r => ['paid', 'received', 'done', 'completed'].includes(r.status)).length;

  const scheduleGroups = useMemo<ScheduleGroup[]>(() => {
    const groups = new Map<string, RecordItem[]>();
    for (const row of records) {
      const key = row.scheduleId ?? row.id;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    const wealthList = (all.wealth ?? []) as unknown as FinanceRecord[];
    return [...groups.entries()].map(([id, rows]) => {
      const head = rows[0];
      const { share: ownerShare, ownershipPercent, asset } = resolveInstallmentOwnerShare(
        head as unknown as FinanceRecord,
        wealthList
      );
      const totalAmount = rows.reduce(
        (sum, r) =>
          sum +
          (r.tranches?.length
            ? r.tranches.reduce((v, t) => v + parseFlexibleNumber(t.amount || 0), 0)
            : parseFlexibleNumber(r.amount || 0)),
        0
      );
      const paidAmount = rows.reduce(
        (sum, r) =>
          sum +
          (r.payments?.length
            ? r.payments.reduce((v, p) => v + parseFlexibleNumber(p.amount || 0), 0)
            : r.tranches?.length
              ? r.tranches.filter(t => t.status === 'collected').reduce((v, t) => v + parseFlexibleNumber(t.amount || 0), 0)
              : r.status === 'paid'
                ? parseFlexibleNumber(r.amount || 0)
                : 0),
        0
      );
      const rowStates = rows.map(r =>
        computeInstallmentPaymentState(r as unknown as FinanceRecord, ownerShare, today(), workspaceSalaryDay)
      );
      const ownerTotalAmount = sumMoneyValues(rowStates.map(s => s.ownerAmount));
      const ownerPaidAmount = sumMoneyValues(rowStates.map(s => s.ownerPaid));
      const ownerCompletedCount = rowStates.filter(s => s.isOwnerPaid).length;
      const fullyCompletedCount = rowStates.filter(s => s.isFullyPaid).length;
      const partnerRemainingAmount = sumMoneyValues(rowStates.map(s => s.partnerRemaining));
      return {
        id,
        rows,
        head,
        paidAmount,
        totalAmount,
        ownerShare,
        ownershipPercent,
        linkedAssetId: asset?.id,
        ownerTotalAmount,
        ownerPaidAmount,
        ownerCompletedCount,
        fullyCompletedCount,
        partnerRemainingAmount,
      };
    });
  }, [records, all.wealth, workspaceSalaryDay]);

  const selectedGroup = scheduleGroups.find(group => group.id === selectedScheduleId);
  const linkedProperty = selectedGroup
    ? (all.wealth ?? []).find(asset => asset.id === (selectedGroup.head.assetId || selectedGroup.linkedAssetId))
    : undefined;
  const selectedPropertyFinancials =
    selectedGroup?.head.scheduleType === 'property'
      ? computePropertyFinancials(
          linkedProperty as unknown as FinanceRecord | undefined,
          selectedGroup.rows as unknown as FinanceRecord[]
        )
      : undefined;
  const propertyValue = selectedPropertyFinancials?.propertyValue ?? selectedGroup?.totalAmount ?? 0;
  const downPaymentAmount = selectedPropertyFinancials?.downPayment ?? 0;
  const maintenanceDepositAmount = selectedPropertyFinancials?.maintenanceDeposit ?? 0;
  const adminFeesAmount = selectedPropertyFinancials?.adminFees ?? 0;
  const adminFeesIsPaid = adminFeesAmount <= 0 || (selectedPropertyFinancials?.adminFeesPaid ?? 0) + 0.0005 >= adminFeesAmount;
  const insuranceFeeAmount = selectedPropertyFinancials?.insuranceFee ?? 0;
  const insuranceIsPaid = insuranceFeeAmount <= 0 || (selectedPropertyFinancials?.insurancePaid ?? 0) + 0.0005 >= insuranceFeeAmount;
  const maintenanceIsPaid =
    maintenanceDepositAmount <= 0 || (selectedPropertyFinancials?.maintenancePaid ?? 0) + 0.0005 >= maintenanceDepositAmount;
  const totalPropertyCost = selectedPropertyFinancials?.totalCost ?? propertyValue;
  const propertyPaidAmount = selectedPropertyFinancials?.totalPaid ?? selectedGroup?.paidAmount ?? 0;
  const selectedScheduleTitle =
    selectedGroup?.head.scheduleType === 'property'
      ? linkedProperty?.title || selectedGroup.head.related || selectedGroup.head.title
      : selectedGroup?.head.title ?? '';

  return {
    workspaceSalaryDay,
    externalTableCommitments,
    records,
    availableBalances,
    demoCount,
    visible,
    goalPlanning,
    goalOptionCompletionDate,
    commitmentOccurrences,
    commitmentGroups,
    totals,
    wealthTotals,
    wealthLiabilities,
    wealthCashTotals,
    accountingLedgers,
    wealthNetWorth,
    moneyReportTotals,
    accountReconciliation,
    moneyCategoryTotals,
    unlinkedMoneyTotals,
    moneyMonthlyTotals,
    count,
    paid,
    scheduleGroups,
    selectedGroup,
    linkedProperty,
    selectedPropertyFinancials,
    propertyValue,
    downPaymentAmount,
    maintenanceDepositAmount,
    adminFeesAmount,
    adminFeesIsPaid,
    insuranceFeeAmount,
    insuranceIsPaid,
    maintenanceIsPaid,
    totalPropertyCost,
    propertyPaidAmount,
    selectedScheduleTitle,
  };
}
