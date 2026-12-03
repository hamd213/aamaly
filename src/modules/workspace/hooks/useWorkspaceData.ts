import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseFlexibleNumber } from '../../../domain/money';
import type { FinanceRecord } from '../../../domain/finance-selectors';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  findMatchingCategory,
  findMatchingEntity,
  mergeUniqueCategories,
  MONEY_CATEGORIES_STORAGE_KEY,
  STATEMENT_MEMORY_STORAGE_KEY,
  type CustomMoneyCategoriesStore,
  type StatementClassificationMemory,
} from '../../../domain/bank-statement-accounting';
import { appendAuditEntries, AUDIT_LOG_KEY, buildWorkspaceAuditEntries, readAuditLog } from '../../../lib/audit-log';
import { appendUndoEntries, buildWorkspaceUndoEntries, readUndoHistory, UNDO_HISTORY_KEY } from '../../../lib/workspace-undo';
import { recordDeletedIds, restoreDeletedIds, useCloudSync } from '../../../lib/cloud-sync';
import type { BankAccountOption, BankExpenseRemovalFilter, TableLedgerEntry } from '../../../domain/table-payment-posting';
import {
  c,
  CREDIT_CARDS_KEY,
  defaultCommitmentCategories,
  HOUSEHOLD_VARIANCE_OVERRIDES_KEY,
  STORAGE_KEY,
} from '../constants';
import { readAll, readHouseholdVarianceOverrides, syncCardFeeCommitments } from '../storage';
import { currencyFormat, sanitizeWorkspaceRecords, today } from '../utils';
import type { Copy, CreditCardAccount, Lang, ModuleSection, RecordItem } from '../types';

