import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  computeInstallmentOwnerAmounts,
  computeSmartGoalPlans,
  isBankImportedMoneyMovement,
  readCreditCardStore,
  resolveInstallmentOwnerShare,
  shiftYearMonth,
  sumMoneyValues,
  type FinanceRecord,
  type SmartGoalOption,
  type SmartGoalPlan,
} from '../../../domain/finance-selectors';
import { CUSTODY_CATEGORY_AR, type StatementAccountingType } from '../../../domain/bank-statement-accounting';
import { findCustomRelationDependents } from '../../../domain/record-relations';
import { findInvalidCustomFieldValue, findInvalidCustomRelationField } from '../../../lib/control-center-validation';
import { recordDeletedIds } from '../../../lib/cloud-sync';
import type { StyledExcelSheetSpec, StyledPdfSummaryMetric, StyledPdfTableRow } from '../../../lib/styled-export';
import { convertInstallmentAmountForAccount, isCompatibleInstallmentAccount } from '../../../domain/installment-currency';
import { pickDefaultBankAccount, type BankAccountOption } from '../../../domain/table-payment-posting';
import {
  applyInstallmentPayment,
  computeInstallmentPaymentState,
  reverseInstallmentPayment,
  type WorkspacePaymentSlice,
} from '../../../domain/payment-sync';
import { c, config, defaultScheduleDraft, statusValues, CREDIT_CARDS_KEY, STORAGE_KEY } from '../constants';
import {
  blankDraft,
  calculateInstallmentDate,
  calculateScheduleLastDate,
  createAndShareTablePdf,
  createDefaultSalaryDraft,
  currencyFormat,
  shareOrDownloadFile,
  shareStyledExcel,
  today,
} from '../utils';
import type {
  CommitmentDeleteTarget,
  Copy,
  Draft,
  EditingScheduleState,
  InstallmentDeleteTarget,
  ReclassifyDraft,
  RecordItem,
  SalaryDraft,
  SalaryPaymentTarget,
  ScheduleDraft,
  WorkspaceSectionProps,
} from '../types';
import { useWorkspaceData } from './useWorkspaceData';
import { useWorkspaceSelectors } from './useWorkspaceSelectors';

