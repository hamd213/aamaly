import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Banknote, Bell,
  CalendarClock, CalendarDays, Car, ChartNoAxesCombined, CheckCircle2,
  ChevronLeft, CircleHelp, Coins, CreditCard, FileText, FolderOpen, Gem,
  HandCoins, Heart, Home, House, Landmark, LockKeyhole, Package, PiggyBank,
  Plus, Receipt, Repeat2, ShieldCheck, Sparkles, Target, TrendingUp, Users,
  Wallet, type LucideIcon
} from 'lucide-react';
import './workspace-modules.css';

type WorkspaceSection =
  | 'money' | 'people' | 'commitments' | 'installments' | 'salary'
  | 'wealth' | 'goals' | 'family' | 'life' | 'documents' | 'reports' | 'settings';

type Props = { section: WorkspaceSection; language: 'ar' | 'en' };

type Copy = { ar: string; en: string };
const c = (ar: string, en: string): Copy => ({ ar, en });

const definitions: Record<WorkspaceSection, {
  eyebrow: Copy; title: Copy; description: Copy; icon: LucideIcon;
  accent: 'green' | 'gold' | 'blue' | 'rose';
  metrics: { label: Copy; icon: LucideIcon }[];
  groups: { title: Copy; description: Copy; icon: LucideIcon; count?: string }[];
  primary: Copy; emptyTitle: Copy; emptyDescription: Copy; note: Copy;
}> = {
  money: {
    eyebrow: c('المركز المالي اليومي', 'YOUR DAILY MONEY'),
    title: c('الحسابات والأموال', 'Money & accounts'),
    description: c('كل حساباتك وحركاتك وميزانياتك، في مساحة واحدة واضحة.', 'A clear home for every account, transaction, and budget.'),
    icon: Wallet, accent: 'green',
    metrics: [
      { label: c('إجمالي الأرصدة', 'Total balances'), icon: Wallet },
      { label: c('دخل الشهر', 'Monthly income'), icon: ArrowDownLeft },
      { label: c('مصروف الشهر', 'Monthly spending'), icon: ArrowUpRight },
      { label: c('الحركات غير المصنفة', 'Uncategorized'), icon: Receipt },
    ],
    groups: [
      { title: c('الحسابات البنكية', 'Bank accounts'), description: c('الحسابات الجارية والتوفير والودائع', 'Current, savings, and deposit accounts'), icon: Landmark },
      { title: c('النقد والمحافظ', 'Cash & wallets'), description: c('النقد المتاح والمحافظ الشخصية', 'Cash on hand and personal wallets'), icon: Wallet },
      { title: c('الحركات المالية', 'Transactions'), description: c('دخل ومصروف وتحويل وتسوية', 'Income, expense, transfer, and settlement'), icon: ArrowLeftRight },
      { title: c('الميزانيات', 'Budgets'), description: c('حدود الإنفاق ومقارنة المخطط بالفعلي', 'Spending limits and plan vs actual'), icon: ChartNoAxesCombined },
    ],
    primary: c('إضافة حساب', 'Add account'),
    emptyTitle: c('ابدأ ببناء خريطتك المالية', 'Build your money overview'),
    emptyDescription: c('أضف حساباتك أولاً، ثم سجّل الحركات واربط كل حركة بالحساب الصحيح. لن تظهر أرقام تقديرية على أنها أرصدة حقيقية.', 'Add your accounts first, then record activity against the right account. Estimates will never be shown as real balances.'),
    note: c('التحويل بين حساباتك لا يُحسب دخلاً أو مصروفاً، وسداد البطاقة لا يكرر المصروف.', 'Transfers are not income or expense; paying a card does not duplicate the original purchase.'),
  },
  people: {
    eyebrow: c('دفتر العلاقات والأرصدة', 'PEOPLE & LEDGERS'),
    title: c('الأشخاص والجهات', 'People & entities'),
    description: c('دفتر مستقل لكل شخص أو شركة، مع كشف حساب واضح لكل عملة.', 'A separate ledger for every person or company, with clear statements by currency.'),
    icon: Users, accent: 'blue',
    metrics: [
      { label: c('الأشخاص والجهات', 'People & entities'), icon: Users },
      { label: c('لك مستحقات', 'Receivable'), icon: ArrowDownLeft },
      { label: c('عليك مستحقات', 'Payable'), icon: ArrowUpRight },
      { label: c('تسويات معلقة', 'Pending settlements'), icon: Repeat2 },
    ],
    groups: [
      { title: c('الأفراد', 'Individuals'), description: c('الأصدقاء والعائلة والمعارف', 'Friends, family, and contacts'), icon: Users },
      { title: c('الشركات والجهات', 'Companies'), description: c('الموردون والعملاء وجهات العمل', 'Suppliers, customers, and employers'), icon: Landmark },
      { title: c('كشف الحساب', 'Statements'), description: c('الرصيد والحركات حسب العملة', 'Balances and activity by currency'), icon: FileText },
      { title: c('التسويات', 'Settlements'), description: c('سداد جزئي أو كامل مع سجل واضح', 'Partial or full settlement with an audit trail'), icon: HandCoins },
    ],
    primary: c('إضافة جهة', 'Add entity'),
    emptyTitle: c('دفترك يبدأ من هنا', 'Your ledger starts here'),
    emptyDescription: c('أضف شخصاً أو جهة، وحدد العملة، ثم سجّل المبالغ المستحقة أو المدفوعة. لا يتم جمع أرصدة عملات مختلفة في رقم واحد.', 'Add a person or entity, set the currency, then record amounts due or paid. Different currencies are never combined into one balance.'),
    note: c('كل رصيد مرتبط بعملة محددة وطرف مقابل، والتسوية تخفّض الرصيد الصحيح فقط.', 'Every balance belongs to a specific currency and counterparty; settlement reduces only the matching balance.'),
  },
  commitments: {
    eyebrow: c('ما يجب متابعته', 'WHAT NEEDS YOUR ATTENTION'),
    title: c('الالتزامات', 'Commitments'),
    description: c('صورة واضحة لما عليك وما لك، ومواعيد الدفع والتحصيل القادمة.', 'A clear view of what you owe, what is owed to you, and what is due next.'),
    icon: CalendarClock, accent: 'gold',
    metrics: [
      { label: c('إجمالي المستحقات عليك', 'Payables'), icon: ArrowUpRight },
      { label: c('إجمالي المستحقات لك', 'Receivables'), icon: ArrowDownLeft },
      { label: c('استحقاقات هذا الشهر', 'Due this month'), icon: CalendarDays },
      { label: c('دفعات متكررة', 'Recurring items'), icon: Repeat2 },
    ],
    groups: [
      { title: c('الديون والقروض', 'Debts & loans'), description: c('أصل الدين والرصيد المتبقي ومواعيده', 'Principal, outstanding balance, and due dates'), icon: CreditCard },
      { title: c('مستحقات لك', 'Money owed to you'), description: c('الأطراف والمبالغ ومواعيد التحصيل', 'Counterparties, amounts, and collection dates'), icon: ArrowDownLeft },
      { title: c('فواتير ودفعات دورية', 'Recurring bills'), description: c('خدمات واشتراكات ومصاريف ثابتة', 'Utilities, subscriptions, and fixed expenses'), icon: Repeat2 },
      { title: c('التقويم المالي', 'Due-date calendar'), description: c('عرض الاستحقاقات حسب اليوم والشهر', 'Upcoming obligations by day and month'), icon: CalendarDays },
    ],
    primary: c('إضافة التزام', 'Add commitment'),
    emptyTitle: c('لا توجد التزامات مسجلة بعد', 'No commitments recorded yet'),
    emptyDescription: c('سجّل التزاماً واحداً في كل مرة، وحدد الطرف والعملة وتاريخ الاستحقاق والتكرار إن وجد.', 'Record each obligation with its counterparty, currency, due date, and recurrence when applicable.'),
    note: c('الالتزام المرتبط بجدول أقساط أو عقار يستخدم مرجعاً واحداً لمنع تكرار الدين أو التدفق النقدي.', 'An obligation linked to an installment schedule or property shares one canonical record to prevent double counting.'),
  },
  installments: {
    eyebrow: c('التزامات على مراحل', 'PAYMENTS OVER TIME'),
    title: c('جدول الأقساط', 'Installment schedules'),
    description: c('أنشئ جدولاً واضحاً لكل عقد أو أصل، وتابع كل قسط بتاريخ وقيمة وحالة مستقلة.', 'Create a clear schedule for each contract or asset, tracking every installment separately.'),
    icon: CalendarDays, accent: 'blue',
    metrics: [
      { label: c('الجداول النشطة', 'Active schedules'), icon: CalendarDays },
      { label: c('الأقساط القادمة', 'Upcoming installments'), icon: Bell },
      { label: c('إجمالي المتبقي', 'Outstanding total'), icon: Banknote },
      { label: c('آخر قسط مختلف', 'Final payment'), icon: CheckCircle2 },
    ],
    groups: [
      { title: c('جداول العقارات', 'Property schedules'), description: c('ربط كل جدول بالعقار والوحدة', 'Link each schedule to its property and unit'), icon: House },
      { title: c('أقساط أخرى', 'Other installments'), description: c('سيارات ومشتريات واتفاقيات', 'Vehicles, purchases, and agreements'), icon: CreditCard },
      { title: c('تقويم الأقساط', 'Installment calendar'), description: c('المواعيد والقيمة وحالة السداد', 'Due dates, amounts, and payment status'), icon: CalendarDays },
      { title: c('كشف الجدول', 'Schedule statement'), description: c('المدفوع والمتبقي وآخر قسط', 'Paid, outstanding, and final installment'), icon: FileText },
    ],
    primary: c('إنشاء جدول', 'Create schedule'),
    emptyTitle: c('أنشئ جدولك الأول', 'Create your first schedule'),
    emptyDescription: c('حدد قيمة العقد وعدد الأقساط ودورية السداد. ستتمكن من تعديل كل قسط منفرداً، بما في ذلك قيمة وتاريخ آخر قسط.', 'Set the contract amount, number of installments, and frequency. Each installment can be edited individually, including the final amount and date.'),
    note: c('القسط الأخير له قيمة وتاريخ مستقلان، ولا نفترض أنه يساوي القسط الدوري.', 'The final installment has its own amount and date; it is never assumed to match the regular payment.'),
  },
  salary: {
    eyebrow: c('من الراتب إلى الخطة', 'FROM PAYDAY TO PLAN'),
    title: c('الراتب والتخطيط', 'Salary & planning'),
    description: c('خطط لدورة الراتب، ووزّع الدخل على الالتزامات والادخار قبل الصرف.', 'Plan each salary cycle and allocate income to obligations and savings before spending.'),
    icon: Banknote, accent: 'green',
    metrics: [
      { label: c('الراتب المتوقع', 'Expected salary'), icon: CalendarDays },
      { label: c('الراتب المستلم', 'Salary received'), icon: Banknote },
      { label: c('المخصص للالتزامات', 'Allocated to obligations'), icon: CalendarClock },
      { label: c('المتبقي للتوزيع', 'Available to allocate'), icon: PiggyBank },
    ],
    groups: [
      { title: c('دورة الراتب', 'Salary cycle'), description: c('التاريخ المتوقع وتاريخ الاستلام الفعلي', 'Expected date and actual receipt date'), icon: CalendarDays },
      { title: c('توزيع الراتب', 'Salary allocation'), description: c('التزامات وبيت وادخار ومصروف شخصي', 'Bills, home, savings, and personal spending'), icon: Wallet },
      { title: c('الإجازات', 'Leave planner'), description: c('الرصيد والتخطيط للإجازة', 'Leave balance and planning'), icon: CalendarClock },
      { title: c('نهاية الخدمة', 'End of service'), description: c('تقدير مبني على البيانات المدخلة', 'An estimate based on entered employment details'), icon: TrendingUp },
    ],
    primary: c('إعداد دورة الراتب', 'Set up salary cycle'),
    emptyTitle: c('ابدأ بدورة راتبك القادمة', 'Start with your next salary cycle'),
    emptyDescription: c('أدخل الراتب المتوقع وتاريخ استلامه، ثم اربط الالتزامات بالدورة التي ستمولها حتى لو كان الاستحقاق في شهر مختلف.', 'Enter expected salary and pay date, then assign obligations to the cycle that funds them—even when a due date falls in a different calendar month.'),
    note: c('تاريخ الراتب المتوقع منفصل عن تاريخ الاستلام الفعلي، والتخطيط يعتمد على دورة الراتب لا الشهر فقط.', 'Expected and actual salary dates are separate facts; planning follows the salary cycle, not just the calendar month.'),
  },
  wealth: {
    eyebrow: c('الصورة الكاملة لما تملك', 'WHAT YOU OWN'),
    title: c('الثروة والأصول', 'Wealth & assets'),
    description: c('قيّم ممتلكاتك والتزاماتها، وتابع صافي الثروة وتاريخ كل تقييم.', 'Value your assets and related liabilities, and track net worth with valuation dates.'),
    icon: Gem, accent: 'gold',
    metrics: [
      { label: c('إجمالي الأصول', 'Total assets'), icon: Gem },
      { label: c('الالتزامات المرتبطة', 'Linked liabilities'), icon: CreditCard },
      { label: c('صافي الثروة', 'Net worth'), icon: ChartNoAxesCombined },
      { label: c('آخر تحديث للتقييم', 'Last valuation'), icon: CalendarClock },
    ],
    groups: [
      { title: c('العقارات والوحدات', 'Properties & units'), description: c('بيانات الوحدة والقيمة والأقساط', 'Unit details, valuation, and installments'), icon: House },
      { title: c('الذهب والمقتنيات', 'Gold & valuables'), description: c('الوزن والعيار وسعر التقييم', 'Weight, karat, and valuation price'), icon: Coins },
      { title: c('السيارات', 'Vehicles'), description: c('بيانات السيارة والقيمة التقديرية', 'Vehicle details and estimated value'), icon: Car },
      { title: c('الزكاة', 'Zakat assessment'), description: c('النصاب والأصول الزكوية والديون المؤثرة', 'Nisab, zakatable assets, and eligible debts'), icon: Sparkles },
    ],
    primary: c('إضافة أصل', 'Add asset'),
    emptyTitle: c('كوّن سجل أصولك', 'Build your asset register'),
    emptyDescription: c('أضف كل أصل ببياناته وعملته ومصدر تقييمه وتاريخه، واربط أي أقساط أو التزامات به دون احتسابها مرتين.', 'Record each asset with its currency, valuation source, and date. Link installments or liabilities without counting them twice.'),
    note: c('قيمة العقار ليست تلقائياً وعاءً زكوياً نقدياً؛ لكل أصل معالجة واضحة وقابلة للمراجعة.', 'Property value is not automatically treated as zakatable cash; each asset has an explicit, reviewable treatment.'),
  },
  goals: {
    eyebrow: c('خطوات صغيرة نحو هدف كبير', 'SMALL STEPS, BIG GOALS'),
    title: c('الأهداف المالية', 'Financial goals'),
    description: c('حوّل خططك إلى أهداف قابلة للقياس، واربط المساهمات بحساباتك.', 'Turn plans into measurable goals and link contributions to your accounts.'),
    icon: Target, accent: 'blue',
    metrics: [
      { label: c('أهداف نشطة', 'Active goals'), icon: Target },
      { label: c('إجمالي المستهدف', 'Total target'), icon: TrendingUp },
      { label: c('تم ادخاره', 'Saved so far'), icon: PiggyBank },
      { label: c('أقرب موعد', 'Next deadline'), icon: CalendarDays },
    ],
    groups: [
      { title: c('أهداف الادخار', 'Savings goals'), description: c('مبلغ مستهدف وموعد ومساهمات', 'Target amount, date, and contributions'), icon: PiggyBank },
      { title: c('صندوق الطوارئ', 'Emergency fund'), description: c('مستوى التغطية والاحتياطي', 'Reserve level and coverage'), icon: ShieldCheck },
      { title: c('أهداف الأسرة', 'Family goals'), description: c('تعليم وسفر ومناسبات', 'Education, travel, and events'), icon: Heart },
      { title: c('سجل المساهمات', 'Contribution history'), description: c('كل إضافة ومصدرها', 'Every contribution and its source'), icon: Receipt },
    ],
    primary: c('إضافة هدف', 'Add goal'),
    emptyTitle: c('ما الشيء الذي تخطط له؟', 'What are you planning for?'),
    emptyDescription: c('حدد اسماً وهدفاً مالياً وعملة وموعداً مستهدفاً. بعد ذلك سجّل المساهمات أو اربطها بحركاتك المالية.', 'Set a name, target amount, currency, and deadline. Then record contributions or link them to transactions.'),
    note: c('المساهمة المرتبطة بحركة مالية لا تُضاف مرة ثانية إلى إجمالي المصروفات أو المدخرات.', 'A contribution linked to a transaction is not counted twice in spending or savings totals.'),
  },
  family: {
    eyebrow: c('مساحة الأسرة الخاصة', 'YOUR PRIVATE FAMILY SPACE'),
    title: c('العائلة', 'Family'),
    description: c('نظّم أفراد الأسرة والمناسبات والمصروفات والسجلات التي تختار حفظها.', 'Organize family members, events, expenses, and the records you choose to keep.'),
    icon: Heart, accent: 'rose',
    metrics: [
      { label: c('أفراد الأسرة', 'Family members'), icon: Users },
      { label: c('مناسبات قادمة', 'Upcoming events'), icon: CalendarDays },
      { label: c('ميزانية الأسرة', 'Family budget'), icon: Wallet },
      { label: c('سجلات محفوظة', 'Saved records'), icon: FolderOpen },
    ],
    groups: [
      { title: c('أفراد الأسرة', 'Family members'), description: c('ملفات مستقلة وبيانات أساسية', 'Individual profiles and basic details'), icon: Users },
      { title: c('المناسبات والتواريخ', 'Events & dates'), description: c('أعياد ميلاد ومواعيد مهمة', 'Birthdays and important dates'), icon: CalendarDays },
      { title: c('المصروفات العائلية', 'Family expenses'), description: c('مصروفات وميزانيات مرتبطة بالأسرة', 'Family-related expenses and budgets'), icon: HandCoins },
      { title: c('السجلات الخاصة', 'Private records'), description: c('بيانات اختيارية يتحكم بها المستخدم', 'Optional records controlled by you'), icon: LockKeyhole },
    ],
    primary: c('إضافة فرد', 'Add family member'),
    emptyTitle: c('أنشئ مساحة الأسرة', 'Set up your family space'),
    emptyDescription: c('أضف فقط البيانات التي تريد الاحتفاظ بها، وحدد ما إذا كانت مرتبطة بميزانية أو مستند. الخصوصية هي الوضع الافتراضي.', 'Add only the information you want to keep and link it to a budget or document when useful. Privacy is the default.'),
    note: c('السجلات الصحية والعائلية اختيارية وخاصة، ولا تُرسل للمساعد الذكي تلقائياً.', 'Family and health records are optional and private; they are never sent to the assistant automatically.'),
  },
  life: {
    eyebrow: c('تفاصيل الحياة اليومية', 'EVERYDAY LIFE'),
    title: c('الحياة والفواتير', 'Life & home'),
    description: c('الفواتير والتذكيرات ومستلزمات المنزل في مكان واحد، بعيداً عن تعقيد الحسابات.', 'Bills, reminders, and household inventory in one simple place.'),
    icon: Home, accent: 'green',
    metrics: [
      { label: c('فواتير نشطة', 'Active bills'), icon: Receipt },
      { label: c('استحقاقات قريبة', 'Due soon'), icon: Bell },
      { label: c('اشتراكات متكررة', 'Subscriptions'), icon: Repeat2 },
      { label: c('عناصر المنزل', 'Home inventory'), icon: Package },
    ],
    groups: [
      { title: c('فواتير الخدمات', 'Utility bills'), description: c('كهرباء وماء وإنترنت وخدمات', 'Electricity, water, internet, and services'), icon: Receipt },
      { title: c('الاشتراكات', 'Subscriptions'), description: c('تجديدات شهرية وسنوية', 'Monthly and annual renewals'), icon: Repeat2 },
      { title: c('تذكيرات شخصية', 'Personal reminders'), description: c('مواعيد ومهام وتواريخ مهمة', 'Appointments, tasks, and important dates'), icon: Bell },
      { title: c('مخزون المنزل', 'Home inventory'), description: c('أجهزة ومقتنيات وضمانات', 'Appliances, belongings, and warranties'), icon: Package },
    ],
    primary: c('إضافة فاتورة', 'Add a bill'),
    emptyTitle: c('رتّب تفاصيل بيتك', 'Bring your home life together'),
    emptyDescription: c('ابدأ بالفواتير المتكررة أو التذكيرات، ثم أضف مقتنيات المنزل والضمانات عند الحاجة.', 'Start with recurring bills or reminders, then add household items and warranties when useful.'),
    note: c('الفاتورة المدفوعة يمكن ربطها بحركة مالية واحدة حتى لا يتكرر تسجيل المصروف.', 'A paid bill can link to one financial transaction so the expense is not recorded twice.'),
  },
  documents: {
    eyebrow: c('كل ملفاتك في مكان آمن', 'YOUR DOCUMENT LIBRARY'),
    title: c('المستندات', 'Documents'),
    description: c('عقود وفواتير وإيصالات ومستندات مرتبطة بسجلاتك.', 'Contracts, bills, receipts, and files connected to your records.'),
    icon: FolderOpen, accent: 'gold',
    metrics: [
      { label: c('كل المستندات', 'All documents'), icon: FolderOpen },
      { label: c('عقود', 'Contracts'), icon: FileText },
      { label: c('إيصالات', 'Receipts'), icon: Receipt },
      { label: c('تنتهي قريباً', 'Expiring soon'), icon: CalendarClock },
    ],
    groups: [
      { title: c('العقود والاتفاقيات', 'Contracts & agreements'), description: c('مستندات العقارات والالتزامات', 'Property and commitment documents'), icon: FileText },
      { title: c('الفواتير والإيصالات', 'Bills & receipts'), description: c('مرفقات الحركات والمشتريات', 'Attachments for transactions and purchases'), icon: Receipt },
      { title: c('الهوية والمستندات', 'Personal documents'), description: c('ملفات شخصية تختار حفظها', 'Personal files you choose to keep'), icon: LockKeyhole },
      { title: c('الأرشيف', 'Archive'), description: c('بحث وتصنيف وتصدير', 'Search, organize, and export'), icon: FolderOpen },
    ],
    primary: c('رفع مستند', 'Upload document'),
    emptyTitle: c('مكتبتك جاهزة لاستقبال الملفات', 'Your library is ready'),
    emptyDescription: c('ارفع مستنداً ثم اربطه بشخص أو أصل أو التزام أو حركة مالية لتصل إليه من أكثر من مكان.', 'Upload a document and link it to a person, asset, commitment, or transaction so it can be found from every relevant place.'),
    note: c('المستندات الخاصة لا تظهر في المساعد الذكي إلا إذا اخترت مشاركتها صراحةً.', 'Private documents are not exposed to the assistant unless you explicitly choose to share them.'),
  },
  reports: {
    eyebrow: c('قرارات مبنية على أرقامك', 'INSIGHTS FOR BETTER DECISIONS'),
    title: c('التقارير والتحليلات', 'Reports & insights'),
    description: c('حوّل سجلاتك إلى صورة مفهومة عن التدفق النقدي والميزانية والثروة.', 'Turn your records into a clear view of cash flow, budgets, and wealth.'),
    icon: ChartNoAxesCombined, accent: 'blue',
    metrics: [
      { label: c('التدفق النقدي', 'Cash flow'), icon: Activity },
      { label: c('فعلي مقابل مخطط', 'Actual vs planned'), icon: ChartNoAxesCombined },
      { label: c('أعمار المستحقات', 'Aging'), icon: CalendarClock },
      { label: c('صافي الثروة', 'Net worth'), icon: Gem },
    ],
    groups: [
      { title: c('التقرير الشهري', 'Monthly report'), description: c('الدخل والمصروف والادخار', 'Income, spending, and savings'), icon: CalendarDays },
      { title: c('التدفق النقدي', 'Cash-flow report'), description: c('المصادر والاستخدامات عبر الزمن', 'Sources and uses over time'), icon: Activity },
      { title: c('الأصول والالتزامات', 'Assets & liabilities'), description: c('صافي الثروة مع تفاصيل المصدر', 'Net worth with source drill-down'), icon: Gem },
      { title: c('التصدير والطباعة', 'Export & print'), description: c('CSV وجداول وتقارير قابلة للطباعة', 'CSV, spreadsheets, and print-ready reports'), icon: FileText },
    ],
    primary: c('إنشاء تقرير', 'Create report'),
    emptyTitle: c('ستظهر التحليلات بعد تسجيل البيانات', 'Insights appear as records grow'),
    emptyDescription: c('اختر الفترة ونوع التقرير بعد تسجيل الحسابات والحركات. كل رقم في التقرير يجب أن يفتح السجلات التي كوّنته.', 'Choose a period and report type once accounts and transactions are recorded. Every figure should drill into its source records.'),
    note: c('لا يتم عرض نسب أو رسوم بيانية من بيانات تجريبية على أنها نتائج فعلية.', 'Charts and ratios will never present sample data as real results.'),
  },
  settings: {
    eyebrow: c('تحكمك في أعمالي', 'MAKE AAMALY YOURS'),
    title: c('الإعدادات', 'Settings'),
    description: c('اللغة والمظهر والعملة والخصوصية والنسخ الاحتياطي.', 'Language, appearance, currency, privacy, and backups.'),
    icon: ShieldCheck, accent: 'green',
    metrics: [
      { label: c('اللغة', 'Language'), icon: Sparkles },
      { label: c('المظهر', 'Appearance'), icon: Heart },
      { label: c('العملة الأساسية', 'Base currency'), icon: Coins },
      { label: c('حالة النسخ الاحتياطي', 'Backup status'), icon: ShieldCheck },
    ],
    groups: [
      { title: c('التفضيلات', 'Preferences'), description: c('اللغة والمظهر ولوحة التحكم', 'Language, theme, and dashboard'), icon: Sparkles },
      { title: c('العملات والتقييم', 'Currencies & valuation'), description: c('العملة الأساسية وأسعار الصرف والذهب', 'Base currency, FX, and gold prices'), icon: Coins },
      { title: c('الخصوصية والأمان', 'Privacy & security'), description: c('قفل التطبيق ونطاق مشاركة البيانات', 'App lock and data-sharing scope'), icon: LockKeyhole },
      { title: c('النسخ والاستعادة', 'Backup & restore'), description: c('نسخة كاملة مع التحقق قبل الاستعادة', 'Full backup with validation before restore'), icon: ShieldCheck },
    ],
    primary: c('مراجعة الإعدادات', 'Review settings'),
    emptyTitle: c('إعداداتك تحت سيطرتك', 'Your settings, your control'),
    emptyDescription: c('خصص تجربة التطبيق وراجع خيارات الخصوصية والنسخ الاحتياطي قبل إدخال بياناتك المهمة.', 'Customize the app and review privacy and backup options before adding important records.'),
    note: c('النسخ الاحتياطي والاستعادة يجب أن يعرضا معاينة وتعارضات قبل استبدال أي بيانات.', 'Backup restore must preview validation and conflicts before replacing any data.'),
  },
};

