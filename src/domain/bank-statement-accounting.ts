import { parseFlexibleNumber } from './money';
import {
  isPersonalIncomeOrExpense,
  sumMoneyValues,
  type FinanceRecord,
} from './finance-selectors';
import type { WarbaStatement, WarbaStatementTransaction } from './warba-statement';

export type StatementAccountingType =
  | 'unclassified'
  | 'personal_expense'
  | 'personal_income'
  | 'person'
  | 'company'
  | 'custody'
  | 'person_receivable'
  | 'person_payable'
  | 'company_receivable'
  | 'company_advance'
  | 'internal_transfer';

export type StatementRowMatchStatus =
  | 'new'
  | 'duplicate_imported'
  | 'matched_existing'
  | 'matched_transfer';

export interface StatementRowClassification {
  accountingType: StatementAccountingType;
  category?: string;
  counterpartyId?: string;
  counterpartyName?: string;
  transferAccountId?: string;
  note?: string;
}

export interface StatementReviewRow {
  transaction: WarbaStatementTransaction;
  direction: 'in' | 'out';
  matchStatus: StatementRowMatchStatus;
  matchedRecordId?: string;
  matchedRecordTitle?: string;
  classification: StatementRowClassification;
  remembered: boolean;
}

export type StatementClassificationMemory = Record<string, StatementRowClassification & { updatedAt: string }>;

export const STATEMENT_MEMORY_STORAGE_KEY = 'aamaly-statement-classification-memory-v1';
export const MONEY_CATEGORIES_STORAGE_KEY = 'aamaly-money-categories-v1';
export const CUSTODY_CATEGORY_AR = 'أمانات وأموال للغير';

export const DEFAULT_EXPENSE_CATEGORIES = [
  'سكن',
  'مواصلات',
  'غذاء',
  'مشتريات منزلية',
  'مطاعم ومقاهي',
  'وقود ومواصلات',
  'فواتير وخدمات',
  'صحة ودواء',
  'تعليم',
  'أسرة',
  'تسوق وملابس',
  'أخرى',
] as const;

export const DEFAULT_INCOME_CATEGORIES = [
  'راتب',
  'بدلات',
  'استثمار',
  'أرباح',
  'استرداد',
  'أخرى',
] as const;

export interface CustomMoneyCategoriesStore {
  expense: string[];
  income: string[];
}

export function normalizeArabicEntityName(value: string): string {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const prev = new Array<number>(cols);
  const curr = new Array<number>(cols);
  for (let j = 0; j < cols; j += 1) prev[j] = j;
  for (let i = 1; i < rows; i += 1) {
    curr[0] = i;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j < cols; j += 1) prev[j] = curr[j];
  }
  return prev[cols - 1];
}

function stripLeadingPrefix(normalized: string): string {
  return normalized.replace(/^(?:شركه|مؤسسه|مكتب|الاستاذ|السيد|الاخ|مستر|mr|ms|dr|company|co)\s+/i, '').trim();
}

export function namesReferToSameEntity(a: string, b: string): boolean {
  const normA = normalizeArabicEntityName(a);
  const normB = normalizeArabicEntityName(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const strippedA = stripLeadingPrefix(normA);
  const strippedB = stripLeadingPrefix(normB);
  if (strippedA && strippedB && strippedA === strippedB) return true;

  const compactA = strippedA.replace(/\s+/g, '');
  const compactB = strippedB.replace(/\s+/g, '');
  if (compactA && compactB && compactA === compactB) return true;

  const tokensA = strippedA.split(' ').filter(Boolean);
  const tokensB = strippedB.split(' ').filter(Boolean);
  if (tokensA.length >= 2 && tokensA.length === tokensB.length) {
    const sortedA = [...tokensA].sort().join(' ');
    const sortedB = [...tokensB].sort().join(' ');
    if (sortedA === sortedB) return true;
    const allTokensClose = tokensA.every((tok, idx) => {
      const other = tokensB[idx];
      if (tok === other) return true;
      // Avoid merging distinct Arabic names like أحمد vs محمد (4 chars, different initial letter)
      return tok.length >= 6 && other.length >= 6 && tok[0] === other[0] && levenshteinDistance(tok, other) <= 1;
    });
    if (allTokensClose) return true;
  }

  // Only allow single-character typo matching on longer single-token/compact names sharing the same initial letter
  if (
    tokensA.length === 1 &&
    tokensB.length === 1 &&
    compactA.length >= 7 &&
    compactB.length >= 7 &&
    compactA[0] === compactB[0] &&
    Math.abs(compactA.length - compactB.length) <= 1 &&
    levenshteinDistance(compactA, compactB) <= 1
  ) {
    return true;
  }

  return false;
}

export function findMatchingEntity<T extends { id: string; title: string; entityType?: 'person' | 'company'; isDemo?: boolean }>(
  entities: readonly T[],
  name: string,
  preferredType?: 'person' | 'company',
): T | undefined {
  const active = entities.filter(item => !item.isDemo && item.title?.trim());
  if (!normalizeArabicEntityName(name)) return undefined;

  if (preferredType) {
    const typedMatch = active.find(item => (item.entityType ?? 'person') === preferredType && namesReferToSameEntity(item.title, name));
    if (typedMatch) return typedMatch;
  }
  return active.find(item => namesReferToSameEntity(item.title, name));
}

export function findMatchingCategory(categories: readonly string[], candidate: string): string | undefined {
  const target = normalizeArabicEntityName(candidate);
  if (!target) return undefined;
  return categories.find(item => {
    const norm = normalizeArabicEntityName(item);
    if (norm === target) return true;
    const withoutAlItem = norm.replace(/^ال/, '');
    const withoutAlTarget = target.replace(/^ال/, '');
    return Boolean(withoutAlItem && withoutAlTarget && withoutAlItem === withoutAlTarget);
  });
}

export function mergeUniqueCategories(existing: readonly string[], additions: readonly string[]): string[] {
  const result: string[] = [];
  for (const item of [...existing, ...additions]) {
    const trimmed = String(item || '').trim();
    if (!trimmed) continue;
    if (!findMatchingCategory(result, trimmed)) result.push(trimmed);
  }
  return result;
}

function isoDateDistanceDays(a: string, b: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return Number.POSITIVE_INFINITY;
  const msA = Date.parse(a + 'T12:00:00Z');
  const msB = Date.parse(b + 'T12:00:00Z');
  return Math.round(Math.abs(msA - msB) / 86400000);
}

function descriptionOverlapScore(a: string, b: string): number {
  const normA = normalizeArabicEntityName(a);
  const normB = normalizeArabicEntityName(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 3;
  if (normA.length >= 4 && normB.length >= 4 && (normA.includes(normB) || normB.includes(normA))) return 2;
  const tokensA = new Set(normA.split(' ').filter(t => t.length >= 3));
  const tokensB = new Set(normB.split(' ').filter(t => t.length >= 3));
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) shared += 1;
  }
  return shared;
}

