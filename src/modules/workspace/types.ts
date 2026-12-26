import type { LucideIcon } from 'lucide-react';
import type { StatementAccountingType } from '../../domain/bank-statement-accounting';
import type { KfhCommitmentAllocation } from '../../domain/finance-selectors';

export type ModuleSection =
  | 'money'
  | 'people'
  | 'commitments'
  | 'installments'
  | 'salary'
  | 'wealth'
  | 'goals'
  | 'family'
  | 'life'
  | 'documents'
  | 'reports'
  | 'settings';

export type Section = ModuleSection | 'finance';

export type Lang = 'ar' | 'en';

export type SalarySubview = 'planning' | 'egypt-transfer' | 'household' | 'home-requests' | 'end-service';

export type Copy = { ar: string; en: string };

export type SectionConfig = {
  icon: LucideIcon;
  accent: string;
  eyebrow: Copy;
  title: Copy;
  description: Copy;
  action: Copy;
  item: Copy;
  empty: Copy;
  fields: Copy;
  status: Copy[];
};

export type RecordItem = {
  id: string;
  title: string;
  amount: string;
  currency: string;
  date: string;
  openingBalance?: string;
  bankName?: string;
  accountNumber?: string;
  country?: 'EG' | 'KW';
  category?: string;
  paymentMethod?: string;
  accountName?: string;
  accountId?: string;
  creditCardId?: string;
  fromAccount?: string;
  toAccount?: string;
  fromAccountId?: string;
  toAccountId?: string;
  toCurrency?: string;
  convertedAmount?: string;
  /** Transfer fee deducted from the source account, in the source currency. */
  transferFee?: string;
  transferPartyDirection?: 'from' | 'to';
  status: string;
  details: string;
  related: string;
  scheduleId?: string;
  isDemo?: boolean;
  kind?: string;
  scheduleType?: 'property' | 'association' | 'other';
  scheduleTotal?: string;
  scheduleCount?: number;
  scheduleFrequency?: string;
  assetId?: string;
  rowType?: 'regular' | 'annual' | 'maintenance';
  area?: string;
  pricePerMeter?: string;
  downPayment?: string;
  adminFees?: string;
  adminFeesDate?: string;
  adminFeesStatus?: 'paid' | 'upcoming';
  insuranceFee?: string;
  insuranceDate?: string;
  insuranceStatus?: 'paid' | 'upcoming';
  maintenanceDeposit?: string;
  maintenanceDepositStatus?: 'paid' | 'upcoming';
  maintenanceDate?: string;
  downPaymentDate?: string;
  downPaymentStatus?: 'paid' | 'upcoming';
  downPaymentNotes?: string;
  downPaymentPaymentMethod?: string;
  associationMonths?: number;
  originalAmount?: string;
  originalCurrency?: string;
  originalActualAmount?: string;
  historicalKwdAmount?: string;
  settledInFull?: boolean;
  associationStart?: string;
  associationEnd?: string;
  tranches?: { id: string; amount: string; date: string; status: 'expected' | 'collected'; actualDate?: string }[];
  payments?: {
    id: string;
    amount: string;
    payer: 'owner' | 'partner';
    date: string;
    accountId?: string;
    accountCurrency?: string;
    accountDebitAmount?: string;
    paymentMethod?: string;
  }[];
  plannerType?: 'income' | 'commitment';
  plannerCategory?: string;
  recurrence?: 'monthly' | 'yearly' | 'once';
  startDate?: string;
  endDate?: string;
  dueDay?: number;
  priority?: 'essential' | 'important' | 'flexible';
  paidDate?: string;
  actualAmount?: string;
  /** Transient salary-planner value: actual KWD debit locked at payment time. */
  actualAmountKwd?: string;
  occurrences?: Record<
    string,
    {
      status: string;
      actualAmount?: string;
      paidDate?: string;
      accountId?: string;
      toAccountId?: string;
      ledgerEntryId?: string;
      lockedKwdAmount?: string;
      lockedFxRate?: number;
      payments?: { id: string; amount: string; date: string; payer?: 'owner' | 'partner'; accountId?: string; ledgerEntryId?: string; accountCurrency?: string; accountDebitAmount?: string }[];
    }
  >;
  sourceSalaryMonth?: string;
  assetType?: 'property' | 'vehicle' | 'gold' | 'investment' | 'other';
  purchaseAmount?: string;
  purchaseDate?: string;
  rentalIncomeMonthly?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  vehicleOdometer?: string;
  goldWeightGrams?: string;
  goldKarat?: string;
  investmentUnits?: string;
  investmentAnnualReturn?: string;
  ownershipSharePercent?: string;
  partnerName?: string;
  goalSavedAmount?: string;
  goalDeadline?: string;
  valuationDate?: string;
  valuationSource?: string;
  liabilityAmount?: string;
  valuationHistory?: { date: string; value: string; source: string }[];
  sourceSalaryId?: string;
  sourceInstallmentId?: string;
  sourceDownPaymentId?: string;
  sourceEgyptItemId?: string;
  sourceEgyptMonth?: string;
  sourceHouseholdItemId?: string;
  sourcePropertyChargeId?: string;
  sourcePropertyChargeType?: 'downPayment' | 'adminFees' | 'insurance' | 'maintenanceDeposit';
  sourceInstallmentTrancheId?: string;
  sourceInstallmentPaymentId?: string;
  sourceGoalId?: string;
  principalAmount?: string;
  feeAmount?: string;
  sourceCardMoveId?: string;
  sourceCardId?: string;
  sourceCardFeeType?: 'monthly+annual' | 'one-time';
  customFields?: Record<string, unknown>;
  bankSmsFingerprint?: string;
  bankSmsImported?: boolean;
  bankStatementFingerprint?: string;
  bankStatementImported?: boolean;
  accountingType?: StatementAccountingType;
  movementDirection?: 'in' | 'out';
  counterpartyId?: string;
  counterpartyName?: string;
  counterpartyType?: 'person' | 'company' | 'custody';
  entityType?: 'person' | 'company';
  bankStatementBalance?: number;
  bankStatementId?: string;
  balanceEffect?: 'live' | 'statement_only';
  updatedAt?: string;
  isSyntheticHouseholdRow?: boolean;
  isHouseholdManaged?: boolean;
  householdSyncedPaidKwd?: number;
  householdSyncedUnpaidKwd?: number;
  householdSyncedExcessKwd?: number;
  householdDirectPaidKwd?: number;
  householdDirectSettled?: boolean;
};

