import { CalendarDays, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import { sumMoneyValues, type FinanceRecord } from '../../../domain/finance-selectors';
import { isCompatibleInstallmentAccount } from '../../../domain/installment-currency';
import { computeInstallmentPaymentState } from '../../../domain/payment-sync';
import { c } from '../constants';
import { today } from '../utils';
import type { RecordItem } from '../types';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function InstallmentScheduleDetailView({ ctx }: { ctx: WorkspaceController }) {
  const {
    rtl,
    text,
    all,
    notice,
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
    totalPropertyCost,
    propertyPaidAmount,
    selectedScheduleTitle,
    workspaceSalaryDay,
    ledgerFilter,
    setLedgerFilter,
    setSelectedScheduleId,
    openEditSchedule,
    addInstallmentToSchedule,
    exportScheduleExcel,
    exportSchedulePdf,
    openEdit,
    togglePaid,
    modal,
    setModal,
    draft,
    setDraft,
    save,
    editing,
    remove,
    editingSchedule,
    setEditingSchedule,
    saveScheduleEdit,
  } = ctx;

  if (!selectedGroup) return null;

  const isProperty = selectedGroup.head.scheduleType === 'property';
  const cur = selectedGroup.head.currency || 'EGP';
  const curUnit = cur === 'EGP' ? text(c('جنيه', 'EGP')) : cur === 'KWD' ? text(c('د.ك', 'KWD')) : cur;
  const fmtCompact = (val: number | string) => {
    const n = typeof val === 'number' ? val : parseFlexibleNumber(val);
    const formatted = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: cur === 'KWD' ? 3 : 0,
      minimumFractionDigits: cur === 'KWD' ? 3 : 0,
    }).format(Number.isFinite(n) ? n : 0);
    return `${formatted} ${curUnit}`;
  };
  const areaVal = selectedGroup.head.area || linkedProperty?.area || '';
  const areaNum = parseFlexibleNumber(areaVal || 0);
  const rawPricePerMeter = parseFlexibleNumber(selectedGroup.head.pricePerMeter || linkedProperty?.pricePerMeter || 0);
  const effectivePricePerMeter =
    rawPricePerMeter > 0 ? rawPricePerMeter : areaNum > 0 && propertyValue > 0 ? propertyValue / areaNum : 0;
  const downPaid = (selectedPropertyFinancials?.downPaymentPaid ?? 0) > 0;
  const downDateVal = selectedGroup.head.downPaymentDate || linkedProperty?.downPaymentDate || '';
  const downMethodVal = selectedGroup.head.downPaymentPaymentMethod || linkedProperty?.downPaymentPaymentMethod || '';
  const paymentMethodLabels: Record<string, string> = {
    cash: text(c('كاش', 'Cash')),
    warba_bank: text(c('بنك وربة', 'Warba Bank')),
    burgan_bank: text(c('بنك برقان', 'Burgan Bank')),
    warba_visa: text(c('فيزا وربة', 'Warba Visa')),
    kfh_visa: text(c('فيزا بيت التمويل', 'KFH Visa')),
    qnb_bank: text(c('بنك QNB', 'QNB Bank')),
    bank: text(c('تحويل بنكي (قديم)', 'Legacy bank transfer')),
    card: text(c('بطاقة (قديمة)', 'Legacy card')),
    visa: 'Visa (legacy)',
  };
  const displayPaymentMethod = (method: string) => paymentMethodLabels[method] || method;
  const downNotesVal = selectedGroup.head.downPaymentNotes || linkedProperty?.downPaymentNotes || '';
  const maintDateVal = selectedGroup.head.maintenanceDate || linkedProperty?.maintenanceDate || '';
  const maintStatusVal = selectedGroup.head.maintenanceDepositStatus || linkedProperty?.maintenanceDepositStatus || 'upcoming';
  const ownerShare = selectedGroup.ownerShare;
  const ownershipPct = selectedGroup.ownershipPercent;
  const isSharedAsset = ownerShare < 0.9999;
  const ownerPropertyValue = sumMoneyValues([propertyValue * ownerShare]);
  const ownerTotalPropertyCost = selectedPropertyFinancials
    ? selectedPropertyFinancials.ownerTotalCost
    : sumMoneyValues([totalPropertyCost * ownerShare]);
  const ownerDownPaymentAmount = sumMoneyValues([downPaymentAmount * ownerShare]);
  const ownerMaintenanceDepositAmount = sumMoneyValues([maintenanceDepositAmount * ownerShare]);
  const ownerAdminFeesAmount = sumMoneyValues([adminFeesAmount * ownerShare]);
  const ownerInsuranceFeeAmount = sumMoneyValues([insuranceFeeAmount * ownerShare]);
  const headlineValue = isProperty ? ownerPropertyValue : selectedGroup.ownerTotalAmount;
  const paidValue = isProperty
    ? selectedPropertyFinancials
      ? selectedPropertyFinancials.ownerTotalPaid
      : sumMoneyValues([propertyPaidAmount * ownerShare])
    : selectedGroup.ownerPaidAmount;
  const remainingValue = isProperty
    ? selectedPropertyFinancials
      ? selectedPropertyFinancials.ownerLiability
      : Math.max(0, ownerTotalPropertyCost - paidValue)
    : Math.max(0, sumMoneyValues([selectedGroup.ownerTotalAmount, -selectedGroup.ownerPaidAmount]));
  const totalBaseForPct = isProperty ? Math.max(1, ownerTotalPropertyCost) : Math.max(1, selectedGroup.ownerTotalAmount);
  const completionPct = Math.min(100, Math.round((paidValue / totalBaseForPct) * 100));
  const hasAreaInTitle = Boolean(areaVal) && selectedScheduleTitle.includes(String(areaVal));
  const heroHeading =
    areaVal && isProperty && !hasAreaInTitle
      ? `${text(c('تفاصيل الجدول — ', 'Schedule details — '))}${selectedScheduleTitle} – ${areaVal} ${text(c('م²', 'm²'))}`
      : `${text(c('تفاصيل الجدول — ', 'Schedule details — '))}${selectedScheduleTitle}`;

  const todayIso = today();
  const hasExplicitMaintenanceRow = selectedGroup.rows.some(r => r.rowType === 'maintenance');
  const rawLedgerRows = [
    ...(isProperty && downPaymentAmount > 0
      ? [
          {
            id: '__down-payment__',
            title: text(c('مقدم العقار', 'Property down payment')),
            amount: String(downPaymentAmount),
            currency: cur,
            date: downDateVal,
            status: downPaid ? 'paid' : 'upcoming',
            paidDate: downPaid ? downDateVal : '',
            paymentMethod: downMethodVal,
            kind: 'down',
          },
        ]
      : []),
    ...(isProperty && adminFeesAmount > 0
      ? [
          {
            id: '__admin-fees__',
            title: text(c('المصاريف الإدارية للعقار', 'Property administrative fees')),
            amount: String(adminFeesAmount),
            currency: cur,
            date: selectedGroup.head.adminFeesDate || linkedProperty?.adminFeesDate || selectedGroup.head.date,
            status: adminFeesIsPaid ? 'paid' : 'upcoming',
            paidDate: adminFeesIsPaid ? selectedGroup.head.adminFeesDate || linkedProperty?.adminFeesDate || selectedGroup.head.date : '',
            paymentMethod: selectedGroup.head.accountName || '',
            kind: 'property-charge',
          },
        ]
      : []),
    ...(isProperty && insuranceFeeAmount > 0
      ? [
          {
            id: '__insurance-fee__',
            title: text(c('تأمين العقار', 'Property insurance')),
            amount: String(insuranceFeeAmount),
            currency: cur,
            date: selectedGroup.head.insuranceDate || linkedProperty?.insuranceDate || selectedGroup.head.date,
            status: insuranceIsPaid ? 'paid' : 'upcoming',
            paidDate: insuranceIsPaid ? selectedGroup.head.insuranceDate || linkedProperty?.insuranceDate || selectedGroup.head.date : '',
            paymentMethod: selectedGroup.head.accountName || '',
            kind: 'property-charge',
          },
        ]
      : []),
    ...selectedGroup.rows
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(row => ({ ...row, kind: row.rowType === 'maintenance' ? 'maintenance-row' : 'installment' })),
    ...(isProperty && maintenanceDepositAmount > 0 && !hasExplicitMaintenanceRow
      ? [
          {
            id: '__maintenance-deposit__',
            title: text(c('وديعة الصيانة', 'Maintenance deposit')),
            amount: String(maintenanceDepositAmount),
            currency: cur,
            date: maintDateVal,
            status: maintStatusVal,
            paidDate: maintStatusVal === 'paid' ? maintDateVal : '',
            paymentMethod: '',
            kind: 'maintenance',
          },
        ]
      : []),
  ] as (RecordItem & { kind: string })[];

  let unitRunningRemaining = isProperty ? ownerPropertyValue : selectedGroup.ownerTotalAmount;
  const computedRows = rawLedgerRows
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .map((row, index) => {
      const isMaintenance = row.kind === 'maintenance' || row.kind === 'maintenance-row';
      const isExtraCharge = row.kind === 'property-charge';
      const isInstallmentRow = row.kind === 'installment' || row.kind === 'maintenance-row';
      const fullAmount = parseFlexibleNumber(row.amount);
      const ownerState = isInstallmentRow
        ? computeInstallmentPaymentState(row as unknown as FinanceRecord, ownerShare, todayIso, workspaceSalaryDay)
        : null;
      const amount = ownerState ? ownerState.ownerAmount : sumMoneyValues([fullAmount * ownerShare]);
      const ownerPaid = ownerState ? ownerState.ownerPaid : row.status === 'paid' ? amount : 0;
      const ownerRemaining = ownerState ? ownerState.ownerRemaining : row.status === 'paid' ? 0 : amount;
      const partnerRemaining = ownerState ? ownerState.partnerRemaining : 0;
      const isPaid = ownerState ? ownerState.isOwnerPaid : row.status === 'paid';
      const isFullyPaid = ownerState ? ownerState.isFullyPaid : isPaid;
      const isPartial = ownerState ? ownerState.isOwnerPartial : false;
      const isOverdue = !isPaid && !isPartial && Boolean(row.date) && row.date < todayIso;
      let remainingAfter: number;
      if (isProperty && (isMaintenance || isExtraCharge)) {
        remainingAfter = isPaid ? 0 : ownerRemaining;
      } else {
        unitRunningRemaining = Math.max(0, Math.round((unitRunningRemaining - amount) * 1000) / 1000);
        remainingAfter = unitRunningRemaining;
      }
      return {
        row,
        index,
        amount,
        fullAmount,
        ownerPaid,
        ownerRemaining,
        partnerRemaining,
        remainingAfter,
        isPaid,
        isFullyPaid,
        isPartial,
        isOverdue,
        isMaintenance,
        isExtraCharge,
      };
    });
  const paidRowsCount = computedRows.filter(item => item.isPaid).length;
  const unpaidRowsCount = computedRows.length - paidRowsCount;
  const filteredRows = computedRows.filter(item =>
    ledgerFilter === 'all' ? true : ledgerFilter === 'paid' ? item.isPaid : !item.isPaid
  );
  const displayedAmountTotal = filteredRows.reduce((sum, item) => sum + item.amount, 0);
  const closingRemaining = filteredRows.reduce((sum, item) => sum + (item.isPaid ? 0 : item.ownerRemaining), 0);

  return (
    <section className="sch-page" dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sch-hero">
        <div className="sch-hero-arch" aria-hidden="true" />
        <div className="sch-hero-top">
          <button type="button" className="sch-back-btn" onClick={() => setSelectedScheduleId(null)}>
            {text(c('← رجوع للجداول', '← Back'))}
          </button>
          <div className="sch-hero-edit-group">
            <button type="button" className="sch-chip-btn" onClick={() => openEditSchedule(selectedGroup)}>
              <Pencil size={13} />
              <span>{text(c('تعديل الجدول', 'Edit'))}</span>
            </button>
            <button type="button" className="sch-chip-btn" onClick={() => addInstallmentToSchedule(selectedGroup)}>
              <Plus size={13} />
              <span>{text(c('إضافة قسط', 'Add row'))}</span>
            </button>
          </div>
        </div>
        <h1 className="sch-hero-title">{heroHeading}</h1>
        <div className="sch-hero-exports">
          <button type="button" className="sch-export-btn" onClick={() => void exportScheduleExcel()}>
            {text(c('تصدير Excel', 'Export Excel'))}
          </button>
          <button type="button" className="sch-export-btn" onClick={() => void exportSchedulePdf()}>
            {text(c('تصدير PDF', 'Export PDF'))}
          </button>
        </div>
      </header>

      {notice && (
        <p className="aw-notice" role="status">
          {notice}
        </p>
      )}

      {isSharedAsset && (
        <div className="sch-share-banner" role="note">
          <strong>{text(c(`نسبة ملكيتك ${ownershipPct}%`, `Your ownership share: ${ownershipPct}%`))}</strong>
          <span>
            {text(
              c(
                `جميع الأقساط والإجماليات المعروضة محسوبة حسب نصيبك فقط${linkedProperty?.partnerName ? ` (الشريك: ${linkedProperty.partnerName})` : ''}. إجمالي قيمة الجدول كامل (100%): ${fmtCompact(isProperty ? totalPropertyCost : selectedGroup.totalAmount)}.`,
                `All displayed installments and totals reflect your ${ownershipPct}% share only${linkedProperty?.partnerName ? ` (Partner: ${linkedProperty.partnerName})` : ''}. Full 100% total: ${fmtCompact(isProperty ? totalPropertyCost : selectedGroup.totalAmount)}.`
              )
            )}
          </span>
        </div>
      )}

      <section className="sch-kpi-row" aria-label={text(c('ملخص الجدول', 'Schedule summary'))}>
        <article className="sch-kpi-card is-remaining">
          <span>{text(c(isSharedAsset ? 'المتبقي من نصيبك' : 'المتبقي', isSharedAsset ? 'Your remaining' : 'Remaining'))}</span>
          <strong>{fmtCompact(remainingValue)}</strong>
        </article>
        <article className="sch-kpi-card is-paid">
          <span>{text(c(isSharedAsset ? 'المدفوع من نصيبك' : 'المدفوع', isSharedAsset ? 'Your paid share' : 'Paid'))}</span>
          <strong>{fmtCompact(paidValue)}</strong>
        </article>
        <article className="sch-kpi-card is-total">
          <span>
            {text(
              c(
                isProperty
                  ? isSharedAsset
                    ? 'نصيبك دون الوديعة'
                    : 'قيمة الشقة دون الوديعة'
                  : isSharedAsset
                    ? 'إجمالي نصيبك'
                    : 'إجمالي الجدول',
                isProperty
                  ? isSharedAsset
                    ? 'Your share (excl. dep.)'
                    : 'Unit value (excl. deposit)'
                  : isSharedAsset
                    ? 'Your share total'
                    : 'Schedule total'
              )
            )}
          </span>
          <strong>{fmtCompact(headlineValue)}</strong>
        </article>
      </section>

      {isProperty && (
        <section className="sch-section-card sch-property-box">
          <div className="sch-section-head">
            <h2>{text(c('بيانات العقار', 'Property details'))}</h2>
            <button type="button" className="sch-head-edit-link" onClick={() => openEditSchedule(selectedGroup)}>
              <Pencil size={12} />
              <span>{text(c('تعديل', 'Edit'))}</span>
            </button>
          </div>
          <div className="sch-property-grid">
            <div className="sch-specs-card">
              <div className="sch-specs-group">
                <div className="sch-spec-row">
                  <span>{text(c('المساحة', 'Area'))}</span>
                  <strong>{areaVal ? `${areaVal} ${text(c('م²', 'm²'))}` : '—'}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? 'نصيبك من الشقة دون الوديعة' : 'قيمة الشقة دون الوديعة',
                        isSharedAsset ? 'Your unit share excl. deposit' : 'Unit price excl. deposit'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(ownerPropertyValue)}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>{text(c('سعر المتر دون الوديعة', 'Price per m²'))}</span>
                  <strong>{effectivePricePerMeter > 0 ? fmtCompact(effectivePricePerMeter) : '—'}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? 'نصيبك من وديعة الصيانة' : 'وديعة الصيانة',
                        isSharedAsset ? 'Your maintenance deposit' : 'Maintenance deposit'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(ownerMaintenanceDepositAmount)}</strong>
                </div>
                {ownerAdminFeesAmount > 0 && (
                  <div className="sch-spec-row">
                    <span>{text(c('المصاريف الإدارية', 'Admin fees'))}</span>
                    <strong>{fmtCompact(ownerAdminFeesAmount)}</strong>
                  </div>
                )}
                {ownerInsuranceFeeAmount > 0 && (
                  <div className="sch-spec-row">
                    <span>{text(c('رسوم التأمين', 'Insurance fee'))}</span>
                    <strong>{fmtCompact(ownerInsuranceFeeAmount)}</strong>
                  </div>
                )}
                <div className="sch-spec-row is-bold">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? 'إجمالي نصيبك شامل الوديعة' : 'الإجمالي شامل الوديعة',
                        isSharedAsset ? 'Your total incl. deposit' : 'Total incl. deposit'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(ownerTotalPropertyCost)}</strong>
                </div>
                {isSharedAsset && (
                  <div className="sch-spec-row">
                    <span>{text(c('قيمة الشقة كاملة (100%)', 'Full unit total (100%)'))}</span>
                    <strong>{fmtCompact(totalPropertyCost)}</strong>
                  </div>
                )}
              </div>
              <div className="sch-specs-divider" />
              <div className="sch-specs-group">
                <div className="sch-spec-row">
                  <span>
                    {text(c(isSharedAsset ? 'نصيبك من المقدم' : 'المقدم', isSharedAsset ? 'Your down payment' : 'Down payment'))}
                  </span>
                  <strong>{fmtCompact(ownerDownPaymentAmount)}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>{text(c('حالة المقدم', 'Down payment status'))}</span>
                  <strong>{downPaid ? text(c('مدفوع', 'Paid')) : text(c('متوقع', 'Upcoming'))}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>{text(c('تاريخ دفع المقدم', 'Down payment date'))}</span>
                  <strong dir="ltr">{downDateVal || '—'}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>{text(c('تاريخ وديعة الصيانة', 'Maintenance date'))}</span>
                  <strong dir="ltr">{maintDateVal || '—'}</strong>
                </div>
                {isSharedAsset && (
                  <div className="sch-spec-row">
                    <span>{text(c('نسبة ملكيتك', 'Your ownership'))}</span>
                    <strong>
                      {ownershipPct}%{linkedProperty?.partnerName ? ` · ${linkedProperty.partnerName}` : ''}
                    </strong>
                  </div>
                )}
              </div>
            </div>

            <div className="sch-side-stack">
              <div className="sch-progress-card">
                <div className="sch-progress-head">
                  <span>{text(c('نسبة السداد', 'Payment progress'))}</span>
                  <strong>{completionPct}%</strong>
                </div>
                <div className="sch-progress-track">
                  <div className="sch-progress-fill" style={{ width: `${completionPct}%` }} />
                </div>
                <div className="sch-progress-meta">
                  <div>
                    <small>{text(c('المدفوع', 'Paid'))}</small>
                    <strong>
                      {paidRowsCount} / {computedRows.length}
                    </strong>
                  </div>
                  <div>
                    <small>{text(c('المتبقي', 'Unpaid'))}</small>
                    <strong>{unpaidRowsCount}</strong>
                  </div>
                  <div>
                    <small>{text(c('الحساب', 'Account'))}</small>
                    <strong>{selectedGroup.head.accountName || text(c('غير مربوط', 'Unlinked'))}</strong>
                  </div>
                </div>
              </div>

              <div className="sch-downpayment-card">
                <div className="sch-dp-banner">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? `نصيبك من المقدم (${ownershipPct}%)` : 'المقدم',
                        isSharedAsset ? `Your down payment (${ownershipPct}%)` : 'Down payment'
                      )
                    )}
                  </span>
                  <strong dir="ltr">
                    {cur} {new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 3 : 0 }).format(ownerDownPaymentAmount)}
                  </strong>
                </div>
                <div className="sch-dp-grid">
                  <div className="sch-dp-cell">
                    <span>{text(c('تاريخ دفع المقدم', 'Down payment date'))}</span>
                    <strong dir="ltr">{downDateVal || '—'}</strong>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('حالة المقدم', 'Status'))}</span>
                    <button
                      type="button"
                      className={'sch-status-pill ' + (downPaid ? 'is-paid' : 'is-unpaid')}
                      onClick={() => openEditSchedule(selectedGroup)}
                    >
                      {downPaid ? text(c('مدفوع ✓', 'Paid ✓')) : text(c('غير مدفوع', 'Unpaid'))}
                    </button>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('طريقة دفع المقدم', 'Payment method'))}</span>
                    <strong>{downMethodVal ? displayPaymentMethod(downMethodVal) : text(c('غير محدد', 'Not specified'))}</strong>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('ملاحظات المقدم', 'Notes'))}</span>
                    <strong className={downNotesVal ? '' : 'is-muted'}>{downNotesVal || text(c('لا توجد', 'None'))}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {selectedGroup.head.scheduleType === 'association' && (
        <section className="sch-section-card sch-assoc-box">
          <div className="sch-section-head">
            <h2>{text(c('بيانات الجمعية', 'Association details'))}</h2>
          </div>
          <p className="sch-assoc-meta">
            {text(c('عدد الأشهر: ', 'Months: '))}
            {selectedGroup.head.associationMonths || selectedGroup.rows.length} · {text(c('من ', 'From '))}
            {selectedGroup.head.associationStart || '—'} · {text(c('إلى ', 'to '))}
            {selectedGroup.head.associationEnd || '—'}
          </p>
        </section>
      )}

      <section className="sch-section-card sch-ledger-card">
        <div className="sch-section-head sch-ledger-head">
          <h2>{text(c('جدول الأقساط والتحصيل', 'Installment & collection ledger'))}</h2>
          <div className="sch-ledger-filters" role="group" aria-label={text(c('تصفية الأقساط', 'Filter installments'))}>
            <button type="button" className={ledgerFilter === 'all' ? 'is-active' : ''} onClick={() => setLedgerFilter('all')}>
              {text(c('الكل', 'All'))} ({computedRows.length})
            </button>
            <button type="button" className={ledgerFilter === 'unpaid' ? 'is-active' : ''} onClick={() => setLedgerFilter('unpaid')}>
              {text(c('المتبقي', 'Unpaid'))} ({unpaidRowsCount})
            </button>
            <button type="button" className={ledgerFilter === 'paid' ? 'is-active' : ''} onClick={() => setLedgerFilter('paid')}>
              {text(c('المدفوع', 'Paid'))} ({paidRowsCount})
            </button>
          </div>
        </div>

        <div className="sch-table-wrap">
          <table className="sch-table" dir={rtl ? 'rtl' : 'ltr'}>
            <colgroup>
              <col className="sch-col-num" />
              <col className="sch-col-date" />
              <col className="sch-col-amt" />
              <col className="sch-col-stat" />
              <col className="sch-col-rem" />
            </colgroup>
            <thead>
              <tr>
                <th>#</th>
                <th>{text(c('تاريخ القسط', 'Due date'))}</th>
                <th>{text(c(`المبلغ (${curUnit})`, `Amount (${curUnit})`))}</th>
                <th>{text(c('الحالة وتفاصيل الدفع', 'Status & payment'))}</th>
                <th>{text(c(isProperty ? 'المتبقي من الشقة' : 'المتبقي', isProperty ? 'Unit remaining' : 'Remaining'))}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length ? (
                filteredRows.map(
                  ({
                    row,
                    index,
                    amount,
                    fullAmount,
                    ownerPaid,
                    ownerRemaining,
                    partnerRemaining,
                    remainingAfter,
                    isPaid,
                    isFullyPaid,
                    isPartial,
                    isOverdue,
                    isMaintenance,
                  }) => {
                    const rowKind = row.kind;
                    const typeLabel =
                      rowKind === 'down'
                        ? text(c('مقدم', 'Down'))
                        : rowKind === 'maintenance' || rowKind === 'maintenance-row'
                          ? text(c('وديعة', 'Dep.'))
                          : row.rowType === 'annual'
                            ? text(c('سنوي', 'Annual'))
                            : text(c('قسط', 'Inst.'));
                    const paymentDetailParts = [
                      row.paymentMethod ? (rtl ? `مع ${displayPaymentMethod(row.paymentMethod)}` : displayPaymentMethod(row.paymentMethod)) : '',
                      row.paidDate || (isPaid ? row.date : ''),
                    ].filter(Boolean);
                    const partialNote = isPartial
                      ? text(
                          c(
                            `مدفوع ${fmtCompact(ownerPaid)} · متبقي ${fmtCompact(ownerRemaining)}`,
                            `Paid ${fmtCompact(ownerPaid)} · Rem. ${fmtCompact(ownerRemaining)}`
                          )
                        )
                      : '';
                    const partnerDueNote =
                      isSharedAsset && isPaid && !isFullyPaid && partnerRemaining > 0.0005
                        ? text(c(`متبقي على الشريك: ${fmtCompact(partnerRemaining)}`, `Partner rem.: ${fmtCompact(partnerRemaining)}`))
                        : '';
                    const paymentNote = isPartial
                      ? partialNote
                      : [isPaid ? paymentDetailParts.join(' - ') : '', partnerDueNote].filter(Boolean).join(' · ');
                    const handleEditRow = () => {
                      if (rowKind === 'installment' || rowKind === 'maintenance-row') openEdit(row);
                      else openEditSchedule(selectedGroup);
                    };

                    return (
                      <tr key={row.id} className={isPaid ? 'is-paid' : isOverdue ? 'is-overdue' : ''}>
                        <td className="sch-td-num">
                          <button type="button" className="sch-row-num-btn" onClick={handleEditRow} title={text(c('اضغط للتعديل', 'Tap to edit'))}>
                            <span>
                              {index + 1} ({typeLabel})
                            </span>
                            <Pencil size={10} className="sch-inline-pencil" />
                          </button>
                        </td>
                        <td className="sch-td-date" onClick={handleEditRow}>
                          <span dir="ltr">{row.date || '—'}</span>
                        </td>
                        <td className="sch-td-amt" onClick={handleEditRow}>
                          <strong>{fmtCompact(amount)}</strong>
                          {isSharedAsset && fullAmount > amount + 0.005 && (
                            <small className="sch-amt-sub">{text(c(`من ${fmtCompact(fullAmount)}`, `of ${fmtCompact(fullAmount)}`))}</small>
                          )}
                        </td>
                        <td className="sch-td-stat">
                          <div className="sch-stat-stack">
                            {rowKind === 'maintenance' || rowKind === 'down' ? (
                              <button
                                type="button"
                                className={'sch-status-pill ' + (isPaid ? 'is-paid' : 'is-unpaid')}
                                onClick={() => openEditSchedule(selectedGroup)}
                              >
                                {isPaid ? text(c('تم الدفع ✓', 'Paid ✓')) : text(c('مستحق', 'Due'))}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={'sch-status-pill ' + (isPaid ? 'is-paid' : isOverdue ? 'is-overdue' : 'is-unpaid')}
                                onClick={() => togglePaid(row.id)}
                              >
                                {isPaid
                                  ? text(
                                      c(
                                        isSharedAsset && !isFullyPaid ? 'تم الدفع (حصتك) ✓' : 'تم الدفع ✓',
                                        isSharedAsset && !isFullyPaid ? 'Paid (your share) ✓' : 'Paid ✓'
                                      )
                                    )
                                  : isPartial
                                    ? text(c('مدفوع جزئياً', 'Partial'))
                                    : isOverdue
                                      ? text(c('متأخر', 'Overdue'))
                                      : text(c('مستحق', 'Due'))}
                              </button>
                            )}
                            {isOverdue && rowKind !== 'maintenance' && rowKind !== 'down' && (
                              <button
                                type="button"
                                className="sch-reschedule-link"
                                onClick={e => {
                                  e.stopPropagation();
                                  openEdit(row);
                                }}
                              >
                                <CalendarDays size={11} />
                                <span>{text(c('تغيير التاريخ', 'Change date'))}</span>
                              </button>
                            )}
                            {paymentNote && <small className="sch-paid-note">{paymentNote}</small>}
                          </div>
                        </td>
                        <td className="sch-td-rem" onClick={handleEditRow}>
                          {isMaintenance ? (
                            isPaid ? (
                              <span className="sch-settled">{text(c('مسددة', 'Settled'))}</span>
                            ) : (
                              <div className="sch-maint-rem-stack">
                                <strong>{fmtCompact(ownerRemaining)}</strong>
                                <small className="sch-maint-rem-sub">{text(c('وديعة صيانة', 'Maintenance'))}</small>
                              </div>
                            )
                          ) : remainingAfter > 0 ? (
                            <strong>{fmtCompact(remainingAfter)}</strong>
                          ) : (
                            <span className="sch-settled">{text(c('مكتمل', 'Settled'))}</span>
                          )}
                        </td>
                      </tr>
                    );
                  }
                )
              ) : (
                <tr>
                  <td colSpan={5} className="sch-empty-td">
                    <p>
                      {ledgerFilter === 'paid'
                        ? text(c('لا توجد أقساط مدفوعة بعد.', 'No paid installments yet.'))
                        : text(c('تم سداد جميع الأقساط في هذا الجدول.', 'All installments in this schedule are paid.'))}
                    </p>
                    <button type="button" className="aw-secondary" onClick={() => setLedgerFilter('all')}>
                      {text(c('عرض كل البنود', 'Show all'))}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2} className="sch-foot-label">
                    {text(c(`الإجمالي (${filteredRows.length})`, `Total (${filteredRows.length})`))}
                  </td>
                  <td className="sch-td-amt">
                    <strong>{fmtCompact(displayedAmountTotal)}</strong>
                  </td>
                  <td className="sch-foot-meta">
                    {text(c(`${paidRowsCount} مدفوع · ${unpaidRowsCount} متبقي`, `${paidRowsCount} paid · ${unpaidRowsCount} unpaid`))}
                  </td>
                  <td className="sch-td-rem">
                    {closingRemaining > 0 ? (
                      <strong>{fmtCompact(closingRemaining)}</strong>
                    ) : (
                      <span className="sch-settled">{text(c('مكتمل', 'Settled'))}</span>
                    )}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {modal && (
        <div
          className="aw-backdrop"
          role="presentation"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setModal(false);
          }}
        >
          <form className="aw-modal" onSubmit={save} dir={rtl ? 'rtl' : 'ltr'}>
            <header>
              <div>
                <span className="aw-eyebrow">{text(c('تعديل قسط', 'EDIT PAYMENT'))}</span>
                <h2>{draft.title}</h2>
              </div>
              <button type="button" onClick={() => setModal(false)} aria-label={text(c('إغلاق', 'Close'))}>
                <X size={20} />
              </button>
            </header>
            <label>
              {text(c('اسم الالتزام', 'Item name'))}
              <input required value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <div className="aw-form-grid">
              <label>
                {text(c('قيمة القسط', 'Amount'))}
                <input type="text" inputMode="decimal" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} />
              </label>
              <label>
                {text(c('العملة', 'Currency'))}
                <select value={draft.currency} onChange={e => setDraft({ ...draft, currency: e.target.value })}>
                  {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="aw-form-grid">
              <label>
                {text(c('تاريخ الاستحقاق (تغيير موعد السداد)', 'Due date (reschedule)'))}
                <input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} />
              </label>
              {selectedGroup.head.scheduleType === 'property' && (
                <label>
                  {text(c('نوع البند', 'Row type'))}
                  <select
                    value={draft.rowType || 'regular'}
                    onChange={e => setDraft({ ...draft, rowType: e.target.value as 'regular' | 'annual' | 'maintenance' })}
                  >
                    <option value="regular">{text(c('قسط عادي', 'Regular installment'))}</option>
                    <option value="annual">{text(c('قسط سنوي', 'Annual installment'))}</option>
                    <option value="maintenance">{text(c('وديعة صيانة', 'Maintenance deposit'))}</option>
                  </select>
                </label>
              )}
            </div>
            <div className="aw-form-grid">
              <label>
                {text(c('تاريخ الدفع الفعلي', 'Actual payment date'))}
                <input type="date" value={draft.paidDate || ''} onChange={e => setDraft({ ...draft, paidDate: e.target.value })} />
              </label>
              <label>
                {text(c('طريقة الدفع', 'Payment method'))}
                <select value={draft.paymentMethod || ''} onChange={e => setDraft({ ...draft, paymentMethod: e.target.value })}>
                  <option value="">{text(c('غير محدد', 'Not specified'))}</option>
                  {draft.currency === 'EGP' ? (
                    <option value="qnb_bank">{text(c('بنك QNB', 'QNB Bank'))}</option>
                  ) : (
                    <>
                      <option value="cash">{text(c('كاش', 'Cash'))}</option>
                      <option value="warba_bank">{text(c('بنك وربة', 'Warba Bank'))}</option>
                      <option value="burgan_bank">{text(c('بنك برقان', 'Burgan Bank'))}</option>
                      <option value="warba_visa">{text(c('فيزا وربة', 'Warba Visa'))}</option>
                      <option value="kfh_visa">{text(c('فيزا بيت التمويل', 'KFH Visa'))}</option>
                    </>
                  )}
                  {draft.paymentMethod && !['cash', 'warba_bank', 'burgan_bank', 'warba_visa', 'kfh_visa', 'qnb_bank'].includes(draft.paymentMethod) && (
                    <option value={draft.paymentMethod}>{draft.paymentMethod === 'bank' ? text(c('تحويل بنكي (قديم)', 'Legacy bank transfer')) : draft.paymentMethod === 'card' ? text(c('بطاقة (قديمة)', 'Legacy card')) : draft.paymentMethod === 'visa' ? 'Visa (legacy)' : draft.paymentMethod}</option>
                  )}
                </select>
              </label>
            </div>
            <label>
              {text(c('البيان / مرتبط بـ', 'Description / Related to'))}
              <input value={draft.related || ''} onChange={e => setDraft({ ...draft, related: e.target.value })} />
            </label>
            <label>
              {text(c('ملاحظات', 'Notes'))}
              <textarea rows={3} value={draft.details || ''} onChange={e => setDraft({ ...draft, details: e.target.value })} />
            </label>
            <p className="aw-footnote">
              {text(
                c(
                  'تغيير تاريخ الاستحقاق لتاريخ قادم يزيل حالة التأخير تلقائياً. أما تسجيل السداد فيتم من زر الحالة في الجدول.',
                  'Moving the due date to a future date clears overdue status automatically. Use the table status button to record payment.'
                )
              )}
            </p>
            <footer>
              {editing && (
                <button
                  type="button"
                  className="aw-secondary"
                  onClick={() => {
                    setModal(false);
                    remove(editing);
                  }}
                >
                  <Trash2 size={14} />
                  <span>{text(c('حذف القسط', 'Delete row'))}</span>
                </button>
              )}
              <button type="button" className="aw-secondary" onClick={() => setModal(false)}>
                {text(c('إلغاء', 'Cancel'))}
              </button>
              <button type="submit" className="aw-primary">
                <Check size={16} />
                {text(c('حفظ', 'Save'))}
              </button>
            </footer>
          </form>
        </div>
      )}

      {editingSchedule &&
        (() => {
          const scheduleRowsForEdit = (all.installments ?? [])
            .filter(row => (row.scheduleId ?? row.id) === editingSchedule.id)
            .slice()
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
          const editCur = editingSchedule.currency || 'EGP';
          const fmtEditRowOption = (row: RecordItem, idx: number) => {
            const amt = new Intl.NumberFormat('en-US', { maximumFractionDigits: editCur === 'KWD' ? 3 : 0 }).format(
              parseFlexibleNumber(row.amount || 0)
            );
            const st = row.status === 'paid' ? text(c('مدفوع', 'Paid')) : text(c('متبقي', 'Unpaid'));
            return `#${idx + 1} · ${row.date || '—'} · ${amt} ${editCur} (${st})`;
          };
          const editAreaNum = parseFlexibleNumber(editingSchedule.area || 0);
          const autoPpmPreview = editAreaNum > 0 && propertyValue > 0 ? Math.round(propertyValue / editAreaNum) : 0;
          return (
            <div
              className="aw-backdrop"
              role="presentation"
              onMouseDown={e => {
                if (e.target === e.currentTarget) setEditingSchedule(null);
              }}
            >
              <form className="aw-modal" onSubmit={saveScheduleEdit} dir={rtl ? 'rtl' : 'ltr'}>
                <header>
                  <div>
                    <span className="aw-eyebrow">{text(c('تعديل الجدول', 'EDIT SCHEDULE'))}</span>
                    <h2>{editingSchedule.title || text(c('تعديل جدول الأقساط', 'Edit installment schedule'))}</h2>
                  </div>
                  <button type="button" onClick={() => setEditingSchedule(null)} aria-label={text(c('إغلاق', 'Close'))}>
                    <X size={20} />
                  </button>
                </header>
                <label>
                  {text(c('اسم الجدول / العقار', 'Schedule / property name'))}
                  <input required value={editingSchedule.title} onChange={e => setEditingSchedule({ ...editingSchedule, title: e.target.value })} />
                </label>
                <div className="aw-form-grid">
                  <label>
                    {text(c('نوع الجدول', 'Schedule type'))}
                    <select
                      value={editingSchedule.scheduleType}
                      onChange={e => {
                        const t = e.target.value as 'property' | 'association' | 'other';
                        setEditingSchedule({
                          ...editingSchedule,
                          scheduleType: t,
                          currency: t === 'association' ? 'EGP' : editingSchedule.currency,
                        });
                      }}
                    >
                      <option value="property">{text(c('شقة / عقار', 'Property'))}</option>
                      <option value="association">{text(c('جمعية', 'Association'))}</option>
                      <option value="other">{text(c('أقساط أخرى', 'Other installments'))}</option>
                    </select>
                  </label>
                  <label>
                    {text(c('العملة', 'Currency'))}
                    <select
                      value={editingSchedule.currency}
                      onChange={e => setEditingSchedule({ ...editingSchedule, currency: e.target.value, accountId: '' })}
                      disabled={editingSchedule.scheduleType === 'association'}
                    >
                      {['KWD', 'EGP', 'USD', 'SAR', 'AED', 'EUR', 'GBP'].map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  {text(c('حساب السداد / التحصيل (مصري أو كويتي — اختياري)', 'Funding / collection account (EGP or KWD — optional)'))}
                  <select value={editingSchedule.accountId} onChange={e => setEditingSchedule({ ...editingSchedule, accountId: e.target.value })}>
                    <option value="">{text(c('بدون ربط بحساب', 'No linked account'))}</option>
                    {(all.money ?? [])
                      .filter(row => (row.kind === 'bank' || row.kind === 'cash') && isCompatibleInstallmentAccount(row.currency, editingSchedule.currency))
                      .map(row => (
                        <option key={row.id} value={row.id}>
                          {row.title} · {row.currency}
                          {row.country === 'KW' ? ' · الكويت' : row.country === 'EG' ? ' · مصر' : ''}
                        </option>
                      ))}
                  </select>
                </label>
                {editingSchedule.scheduleType === 'property' && (
                  <>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المساحة (م²)', 'Area (m²)'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.area}
                          onChange={e => setEditingSchedule({ ...editingSchedule, area: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('سعر المتر دون الوديعة', 'Price per m² (excl. deposit)'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.pricePerMeter}
                          onChange={e => setEditingSchedule({ ...editingSchedule, pricePerMeter: e.target.value })}
                          placeholder={
                            autoPpmPreview > 0
                              ? text(
                                  c(
                                    `تلقائي: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`,
                                    `Auto: ${new Intl.NumberFormat('en-US').format(autoPpmPreview)}`
                                  )
                                )
                              : text(c('يُحسب تلقائياً من المساحة', 'Auto-calculated from area'))
                          }
                        />
                      </label>
                    </div>
                    <label>
                      {text(c('تحديد الدفعة المقدمة (المقدم)', 'Select down payment source'))}
                      <select
                        value={editingSchedule.downPaymentSourceRowId}
                        onChange={e => {
                          const rowId = e.target.value;
                          const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                          if (picked) {
                            setEditingSchedule({
                              ...editingSchedule,
                              downPaymentSourceRowId: rowId,
                              downPayment: String(parseFlexibleNumber(picked.amount || 0)),
                              downPaymentDate: picked.paidDate || picked.date || '',
                              downPaymentStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                              downPaymentPaymentMethod: picked.paymentMethod || editingSchedule.downPaymentPaymentMethod,
                            });
                          } else {
                            setEditingSchedule({ ...editingSchedule, downPaymentSourceRowId: '' });
                          }
                        }}
                      >
                        <option value="">{text(c('إدخال يدوي (أو تعديل المقدم الحالي)', 'Manual entry (or keep current)'))}</option>
                        {scheduleRowsForEdit
                          .filter(r => r.id !== editingSchedule.maintenanceSourceRowId)
                          .map((r, idx) => (
                            <option key={r.id} value={r.id}>
                              {text(c('من الجدول: ', 'From schedule: '))}
                              {fmtEditRowOption(r, idx)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('قيمة المقدم', 'Down payment'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.downPayment}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPayment: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة المقدم', 'Down payment status'))}
                        <select
                          value={editingSchedule.downPaymentStatus}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('متوقع / غير مدفوع', 'Upcoming / unpaid'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('تاريخ المقدم', 'Down payment date'))}
                        <input
                          type="date"
                          value={editingSchedule.downPaymentDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentDate: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('طريقة دفع المقدم', 'Down payment method'))}
                        <select
                          value={editingSchedule.downPaymentPaymentMethod}
                          onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentPaymentMethod: e.target.value })}
                        >
                          <option value="">{text(c('غير محدد', 'Not specified'))}</option>
                          {editingSchedule.currency === 'EGP' ? (
                            <option value="qnb_bank">{text(c('بنك QNB', 'QNB Bank'))}</option>
                          ) : (
                            <>
                              <option value="cash">{text(c('كاش', 'Cash'))}</option>
                              <option value="warba_bank">{text(c('بنك وربة', 'Warba Bank'))}</option>
                              <option value="burgan_bank">{text(c('بنك برقان', 'Burgan Bank'))}</option>
                              <option value="warba_visa">{text(c('فيزا وربة', 'Warba Visa'))}</option>
                              <option value="kfh_visa">{text(c('فيزا بيت التمويل', 'KFH Visa'))}</option>
                            </>
                          )}
                          {editingSchedule.downPaymentPaymentMethod && !['cash', 'warba_bank', 'burgan_bank', 'warba_visa', 'kfh_visa', 'qnb_bank'].includes(editingSchedule.downPaymentPaymentMethod) && (
                            <option value={editingSchedule.downPaymentPaymentMethod}>{editingSchedule.downPaymentPaymentMethod === 'bank' ? text(c('تحويل بنكي (قديم)', 'Legacy bank transfer')) : editingSchedule.downPaymentPaymentMethod === 'card' ? text(c('بطاقة (قديمة)', 'Legacy card')) : editingSchedule.downPaymentPaymentMethod === 'visa' ? 'Visa (legacy)' : editingSchedule.downPaymentPaymentMethod}</option>
                          )}
                        </select>
                      </label>
                    </div>
                    <label>
                      {text(c('ملاحظات المقدم', 'Down payment notes'))}
                      <input
                        value={editingSchedule.downPaymentNotes}
                        onChange={e => setEditingSchedule({ ...editingSchedule, downPaymentNotes: e.target.value })}
                        placeholder={text(c('ملاحظات اختيارية', 'Optional notes'))}
                      />
                    </label>
                    <label>
                      {text(c('تحديد وديعة الصيانة', 'Select maintenance deposit source'))}
                      <select
                        value={editingSchedule.maintenanceSourceRowId}
                        onChange={e => {
                          const rowId = e.target.value;
                          const picked = scheduleRowsForEdit.find(r => r.id === rowId);
                          if (picked) {
                            setEditingSchedule({
                              ...editingSchedule,
                              maintenanceSourceRowId: rowId,
                              maintenanceDeposit: String(parseFlexibleNumber(picked.amount || 0)),
                              maintenanceDate: picked.paidDate || picked.date || '',
                              maintenanceDepositStatus: picked.status === 'paid' ? 'paid' : 'upcoming',
                            });
                          } else {
                            setEditingSchedule({ ...editingSchedule, maintenanceSourceRowId: '' });
                          }
                        }}
                      >
                        <option value="">{text(c('إدخال يدوي (أو بدون ربط بصف)', 'Manual entry (not linked to a row)'))}</option>
                        {scheduleRowsForEdit
                          .filter(r => r.id !== editingSchedule.downPaymentSourceRowId)
                          .map((r, idx) => (
                            <option key={r.id} value={r.id}>
                              {text(c('من الجدول: ', 'From schedule: '))}
                              {fmtEditRowOption(r, idx)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('وديعة الصيانة', 'Maintenance deposit'))}
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingSchedule.maintenanceDeposit}
                          onChange={e => setEditingSchedule({ ...editingSchedule, maintenanceDeposit: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('تاريخ الوديعة', 'Maintenance date'))}
                        <input
                          type="date"
                          value={editingSchedule.maintenanceDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, maintenanceDate: e.target.value })}
                        />
                      </label>
                    </div>
                    <label>
                      {text(c('حالة الوديعة', 'Maintenance status'))}
                      <select
                        value={editingSchedule.maintenanceDepositStatus}
                        onChange={e => setEditingSchedule({ ...editingSchedule, maintenanceDepositStatus: e.target.value as 'paid' | 'upcoming' })}
                      >
                        <option value="upcoming">{text(c('متوقع / غير مدفوع', 'Upcoming / unpaid'))}</option>
                        <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                      </select>
                    </label>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('المصاريف الإدارية', 'Administrative fees'))}
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={editingSchedule.adminFees}
                          onChange={e => setEditingSchedule({ ...editingSchedule, adminFees: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('حالة الرسوم الإدارية', 'Administrative fees status'))}
                        <select
                          value={editingSchedule.adminFeesStatus}
                          onChange={e => setEditingSchedule({ ...editingSchedule, adminFeesStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم / غير مدفوع', 'Upcoming / unpaid'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('تاريخ الرسوم الإدارية', 'Administrative fees date'))}
                        <input
                          type="date"
                          value={editingSchedule.adminFeesDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, adminFeesDate: e.target.value })}
                        />
                      </label>
                      <label>
                        {text(c('رسوم التأمين', 'Insurance fee'))}
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={editingSchedule.insuranceFee}
                          onChange={e => setEditingSchedule({ ...editingSchedule, insuranceFee: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="aw-form-grid">
                      <label>
                        {text(c('حالة التأمين', 'Insurance status'))}
                        <select
                          value={editingSchedule.insuranceStatus}
                          onChange={e => setEditingSchedule({ ...editingSchedule, insuranceStatus: e.target.value as 'paid' | 'upcoming' })}
                        >
                          <option value="upcoming">{text(c('قادم / غير مدفوع', 'Upcoming / unpaid'))}</option>
                          <option value="paid">{text(c('مدفوع', 'Paid'))}</option>
                        </select>
                      </label>
                      <label>
                        {text(c('تاريخ التأمين', 'Insurance date'))}
                        <input
                          type="date"
                          value={editingSchedule.insuranceDate}
                          onChange={e => setEditingSchedule({ ...editingSchedule, insuranceDate: e.target.value })}
                        />
                      </label>
                    </div>
                  </>
                )}
                <label>
                  {text(c('تحديث قيمة كل الأقساط غير المدفوعة (اختياري)', 'Update all unpaid installments amount (optional)'))}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editingSchedule.unpaidAmountOverride}
                    onChange={e => setEditingSchedule({ ...editingSchedule, unpaidAmountOverride: e.target.value })}
                    placeholder={text(c('اتركه فارغاً للإبقاء على المبالغ الحالية', 'Leave empty to keep current amounts'))}
                  />
                </label>
                <footer>
                  <button type="button" className="aw-secondary" onClick={() => setEditingSchedule(null)}>
                    {text(c('إلغاء', 'Cancel'))}
                  </button>
                  <button type="submit" className="aw-primary">
                    <Check size={16} />
                    {text(c('حفظ التعديلات', 'Save changes'))}
                  </button>
                </footer>
              </form>
            </div>
          );
        })()}
    </section>
  );
}