function getRecordDirectionOnAccount(row: FinanceRecord, accountId: string, accountTitle: string): 'in' | 'out' | null {
  const accName = accountTitle.trim().toLocaleLowerCase();
  if (row.kind === 'transfer') {
    const isSource = row.fromAccountId ? row.fromAccountId === accountId : (row.fromAccount ?? '').trim().toLocaleLowerCase() === accName;
    const isDest = row.toAccountId ? row.toAccountId === accountId : (row.toAccount ?? '').trim().toLocaleLowerCase() === accName;
    if (isSource && !isDest) return 'out';
    if (isDest && !isSource) return 'in';
    return null;
  }
  if (row.kind === 'bank' || row.kind === 'cash') return null;
  const matchesAccount = row.accountId
    ? row.accountId === accountId
    : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === accName;
  if (!matchesAccount) return null;
  if (row.kind === 'income') return 'in';
  if (row.kind === 'expense') return 'out';
  return row.movementDirection ?? null;
}

export function buildStatementReviewRows(params: {
  statement: WarbaStatement;
  targetAccount?: FinanceRecord | null;
  existingMoneyRows: readonly FinanceRecord[];
  memory?: StatementClassificationMemory;
}): StatementReviewRow[] {
  const { statement, targetAccount, existingMoneyRows, memory = {} } = params;
  const activeMoney = existingMoneyRows.filter(row => !row.isDemo);
  const currency = (statement.currency || 'KWD').toUpperCase();
  const usedExistingIds = new Set<string>();

  return statement.transactions.map(tx => {
    const direction: 'in' | 'out' = tx.direction === 'credit' ? 'in' : 'out';
    const amountFixed = tx.amount.toFixed(3);

    // 1. Exact duplicate already imported from a bank statement
    const existingImported = activeMoney.find(row => row.bankStatementFingerprint === tx.fingerprint);
    if (existingImported) {
      return {
        transaction: tx,
        direction,
        matchStatus: 'duplicate_imported',
        matchedRecordId: existingImported.id,
        matchedRecordTitle: existingImported.title,
        classification: {
          accountingType: existingImported.accountingType ?? (
            existingImported.kind === 'expense'
              ? 'personal_expense'
              : existingImported.kind === 'income'
                ? 'personal_income'
                : existingImported.kind === 'transfer'
                  ? 'internal_transfer'
                  : existingImported.kind === 'custody'
                    ? 'custody'
                    : existingImported.kind === 'company_funds'
                      ? 'company'
                      : existingImported.kind === 'person_ledger'
                        ? 'person'
                        : 'unclassified'
          ),
          category: existingImported.category,
          counterpartyId: existingImported.counterpartyId,
          counterpartyName: existingImported.counterpartyName,
          transferAccountId: existingImported.kind === 'transfer'
            ? (direction === 'out' ? existingImported.toAccountId : existingImported.fromAccountId)
            : undefined,
        },
        remembered: false,
      };
    }

    // 2. Composite match against an existing transfer between own accounts (not amount-only!)
    if (targetAccount) {
      const matchedTransfer = activeMoney.find(row => {
        if (row.kind !== 'transfer' || usedExistingIds.has(row.id) || row.bankStatementFingerprint) return false;
        const rowDir = getRecordDirectionOnAccount(row, targetAccount.id, targetAccount.title);
        if (rowDir !== direction) return false;
        const rowCurrency = direction === 'out' ? row.currency : (row.toCurrency || row.currency);
        if ((rowCurrency || 'KWD').toUpperCase() !== currency) return false;
        const rowAmt = direction === 'out'
          ? parseFlexibleNumber(row.amount || 0)
          : parseFlexibleNumber(row.convertedAmount || row.amount || 0);
        if (Math.abs(rowAmt - tx.amount) > 0.001) return false;
        const daysDiff = isoDateDistanceDays(row.date || '', tx.date);
        if (daysDiff === 0) return true;
        if (daysDiff <= 1) {
          const textBlob = [row.title, row.details, row.fromAccount, row.toAccount].filter(Boolean).join(' ');
          return descriptionOverlapScore(tx.description, textBlob) >= 1;
        }
        return false;
      });
      if (matchedTransfer) {
        usedExistingIds.add(matchedTransfer.id);
        return {
          transaction: tx,
          direction,
          matchStatus: 'matched_transfer',
          matchedRecordId: matchedTransfer.id,
          matchedRecordTitle: matchedTransfer.title,
          classification: {
            accountingType: 'internal_transfer',
            transferAccountId: direction === 'out' ? matchedTransfer.toAccountId : matchedTransfer.fromAccountId,
          },
          remembered: false,
        };
      }

      // 3. Composite match against an existing manual ledger movement on the same account
      // Requires: account + currency + direction + exact amount + date + description overlap
      const matchedManual = activeMoney.find(row => {
        if (row.kind === 'bank' || row.kind === 'cash' || row.kind === 'transfer') return false;
        if (usedExistingIds.has(row.id) || row.bankStatementFingerprint) return false;
        const rowDir = getRecordDirectionOnAccount(row, targetAccount.id, targetAccount.title);
        if (rowDir !== direction) return false;
        if ((row.currency || 'KWD').toUpperCase() !== currency) return false;
        if (parseFlexibleNumber(row.amount || 0).toFixed(3) !== amountFixed) return false;
        const daysDiff = isoDateDistanceDays(row.date || '', tx.date);
        if (daysDiff > 1) return false;
        const existingText = [row.title, row.details, row.related, row.counterpartyName].filter(Boolean).join(' ');
        const overlap = descriptionOverlapScore(tx.description, existingText);
        return daysDiff === 0 ? overlap >= 1 : overlap >= 2;
      });
      if (matchedManual) {
        usedExistingIds.add(matchedManual.id);
        return {
          transaction: tx,
          direction,
          matchStatus: 'matched_existing',
          matchedRecordId: matchedManual.id,
          matchedRecordTitle: matchedManual.title,
          classification: {
            accountingType: matchedManual.accountingType ?? (
              matchedManual.kind === 'expense'
                ? 'personal_expense'
                : matchedManual.kind === 'income'
                  ? 'personal_income'
                  : matchedManual.kind === 'custody'
                    ? 'custody'
                    : matchedManual.kind === 'company_funds'
                      ? 'company'
                      : matchedManual.kind === 'person_ledger'
                        ? 'person'
                        : 'unclassified'
            ),
            category: matchedManual.category,
            counterpartyId: matchedManual.counterpartyId,
            counterpartyName: matchedManual.counterpartyName,
          },
          remembered: false,
        };
      }
    }

    // 4. Restore explicit user classification remembered for this exact transaction
    const remembered = memory[tx.fingerprint];
    if (remembered) {
      return {
        transaction: tx,
        direction,
        matchStatus: 'new',
        classification: {
          accountingType: remembered.accountingType,
          category: remembered.category,
          counterpartyId: remembered.counterpartyId,
          counterpartyName: remembered.counterpartyName,
          transferAccountId: remembered.transferAccountId,
          note: remembered.note,
        },
        remembered: true,
      };
    }

    // 5. Default: remain unclassified until the user explicitly classifies it
    return {
      transaction: tx,
      direction,
      matchStatus: 'new',
      classification: {
        accountingType: 'unclassified',
      },
      remembered: false,
    };
  });
}