export type Draft = Omit<RecordItem, 'id' | 'scheduleId'>;

export type KuwaitOfficialHoliday = {
  id: string;
  startDate: string;
  endDate: string;
  days: string;
  type: 'official';
  name: string;
};

export type EmploymentScenario = 'leave' | 'termination';

export type EmploymentLeaveEntry = {
  id: string;
  startDate: string;
  endDate: string;
  days: string;
  type: 'annual' | 'official';
};

export type EmploymentProfile = {
  vacations: EmploymentLeaveEntry[];
  officialHolidayOverrides: Record<string, string>;
  scenario: EmploymentScenario;
  travelDate: string;
  serviceStartDate: string;
  wage: string;
  basicSalary: string;
  fixedAllowances: string;
  contractType: 'unlimited' | 'fixed';
  terminationReason: 'resignation' | 'expiry' | 'employer';
  noticeMonthsServed: string;
  leaveBalance: string;
  leaveBalanceDate: string;
  vacationStart: string;
  vacationEnd: string;
  vacationDays: string;
  updatedAt?: string;
};

export type CreditCardMove = {
  id: string;
  cardId: string;
  kind: 'purchase' | 'payment' | 'cash_advance' | 'transfer_in';
  amount: number;
  date: string;
  note: string;
  accountId?: string;
  counterpartyName?: string;
  counterpartyId?: string;
  transferPairId?: string;
  kfhAllocations?: KfhCommitmentAllocation[];
  updatedAt?: string;
};

export type CreditCardAccount = {
  id: string;
  bank: string;
  limit: number;
  repayment: 'full' | 'capped';
  monthlyCap: number;
  monthlyFee: number;
  annualFee: number;
  annualFeeMonth: number;
  oneTimeFee?: number;
  oneTimeFeeDate?: string;
  active?: boolean;
  repaymentScheduleCreated?: boolean;
  updatedAt?: string;
};

export type WorkspaceSectionProps = {
  section: ModuleSection;
  language: Lang;
  openCreateSignal?: number;
  quickAddType?: string;
  onCreateSignalHandled?: (signal: number) => void;
  salarySubview?: SalarySubview;
  onOpenInstallmentsSchedule?: (scheduleId: string) => void;
  pendingScheduleId?: string | null;
  onPendingScheduleHandled?: () => void;
};

