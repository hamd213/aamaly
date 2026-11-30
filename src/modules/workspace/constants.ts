import {
  Activity,
  Banknote,
  CalendarClock,
  CalendarDays,
  FileText,
  Gem,
  Heart,
  Home,
  ShieldCheck,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import { EMPLOYMENT_PROFILE_STORAGE_KEY } from '../../domain/employment';
import type { Copy, KuwaitOfficialHoliday, ModuleSection, SectionConfig } from './types';

export const c = (ar: string, en: string): Copy => ({ ar, en });

export const STORAGE_KEY = 'aamaly-workspace-v1';
export const HOUSEHOLD_EXPENSES_STORAGE_KEY = 'aamaly-household-expenses-v1';
export const HOUSEHOLD_VARIANCE_OVERRIDES_KEY = 'aamaly-household-variance-overrides-v1';
export const CREDIT_CARDS_KEY = 'aamaly-credit-cards-v1';
export const CARD_COMMITMENT_PREFIX = 'credit-card-obligation:';
export const EMPLOYMENT_PROFILE_KEY = EMPLOYMENT_PROFILE_STORAGE_KEY;

export const config: Record<ModuleSection, SectionConfig> = {
  money: {
    icon: Wallet,
    accent: 'green',
    eyebrow: c('الحسابات والسيولة', 'ACCOUNTS & LIQUIDITY'),
    title: c('الحسابات والأرصدة', 'Accounts & balances'),
    description: c(
      'تابع حساباتك البنكية والنقدية والإيرادات والمصروفات والتحويلات بين الحسابات حسب العملة.',
      'Track bank and cash accounts, income, expenses, and account transfers by currency.'
    ),
    action: c('إضافة حساب أو حركة', 'Add account or transaction'),
    item: c('سجل مالي', 'Financial record'),
    empty: c('أضف أول حساب بنكي أو محفظة نقدية.', 'Add your first bank account or cash wallet.'),
    fields: c('اسم السجل', 'Record name'),
    status: [c('نشط', 'Active'), c('مكتمل', 'Completed'), c('معلّق', 'Pending')],
  },
  people: {
    icon: Users,
    accent: 'blue',
    eyebrow: c('دفتر العلاقات', 'PEOPLE & LEDGERS'),
    title: c('الأشخاص والجهات', 'People & entities'),
    description: c(
      'أنشئ بطاقة لكل شخص أو شركة واحتفظ ببيانات التعاملات.',
      'Create a profile for each person or organization and keep relationship notes.'
    ),
    action: c('إضافة جهة', 'Add entity'),
    item: c('الجهة', 'Entity'),
    empty: c('لا توجد جهات بعد. أضف أول شخص أو شركة.', 'No entities yet. Add your first person or company.'),
    fields: c('اسم الشخص أو الجهة', 'Person or organization'),
    status: [c('نشط', 'Active'), c('متوقف', 'Inactive'), c('معلّق', 'Pending')],
  },
  commitments: {
    icon: CalendarClock,
    accent: 'gold',
    eyebrow: c('المصروفات والالتزامات', 'EXPENSES & OBLIGATIONS'),
    title: c('الالتزامات', 'Obligations'),
    description: c(
      'اجمع المصروفات والالتزامات والفواتير والمبالغ المستحقة في مكان واحد.',
      'Manage expenses, recurring obligations, bills, and amounts due in one place.'
    ),
    action: c('إضافة مصروف أو التزام', 'Add expense or obligation'),
    item: c('المصروف أو الالتزام', 'Expense or obligation'),
    empty: c(
      'أضف أول مصروف أو التزام لمتابعة موعده ومبلغ سداده.',
      'Add your first expense or obligation to track its due date and payment.'
    ),
    fields: c('اسم المصروف أو الالتزام', 'Expense or obligation name'),
    status: [c('مستحق', 'Due'), c('مدفوع', 'Paid'), c('مستلم', 'Received')],
  },
  installments: {
    icon: CalendarDays,
    accent: 'blue',
    eyebrow: c('جداول السداد', 'PAYMENT SCHEDULES'),
    title: c('جدول الأقساط', 'Installment schedules'),
    description: c(
      'أنشئ جدولاً بقيمة إجمالية وأقساط مستقلة، مع معالجة مختلفة لآخر قسط عند الحاجة.',
      'Create a schedule with individual installments and a separately calculated final payment.'
    ),
    action: c('إنشاء جدول أقساط', 'Create installment schedule'),
    item: c('القسط', 'Installment'),
    empty: c('لا توجد أقساط مسجلة. أنشئ جدولك الأول.', 'No installments yet. Create your first schedule.'),
    fields: c('اسم العقد أو الأصل', 'Contract or asset'),
    status: [c('قادم', 'Upcoming'), c('مدفوع', 'Paid'), c('متأخر', 'Overdue')],
  },
  salary: {
    icon: Banknote,
    accent: 'green',
    eyebrow: c('إدارة الدخل', 'INCOME PLANNING'),
    title: c('الراتب والتخطيط', 'Salary & planning'),
    description: c(
      'سجّل دورات الراتب المتوقعة والفعلية والتوزيعات المرتبطة بها.',
      'Track expected and received salary cycles and their allocations.'
    ),
    action: c('إضافة دورة راتب', 'Add salary cycle'),
    item: c('دورة الراتب', 'Salary cycle'),
    empty: c('أضف دورة الراتب القادمة لبدء التخطيط.', 'Add your next salary cycle to begin planning.'),
    fields: c('اسم الدورة', 'Cycle name'),
    status: [c('متوقع', 'Expected'), c('مستلم', 'Received'), c('مغلق', 'Closed')],
  },
  wealth: {
    icon: Gem,
    accent: 'gold',
    eyebrow: c('سجل الممتلكات', 'ASSET REGISTER'),
    title: c('الأصول', 'Assets'),
    description: c(
      'احتفظ بسجل الأصول وقيمتها وعملتها وتاريخ ومصدر التقييم.',
      'Record assets with their value, currency, valuation date, and source.'
    ),
    action: c('إضافة أصل', 'Add asset'),
    item: c('الأصل', 'Asset'),
    empty: c('أضف أول أصل لتكوين سجل ثروتك.', 'Add your first asset to build your wealth register.'),
    fields: c('اسم الأصل', 'Asset name'),
    status: [c('مملوك', 'Owned'), c('قيد البيع', 'For sale'), c('مستبعد', 'Disposed')],
  },
  goals: {
    icon: Target,
    accent: 'blue',
    eyebrow: c('التخطيط للمستقبل', 'FUTURE PLANNING'),
    title: c('الأهداف المالية', 'Financial goals'),
    description: c(
      'حدد هدفاً ومبلغاً وموعداً وتابع التقدم من خلال المساهمات.',
      'Set a target, amount, and deadline, then track contributions.'
    ),
    action: c('إضافة هدف', 'Add goal'),
    item: c('الهدف', 'Goal'),
    empty: c('ما أول هدف تريد الادخار من أجله؟', 'What is the first goal you want to save for?'),
    fields: c('اسم الهدف', 'Goal name'),
    status: [c('نشط', 'Active'), c('مكتمل', 'Completed'), c('متوقف', 'Paused')],
  },
  family: {
    icon: Heart,
    accent: 'rose',
    eyebrow: c('المساحة العائلية', 'FAMILY SPACE'),
    title: c('العائلة', 'Family'),
    description: c(
      'نظّم ملفات الأسرة والمناسبات والملاحظات التي تختار حفظها.',
      'Organize family profiles, events, and the notes you choose to keep.'
    ),
    action: c('إضافة فرد أو مناسبة', 'Add member or event'),
    item: c('ملف عائلي', 'Family record'),
    empty: c(
      'أنشئ أول سجل عائلي. البيانات اختيارية وتبقى على هذا الجهاز.',
      'Create your first family record. Details are optional and stay on this device.'
    ),
    fields: c('الاسم أو المناسبة', 'Name or event'),
    status: [c('نشط', 'Active'), c('قادم', 'Upcoming'), c('مكتمل', 'Completed')],
  },
  life: {
    icon: Home,
    accent: 'green',
    eyebrow: c('إدارة تفاصيل الحياة', 'LIFE ORGANIZATION'),
    title: c('الحياة والفواتير', 'Life & home'),
    description: c(
      'تابع الفواتير ومواعيد التجديد والمهام المنزلية.',
      'Track bills, renewals, and household tasks.'
    ),
    action: c('إضافة فاتورة أو مهمة', 'Add bill or task'),
    item: c('الفاتورة أو المهمة', 'Bill or task'),
    empty: c('أضف فاتورة أو مهمة لتبدأ قائمة المتابعة.', 'Add a bill or task to start your list.'),
    fields: c('اسم الفاتورة أو المهمة', 'Bill or task name'),
    status: [c('قادم', 'Upcoming'), c('تم', 'Done'), c('متأخر', 'Overdue')],
  },
  documents: {
    icon: FileText,
    accent: 'gold',
    eyebrow: c('أرشيفك الشخصي', 'YOUR ARCHIVE'),
    title: c('المستندات', 'Documents'),
    description: c(
      'أنشئ فهرساً للمستندات والعقود والإيصالات مع وصف وتاريخ.',
      'Create an index of documents, contracts, and receipts with notes and dates.'
    ),
    action: c('إضافة مستند للفهرس', 'Add document record'),
    item: c('المستند', 'Document'),
    empty: c('فهرس المستندات فارغ. أضف أول سجل.', 'Your document index is empty. Add your first record.'),
    fields: c('اسم المستند', 'Document name'),
    status: [c('ساري', 'Current'), c('منتهي', 'Expired'), c('مؤرشف', 'Archived')],
  },
  reports: {
    icon: Activity,
    accent: 'blue',
    eyebrow: c('قراءة بياناتك', 'YOUR DATA AT A GLANCE'),
    title: c('التقارير والتحليلات', 'Reports & insights'),
    description: c(
      'ملخصات مبنية على السجلات التي أدخلتها على هذا الجهاز.',
      'Summaries based on records entered on this device.'
    ),
    action: c('تحديث الملخص', 'Refresh summary'),
    item: c('ملخص', 'Summary'),
    empty: c(
      'أضف بيانات في الموديولات أولاً لعرض ملخصات ذات معنى.',
      'Add data in your modules first to see meaningful summaries.'
    ),
    fields: c('التقرير', 'Report'),
    status: [c('متاح', 'Available')],
  },
  settings: {
    icon: ShieldCheck,
    accent: 'green',
    eyebrow: c('التحكم والخصوصية', 'CONTROL & PRIVACY'),
    title: c('الإعدادات والنسخ الاحتياطي', 'Settings & backup'),
    description: c(
      'بيانات أعمالي محفوظة محلياً في هذا المتصفح. يمكنك تصدير نسخة احتياطية أو استعادتها.',
      'Aamaly data is stored locally in this browser. You can export or restore a backup.'
    ),
    action: c('تصدير نسخة احتياطية', 'Export backup'),
    item: c('نسخة احتياطية', 'Backup'),
    empty: c('احتفظ بنسخة احتياطية دورية من بياناتك.', 'Keep a regular backup of your data.'),
    fields: c('النسخ الاحتياطي', 'Backup'),
    status: [c('محفوظ', 'Saved')],
  },
};

export const statusValues: Record<ModuleSection, string[]> = {
  money: ['active', 'completed', 'pending'],
  people: ['active', 'inactive', 'pending'],
  commitments: ['due', 'paid', 'received'],
  installments: ['upcoming', 'paid', 'overdue'],
  salary: ['expected', 'received', 'closed'],
  wealth: ['owned', 'for-sale', 'disposed'],
  goals: ['active', 'completed', 'paused'],
  family: ['active', 'upcoming', 'completed'],
  life: ['upcoming', 'done', 'overdue'],
  documents: ['current', 'expired', 'archived'],
  reports: ['available'],
  settings: ['saved'],
};

export const KUWAIT_OFFICIAL_HOLIDAYS: KuwaitOfficialHoliday[] = [
  { id: 'kw-holiday-2027-01-01', startDate: '2027-01-01', endDate: '2027-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2027-01-06', startDate: '2027-01-06', endDate: '2027-01-06', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2027-02-25', startDate: '2027-02-25', endDate: '2027-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2027-02-26', startDate: '2027-02-26', endDate: '2027-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2027-03-10', startDate: '2027-03-10', endDate: '2027-03-10', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2027-03-11', startDate: '2027-03-11', endDate: '2027-03-11', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2027-03-12', startDate: '2027-03-12', endDate: '2027-03-12', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2027-05-16', startDate: '2027-05-16', endDate: '2027-05-16', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2027-05-17', startDate: '2027-05-17', endDate: '2027-05-17', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2027-05-18', startDate: '2027-05-18', endDate: '2027-05-18', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2027-05-19', startDate: '2027-05-19', endDate: '2027-05-19', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2027-06-06', startDate: '2027-06-06', endDate: '2027-06-06', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2027-08-15', startDate: '2027-08-15', endDate: '2027-08-15', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2027-12-26', startDate: '2027-12-26', endDate: '2027-12-26', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2028-01-01', startDate: '2028-01-01', endDate: '2028-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2028-02-25', startDate: '2028-02-25', endDate: '2028-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2028-02-26', startDate: '2028-02-26', endDate: '2028-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2028-02-27', startDate: '2028-02-27', endDate: '2028-02-27', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2028-02-28', startDate: '2028-02-28', endDate: '2028-02-28', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2028-02-29', startDate: '2028-02-29', endDate: '2028-02-29', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2028-05-04', startDate: '2028-05-04', endDate: '2028-05-04', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2028-05-05', startDate: '2028-05-05', endDate: '2028-05-05', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2028-05-06', startDate: '2028-05-06', endDate: '2028-05-06', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2028-05-07', startDate: '2028-05-07', endDate: '2028-05-07', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2028-05-25', startDate: '2028-05-25', endDate: '2028-05-25', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2028-08-03', startDate: '2028-08-03', endDate: '2028-08-03', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2028-12-14', startDate: '2028-12-14', endDate: '2028-12-14', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2029-01-01', startDate: '2029-01-01', endDate: '2029-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2029-02-15', startDate: '2029-02-15', endDate: '2029-02-15', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2029-02-16', startDate: '2029-02-16', endDate: '2029-02-16', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2029-02-17', startDate: '2029-02-17', endDate: '2029-02-17', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2029-02-25', startDate: '2029-02-25', endDate: '2029-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2029-02-26', startDate: '2029-02-26', endDate: '2029-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2029-04-23', startDate: '2029-04-23', endDate: '2029-04-23', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2029-04-24', startDate: '2029-04-24', endDate: '2029-04-24', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2029-04-25', startDate: '2029-04-25', endDate: '2029-04-25', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2029-04-26', startDate: '2029-04-26', endDate: '2029-04-26', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2029-05-15', startDate: '2029-05-15', endDate: '2029-05-15', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2029-07-24', startDate: '2029-07-24', endDate: '2029-07-24', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2029-12-04', startDate: '2029-12-04', endDate: '2029-12-04', days: '1', type: 'official', name: 'الإسراء والمعراج' },
  { id: 'kw-holiday-2030-01-01', startDate: '2030-01-01', endDate: '2030-01-01', days: '1', type: 'official', name: 'رأس السنة الميلادية' },
  { id: 'kw-holiday-2030-02-05', startDate: '2030-02-05', endDate: '2030-02-05', days: '1', type: 'official', name: 'عيد الفطر' },
  { id: 'kw-holiday-2030-02-06', startDate: '2030-02-06', endDate: '2030-02-06', days: '1', type: 'official', name: 'ثاني أيام عيد الفطر' },
  { id: 'kw-holiday-2030-02-07', startDate: '2030-02-07', endDate: '2030-02-07', days: '1', type: 'official', name: 'ثالث أيام عيد الفطر' },
  { id: 'kw-holiday-2030-02-25', startDate: '2030-02-25', endDate: '2030-02-25', days: '1', type: 'official', name: 'العيد الوطني' },
  { id: 'kw-holiday-2030-02-26', startDate: '2030-02-26', endDate: '2030-02-26', days: '1', type: 'official', name: 'عيد التحرير' },
  { id: 'kw-holiday-2030-04-13', startDate: '2030-04-13', endDate: '2030-04-13', days: '1', type: 'official', name: 'وقفة عرفة' },
  { id: 'kw-holiday-2030-04-14', startDate: '2030-04-14', endDate: '2030-04-14', days: '1', type: 'official', name: 'عيد الأضحى' },
  { id: 'kw-holiday-2030-04-15', startDate: '2030-04-15', endDate: '2030-04-15', days: '1', type: 'official', name: 'ثاني أيام عيد الأضحى' },
  { id: 'kw-holiday-2030-04-16', startDate: '2030-04-16', endDate: '2030-04-16', days: '1', type: 'official', name: 'ثالث أيام عيد الأضحى' },
  { id: 'kw-holiday-2030-05-04', startDate: '2030-05-04', endDate: '2030-05-04', days: '1', type: 'official', name: 'رأس السنة الهجرية' },
  { id: 'kw-holiday-2030-07-13', startDate: '2030-07-13', endDate: '2030-07-13', days: '1', type: 'official', name: 'المولد النبوي' },
  { id: 'kw-holiday-2030-11-23', startDate: '2030-11-23', endDate: '2030-11-23', days: '1', type: 'official', name: 'الإسراء والمعراج' },
];

export const defaultCommitmentCategories = [
  'سكن',
  'قسط سيارة',
  'قسط عقار',
  'جمعية',
  'تحويل لمصر',
  'مرافق',
  'تعليم',
  'أسرة',
  'غذاء',
  'مواصلات',
  'تأمين',
  'ادخار',
  'أخرى',
];

export const defaultScheduleDraft = {
  total: '',
  count: '12',
  frequency: 'monthly',
  type: 'other' as 'property' | 'association' | 'other',
  assetId: 'new',
  accountId: '',
  area: '',
  pricePerMeter: '',
  downPayment: '',
  downPaymentStatus: 'upcoming' as 'paid' | 'upcoming',
  adminFees: '',
  adminFeesDate: '',
  adminFeesStatus: 'upcoming' as 'paid' | 'upcoming',
  insuranceFee: '',
  insuranceDate: '',
  insuranceStatus: 'upcoming' as 'paid' | 'upcoming',
  maintenanceDeposit: '',
  maintenanceDepositStatus: 'upcoming' as 'paid' | 'upcoming',
  maintenanceDate: '',
  downPaymentDate: '',
  annualAmount: '',
  annualDate: '',
  lastDate: '',
  lastPaidDate: '',
  lastInstallmentAmount: '',
  trancheCount: '1',
};