export function useWorkspaceController(props: WorkspaceSectionProps) {
  const {
    section,
    language,
    openCreateSignal = 0,
    quickAddType = '',
    onCreateSignalHandled,
    salarySubview = 'planning',
    onOpenInstallmentsSchedule,
    pendingScheduleId = null,
    onPendingScheduleHandled,
  } = props;

  const assetDetailRef = useRef<HTMLDivElement | null>(null);
  const rtl = language === 'ar';
  const text = useCallback((v: Copy) => (rtl ? v.ar : v.en), [rtl]);
  const cfg = config[section];

  const [notice, setNotice] = useState('');
  const data = useWorkspaceData({ section, language, onNotice: setNotice });
  const {
    all,
    setAll,
    egpToKwd,
    salaryDay,
    bankAccountOptions,
    handleCreateMoneyCategory,
    handleCreateEntity,
    setStatementMemory,
    externalTableRevision,
  } = data;

  const [query, setQuery] = useState('');
  const INSTALLMENT_CREATE_DRAFT_KEY = 'aamaly-installment-create-draft-v1';
  const SALARY_CREATE_DRAFT_KEY = 'aamaly-salary-create-draft-v1';
  const CREATE_DRAFT_KEY = section === 'installments' ? INSTALLMENT_CREATE_DRAFT_KEY : 'aamaly-' + section + '-create-draft-v1';

  const readCreateDraft = () => {
    if (section === 'salary') return null;
    try {
      const raw = localStorage.getItem(CREATE_DRAFT_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as { isOpen?: boolean; draft?: Draft; schedule?: ScheduleDraft };
      return saved && saved.isOpen && saved.draft ? saved : null;
    } catch {
      return null;
    }
  };

  const readSalaryCreateDraft = () => {
    if (section !== 'salary') return null;
    try {
      const raw = localStorage.getItem(SALARY_CREATE_DRAFT_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as { isOpen?: boolean; salaryDraft?: Record<string, unknown> };
      return saved && saved.isOpen && saved.salaryDraft && typeof saved.salaryDraft === 'object' ? saved.salaryDraft : null;
    } catch {
      return null;
    }
  };

  const [modal, setModal] = useState(() => !!readCreateDraft() || !!readSalaryCreateDraft());
  const [editing, setEditing] = useState<RecordItem | null>(null);
  const [draft, setDraft] = useState<Draft>(() => readCreateDraft()?.draft ?? blankDraft());
  const [schedule, setSchedule] = useState<ScheduleDraft>(() => ({ ...defaultScheduleDraft, ...(readCreateDraft()?.schedule ?? {}) }));
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(() => {
    if (section !== 'installments') return null;
    try {
      return localStorage.getItem('aamaly-last-open-schedule') || null;
    } catch {
      return null;
    }
  });
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [selectedCommitmentKey, setSelectedCommitmentKey] = useState<string | null>(null);
  const [commitmentFilter, setCommitmentFilter] = useState<'all' | 'property' | 'other'>('all');
  const [installmentsFilter, setInstallmentsFilter] = useState<'all' | 'property' | 'other'>('all');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [bankSmsText, setBankSmsText] = useState('');
  const [bankSmsFeedback, setBankSmsFeedback] = useState('');
  const [moneySearchOpen, setMoneySearchOpen] = useState(false);
  const [commitmentSearchOpen, setCommitmentSearchOpen] = useState(false);
  const [commitmentFormExtraOpen, setCommitmentFormExtraOpen] = useState(false);
  const [commitmentDeleteTarget, setCommitmentDeleteTarget] = useState<CommitmentDeleteTarget | null>(null);
  const [bankMoveDeleteTarget, setBankMoveDeleteTarget] = useState<RecordItem | null>(null);
  const [showAllAccountMoves, setShowAllAccountMoves] = useState(false);
  const [reclassifyMoveTarget, setReclassifyMoveTarget] = useState<RecordItem | null>(null);
  const [reclassifyDraft, setReclassifyDraft] = useState<ReclassifyDraft>({
    accountingType: 'unclassified',
    category: '',
    counterpartyId: '',
    counterpartyName: '',
    transferAccountId: '',
  });
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(() => {
    if (section !== 'wealth') return null;
    try {
      return localStorage.getItem('aamaly-last-open-asset') || null;
    } catch {
      return null;
    }
  });
  const [showPropertyImporter, setShowPropertyImporter] = useState(false);

  const [installmentDeleteTarget, setInstallmentDeleteTarget] = useState<InstallmentDeleteTarget | null>(null);
  const [installmentPaymentTarget, setInstallmentPaymentTarget] = useState<RecordItem | null>(null);
  const [salaryPaymentTarget, setSalaryPaymentTarget] = useState<SalaryPaymentTarget | null>(null);
  const [editingLinkedInstallment, setEditingLinkedInstallment] = useState<RecordItem | null>(null);
  const [installmentPaymentAccountId, setInstallmentPaymentAccountId] = useState('');
  const [installmentPaymentAmount, setInstallmentPaymentAmount] = useState('');
  const [installmentPaymentConvertedAmount, setInstallmentPaymentConvertedAmount] = useState('');
  const [installmentPaymentDate, setInstallmentPaymentDate] = useState(today());
  const [installmentPaymentPayer, setInstallmentPaymentPayer] = useState<'owner' | 'partner'>('owner');
  const [deletingInstallment, setDeletingInstallment] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<EditingScheduleState | null>(null);

  const [planningMonth, setPlanningMonth] = useState(shiftYearMonth(today().slice(0, 7), -1));
  const [goalPlanStartDates, setGoalPlanStartDates] = useState<Record<string, string>>({});
  const [goalPlanConfirmation, setGoalPlanConfirmation] = useState('');
  const [goalPlanMonthlyAmounts, setGoalPlanMonthlyAmounts] = useState<Record<string, string>>({});
  const [varianceFilter, setVarianceFilter] = useState<'all' | 'income' | 'commitment' | 'variance'>('all');
  const [editingVarianceKey, setEditingVarianceKey] = useState<string | null>(null);
  const [varianceActualDraft, setVarianceActualDraft] = useState('');

  const defaultSalaryDraft = createDefaultSalaryDraft();
  const [salaryDraft, setSalaryDraft] = useState<SalaryDraft>(() => ({
    ...defaultSalaryDraft,
    ...((readSalaryCreateDraft() ?? {}) as Partial<SalaryDraft>),
  }));

  useEffect(() => {
    if (section !== 'installments') return;
    if (pendingScheduleId) {
      setSelectedScheduleId(pendingScheduleId);
      onPendingScheduleHandled?.();
      return;
    }
    try {
      const saved = localStorage.getItem('aamaly-last-open-schedule');
      if (saved) setSelectedScheduleId(saved);
    } catch {
      /* optional navigation state */
    }
  }, [section, pendingScheduleId, onPendingScheduleHandled]);

  useEffect(() => {
    if (section === 'salary') return;
    try {
      if (modal && !editing) localStorage.setItem(CREATE_DRAFT_KEY, JSON.stringify({ isOpen: true, draft, schedule }));
    } catch {
      /* keep the in-memory form usable if local storage is unavailable */
    }
  }, [section, modal, editing, draft, schedule, CREATE_DRAFT_KEY]);

  useEffect(() => {
    try {
      if (section === 'installments') {
        if (selectedScheduleId) localStorage.setItem('aamaly-last-open-schedule', selectedScheduleId);
        else if (!pendingScheduleId) localStorage.removeItem('aamaly-last-open-schedule');
      }
      if (section === 'wealth') {
        if (selectedAssetId) localStorage.setItem('aamaly-last-open-asset', selectedAssetId);
        else localStorage.removeItem('aamaly-last-open-asset');
      }
    } catch {
      /* navigation restore is optional if storage is unavailable */
    }
  }, [section, selectedScheduleId, selectedAssetId, pendingScheduleId]);

  useEffect(() => {
    setLedgerFilter('all');
  }, [selectedScheduleId, selectedAssetId]);

  useEffect(() => {
    if (section !== 'salary') return;
    try {
      if (modal && !editing) localStorage.setItem(SALARY_CREATE_DRAFT_KEY, JSON.stringify({ isOpen: true, salaryDraft }));
      else localStorage.removeItem(SALARY_CREATE_DRAFT_KEY);
    } catch {
      /* keep the in-memory salary form usable if storage is unavailable */
    }
  }, [section, modal, editing, salaryDraft]);

  const calculatedLastDate = calculateScheduleLastDate(
    draft.date,
    Math.max(1, Number(schedule.count) || 1),
    schedule.frequency
  );

  const selectors = useWorkspaceSelectors({
    all,
    section,
    language,
    query,
    egpToKwd,
    salaryDay,
    externalTableRevision,
    selectedScheduleId,
  });

  const {
    workspaceSalaryDay,
    records,
    availableBalances,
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
  } = selectors;

  const updateRecords = (next: RecordItem[]) =>
    setAll(prev => ({
      ...prev,
      [section]: next,
      ...(section === 'money'
        ? { money: [...next, ...(prev.money ?? []).filter(row => row.kind !== 'bank' && row.kind !== 'cash')] }
        : {}),
    }));

  const clearDemo = () => {
    if (
      !window.confirm(
        text(
          c(
            'سيتم حذف السجلات التجريبية من هذا الموديول فقط، ولن تتأثر سجلاتك الحقيقية. متابعة؟',
            'Remove demo records from this module only? Your real records will not be affected.'
          )
        )
      )
    )
      return;
    const source =
      section === 'money' ? (all.money ?? []).filter(row => row.kind === 'bank' || row.kind === 'cash') : (all[section] ?? []);
    updateRecords(source.filter(r => !r.isDemo));
    setNotice(text(c('تم حذف البيانات التجريبية من هذا الموديول.', 'Demo data removed from this module.')));
  };

  const adoptGoalPlan = (plan: SmartGoalPlan, option: SmartGoalOption, startDate: string) => {
    const currency = plan.currency || 'KWD';
    const digits = currency === 'KWD' ? 3 : 2;
    const dueDay = Number(startDate.slice(-2)) || 1;
    const oneTime = option.monthlyContribution <= 0 && option.upfrontFromCash > 0;
    if (!oneTime && option.monthlyContribution <= 0) {
      setNotice(text(c('لا يوجد فائض متاح لاعتماد هذه الخطة حالياً.', 'There is no available surplus to adopt this plan right now.')));
      return;
    }
    const endMonth = option.months && option.months > 0 ? shiftYearMonth(startDate.slice(0, 7), Math.max(0, option.months - 1)) : '';
    const existing = (all.commitments ?? []).find(row => !row.isDemo && row.sourceGoalId === plan.goal.id);
    const tier =
      option.tier === 'comfortable'
        ? text(c('خطة مريحة', 'Comfortable plan'))
        : option.tier === 'cash_boosted'
          ? text(c('خطة معززة بالكاش', 'Cash-boosted plan'))
          : text(c('خطة متوازنة', 'Balanced plan'));
    const next: RecordItem = {
      id: existing?.id ?? 'goal-plan-' + plan.goal.id,
      title: text(c('ادخار هدف: ', 'Goal savings: ')) + plan.goal.title,
      amount: (oneTime ? option.upfrontFromCash : option.monthlyContribution).toFixed(digits),
      currency,
      date: startDate,
      status: 'due',
      details:
        tier +
        (option.upfrontFromCash > 0
          ? ' · ' + text(c('دفعة أولى مقترحة من الكاش: ', 'Suggested upfront from cash: ')) + currencyFormat(String(option.upfrontFromCash), currency, language)
          : ''),
      related: plan.goal.title,
      category: 'ادخار',
      plannerType: 'commitment',
      plannerCategory: 'ادخار',
      recurrence: oneTime ? 'once' : 'monthly',
      startDate,
      endDate: oneTime || !endMonth ? '' : endMonth + '-' + String(Math.min(28, dueDay)).padStart(2, '0'),
      dueDay,
      priority: plan.goal.priority || 'important',
      sourceGoalId: plan.goal.id,
      occurrences: existing?.occurrences,
    };
    setAll(prev => {
      const rows = prev.commitments ?? [];
      const exists = rows.some(row => row.id === next.id || row.sourceGoalId === plan.goal.id);
      return {
        ...prev,
        commitments: exists ? rows.map(row => (row.id === next.id || row.sourceGoalId === plan.goal.id ? next : row)) : [next, ...rows],
      };
    });
    const confirmation =
      text(c('تم اعتماد خطة ادخار «', 'Savings plan adopted: “')) +
      plan.goal.title +
      '» — ' +
      text(c('بداية من ', 'starting ')) +
      startDate +
      ' — ' +
      currencyFormat(String(next.amount), currency, language) +
      (oneTime ? '' : ' / ' + text(c('شهرياً', 'month'))) +
      '. ' +
      text(c('تمت إضافتها إلى جدول الالتزامات والادخار.', 'Added to the commitments and savings table.'));
    setGoalPlanConfirmation(confirmation);
    setNotice(text(c('تم اعتماد الخطة وإضافتها إلى جدول الالتزامات والادخار.', 'Plan adopted and added to the commitments and savings table.')));
  };

  const openSalaryCreate = (plannerType: 'income' | 'commitment' = 'commitment') => {
    setEditing(null);
    const savedDraft = readSalaryCreateDraft();
    setSalaryDraft(
      savedDraft
        ? { ...defaultSalaryDraft, ...(savedDraft as Partial<SalaryDraft>) }
        : {
            ...defaultSalaryDraft,
            plannerType,
            category: plannerType === 'income' ? 'راتب' : 'سكن',
            startDate: planningMonth + '-01',
            dueDay: plannerType === 'income' ? String(salaryDay) : String(new Date().getDate()),
          }
    );
    setNotice('');
    setModal(true);
  };

  const saveSalary = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseFlexibleNumber(salaryDraft.amount);
    if (editing?.plannerType && editing.plannerType !== salaryDraft.plannerType) {
      setNotice(
        text(
          c(
            'لا يمكن تغيير نوع البند بعد تسجيله؛ احذف البند وأنشئ النوع الصحيح للحفاظ على سجل الفترات السابقة.',
            'The item type cannot be changed after recording; create a new item of the correct type to preserve period history.'
          )
        )
      );
      return;
    }
    if (!salaryDraft.title.trim() || !Number.isFinite(amount) || amount <= 0) {
      setNotice(text(c('أدخل اسماً ومبلغاً صحيحاً أكبر من صفر.', 'Enter a name and a valid amount greater than zero.')));
      return;
    }
    const duplicate =
      !editing &&
      [...(all.salary ?? []), ...(all.installments ?? [])].some(
        row =>
          !row.isDemo &&
          row.currency === salaryDraft.currency &&
          row.title.trim().toLocaleLowerCase() === salaryDraft.title.trim().toLocaleLowerCase() &&
          (row.plannerType ? row.plannerType === salaryDraft.plannerType : (row.scheduleType === 'association' ? 'commitment' : 'commitment') === salaryDraft.plannerType)
      );
    if (
      duplicate &&
      !window.confirm(
        text(
          c(
            'يوجد بند بنفس الاسم والنوع والعملة بالفعل. هل تريد إضافته مرة أخرى؟',
            'A plan item with the same name, type, and currency already exists. Add it anyway?'
          )
        )
      )
    )
      return;
    if (salaryDraft.endDate && salaryDraft.endDate < salaryDraft.startDate) {
      setNotice(text(c('تاريخ النهاية يجب أن يكون بعد تاريخ البداية.', 'End date must be on or after the start date.')));
      return;
    }
    if (salaryDraft.accountId) {
      const linked = (all.money ?? []).find(row => row.id === salaryDraft.accountId && (row.kind === 'bank' || row.kind === 'cash'));
      const posting =
        (salaryDraft.plannerType === 'income' && salaryDraft.status === 'received') ||
        (salaryDraft.plannerType === 'commitment' && salaryDraft.status === 'paid');
      if (posting && (!linked || linked.currency !== salaryDraft.currency)) {
        setNotice(
          text(
            c(
              'الحساب المختار غير صالح أو عملته مختلفة عن عملة البند.',
              'The selected account is invalid or uses a different currency from this item.'
            )
          )
        );
        return;
      }
    }
    const actualAmount = salaryDraft.actualAmount.trim() ? parseFlexibleNumber(salaryDraft.actualAmount) : amount;
    const hasActualPosting =
      (salaryDraft.plannerType === 'income' && salaryDraft.status === 'received') ||
      (salaryDraft.plannerType === 'commitment' && salaryDraft.status === 'paid');
    if (hasActualPosting && !salaryDraft.accountId) {
      setNotice(
        text(
          c(
            'اختار الحساب البنكي أو الكاش الذي تم منه السداد/الاستلام.',
            'Choose the bank account or cash wallet used for this payment/receipt.'
          )
        )
      );
      return;
    }
    if (hasActualPosting && (!Number.isFinite(actualAmount) || actualAmount < 0)) {
      setNotice(text(c('أدخل قيمة فعلية صحيحة للاستلام أو السداد.', 'Enter a valid actual received or paid amount.')));
      return;
    }
    const occurrenceMonth =
      salaryDraft.recurrence === 'once'
        ? salaryDraft.date.slice(0, 7)
        : editing && planningMonth >= salaryDraft.startDate.slice(0, 7)
          ? planningMonth
          : salaryDraft.startDate.slice(0, 7);
    const occurrence = {
      status: salaryDraft.status,
      actualAmount: hasActualPosting ? actualAmount.toFixed(3) : editing?.occurrences?.[occurrenceMonth]?.actualAmount,
      paidDate: hasActualPosting ? salaryDraft.paidDate || today() : undefined,
      accountId: hasActualPosting ? salaryDraft.accountId : editing?.occurrences?.[occurrenceMonth]?.accountId,
    };
    const record: RecordItem = {
      id: editing?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now())),
      title: salaryDraft.title.trim(),
      amount: amount.toFixed(3),
      currency: salaryDraft.currency,
      date: salaryDraft.recurrence === 'once' ? salaryDraft.date : salaryDraft.startDate,
      status: salaryDraft.recurrence === 'once' ? salaryDraft.status : 'expected',
      actualAmount: salaryDraft.recurrence === 'once' && hasActualPosting ? actualAmount.toFixed(3) : undefined,
      details: salaryDraft.details,
      related: salaryDraft.related,
      plannerType: salaryDraft.plannerType,
      plannerCategory: salaryDraft.category,
      recurrence: salaryDraft.recurrence,
      startDate: salaryDraft.startDate,
      endDate: salaryDraft.endDate,
      dueDay: Math.max(1, Math.min(31, Number(salaryDraft.dueDay) || 1)),
      priority: salaryDraft.priority,
      paidDate: salaryDraft.recurrence === 'once' ? salaryDraft.paidDate : undefined,
      accountId: salaryDraft.recurrence === 'once' && hasActualPosting ? salaryDraft.accountId : undefined,
      occurrences: { ...(editing?.occurrences ?? {}), [occurrenceMonth]: occurrence },
    };
    const linkedAccount = (all.money ?? []).find(
      item => item.id === salaryDraft.accountId && (item.kind === 'bank' || item.kind === 'cash') && item.currency === record.currency
    );
    const linkedIncome: RecordItem | null =
      hasActualPosting && linkedAccount
        ? {
            id: 'salary-income-' + record.id + '-' + occurrenceMonth,
            sourceSalaryId: record.id,
            sourceSalaryMonth: occurrenceMonth,
            title: record.title,
            amount: actualAmount.toFixed(3),
            currency: record.currency,
            date: salaryDraft.paidDate || today(),
            status: 'completed',
            details: text(
              c(
                record.plannerType === 'income'
                  ? 'إيراد تم إنشاؤه تلقائياً من تسجيل استلام الراتب.'
                  : 'مصروف تم إنشاؤه تلقائياً من تسجيل سداد الالتزام.',
                record.plannerType === 'income'
                  ? 'Income created automatically from salary receipt.'
                  : 'Expense created automatically from paid commitment.'
              )
            ),
            related: record.title,
            kind: record.plannerType === 'income' ? 'income' : 'expense',
            category: record.plannerCategory || (record.plannerType === 'income' ? 'راتب' : 'أخرى'),
            accountId: linkedAccount.id,
            accountName: linkedAccount.title,
          }
        : null;
    setAll(prev => ({
      ...prev,
      salary: editing ? (prev.salary ?? []).map(item => (item.id === editing.id ? record : item)) : [record, ...(prev.salary ?? [])],
      commitments:
        editing && (prev.commitments ?? []).some(item => item.id === editing.id)
          ? (prev.commitments ?? []).map(item => (item.id === editing.id ? { ...item, ...record } : item))
          : (prev.commitments ?? []),
      money: [
        ...(prev.money ?? []).filter(
          item =>
            item.sourceSalaryId !== record.id ||
            (item.sourceSalaryMonth ? item.sourceSalaryMonth !== occurrenceMonth : (item.date || '').slice(0, 7) !== occurrenceMonth)
        ),
        ...(linkedIncome ? [linkedIncome] : []),
      ],
    }));
    if (!editing) localStorage.removeItem(SALARY_CREATE_DRAFT_KEY);
    setModal(false);
    setEditing(null);
    setNotice(text(c('تم حفظ البند في خطة الراتب.', 'Saved to your salary plan.')));
  };

  const closeModal = () => {
    setModal(false);
    setEditing(null);
    try {
      if (section !== 'salary') localStorage.removeItem(CREATE_DRAFT_KEY);
    } catch {
      /* ignore storage errors */
    }
  };

  const openCreate = () => {
    const savedDraft = readCreateDraft();
    setEditing(null);
    const defaultDraft: Draft =
      section === 'money'
        ? { ...blankDraft(), kind: 'bank', openingBalance: '0' }
        : section === 'commitments'
          ? {
              ...blankDraft(),
              category: 'سكن',
              recurrence: 'monthly',
              startDate: today(),
              dueDay: Number(today().slice(-2)),
              priority: 'essential',
              endDate: '',
            }
          : section === 'wealth'
            ? { ...blankDraft(), status: 'owned', assetType: 'property', ownershipSharePercent: '100', valuationDate: today() }
            : { ...blankDraft(), status: statusValues[section]?.[0] ?? 'active' };
    setDraft(savedDraft?.draft ? { ...defaultDraft, ...savedDraft.draft } : defaultDraft);
    setSchedule({ ...defaultScheduleDraft, ...(savedDraft?.schedule ?? {}) });
    setCommitmentFormExtraOpen(false);
    setNotice('');
    setModal(true);
  };

  useEffect(() => {
    if (!openCreateSignal) return;
    if (section === 'salary') {
      openSalaryCreate(quickAddType === 'income' ? 'income' : 'commitment');
      onCreateSignalHandled?.(openCreateSignal);
      return;
    }
    openCreate();
    if (quickAddType === 'association') {
      setSchedule(prev => ({ ...prev, type: 'association' }));
      setDraft(prev => ({ ...prev, currency: 'EGP', title: 'جمعية جديدة' }));
    } else if (quickAddType === 'installment') {
      setSchedule(prev => ({ ...prev, type: 'property' }));
    } else if (quickAddType === 'bank' || quickAddType === 'cash') {
      setDraft(prev => ({
        ...prev,
        kind: quickAddType,
        openingBalance: prev.openingBalance || prev.amount || '0',
        title: quickAddType === 'cash' ? 'حساب كاش جديد' : 'حساب بنكي جديد',
      }));
    } else if (quickAddType === 'income' || quickAddType === 'expense' || quickAddType === 'transfer') {
      setDraft(prev => ({
        ...prev,
        kind: quickAddType,
        title: quickAddType === 'income' ? 'إيراد جديد' : quickAddType === 'expense' ? 'مصروف جديد' : 'تحويل جديد',
      }));
    }
    onCreateSignalHandled?.(openCreateSignal);
  }, [openCreateSignal]);

  const openEdit = (record: RecordItem) => {
    if (section === 'commitments' && (all.salary ?? []).some(row => row.id === record.id && row.plannerType === 'commitment')) {
      setNotice(
        text(
          c(
            'هذا البند مصدره جدول الراتب. افتح جدول الراتب لتعديل تعريفه وتكراراته حتى يظل الربط متزامناً.',
            'This item is managed by the salary plan. Open Salary & planning to edit its definition and occurrences so the link stays synchronized.'
          )
        )
      );
      return;
    }
    if (section === 'commitments' && record.sourceInstallmentId) {
      setNotice(
        text(
          c(
            'هذا القسط مرتبط بجدول العقار. افتح موديول جدول الأقساط لتعديل حالته أو بياناته.',
            'This installment belongs to a property schedule. Open Installment Schedules to edit its details or status.'
          )
        )
      );
      return;
    }
    if (
      record.sourceSalaryId ||
      record.sourceInstallmentId ||
      record.sourceDownPaymentId ||
      record.sourcePropertyChargeId ||
      (record.sourceCardMoveId && !record.creditCardId) ||
      record.sourceCardFeeType ||
      record.sourceEgyptItemId ||
      record.sourceHouseholdItemId
    ) {
      setNotice(
        text(
          c(
            'هذه حركة تلقائية مرتبطة بجدول الراتب أو مصر أو مصاريف البيت أو الأقساط أو البطاقة. عدّل البند الأصلي حتى لا يختل الربط.',
            'This is an automatically generated table entry. Edit its source item to keep the ledger synchronized.'
          )
        )
      );
      return;
    }
    setCommitmentFormExtraOpen(Boolean((record.details || '').trim() || (record.related || '').trim()));
    setEditing(record);
    setDraft({
      ...record,
      openingBalance: record.kind === 'bank' || record.kind === 'cash' ? (record.openingBalance ?? record.amount) : record.openingBalance,
    } as Draft);
    setModal(true);
  };

  const transferFromAccount =
    (draft.kind === 'transfer' || draft.kind === 'party_transfer') ? (all.money ?? []).find(row => row.id === draft.fromAccountId && (row.kind === 'bank' || row.kind === 'cash')) : undefined;
  const transferToAccount =
    (draft.kind === 'transfer' || draft.kind === 'party_transfer') ? (all.money ?? []).find(row => row.id === draft.toAccountId && (row.kind === 'bank' || row.kind === 'cash')) : undefined;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (editing?.sourcePropertyChargeId) {
      setNotice(
        text(
          c(
            'عدّل رسوم العقار من تفاصيل جدول العقار حتى لا ينفصل القيد المالي عن حالة السداد.',
            'Edit property charges from the property schedule to keep the ledger entry linked to its payment status.'
          )
        )
      );
      return;
    }
    const cleanTitle = String(draft.title ?? '').trim();
    if (!cleanTitle) {
      setNotice(text(c('أدخل الاسم أولاً قبل الحفظ.', 'Enter a name first before saving.')));
      return;
    }
    const rawAmountStr = String(draft.amount ?? '').trim();
    if (rawAmountStr && (!Number.isFinite(parseFlexibleNumber(rawAmountStr)) || parseFlexibleNumber(rawAmountStr) < 0)) {
      setNotice(text(c('أدخل مبلغاً صحيحاً غير سالب.', 'Enter a valid non-negative amount.')));
      return;
    }
    if (section === 'commitments' && draft.recurrence !== 'once' && draft.endDate && draft.endDate < draft.date) {
      setNotice(text(c('تاريخ نهاية التكرار يجب أن يكون بعد تاريخ البداية.', 'Repeat end date must be on or after the start date.')));
      return;
    }
    let normalizedWealthFields: Partial<RecordItem> = {};
    if (section === 'wealth') {
      const shareRaw = String(draft.ownershipSharePercent ?? '100').trim() || '100';
      const share = parseFlexibleNumber(shareRaw);
      if (!Number.isFinite(share) || share <= 0 || share > 100) {
        setNotice(text(c('نسبة الملكية يجب أن تكون أكبر من صفر وحتى 100%.', 'Ownership share must be greater than 0% and no more than 100%.')));
        return;
      }
      const normalizeOptionalNum = (val?: string) => {
        const trimmed = String(val ?? '').trim();
        if (!trimmed) return '';
        const parsed = parseFlexibleNumber(trimmed);
        return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : trimmed;
      };
      const normalizedPurchase = normalizeOptionalNum(draft.purchaseAmount);
      const normalizedAmount = rawAmountStr ? String(parseFlexibleNumber(rawAmountStr)) : normalizedPurchase || '0';
      normalizedWealthFields = {
        assetType: draft.assetType || 'property',
        status: statusValues.wealth.includes(draft.status) ? draft.status : 'owned',
        ownershipSharePercent: String(share),
        amount: normalizedAmount,
        purchaseAmount: normalizedPurchase || undefined,
        liabilityAmount: normalizeOptionalNum(draft.liabilityAmount) || undefined,
        area: normalizeOptionalNum(draft.area) || undefined,
        rentalIncomeMonthly: normalizeOptionalNum(draft.rentalIncomeMonthly) || undefined,
        goldWeightGrams: normalizeOptionalNum(draft.goldWeightGrams) || undefined,
        investmentUnits: normalizeOptionalNum(draft.investmentUnits) || undefined,
        investmentAnnualReturn: normalizeOptionalNum(draft.investmentAnnualReturn) || undefined,
        vehicleYear: normalizeOptionalNum(draft.vehicleYear) || undefined,
        vehicleOdometer: normalizeOptionalNum(draft.vehicleOdometer) || undefined,
        valuationDate: draft.valuationDate || draft.date || today(),
      };
    }
    if (section === 'commitments') {
      const normalizedTitle = draft.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const amount = parseFlexibleNumber(draft.amount).toFixed(3);
      const recurrence = draft.recurrence || 'once';
      const dueDay = Number(draft.dueDay) || Number((draft.date || '').slice(-2)) || 1;
      const duplicate = (all.commitments ?? []).find(row => {
        if (row.id === editing?.id) return false;
        if (
          row.title.trim().replace(/\s+/g, ' ').toLocaleLowerCase() !== normalizedTitle ||
          parseFlexibleNumber(row.amount).toFixed(3) !== amount ||
          row.currency !== draft.currency
        )
          return false;
        const existingRecurrence = row.recurrence || 'once';
        if (recurrence !== existingRecurrence) return false;
        if (recurrence === 'once') return (row.date || '') === draft.date;
        const existingStart = row.startDate || row.date || '';
        const newStart = draft.date || '';
        const existingEnd = row.endDate || '9999-12-31';
        const newEnd = draft.endDate || '9999-12-31';
        const existingDay = row.dueDay || Number(existingStart.slice(-2)) || 1;
        return (
          existingDay === dueDay &&
          (recurrence !== 'yearly' || existingStart.slice(5, 7) === newStart.slice(5, 7)) &&
          existingStart <= newEnd &&
          newStart <= existingEnd
        );
      });
      if (duplicate) {
        setNotice(
          text(
            c(
              'تنبيه: يوجد التزام مسجل بنفس الاسم والمبلغ والعملة وله نفس موعد الاستحقاق أو فترة تكرار متداخلة. لم يتم حفظ التكرار.',
              'Warning: an obligation with the same name, amount and currency already exists for this due date or an overlapping monthly period. The duplicate was not saved.'
            )
          )
        );
        return;
      }
    }
    try {
      const rawConfig = localStorage.getItem('aamaly-control-center-v1');
      const relationConfig = rawConfig
        ? (JSON.parse(rawConfig) as {
            moduleFields?: Record<string, Array<{ id: string; label: string; type: string; relationTo?: string }>>;
            records?: Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>>;
          })
        : null;
      const fields = relationConfig?.moduleFields?.[section] || [];
      const invalidDefinition = fields.find(field => {
        if (field.type !== 'relation') return false;
        const targetModule = field.relationTo === 'finance' ? 'money' : field.relationTo;
        return !targetModule || (!Array.isArray(all[targetModule]) && !Array.isArray(relationConfig?.records?.[targetModule]));
      });
      if (invalidDefinition) {
        setNotice(
          text(
            c(
              'تعريف العلاقة في الحقل «' + invalidDefinition.label + '» يشير إلى وحدة غير موجودة.',
              'The relation definition in field "' + invalidDefinition.label + '" points to an unknown module.'
            )
          )
        );
        return;
      }
      const invalidValueField = findInvalidCustomFieldValue(fields, draft.customFields);
      if (invalidValueField) {
        setNotice(
          text(
            c(
              'قيمة الحقل المخصص «' + invalidValueField + '» غير متوافقة مع نوع الحقل.',
              'The value in custom field "' + invalidValueField + '" does not match its field type.'
            )
          )
        );
        return;
      }
      const invalidField = findInvalidCustomRelationField(
        fields,
        draft.customFields as Record<string, string | number | boolean> | undefined,
        (targetModuleId, targetRecordId) => {
          const normalizedModule = targetModuleId === 'finance' ? 'money' : targetModuleId;
          const moduleRecords = [...(all[normalizedModule] || []), ...(relationConfig?.records?.[normalizedModule] || [])];
          return moduleRecords.some(item => item.id === targetRecordId);
        }
      );
      if (invalidField) {
        setNotice(
          text(
            c(
              'العلاقة في الحقل «' + invalidField + '» غير صحيحة أو تشير إلى سجل غير موجود.',
              'The relation in field "' + invalidField + '" is invalid or points to a missing record.'
            )
          )
        );
        return;
      }
    } catch {
      setNotice(text(c('تعذر التحقق من العلاقات المخصصة. لم يتم حفظ السجل.', 'Could not validate custom relations. The record was not saved.')));
      return;
    }
    if (section === 'money' && editing && (editing.kind === 'bank' || editing.kind === 'cash') && draft.currency !== editing.currency) {
      const hasLinkedMovements = (all.money ?? []).some(
        row =>
          row.id !== editing.id &&
          (row.accountId === editing.id ||
            row.fromAccountId === editing.id ||
            row.toAccountId === editing.id ||
            (!row.accountId && (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === editing.title.trim().toLocaleLowerCase()) ||
            (!row.fromAccountId && (row.fromAccount ?? '').trim().toLocaleLowerCase() === editing.title.trim().toLocaleLowerCase()) ||
            (!row.toAccountId && (row.toAccount ?? '').trim().toLocaleLowerCase() === editing.title.trim().toLocaleLowerCase()))
      );
      if (hasLinkedMovements) {
        setNotice(
          text(
            c(
              'لا يمكن تغيير عملة حساب مرتبط بحركات مالية. أنشئ حساباً جديداً بالعملة المطلوبة وانقل الحركات إليه أولاً.',
              'You cannot change the currency of an account with linked transactions. Create a new account in the required currency and move the transactions first.'
            )
          )
        );
        return;
      }
    }
    if (section === 'money' && draft.kind === 'transfer') {
      const sourceAmount = parseFlexibleNumber(draft.amount);
      if (!transferFromAccount || !transferToAccount || transferFromAccount.id === transferToAccount.id) {
        setNotice(text(c('تحويل الحسابات يتطلب اختيار حساب مصدر وحساب وجهة مختلفين.', 'An account transfer requires two different accounts.')));
        return;
      }
      const transferFee = parseFlexibleNumber(draft.transferFee || 0);
      if (transferFromAccount.isDemo || transferToAccount.isDemo ||
          transferFromAccount.currency !== draft.currency || !Number.isFinite(sourceAmount) || sourceAmount <= 0) {
        setNotice(text(c('اختر حسابين حقيقيين، وتأكد من عملة المصدر وإدخال مبلغ أكبر من صفر.', 'Choose two real accounts, confirm the source currency, and enter an amount greater than zero.')));
        return;
      }
      if (!Number.isFinite(transferFee) || transferFee < 0) {
        setNotice(text(c('أدخل رسوم تحويل صحيحة غير سالبة.', 'Enter a valid non-negative transfer fee.')));
        return;
      }
      const receivedAmount = parseFlexibleNumber(draft.convertedAmount || 0);
      if (transferFromAccount.currency !== transferToAccount.currency &&
          (!Number.isFinite(receivedAmount) || receivedAmount <= 0)) {
        setNotice(text(c('أدخل المبلغ الذي وصل فعلياً إلى حساب الوجهة.', 'Enter the actual amount received by the destination account.')));
        return;
      }
    }
    if (section === 'money' && draft.kind === 'party_transfer') {
      const sourceAmount = parseFlexibleNumber(draft.amount);
      const direction = draft.transferPartyDirection || 'to';
      const party = (all.people ?? []).find(item => !item.isDemo && item.id === draft.counterpartyId && (item.entityType === 'company' ? 'company' : 'person') === (draft.counterpartyType === 'company' ? 'company' : 'person'));
      const account = direction === 'to' ? transferFromAccount : transferToAccount;
      if (!party || !account || (direction === 'to' ? transferToAccount : transferFromAccount)) {
        setNotice(text(c('اختر حساباً واحداً وطرفاً مسجلاً من دليل الأشخاص والشركات.', 'Choose exactly one account and a registered person or company.')));
        return;
      }
      if (account.currency !== draft.currency || !Number.isFinite(sourceAmount) || sourceAmount <= 0) {
        setNotice(text(c('تأكد من تطابق العملة وإدخال مبلغ أكبر من صفر.', 'Check the currency and enter an amount greater than zero.')));
        return;
      }
    }
    const isIncomeOrExpense = section === 'money' && (draft.kind === 'income' || draft.kind === 'expense');
    const selectedAccount = isIncomeOrExpense
      ? (all.money ?? []).find(row => !row.isDemo && row.id === (draft.accountId || '') && (row.kind === 'bank' || row.kind === 'cash'))
      : undefined;
    const cardStoreForValidation = readCreditCardStore();
    const selectedCreditCard = isIncomeOrExpense
      ? cardStoreForValidation.cards.find(card => card.id === (draft.creditCardId || '') && card.active !== false)
      : undefined;
    if (isIncomeOrExpense && Boolean(draft.accountId) === Boolean(draft.creditCardId)) {
      setNotice(text(c('لازم تختار حسابًا واحدًا فقط: بنك أو كاش أو بطاقة ائتمانية.', 'Choose exactly one destination/source: a bank account, cash wallet, or credit card.')));
      return;
    }
    if (isIncomeOrExpense && draft.accountId && (!selectedAccount || selectedAccount.currency !== draft.currency)) {
      setNotice(text(c('الحساب البنكي أو النقدي غير صالح أو عملته مختلفة عن عملة الحركة.', 'The selected bank or cash account is invalid or uses a different currency from this transaction.')));
      return;
    }
    if (isIncomeOrExpense && draft.creditCardId && (!selectedCreditCard || draft.currency !== 'KWD')) {
      setNotice(text(c('البطاقة الائتمانية غير صالحة أو لا تتوافق عملتها مع الحركة. بطاقات الائتمان المسجلة تعمل بالدينار الكويتي.', 'The selected credit card is unavailable or incompatible with this transaction currency. Registered credit cards use KWD.')));
      return;
    }
    if (isIncomeOrExpense && selectedCreditCard && parseFlexibleNumber(draft.amount) <= 0) {
      setNotice(text(c('أدخل مبلغًا أكبر من صفر للحركة المرتبطة بالبطاقة.', 'Enter an amount greater than zero for a card-linked transaction.')));
      return;
    }
    const isAccount = section === 'money' && (draft.kind === 'bank' || draft.kind === 'cash');
    if (
      isAccount &&
      (all.money ?? []).some(
        row =>
          row.id !== editing?.id &&
          (row.kind === 'bank' || row.kind === 'cash') &&
          row.title.trim().toLocaleLowerCase() === draft.title.trim().toLocaleLowerCase()
      )
    ) {
      setNotice(
        text(
          c(
            'يوجد حساب آخر بالاسم نفسه. اختر اسمًا مميزًا حتى لا تختلط روابط الحركات القديمة.',
            'Another account already uses this name. Choose a unique name to keep legacy transaction links unambiguous.'
          )
        )
      );
      return;
    }
    const effectiveWealthAmount = section === 'wealth' ? (normalizedWealthFields.amount ?? rawAmountStr) : draft.amount;
    const valuationChanged =
      !!editing &&
      section === 'wealth' &&
      (editing.amount !== effectiveWealthAmount ||
        (editing.valuationDate || editing.date) !== (draft.valuationDate || draft.date) ||
        (editing.valuationSource || '') !== (draft.valuationSource || ''));
    const valuationHistory =
      section === 'wealth'
        ? (() => {
            const history = [...(editing?.valuationHistory ?? [])];
            if (!editing)
              return [
                { date: draft.valuationDate || draft.date || today(), value: effectiveWealthAmount, source: draft.valuationSource || 'Initial valuation' },
              ];
            const previous = {
              date: editing.valuationDate || editing.date,
              value: editing.amount,
              source: editing.valuationSource || 'Previous valuation',
            };
            const last = history[history.length - 1];
            if (!last || last.date !== previous.date || last.value !== previous.value || last.source !== previous.source) history.push(previous);
            if (valuationChanged) {
              const current = {
                date: draft.valuationDate || draft.date || today(),
                value: effectiveWealthAmount,
                source: draft.valuationSource || 'Updated valuation',
              };
              const latest = history[history.length - 1];
              if (!latest || latest.date !== current.date || latest.value !== current.value || latest.source !== current.source) history.push(current);
            }
            return history;
          })()
        : draft.valuationHistory;
    const transferFields =
      transferFromAccount && transferToAccount
        ? {
            currency: transferFromAccount.currency,
            toCurrency: transferToAccount.currency,
            convertedAmount:
              transferFromAccount.currency === transferToAccount.currency
                ? undefined
                : parseFlexibleNumber(draft.convertedAmount || 0).toFixed(3),
            transferFee: parseFlexibleNumber(draft.transferFee || 0).toFixed(3),
          }
        : {};
    const externalTransferParty = section === 'money' && draft.kind === 'party_transfer' && draft.counterpartyId
      ? (all.people ?? []).find(party => !party.isDemo && party.id === draft.counterpartyId)
      : undefined;
    const isExternalPartyTransfer = Boolean(externalTransferParty && ((draft.transferPartyDirection || 'to') === 'to' ? transferFromAccount && !transferToAccount : transferToAccount && !transferFromAccount));
    const externalTransferAccount = (draft.transferPartyDirection || 'to') === 'to' ? transferFromAccount : transferToAccount;
    const recordId = editing?.id ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
    const cardMoveId = selectedCreditCard
      ? (editing?.sourceCardMoveId || ('cc-' + (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()))))
      : undefined;
    const record: RecordItem = {
      ...draft,
      ...(section === 'money' ? {
        ...(isIncomeOrExpense ? {
          accountId: selectedAccount?.id || '',
          accountName: selectedCreditCard ? 'بطاقة ائتمانية · ' + selectedCreditCard.bank : (selectedAccount?.title || ''),
        } : {}),
        creditCardId: isIncomeOrExpense ? (selectedCreditCard?.id || '') : '',
        sourceCardId: isIncomeOrExpense ? selectedCreditCard?.id : undefined,
        sourceCardMoveId: isIncomeOrExpense ? cardMoveId : undefined,
      } : {}),
      ...(isExternalPartyTransfer ? {
        kind: externalTransferParty?.entityType === 'company' ? 'company_funds' : 'person_ledger',
        accountingType: externalTransferParty?.entityType === 'company'
          ? ((draft.transferPartyDirection || 'to') === 'to' ? 'company_receivable' as const : 'company_advance' as const)
          : ((draft.transferPartyDirection || 'to') === 'to' ? 'person_receivable' as const : 'person_payable' as const),
        accountId: externalTransferAccount?.id,
        accountName: externalTransferAccount?.title,
        counterpartyId: externalTransferParty?.id,
        counterpartyName: externalTransferParty?.title,
        counterpartyType: externalTransferParty?.entityType === 'company' ? 'company' as const : 'person' as const,
        entityType: externalTransferParty?.entityType,
        movementDirection: (draft.transferPartyDirection || 'to') === 'to' ? 'out' as const : 'in' as const,
        category: (draft.transferPartyDirection || 'to') === 'to' ? 'تحويل إلى طرف خارجي' : 'تحويل من طرف خارجي',
        related: externalTransferParty?.title || draft.related,
        fromAccountId: undefined, toAccountId: undefined, fromAccount: undefined, toAccount: undefined,
      } : {}),
      ...transferFields,
      ...normalizedWealthFields,
      ...(section === 'commitments'
        ? {
            recurrence: draft.recurrence || 'once',
            plannerCategory: draft.category || 'أخرى',
            startDate: draft.date,
            dueDay: Math.max(1, Math.min(31, Number(draft.dueDay) || Number((draft.date || '').slice(-2)) || 1)),
            priority: draft.priority || 'essential',
            endDate: draft.recurrence !== 'once' ? draft.endDate || '' : '',
          }
        : {}),
      valuationHistory,
      country: isAccount && draft.kind === 'bank' ? (draft.country ?? 'KW') : draft.country,
      amount: isAccount ? (draft.openingBalance ?? draft.amount) : section === 'wealth' ? effectiveWealthAmount : draft.amount,
      openingBalance: isAccount ? (draft.openingBalance ?? draft.amount) : undefined,
      title: cleanTitle,
      id: recordId,
      updatedAt: new Date().toISOString(),
    };
    if (editing?.sourceCardMoveId || selectedCreditCard) {
      try {
        const previousCardMoveId = editing?.sourceCardMoveId;
        const nextCardMoves = cardStoreForValidation.moves.filter(move => move.id !== previousCardMoveId);
        if (isIncomeOrExpense && selectedCreditCard && cardMoveId) {
          nextCardMoves.push({
            id: cardMoveId,
            cardId: selectedCreditCard.id,
            kind: draft.kind === 'expense' ? 'purchase' : 'transfer_in',
            amount: parseFlexibleNumber(record.amount),
            date: record.date,
            note: record.title,
            updatedAt: new Date().toISOString(),
          });
        }
        localStorage.setItem(CREDIT_CARDS_KEY, JSON.stringify({ cards: cardStoreForValidation.cards, moves: nextCardMoves }));
        window.dispatchEvent(new Event('aamaly-linked-money-updated'));
      } catch {
        setNotice(text(c('تعذر تحديث سجل البطاقة. لم يتم حفظ الحركة.', 'Could not update the credit card ledger. The transaction was not saved.')));
        return;
      }
    }
    const normalizedInstallmentRecord: RecordItem =
      section === 'installments' && editing && editing.status !== 'paid' && record.status === 'overdue' && Boolean(record.date) && record.date >= today()
        ? { ...record, status: 'upcoming' }
        : record;
    if (section === 'installments' && editing && draft.status !== editing.status) {
      setNotice(
        text(
          c(
            'غيّر حالة القسط من زر السداد في الجدول حتى يتم تحديث الدفتر المالي تلقائياً.',
            'Change installment status using the payment button in the schedule so the ledger stays synchronized.'
          )
        )
      );
      return;
    }
    if (section === 'installments' && editing) {
      const linkedLedger = (all.money ?? []).filter(row => row.sourceInstallmentId === editing.id);
      if (editing.tranches?.length && draft.amount !== editing.amount) {
        setNotice(
          text(
            c(
              'هذا القسط مقسّم إلى دفعات جزئية. عدّل مبالغ الدفعات من تفاصيلها حتى يظل مجموعها مطابقاً.',
              'This installment is split into collection tranches. Change tranche amounts in their breakdown so the total remains consistent.'
            )
          )
        );
        return;
      }
      if (linkedLedger.length && draft.currency !== editing.currency) {
        setNotice(
          text(
            c(
              'لا يمكن تغيير عملة قسط له حركة مالية مسجلة.',
              'The currency cannot be changed while this installment has a posted ledger entry.'
            )
          )
        );
        return;
      }
    }
    if (section === 'money' && editing && (editing.kind === 'bank' || editing.kind === 'cash')) {
      const oldName = editing.title.trim().toLocaleLowerCase();
      setAll(prev => ({
        ...prev,
        money: (prev.money ?? []).map(row => {
          if (row.id === editing.id) return record;
          const matches = (value?: string) => (value ?? '').trim().toLocaleLowerCase() === oldName;
          if (row.sourceSalaryId || row.sourceInstallmentId || row.sourceDownPaymentId || row.sourceEgyptItemId || row.sourceHouseholdItemId)
            return {
              ...row,
              ...(row.accountId === editing.id || (!row.accountId && matches(row.accountName ?? row.related))
                ? { accountId: editing.id, accountName: record.title }
                : {}),
              ...(row.fromAccountId === editing.id ? { fromAccount: record.title } : {}),
              ...(row.toAccountId === editing.id ? { toAccount: record.title } : {}),
            };
          return {
            ...row,
            ...((row.kind === 'income' || row.kind === 'expense') &&
            (row.accountId === editing.id || (!row.accountId && matches(row.accountName ?? row.related)))
              ? { accountId: editing.id, accountName: record.title }
              : {}),
            ...(row.kind === 'transfer' && (row.fromAccountId === editing.id || (!row.fromAccountId && matches(row.fromAccount)))
              ? { fromAccountId: editing.id, fromAccount: record.title }
              : {}),
            ...(row.kind === 'transfer' && (row.toAccountId === editing.id || (!row.toAccountId && matches(row.toAccount)))
              ? { toAccountId: editing.id, toAccount: record.title }
              : {}),
          };
        }),
      }));
    } else if (section === 'money') {
      setAll(prev => ({
        ...prev,
        money: editing ? (prev.money ?? []).map(row => (row.id === editing.id ? record : row)) : [record, ...(prev.money ?? [])],
      }));
    } else if (section === 'installments' && editing) {
      setAll(prev => ({
        ...prev,
        installments: (prev.installments ?? []).map(row => (row.id === editing.id ? normalizedInstallmentRecord : row)),
        money: (prev.money ?? []).map(row =>
          row.sourceInstallmentId === editing.id && !row.sourceInstallmentTrancheId && !row.sourceInstallmentPaymentId
            ? { ...row, amount: normalizedInstallmentRecord.amount, currency: normalizedInstallmentRecord.currency }
            : row
        ),
      }));
    } else if (section === 'commitments' && editing?.kind === 'expense') {
      setAll(prev => {
        const storedInCommitments = (prev.commitments ?? []).some(row => row.id === editing.id);
        const storedInMoney = (prev.money ?? []).some(row => row.id === editing.id);
        return {
          ...prev,
          commitments:
            storedInCommitments || !storedInMoney
              ? (prev.commitments ?? []).map(row => (row.id === editing.id ? record : row))
              : (prev.commitments ?? []),
          money: storedInMoney ? (prev.money ?? []).map(row => (row.id === editing.id ? record : row)) : (prev.money ?? []),
        };
      });
    } else {
      const currentRows = all[section] ?? [];
      const nextSectionRows = editing ? currentRows.map(r => (r.id === editing.id ? record : r)) : [record, ...currentRows];
      let nextAll: Record<string, RecordItem[]> = {
        ...all,
        [section]: nextSectionRows,
      };
      if (section === 'goals' && editing) {
        const linkedPlan = (all.commitments ?? []).find(row => !row.isDemo && row.sourceGoalId === editing.id);
        if (linkedPlan) {
          const refreshedPlan = computeSmartGoalPlans(
            nextAll,
            availableBalances,
            readCreditCardStore(),
            today(),
            0.25,
            salaryDay,
            egpToKwd
          ).plans.find(plan => plan.goal.id === record.id);
          const adoptedTier =
            linkedPlan.details?.includes('مريحة') || linkedPlan.details?.includes('Comfortable')
              ? 'comfortable'
              : linkedPlan.details?.includes('معززة') || linkedPlan.details?.includes('Cash-boosted')
                ? 'cash_boosted'
                : 'balanced';
          const refreshedOption = refreshedPlan?.options.find(option => option.tier === adoptedTier);
          const startDate = linkedPlan.startDate || linkedPlan.date || today();
          const endMonth =
            refreshedOption?.months && refreshedOption.months > 0 ? shiftYearMonth(startDate.slice(0, 7), refreshedOption.months) : '';
          nextAll = {
            ...nextAll,
            commitments: (nextAll.commitments ?? []).map(row =>
              row.id !== linkedPlan.id
                ? row
                : {
                    ...row,
                    title: text(c('ادخار هدف: ', 'Goal savings: ')) + record.title,
                    related: record.title,
                    priority: record.priority || 'important',
                    ...(refreshedPlan && refreshedOption
                      ? {
                          amount: (refreshedOption.monthlyContribution > 0
                            ? refreshedOption.monthlyContribution
                            : refreshedOption.upfrontFromCash
                          ).toFixed(refreshedPlan.currency === 'KWD' ? 3 : 2),
                          currency: refreshedPlan.currency,
                          recurrence: refreshedOption.monthlyContribution > 0 ? 'monthly' : 'once',
                          endDate:
                            refreshedOption.monthlyContribution > 0 && endMonth
                              ? endMonth + '-' + String(Math.min(28, Number(linkedPlan.dueDay) || 1)).padStart(2, '0')
                              : '',
                        }
                      : {}),
                  }
            ),
          };
        }
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAll));
        const verifyRaw = localStorage.getItem(STORAGE_KEY);
        const verifyParsed = verifyRaw ? (JSON.parse(verifyRaw) as Record<string, RecordItem[]>) : null;
        if (!verifyParsed || !(verifyParsed[section] ?? []).some(r => r.id === record.id)) {
          throw new Error('Record verification failed');
        }
      } catch {
        setNotice(
          text(
            c(
              'تعذر حفظ السجل على الجهاز. تأكد من مساحة التخزين وحاول مرة أخرى.',
              'Could not save the record on this device. Check storage space and try again.'
            )
          )
        );
        return;
      }
      setAll(nextAll);
      if (!editing) setQuery('');
    }
    try {
      localStorage.removeItem(CREATE_DRAFT_KEY);
    } catch {
      /* ignore */
    }
    setModal(false);
    setEditing(null);
    setNotice(
      section === 'wealth'
        ? text(c(editing ? 'تم تحديث بيانات الأصل بنجاح.' : 'تم حفظ الأصل بنجاح.', editing ? 'Asset updated successfully.' : 'Asset saved successfully.'))
        : ''
    );
  };

  const createSchedule = (event: FormEvent) => {
    event.preventDefault();
    const hasPastInstallments = draft.date < today();
    const confirmedPastPayments = hasPastInstallments
      ? window.confirm(
          text(
            c(
              'هل تم سداد الأقساط السابقة حتى اليوم؟\nاضغط موافق لتسجيل الأقساط المستحقة قبل اليوم كمدفوعة، أو إلغاء لتركها غير مسددة.',
              'Have the previous installments been paid up to today?\nChoose OK to mark installments due before today as paid, or Cancel to leave them unpaid.'
            )
          )
        )
      : false;
    const lastPaidDate = confirmedPastPayments ? schedule.lastPaidDate || today() : '';
    const total = parseFlexibleNumber(schedule.total);
    const countNum = Number(schedule.count);
    const trancheCount = Number(schedule.trancheCount);
    if (
      !draft.title.trim() ||
      !Number.isFinite(total) ||
      total <= 0 ||
      !Number.isInteger(countNum) ||
      countNum < 1 ||
      countNum > 600 ||
      !Number.isInteger(trancheCount) ||
      trancheCount < 1 ||
      trancheCount > 6
    ) {
      setNotice(
        text(
          c(
            'راجع الاسم والإجمالي وعدد الأشهر/الأقساط وعدد دفعات التحصيل.',
            'Check the name, total, number of periods, and collection tranches.'
          )
        )
      );
      return;
    }
    const scheduleAccount = (all.money ?? []).find(row => row.id === schedule.accountId && (row.kind === 'bank' || row.kind === 'cash'));
    if (lastPaidDate && !scheduleAccount) {
      setNotice(
        text(
          c(
            'اختر حساب السداد الذي خرجت منه الأقساط السابقة قبل تسجيلها كمدفوعة.',
            'Choose the funding account used for the previous installments before recording them as paid.'
          )
        )
      );
      return;
    }
    const scheduleCurrency = schedule.type === 'association' ? 'EGP' : draft.currency;
    if (schedule.accountId && (!scheduleAccount || !isCompatibleInstallmentAccount(scheduleAccount.currency, scheduleCurrency))) {
      setNotice(
        text(
          c(
            'الحساب المختار غير صالح أو عملته غير متوافقة مع عملة الجدول (يُسمح بالحسابات المصرية والكويتية لجدول EGP/KWD).',
            'The selected account is invalid or incompatible with the schedule currency (EGP and KWD accounts are interchangeable).'
          )
        )
      );
      return;
    }
    if (
      schedule.type === 'property' &&
      (schedule.assetId === 'new' || !(all.wealth ?? []).some(asset => asset.id === schedule.assetId)) &&
      (!schedule.area ||
        parseFlexibleNumber(schedule.area) <= 0 ||
        !schedule.pricePerMeter ||
        parseFlexibleNumber(schedule.pricePerMeter) <= 0)
    ) {
      setNotice(text(c('أدخل مساحة العقار وسعر المتر بشكل صحيح.', 'Enter a valid property area and price per square metre.')));
      return;
    }
    const scheduleId = 'schedule-' + (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now());
    const dpAmount = schedule.type === 'property' ? parseFlexibleNumber(schedule.downPayment || 0) : 0;
    if (!Number.isFinite(dpAmount) || dpAmount < 0 || (schedule.type === 'property' && dpAmount >= total)) {
      setNotice(text(c('يجب أن يكون المقدم صفرًا أو أقل من إجمالي قيمة العقار.', 'The down payment must be zero or less than the total property value.')));
      return;
    }
    const allPropertyChargeAmounts = [
      dpAmount,
      parseFlexibleNumber(schedule.adminFees || 0),
      parseFlexibleNumber(schedule.insuranceFee || 0),
      parseFlexibleNumber(schedule.maintenanceDeposit || 0),
    ];
    if (schedule.type === 'property' && allPropertyChargeAmounts.some(amount => amount < 0)) {
      setNotice(text(c('لا يمكن أن تكون قيمة أي رسم عقاري سالبة.', 'Property charge amounts cannot be negative.')));
      return;
    }
    const paidPropertyChargeAmounts = [
      schedule.downPaymentStatus === 'paid' ? dpAmount : 0,
      schedule.adminFeesStatus === 'paid' ? parseFlexibleNumber(schedule.adminFees || 0) : 0,
      schedule.insuranceStatus === 'paid' ? parseFlexibleNumber(schedule.insuranceFee || 0) : 0,
      schedule.maintenanceDepositStatus === 'paid' ? parseFlexibleNumber(schedule.maintenanceDeposit || 0) : 0,
    ];
    if (
      schedule.type === 'property' &&
      paidPropertyChargeAmounts.some(amount => amount > 0) &&
      (!scheduleAccount || !isCompatibleInstallmentAccount(scheduleAccount.currency, draft.currency))
    ) {
      setNotice(
        text(
          c(
            'اختر حساباً بنكياً أو نقدياً متوافقاً (مصري أو كويتي لعملتي EGP/KWD) قبل تسجيل أي رسم كمدفوع.',
            'Choose a compatible bank or cash account (EGP or KWD for EGP/KWD schedules) before marking any property charge as paid.'
          )
        )
      );
      return;
    }
    const installmentTotal = schedule.type === 'property' ? total - dpAmount : total;
    const expectedFinalDate = calculateScheduleLastDate(draft.date, countNum, schedule.frequency);
    const enteredFinalDate = schedule.lastDate || calculatedLastDate;
    if (enteredFinalDate !== expectedFinalDate) {
      setNotice(
        text(
          c(
            'عدد الأقساط لا يتوافق مع تاريخ أول وآخر قسط. راجع عدد الأقساط أو التواريخ أو دورية السداد.',
            'The installment count does not match the first and final installment dates. Please review the count, dates, or payment frequency.'
          )
        )
      );
      return;
    }
    if (lastPaidDate && (lastPaidDate < draft.date || lastPaidDate > (schedule.lastDate || calculatedLastDate))) {
      setNotice(
        text(
          c(
            'تاريخ آخر قسط مسدد يجب أن يقع بين تاريخ أول وآخر قسط.',
            'The last-paid installment date must fall between the first and final installment dates.'
          )
        )
      );
      return;
    }
    const annualAmount = parseFlexibleNumber(schedule.annualAmount || 0);
    const annualDate = schedule.annualDate ? new Date(schedule.annualDate + 'T12:00:00') : null;
    if (
      annualAmount > 0 &&
      (!annualDate || schedule.frequency === 'yearly' || schedule.annualDate < draft.date || schedule.annualDate > (schedule.lastDate || calculatedLastDate))
    ) {
      setNotice(
        text(
          c(
            'أدخل تاريخًا للدفعة السنوية داخل مدة الجدول، ولا تستخدم دفعة سنوية إضافية مع جدول سنوي.',
            'Choose an annual payment date within the schedule period; separate annual payments are not available for yearly schedules.'
          )
        )
      );
      return;
    }
    const annualRowsCount =
      annualAmount > 0 && annualDate ? Math.max(0, Math.floor((countNum - 1) / (schedule.frequency === 'quarterly' ? 4 : 12)) + 1) : 0;
    if (annualAmount < 0 || !Number.isFinite(annualAmount) || annualAmount * annualRowsCount >= installmentTotal) {
      setNotice(
        text(
          c(
            'راجع قيمة الدفعة السنوية؛ يجب أن تكون أقل من إجمالي الأقساط بعد خصم المقدم.',
            'Check the annual payment amount; it must be less than the installment balance after the down payment.'
          )
        )
      );
      return;
    }
    const recurringTotal = installmentTotal - annualAmount * annualRowsCount;
    const manualLast = schedule.lastInstallmentAmount.trim() ? parseFlexibleNumber(schedule.lastInstallmentAmount) : null;
    if (
      manualLast !== null &&
      (!Number.isFinite(manualLast) || manualLast < 0 || manualLast > recurringTotal || (countNum === 1 && Math.abs(manualLast - recurringTotal) > 0.001))
    ) {
      setNotice(
        text(
          c(
            'قيمة آخر قسط غير صحيحة؛ يجب ألا تتجاوز المتبقي من الجدول، وإذا كان قسطًا واحدًا فيجب أن تساوي الإجمالي المتبقي.',
            'The final installment must not exceed the remaining schedule balance; for a one-installment schedule it must equal the remaining total.'
          )
        )
      );
      return;
    }
    const regular = Math.floor(((recurringTotal - (manualLast ?? 0)) / (manualLast === null ? countNum : Math.max(1, countNum - 1))) * 1000) / 1000;
    const last =
      manualLast === null ? Math.round((recurringTotal - regular * (countNum - 1)) * 1000) / 1000 : Math.round(manualLast * 1000) / 1000;
    const penultimate =
      manualLast !== null && countNum > 1 ? Math.round((recurringTotal - last - regular * (countNum - 2)) * 1000) / 1000 : regular;
    const dueDates: string[] = [];
    let assetId = schedule.assetId;
    let nextWealth = all.wealth ?? [];
    const linkedAsset = nextWealth.find(asset => asset.id === assetId);
    const rows: RecordItem[] = Array.from({ length: countNum }, (_, i) => {
      let dueDate = calculateInstallmentDate(draft.date, i, schedule.frequency);
      if (i === countNum - 1 && (schedule.lastDate || calculatedLastDate)) dueDate = schedule.lastDate || calculatedLastDate;
      dueDates.push(dueDate);
      const monthlyAmount = i === countNum - 1 ? last : i === countNum - 2 ? penultimate : regular;
      const trancheRegular = Math.floor((monthlyAmount / trancheCount) * 1000) / 1000;
      const initiallyPaid = !!lastPaidDate && dueDate <= lastPaidDate;
      const tranches =
        schedule.type === 'association'
          ? Array.from({ length: trancheCount }, (_, j) => ({
              id: scheduleId + '-' + i + '-' + j,
              amount: String(
                j === trancheCount - 1 ? Math.round((monthlyAmount - trancheRegular * (trancheCount - 1)) * 1000) / 1000 : trancheRegular
              ),
              date: dueDate,
              status: initiallyPaid ? ('collected' as const) : ('expected' as const),
              actualDate: initiallyPaid ? (dueDate === lastPaidDate ? lastPaidDate : dueDate) : undefined,
            }))
          : undefined;
      return {
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + i),
        title: draft.title.trim(),
        amount: String(monthlyAmount.toFixed(3)),
        currency: schedule.type === 'association' ? 'EGP' : draft.currency,
        date: dueDate,
        status: initiallyPaid ? 'paid' : 'upcoming',
        paidDate: initiallyPaid ? (dueDate === lastPaidDate ? lastPaidDate : dueDate) : undefined,
        details: '',
        related: draft.related,
        scheduleId,
        scheduleType: schedule.type,
        assetId: schedule.type === 'other' && linkedAsset ? linkedAsset.id : undefined,
        scheduleTotal: String(installmentTotal),
        scheduleCount: countNum,
        scheduleFrequency: schedule.frequency,
        rowType: 'regular',
        accountId: schedule.accountId || undefined,
        accountName: scheduleAccount?.title,
        area: schedule.type === 'property' ? schedule.area : undefined,
        pricePerMeter: schedule.type === 'property' ? schedule.pricePerMeter : undefined,
        downPayment: schedule.type === 'property' ? schedule.downPayment : undefined,
        adminFees: schedule.type === 'property' ? schedule.adminFees : undefined,
        adminFeesDate: schedule.type === 'property' ? schedule.adminFeesDate || draft.date : undefined,
        adminFeesStatus: schedule.type === 'property' ? schedule.adminFeesStatus : undefined,
        insuranceFee: schedule.type === 'property' ? schedule.insuranceFee : undefined,
        insuranceDate: schedule.type === 'property' ? schedule.insuranceDate || draft.date : undefined,
        insuranceStatus: schedule.type === 'property' ? schedule.insuranceStatus : undefined,
        maintenanceDeposit: schedule.type === 'property' ? schedule.maintenanceDeposit : undefined,
        maintenanceDate: schedule.type === 'property' ? schedule.maintenanceDate || draft.date : undefined,
        downPaymentDate: schedule.type === 'property' ? schedule.downPaymentDate || draft.date : undefined,
        downPaymentStatus: schedule.type === 'property' ? schedule.downPaymentStatus : undefined,
        maintenanceDepositStatus: schedule.type === 'property' ? schedule.maintenanceDepositStatus : undefined,
        downPaymentNotes: schedule.type === 'property' ? linkedAsset?.downPaymentNotes : undefined,
        associationMonths: schedule.type === 'association' ? countNum : undefined,
        associationStart: schedule.type === 'association' ? dueDate : undefined,
        associationEnd: schedule.type === 'association' ? dueDate : undefined,
        tranches,
      };
    });
    if (annualRowsCount > 0 && annualDate) {
      const annualRows: RecordItem[] = Array.from({ length: annualRowsCount }, (_, i) => {
        const due = new Date(annualDate.getTime());
        due.setFullYear(due.getFullYear() + i);
        const date = [due.getFullYear(), String(due.getMonth() + 1).padStart(2, '0'), String(due.getDate()).padStart(2, '0')].join('-');
        const initiallyPaid = !!lastPaidDate && date <= lastPaidDate;
        return {
          ...rows[0],
          id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + countNum + i),
          title: text(c('الدفعة السنوية · ', 'Annual payment · ')) + (i + 1),
          amount: annualAmount.toFixed(3),
          date,
          status: initiallyPaid ? 'paid' : 'upcoming',
          paidDate: initiallyPaid ? (date === lastPaidDate ? lastPaidDate : date) : undefined,
          details: '',
          rowType: 'annual',
          tranches: undefined,
        };
      });
      rows.push(...annualRows);
    }
    if (schedule.type === 'property') {
      if (assetId === 'new' || !nextWealth.some(asset => asset.id === assetId)) {
        assetId = 'asset-' + scheduleId;
        const asset: RecordItem = {
          id: assetId,
          title: draft.title.trim(),
          amount: String(Math.round(parseFlexibleNumber(schedule.area) * parseFlexibleNumber(schedule.pricePerMeter) * 1000) / 1000),
          purchaseAmount: String(Math.round(parseFlexibleNumber(schedule.area) * parseFlexibleNumber(schedule.pricePerMeter) * 1000) / 1000),
          purchaseDate: draft.date,
          currency: draft.currency,
          date: draft.date,
          status: 'owned',
          details:
            text(c('أصل أُنشئ تلقائياً من جدول الأقساط.', 'Asset created automatically from its installment schedule.')) +
            ' · ' +
            schedule.area +
            ' m² × ' +
            schedule.pricePerMeter +
            ' / m²',
          related: draft.related,
          area: schedule.area,
          pricePerMeter: schedule.pricePerMeter,
          downPayment: schedule.downPayment,
          adminFees: schedule.adminFees,
          adminFeesDate: schedule.adminFeesDate || draft.date,
          adminFeesStatus: schedule.adminFeesStatus,
          insuranceFee: schedule.insuranceFee,
          insuranceDate: schedule.insuranceDate || draft.date,
          insuranceStatus: schedule.insuranceStatus,
          maintenanceDeposit: schedule.maintenanceDeposit,
          maintenanceDate: schedule.maintenanceDate || draft.date,
          downPaymentDate: schedule.downPaymentDate || draft.date,
          downPaymentStatus: schedule.downPaymentStatus,
          maintenanceDepositStatus: schedule.maintenanceDepositStatus,
          downPaymentNotes: '',
        };
        nextWealth = [asset, ...nextWealth];
      } else {
        const propVal = parseFlexibleNumber(schedule.area) * parseFlexibleNumber(schedule.pricePerMeter);
        nextWealth = nextWealth.map(asset =>
          asset.id === assetId
            ? {
                ...asset,
                title: draft.title.trim(),
                purchaseAmount: asset.purchaseAmount || (propVal > 0 ? String(Math.round(propVal * 1000) / 1000) : undefined),
                purchaseDate: asset.purchaseDate || draft.date,
                currency: draft.currency,
                area: schedule.area,
                pricePerMeter: schedule.pricePerMeter,
                downPayment: schedule.downPayment,
                downPaymentDate: schedule.downPaymentDate || draft.date,
                downPaymentStatus: schedule.downPaymentStatus,
                adminFees: schedule.adminFees,
                adminFeesDate: schedule.adminFeesDate || draft.date,
                adminFeesStatus: schedule.adminFeesStatus,
                insuranceFee: schedule.insuranceFee,
                insuranceDate: schedule.insuranceDate || draft.date,
                insuranceStatus: schedule.insuranceStatus,
                maintenanceDeposit: schedule.maintenanceDeposit,
                maintenanceDate: schedule.maintenanceDate || draft.date,
                maintenanceDepositStatus: schedule.maintenanceDepositStatus,
                updatedAt: new Date().toISOString(),
              }
            : asset
        );
      }
      rows.forEach(row => {
        row.assetId = assetId;
        row.related = draft.title.trim();
      });
    }
    if (schedule.type === 'association') {
      const finalDate = dueDates[dueDates.length - 1];
      rows.forEach(row => {
        row.associationEnd = finalDate;
      });
    }
    const linkedAssetRecord = nextWealth.find(asset => asset.id === assetId);
    const linkedOwnerShare = linkedAssetRecord
      ? Math.max(0.0001, Math.min(1, parseFlexibleNumber(linkedAssetRecord.ownershipSharePercent ?? '100') / 100))
      : 1;
    const initialLedgerEntries: RecordItem[] = !scheduleAccount
      ? []
      : rows
          .filter(row => row.status === 'paid')
          .flatMap(row => {
            const paymentDate = row.paidDate || row.date;
            const isCrossCurrency = scheduleAccount.currency !== row.currency;
            if (row.tranches?.length)
              return row.tranches.flatMap(tranche => {
                const ownerTrancheAmt = sumMoneyValues([parseFlexibleNumber(tranche.amount || 0) * linkedOwnerShare]);
                const converted = convertInstallmentAmountForAccount(ownerTrancheAmt, row.currency, scheduleAccount.currency, egpToKwd);
                if (converted === null) return [];
                const postedAmt = converted.toFixed(3);
                return [
                  {
                    id: 'installment-tranche-ledger-' + tranche.id,
                    sourceInstallmentId: row.id,
                    sourceInstallmentTrancheId: tranche.id,
                    title: row.title + ' · ' + ownerTrancheAmt.toFixed(3),
                    amount: postedAmt,
                    currency: scheduleAccount.currency,
                    ...(isCrossCurrency ? { originalAmount: ownerTrancheAmt.toFixed(3), originalCurrency: row.currency } : {}),
                    date: tranche.actualDate || paymentDate,
                    status: 'completed',
                    details: isCrossCurrency
                      ? `Historical cross-currency payment (${ownerTrancheAmt.toFixed(3)} ${row.currency})`
                      : 'Historical payment posted from installment schedule',
                    related: row.title,
                    kind: 'expense',
                    category: row.scheduleType === 'association' ? 'جمعية' : 'قسط',
                    accountId: scheduleAccount.id,
                    accountName: scheduleAccount.title,
                  },
                ];
              });
            const ownerRowAmt = sumMoneyValues([parseFlexibleNumber(row.amount || 0) * linkedOwnerShare]);
            const convertedRow = convertInstallmentAmountForAccount(ownerRowAmt, row.currency, scheduleAccount.currency, egpToKwd);
            if (convertedRow === null) return [];
            const postedRowAmt = convertedRow.toFixed(3);
            return [
              {
                id: 'installment-ledger-' + row.id,
                sourceInstallmentId: row.id,
                title: row.title,
                amount: postedRowAmt,
                currency: scheduleAccount.currency,
                ...(isCrossCurrency ? { originalAmount: ownerRowAmt.toFixed(3), originalCurrency: row.currency } : {}),
                date: paymentDate,
                status: 'completed',
                details: isCrossCurrency
                  ? `Historical cross-currency payment (${ownerRowAmt.toFixed(3)} ${row.currency})`
                  : 'Historical payment posted from installment schedule',
                related: row.title,
                kind: 'expense',
                category: row.scheduleType === 'association' ? 'جمعية' : 'قسط',
                accountId: scheduleAccount.id,
                accountName: scheduleAccount.title,
              },
            ];
          });
    const initialPropertyChargeLedgerEntries: RecordItem[] =
      schedule.type === 'property' && scheduleAccount
        ? [
            {
              type: 'downPayment' as const,
              amount: sumMoneyValues([dpAmount * linkedOwnerShare]),
              date: schedule.downPaymentDate || draft.date,
              status: schedule.downPaymentStatus,
              label: 'مقدم العقار',
              category: 'مقدم عقار',
            },
            {
              type: 'adminFees' as const,
              amount: sumMoneyValues([parseFlexibleNumber(schedule.adminFees || 0) * linkedOwnerShare]),
              date: schedule.adminFeesDate || draft.date,
              status: schedule.adminFeesStatus,
              label: 'المصاريف الإدارية',
              category: 'مصاريف إدارية للعقار',
            },
            {
              type: 'insurance' as const,
              amount: sumMoneyValues([parseFlexibleNumber(schedule.insuranceFee || 0) * linkedOwnerShare]),
              date: schedule.insuranceDate || draft.date,
              status: schedule.insuranceStatus,
              label: 'تأمين العقار',
              category: 'تأمين عقار',
            },
            {
              type: 'maintenanceDeposit' as const,
              amount: sumMoneyValues([parseFlexibleNumber(schedule.maintenanceDeposit || 0) * linkedOwnerShare]),
              date: schedule.maintenanceDate || draft.date,
              status: schedule.maintenanceDepositStatus,
              label: 'وديعة الصيانة',
              category: 'وديعة صيانة',
            },
          ]
            .filter(charge => charge.status === 'paid' && charge.amount > 0)
            .flatMap(charge => {
              const isCrossCurrency = scheduleAccount.currency !== draft.currency;
              const convertedCharge = convertInstallmentAmountForAccount(charge.amount, draft.currency, scheduleAccount.currency, egpToKwd);
              if (convertedCharge === null) return [];
              const postedAmt = convertedCharge.toFixed(3);
              return [
                {
                  id: 'property-charge-ledger-' + charge.type + '-' + scheduleId,
                  sourcePropertyChargeId: scheduleId,
                  sourcePropertyChargeType: charge.type,
                  title: draft.title.trim() + ' · ' + charge.label,
                  amount: postedAmt,
                  currency: scheduleAccount.currency,
                  ...(isCrossCurrency ? { originalAmount: charge.amount.toFixed(3), originalCurrency: draft.currency } : {}),
                  date: charge.date,
                  status: 'completed',
                  details: isCrossCurrency
                    ? `Historical cross-currency property charge (${charge.amount.toFixed(3)} ${draft.currency})`
                    : 'Historical property charge payment posted from the selected funding account',
                  related: draft.title.trim(),
                  kind: 'expense',
                  category: charge.category,
                  accountId: scheduleAccount.id,
                  accountName: scheduleAccount.title,
                  paymentMethod: scheduleAccount.title,
                },
              ];
            })
        : [];
    const savedAt = new Date().toISOString();
    const persistedRows = rows.map(row => ({ ...row, updatedAt: savedAt }));
    const persistedLedgerEntries = [...initialLedgerEntries, ...initialPropertyChargeLedgerEntries].map(row => ({
      ...row,
      updatedAt: savedAt,
    }));
    const nextAll: Record<string, RecordItem[]> = {
      ...all,
      installments: [...persistedRows, ...(all.installments ?? [])],
      money: [...(all.money ?? []), ...persistedLedgerEntries],
      ...(schedule.type === 'property' ? { wealth: nextWealth } : {}),
    };
    try {
      const serialized = JSON.stringify(nextAll);
      localStorage.setItem(STORAGE_KEY, serialized);
      const savedRaw = localStorage.getItem(STORAGE_KEY);
      if (!savedRaw) throw new Error('Local workspace snapshot is missing after write');
      const savedSnapshot = JSON.parse(savedRaw) as Record<string, RecordItem[]>;
      const savedScheduleRows = (savedSnapshot.installments ?? []).filter(row => row.scheduleId === scheduleId);
      const expectedIds = new Set(persistedRows.map(row => row.id));
      if (
        savedScheduleRows.length !== persistedRows.length ||
        persistedRows.some(row => !savedScheduleRows.some(saved => saved.id === row.id && expectedIds.has(saved.id)))
      ) {
        throw new Error('Installment schedule verification failed');
      }
    } catch {
      setNotice(
        text(
          c(
            'تعذر حفظ جدول الأقساط على الجهاز. لم يتم إغلاق النموذج؛ حاول مرة أخرى بعد التأكد من مساحة التخزين.',
            'The installment schedule could not be saved on this device. The form is still open; check available storage and try again.'
          )
        )
      );
      return;
    }
    setAll(nextAll);
    localStorage.removeItem(CREATE_DRAFT_KEY);
    setModal(false);
    setSelectedScheduleId(scheduleId);
    setNotice(text(c('تم حفظ جدول الأقساط على الجهاز. جارٍ مزامنته سحابياً.', 'Installment schedule saved on this device. Cloud sync is in progress.')));
  };

  const confirmDeleteBankMove = () => {
    const target = bankMoveDeleteTarget;
    if (!target) return;
    recordDeletedIds([target.id]);
    setAll(prev => ({ ...prev, money: (prev.money ?? []).filter(row => row.id !== target.id) }));
    setBankMoveDeleteTarget(null);
    const feedback = text(c('تم حذف الحركة من الحساب وإعادة احتساب الرصيد بنجاح.', 'Transaction deleted and account balance recalculated.'));
    setBankSmsFeedback(feedback);
    setNotice(feedback);
  };

  const confirmUnlinkBankMove = () => {
    const target = bankMoveDeleteTarget;
    if (!target) return;
    setAll(prev => ({
      ...prev,
      money: (prev.money ?? []).map(row =>
        row.id === target.id
          ? {
              ...row,
              bankSmsFingerprint: undefined,
              bankSmsImported: undefined,
              bankStatementFingerprint: undefined,
              bankStatementImported: undefined,
            }
          : row
      ),
    }));
    setBankMoveDeleteTarget(null);
    const feedback = text(c('تم إلغاء ربط رسالة البنك مع الاحتفاظ بالحركة الأصلية.', 'Bank message link removed; the original transaction was kept.'));
    setBankSmsFeedback(feedback);
    setNotice(feedback);
  };

  const openReclassifyMove = (move: RecordItem, accountId?: string) => {
    const inferredType: StatementAccountingType =
      move.accountingType ??
      (move.kind === 'expense'
        ? 'personal_expense'
        : move.kind === 'income'
          ? 'personal_income'
          : move.kind === 'custody'
            ? 'custody'
            : move.kind === 'company_funds'
              ? 'company'
              : move.kind === 'person_ledger'
                ? 'person'
                : move.kind === 'transfer'
                  ? 'internal_transfer'
                  : 'unclassified');
    const isOutgoing =
      move.movementDirection === 'out' || move.kind === 'expense' || (move.kind === 'transfer' && move.fromAccountId === accountId);
    setReclassifyMoveTarget(move);
    setReclassifyDraft({
      accountingType: inferredType,
      category: move.category || '',
      counterpartyId: move.counterpartyId || '',
      counterpartyName: move.counterpartyName || '',
      transferAccountId: move.kind === 'transfer' ? (isOutgoing ? move.toAccountId || '' : move.fromAccountId || '') : '',
    });
  };

  const confirmReclassifyMove = (event: FormEvent) => {
    event.preventDefault();
    const target = reclassifyMoveTarget;
    if (!target) return;
    const type = reclassifyDraft.accountingType;
    const baseAccountId = target.accountId || (target.movementDirection === 'out' ? target.fromAccountId : target.toAccountId) || '';
    const baseAccount = (all.money ?? []).find(row => row.id === baseAccountId && (row.kind === 'bank' || row.kind === 'cash'));
    const direction: 'in' | 'out' =
      target.movementDirection ??
      (target.kind === 'income'
        ? 'in'
        : target.kind === 'expense'
          ? 'out'
          : target.kind === 'transfer' && target.toAccountId === baseAccountId
            ? 'in'
            : 'out');
    let patch: Partial<RecordItem> = {
      accountingType: type,
      movementDirection: direction,
      accountId: baseAccount?.id ?? target.accountId,
      accountName: baseAccount?.title ?? target.accountName,
      counterpartyId: undefined,
      counterpartyName: undefined,
      counterpartyType: undefined,
      fromAccountId: undefined,
      fromAccount: undefined,
      toAccountId: undefined,
      toAccount: undefined,
      toCurrency: undefined,
      convertedAmount: undefined,
    };
    let resolvedCategory = reclassifyDraft.category.trim();
    let resolvedCounterpartyId = reclassifyDraft.counterpartyId;
    let resolvedCounterpartyName = reclassifyDraft.counterpartyName.trim();

    if (type === 'personal_expense') {
      resolvedCategory = resolvedCategory ? handleCreateMoneyCategory('expense', resolvedCategory) : 'أخرى';
      patch = { ...patch, kind: 'expense', category: resolvedCategory };
    } else if (type === 'personal_income') {
      resolvedCategory = resolvedCategory ? handleCreateMoneyCategory('income', resolvedCategory) : 'أخرى';
      patch = { ...patch, kind: 'income', category: resolvedCategory };
    } else if (type === 'person' || type === 'custody' || type === 'company') {
      const entityType = type === 'company' ? 'company' : 'person';
      if (!resolvedCounterpartyId && resolvedCounterpartyName) {
        const entity = handleCreateEntity(entityType, resolvedCounterpartyName);
        resolvedCounterpartyId = entity.id;
        resolvedCounterpartyName = entity.title;
      } else if (resolvedCounterpartyId) {
        const found = (all.people ?? []).find(item => item.id === resolvedCounterpartyId);
        if (found) resolvedCounterpartyName = found.title;
      }
      if (!resolvedCounterpartyId && !resolvedCounterpartyName) {
        setNotice(text(c('اختر أو اكتب اسم الشخص / الشركة أولاً.', 'Select or enter the person / company name first.')));
        return;
      }
      patch = {
        ...patch,
        kind: type === 'company' ? 'company_funds' : type === 'custody' ? 'custody' : 'person_ledger',
        counterpartyId: resolvedCounterpartyId || undefined,
        counterpartyName: resolvedCounterpartyName || undefined,
        counterpartyType: type === 'company' ? 'company' : type === 'custody' ? 'custody' : 'person',
        category: type === 'custody' ? CUSTODY_CATEGORY_AR : type === 'company' ? 'أموال الشركة' : 'حساب شخص',
        related: resolvedCounterpartyName || target.related,
      };
    } else if (type === 'internal_transfer') {
      const otherAcc = (all.money ?? []).find(
        row => row.id === reclassifyDraft.transferAccountId && (row.kind === 'bank' || row.kind === 'cash')
      );
      const isOut = direction === 'out';
      patch = {
        ...patch,
        kind: 'transfer',
        category: isOut ? 'تحويل بين حساباتي (صادر)' : 'تحويل بين حساباتي (وارد)',
        fromAccountId: isOut ? baseAccount?.id : otherAcc?.id,
        fromAccount: isOut ? baseAccount?.title || target.accountName : otherAcc?.title || target.title,
        toAccountId: isOut ? otherAcc?.id : baseAccount?.id,
        toAccount: isOut ? otherAcc?.title || target.title : baseAccount?.title || target.accountName,
        toCurrency: otherAcc?.currency || target.currency,
        ...(otherAcc && otherAcc.currency === target.currency ? { convertedAmount: target.amount } : {}),
      };
    } else {
      patch = { ...patch, kind: 'unclassified', category: 'غير مصنف' };
    }

    setAll(prev => ({
      ...prev,
      money: (prev.money ?? []).map(row => (row.id === target.id ? { ...row, ...patch, updatedAt: new Date().toISOString() } : row)),
    }));
    if (target.bankStatementFingerprint && type !== 'unclassified') {
      setStatementMemory(prev => ({
        ...prev,
        [target.bankStatementFingerprint!]: {
          accountingType: type,
          category: resolvedCategory || undefined,
          counterpartyId: resolvedCounterpartyId || undefined,
          counterpartyName: resolvedCounterpartyName || undefined,
          transferAccountId: type === 'internal_transfer' ? reclassifyDraft.transferAccountId || undefined : undefined,
          updatedAt: new Date().toISOString(),
        },
      }));
    }
    setReclassifyMoveTarget(null);
    setNotice(text(c('تم تحديث التصنيف المحاسبي للحركة بنجاح.', 'Transaction accounting classification updated.')));
  };

  const remove = (record: RecordItem) => {
    if (section === 'money' && isBankImportedMoneyMovement(record)) {
      setBankMoveDeleteTarget(record);
      return;
    }
    if (record.sourcePropertyChargeId) {
      setNotice(
        text(
          c(
            'عدّل أو ألغِ سداد رسوم العقار من تفاصيل جدول العقار حتى يظل الرصيد متزامناً.',
            'Edit or reverse this property payment from its property schedule so the ledger and property status stay synchronized.'
          )
        )
      );
      return;
    }
    try {
      const rawRelations = localStorage.getItem('aamaly-control-center-v1');
      const relationConfig = rawRelations
        ? (JSON.parse(rawRelations) as {
            moduleFields?: Record<string, Array<{ id: string; label: string; type: string; relationTo?: string; options?: string[] }>>;
            records?: Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>>;
          })
        : null;
      if (relationConfig?.moduleFields) {
        const dependents = findCustomRelationDependents({
          fieldsByModule: relationConfig.moduleFields,
          recordsByModule: {
            ...(all as Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>>),
            ...(relationConfig.records || {}),
          },
          targetModuleId: section,
          targetRecordId: record.id,
        });
        if (dependents.length) {
          const names = dependents
            .slice(0, 3)
            .map(item => item.recordTitle + ' (' + item.fieldLabel + ')')
            .join('، ');
          setNotice(text(c('لا يمكن حذف السجل لوجود سجلات مرتبطة به: ', 'Cannot delete this record while linked records exist: ')) + names);
          return;
        }
      }
    } catch {
      setNotice(text(c('تعذر التحقق من العلاقات المخصصة. لم يتم حذف السجل.', 'Could not validate custom relations. The record was not deleted.')));
      return;
    }
    if (record.sourceCardFeeType) {
      setNotice(
        text(
          c(
            'هذه الرسوم محسوبة تلقائيًا من إعدادات البطاقة. عدّل الرسوم من البطاقة نفسها.',
            'This fee is generated from the card settings. Change it from the card itself.'
          )
        )
      );
      return;
    }
    if ((section === 'commitments' || section === 'installments') && record.sourceInstallmentId) {
      setInstallmentDeleteTarget({ kind: 'row', record });
      return;
    }
    if (section === 'installments') {
      setInstallmentDeleteTarget({ kind: 'row', record });
      return;
    }
    if (
      section === 'money' &&
      (record.sourceSalaryId ||
        record.sourceInstallmentId ||
        record.sourceDownPaymentId ||
        (record.sourceCardMoveId && !record.creditCardId) ||
        record.sourceEgyptItemId ||
        record.sourceHouseholdItemId)
    ) {
      setNotice(
        text(
          c(
            'لا يمكن حذف هذه الحركة مباشرة لأنها مرتبطة بالراتب أو جدول مصر أو مصاريف البيت أو الأقساط أو بطاقة. ألغِها من البند الأصلي.',
            'This entry cannot be deleted directly because it is linked to a table item. Reverse it from its source row.'
          )
        )
      );
      return;
    }
    if (section === 'money' && (record.kind === 'bank' || record.kind === 'cash')) {
      const hasLinkedMovements = (all.money ?? []).some(
        row =>
          row.id !== record.id &&
          (row.accountId === record.id ||
            row.fromAccountId === record.id ||
            row.toAccountId === record.id ||
            (!row.accountId && (row.accountName ?? row.related ?? '').trim().toLocaleLowerCase() === record.title.trim().toLocaleLowerCase()) ||
            (!row.fromAccountId && (row.fromAccount ?? '').trim().toLocaleLowerCase() === record.title.trim().toLocaleLowerCase()) ||
            (!row.toAccountId && (row.toAccount ?? '').trim().toLocaleLowerCase() === record.title.trim().toLocaleLowerCase()))
      );
      if (hasLinkedMovements) {
        setNotice(
          text(
            c(
              'لا يمكن حذف هذا الحساب لأنه مرتبط بحركات مالية. انقل الحركات إلى حساب آخر أو افصل ارتباطها أولاً للحفاظ على أرصدتك وسجلك المالي.',
              'This account cannot be deleted because it has linked transactions. Move or unlink those transactions first to preserve your balances and financial history.'
            )
          )
        );
        return;
      }
    }
    if (section === 'wealth' && (all.installments ?? []).some(row => !row.isDemo && row.assetId === record.id)) {
      setNotice(
        text(
          c(
            'لا يمكن حذف هذا الأصل لأنه مرتبط بجدول أقساط. غيّر حالته إلى مستبعد أو عالج الجدول المرتبط أولاً.',
            'This asset cannot be deleted while it is linked to an installment schedule. Mark it as disposed or resolve the linked schedule first.'
          )
        )
      );
      return;
    }
    if (!window.confirm(text(c('هل تريد حذف هذا السجل؟', 'Delete this record?')))) return;
    if (section === 'goals') {
      const expectedPlanId = 'goal-plan-' + record.id;
      const normalizedTitle = String(record.title || '').trim().toLowerCase();
      const matchesDeletedGoalPlan = (row: RecordItem) => {
        if (row.sourceGoalId === record.id || row.id === expectedPlanId) return true;
        const rowTitle = String(row.title || '').trim();
        const match = rowTitle.match(/^(?:ادخار هدف|goal savings)\s*:\s*(.+)$/i);
        return Boolean(match && match[1].trim().toLowerCase() === normalizedTitle);
      };
      const removedIds = new Set<string>([record.id, expectedPlanId]);
      for (const row of [...(all.commitments ?? []), ...(all.salary ?? [])]) {
        if (matchesDeletedGoalPlan(row)) removedIds.add(row.id);
      }
      recordDeletedIds([...removedIds]);
      setAll(prev => {
        const linkedPlanIds = new Set([
          ...removedIds,
          ...(prev.commitments ?? []).filter(matchesDeletedGoalPlan).map(row => row.id),
          ...(prev.salary ?? []).filter(matchesDeletedGoalPlan).map(row => row.id),
        ]);
        return {
          ...prev,
          goals: (prev.goals ?? []).filter(row => row.id !== record.id),
          commitments: (prev.commitments ?? []).filter(row => !matchesDeletedGoalPlan(row) && !linkedPlanIds.has(row.id)),
          salary: (prev.salary ?? []).filter(row => !matchesDeletedGoalPlan(row) && !linkedPlanIds.has(row.id)),
          money: (prev.money ?? []).filter(row => !(row.sourceSalaryId && linkedPlanIds.has(row.sourceSalaryId))),
        };
      });
      setNotice(text(c('تم حذف الهدف وخطة الادخار المرتبطة به من جدول الراتب.', 'Goal and its linked savings plan were removed from the salary plan.')));
      return;
    }
    if (section === 'commitments' && record.kind === 'expense') {
      setAll(prev => ({ ...prev, money: (prev.money ?? []).filter(row => row.id !== record.id) }));
      return;
    }
    if (section === 'commitments' && (all.salary ?? []).some(row => row.id === record.id && row.plannerType === 'commitment')) {
      setAll(prev => ({
        ...prev,
        salary: (prev.salary ?? []).filter(row => row.id !== record.id),
        commitments: (prev.commitments ?? []).filter(row => row.id !== record.id),
        money: (prev.money ?? []).filter(row => row.sourceSalaryId !== record.id),
      }));
      setNotice(text(c('تم حذف الالتزام والحركات المالية المرتبطة به.', 'The commitment and its linked ledger entries were deleted.')));
      return;
    }
    if (section === 'salary') {
      setAll(prev => ({
        ...prev,
        salary: (prev.salary ?? []).filter(row => row.id !== record.id),
        commitments: (prev.commitments ?? []).filter(row => row.id !== record.id),
        money: (prev.money ?? []).filter(row => row.sourceSalaryId !== record.id),
      }));
      return;
    }
    if (section === 'money' && record.creditCardId && record.sourceCardMoveId) {
      try {
        const cardStore = readCreditCardStore();
        localStorage.setItem(
          CREDIT_CARDS_KEY,
          JSON.stringify({ cards: cardStore.cards, moves: cardStore.moves.filter(move => move.id !== record.sourceCardMoveId) })
        );
        window.dispatchEvent(new Event('aamaly-linked-money-updated'));
      } catch {
        setNotice(text(c('تعذر حذف الحركة من سجل الفيزا. لم يتم حذف السجل المالي.', 'Could not remove the transaction from the credit card ledger. The financial record was not deleted.')));
        return;
      }
    }
    updateRecords((section === 'money' ? records : (all[section] ?? [])).filter(r => r.id !== record.id));
  };

  const requestCommitmentDelete = (title: string, targetRecords: RecordItem[], groupKey?: string) => {
    if (targetRecords.length === 1 && targetRecords[0].sourceInstallmentId) {
      setInstallmentDeleteTarget({ kind: 'row', record: targetRecords[0] });
      return;
    }
    setCommitmentDeleteTarget({ title, groupKey, records: targetRecords });
  };

  const confirmCommitmentDelete = () => {
    const target = commitmentDeleteTarget;
    if (!target) return;
    const ids = new Set(target.records.map(r => r.id));
    const installmentIds = new Set(target.records.map(r => r.sourceInstallmentId).filter((id): id is string => Boolean(id)));
    setAll(prev => ({
      ...prev,
      commitments: (prev.commitments ?? []).filter(row => !ids.has(row.id)),
      salary: (prev.salary ?? []).filter(row => !ids.has(row.id)),
      installments: installmentIds.size ? (prev.installments ?? []).filter(row => !installmentIds.has(row.id)) : (prev.installments ?? []),
      money: (prev.money ?? []).filter(
        row =>
          !ids.has(row.id) &&
          !(row.sourceSalaryId && ids.has(row.sourceSalaryId)) &&
          !(row.sourceInstallmentId && installmentIds.has(row.sourceInstallmentId)) &&
          !(row.sourceDownPaymentId && installmentIds.has(row.sourceDownPaymentId))
      ),
    }));
    if (target.groupKey && selectedCommitmentKey === target.groupKey) setSelectedCommitmentKey(null);
    setCommitmentDeleteTarget(null);
    setNotice(text(c('تم حذف الالتزام بنجاح.', 'Commitment deleted successfully.')));
  };

  const removeSchedule = (group: { id: string; rows: RecordItem[]; head: RecordItem }) => {
    setInstallmentDeleteTarget({ kind: 'schedule', group });
  };

  const confirmInstallmentDelete = async () => {
    const target = installmentDeleteTarget;
    if (!target || deletingInstallment) return;
    setDeletingInstallment(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const availability = await NativeBiometric.isAvailable();
        if (!availability.isAvailable)
          throw new Error(text(c('المصادقة الحيوية غير متاحة. لم يتم حذف أي بيانات.', 'Biometrics are unavailable. Nothing was deleted.')));
        await NativeBiometric.verifyIdentity({
          reason: text(c('أكد هويتك لحذف بيانات من جدول الأقساط', 'Confirm your identity to delete installment schedule data')),
          title: text(c('تأكيد حذف القسط', 'Confirm installment deletion')),
          subtitle: text(c('استخدم Face ID أو البصمة', 'Use Face ID or fingerprint')),
        });
      }
      if (target.kind === 'row') {
        const sourceId = target.record.sourceInstallmentId || target.record.id;
        setAll(prev => ({
          ...prev,
          installments: (prev.installments ?? []).filter(row => row.id !== sourceId),
          money: (prev.money ?? []).filter(row => row.sourceInstallmentId !== sourceId && row.sourceDownPaymentId !== sourceId),
        }));
        setNotice(
          text(
            c(
              'تم حذف القسط من جدول الشقة وحذف حركاته المرتبطة.',
              'The installment was deleted from the apartment schedule along with its linked ledger entries.'
            )
          )
        );
      } else {
        const { group } = target;
        const rowIds = new Set(group.rows.map(row => row.id));
        setAll(prev => ({
          ...prev,
          installments: (prev.installments ?? []).filter(row => row.scheduleId !== group.id && row.id !== group.id),
          money: (prev.money ?? [])
            .filter(row => !row.sourceInstallmentId || !rowIds.has(row.sourceInstallmentId))
            .filter(row => !row.sourceDownPaymentId || !rowIds.has(row.sourceDownPaymentId))
            .filter(row => row.sourcePropertyChargeId !== group.id),
        }));
        if (selectedScheduleId === group.id) setSelectedScheduleId(null);
        setNotice(
          text(
            c(
              'تم حذف الجدول وأقساطه وحركاته المرتبطة. تم الاحتفاظ بالأصل العقاري في موديول الثروة.',
              'The schedule, its installments, and linked entries were deleted. The property asset remains in Wealth.'
            )
          )
        );
      }
      setInstallmentDeleteTarget(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : text(c('تعذر التحقق من الهوية؛ لم يتم الحذف.', 'Identity verification failed; nothing was deleted.')));
    } finally {
      setDeletingInstallment(false);
    }
  };

  const exportBackup = () => {
    const filename = 'aamaly-backup-' + today() + '.json';
    const blob = new Blob([JSON.stringify({ app: 'Aamaly', version: 1, exportedAt: new Date().toISOString(), data: all }, null, 2)], {
      type: 'application/json',
    });
    void shareOrDownloadFile(blob, filename, 'Aamaly backup').catch(() =>
      setNotice(text(c('تعذر فتح نافذة مشاركة النسخة الاحتياطية. حاول مرة أخرى.', 'Could not open the backup share sheet. Please try again.')))
    );
  };

  const importBackup = async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || !('data' in parsed) || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data))
        throw new Error('invalid');
      const backupData = parsed.data as Record<string, unknown>;
      const validData = Object.values(backupData).every(
        rows =>
          Array.isArray(rows) &&
          rows.every(
            item =>
              !!item &&
              typeof item === 'object' &&
              !Array.isArray(item) &&
              typeof (item as RecordItem).id === 'string' &&
              typeof (item as RecordItem).title === 'string' &&
              typeof (item as RecordItem).amount === 'string' &&
              typeof (item as RecordItem).currency === 'string' &&
              typeof (item as RecordItem).status === 'string'
          )
      );
      if (!validData) throw new Error('invalid');
      if (
        !window.confirm(
          text(
            c(
              'سيتم استبدال البيانات المحلية الحالية بمحتوى النسخة الاحتياطية. هل تريد المتابعة؟',
              'This will replace current local data with the backup. Continue?'
            )
          )
        )
      )
        return;
      setAll(backupData as Record<string, RecordItem[]>);
      setNotice(text(c('تمت استعادة النسخة الاحتياطية.', 'Backup restored.')));
    } catch {
      setNotice(text(c('ملف النسخة الاحتياطية غير صالح.', 'The backup file is invalid.')));
    }
  };

  const exportSchedulePdf = async () => {
    if (!selectedGroup) return;
    try {
      const head = selectedGroup.head;
      const sortedRows = selectedGroup.rows.slice().sort((a, b) => a.date.localeCompare(b.date));
      const rowIds = new Set(sortedRows.map(row => row.id));
      const actualPayments = (all.money ?? []).filter(
        item =>
          !item.isDemo &&
          ((item.sourceInstallmentId && rowIds.has(item.sourceInstallmentId)) ||
            (item.sourceDownPaymentId && rowIds.has(item.sourceDownPaymentId)) ||
            item.sourcePropertyChargeId === selectedGroup.id)
      );
      const downPaymentIsPaid = downPaymentAmount > 0 && (selectedPropertyFinancials?.downPaymentPaid ?? 0) + 0.0005 >= downPaymentAmount;
      const remainingTotal =
        head.scheduleType === 'property'
          ? Math.max(0, totalPropertyCost - propertyPaidAmount)
          : Math.max(0, selectedGroup.totalAmount - selectedGroup.paidAmount);

      const summaryMetrics: StyledPdfSummaryMetric[] =
        head.scheduleType === 'property'
          ? [
              {
                label: text(c('الإجمالي شامل الوديعة', 'Total including deposit')),
                value: currencyFormat(String(totalPropertyCost || selectedGroup.totalAmount), head.currency, language),
                tone: 'ink',
              },
              { label: text(c('المقدم', 'Down payment')), value: currencyFormat(String(downPaymentAmount), head.currency, language), tone: 'bronze' },
              {
                label: text(c('المدفوع من الأقساط', 'Installments paid')),
                value: currencyFormat(String(selectedPropertyFinancials?.installmentsPaidTotal ?? selectedGroup.paidAmount), head.currency, language),
                tone: 'green',
              },
              { label: text(c('المتبقي', 'Remaining')), value: currencyFormat(String(remainingTotal), head.currency, language), tone: 'bronze' },
            ]
          : [
              { label: text(c('إجمالي الجدول', 'Schedule total')), value: currencyFormat(String(selectedGroup.totalAmount), head.currency, language), tone: 'ink' },
              { label: text(c('المدفوع', 'Paid')), value: currencyFormat(String(selectedGroup.paidAmount), head.currency, language), tone: 'green' },
              { label: text(c('المتبقي', 'Remaining')), value: currencyFormat(String(remainingTotal), head.currency, language), tone: 'bronze' },
              { label: text(c('عدد الأقساط', 'Installments')), value: String(sortedRows.length), tone: 'ink' },
            ];

      const tableRows: StyledPdfTableRow[] = [];
      if (head.scheduleType === 'property') {
        tableRows.push({ kind: 'section', cells: [text(c('ملخص تفاصيل العقار', 'Property summary'))] });
        tableRows.push({
          cells: [text(c('قيمة العقار دون الوديعة', 'Property value excluding deposit')), '—', currencyFormat(String(propertyValue), head.currency, language), '—'],
        });
        if (adminFeesAmount > 0) {
          tableRows.push({
            cells: [
              text(c('المصاريف الإدارية', 'Admin fees')),
              head.adminFeesDate || linkedProperty?.adminFeesDate || '—',
              currencyFormat(String(adminFeesAmount), head.currency, language),
              text(c(adminFeesIsPaid ? 'مدفوع' : 'قادم', adminFeesIsPaid ? 'Paid' : 'Upcoming')),
            ],
          });
        }
        if (insuranceFeeAmount > 0) {
          tableRows.push({
            cells: [
              text(c('رسوم التأمين', 'Insurance fee')),
              head.insuranceDate || linkedProperty?.insuranceDate || '—',
              currencyFormat(String(insuranceFeeAmount), head.currency, language),
              text(c(insuranceIsPaid ? 'مدفوع' : 'قادم', insuranceIsPaid ? 'Paid' : 'Upcoming')),
            ],
          });
        }
        if (maintenanceDepositAmount > 0) {
          tableRows.push({
            cells: [
              text(c('وديعة الصيانة', 'Maintenance deposit')),
              head.maintenanceDate || '—',
              currencyFormat(String(maintenanceDepositAmount), head.currency, language),
              text(c(maintenanceIsPaid ? 'مدفوع' : 'قادم', maintenanceIsPaid ? 'Paid' : 'Upcoming')),
            ],
          });
        }
        if (downPaymentAmount > 0) {
          tableRows.push({
            cells: [
              text(c('المقدم', 'Down payment')),
              head.downPaymentDate || linkedProperty?.downPaymentDate || '—',
              currencyFormat(String(downPaymentAmount), head.currency, language),
              text(c(downPaymentIsPaid ? 'مدفوع' : 'قادم', downPaymentIsPaid ? 'Paid' : 'Upcoming')),
            ],
          });
        }
      }

      tableRows.push({ kind: 'section', cells: [text(c('جدول الأقساط والاستحقاقات', 'Installment schedule'))] });
      sortedRows.forEach((row, index) => {
        tableRows.push({
          cells: [
            text(c('القسط رقم ', 'Installment #')) + (index + 1) + ' · ' + row.title,
            row.date || '—',
            currencyFormat(row.amount, row.currency, language),
            text(
              c(
                row.status === 'paid' ? 'مدفوع' : row.status === 'overdue' ? 'متأخر' : 'قادم',
                row.status === 'paid' ? 'Paid' : row.status === 'overdue' ? 'Overdue' : 'Upcoming'
              )
            ),
          ],
        });
      });

      const actualRows: StyledPdfTableRow[] = [
        ...actualPayments.map(item => ({
          cells: [
            item.title,
            item.date || '—',
            currencyFormat(item.amount, item.currency, language),
            [item.accountName || item.paymentMethod || '—', text(c('مدفوع', 'Paid'))].join(' · '),
          ],
        })),
        ...sortedRows.flatMap(row =>
          row.tranches?.length
            ? row.tranches
                .filter(tranche => tranche.status === 'collected' && !actualPayments.some(item => item.sourceInstallmentTrancheId === tranche.id))
                .map(tranche => ({
                  cells: [
                    row.title + ' · ' + text(c('دفعة تحصيل', 'Collection tranche')),
                    tranche.actualDate || tranche.date || '—',
                    currencyFormat(tranche.amount, row.currency, language),
                    text(c('تم التحصيل', 'Collected')),
                  ],
                }))
            : []
        ),
      ];
      if (actualRows.length) {
        tableRows.push({ kind: 'section', cells: [text(c('سجل الدفعات الفعلية', 'Actual payment ledger'))] });
        tableRows.push(...actualRows);
      }

      tableRows.push({
        kind: 'total',
        cells: [
          text(c('الإجمالي', 'Total')),
          `${sortedRows.length} ${text(c('قسط', 'rows'))}`,
          currencyFormat(String(selectedGroup.totalAmount), head.currency, language),
          `${text(c('المدفوع: ', 'Paid: '))}${currencyFormat(String(selectedGroup.paidAmount), head.currency, language)}`,
        ],
      });

      await createAndShareTablePdf({
        title: selectedScheduleTitle,
        subtitle: text(c('تقرير العقار والأقساط والدفعات الفعلية', 'Property, installments & actual payments report')) + ' · ' + today(),
        summaryMetrics,
        headers: [
          text(c('البيان', 'Description')),
          text(c('التاريخ', 'Date')),
          text(c('المبلغ', 'Amount')),
          text(c('الحالة / طريقة الدفع', 'Status / payment method')),
        ],
        rows: tableRows,
        statusColIndex: 3,
        filename: 'aamaly-schedule-' + today() + '.pdf',
        shareTitle: 'Aamaly installment schedule PDF',
        rtl,
      });
    } catch {
      setNotice(text(c('تعذر إنشاء ملف PDF للجدول. حاول مرة أخرى.', 'Could not create the schedule PDF. Please try again.')));
    }
  };

  const exportScheduleExcel = async () => {
    if (!selectedGroup) return;
    try {
      const head = selectedGroup.head;
      const sortedRows = selectedGroup.rows.slice().sort((a, b) => a.date.localeCompare(b.date));
      const sheets: StyledExcelSheetSpec[] = [
        {
          name: rtl ? 'الملخص' : 'Summary',
          title: selectedScheduleTitle,
          subtitle: text(c('ملخص الجدول المالي', 'Schedule summary')) + ' · ' + today(),
          headers: [text(c('البند', 'Item')), text(c('القيمة', 'Value'))],
          rows: [
            [text(c('اسم العقار / الجدول', 'Property / schedule name')), selectedScheduleTitle],
            [
              text(c('نوع الجدول', 'Schedule type')),
              text(
                c(
                  head.scheduleType === 'property' ? 'عقار' : head.scheduleType === 'association' ? 'جمعية' : 'أقساط أخرى',
                  head.scheduleType === 'property' ? 'Property' : head.scheduleType === 'association' ? 'Association' : 'Other installments'
                )
              ),
            ],
            [text(c('العملة', 'Currency')), head.currency],
            [text(c('إجمالي قيمة الأقساط', 'Installment total')), selectedGroup.totalAmount],
            [text(c('إجمالي المدفوع', 'Paid total')), selectedGroup.paidAmount],
            [text(c('المتبقي', 'Remaining')), Math.max(0, selectedGroup.totalAmount - selectedGroup.paidAmount)],
            [text(c('المقدم', 'Down payment')), downPaymentAmount],
            [text(c('وديعة الصيانة', 'Maintenance deposit')), maintenanceDepositAmount],
            [text(c('المساحة م²', 'Area m²')), parseFlexibleNumber(head.area || linkedProperty?.area || 0)],
            [text(c('سعر المتر', 'Price per m²')), parseFlexibleNumber(head.pricePerMeter || linkedProperty?.pricePerMeter || 0)],
          ],
          colWidths: [30, 26],
        },
        {
          name: rtl ? 'جدول الأقساط' : 'Installments',
          title: selectedScheduleTitle + ' — ' + text(c('جدول الأقساط', 'Installment schedule')),
          subtitle: `${head.currency} · ${today()}`,
          headers: [
            text(c('م', 'No.')),
            text(c('اسم الدفعة', 'Payment name')),
            text(c('تاريخ الاستحقاق', 'Due date')),
            text(c('المبلغ', 'Amount')),
            text(c('العملة', 'Currency')),
            text(c('الحالة', 'Status')),
            text(c('تاريخ الدفع الفعلي', 'Actual payment date')),
            text(c('طريقة الدفع', 'Payment method')),
          ],
          rows: sortedRows.map((row, index) => [
            index + 1,
            row.title,
            row.date,
            parseFlexibleNumber(row.amount),
            row.currency,
            text(
              c(
                row.status === 'paid' ? 'مدفوع' : row.status === 'overdue' ? 'متأخر' : 'قادم',
                row.status === 'paid' ? 'Paid' : row.status === 'overdue' ? 'Overdue' : 'Upcoming'
              )
            ),
            row.paidDate || '',
            row.paymentMethod || '',
          ]),
          totalsRow: [
            '',
            text(c('الإجمالي', 'Total')),
            '',
            selectedGroup.totalAmount,
            head.currency,
            `${text(c('المدفوع: ', 'Paid: '))}${selectedGroup.paidAmount.toFixed(head.currency === 'KWD' ? 3 : 2)}`,
            '',
            '',
          ],
          colWidths: [8, 34, 16, 18, 10, 16, 18, 22],
          statusColIndex: 5,
        },
      ];

      const trancheRows = sortedRows
        .filter(row => row.tranches?.length)
        .flatMap(row =>
          (row.tranches ?? []).map((tranche, index) => [
            row.title,
            index + 1,
            tranche.date,
            parseFlexibleNumber(tranche.amount),
            row.currency,
            text(c(tranche.status === 'collected' ? 'تم التحصيل' : 'متوقع', tranche.status === 'collected' ? 'Collected' : 'Expected')),
            tranche.actualDate || '',
          ])
        );
      if (trancheRows.length) {
        sheets.push({
          name: rtl ? 'دفعات التحصيل' : 'Tranches',
          title: selectedScheduleTitle + ' — ' + text(c('دفعات التحصيل', 'Collection tranches')),
          subtitle: `${head.currency} · ${today()}`,
          headers: [
            text(c('الشهر / البند', 'Item')),
            text(c('رقم الدفعة', 'Tranche #')),
            text(c('التاريخ', 'Date')),
            text(c('المبلغ', 'Amount')),
            text(c('العملة', 'Currency')),
            text(c('الحالة', 'Status')),
            text(c('تاريخ التحصيل', 'Collection date')),
          ],
          rows: trancheRows,
          colWidths: [34, 14, 16, 18, 10, 16, 18],
          statusColIndex: 5,
        });
      }

      const scheduleRowIds = new Set(sortedRows.map(row => row.id));
      const actualLedgerRows = (all.money ?? []).filter(
        item =>
          !item.isDemo &&
          ((item.sourceInstallmentId && scheduleRowIds.has(item.sourceInstallmentId)) ||
            (item.sourceDownPaymentId && scheduleRowIds.has(item.sourceDownPaymentId)) ||
            item.sourcePropertyChargeId === selectedGroup.id)
      );
      const ledgerFallbackRows = sortedRows.flatMap(row => {
        if (row.tranches?.length)
          return row.tranches
            .filter(tranche => tranche.status === 'collected' && !actualLedgerRows.some(item => item.sourceInstallmentTrancheId === tranche.id))
            .map(
              tranche =>
                [
                  tranche.actualDate || row.paidDate || tranche.date,
                  row.title + ' · ' + tranche.id.slice(-1),
                  parseFlexibleNumber(tranche.amount),
                  row.currency,
                  text(c('تحصيل فعلي', 'Actual collection')),
                  row.paymentMethod || '',
                  row.title,
                ] as (string | number)[]
            );
        return [];
      });
      const downPaymentFallbackRows =
        (head.downPaymentStatus === 'paid' || linkedProperty?.downPaymentStatus === 'paid') &&
        downPaymentAmount > 0 &&
        !actualLedgerRows.some(item => item.sourceDownPaymentId || item.sourcePropertyChargeType === 'downPayment')
          ? [
              [
                head.downPaymentDate || linkedProperty?.downPaymentDate || '',
                text(c('مقدم العقار', 'Property down payment')),
                downPaymentAmount,
                head.currency,
                text(c('سداد فعلي', 'Actual payment')),
                head.downPaymentPaymentMethod || linkedProperty?.downPaymentPaymentMethod || '',
                selectedScheduleTitle,
              ] as (string | number)[],
            ]
          : [];
      const ledgerDataRows: (string | number)[][] = [
        ...actualLedgerRows.map(item => [
          item.date || '',
          item.title,
          parseFlexibleNumber(item.amount),
          item.currency,
          text(c(item.kind === 'income' ? 'تحصيل' : 'سداد', item.kind === 'income' ? 'Collection' : 'Payment')),
          item.paymentMethod || item.accountName || '',
          item.related || '',
        ]),
        ...downPaymentFallbackRows,
        ...ledgerFallbackRows,
      ];
      sheets.push({
        name: rtl ? 'الدفعات الفعلية' : 'Actual Payments',
        title: selectedScheduleTitle + ' — ' + text(c('سجل الدفعات الفعلية', 'Actual payments ledger')),
        subtitle: today(),
        headers: [
          text(c('التاريخ الفعلي', 'Actual date')),
          text(c('البيان', 'Description')),
          text(c('المبلغ', 'Amount')),
          text(c('العملة', 'Currency')),
          text(c('نوع الحركة', 'Transaction type')),
          text(c('طريقة الدفع / الحساب', 'Payment method / account')),
          text(c('مرجع القسط', 'Installment reference')),
        ],
        rows: ledgerDataRows,
        colWidths: [16, 36, 18, 10, 18, 26, 32],
      });

      await shareStyledExcel(
        sheets,
        'aamaly-' + (head.scheduleType === 'property' ? 'property-' : 'schedule-') + today() + '.xlsx',
        'Aamaly installment schedule',
        rtl
      );
    } catch {
      setNotice(text(c('تعذر إنشاء ملف Excel للجدول. حاول مرة أخرى.', 'Could not create the schedule Excel file. Please try again.')));
    }
  };

  const openEditSchedule = (group: { id: string; rows: RecordItem[]; head: RecordItem }) => {
    const head = group.head;
    const prop = head.assetId ? (all.wealth ?? []).find(asset => asset.id === head.assetId) : undefined;
    const displayTitle = head.scheduleType === 'property' ? prop?.title || head.related || head.title : head.title;
    const existingMaintRow = group.rows.find(row => row.rowType === 'maintenance');
    const initialArea = head.area || prop?.area || '';
    const initialPricePerMeter = head.pricePerMeter || prop?.pricePerMeter || '';
    setEditingSchedule({
      id: group.id,
      title: displayTitle,
      scheduleType: head.scheduleType || 'other',
      currency: head.currency || 'EGP',
      accountId: head.accountId || '',
      area: initialArea,
      pricePerMeter: initialPricePerMeter,
      initialArea,
      initialPricePerMeter,
      downPayment: head.downPayment || prop?.downPayment || '',
      downPaymentDate: head.downPaymentDate || prop?.downPaymentDate || '',
      downPaymentStatus: (head.downPaymentStatus || prop?.downPaymentStatus) === 'paid' ? 'paid' : 'upcoming',
      downPaymentPaymentMethod: head.downPaymentPaymentMethod || prop?.downPaymentPaymentMethod || '',
      downPaymentNotes: head.downPaymentNotes || prop?.downPaymentNotes || '',
      adminFees: head.adminFees || prop?.adminFees || '',
      adminFeesDate: head.adminFeesDate || prop?.adminFeesDate || '',
      adminFeesStatus: (head.adminFeesStatus || prop?.adminFeesStatus) === 'upcoming' ? 'upcoming' : 'paid',
      insuranceFee: head.insuranceFee || prop?.insuranceFee || '',
      insuranceDate: head.insuranceDate || prop?.insuranceDate || '',
      insuranceStatus: (head.insuranceStatus || prop?.insuranceStatus) === 'paid' ? 'paid' : 'upcoming',
      maintenanceDeposit: existingMaintRow
        ? String(parseFlexibleNumber(existingMaintRow.amount || 0))
        : head.maintenanceDeposit || prop?.maintenanceDeposit || '',
      maintenanceDate: existingMaintRow ? existingMaintRow.paidDate || existingMaintRow.date || '' : head.maintenanceDate || prop?.maintenanceDate || '',
      maintenanceDepositStatus: existingMaintRow
        ? existingMaintRow.status === 'paid'
          ? 'paid'
          : 'upcoming'
        : (head.maintenanceDepositStatus || prop?.maintenanceDepositStatus) === 'paid'
          ? 'paid'
          : 'upcoming',
      unpaidAmountOverride: '',
      downPaymentSourceRowId: '',
      maintenanceSourceRowId: existingMaintRow?.id || '',
    });
  };

  const saveScheduleEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editingSchedule || !editingSchedule.title.trim()) return;
    const cleanTitle = editingSchedule.title.trim();
    const overrideAmt = editingSchedule.unpaidAmountOverride.trim() ? parseFlexibleNumber(editingSchedule.unpaidAmountOverride) : null;
    if (overrideAmt !== null && (!Number.isFinite(overrideAmt) || overrideAmt <= 0)) {
      setNotice(text(c('أدخل قيمة صحيحة أكبر من الصفر لتحديث الأقساط غير المدفوعة.', 'Enter a valid positive amount for unpaid installments.')));
      return;
    }
    const linkedAcc = (all.money ?? []).find(row => row.id === editingSchedule.accountId && (row.kind === 'bank' || row.kind === 'cash'));
    if (editingSchedule.accountId && (!linkedAcc || !isCompatibleInstallmentAccount(linkedAcc.currency, editingSchedule.currency))) {
      setNotice(
        text(
          c(
            'اختر حساباً بنكياً أو نقدياً متوافقاً مع عملة الجدول (يُسمح بالحسابات المصرية والكويتية لجدول EGP/KWD).',
            'Choose a compatible bank or cash account (EGP and KWD accounts are interchangeable).'
          )
        )
      );
      return;
    }
    const currentScheduleRows = (all.installments ?? []).filter(row => (row.scheduleId ?? row.id) === editingSchedule.id);
    if (!currentScheduleRows.length) {
      setNotice(text(c('لم يعد جدول الأقساط موجوداً. أعد فتح الجدول قبل حفظ التعديلات.', 'This installment schedule no longer exists. Reopen the schedule before saving changes.')));
      return;
    }
    if (
      editingSchedule.scheduleType === 'property' &&
      editingSchedule.downPaymentSourceRowId &&
      editingSchedule.maintenanceSourceRowId &&
      editingSchedule.downPaymentSourceRowId === editingSchedule.maintenanceSourceRowId
    ) {
      setNotice(
        text(
          c(
            'لا يمكن اختيار نفس القسط كمقدم ووديعة صيانة في نفس الوقت.',
            'The same installment row cannot be assigned as both down payment and maintenance deposit.'
          )
        )
      );
      return;
    }
    const remainingAfterDp =
      editingSchedule.scheduleType === 'property' && editingSchedule.downPaymentSourceRowId
        ? currentScheduleRows.filter(row => row.id !== editingSchedule.downPaymentSourceRowId)
        : currentScheduleRows;
    if (!remainingAfterDp.length) {
      setNotice(
        text(
          c(
            'يجب أن يبقى قسط واحد على الأقل في الجدول عند نقل صف إلى المقدم.',
            'At least one installment row must remain in the schedule when moving a row to down payment.'
          )
        )
      );
      return;
    }
    const currentScheduleCurrency = currentScheduleRows[0]?.currency || editingSchedule.currency;
    const hasPostedSchedulePayments = currentScheduleRows.some(
      row => row.status === 'paid' || Boolean(row.payments?.length) || Boolean(row.tranches?.some(tranche => tranche.status === 'collected'))
    );
    const hasPaidPropertyChargeMetadata = currentScheduleRows.some(
      row =>
        (parseFlexibleNumber(row.downPayment || 0) > 0 && row.downPaymentStatus === 'paid') ||
        (parseFlexibleNumber(row.adminFees || 0) > 0 && (row.adminFeesStatus === 'paid' || !row.adminFeesStatus)) ||
        (parseFlexibleNumber(row.insuranceFee || 0) > 0 && row.insuranceStatus === 'paid') ||
        (parseFlexibleNumber(row.maintenanceDeposit || 0) > 0 && row.maintenanceDepositStatus === 'paid')
    );
    const hasPostedPropertyLedger = (all.money ?? []).some(
      row =>
        row.sourcePropertyChargeId === editingSchedule.id ||
        Boolean(row.sourceInstallmentId && currentScheduleRows.some(item => item.id === row.sourceInstallmentId)) ||
        Boolean(row.sourceDownPaymentId && currentScheduleRows.some(item => item.id === row.sourceDownPaymentId))
    );
    if (
      editingSchedule.currency !== currentScheduleCurrency &&
      (hasPostedSchedulePayments || hasPaidPropertyChargeMetadata || hasPostedPropertyLedger)
    ) {
      setNotice(
        text(
          c(
            'لا يمكن تغيير عملة جدول له دفعات أو رسوم مسجلة؛ احتفظ بالعملة الأصلية وأنشئ جدولاً جديداً إذا لزم الأمر.',
            'The currency cannot be changed after payments or property charges have been recorded. Keep the original currency or create a new schedule.'
          )
        )
      );
      return;
    }
    const wasPropertySchedule = currentScheduleRows.some(row => row.scheduleType === 'property');
    const hasPropertyData =
      currentScheduleRows.some(row =>
        Boolean(row.assetId || row.area || row.pricePerMeter || row.downPayment || row.adminFees || row.insuranceFee || row.maintenanceDeposit)
      ) || hasPostedPropertyLedger;
    if (wasPropertySchedule && editingSchedule.scheduleType !== 'property' && hasPropertyData) {
      setNotice(
        text(
          c(
            'لا يمكن تحويل جدول عقاري مرتبط بأصل أو رسوم أو دفعات إلى نوع آخر؛ حتى لا تنفصل الحركات المالية عن العقار.',
            'A property schedule linked to an asset, charges, or payments cannot be converted to another type because that would detach its financial history.'
          )
        )
      );
      return;
    }
    const fallbackChargeDate = currentScheduleRows[0]?.date || today();
    const resolvedDownPaymentDate = editingSchedule.downPaymentDate || (editingSchedule.downPaymentStatus === 'paid' ? fallbackChargeDate : '');
    const resolvedAdminFeesDate =
      editingSchedule.adminFeesDate || (editingSchedule.adminFeesStatus === 'paid' && parseFlexibleNumber(editingSchedule.adminFees || 0) > 0 ? fallbackChargeDate : '');
    const resolvedInsuranceDate =
      editingSchedule.insuranceDate || (editingSchedule.insuranceStatus === 'paid' && parseFlexibleNumber(editingSchedule.insuranceFee || 0) > 0 ? fallbackChargeDate : '');
    const resolvedMaintDate =
      editingSchedule.maintenanceDate ||
      (editingSchedule.maintenanceDepositStatus === 'paid' && parseFlexibleNumber(editingSchedule.maintenanceDeposit || 0) > 0 ? fallbackChargeDate : '');
    const existingPropertyChargeTypes = new Set(
      (all.money ?? []).filter(row => row.sourcePropertyChargeId === editingSchedule.id).map(row => row.sourcePropertyChargeType)
    );
    const propertyCharges = [
      { type: 'downPayment' as const, amount: editingSchedule.downPayment, date: resolvedDownPaymentDate, status: editingSchedule.downPaymentStatus, label: 'مقدم العقار', category: 'مقدم عقار' },
      { type: 'adminFees' as const, amount: editingSchedule.adminFees, date: resolvedAdminFeesDate, status: editingSchedule.adminFeesStatus, label: 'المصاريف الإدارية', category: 'مصاريف إدارية للعقار' },
      { type: 'insurance' as const, amount: editingSchedule.insuranceFee, date: resolvedInsuranceDate, status: editingSchedule.insuranceStatus, label: 'تأمين العقار', category: 'تأمين عقار' },
      { type: 'maintenanceDeposit' as const, amount: editingSchedule.maintenanceDeposit, date: resolvedMaintDate, status: editingSchedule.maintenanceDepositStatus, label: 'وديعة الصيانة', category: 'وديعة صيانة' },
    ];
    const invalidPropertyChargeAmount =
      editingSchedule.scheduleType === 'property' && propertyCharges.some(charge => parseFlexibleNumber(charge.amount || 0) < 0);
    if (invalidPropertyChargeAmount) {
      setNotice(text(c('لا يمكن أن تكون قيمة أي رسم عقاري سالبة.', 'Property charge amounts cannot be negative.')));
      return;
    }
    const paidPropertyCharges =
      editingSchedule.scheduleType === 'property'
        ? propertyCharges.filter(charge => charge.status === 'paid' && parseFlexibleNumber(charge.amount || 0) > 0)
        : [];
    const newPaidPropertyCharges = paidPropertyCharges.filter(charge => !existingPropertyChargeTypes.has(charge.type));
    if (newPaidPropertyCharges.length && editingSchedule.accountId && (!linkedAcc || !isCompatibleInstallmentAccount(linkedAcc.currency, editingSchedule.currency))) {
      setNotice(
        text(
          c(
            'اختر حساباً بنكياً أو نقدياً متوافقاً قبل تسجيل أي رسم جديد كمدفوع.',
            'Choose a compatible bank or cash account before posting a newly paid property charge.'
          )
        )
      );
      return;
    }
    setAll(prev => {
      const targetRows = (prev.installments ?? []).filter(row => (row.scheduleId ?? row.id) === editingSchedule.id);
      const assetId = targetRows[0]?.assetId;
      const existingAsset = assetId ? (prev.wealth ?? []).find(asset => asset.id === assetId) : undefined;
      const prevMaintIds = new Set(targetRows.filter(row => row.rowType === 'maintenance').map(row => row.id));
      const dpRowId = editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentSourceRowId : '';
      const maintRowId = editingSchedule.scheduleType === 'property' ? editingSchedule.maintenanceSourceRowId : '';
      const maintRowChanged =
        (maintRowId && !prevMaintIds.has(maintRowId)) ||
        (!maintRowId && prevMaintIds.size > 0) ||
        (maintRowId && prevMaintIds.size > 0 && !prevMaintIds.has(maintRowId));

      const filteredRows = (prev.installments ?? []).filter(row => {
        if ((row.scheduleId ?? row.id) !== editingSchedule.id) return true;
        return !dpRowId || row.id !== dpRowId;
      });

      const scheduleAfterFilter = filteredRows.filter(row => (row.scheduleId ?? row.id) === editingSchedule.id);
      const regularRowsAfter = scheduleAfterFilter.filter(row => {
        if (editingSchedule.scheduleType !== 'property') return true;
        if (maintRowId) return row.id !== maintRowId;
        return true;
      });
      const regularSumAfter = sumMoneyValues(
        regularRowsAfter.map(row => {
          const isUnpaidRegular = row.status !== 'paid' && row.rowType !== 'maintenance' && !row.tranches?.length;
          return overrideAmt !== null && isUnpaidRegular ? overrideAmt : parseFlexibleNumber(row.amount || 0);
        })
      );
      const downPaymentNum = editingSchedule.scheduleType === 'property' ? parseFlexibleNumber(editingSchedule.downPayment || 0) : 0;
      const derivedUnitValue = sumMoneyValues([regularSumAfter, downPaymentNum]);
      const areaNum = parseFlexibleNumber(editingSchedule.area || 0);
      const explicitPpmNum = parseFlexibleNumber(editingSchedule.pricePerMeter || 0);
      const ppmManuallyChanged =
        editingSchedule.pricePerMeter.trim() !== editingSchedule.initialPricePerMeter.trim() && explicitPpmNum > 0;
      const areaManuallyChanged =
        editingSchedule.area.trim() !== editingSchedule.initialArea.trim() &&
        areaNum > 0 &&
        explicitPpmNum > 0 &&
        editingSchedule.initialPricePerMeter.trim() !== '';

      const existingAssetAmount = parseFlexibleNumber(existingAsset?.amount || 0);
      let nextAssetAmount = existingAssetAmount > 0 ? existingAssetAmount : derivedUnitValue;
      if (editingSchedule.scheduleType === 'property') {
        if (ppmManuallyChanged || areaManuallyChanged) {
          if (areaNum > 0 && explicitPpmNum > 0) {
            nextAssetAmount = Math.round(areaNum * explicitPpmNum * 1000) / 1000;
          }
        } else if (maintRowChanged || Boolean(dpRowId) || overrideAmt !== null || existingAssetAmount <= 0) {
          if (derivedUnitValue > 0) nextAssetAmount = derivedUnitValue;
        }
      }
      const resolvedPricePerMeter =
        editingSchedule.scheduleType === 'property'
          ? ppmManuallyChanged && explicitPpmNum > 0
            ? editingSchedule.pricePerMeter.trim()
            : areaNum > 0 && nextAssetAmount > 0
              ? String(Number((nextAssetAmount / areaNum).toFixed(6)))
              : editingSchedule.pricePerMeter.trim()
          : '';

      const nextInstallments = filteredRows.map(row => {
        if ((row.scheduleId ?? row.id) !== editingSchedule.id) return row;
        const isPickedMaint = editingSchedule.scheduleType === 'property' && Boolean(maintRowId) && row.id === maintRowId;
        const nextRowType: RecordItem['rowType'] =
          editingSchedule.scheduleType === 'property'
            ? isPickedMaint
              ? 'maintenance'
              : row.rowType === 'maintenance'
                ? 'regular'
                : row.rowType
            : row.rowType;
        const isUnpaidRegular = row.status !== 'paid' && nextRowType !== 'maintenance' && !row.tranches?.length;
        const parsedMaintAmt = parseFlexibleNumber(editingSchedule.maintenanceDeposit || 0);
        const nextAmount =
          isPickedMaint && parsedMaintAmt > 0
            ? parsedMaintAmt.toFixed(3)
            : overrideAmt !== null && isUnpaidRegular
              ? overrideAmt.toFixed(3)
              : row.amount;
        const hasOwnerPayment = row.payments?.some(payment => (payment.payer ?? 'owner') === 'owner') ?? false;
        const hasHistoricalOwnerPayment = row.status === 'paid' || hasOwnerPayment;
        const nextStatus = isPickedMaint
          ? editingSchedule.maintenanceDepositStatus === 'paid'
            ? 'paid'
            : row.status === 'overdue' && (!resolvedMaintDate || resolvedMaintDate < today())
              ? 'overdue'
              : 'upcoming'
          : row.status;
        const nextPaidDate = isPickedMaint
          ? editingSchedule.maintenanceDepositStatus === 'paid'
            ? resolvedMaintDate || row.paidDate || row.date
            : ''
          : row.paidDate;
        const nextDate = isPickedMaint && resolvedMaintDate ? resolvedMaintDate : row.date;
        return {
          ...row,
          related: editingSchedule.scheduleType === 'property' ? cleanTitle : row.related,
          title: row.scheduleType === 'property' ? row.title : cleanTitle,
          scheduleType: editingSchedule.scheduleType,
          rowType: nextRowType,
          currency: editingSchedule.scheduleType === 'association' ? 'EGP' : editingSchedule.currency,
          accountId: hasHistoricalOwnerPayment ? row.accountId : editingSchedule.accountId || undefined,
          accountName: hasHistoricalOwnerPayment ? row.accountName : linkedAcc?.title,
          area: editingSchedule.scheduleType === 'property' ? editingSchedule.area : undefined,
          pricePerMeter: editingSchedule.scheduleType === 'property' ? resolvedPricePerMeter : undefined,
          downPayment: editingSchedule.scheduleType === 'property' ? editingSchedule.downPayment : undefined,
          downPaymentDate: editingSchedule.scheduleType === 'property' ? resolvedDownPaymentDate : undefined,
          downPaymentStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentStatus : undefined,
          downPaymentPaymentMethod: editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentPaymentMethod : undefined,
          downPaymentNotes: editingSchedule.scheduleType === 'property' ? editingSchedule.downPaymentNotes : undefined,
          adminFees: editingSchedule.scheduleType === 'property' ? editingSchedule.adminFees : undefined,
          adminFeesDate: editingSchedule.scheduleType === 'property' ? resolvedAdminFeesDate : undefined,
          adminFeesStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.adminFeesStatus : undefined,
          insuranceFee: editingSchedule.scheduleType === 'property' ? editingSchedule.insuranceFee : undefined,
          insuranceDate: editingSchedule.scheduleType === 'property' ? resolvedInsuranceDate : undefined,
          insuranceStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.insuranceStatus : undefined,
          maintenanceDeposit: editingSchedule.scheduleType === 'property' ? editingSchedule.maintenanceDeposit : undefined,
          maintenanceDate: editingSchedule.scheduleType === 'property' ? resolvedMaintDate : undefined,
          maintenanceDepositStatus: editingSchedule.scheduleType === 'property' ? editingSchedule.maintenanceDepositStatus : undefined,
          date: nextDate,
          status: nextStatus,
          paidDate: nextPaidDate,
          updatedAt: new Date().toISOString(),
          amount: nextAmount,
        };
      });
      const nextWealth =
        assetId && editingSchedule.scheduleType === 'property'
          ? (prev.wealth ?? []).map(asset => {
              if (asset.id !== assetId) return asset;
              return {
                ...asset,
                title: cleanTitle,
                currency: editingSchedule.currency,
                area: editingSchedule.area,
                pricePerMeter: resolvedPricePerMeter,
                amount: nextAssetAmount > 0 ? String(Math.round(nextAssetAmount * 1000) / 1000) : asset.amount,
                downPayment: editingSchedule.downPayment,
                downPaymentDate: resolvedDownPaymentDate,
                downPaymentStatus: editingSchedule.downPaymentStatus,
                downPaymentPaymentMethod: editingSchedule.downPaymentPaymentMethod,
                downPaymentNotes: editingSchedule.downPaymentNotes,
                adminFees: editingSchedule.adminFees,
                adminFeesDate: resolvedAdminFeesDate,
                adminFeesStatus: editingSchedule.adminFeesStatus,
                insuranceFee: editingSchedule.insuranceFee,
                insuranceDate: resolvedInsuranceDate,
                insuranceStatus: editingSchedule.insuranceStatus,
                maintenanceDeposit: editingSchedule.maintenanceDeposit,
                maintenanceDate: resolvedMaintDate,
                maintenanceDepositStatus: editingSchedule.maintenanceDepositStatus,
                updatedAt: new Date().toISOString(),
              };
            })
          : prev.wealth;
      const existingPropertyLedger = new Map(
        (prev.money ?? [])
          .filter(row => row.sourcePropertyChargeId === editingSchedule.id && row.sourcePropertyChargeType)
          .map(row => [row.sourcePropertyChargeType, row] as const)
      );
      const propertyLedgerRows: RecordItem[] = paidPropertyCharges
        .filter(charge => existingPropertyLedger.has(charge.type) || Boolean(linkedAcc))
        .flatMap(charge => {
          const existing = existingPropertyLedger.get(charge.type);
          const existingAccount = existing?.accountId ? (prev.money ?? []).find(row => row.id === existing.accountId) : undefined;
          const targetCurrency = existing?.currency || linkedAcc?.currency || editingSchedule.currency;
          const rawChargeAmt = parseFlexibleNumber(charge.amount || 0);
          const isCrossCur = targetCurrency !== editingSchedule.currency;
          const converted = isCrossCur
            ? convertInstallmentAmountForAccount(rawChargeAmt, editingSchedule.currency, targetCurrency, egpToKwd)
            : rawChargeAmt;
          const postedAmt = converted !== null ? converted.toFixed(3) : existing?.amount || '';
          if (!postedAmt) return [];
          return [
            {
              id: existing?.id || 'property-charge-ledger-' + charge.type + '-' + editingSchedule.id,
              sourcePropertyChargeId: editingSchedule.id,
              sourcePropertyChargeType: charge.type,
              title: cleanTitle + ' · ' + charge.label,
              amount: postedAmt,
              currency: targetCurrency,
              ...(isCrossCur ? { originalAmount: rawChargeAmt.toFixed(3), originalCurrency: editingSchedule.currency } : {}),
              date: charge.date || today(),
              status: 'completed',
              details: isCrossCur
                ? `Cross-currency property charge (${rawChargeAmt.toFixed(3)} ${editingSchedule.currency})`
                : 'Property charge payment posted from the selected funding account',
              related: cleanTitle,
              kind: 'expense',
              category: charge.category,
              accountId: existing?.accountId || linkedAcc?.id,
              accountName: existing?.accountName || existingAccount?.title || linkedAcc?.title || '',
              paymentMethod: existing?.paymentMethod || existingAccount?.title || existing?.accountName || linkedAcc?.title || '',
              updatedAt: new Date().toISOString(),
            },
          ];
        });
      const nextMoney = [
        ...(prev.money ?? []).filter(row => row.sourcePropertyChargeId !== editingSchedule.id && (!dpRowId || row.sourceInstallmentId !== dpRowId)),
        ...propertyLedgerRows,
      ];
      return { ...prev, installments: nextInstallments, money: nextMoney, ...(nextWealth ? { wealth: nextWealth } : {}) };
    });
    setEditingSchedule(null);
    setNotice(text(c('تم حفظ تعديلات جدول الأقساط بنجاح.', 'Installment schedule changes saved.')));
  };

  const addInstallmentToSchedule = (group: { id: string; rows: RecordItem[]; head: RecordItem }) => {
    const head = group.head;
    const sorted = group.rows.slice().sort((a, b) => a.date.localeCompare(b.date));
    const lastRow = sorted[sorted.length - 1] ?? head;
    const baseDate = new Date((lastRow.date || today()) + 'T12:00:00');
    const stepMonths = head.scheduleFrequency === 'quarterly' ? 3 : head.scheduleFrequency === 'yearly' ? 12 : 1;
    baseDate.setMonth(baseDate.getMonth() + stepMonths);
    const nextDate = [baseDate.getFullYear(), String(baseDate.getMonth() + 1).padStart(2, '0'), String(baseDate.getDate()).padStart(2, '0')].join('-');
    const newRow: RecordItem = {
      ...head,
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()),
      title: text(c('قسط جديد · ', 'New installment · ')) + (group.rows.length + 1),
      amount: lastRow.amount || '0',
      date: nextDate,
      status: 'upcoming',
      paidDate: '',
      paymentMethod: '',
      rowType: 'regular',
      tranches: undefined,
    };
    setAll(prev => ({ ...prev, installments: [...(prev.installments ?? []), newRow] }));
    if (section === 'installments') openEdit(newRow);
    else setEditingLinkedInstallment(newRow);
  };

  const saveLinkedInstallment = (event: FormEvent) => {
    event.preventDefault();
    if (!editingLinkedInstallment || !editingLinkedInstallment.title.trim()) return;
    const target = editingLinkedInstallment;
    const original = (all.installments ?? []).find(row => row.id === target.id);
    if (original?.tranches?.length && target.amount !== original.amount) {
      setNotice(
        text(
          c(
            'هذا القسط مقسّم إلى دفعات جزئية. عدّل مبالغ الدفعات من تفاصيلها حتى يظل مجموعها مطابقاً.',
            'This installment is split into collection tranches. Change tranche amounts in their breakdown so the total remains consistent.'
          )
        )
      );
      return;
    }
    const normalized: RecordItem =
      target.status !== 'paid' && target.status === 'overdue' && Boolean(target.date) && target.date >= today()
        ? { ...target, status: 'upcoming' }
        : target;
    setAll(prev => ({
      ...prev,
      installments: (prev.installments ?? []).map(row =>
        row.id === normalized.id ? { ...normalized, title: normalized.title.trim(), updatedAt: new Date().toISOString() } : row
      ),
      money: (prev.money ?? []).map(row =>
        row.sourceInstallmentId === normalized.id && !row.sourceInstallmentTrancheId && !row.sourceInstallmentPaymentId
          ? { ...row, amount: normalized.amount, currency: normalized.currency }
          : row
      ),
    }));
    setEditingLinkedInstallment(null);
    setNotice(text(c('تم حفظ تعديلات القسط بنجاح.', 'Installment changes saved.')));
  };

  const togglePaid = (rowId: string) => {
    const current = (all.installments ?? []).find(row => row.id === rowId);
    if (!current) return;
    const { share } = resolveInstallmentOwnerShare(
      current as unknown as FinanceRecord,
      (all.wealth ?? []) as unknown as FinanceRecord[]
    );
    const { ownerRemaining, isOwnerPaid } = computeInstallmentOwnerAmounts(current as unknown as FinanceRecord, share);
    if (!isOwnerPaid) {
      const compatibleAccounts = bankAccountOptions.filter(acc => isCompatibleInstallmentAccount(acc.currency, current.currency));
      const defaultAcc = pickDefaultBankAccount(compatibleAccounts, {
        preferredAccountId: current.accountId,
        preferredCurrency: current.currency,
        preferredCountry: (current.currency || '').toUpperCase() === 'EGP' ? 'EG' : 'KW',
      });
      setInstallmentPaymentTarget(current);
      setInstallmentPaymentAccountId(defaultAcc?.id ?? '');
      setInstallmentPaymentConvertedAmount(
        defaultAcc && defaultAcc.currency !== current.currency
          ? (convertInstallmentAmountForAccount(ownerRemaining, current.currency, defaultAcc.currency, egpToKwd)?.toFixed(3) ?? '')
          : ''
      );
      setInstallmentPaymentDate(today());
      setInstallmentPaymentAmount(String(ownerRemaining));
      setInstallmentPaymentPayer('owner');
      return;
    }
    setAll(prev => {
      const result = reverseInstallmentPayment(prev as unknown as WorkspacePaymentSlice, {
        installmentId: rowId,
        mode: 'owner',
        salaryDay: workspaceSalaryDay,
      });
      if (result.removedMoneyIds.length) recordDeletedIds(result.removedMoneyIds);
      return {
        ...prev,
        installments: result.nextWorkspace.installments as unknown as RecordItem[],
        wealth: result.nextWorkspace.wealth as unknown as RecordItem[],
        money: result.nextWorkspace.money as unknown as RecordItem[],
      };
    });
    setNotice(text(c('تم التراجع عن سداد القسط وتحديث كافة الجداول المرتبطة.', 'Installment payment reversed across all linked tables.')));
  };

  const confirmInstallmentPayment = () => {
    const target = installmentPaymentTarget;
    if (!target) return;
    const current = (all.installments ?? []).find(row => row.id === target.id);
    if (!current) return;
    const { share, asset } = resolveInstallmentOwnerShare(
      current as unknown as FinanceRecord,
      (all.wealth ?? []) as unknown as FinanceRecord[]
    );
    const isShared = Boolean(asset && share < 1);
    const payer = isShared ? installmentPaymentPayer : 'owner';
    const amount = parseFlexibleNumber(installmentPaymentAmount);
    const state = computeInstallmentPaymentState(current as unknown as FinanceRecord, share, today(), workspaceSalaryDay);
    const payerRemaining = payer === 'owner' ? state.ownerRemaining : state.partnerRemaining;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(installmentPaymentDate)) {
      setNotice(text(c('أدخل تاريخ السداد الفعلي.', 'Enter the actual payment date.')));
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > payerRemaining + 0.0005) {
      setNotice(text(c('المبلغ يتجاوز المتبقي من حصة هذا الشريك أو غير صحيح.', 'Amount exceeds this partner’s remaining share or is invalid.')));
      return;
    }
    const account =
      payer === 'owner' && installmentPaymentAccountId
        ? (all.money ?? []).find(
            row => row.id === installmentPaymentAccountId && (row.kind === 'bank' || row.kind === 'cash') && isCompatibleInstallmentAccount(row.currency, current.currency)
          )
        : undefined;
    if (payer === 'owner' && installmentPaymentAccountId && !account) {
      setNotice(
        text(
          c(
            'الحساب المختار غير صالح أو عملته غير متوافقة مع عملة القسط.',
            'The selected account is invalid or incompatible with this installment currency.'
          )
        )
      );
      return;
    }
    const isCrossCurrencyAccount = Boolean(account && account.currency !== current.currency);
    const manualConverted = installmentPaymentConvertedAmount.trim() ? parseFlexibleNumber(installmentPaymentConvertedAmount) : 0;
    const autoConverted =
      isCrossCurrencyAccount && account ? convertInstallmentAmountForAccount(amount, current.currency, account.currency, egpToKwd) : amount;
    const deductedAmount = isCrossCurrencyAccount && account ? (manualConverted > 0 ? manualConverted : autoConverted) : amount;
    if (deductedAmount === null || !Number.isFinite(deductedAmount) || deductedAmount <= 0) {
      setNotice(
        text(
          c(
            'تعذر تحويل المبلغ بين العملتين لعدم توفر سعر صرف صالح. أدخل المبلغ المخصوم يدويًا أو حدّث سعر الصرف أولًا.',
            'Cannot convert between these currencies without a valid exchange rate. Enter the deducted amount manually or refresh the exchange rate first.'
          )
        )
      );
      return;
    }
    const paymentMethod = payer === 'partner' ? asset?.partnerName || 'Partner' : account?.title || current.paymentMethod || '';
    const paymentId = 'payment-' + (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
    const accountOption: BankAccountOption | null = account
      ? { id: account.id, title: account.title, currency: account.currency, kind: account.kind, country: account.country, bankName: account.bankName }
      : null;

    setAll(prev => {
      const result = applyInstallmentPayment(prev as unknown as WorkspacePaymentSlice, {
        installmentId: current.id,
        amount,
        payer,
        date: installmentPaymentDate,
        account: accountOption,
        accountDebitAmount: deductedAmount,
        paymentId,
        salaryDay: workspaceSalaryDay,
        rtl,
        paymentMethod,
      });
      if (result.removedMoneyIds.length) recordDeletedIds(result.removedMoneyIds);
      const nextInstallments = (result.nextWorkspace.installments as unknown as RecordItem[]).map(row => {
        if (row.id !== current.id) return row;
        const updatedState = computeInstallmentPaymentState(row as unknown as FinanceRecord, share, today(), workspaceSalaryDay);
        return {
          ...row,
          accountId: payer === 'owner' && account ? account.id : row.accountId,
          accountName: payer === 'owner' && account ? account.title : row.accountName,
          paymentMethod: payer === 'partner' ? paymentMethod : account?.title || row.paymentMethod,
          tranches: updatedState.isFullyPaid
            ? row.tranches?.map(tranche => ({ ...tranche, status: 'collected' as const, actualDate: installmentPaymentDate }))
            : row.tranches,
        };
      });
      return {
        ...prev,
        installments: nextInstallments,
        wealth: result.nextWorkspace.wealth as unknown as RecordItem[],
        money: result.nextWorkspace.money as unknown as RecordItem[],
      };
    });
    setInstallmentPaymentTarget(null);
    setInstallmentPaymentAccountId('');
    setInstallmentPaymentAmount('');
    setInstallmentPaymentConvertedAmount('');
    setInstallmentPaymentDate(today());
    setInstallmentPaymentPayer('owner');
  };

  useEffect(() => {
    if (section === 'installments' && selectedScheduleId && !scheduleGroups.some(group => group.id === selectedScheduleId)) {
      setSelectedScheduleId(null);
    }
  }, [section, selectedScheduleId, scheduleGroups]);

  useEffect(() => {
    if (section === 'wealth' && selectedAssetId && !(all.wealth ?? []).some(asset => asset.id === selectedAssetId)) {
      setSelectedAssetId(null);
    }
  }, [section, selectedAssetId, all.wealth]);

  return {
    section,
    language,
    rtl,
    text,
    cfg,
    salarySubview,
    onOpenInstallmentsSchedule,
    assetDetailRef,
    notice,
    setNotice,
    query,
    setQuery,
    modal,
    setModal,
    editing,
    setEditing,
    draft,
    setDraft,
    schedule,
    setSchedule,
    selectedScheduleId,
    setSelectedScheduleId,
    ledgerFilter,
    setLedgerFilter,
    selectedCommitmentKey,
    setSelectedCommitmentKey,
    commitmentFilter,
    setCommitmentFilter,
    installmentsFilter,
    setInstallmentsFilter,
    selectedAccountId,
    setSelectedAccountId,
    bankSmsText,
    setBankSmsText,
    bankSmsFeedback,
    setBankSmsFeedback,
    moneySearchOpen,
    setMoneySearchOpen,
    commitmentSearchOpen,
    setCommitmentSearchOpen,
    commitmentFormExtraOpen,
    setCommitmentFormExtraOpen,
    commitmentDeleteTarget,
    setCommitmentDeleteTarget,
    bankMoveDeleteTarget,
    setBankMoveDeleteTarget,
    showAllAccountMoves,
    setShowAllAccountMoves,
    reclassifyMoveTarget,
    setReclassifyMoveTarget,
    reclassifyDraft,
    setReclassifyDraft,
    selectedAssetId,
    setSelectedAssetId,
    showPropertyImporter,
    setShowPropertyImporter,
    installmentDeleteTarget,
    setInstallmentDeleteTarget,
    installmentPaymentTarget,
    setInstallmentPaymentTarget,
    salaryPaymentTarget,
    setSalaryPaymentTarget,
    editingLinkedInstallment,
    setEditingLinkedInstallment,
    installmentPaymentAccountId,
    setInstallmentPaymentAccountId,
    installmentPaymentAmount,
    setInstallmentPaymentAmount,
    installmentPaymentConvertedAmount,
    setInstallmentPaymentConvertedAmount,
    installmentPaymentDate,
    setInstallmentPaymentDate,
    installmentPaymentPayer,
    setInstallmentPaymentPayer,
    deletingInstallment,
    editingSchedule,
    setEditingSchedule,
    planningMonth,
    setPlanningMonth,
    goalPlanStartDates,
    setGoalPlanStartDates,
    goalPlanConfirmation,
    setGoalPlanConfirmation,
    goalPlanMonthlyAmounts,
    setGoalPlanMonthlyAmounts,
    varianceFilter,
    setVarianceFilter,
    editingVarianceKey,
    setEditingVarianceKey,
    varianceActualDraft,
    setVarianceActualDraft,
    salaryDraft,
    setSalaryDraft,
    calculatedLastDate,
    transferFromAccount,
    transferToAccount,
    ...data,
    ...selectors,
    updateRecords,
    clearDemo,
    adoptGoalPlan,
    openSalaryCreate,
    saveSalary,
    closeModal,
    openCreate,
    openEdit,
    save,
    createSchedule,
    confirmDeleteBankMove,
    confirmUnlinkBankMove,
    openReclassifyMove,
    confirmReclassifyMove,
    remove,
    requestCommitmentDelete,
    confirmCommitmentDelete,
    removeSchedule,
    confirmInstallmentDelete,
    exportBackup,
    importBackup,
    exportSchedulePdf,
    exportScheduleExcel,
    openEditSchedule,
    saveScheduleEdit,
    addInstallmentToSchedule,
    saveLinkedInstallment,
    togglePaid,
    confirmInstallmentPayment,
  };
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