export function useWorkspaceData({
  section,
  language,
  onNotice,
}: {
  section: ModuleSection;
  language: Lang;
  onNotice: (message: string) => void;
}) {
  const { syncNow, ready: cloudReady, syncing: cloudSyncing, offline: cloudOffline } = useCloudSync();
  const rtl = language === 'ar';
  const text = useCallback((v: Copy) => (rtl ? v.ar : v.en), [rtl]);

  const [salaryLineOrder, setSalaryLineOrder] = useState<string[]>(() => {
    try {
      const value = localStorage.getItem('aamaly-salary-row-order-v1');
      const parsed = value ? JSON.parse(value) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [draggedSalaryLine, setDraggedSalaryLine] = useState<string | null>(null);
  const reorderSalaryLine = (targetKey: string) => {
    if (!draggedSalaryLine || draggedSalaryLine === targetKey) {
      setDraggedSalaryLine(null);
      return;
    }
    const keys = Array.from(document.querySelectorAll<HTMLTableRowElement>('.sp-salary-screen .sp-table tbody tr[data-salary-line-key]'))
      .filter(
        row =>
          !row.classList.contains('sp-row-opening') &&
          !row.classList.contains('sp-row-income-total') &&
          !row.classList.contains('sp-row-expense-total') &&
          !row.classList.contains('sp-row-net-total')
      )
      .map(row => row.dataset.salaryLineKey)
      .filter((key): key is string => Boolean(key));
    const from = keys.indexOf(draggedSalaryLine);
    const to = keys.indexOf(targetKey);
    if (from >= 0 && to >= 0) {
      keys.splice(from, 1);
      keys.splice(to, 0, draggedSalaryLine);
      setSalaryLineOrder(keys);
    }
    setDraggedSalaryLine(null);
  };
  useEffect(() => {
    try {
      const serialized = JSON.stringify(salaryLineOrder);
      if (localStorage.getItem('aamaly-salary-row-order-v1') !== serialized) {
        localStorage.setItem('aamaly-salary-row-order-v1', serialized);
        syncNow();
      }
    } catch {
      /* optional display preference */
    }
  }, [salaryLineOrder, syncNow]);

  const initialPrunedIdsRef = useRef<string[]>([]);
  const [all, setAllState] = useState<Record<string, RecordItem[]>>(() => {
    const { cleaned, prunedIds } = sanitizeWorkspaceRecords(readAll(), true);
    initialPrunedIdsRef.current = prunedIds;
    return cleaned;
  });
  const skipMutationMetadataRef = useRef(false);
  const setAll = useCallback(
    (update: Record<string, RecordItem[]> | ((previous: Record<string, RecordItem[]>) => Record<string, RecordItem[]>)) => {
      const now = new Date().toISOString();
      setAllState(previous => {
        const candidate = typeof update === 'function' ? update(previous) : update;
        const { cleaned: next } = sanitizeWorkspaceRecords(candidate);
        if (JSON.stringify(next) === JSON.stringify(previous)) return previous;
        if (skipMutationMetadataRef.current) {
          skipMutationMetadataRef.current = false;
          return next;
        }
        const timestamped = Object.fromEntries(
          Object.entries(next).map(([sec, rows]) => {
            const oldById = new Map((previous[sec] ?? []).map(row => [row.id, row]));
            return [
              sec,
              rows.map(row => {
                const old = oldById.get(row.id);
                if (!old) return { ...row, updatedAt: row.updatedAt || now };
                const { updatedAt: _oldTimestamp, ...oldData } = old;
                const { updatedAt: _newTimestamp, ...newData } = row;
                return JSON.stringify(oldData) === JSON.stringify(newData) ? row : { ...row, updatedAt: now };
              }),
            ];
          })
        ) as Record<string, RecordItem[]>;
        return timestamped;
      });
    },
    []
  );

  const [egpToKwd, setEgpToKwd] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem('aamaly-fx-egp-kwd-v1');
      const parsed = saved ? (JSON.parse(saved) as { rate?: number }) : null;
      return parsed?.rate && Number.isFinite(parsed.rate) && parsed.rate > 0 ? parsed.rate : null;
    } catch {
      return null;
    }
  });
  const [usdToKwd, setUsdToKwd] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem('aamaly-fx-egp-kwd-v1');
      const parsed = saved ? (JSON.parse(saved) as { usdToKwd?: number }) : null;
      return parsed?.usdToKwd && Number.isFinite(parsed.usdToKwd) && parsed.usdToKwd > 0 ? parsed.usdToKwd : null;
    } catch {
      return null;
    }
  });
  const [fxUpdatedAt, setFxUpdatedAt] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('aamaly-fx-egp-kwd-v1');
      return saved ? (JSON.parse(saved) as { updatedAt?: string }).updatedAt || '' : '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const refresh = async () => {
      try {
        const raw = localStorage.getItem('aamaly-fx-egp-kwd-v1');
        const cached = raw ? (JSON.parse(raw) as { rate?: number; usdToKwd?: number; nextUpdateUnix?: number }) : null;
        if (cached?.rate && cached?.usdToKwd && cached.nextUpdateUnix && Date.now() / 1000 < cached.nextUpdateUnix) {
          if (active) setUsdToKwd(cached.usdToKwd);
          return;
        }
        const response = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
        if (!response.ok) throw new Error('Exchange rate request failed');
        const data = (await response.json()) as {
          result?: string;
          rates?: Record<string, number>;
          time_last_update_utc?: string;
          time_next_update_unix?: number;
        };
        const egp = data.rates?.EGP;
        const kwd = data.rates?.KWD;
        if (data.result !== 'success' || !egp || !kwd) throw new Error('EGP/KWD rate unavailable');
        const rate = kwd / egp;
        const updatedAt = data.time_last_update_utc || new Date().toISOString();
        localStorage.setItem(
          'aamaly-fx-egp-kwd-v1',
          JSON.stringify({
            rate,
            usdToKwd: kwd,
            updatedAt,
            nextUpdateUnix: data.time_next_update_unix || Math.floor(Date.now() / 1000) + 86400,
            provider: 'ExchangeRate-API Open Access',
          })
        );
        syncNow();
        if (active) {
          setEgpToKwd(rate);
          setUsdToKwd(kwd);
          setFxUpdatedAt(updatedAt);
        }
      } catch {
        /* retain the last successfully cached rate */
      } finally {
        window.clearTimeout(timer);
      }
    };
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const dualCurrencyFormat = useCallback(
    (amount: string | number, currency: string, historicalKwdAmount?: string) => {
      const primary = currencyFormat(String(amount), currency, language);
      if (currency !== 'EGP') return primary;
      const kwdAmount = historicalKwdAmount || (egpToKwd ? String(parseFlexibleNumber(amount) * egpToKwd) : '');
      return kwdAmount ? '≈ ' + currencyFormat(kwdAmount, 'KWD', language) + ' · ' + primary : primary;
    },
    [egpToKwd, language]
  );

  const convertSalaryItemToKwd = useCallback(
    (row: RecordItem): RecordItem => {
      if (row.currency !== 'EGP' || !egpToKwd) return row;
      const originalAmount = row.amount;
      const originalActualAmount = row.actualAmount;
      const converted: RecordItem = {
        ...row,
        amount: (parseFlexibleNumber(row.amount || 0) * egpToKwd).toFixed(3),
        currency: 'KWD',
        originalAmount,
        originalCurrency: 'EGP',
        originalActualAmount,
        details: [row.details, 'القيمة الأصلية: ' + originalAmount + ' جنيه مصري'].filter(Boolean).join(' · '),
      };
      if (originalActualAmount) converted.actualAmount = (parseFlexibleNumber(originalActualAmount) * egpToKwd).toFixed(3);
      // Preserve the actual KWD debit recorded when this installment was paid.
      // Do not revalue a posted payment using today's EGP/KWD exchange rate.
      if (row.actualAmountKwd) converted.actualAmount = parseFlexibleNumber(row.actualAmountKwd).toFixed(3);
      return converted;
    },
    [egpToKwd]
  );

  const [moneyCategories, setMoneyCategories] = useState<CustomMoneyCategoriesStore>(() => {
    try {
      const raw = localStorage.getItem(MONEY_CATEGORIES_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Partial<CustomMoneyCategoriesStore>) : null;
      return {
        expense: mergeUniqueCategories(DEFAULT_EXPENSE_CATEGORIES, Array.isArray(parsed?.expense) ? parsed.expense : []),
        income: mergeUniqueCategories(DEFAULT_INCOME_CATEGORIES, Array.isArray(parsed?.income) ? parsed.income : []),
      };
    } catch {
      return { expense: [...DEFAULT_EXPENSE_CATEGORIES], income: [...DEFAULT_INCOME_CATEGORIES] };
    }
  });
  const [statementMemory, setStatementMemory] = useState<StatementClassificationMemory>(() => {
    try {
      const raw = localStorage.getItem(STATEMENT_MEMORY_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as StatementClassificationMemory) : null;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      const serialized = JSON.stringify(moneyCategories);
      if (localStorage.getItem(MONEY_CATEGORIES_STORAGE_KEY) !== serialized) {
        localStorage.setItem(MONEY_CATEGORIES_STORAGE_KEY, serialized);
        syncNow();
      }
    } catch {
      /* categories remain available in memory for this session */
    }
  }, [moneyCategories, syncNow]);
  useEffect(() => {
    try {
      const serialized = JSON.stringify(statementMemory);
      if (localStorage.getItem(STATEMENT_MEMORY_STORAGE_KEY) !== serialized) {
        localStorage.setItem(STATEMENT_MEMORY_STORAGE_KEY, serialized);
        syncNow();
      }
    } catch {
      /* memory remains available in memory for this session */
    }
  }, [statementMemory, syncNow]);

  const handleCreateMoneyCategory = useCallback(
    (kind: 'expense' | 'income', name: string): string => {
      const trimmed = name.trim();
      if (!trimmed) return '';
      const existingList = kind === 'expense' ? moneyCategories.expense : moneyCategories.income;
      const match = findMatchingCategory(existingList, trimmed);
      if (match) return match;
      setMoneyCategories(prev => ({
        ...prev,
        [kind]: mergeUniqueCategories(prev[kind], [trimmed]),
      }));
      return trimmed;
    },
    [moneyCategories]
  );

  const handleCreateEntity = useCallback(
    (entityType: 'person' | 'company', name: string): { id: string; title: string; existed: boolean } => {
      const trimmed = name.trim();
      const existingPeople = (all.people ?? []) as unknown as FinanceRecord[];
      const match = findMatchingEntity(existingPeople, trimmed, entityType);
      if (match) return { id: match.id, title: match.title, existed: true };
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${entityType}-${Date.now()}`;
      const newEntity: RecordItem = {
        id,
        title: trimmed,
        amount: '',
        currency: 'KWD',
        date: today(),
        status: 'active',
        details: entityType === 'company' ? 'حساب شركة / جهة مستقل مرتبط بكشوف الحساب' : 'حساب شخص مرتبط بكشوف الحساب',
        related: '',
        entityType,
        category: entityType === 'company' ? 'شركة / جهة' : 'شخص',
      };
      setAll(prev => ({ ...prev, people: [newEntity, ...(prev.people ?? [])] }));
      return { id, title: trimmed, existed: false };
    },
    [all.people, setAll]
  );

  const bankAccountOptions = useMemo<BankAccountOption[]>(
    () =>
      (all.money ?? [])
        .filter(row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash'))
        .map(row => ({
          id: row.id,
          title: row.title,
          currency: row.currency || 'KWD',
          kind: row.kind,
          country: row.country,
          bankName: row.bankName,
        })),
    [all.money]
  );

  const postTableBankEntry = useCallback(
    (entry: TableLedgerEntry) => {
      const asRecord: RecordItem = {
        ...entry,
        details: entry.details || '',
        related: entry.related || entry.title,
      };
      setAll(prev => {
        const householdBaseId = entry.sourceHouseholdItemId
          ? `household-expense-${entry.sourceHouseholdItemId}`
          : '';
        return {
          ...prev,
          money: [
            ...(prev.money ?? []).filter(row =>
              row.id !== entry.id && (!householdBaseId || row.id !== householdBaseId),
            ),
            asRecord,
          ],
        };
      });
    },
    [setAll]
  );

  const removeTableBankEntry = useCallback(
    (filter: BankExpenseRemovalFilter) => {
      setAll(prev => {
        const removedIds: string[] = [];
        const nextMoney = (prev.money ?? []).filter(row => {
          const matchesId = Boolean(filter.ledgerEntryId && row.id === filter.ledgerEntryId);
          const matchesEgypt = Boolean(
            filter.sourceEgyptItemId &&
              row.sourceEgyptItemId === filter.sourceEgyptItemId &&
              (!filter.sourceEgyptMonth || row.sourceEgyptMonth === filter.sourceEgyptMonth)
          );
          const matchesHousehold = Boolean(
            filter.sourceHouseholdItemId &&
              row.sourceHouseholdItemId === filter.sourceHouseholdItemId &&
              (!filter.excludeLedgerEntryId || row.id !== filter.excludeLedgerEntryId)
          );
          if (matchesId || matchesEgypt || matchesHousehold) {
            removedIds.push(row.id);
            return false;
          }
          return true;
        });
        if (removedIds.length) recordDeletedIds(removedIds);
        return removedIds.length ? { ...prev, money: nextMoney } : prev;
      });
    },
    [setAll]
  );

  const [salaryDay, setSalaryDay] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('aamaly-salary-day-v1');
      const value = raw ? Number(JSON.parse(raw)) : 25;
      return Number.isInteger(value) && value >= 1 && value <= 31 ? value : 25;
    } catch {
      return 25;
    }
  });
  useEffect(() => {
    let changed = false;
    try {
      const serialized = JSON.stringify(salaryDay);
      if (localStorage.getItem('aamaly-salary-day-v1') !== serialized) {
        localStorage.setItem('aamaly-salary-day-v1', serialized);
        changed = true;
      }
    } catch {
      /* Keep the selected day in memory if storage is unavailable. */
    }
    if (changed) window.dispatchEvent(new Event('aamaly-workspace-updated'));
  }, [salaryDay]);

  const [householdActualOverrides, setHouseholdActualOverrides] = useState<Record<string, number>>(() =>
    readHouseholdVarianceOverrides()
  );
  const [, setHouseholdExpensesRevision] = useState(0);
  useEffect(() => {
    const refreshHouseholdExpenses = () => setHouseholdExpensesRevision(value => value + 1);
    window.addEventListener('aamaly-household-expenses-updated', refreshHouseholdExpenses);
    return () => window.removeEventListener('aamaly-household-expenses-updated', refreshHouseholdExpenses);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(HOUSEHOLD_VARIANCE_OVERRIDES_KEY, JSON.stringify(householdActualOverrides));
    } catch {
      /* Keep manual values available in memory if storage is unavailable. */
    }
  }, [householdActualOverrides]);

  const [commitmentCategories, setCommitmentCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('aamaly-manual-commitment-categories-v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) && parsed.every(item => typeof item === 'string') && parsed.length
        ? parsed
        : defaultCommitmentCategories;
    } catch {
      return defaultCommitmentCategories;
    }
  });
  const [newCommitmentCategory, setNewCommitmentCategory] = useState('');
  useEffect(() => {
    try {
      const serialized = JSON.stringify(commitmentCategories);
      if (localStorage.getItem('aamaly-manual-commitment-categories-v1') !== serialized) {
        localStorage.setItem('aamaly-manual-commitment-categories-v1', serialized);
        syncNow();
      }
    } catch {
      /* categories remain available for this session */
    }
  }, [commitmentCategories, syncNow]);

  const [externalTableRevision, setExternalTableRevision] = useState(0);
  useEffect(() => {
    const refreshExternalCommitments = () => setExternalTableRevision(value => value + 1);
    window.addEventListener('aamaly-egypt-transfer-updated', refreshExternalCommitments);
    window.addEventListener('aamaly-household-expenses-updated', refreshExternalCommitments);
    window.addEventListener('aamaly-cloud-data-updated', refreshExternalCommitments);
    return () => {
      window.removeEventListener('aamaly-egypt-transfer-updated', refreshExternalCommitments);
      window.removeEventListener('aamaly-household-expenses-updated', refreshExternalCommitments);
      window.removeEventListener('aamaly-cloud-data-updated', refreshExternalCommitments);
    };
  }, []);

  const didMountWorkspaceRef = useRef(false);
  const lastAuditSnapshotRef = useRef('');
  const skipAuditSnapshotRef = useRef('');
  useEffect(() => {
    const serialized = JSON.stringify(all);
    if (!didMountWorkspaceRef.current) {
      didMountWorkspaceRef.current = true;
      lastAuditSnapshotRef.current = serialized;
      try {
        if (initialPrunedIdsRef.current.length) {
          recordDeletedIds(initialPrunedIdsRef.current);
          initialPrunedIdsRef.current = [];
        }
        if (localStorage.getItem(STORAGE_KEY) !== serialized) {
          localStorage.setItem(STORAGE_KEY, serialized);
          localStorage.setItem('aamaly-demo-seeded-v1', 'yes');
          window.dispatchEvent(new Event('aamaly-workspace-updated'));
        }
      } catch {
        /* Keep the in-memory cleaned view if storage is temporarily unavailable. */
      }
      return;
    }
    if (serialized === lastAuditSnapshotRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
      localStorage.setItem('aamaly-demo-seeded-v1', 'yes');
      if (skipAuditSnapshotRef.current !== serialized) {
        try {
          let previous: Record<string, unknown> = {};
          try {
            previous = JSON.parse(lastAuditSnapshotRef.current || '{}') as Record<string, unknown>;
          } catch {
            /* Start a fresh audit baseline if the prior snapshot is malformed. */
          }
          const beforeIds = new Set(
            Object.values(previous).flatMap(value =>
              Array.isArray(value)
                ? value
                    .map(row => (row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : ''))
                    .filter(Boolean)
                : []
            )
          );
          const afterIds = new Set(Object.values(all).flatMap(rows => rows.map(row => row.id)));
          const deletedIds = [...beforeIds].filter(id => !afterIds.has(id));
          const restoredIds = [...afterIds].filter(id => !beforeIds.has(id));
          if (deletedIds.length) recordDeletedIds(deletedIds);
          if (restoredIds.length) restoreDeletedIds(restoredIds);
          const entries = buildWorkspaceAuditEntries(previous, all as Record<string, unknown>);
          const skipUndoValue = Number(localStorage.getItem('aamaly-undo-skip-next-v1'));
          const skipUndo = Number.isFinite(skipUndoValue) && skipUndoValue > 0 && Date.now() - skipUndoValue < 5000;
          if (localStorage.getItem('aamaly-undo-skip-next-v1')) localStorage.removeItem('aamaly-undo-skip-next-v1');
          if (!skipUndo) {
            const undoEntries = buildWorkspaceUndoEntries(previous, all as Record<string, unknown>);
            if (undoEntries.length) {
              try {
                localStorage.setItem(UNDO_HISTORY_KEY, JSON.stringify(appendUndoEntries(readUndoHistory(), undoEntries)));
              } catch {
                /* Undo history must never block saving business records. */
              }
            }
          }
          if (entries.length) {
            try {
              localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(appendAuditEntries(readAuditLog(), entries)));
            } catch {
              /* Audit logging is best-effort and must never block saving business records. */
            }
          }
        } catch {
          /* Auxiliary history/audit must never block saving business records. */
        }
      }
      skipAuditSnapshotRef.current = '';
      lastAuditSnapshotRef.current = serialized;
      window.dispatchEvent(new Event('aamaly-workspace-updated'));
    } catch {
      onNotice(
        text(
          c(
            'مساحة التخزين ممتلئة. صدّر نسخة احتياطية واحذف بيانات غير لازمة.',
            'Storage is full. Export a backup and remove unnecessary data.'
          )
        )
      );
    }
  }, [all, onNotice, text]);

  useEffect(() => {
    const refreshFromLedger = () => {
      const { cleaned: latest, prunedIds } = sanitizeWorkspaceRecords(readAll());
      if (prunedIds.length) recordDeletedIds(prunedIds);
      setAll(current => (JSON.stringify(current) === JSON.stringify(latest) ? current : latest));
    };
    const refreshFromCloud = () => {
      const { cleaned: incoming, prunedIds } = sanitizeWorkspaceRecords(readAll());
      if (prunedIds.length) recordDeletedIds(prunedIds);
      skipAuditSnapshotRef.current = JSON.stringify(incoming);
      skipMutationMetadataRef.current = true;
      setAll(current => (JSON.stringify(current) === JSON.stringify(incoming) ? current : incoming));
      try {
        const savedSalaryDay = localStorage.getItem('aamaly-salary-day-v1');
        const parsedSalaryDay = savedSalaryDay ? Number(JSON.parse(savedSalaryDay)) : 25;
        setSalaryDay(Number.isInteger(parsedSalaryDay) && parsedSalaryDay >= 1 && parsedSalaryDay <= 31 ? parsedSalaryDay : 25);

        const savedOrder = localStorage.getItem('aamaly-salary-row-order-v1');
        const parsedOrder: unknown = savedOrder ? JSON.parse(savedOrder) : [];
        setSalaryLineOrder(Array.isArray(parsedOrder) ? parsedOrder.filter((key): key is string => typeof key === 'string') : []);

        const savedCategories = localStorage.getItem('aamaly-manual-commitment-categories-v1');
        const parsedCategories: unknown = savedCategories ? JSON.parse(savedCategories) : null;
        setCommitmentCategories(
          Array.isArray(parsedCategories) && parsedCategories.every(item => typeof item === 'string') && parsedCategories.length
            ? (parsedCategories as string[])
            : defaultCommitmentCategories
        );

        const savedRate = localStorage.getItem('aamaly-fx-egp-kwd-v1');
        const parsedRate = savedRate ? (JSON.parse(savedRate) as { rate?: number; updatedAt?: string }) : null;
        setEgpToKwd(parsedRate?.rate && Number.isFinite(parsedRate.rate) && parsedRate.rate > 0 ? parsedRate.rate : null);
        setFxUpdatedAt(parsedRate?.updatedAt || '');

        const savedMoneyCats = localStorage.getItem(MONEY_CATEGORIES_STORAGE_KEY);
        if (savedMoneyCats) {
          const parsedMoneyCats = JSON.parse(savedMoneyCats) as Partial<CustomMoneyCategoriesStore>;
          setMoneyCategories({
            expense: mergeUniqueCategories(
              DEFAULT_EXPENSE_CATEGORIES,
              Array.isArray(parsedMoneyCats?.expense) ? parsedMoneyCats.expense : []
            ),
            income: mergeUniqueCategories(
              DEFAULT_INCOME_CATEGORIES,
              Array.isArray(parsedMoneyCats?.income) ? parsedMoneyCats.income : []
            ),
          });
        }
        const savedStmtMem = localStorage.getItem(STATEMENT_MEMORY_STORAGE_KEY);
        if (savedStmtMem) {
          const parsedStmtMem = JSON.parse(savedStmtMem) as StatementClassificationMemory;
          if (parsedStmtMem && typeof parsedStmtMem === 'object' && !Array.isArray(parsedStmtMem)) {
            setStatementMemory(parsedStmtMem);
          }
        }
      } catch {
        /* Keep the current planner preferences if remote values are malformed. */
      }
    };
    window.addEventListener('aamaly-workspace-updated', refreshFromLedger);
    window.addEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', refreshFromLedger);
      window.removeEventListener('aamaly-cloud-data-updated', refreshFromCloud);
    };
  }, [setAll]);

  useEffect(() => {
    if (section !== 'salary' && section !== 'commitments' && section !== 'reports') return;
    const syncStoredCardFees = () => {
      try {
        const raw = localStorage.getItem(CREDIT_CARDS_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { cards?: CreditCardAccount[] };
        if (Array.isArray(parsed?.cards) && parsed.cards.length > 0) {
          syncCardFeeCommitments(parsed.cards);
        }
      } catch {
        /* Keep salary planner responsive if card storage is unreadable. */
      }
    };
    syncStoredCardFees();
    window.addEventListener('aamaly-cloud-data-updated', syncStoredCardFees);
    return () => window.removeEventListener('aamaly-cloud-data-updated', syncStoredCardFees);
  }, [section]);

  return {
    syncNow,
    cloudReady,
    cloudSyncing,
    cloudOffline,
    all,
    setAll,
    egpToKwd,
    usdToKwd,
    fxUpdatedAt,
    dualCurrencyFormat,
    convertSalaryItemToKwd,
    salaryDay,
    setSalaryDay,
    salaryLineOrder,
    setSalaryLineOrder,
    draggedSalaryLine,
    setDraggedSalaryLine,
    reorderSalaryLine,
    moneyCategories,
    setMoneyCategories,
    statementMemory,
    setStatementMemory,
    handleCreateMoneyCategory,
    handleCreateEntity,
    bankAccountOptions,
    postTableBankEntry,
    removeTableBankEntry,
    householdActualOverrides,
    setHouseholdActualOverrides,
    commitmentCategories,
    setCommitmentCategories,
    newCommitmentCategory,
    setNewCommitmentCategory,
    externalTableRevision,
  };
}