export type WorkspaceModuleProps = {
  section: Section;
  language: Lang;
  openCreateSignal?: number;
  quickAddType?: string;
  onCreateSignalHandled?: (signal: number) => void;
};

export type ScheduleDraft = {
  total: string;
  count: string;
  frequency: string;
  type: 'property' | 'association' | 'other';
  assetId: string;
  accountId: string;
  area: string;
  pricePerMeter: string;
  downPayment: string;
  downPaymentStatus: 'paid' | 'upcoming';
  adminFees: string;
  adminFeesDate: string;
  adminFeesStatus: 'paid' | 'upcoming';
  insuranceFee: string;
  insuranceDate: string;
  insuranceStatus: 'paid' | 'upcoming';
  maintenanceDeposit: string;
  maintenanceDepositStatus: 'paid' | 'upcoming';
  maintenanceDate: string;
  downPaymentDate: string;
  annualAmount: string;
  annualDate: string;
  lastDate: string;
  lastPaidDate: string;
  lastInstallmentAmount: string;
  trancheCount: string;
};

export type SalaryDraft = {
  title: string;
  amount: string;
  actualAmount: string;
  currency: string;
  date: string;
  plannerType: 'income' | 'commitment';
  category: string;
  recurrence: 'monthly' | 'yearly' | 'once';
  startDate: string;
  endDate: string;
  dueDay: string;
  priority: 'essential' | 'important' | 'flexible';
  status: string;
  paidDate: string;
  accountId: string;
  related: string;
  details: string;
};

export type SalaryPaymentTarget = {
  month: string;
  candidates: RecordItem[];
  targetType: 'income' | 'commitment';
  title: string;
  category: string;
  currency: string;
  isEgyptTransfer: boolean;
  mode: 'income' | 'expense' | 'transfer';
  settlementMode?: 'full' | 'partial';
  alreadyPaid?: number;
  directAlreadyPaid?: number;
  householdSyncedPaid?: number;
  householdSyncedUnpaid?: number;
  plannedTotal?: number;
  isEgpOrigin?: boolean;
  egpPlannedTotal?: number;
  egpAlreadyPaid?: number;
  egpSettledAmount?: string;
  paymentSessionId?: string;
  overpayConfirmed?: boolean;
  amount: string;
  date: string;
  fromAccountId: string;
  toAccountId: string;
  convertedAmount: string;
};

export type EditingScheduleState = {
  id: string;
  title: string;
  scheduleType: 'property' | 'association' | 'other';
  currency: string;
  accountId: string;
  area: string;
  pricePerMeter: string;
  downPayment: string;
  downPaymentDate: string;
  downPaymentStatus: 'paid' | 'upcoming';
  adminFees: string;
  adminFeesDate: string;
  adminFeesStatus: 'paid' | 'upcoming';
  insuranceFee: string;
  insuranceDate: string;
  insuranceStatus: 'paid' | 'upcoming';
  downPaymentPaymentMethod: string;
  downPaymentNotes: string;
  maintenanceDeposit: string;
  maintenanceDate: string;
  maintenanceDepositStatus: 'paid' | 'upcoming';
  unpaidAmountOverride: string;
  downPaymentSourceRowId: string;
  maintenanceSourceRowId: string;
  initialArea: string;
  initialPricePerMeter: string;
};

export type ReclassifyDraft = {
  accountingType: StatementAccountingType;
  category: string;
  counterpartyId: string;
  counterpartyName: string;
  transferAccountId: string;
};

export type CommitmentOccurrence = {
  id: string;
  date: string;
  amount: string;
  status: string;
  paidAmount: number;
  remainingAmount: number;
  record: RecordItem;
};

export type CommitmentGroup = {
  key: string;
  title: string;
  currency: string;
  category: string;
  records: RecordItem[];
  occurrences: CommitmentOccurrence[];
};

export type ScheduleGroup = {
  id: string;
  rows: RecordItem[];
  head: RecordItem;
  paidAmount: number;
  totalAmount: number;
  ownerShare: number;
  ownershipPercent: number;
  linkedAssetId?: string;
  ownerTotalAmount: number;
  ownerPaidAmount: number;
  ownerCompletedCount: number;
  fullyCompletedCount: number;
  partnerRemainingAmount: number;
};

export type InstallmentDeleteTarget =
  | { kind: 'row'; record: RecordItem }
  | { kind: 'schedule'; group: { id: string; rows: RecordItem[]; head: RecordItem } };

export type CommitmentDeleteTarget = {
  title: string;
  groupKey?: string;
  records: RecordItem[];
};

