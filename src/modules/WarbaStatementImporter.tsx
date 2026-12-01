import { useEffect, useMemo, useState } from 'react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { CheckSquare, FileUp, Filter, LoaderCircle, Plus, Search, ShieldCheck, Upload } from 'lucide-react';
import { parseWarbaStatementPages, type WarbaStatement } from '../domain/warba-statement';
import {
  buildStatementReviewRows,
  findMatchingCategory,
  findMatchingEntity,
  mergeUniqueCategories,
  type StatementAccountingType,
  type StatementClassificationMemory,
  type StatementImportResult,
  type StatementReviewRow,
  type StatementRowClassification,
} from '../domain/bank-statement-accounting';
import type { FinanceRecord } from '../domain/finance-selectors';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type AccountSummary = {
  id: string;
  title: string;
  accountNumber?: string;
  currency: string;
  currentBalance: number;
};

type Props = {
  language: 'ar' | 'en';
  compactBottom?: boolean;
  accounts: AccountSummary[];
  existingMoneyRows: FinanceRecord[];
  existingPeopleRows: FinanceRecord[];
  expenseCategories: string[];
  incomeCategories: string[];
  classificationMemory: StatementClassificationMemory;
  onCreateCategory?: (kind: 'expense' | 'income', name: string) => string;
  onCreateEntity?: (entityType: 'person' | 'company', name: string) => { id: string; title: string; existed: boolean };
  onImport: (params: {
    statement: WarbaStatement;
    selectedAccountId?: string;
    reviewRows: StatementReviewRow[];
  }) => StatementImportResult;
};

function extractPageLines(items: unknown[]): string {
  const groups: Array<{ y: number; parts: Array<{ x: number; text: string }> }> = [];
  for (const raw of items) {
    const item = raw as { str?: string; transform?: number[] };
    if (!item.str?.trim() || !item.transform) continue;
    const x = item.transform[4] ?? 0;
    const y = Math.round((item.transform[5] ?? 0) * 2) / 2;
    let group = groups.find(entry => Math.abs(entry.y - y) <= 1);
    if (!group) {
      group = { y, parts: [] };
      groups.push(group);
    }
    group.parts.push({ x, text: item.str.trim() });
  }
  return groups
    .sort((a, b) => b.y - a.y)
    .map(group => group.parts.sort((a, b) => a.x - b.x).map(part => part.text).join(' '))
    .join('\n');
}