function ModuleMetric({ label, icon: Icon, language }: { label: Copy; icon: LucideIcon; language: 'ar' | 'en' }) {
  return <div className="wm-metric"><span className="wm-metric-icon"><Icon size={17}/></span><span>{label[language]}</span><strong>—</strong></div>;
}

export default function WorkspaceModule({ section, language }: Props) {
  const data = definitions[section];
  const rtl = language === 'ar';
  const title = (value: Copy) => value[language];
  const Icon = data.icon;
  return <main className={`wm-page wm-${data.accent}`} dir={rtl ? 'rtl' : 'ltr'}>
    <header className="wm-heading">
      <div className="wm-heading-copy">
        <span className="wm-eyebrow">{title(data.eyebrow)}</span>
        <h1>{title(data.title)}</h1>
        <p>{title(data.description)}</p>
      </div>
      <div className="wm-heading-mark"><Icon size={25}/></div>
    </header>

    <section className="wm-overview">
      <div className="wm-overview-top">
        <div><span className="wm-overview-kicker">{rtl ? 'نظرة عامة' : 'OVERVIEW'}</span><h2>{rtl ? 'ملخص المساحة' : 'Workspace overview'}</h2></div>
        <span className="wm-live-state"><span/> {rtl ? 'بانتظار بياناتك' : 'Awaiting your data'}</span>
      </div>
      <div className="wm-metrics">{data.metrics.map((metric) => <ModuleMetric key={metric.label.en} {...metric} language={language}/>)}</div>
    </section>

    <section className="wm-section">
      <div className="wm-section-heading"><div><span className="wm-eyebrow">{rtl ? 'الأقسام الرئيسية' : 'WORKSPACES'}</span><h2>{rtl ? 'استكشف المساحة' : 'Explore this workspace'}</h2></div><span className="wm-section-count">{data.groups.length.toString().padStart(2, '0')}</span></div>
      <div className="wm-feature-grid">{data.groups.map((group, index) => {
        const GroupIcon = group.icon;
        return <article className="wm-feature" key={group.title.en}>
          <div className="wm-feature-top"><span className="wm-feature-icon"><GroupIcon size={19}/></span><span className="wm-feature-index">0{index + 1}</span></div>
          <h3>{title(group.title)}</h3><p>{title(group.description)}</p>
          <span className="wm-feature-arrow" aria-hidden="true"><ChevronLeft size={17}/></span>
        </article>;
      })}</div>
    </section>

    <section className="wm-empty">
      <div className="wm-empty-art"><div className="wm-empty-orbit orbit-one"/><div className="wm-empty-orbit orbit-two"/><div className="wm-empty-icon"><Icon size={27}/></div></div>
      <div className="wm-empty-copy"><span className="wm-eyebrow">{rtl ? 'مساحة جديدة' : 'A FRESH START'}</span><h2>{title(data.emptyTitle)}</h2><p>{title(data.emptyDescription)}</p></div>
      <button className="wm-disabled-action" type="button" disabled><Plus size={16}/>{title(data.primary)}<span>{rtl ? 'قريباً' : 'Coming soon'}</span></button>
    </section>

    <aside className="wm-guidance"><ShieldCheck size={18}/><p>{title(data.note)}</p><span>{rtl ? 'مبدأ أعمالي' : 'AAMALY PRINCIPLE'}</span></aside>
  </main>;
}