export interface StatementImportInput {
  statement: WarbaStatement;
  selectedAccountId?: string;
  reviewRows: readonly StatementReviewRow[];
  existingMoneyRows: readonly FinanceRecord[];
  existingPeopleRows: readonly FinanceRecord[];
  expenseCategories: readonly string[];
  incomeCategories: readonly string[];
  memory?: StatementClassificationMemory;
  nowIso?: string;
  idFactory?: (prefix: string, index: number) => string;
}

export interface StatementImportResult {
  error?: string;
  accountId?: string;
  accountCreated: boolean;
  accountUpdated: boolean;
  addedCount: number;
  matchedExistingCount: number;
  skippedDuplicateCount: number;
  createdEntitiesCount: number;
  nextMoneyRows: FinanceRecord[];
  nextPeopleRows: FinanceRecord[];
  nextExpenseCategories: string[];
  nextIncomeCategories: string[];
  nextMemory: StatementClassificationMemory;
}

export function applyStatementImport(input: StatementImportInput): StatementImportResult {
  const {
    statement,
    selectedAccountId,
    reviewRows,
    existingMoneyRows,
    existingPeopleRows,
    expenseCategories,
    incomeCategories,
    memory = {},
    nowIso = new Date().toISOString(),
    idFactory = (prefix, idx) =>
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${prefix}-${Date.now()}-${idx}`,
  } = input;

  const currency = (statement.currency || 'KWD').toUpperCase();
  const digits = currency === 'KWD' ? 3 : 2;
  const suffixDigits = statement.accountNumber.replace(/\D/g, '');
  const suffix = suffixDigits.length >= 4 ? suffixDigits.slice(-4) : '';
  const bankAccounts = existingMoneyRows.filter(
    row => !row.isDemo && row.kind === 'bank' && (row.currency || 'KWD').toUpperCase() === currency,
  );
  const selected = selectedAccountId ? bankAccounts.find(row => row.id === selectedAccountId) : undefined;

  if (selectedAccountId && !selected) {
    return {
      error: 'selected-account-not-found',
      accountCreated: false,
      accountUpdated: false,
      addedCount: 0,
      matchedExistingCount: 0,
      skippedDuplicateCount: 0,
      createdEntitiesCount: 0,
      nextMoneyRows: [...existingMoneyRows],
      nextPeopleRows: [...existingPeopleRows],
      nextExpenseCategories: [...expenseCategories],
      nextIncomeCategories: [...incomeCategories],
      nextMemory: { ...memory },
    };
  }
  if (!suffix && !selected) {
    return {
      error: 'account-unclear',
      accountCreated: false,
      accountUpdated: false,
      addedCount: 0,
      matchedExistingCount: 0,
      skippedDuplicateCount: 0,
      createdEntitiesCount: 0,
      nextMoneyRows: [...existingMoneyRows],
      nextPeopleRows: [...existingPeopleRows],
      nextExpenseCategories: [...expenseCategories],
      nextIncomeCategories: [...incomeCategories],
      nextMemory: { ...memory },
    };
  }
  const matches = suffix
    ? bankAccounts.filter(row => (row.accountNumber ?? '').replace(/\D/g, '').endsWith(suffix))
    : [];
  if (!selected && matches.length > 1) {
    return {
      error: 'multiple-accounts-matched',
      accountCreated: false,
      accountUpdated: false,
      addedCount: 0,
      matchedExistingCount: 0,
      skippedDuplicateCount: 0,
      createdEntitiesCount: 0,
      nextMoneyRows: [...existingMoneyRows],
      nextPeopleRows: [...existingPeopleRows],
      nextExpenseCategories: [...expenseCategories],
      nextIncomeCategories: [...incomeCategories],
      nextMemory: { ...memory },
    };
  }

  const existingAccount = selected || matches[0];
  const accountId = existingAccount?.id ?? idFactory('bank-pdf-acc', 0);
  const accountCreated = !existingAccount;
  const accountTitle = existingAccount?.title?.trim() || (currency === 'EGP' ? `حساب بنكي •••• ${suffix}` : `بنك وربة •••• ${suffix}`);

  // Rule 1.6 & 1.7: If account exists, fill ONLY missing metadata fields and never overwrite existing values or current balance.
  const hasExistingOpening = existingAccount
    ? existingAccount.openingBalance !== undefined && String(existingAccount.openingBalance).trim() !== ''
    : false;
  const hasExistingAmount = existingAccount
    ? existingAccount.amount !== undefined && String(existingAccount.amount).trim() !== ''
    : false;
  const accountNeedsUpdate = Boolean(
    existingAccount && (
      !existingAccount.bankName ||
      !existingAccount.country ||
      (!existingAccount.accountNumber && suffix) ||
      (!hasExistingOpening && !hasExistingAmount)
    ),
  );

  const accountRecord: FinanceRecord = existingAccount
    ? {
        ...existingAccount,
        title: existingAccount.title?.trim() || accountTitle,
        bankName: existingAccount.bankName || (currency === 'KWD' ? 'وربة' : 'بنك'),
        country: existingAccount.country || (currency === 'EGP' ? 'EG' : 'KW'),
        accountNumber: existingAccount.accountNumber || suffix,
        openingBalance: hasExistingOpening
          ? existingAccount.openingBalance
          : hasExistingAmount
            ? existingAccount.amount
            : statement.closingBalance.toFixed(digits),
        amount: hasExistingAmount
          ? existingAccount.amount
          : hasExistingOpening
            ? String(existingAccount.openingBalance)
            : statement.closingBalance.toFixed(digits),
      }
    : {
        id: accountId,
        title: accountTitle,
        amount: statement.closingBalance.toFixed(digits),
        openingBalance: statement.closingBalance.toFixed(digits),
        currency,
        date: statement.fromDate || nowIso.slice(0, 10),
        bankName: currency === 'KWD' ? 'وربة' : 'بنك',
        accountNumber: suffix,
        country: currency === 'EGP' ? 'EG' : 'KW',
        kind: 'bank',
        status: 'active',
        details: 'Created from bank statement PDF',
        related: '',
        category: 'حساب بنكي',
      };

  const nextPeople = [...existingPeopleRows];
  const nextExpenseCats = [...expenseCategories];
  const nextIncomeCats = [...incomeCategories];
  const nextMemory: StatementClassificationMemory = { ...memory };
  const statementBatchId = idFactory('bank-stmt', 0);

  let createdEntitiesCount = 0;
  let addedCount = 0;
  let matchedExistingCount = 0;
  let skippedDuplicateCount = 0;

  const ensureCategory = (type: 'expense' | 'income', rawName?: string): string => {
    const trimmed = String(rawName || '').trim();
    const list = type === 'expense' ? nextExpenseCats : nextIncomeCats;
    if (!trimmed) return type === 'expense' ? 'أخرى' : 'إيرادات أخرى';
    const matched = findMatchingCategory(list, trimmed);
    if (matched) return matched;
    list.push(trimmed);
    return trimmed;
  };

  const ensureEntity = (
    preferredType: 'person' | 'company',
    counterpartyId?: string,
    counterpartyName?: string,
  ): { id: string; title: string } | null => {
    if (counterpartyId) {
      const byId = nextPeople.find(item => !item.isDemo && item.id === counterpartyId);
      if (byId) return { id: byId.id, title: byId.title };
    }
    const cleanName = String(counterpartyName || '').trim();
    if (!cleanName) return null;
    const matched = findMatchingEntity(nextPeople, cleanName, preferredType);
    if (matched) return { id: matched.id, title: matched.title };

    const newId = idFactory(preferredType === 'company' ? 'company' : 'person', nextPeople.length + 1);
    const created: FinanceRecord = {
      id: newId,
      title: cleanName,
      amount: '0',
      currency,
      date: statement.toDate || nowIso.slice(0, 10),
      status: 'active',
      entityType: preferredType,
      category: preferredType === 'company' ? 'شركة / جهة' : 'شخص',
      details: preferredType === 'company'
        ? 'تم إنشاؤها تلقائيًا من مراجعة كشف الحساب البنكي'
        : 'تم إنشاؤه تلقائيًا من مراجعة كشف الحساب البنكي',
    };
    nextPeople.unshift(created);
    createdEntitiesCount += 1;
    return { id: created.id, title: created.title };
  };

  const existingFingerprints = new Set(
    existingMoneyRows.map(row => row.bankStatementFingerprint).filter((fp): fp is string => Boolean(fp)),
  );
  const additions: FinanceRecord[] = [];
  const linkedExistingPatches = new Map<string, Partial<FinanceRecord>>();

  reviewRows.forEach((review, index) => {
    const { transaction, direction, matchStatus, matchedRecordId, classification } = review;

    // Persist user's explicit classification choice in memory
    if (classification.accountingType !== 'unclassified') {
      nextMemory[transaction.fingerprint] = {
        ...classification,
        updatedAt: nowIso,
      };
    }

    if (matchStatus === 'duplicate_imported' || existingFingerprints.has(transaction.fingerprint)) {
      skippedDuplicateCount += 1;
      return;
    }

    if ((matchStatus === 'matched_existing' || matchStatus === 'matched_transfer') && matchedRecordId) {
      linkedExistingPatches.set(matchedRecordId, {
        bankStatementFingerprint: transaction.fingerprint,
        bankStatementBalance: transaction.balance,
        bankStatementId: statementBatchId,
      });
      existingFingerprints.add(transaction.fingerprint);
      matchedExistingCount += 1;
      return;
    }

    const amountStr = transaction.amount.toFixed(digits);
    const baseRecord: FinanceRecord = {
      id: idFactory('bank-stmt-tx', index),
      title: transaction.description,
      amount: amountStr,
      currency,
      date: transaction.date,
      status: 'completed',
      details: classification.note?.trim() || 'Imported from bank statement PDF',
      related: transaction.description,
      paymentMethod: 'bank',
      accountId,
      accountName: accountRecord.title,
      bankName: accountRecord.bankName || (currency === 'KWD' ? 'وربة' : 'بنك'),
      bankStatementFingerprint: transaction.fingerprint,
      bankStatementImported: true,
      bankStatementBalance: transaction.balance,
      bankStatementId: statementBatchId,
      movementDirection: direction,
      // Rule 1.7: Keep current account balance untouched by historical statement import
      balanceEffect: 'statement_only',
    };

    const acctType = classification.accountingType;

    if (acctType === 'personal_expense') {
      const cat = ensureCategory('expense', classification.category);
      additions.push({
        ...baseRecord,
        kind: 'expense',
        accountingType: 'personal_expense',
        movementDirection: 'out',
        category: cat,
      });
    } else if (acctType === 'personal_income') {
      const cat = ensureCategory('income', classification.category);
      additions.push({
        ...baseRecord,
        kind: 'income',
        accountingType: 'personal_income',
        movementDirection: 'in',
        category: cat,
      });
    } else if (acctType === 'person' || acctType === 'person_receivable' || acctType === 'person_payable') {
      const entity = ensureEntity('person', classification.counterpartyId, classification.counterpartyName);
      additions.push({
        ...baseRecord,
        kind: 'person_ledger',
        accountingType: acctType,
        counterpartyId: entity?.id,
        counterpartyName: entity?.title || classification.counterpartyName,
        counterpartyType: 'person',
        category: 'حركات الأشخاص',
        related: entity?.title || transaction.description,
      });
    } else if (acctType === 'company' || acctType === 'company_receivable' || acctType === 'company_advance') {
      const entity = ensureEntity('company', classification.counterpartyId, classification.counterpartyName);
      additions.push({
        ...baseRecord,
        kind: 'company_funds',
        accountingType: acctType,
        counterpartyId: entity?.id,
        counterpartyName: entity?.title || classification.counterpartyName,
        counterpartyType: 'company',
        category: 'أموال الشركة',
        related: entity?.title || transaction.description,
      });
    } else if (acctType === 'custody') {
      const entity = ensureEntity('person', classification.counterpartyId, classification.counterpartyName);
      additions.push({
        ...baseRecord,
        kind: 'custody',
        accountingType: 'custody',
        counterpartyId: entity?.id,
        counterpartyName: entity?.title || classification.counterpartyName,
        counterpartyType: 'custody',
        category: CUSTODY_CATEGORY_AR,
        related: entity?.title || transaction.description,
      });
    } else if (acctType === 'internal_transfer') {
      const counterpartAccount = classification.transferAccountId
        ? existingMoneyRows.find(
            row => !row.isDemo && (row.kind === 'bank' || row.kind === 'cash') && row.id === classification.transferAccountId,
          )
        : undefined;
      const isOutgoing = direction === 'out';
      additions.push({
        ...baseRecord,
        kind: 'transfer',
        accountingType: 'internal_transfer',
        category: isOutgoing ? 'تحويل بين حساباتي (صادر)' : 'تحويل بين حساباتي (وارد)',
        fromAccountId: isOutgoing ? accountId : counterpartAccount?.id,
        fromAccount: isOutgoing ? accountRecord.title : (counterpartAccount?.title || transaction.description),
        toAccountId: isOutgoing ? counterpartAccount?.id : accountId,
        toAccount: isOutgoing ? (counterpartAccount?.title || transaction.description) : accountRecord.title,
        toCurrency: counterpartAccount?.currency || currency,
        ...(counterpartAccount && counterpartAccount.currency === currency ? { convertedAmount: amountStr } : {}),
      });
    } else {
      additions.push({
        ...baseRecord,
        kind: 'unclassified',
        accountingType: 'unclassified',
        category: 'غير مصنف',
      });
    }

    existingFingerprints.add(transaction.fingerprint);
    addedCount += 1;
  });

  const patchedExisting = existingMoneyRows.map(row => {
    if (row.id === accountId) return accountRecord;
    const patch = linkedExistingPatches.get(row.id);
    return patch ? { ...row, ...patch } : row;
  });

  const hasAccountRow = existingMoneyRows.some(row => row.id === accountId);
  const nextMoneyRows = [
    ...additions,
    ...(hasAccountRow ? patchedExisting : [accountRecord, ...patchedExisting]),
  ];

  return {
    accountId,
    accountCreated,
    accountUpdated: accountNeedsUpdate,
    addedCount,
    matchedExistingCount,
    skippedDuplicateCount,
    createdEntitiesCount,
    nextMoneyRows,
    nextPeopleRows: nextPeople,
    nextExpenseCategories: mergeUniqueCategories(nextExpenseCats, []),
    nextIncomeCategories: mergeUniqueCategories(nextIncomeCats, []),
    nextMemory,
  };
}

export interface CustodyLedgerSummary {
  counterpartyId: string;
  counterpartyName: string;
  currency: string;
  received: number;
  returnedOrSpent: number;
  remainingBalance: number;
  transactions: FinanceRecord[];
}

export interface CompanyLedgerSummary {
  counterpartyId: string;
  counterpartyName: string;
  currency: string;
  inflows: number;
  outflows: number;
  balance: number;
  receivableBalance: number;
  advanceBalance: number;
  transactions: FinanceRecord[];
}

export interface PersonLedgerSummary {
  counterpartyId: string;
  counterpartyName: string;
  currency: string;
  received: number;
  paid: number;
  netBalance: number;
  receivableBalance: number;
  payableBalance: number;
  transactions: FinanceRecord[];
}

export interface AccountingLedgersSnapshot {
  personalByCurrency: Record<string, { income: number; expense: number; net: number }>;
  custodyLedgers: CustodyLedgerSummary[];
  custodyLiabilityByCurrency: Record<string, number>;
  companyLedgers: CompanyLedgerSummary[];
  companyHeldByCurrency: Record<string, number>;
  companyReceivablesByCurrency: Record<string, number>;
  companyAdvancesByCurrency: Record<string, number>;
  personLedgers: PersonLedgerSummary[];
  personReceivablesByCurrency: Record<string, number>;
  personPayablesByCurrency: Record<string, number>;
  personalReceivablesByCurrency: Record<string, number>;
  personalPayablesByCurrency: Record<string, number>;
  nonPersonalCashByCurrency: Record<string, number>;
  unclassifiedCount: number;
}

/**
 * Authoritative accounting separation engine across Personal Income/Expenses,
 * People Ledgers, Custody (Third-Party Trusts), and Company Accounts.
 */
export function computeAccountingLedgers(
  moneyRows: readonly FinanceRecord[],
  peopleRows: readonly FinanceRecord[] = [],
): AccountingLedgersSnapshot {
  const activeMoney = (moneyRows ?? []).filter(row => !row.isDemo && row.status !== 'pending');
  const peopleById = new Map(
    (peopleRows ?? []).filter(row => !row.isDemo).map(row => [row.id, row] as const),
  );

  const personalByCurrency: Record<string, { income: number; expense: number; net: number }> = {};
  const custodyMap = new Map<string, CustodyLedgerSummary>();
  const companyMap = new Map<string, CompanyLedgerSummary>();
  const personMap = new Map<string, PersonLedgerSummary>();
  let unclassifiedCount = 0;

  for (const row of activeMoney) {
    if (row.kind === 'bank' || row.kind === 'cash' || row.kind === 'transfer') continue;

    const currency = (row.currency || 'KWD').toUpperCase();
    const amount = parseFlexibleNumber(row.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    if (row.accountingType === 'unclassified' || row.kind === 'unclassified') {
      unclassifiedCount += 1;
      continue;
    }

    if (isPersonalIncomeOrExpense(row)) {
      if (!personalByCurrency[currency]) personalByCurrency[currency] = { income: 0, expense: 0, net: 0 };
      const isIncome = row.accountingType === 'personal_income' || (!row.accountingType && row.kind === 'income');
      if (isIncome) {
        personalByCurrency[currency].income = sumMoneyValues([personalByCurrency[currency].income, amount]);
      } else {
        personalByCurrency[currency].expense = sumMoneyValues([personalByCurrency[currency].expense, amount]);
      }
      personalByCurrency[currency].net = sumMoneyValues([
        personalByCurrency[currency].income,
        -personalByCurrency[currency].expense,
      ]);
      continue;
    }

    const direction: 'in' | 'out' = row.movementDirection ?? (row.kind === 'income' ? 'in' : 'out');
    const entity = row.counterpartyId ? peopleById.get(row.counterpartyId) : undefined;
    const counterpartyId = row.counterpartyId || normalizeArabicEntityName(row.counterpartyName || row.related || row.title) || 'unknown';
    const counterpartyName = entity?.title || row.counterpartyName || row.related || row.title || '—';
    const key = `${counterpartyId}|||${currency}`;

    if (row.accountingType === 'custody' || row.kind === 'custody') {
      const bucket = custodyMap.get(key) ?? {
        counterpartyId,
        counterpartyName,
        currency,
        received: 0,
        returnedOrSpent: 0,
        remainingBalance: 0,
        transactions: [],
      };
      if (direction === 'in') {
        bucket.received = sumMoneyValues([bucket.received, amount]);
      } else {
        bucket.returnedOrSpent = sumMoneyValues([bucket.returnedOrSpent, amount]);
      }
      bucket.remainingBalance = sumMoneyValues([bucket.received, -bucket.returnedOrSpent]);
      bucket.transactions.push(row);
      custodyMap.set(key, bucket);
      continue;
    }

    if (row.accountingType === 'company' || row.accountingType === 'company_receivable' || row.accountingType === 'company_advance' || row.kind === 'company_funds') {
      const bucket = companyMap.get(key) ?? {
        counterpartyId,
        counterpartyName,
        currency,
        inflows: 0,
        outflows: 0,
        balance: 0,
        receivableBalance: 0,
        advanceBalance: 0,
        transactions: [],
      };
      if (direction === 'in') {
        bucket.inflows = sumMoneyValues([bucket.inflows, amount]);
      } else {
        bucket.outflows = sumMoneyValues([bucket.outflows, amount]);
      }
      if (row.accountingType === 'company_receivable') bucket.receivableBalance = sumMoneyValues([bucket.receivableBalance, direction === 'out' ? amount : -amount]);
      if (row.accountingType === 'company_advance') bucket.advanceBalance = sumMoneyValues([bucket.advanceBalance, direction === 'in' ? amount : -amount]);
      // Independent company balance is the net movement of funds; receivables and advances remain separate analytical balances.
      bucket.balance = sumMoneyValues([bucket.balance, direction === 'in' ? amount : -amount]);
      bucket.transactions.push(row);
      companyMap.set(key, bucket);
      continue;
    }

    if (row.accountingType === 'person' || row.accountingType === 'person_receivable' || row.accountingType === 'person_payable' || row.kind === 'person_ledger') {
      const bucket = personMap.get(key) ?? {
        counterpartyId,
        counterpartyName,
        currency,
        received: 0,
        paid: 0,
        netBalance: 0,
        receivableBalance: 0,
        payableBalance: 0,
        transactions: [],
      };
      if (direction === 'in') {
        bucket.received = sumMoneyValues([bucket.received, amount]);
      } else {
        bucket.paid = sumMoneyValues([bucket.paid, amount]);
      }
      if (row.accountingType === 'person_receivable') bucket.receivableBalance = sumMoneyValues([bucket.receivableBalance, direction === 'out' ? amount : -amount]);
      if (row.accountingType === 'person_payable') bucket.payableBalance = sumMoneyValues([bucket.payableBalance, direction === 'in' ? amount : -amount]);
      bucket.netBalance = sumMoneyValues([bucket.received, -bucket.paid]);
      bucket.transactions.push(row);
      personMap.set(key, bucket);
    }
  }

  const custodyLedgers = [...custodyMap.values()].map(item => ({
    ...item,
    transactions: item.transactions.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')),
  }));
  const companyLedgers = [...companyMap.values()].map(item => ({
    ...item,
    transactions: item.transactions.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')),
  }));
  const personLedgers = [...personMap.values()].map(item => ({
    ...item,
    transactions: item.transactions.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')),
  }));

  const custodyLiabilityByCurrency: Record<string, number> = {};
  for (const item of custodyLedgers) {
    if (item.remainingBalance > 0.0005) {
      custodyLiabilityByCurrency[item.currency] = sumMoneyValues([
        custodyLiabilityByCurrency[item.currency] ?? 0,
        item.remainingBalance,
      ]);
    }
  }

  const companyHeldByCurrency: Record<string, number> = {};
  for (const item of companyLedgers) {
    if (item.balance > 0.0005) {
      companyHeldByCurrency[item.currency] = sumMoneyValues([
        companyHeldByCurrency[item.currency] ?? 0,
        item.balance,
      ]);
    }
  }

  const companyReceivablesByCurrency: Record<string, number> = {};
  const companyAdvancesByCurrency: Record<string, number> = {};
  for (const item of companyLedgers) {
    if (item.receivableBalance > 0.0005) companyReceivablesByCurrency[item.currency] = sumMoneyValues([companyReceivablesByCurrency[item.currency] ?? 0, item.receivableBalance]);
    if (item.advanceBalance > 0.0005) companyAdvancesByCurrency[item.currency] = sumMoneyValues([companyAdvancesByCurrency[item.currency] ?? 0, item.advanceBalance]);
  }
  const personReceivablesByCurrency: Record<string, number> = {};
  const personPayablesByCurrency: Record<string, number> = {};
  for (const item of personLedgers) {
    if (item.receivableBalance > 0.0005) personReceivablesByCurrency[item.currency] = sumMoneyValues([personReceivablesByCurrency[item.currency] ?? 0, item.receivableBalance]);
    if (item.payableBalance > 0.0005) personPayablesByCurrency[item.currency] = sumMoneyValues([personPayablesByCurrency[item.currency] ?? 0, item.payableBalance]);
  }

  const personalReceivablesByCurrency: Record<string, number> = {};
  const personalPayablesByCurrency: Record<string, number> = {};
  for (const cur of new Set([...Object.keys(companyReceivablesByCurrency), ...Object.keys(personReceivablesByCurrency)])) {
    personalReceivablesByCurrency[cur] = sumMoneyValues([companyReceivablesByCurrency[cur] ?? 0, personReceivablesByCurrency[cur] ?? 0]);
  }
  for (const cur of Object.keys(personPayablesByCurrency)) personalPayablesByCurrency[cur] = personPayablesByCurrency[cur];

  const nonPersonalCashByCurrency: Record<string, number> = {};
  const allNonPersonalCurrencies = new Set([
    ...Object.keys(custodyLiabilityByCurrency),
    ...Object.keys(companyHeldByCurrency),
  ]);
  for (const cur of allNonPersonalCurrencies) {
    nonPersonalCashByCurrency[cur] = sumMoneyValues([
      custodyLiabilityByCurrency[cur] ?? 0,
      companyHeldByCurrency[cur] ?? 0,
    ]);
  }

  return {
    personalByCurrency,
    custodyLedgers,
    custodyLiabilityByCurrency,
    companyLedgers,
    companyHeldByCurrency,
    companyReceivablesByCurrency,
    companyAdvancesByCurrency,
    personLedgers,
    personReceivablesByCurrency,
    personPayablesByCurrency,
    personalReceivablesByCurrency,
    personalPayablesByCurrency,
    nonPersonalCashByCurrency,
    unclassifiedCount,
  };
}

/**
 * Returns every bank statement row associated with a specific bank/cash account,
 * including personal income/expense, person ledger, company funds, custody,
 * internal transfers, and unclassified statement entries.
 */
export function getBankAccountStatementRows(
  moneyRows: readonly FinanceRecord[],
  account: Pick<FinanceRecord, 'id' | 'title' | 'currency'>,
): FinanceRecord[] {
  const accountName = (account.title || '').trim().toLocaleLowerCase();
  const currency = (account.currency || 'KWD').toUpperCase();
  return (moneyRows ?? [])
    .filter(row => {
      if (row.isDemo || row.kind === 'bank' || row.kind === 'cash') return false;
      if (row.kind === 'transfer') {
        if (row.toCurrency && row.toCurrency !== row.currency && !row.convertedAmount) return false;
        const isSource = row.fromAccountId
          ? row.fromAccountId === account.id
          : (row.fromAccount ?? '').trim().toLocaleLowerCase() === accountName;
        const isDest = row.toAccountId
          ? row.toAccountId === account.id
          : (row.toAccount ?? '').trim().toLocaleLowerCase() === accountName;
        return (isSource && (row.currency || 'KWD').toUpperCase() === currency) ||
          (isDest && (row.toCurrency || row.currency || 'KWD').toUpperCase() === currency);
      }
      if ((row.currency || 'KWD').toUpperCase() !== currency) return false;
      return row.accountId
        ? row.accountId === account.id
        : (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === accountName;
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}