const fmt = (value: number, currency = 'KWD') => {
  const digits = currency.toUpperCase() === 'KWD' ? 3 : 2;
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

const ACCOUNTING_LABELS: Record<StatementAccountingType, { ar: string; en: string }> = {
  unclassified: { ar: 'غير مصنفة', en: 'Unclassified' },
  personal_expense: { ar: 'مصروف شخصي', en: 'Personal expense' },
  personal_income: { ar: 'إيراد شخصي', en: 'Personal income' },
  person: { ar: 'حركة تخص شخصًا', en: 'Person ledger' },
  company: { ar: 'أموال تخص الشركة', en: 'Company funds' },
  custody: { ar: 'أمانات وأموال للغير', en: 'Third-party custody' },
  person_receivable: { ar: 'مبلغ مستحق لي عند شخص', en: 'Receivable from person' },
  person_payable: { ar: 'مبلغ مستحق لشخص عندي', en: 'Payable to person' },
  company_receivable: { ar: 'مبلغ مستحق لي عند الشركة', en: 'Receivable from company' },
  company_advance: { ar: 'عهدة / مبلغ للشركة عندي', en: 'Company advance held by me' },
  internal_transfer: { ar: 'تحويل بين حساباتي', en: 'Internal transfer' },
};

const MATCH_BADGES: Record<StatementReviewRow['matchStatus'], { ar: string; en: string; color: string }> = {
  new: { ar: 'جديدة', en: 'New', color: '#8c6239' },
  duplicate_imported: { ar: 'مستوردة سابقًا (مكررة)', en: 'Already imported (duplicate)', color: '#9c3a2c' },
  matched_existing: { ar: 'مطابقة مع حركة موجودة', en: 'Matched existing entry', color: '#1b6b45' },
  matched_transfer: { ar: 'تحويل مقابل موجود', en: 'Matched counterpart transfer', color: '#1b6b45' },
};

const fieldStyle: React.CSSProperties = {
  minHeight: 34,
  padding: '4px 8px',
  borderRadius: 8,
  border: '1px solid var(--aw-border, #d8d0d5)',
  background: 'var(--aw-surface, #fff)',
  color: 'inherit',
  fontSize: '0.84rem',
  maxWidth: '100%',
};

export default function WarbaStatementImporter({
  language,
  compactBottom = false,
  accounts,
  existingMoneyRows,
  existingPeopleRows,
  expenseCategories,
  incomeCategories,
  classificationMemory,
  onCreateCategory,
  onCreateEntity,
  onImport,
}: Props) {
  const ar = language === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);

  const [expanded, setExpanded] = useState(!compactBottom);
  const [busy, setBusy] = useState(false);
  const [statement, setStatement] = useState<WarbaStatement | null>(null);
  const [reviewRows, setReviewRows] = useState<StatementReviewRow[]>([]);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [fileName, setFileName] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');

  // Search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unclassified' | 'classified' | 'matched'>('all');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'in' | 'out'>('all');

  // Bulk selection & classification
  const [selectedFingerprints, setSelectedFingerprints] = useState<string[]>([]);
  const [bulkType, setBulkType] = useState<StatementAccountingType>('personal_expense');
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkEntityId, setBulkEntityId] = useState('');
  const [bulkTransferAccountId, setBulkTransferAccountId] = useState('');

  // Inline quick creation of category / person / company
  const [quickAddMode, setQuickAddMode] = useState<'none' | 'expense_cat' | 'income_cat' | 'person' | 'company'>('none');
  const [quickAddValue, setQuickAddValue] = useState('');
  const [quickAddFeedback, setQuickAddFeedback] = useState('');

  // Local additions so newly added categories/entities appear immediately even before parent re-render
  const [localExpenseCats, setLocalExpenseCats] = useState<string[]>([]);
  const [localIncomeCats, setLocalIncomeCats] = useState<string[]>([]);
  const [localEntities, setLocalEntities] = useState<Array<{ id: string; title: string; entityType: 'person' | 'company' }>>([]);

  const allExpenseCategories = useMemo(
    () => mergeUniqueCategories(expenseCategories, localExpenseCats),
    [expenseCategories, localExpenseCats],
  );
  const allIncomeCategories = useMemo(
    () => mergeUniqueCategories(incomeCategories, localIncomeCats),
    [incomeCategories, localIncomeCats],
  );
  const allEntities = useMemo(() => {
    const base = existingPeopleRows
      .filter(row => !row.isDemo && row.title?.trim())
      .map(row => ({
        id: row.id,
        title: row.title,
        entityType: (row.entityType ?? (row.category?.includes('شركة') ? 'company' : 'person')) as 'person' | 'company',
      }));
    const seen = new Set(base.map(item => item.id));
    for (const extra of localEntities) {
      if (!seen.has(extra.id)) base.unshift(extra);
    }
    return base;
  }, [existingPeopleRows, localEntities]);

  const personEntities = useMemo(
    () => allEntities.filter(item => item.entityType === 'person'),
    [allEntities],
  );
  const companyEntities = useMemo(
    () => allEntities.filter(item => item.entityType === 'company'),
    [allEntities],
  );

  const statementCurrency = (statement?.currency || 'KWD').toUpperCase();
  const matchingCurrencyAccounts = useMemo(
    () => accounts.filter(acc => (acc.currency || 'KWD').toUpperCase() === statementCurrency),
    [accounts, statementCurrency],
  );

  const resolvedTargetAccount = useMemo(() => {
    if (!statement) return null;
    if (selectedAccountId) {
      const picked = existingMoneyRows.find(row => !row.isDemo && row.id === selectedAccountId);
      if (picked) return picked;
    }
    const suffix = statement.accountNumber.replace(/\D/g, '').slice(-4);
    if (!suffix) return null;
    const matches = existingMoneyRows.filter(
      row =>
        !row.isDemo &&
        row.kind === 'bank' &&
        (row.currency || 'KWD').toUpperCase() === statementCurrency &&
        (row.accountNumber || '').replace(/\D/g, '').endsWith(suffix),
    );
    return matches.length === 1 ? matches[0] : null;
  }, [statement, selectedAccountId, existingMoneyRows, statementCurrency]);

  const resolvedAccountSummary = useMemo(
    () => (resolvedTargetAccount ? accounts.find(acc => acc.id === resolvedTargetAccount.id) ?? null : null),
    [resolvedTargetAccount, accounts],
  );

  const counterpartAccounts = useMemo(
    () => accounts.filter(acc => acc.id !== resolvedTargetAccount?.id),
    [accounts, resolvedTargetAccount],
  );

  // Rebuild review rows whenever the statement or selected account changes while preserving manual edits
  useEffect(() => {
    if (!statement) {
      setReviewRows([]);
      setSelectedFingerprints([]);
      return;
    }
    const fresh = buildStatementReviewRows({
      statement,
      targetAccount: resolvedTargetAccount,
      existingMoneyRows,
      memory: classificationMemory,
    });
    setReviewRows(previous => {
      if (!previous.length) return fresh;
      const prevByFp = new Map(previous.map(item => [item.transaction.fingerprint, item] as const));
      return fresh.map(row => {
        const old = prevByFp.get(row.transaction.fingerprint);
        if (old && row.matchStatus === 'new' && old.classification.accountingType !== 'unclassified') {
          return { ...row, classification: old.classification };
        }
        return row;
      });
    });
  }, [statement, resolvedTargetAccount, existingMoneyRows, classificationMemory]);

  const readFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult('');
    setStatement(null);
    setReviewRows([]);
    setSelectedFingerprints([]);
    setFileName(file.name);
    setSelectedAccountId('');
    setSearchQuery('');
    setStatusFilter('all');
    setDirectionFilter('all');
    try {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) throw new Error('pdf-only');
      if (file.size > 25 * 1024 * 1024) throw new Error('too-large');
      const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      if (pdf.numPages > 100) throw new Error('too-many-pages');
      const pages: string[] = [];
      for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
        const page = await pdf.getPage(pageNo);
        const content = await page.getTextContent();
        pages.push(extractPageLines(content.items as unknown[]));
      }
      const parsed = parseWarbaStatementPages(pages);
      if (!parsed) throw new Error('unrecognized');
      setStatement(parsed);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      const messages: Record<string, string> = {
        'pdf-only': t('اختار ملف PDF صادر من البنك.', 'Choose a bank-issued PDF file.'),
        'too-large': t('حجم الملف أكبر من 25 ميجابايت.', 'The file exceeds 25 MB.'),
        'too-many-pages': t('عدد صفحات الملف أكبر من الحد المسموح.', 'The PDF has too many pages.'),
        unrecognized: t('لم أتعرف على تنسيق كشف الحساب البنكي. لم يتم استيراد أي بيانات.', 'This bank statement format was not recognized. Nothing was imported.'),
      };
      setError(messages[message] || t('تعذر قراءة الملف. تأكد أنه كشف PDF غير محمي بكلمة مرور.', 'Could not read the PDF. Make sure it is not password-protected.'));
    } finally {
      setBusy(false);
    }
  };

  const updateRowClassification = (fingerprint: string, patch: Partial<StatementRowClassification>) => {
    setError('');
    setReviewRows(prev =>
      prev.map(row => {
        if (row.transaction.fingerprint !== fingerprint) return row;
        const nextType = patch.accountingType ?? row.classification.accountingType;
        const resetTarget = patch.accountingType && patch.accountingType !== row.classification.accountingType;
        const base: StatementRowClassification = resetTarget
          ? { accountingType: nextType }
          : { ...row.classification, ...patch };
        if (resetTarget && nextType === 'personal_expense') {
          base.category = allExpenseCategories[0] || 'أخرى';
        } else if (resetTarget && nextType === 'personal_income') {
          base.category = allIncomeCategories[0] || 'راتب';
        }
        return { ...row, classification: base };
      }),
    );
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    return reviewRows.filter(row => {
      if (directionFilter !== 'all' && row.direction !== directionFilter) return false;
      if (statusFilter === 'unclassified' && (row.matchStatus !== 'new' || row.classification.accountingType !== 'unclassified')) return false;
      if (statusFilter === 'classified' && (row.matchStatus !== 'new' || row.classification.accountingType === 'unclassified')) return false;
      if (statusFilter === 'matched' && row.matchStatus === 'new') return false;
      if (!q) return true;
      const haystack = [
        row.transaction.date,
        row.transaction.description,
        row.transaction.amount.toFixed(3),
        row.classification.category,
        row.classification.counterpartyName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase();
      return haystack.includes(q);
    });
  }, [reviewRows, searchQuery, statusFilter, directionFilter]);

  const selectableFiltered = useMemo(
    () => filteredRows.filter(row => row.matchStatus === 'new'),
    [filteredRows],
  );

  const toggleSelectAllFiltered = () => {
    const ids = selectableFiltered.map(row => row.transaction.fingerprint);
    const allSelected = ids.length > 0 && ids.every(id => selectedFingerprints.includes(id));
    setSelectedFingerprints(allSelected ? [] : ids);
  };

  const toggleRowSelected = (fingerprint: string) => {
    setSelectedFingerprints(prev =>
      prev.includes(fingerprint) ? prev.filter(id => id !== fingerprint) : [...prev, fingerprint],
    );
  };

  const applyBulkClassification = () => {
    if (!selectedFingerprints.length) return;
    const selectedSet = new Set(selectedFingerprints);
    const pickedEntity = allEntities.find(item => item.id === bulkEntityId);
    setReviewRows(prev =>
      prev.map(row => {
        if (!selectedSet.has(row.transaction.fingerprint) || row.matchStatus !== 'new') return row;
        if (bulkType === 'personal_expense') {
          return { ...row, classification: { accountingType: 'personal_expense', category: bulkCategory || allExpenseCategories[0] || 'أخرى' } };
        }
        if (bulkType === 'personal_income') {
          return { ...row, classification: { accountingType: 'personal_income', category: bulkCategory || allIncomeCategories[0] || 'راتب' } };
        }
        if (bulkType === 'person' || bulkType === 'company' || bulkType === 'custody' || bulkType === 'person_receivable' || bulkType === 'person_payable' || bulkType === 'company_receivable' || bulkType === 'company_advance') {
          return {
            ...row,
            classification: {
              accountingType: bulkType,
              counterpartyId: pickedEntity?.id,
              counterpartyName: pickedEntity?.title,
            },
          };
        }
        if (bulkType === 'internal_transfer') {
          return {
            ...row,
            classification: {
              accountingType: 'internal_transfer',
              transferAccountId: bulkTransferAccountId || undefined,
            },
          };
        }
        return { ...row, classification: { accountingType: 'unclassified' } };
      }),
    );
    setSelectedFingerprints([]);
  };

  const handleQuickAdd = () => {
    const name = quickAddValue.trim();
    if (!name) return;
    if (quickAddMode === 'expense_cat' || quickAddMode === 'income_cat') {
      const kind = quickAddMode === 'expense_cat' ? 'expense' : 'income';
      const existingList = kind === 'expense' ? allExpenseCategories : allIncomeCategories;
      const existing = findMatchingCategory(existingList, name);
      if (existing) {
        setQuickAddFeedback(t(`البند «${existing}» موجود بالفعل، وسيتم استخدامه دون تكرار.`, `"${existing}" already exists and will be reused without duplication.`));
      } else {
        const added = onCreateCategory ? onCreateCategory(kind, name) : name;
        if (kind === 'expense') setLocalExpenseCats(prev => mergeUniqueCategories(prev, [added]));
        else setLocalIncomeCats(prev => mergeUniqueCategories(prev, [added]));
        setQuickAddFeedback(t(`تمت إضافة البند «${added}» بنجاح.`, `Added "${added}".`));
      }
    } else if (quickAddMode === 'person' || quickAddMode === 'company') {
      const existing = findMatchingEntity(allEntities, name, quickAddMode);
      if (existing) {
        setQuickAddFeedback(t(`«${existing.title}» موجود بالفعل في السجل، وسيتم الربط به دون تكرار.`, `"${existing.title}" already exists and will be linked without duplication.`));
      } else if (onCreateEntity) {
        const created = onCreateEntity(quickAddMode, name);
        setLocalEntities(prev => [{ id: created.id, title: created.title, entityType: quickAddMode }, ...prev]);
        setQuickAddFeedback(
          created.existed
            ? t(`تم العثور على «${created.title}» وربطه دون تكرار.`, `Matched existing "${created.title}".`)
            : t(`تم إنشاء «${created.title}» بنجاح.`, `Created "${created.title}".`),
        );
      }
    }
    setQuickAddValue('');
  };

  const stats = useMemo(() => {
    let newCount = 0;
    let classifiedCount = 0;
    let unclassifiedCount = 0;
    let duplicateCount = 0;
    let matchedCount = 0;
    for (const row of reviewRows) {
      if (row.matchStatus === 'duplicate_imported') duplicateCount += 1;
      else if (row.matchStatus === 'matched_existing' || row.matchStatus === 'matched_transfer') matchedCount += 1;
      else {
        newCount += 1;
        if (row.classification.accountingType === 'unclassified') unclassifiedCount += 1;
        else classifiedCount += 1;
      }
    }
    return { newCount, classifiedCount, unclassifiedCount, duplicateCount, matchedCount };
  }, [reviewRows]);

  const handleConfirmImport = () => {
    if (!statement) return;
    setError('');

    // Validate rows that explicitly require an entity or transfer account
    for (const row of reviewRows) {
      if (row.matchStatus !== 'new') continue;
      const type = row.classification.accountingType;
      if ((type === 'person' || type === 'company' || type === 'custody' || type === 'person_receivable' || type === 'person_payable' || type === 'company_receivable' || type === 'company_advance') && !row.classification.counterpartyId && !row.classification.counterpartyName?.trim()) {
        setError(
          t(
            `يرجى اختيار أو كتابة اسم ${(type === 'company' || type === 'company_receivable' || type === 'company_advance') ? 'الشركة / الجهة' : 'الشخص'} للحركة بتاريخ ${row.transaction.date} (${row.transaction.description}).`,
            `Please select or enter a ${(type === 'company' || type === 'company_receivable' || type === 'company_advance') ? 'company/entity' : 'person'} for the ${row.transaction.date} transaction (${row.transaction.description}).`,
          ),
        );
        return;
      }
      if (type === 'internal_transfer' && !row.classification.transferAccountId) {
        setError(
          t(
            `يرجى اختيار الحساب البنكي المقابل لحركة التحويل بتاريخ ${row.transaction.date} (${row.transaction.description}).`,
            `Please choose the counterpart bank account for the transfer on ${row.transaction.date}.`,
          ),
        );
        return;
      }
    }

    const imported = onImport({
      statement,
      selectedAccountId: selectedAccountId || undefined,
      reviewRows,
    });

    if (imported.error) {
      const errorMap: Record<string, string> = {
        'selected-account-not-found': t('الحساب المختار غير موجود. أعد اختيار الحساب.', 'The selected account could not be found.'),
        'account-unclear': t('رقم الحساب غير واضح في الكشف. اختر الحساب البنكي من القائمة قبل الاعتماد.', 'Account number was not detected. Select the bank account before importing.'),
        'multiple-accounts-matched': t('وجدت أكثر من حساب بنفس آخر 4 أرقام. اختر الحساب الصحيح من القائمة.', 'Multiple accounts share the same last 4 digits. Please choose the exact account.'),
      };
      setError(errorMap[imported.error] || t('تعذر اعتماد الاستيراد.', 'Could not complete import.'));
      return;
    }

    const accountPart = imported.accountCreated
      ? t('تم إنشاء الحساب البنكي الجديد', 'Created the new bank account')
      : imported.accountUpdated
        ? t('تم استكمال البيانات الناقصة للحساب مع الإبقاء على رصيده الحالي', 'Completed missing account details while preserving its current balance')
        : t('تم ربط الحركات بالحساب مع الإبقاء على رصيده الحالي دون تغيير تلقائي', 'Linked transactions to the account while preserving its current balance');

    setResult(
      t(
        `${accountPart}. أُضيفت ${imported.addedCount} حركة جديدة، وطوبقت ${imported.matchedExistingCount} حركة موجودة، وتُجاهلت ${imported.skippedDuplicateCount} حركة مكررة.`,
        `${accountPart}. Added ${imported.addedCount} new transactions, matched ${imported.matchedExistingCount} existing entries, and skipped ${imported.skippedDuplicateCount} duplicates.`,
      ),
    );
    setStatement(null);
    setReviewRows([]);
    setSelectedFingerprints([]);
  };

  if (compactBottom && !expanded && !statement && !busy && !error) {
    return (
      <section className="fc-panel fc-statement-compact" aria-label={t('استيراد كشف حساب بنكي', 'Import bank statement')}>
        <div className="fc-statement-compact-copy">
          <strong>{t('استيراد كشف حساب بنكي PDF', 'Import bank statement PDF')}</strong>
          <span>
            {result || t('ارفع كشف الحساب لمراجعة الحركات وتصنيفها.', 'Upload PDF statement to review & classify transactions.')}
          </span>
        </div>
        <label className="fc-statement-compact-btn">
          <FileUp size={15} />
          <span>{t('رفع PDF', 'Upload PDF')}</span>
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) setExpanded(true);
              void readFile(file);
            }}
            style={{ display: 'none' }}
          />
        </label>
      </section>
    );
  }

  return (
    <section className="fc-panel" style={{ marginTop: compactBottom ? 14 : 0, marginBottom: compactBottom ? 0 : 16 }}>
      <div className="fc-panel-head">
        <div>
          <h2>{t('استيراد كشف حساب بنكي PDF ومراجعته محاسبيًا', 'Import & classify bank statement PDF')}</h2>
          <p className="fc-panel-sub">
            {t(
              'ارفع كشف الحساب البنكي بصيغة PDF. راجع الحركات وصنّفها بدقة بين مصروفاتك وإيراداتك الشخصية والأشخاص والشركة والأمانات والتحويلات قبل اعتماد الاستيراد.',
              'Upload a bank statement PDF. Review and classify transactions across personal expenses/income, people, company funds, custody trusts, and internal transfers before importing.',
            )}
          </p>
        </div>
        {compactBottom && !statement && !busy && (
          <button
            type="button"
            className="aw-secondary"
            onClick={() => setExpanded(false)}
          >
            {t('تصغير', 'Minimize')}
          </button>
        )}
      </div>

      <label
        className="aw-commitment-btn"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: busy ? 'wait' : 'pointer' }}
      >
        {busy ? <LoaderCircle size={16} className="animate-spin" /> : <FileUp size={16} />}
        {busy ? t('جارٍ قراءة الكشف...', 'Reading statement...') : t('اختيار ملف PDF', 'Choose PDF file')}
        <input
          type="file"
          accept="application/pdf,.pdf"
          disabled={busy}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void readFile(file);
          }}
          style={{ display: 'none' }}
        />
      </label>

      {fileName && <p className="fc-panel-sub" style={{ marginTop: 8 }}>{fileName}</p>}
      {error && (
        <p className="fc-panel-sub" role="alert" style={{ marginTop: 10, color: 'var(--aw-danger, #b42318)' }}>
          {error}
        </p>
      )}

      {statement && (
        <>
          <div className="fc-metrics-grid" style={{ marginTop: 14 }}>
            <div>
              <small>{t('الرصيد الافتتاحي (للمراجعة)', 'Opening balance')}</small>
              <strong dir="ltr">{fmt(statement.openingBalance, statementCurrency)} {statementCurrency}</strong>
            </div>
            <div>
              <small>{t('الرصيد الختامي (للمراجعة)', 'Closing balance')}</small>
              <strong dir="ltr">{fmt(statement.closingBalance, statementCurrency)} {statementCurrency}</strong>
            </div>
            <div>
              <small>{t('إجمالي الخارج (مدين)', 'Total debit')}</small>
              <strong dir="ltr">{fmt(statement.totalDebit, statementCurrency)} {statementCurrency}</strong>
            </div>
            <div>
              <small>{t('إجمالي الداخل (دائن)', 'Total credit')}</small>
              <strong dir="ltr">{fmt(statement.totalCredit, statementCurrency)} {statementCurrency}</strong>
            </div>
          </div>

          <p className="fc-panel-sub" style={{ marginTop: 10 }}>
            {t('الحساب: ', 'Account: ')}
            {statement.accountNumber ? '•••• ' + statement.accountNumber.replace(/\D/g, '').slice(-4) : t('رقم الحساب غير واضح', 'Account number not detected')}
            {' · '}
            {t('الحركات: ', 'Transactions: ')}
            {statement.transactions.length}
            {statement.fromDate && statement.toDate ? ` · ${statement.fromDate} — ${statement.toDate}` : ''}
          </p>

          {resolvedAccountSummary && (
            <p className="fc-panel-sub" style={{ marginTop: 6 }}>
              {t(
                `الحساب المطابق في التطبيق: «${resolvedAccountSummary.title}» — رصيده الحالي (${fmt(resolvedAccountSummary.currentBalance, statementCurrency)} ${statementCurrency}) لن يتغير تلقائيًا عند الاستيراد؛ أرصدة الكشف تُستخدم للمراجعة والمطابقة فقط.`,
                `Matched account: "${resolvedAccountSummary.title}" — current balance (${fmt(resolvedAccountSummary.currentBalance, statementCurrency)} ${statementCurrency}) will NOT change automatically; statement balances are used for reconciliation.`,
              )}
            </p>
          )}

          {matchingCurrencyAccounts.length > 0 && (
            <label style={{ display: 'block', marginTop: 10 }}>
              <span className="fc-panel-sub">{t('الحساب البنكي المرتبط بالكشف', 'Target bank account')}</span>
              <select
                value={selectedAccountId}
                onChange={event => setSelectedAccountId(event.target.value)}
                style={{ ...fieldStyle, display: 'block', width: '100%', marginTop: 4, minHeight: 40 }}
              >
                <option value="">
                  {t('تحديد تلقائي من رقم الحساب / إنشاء حساب جديد', 'Auto-match by account number / create new account')}
                </option>
                {matchingCurrencyAccounts.map(account => (
                  <option key={account.id} value={account.id}>
                    {account.title}
                    {account.accountNumber ? ' · •••• ' + account.accountNumber : ''} ({account.currency})
                  </option>
                ))}
              </select>
            </label>
          )}

          <p
            className="fc-panel-sub"
            role="status"
            style={{ marginTop: 8, color: statement.reconciled ? 'var(--aw-success, #16804a)' : 'var(--aw-danger, #b42318)' }}
          >
            {statement.reconciled ? (
              <>
                <ShieldCheck size={15} style={{ verticalAlign: 'middle' }} />{' '}
                {t('مطابقة إجماليات الكشف ناجحة', 'Statement totals reconciled')}
              </>
            ) : (
              t('إجماليات الكشف غير متطابقة؛ لن نسمح بالاستيراد.', 'Statement totals do not reconcile; import is disabled.')
            )}
          </p>

          {/* Review status summary */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10, fontSize: '0.84rem' }}>
            <span>{t('جديدة: ', 'New: ')}<strong>{stats.newCount}</strong></span>
            <span>{t('مصنفة: ', 'Classified: ')}<strong>{stats.classifiedCount}</strong></span>
            <span>{t('غير مصنفة: ', 'Unclassified: ')}<strong>{stats.unclassifiedCount}</strong></span>
            <span>{t('مطابقة لحركات موجودة: ', 'Matched existing: ')}<strong>{stats.matchedCount}</strong></span>
            <span>{t('مكررة (ستُتجاهل): ', 'Duplicates (skipped): ')}<strong>{stats.duplicateCount}</strong></span>
          </div>

          {/* Search & filter toolbar */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
            <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 180 }}>
              <Search size={14} style={{ position: 'absolute', top: 10, insetInlineStart: 10, opacity: 0.6 }} />
              <input
                type="search"
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                placeholder={t('بحث بالبيان أو التاريخ أو المبلغ...', 'Search description, date, amount...')}
                style={{ ...fieldStyle, width: '100%', paddingInlineStart: 30, boxSizing: 'border-box' }}
              />
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Filter size={14} />
              <select
                value={statusFilter}
                onChange={event => setStatusFilter(event.target.value as typeof statusFilter)}
                style={fieldStyle}
                aria-label={t('تصفية حسب الحالة', 'Filter by status')}
              >
                <option value="all">{t('كل الحالات', 'All statuses')}</option>
                <option value="unclassified">{t('غير مصنفة', 'Unclassified')}</option>
                <option value="classified">{t('مصنفة', 'Classified')}</option>
                <option value="matched">{t('مطابقة / مكررة', 'Matched / duplicates')}</option>
              </select>
            </label>
            <select
              value={directionFilter}
              onChange={event => setDirectionFilter(event.target.value as typeof directionFilter)}
              style={fieldStyle}
              aria-label={t('تصفية حسب الاتجاه', 'Filter by direction')}
            >
              <option value="all">{t('داخل وخارج', 'In & out')}</option>
              <option value="in">{t('داخل فقط', 'Incoming only')}</option>
              <option value="out">{t('خارج فقط', 'Outgoing only')}</option>
            </select>
          </div>

          {/* Inline quick-add bar for categories, people, and companies */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
            <button type="button" className="aw-commitment-btn" onClick={() => { setQuickAddMode(m => m === 'expense_cat' ? 'none' : 'expense_cat'); setQuickAddFeedback(''); }}>
              <Plus size={13} /> {t('بند مصروف جديد', 'New expense item')}
            </button>
            <button type="button" className="aw-commitment-btn" onClick={() => { setQuickAddMode(m => m === 'income_cat' ? 'none' : 'income_cat'); setQuickAddFeedback(''); }}>
              <Plus size={13} /> {t('بند إيراد جديد', 'New income item')}
            </button>
            <button type="button" className="aw-commitment-btn" onClick={() => { setQuickAddMode(m => m === 'person' ? 'none' : 'person'); setQuickAddFeedback(''); }}>
              <Plus size={13} /> {t('شخص جديد', 'New person')}
            </button>
            <button type="button" className="aw-commitment-btn" onClick={() => { setQuickAddMode(m => m === 'company' ? 'none' : 'company'); setQuickAddFeedback(''); }}>
              <Plus size={13} /> {t('شركة / جهة جديدة', 'New company / entity')}
            </button>
          </div>

          {quickAddMode !== 'none' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, padding: 10, borderRadius: 10, border: '1px solid var(--aw-border, #d8d0d5)' }}>
              <input
                type="text"
                value={quickAddValue}
                onChange={event => setQuickAddValue(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleQuickAdd();
                  }
                }}
                placeholder={
                  quickAddMode === 'expense_cat'
                    ? t('اسم بند المصروف...', 'Expense category name...')
                    : quickAddMode === 'income_cat'
                      ? t('اسم بند الإيراد...', 'Income category name...')
                      : quickAddMode === 'company'
                        ? t('اسم الشركة أو الجهة...', 'Company / entity name...')
                        : t('اسم الشخص...', 'Person name...')
                }
                style={{ ...fieldStyle, flex: '1 1 200px' }}
              />
              <button type="button" className="aw-primary" onClick={handleQuickAdd}>
                {t('إضافة', 'Add')}
              </button>
              <button type="button" className="aw-secondary" onClick={() => setQuickAddMode('none')}>
                {t('إغلاق', 'Close')}
              </button>
            </div>
          )}
          {quickAddFeedback && <p className="fc-panel-sub" role="status" style={{ marginTop: 6 }}>{quickAddFeedback}</p>}

          {/* Bulk classification bar */}
          {selectedFingerprints.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10, padding: 10, borderRadius: 10, border: '1px solid var(--aw-border, #d8d0d5)', background: 'rgba(155, 117, 74, 0.08)' }}>
              <strong style={{ fontSize: '0.85rem' }}>
                <CheckSquare size={14} style={{ verticalAlign: 'middle' }} />{' '}
                {t(`تصنيف ${selectedFingerprints.length} حركة دفعة واحدة:`, `Bulk classify ${selectedFingerprints.length} rows:`)}
              </strong>
              <select
                value={bulkType}
                onChange={event => {
                  const next = event.target.value as StatementAccountingType;
                  setBulkType(next);
                  setBulkCategory('');
                  setBulkEntityId('');
                  setBulkTransferAccountId('');
                }}
                style={fieldStyle}
              >
                {(Object.keys(ACCOUNTING_LABELS) as StatementAccountingType[]).map(key => (
                  <option key={key} value={key}>{t(ACCOUNTING_LABELS[key].ar, ACCOUNTING_LABELS[key].en)}</option>
                ))}
              </select>

              {bulkType === 'personal_expense' && (
                <select value={bulkCategory} onChange={event => setBulkCategory(event.target.value)} style={fieldStyle}>
                  <option value="">{t('اختر بند المصروف...', 'Expense category...')}</option>
                  {allExpenseCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </select>
              )}

              {bulkType === 'personal_income' && (
                <select value={bulkCategory} onChange={event => setBulkCategory(event.target.value)} style={fieldStyle}>
                  <option value="">{t('اختر بند الإيراد...', 'Income category...')}</option>
                  {allIncomeCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </select>
              )}

              {(bulkType === 'person' || bulkType === 'custody' || bulkType === 'person_receivable' || bulkType === 'person_payable') && (
                <select value={bulkEntityId} onChange={event => setBulkEntityId(event.target.value)} style={fieldStyle}>
                  <option value="">{t('اختر الشخص...', 'Select person...')}</option>
                  {personEntities.map(ent => <option key={ent.id} value={ent.id}>{ent.title}</option>)}
                </select>
              )}

              {(bulkType === 'company' || bulkType === 'company_receivable' || bulkType === 'company_advance') && (
                <select value={bulkEntityId} onChange={event => setBulkEntityId(event.target.value)} style={fieldStyle}>
                  <option value="">{t('اختر الشركة / الجهة...', 'Select company...')}</option>
                  {companyEntities.map(ent => <option key={ent.id} value={ent.id}>{ent.title}</option>)}
                </select>
              )}

              {bulkType === 'internal_transfer' && (
                <select value={bulkTransferAccountId} onChange={event => setBulkTransferAccountId(event.target.value)} style={fieldStyle}>
                  <option value="">{t('اختر الحساب المقابل...', 'Select counterpart account...')}</option>
                  {counterpartAccounts.map(acc => <option key={acc.id} value={acc.id}>{acc.title} ({acc.currency})</option>)}
                </select>
              )}

              <button type="button" className="aw-primary" onClick={applyBulkClassification}>
                {t('تطبيق على المحدد', 'Apply to selected')}
              </button>
            </div>
          )}

          {/* Review Table */}
          <div className="fc-table-wrap" style={{ marginTop: 12, maxHeight: 440, overflow: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      aria-label={t('تحديد الكل', 'Select all')}
                      checked={selectableFiltered.length > 0 && selectableFiltered.every(row => selectedFingerprints.includes(row.transaction.fingerprint))}
                      onChange={toggleSelectAllFiltered}
                    />
                  </th>
                  <th>{t('التاريخ', 'Date')}</th>
                  <th>{t('البيان', 'Description')}</th>
                  <th>{t('النوع', 'Flow')}</th>
                  <th>{t('المبلغ', 'Amount')}</th>
                  <th>{t('التصنيف المحاسبي', 'Accounting class')}</th>
                  <th>{t('البند / الشخص / الجهة', 'Linked item / entity')}</th>
                  <th>{t('الحالة', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, index) => {
                  const fp = row.transaction.fingerprint;
                  const isLocked = row.matchStatus !== 'new';
                  const type = row.classification.accountingType;
                  const badge = MATCH_BADGES[row.matchStatus];
                  return (
                    <tr key={fp + index} style={{ opacity: row.matchStatus === 'duplicate_imported' ? 0.58 : 1 }}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked={selectedFingerprints.includes(fp)}
                          onChange={() => toggleRowSelected(fp)}
                          aria-label={row.transaction.description}
                        />
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{row.transaction.date}</td>
                      <td style={{ minWidth: 160 }}>
                        <div>{row.transaction.description}</div>
                        <small style={{ opacity: 0.7 }} dir="ltr">
                          {t('الرصيد: ', 'Bal: ')}
                          {fmt(row.transaction.balance, statementCurrency)}
                        </small>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className={row.direction === 'in' ? 'fc-amt-in' : 'fc-amt-out'}>
                          {row.direction === 'in' ? t('داخل', 'In') : t('خارج', 'Out')}
                        </span>
                      </td>
                      <td dir="ltr" style={{ whiteSpace: 'nowrap' }} className={row.direction === 'in' ? 'fc-amt-in' : 'fc-amt-out'}>
                        {(row.direction === 'in' ? '+ ' : '− ') + fmt(row.transaction.amount, statementCurrency)}
                      </td>
                      <td>
                        <select
                          disabled={isLocked}
                          value={type}
                          onChange={event =>
                            updateRowClassification(fp, {
                              accountingType: event.target.value as StatementAccountingType,
                            })
                          }
                          style={fieldStyle}
                          aria-label={t('التصنيف المحاسبي', 'Accounting classification')}
                        >
                          <option value="unclassified">{t(ACCOUNTING_LABELS.unclassified.ar, ACCOUNTING_LABELS.unclassified.en)}</option>
                          {row.direction === 'out' && (
                            <option value="personal_expense">{t(ACCOUNTING_LABELS.personal_expense.ar, ACCOUNTING_LABELS.personal_expense.en)}</option>
                          )}
                          {row.direction === 'in' && (
                            <option value="personal_income">{t(ACCOUNTING_LABELS.personal_income.ar, ACCOUNTING_LABELS.personal_income.en)}</option>
                          )}
                          <option value="person">{t(ACCOUNTING_LABELS.person.ar, ACCOUNTING_LABELS.person.en)}</option>
                          <option value="company">{t(ACCOUNTING_LABELS.company.ar, ACCOUNTING_LABELS.company.en)}</option>
                          <option value="custody">{t(ACCOUNTING_LABELS.custody.ar, ACCOUNTING_LABELS.custody.en)}</option>
                          <option value="person_receivable">{t(ACCOUNTING_LABELS.person_receivable.ar, ACCOUNTING_LABELS.person_receivable.en)}</option>
                          <option value="person_payable">{t(ACCOUNTING_LABELS.person_payable.ar, ACCOUNTING_LABELS.person_payable.en)}</option>
                          <option value="company_receivable">{t(ACCOUNTING_LABELS.company_receivable.ar, ACCOUNTING_LABELS.company_receivable.en)}</option>
                          <option value="company_advance">{t(ACCOUNTING_LABELS.company_advance.ar, ACCOUNTING_LABELS.company_advance.en)}</option>
                          <option value="internal_transfer">{t(ACCOUNTING_LABELS.internal_transfer.ar, ACCOUNTING_LABELS.internal_transfer.en)}</option>
                        </select>
                      </td>
                      <td style={{ minWidth: 170 }}>
                        {isLocked ? (
                          <span style={{ fontSize: '0.82rem', opacity: 0.8 }}>{row.matchedRecordTitle || '—'}</span>
                        ) : type === 'personal_expense' ? (
                          <select
                            value={row.classification.category || ''}
                            onChange={event => updateRowClassification(fp, { category: event.target.value })}
                            style={{ ...fieldStyle, width: '100%' }}
                          >
                            {allExpenseCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                          </select>
                        ) : type === 'personal_income' ? (
                          <select
                            value={row.classification.category || ''}
                            onChange={event => updateRowClassification(fp, { category: event.target.value })}
                            style={{ ...fieldStyle, width: '100%' }}
                          >
                            {allIncomeCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                          </select>
                        ) : type === 'person' || type === 'custody' || type === 'person_receivable' || type === 'person_payable' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <select
                              value={row.classification.counterpartyId || ''}
                              onChange={event => {
                                const picked = personEntities.find(p => p.id === event.target.value);
                                updateRowClassification(fp, {
                                  counterpartyId: picked?.id || undefined,
                                  counterpartyName: picked?.title || '',
                                });
                              }}
                              style={{ ...fieldStyle, width: '100%' }}
                            >
                              <option value="">{t('اختر شخصًا أو اكتب اسمه أدناه', 'Select person or type below')}</option>
                              {personEntities.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                            </select>
                            {!row.classification.counterpartyId && (
                              <input
                                type="text"
                                value={row.classification.counterpartyName || ''}
                                onChange={event => updateRowClassification(fp, { counterpartyName: event.target.value })}
                                placeholder={t('اسم شخص جديد...', 'New person name...')}
                                style={{ ...fieldStyle, width: '100%', boxSizing: 'border-box' }}
                              />
                            )}
                          </div>
                        ) : type === 'company' || type === 'company_receivable' || type === 'company_advance' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <select
                              value={row.classification.counterpartyId || ''}
                              onChange={event => {
                                const picked = companyEntities.find(p => p.id === event.target.value);
                                updateRowClassification(fp, {
                                  counterpartyId: picked?.id || undefined,
                                  counterpartyName: picked?.title || '',
                                });
                              }}
                              style={{ ...fieldStyle, width: '100%' }}
                            >
                              <option value="">{t('اختر شركة/جهة أو اكتب اسمها أدناه', 'Select company or type below')}</option>
                              {companyEntities.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
                            </select>
                            {!row.classification.counterpartyId && (
                              <input
                                type="text"
                                value={row.classification.counterpartyName || ''}
                                onChange={event => updateRowClassification(fp, { counterpartyName: event.target.value })}
                                placeholder={t('اسم شركة / جهة جديدة...', 'New company name...')}
                                style={{ ...fieldStyle, width: '100%', boxSizing: 'border-box' }}
                              />
                            )}
                          </div>
                        ) : type === 'internal_transfer' ? (
                          <select
                            value={row.classification.transferAccountId || ''}
                            onChange={event => updateRowClassification(fp, { transferAccountId: event.target.value || undefined })}
                            style={{ ...fieldStyle, width: '100%' }}
                          >
                            <option value="">{t('اختر الحساب المقابل...', 'Select counterpart account...')}</option>
                            {counterpartAccounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                {acc.title} ({acc.currency})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ fontSize: '0.82rem', opacity: 0.7 }}>
                            {t('ستبقى غير مصنفة حتى تحددها', 'Stays unclassified until set')}
                          </span>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
                        <span style={{ color: badge.color, fontWeight: 600 }}>
                          {t(badge.ar, badge.en)}
                        </span>
                        {row.remembered && (
                          <div style={{ fontSize: '0.74rem', opacity: 0.75 }}>
                            {t('تم استرجاع تصنيفك', 'Saved choice')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
            <button
              type="button"
              className="aw-primary"
              disabled={!statement.reconciled || busy}
              onClick={handleConfirmImport}
            >
              <Upload size={16} />
              {t('اعتماد الاستيراد', 'Approve & import statement')}
            </button>
            <button
              type="button"
              className="aw-secondary"
              onClick={() => {
                setStatement(null);
                setReviewRows([]);
                setSelectedFingerprints([]);
                setError('');
              }}
            >
              {t('إلغاء المراجعة', 'Cancel review')}
            </button>
          </div>
        </>
      )}

      {result && (
        <p className="fc-panel-sub" role="status" style={{ marginTop: 10 }}>
          {result}
        </p>
      )}
    </section>
  );
}
