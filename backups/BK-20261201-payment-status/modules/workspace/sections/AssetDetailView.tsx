import { CalendarDays, Pencil, Plus } from 'lucide-react';
import { parseFlexibleNumber } from '../../../domain/money';
import {
  computeInstallmentOwnerAmounts,
  computePropertyFinancials,
  sumMoneyValues,
  type FinanceRecord,
} from '../../../domain/finance-selectors';
import { computeInstallmentPaymentState, computePropertyCompletionState } from '../../../domain/payment-sync';
import type { StyledExcelSheetSpec } from '../../../lib/styled-export';
import { c } from '../constants';
import { createAndShareTablePdf, currencyFormat, shareStyledExcel, today } from '../utils';
import type { RecordItem } from '../types';
import type { WorkspaceController } from '../hooks/useWorkspaceController';

export function AssetDetailView({ ctx }: { ctx: WorkspaceController }) {
  const {
    rtl,
    text,
    language,
    all,
    notice,
    setNotice,
    assetDetailRef,
    selectedAssetId,
    setSelectedAssetId,
    workspaceSalaryDay,
    ledgerFilter,
    setLedgerFilter,
    openEdit,
    openEditSchedule,
    addInstallmentToSchedule,
    setEditingLinkedInstallment,
    togglePaid,
  } = ctx;

  if (!selectedAssetId) return null;
  const asset = (all.wealth ?? []).find(item => item.id === selectedAssetId);
  if (!asset) return null;

  const isPropertyAsset = asset.assetType === 'property';
  const normalizedTitle = asset.title.trim().toLowerCase();
  const propertyScheduleRows = (all.installments ?? []).filter(row => !row.isDemo && row.scheduleType === 'property');
  const byAssetId = propertyScheduleRows.filter(row => row.assetId === asset.id);
  const linkedScheduleIds = new Set(byAssetId.map(row => row.scheduleId || row.id));
  const legacyTitleRows = propertyScheduleRows.filter(
    row =>
      !row.assetId &&
      ((row.related || '').trim().toLowerCase() === normalizedTitle || (row.title || '').trim().toLowerCase() === normalizedTitle)
  );
  const linkedRows = byAssetId.length
    ? propertyScheduleRows.filter(row => row.assetId === asset.id || linkedScheduleIds.has(row.scheduleId || row.id))
    : legacyTitleRows;
  const sortedLinkedRows = linkedRows.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const linkedHead = sortedLinkedRows[0];
  const linkedScheduleId = linkedHead ? (linkedHead.scheduleId ?? linkedHead.id) : '';
  const linkedGroup = linkedHead ? { id: linkedScheduleId, rows: sortedLinkedRows, head: linkedHead } : null;
  const propertyFinancials = computePropertyFinancials(asset as unknown as FinanceRecord, linkedRows as unknown as FinanceRecord[]);
  const ownershipPct = Math.max(0, Math.min(100, parseFlexibleNumber(asset.ownershipSharePercent ?? '100')));
  const share = ownershipPct / 100;
  const assetAmountNum = parseFlexibleNumber(asset.amount || 0);
  const ownerShareValue = assetAmountNum * share;
  const remaining = isPropertyAsset
    ? propertyFinancials.ownerLiability
    : linkedRows.length
      ? linkedRows.reduce((sum, row) => {
          const ownerRemaining = computeInstallmentOwnerAmounts(row as unknown as FinanceRecord, share).ownerRemaining;
          return sumMoneyValues([sum, ownerRemaining]);
        }, 0)
      : Math.max(0, parseFlexibleNumber(asset.liabilityAmount || 0)) * share;

  const cur = asset.currency || linkedHead?.currency || 'EGP';
  const curUnit = cur === 'EGP' ? text(c('جنيه', 'EGP')) : cur === 'KWD' ? text(c('د.ك', 'KWD')) : cur;
  const fmtCompact = (val: number | string) => {
    const n = typeof val === 'number' ? val : parseFlexibleNumber(val);
    const formatted = new Intl.NumberFormat('en-US', {
      maximumFractionDigits: cur === 'KWD' ? 3 : 0,
      minimumFractionDigits: cur === 'KWD' ? 3 : 0,
    }).format(Number.isFinite(n) ? n : 0);
    return `${formatted} ${curUnit}`;
  };

  const displayArea = asset.area || linkedHead?.area || '';
  const displayAreaNum = parseFlexibleNumber(displayArea || 0);
  const rawDisplayPpm = asset.pricePerMeter || linkedHead?.pricePerMeter || '';
  const effectivePricePerMeter =
    parseFlexibleNumber(rawDisplayPpm || 0) > 0
      ? parseFlexibleNumber(rawDisplayPpm)
      : displayAreaNum > 0 && propertyFinancials.propertyValue > 0
        ? propertyFinancials.propertyValue / displayAreaNum
        : 0;
  const displayPricePerMeter = effectivePricePerMeter > 0 ? String(Math.round(effectivePricePerMeter * 100) / 100) : '';

  const isSharedAsset = share < 0.9999;
  const propUnitVal = propertyFinancials.propertyValue;
  const propTotalCost =
    linkedRows.length > 0
      ? propertyFinancials.totalCost
      : sumMoneyValues([propUnitVal, propertyFinancials.maintenanceDeposit, propertyFinancials.adminFees, propertyFinancials.insuranceFee]);
  const propPaidVal = propertyFinancials.totalPaid;
  const propRemainingVal = linkedRows.length > 0 ? propertyFinancials.totalRemaining : Math.max(0, propTotalCost - propPaidVal);

  const displayUnitVal = isSharedAsset ? Math.round(propUnitVal * share * 1000) / 1000 : propUnitVal;
  const displayTotalCost = isSharedAsset ? propertyFinancials.ownerTotalCost : propTotalCost;
  const displayPaidVal = isSharedAsset ? propertyFinancials.ownerTotalPaid : propPaidVal;
  const displayRemainingVal = isSharedAsset ? propertyFinancials.ownerLiability : propRemainingVal;
  const completionPct = Math.min(100, Math.round((displayPaidVal / Math.max(1, displayTotalCost)) * 100));

  const downPaymentAmountVal = propertyFinancials.downPayment;
  const displayDownPaymentVal = Math.round(downPaymentAmountVal * share * 1000) / 1000;
  const downPaidVal = propertyFinancials.downPaymentPaid > 0;
  const downDateVal = linkedHead?.downPaymentDate || asset.downPaymentDate || '';
  const downMethodVal = linkedHead?.downPaymentPaymentMethod || asset.downPaymentPaymentMethod || '';
  const downNotesVal = linkedHead?.downPaymentNotes || asset.downPaymentNotes || '';
  const maintDepositVal = propertyFinancials.maintenanceDeposit;
  const displayMaintDepositVal = Math.round(maintDepositVal * share * 1000) / 1000;
  const maintDateVal = linkedHead?.maintenanceDate || asset.maintenanceDate || '';
  const maintStatusVal = linkedHead?.maintenanceDepositStatus || asset.maintenanceDepositStatus || 'upcoming';
  const adminFeesVal = propertyFinancials.adminFees;
  const adminFeesPaidVal = propertyFinancials.adminFeesPaid > 0;
  const insuranceVal = propertyFinancials.insuranceFee;
  const insurancePaidVal = propertyFinancials.insurancePaid > 0;

  const hasAreaInTitle = Boolean(displayArea) && asset.title.includes(String(displayArea));
  const heroTitle = isPropertyAsset && displayArea && !hasAreaInTitle ? `${asset.title} – ${displayArea} ${text(c('م²', 'm²'))}` : asset.title;

  const todayIso = today();
  const hasExplicitMaintenanceRow = sortedLinkedRows.some(r => r.rowType === 'maintenance');
  const rawLedgerRows = [
    ...(isPropertyAsset && downPaymentAmountVal > 0
      ? [
          {
            id: '__down-payment__',
            title: text(c('مقدم العقار', 'Property down payment')),
            amount: String(downPaymentAmountVal),
            currency: cur,
            date: downDateVal,
            status: downPaidVal ? 'paid' : 'upcoming',
            paidDate: downPaidVal ? downDateVal : '',
            paymentMethod: downMethodVal,
            kind: 'down',
          },
        ]
      : []),
    ...(isPropertyAsset && adminFeesVal > 0
      ? [
          {
            id: '__admin-fees__',
            title: text(c('المصاريف الإدارية للعقار', 'Property administrative fees')),
            amount: String(adminFeesVal),
            currency: cur,
            date: linkedHead?.adminFeesDate || asset.adminFeesDate || linkedHead?.date || asset.date || '',
            status: adminFeesPaidVal ? 'paid' : 'upcoming',
            paidDate: adminFeesPaidVal ? linkedHead?.adminFeesDate || asset.adminFeesDate || linkedHead?.date || '' : '',
            paymentMethod: linkedHead?.accountName || '',
            kind: 'property-charge',
          },
        ]
      : []),
    ...(isPropertyAsset && insuranceVal > 0
      ? [
          {
            id: '__insurance-fee__',
            title: text(c('تأمين العقار', 'Property insurance')),
            amount: String(insuranceVal),
            currency: cur,
            date: linkedHead?.insuranceDate || asset.insuranceDate || linkedHead?.date || asset.date || '',
            status: insurancePaidVal ? 'paid' : 'upcoming',
            paidDate: insurancePaidVal ? linkedHead?.insuranceDate || asset.insuranceDate || linkedHead?.date || '' : '',
            paymentMethod: linkedHead?.accountName || '',
            kind: 'property-charge',
          },
        ]
      : []),
    ...sortedLinkedRows.map(row => ({ ...row, kind: row.rowType === 'maintenance' ? 'maintenance-row' : 'installment' })),
    ...(isPropertyAsset && maintDepositVal > 0 && !hasExplicitMaintenanceRow
      ? [
          {
            id: '__maintenance-deposit__',
            title: text(c('وديعة الصيانة', 'Maintenance deposit')),
            amount: String(maintDepositVal),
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

  let unitRunningRemaining = isPropertyAsset
    ? displayUnitVal
    : sortedLinkedRows.reduce((s, r) => s + computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share).ownerAmount, 0);
  const completionState = computePropertyCompletionState(propertyFinancials);
  const computedRows = rawLedgerRows
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .map((row, index) => {
      const isSynthetic = row.kind === 'down' || row.kind === 'property-charge' || row.kind === 'maintenance';
      const ownerState = isSynthetic
        ? null
        : computeInstallmentPaymentState(row as unknown as FinanceRecord, share, todayIso, workspaceSalaryDay);
      const fullAmount = ownerState ? ownerState.fullAmount : parseFlexibleNumber(row.amount);
      const amount = ownerState ? ownerState.ownerAmount : Math.round(fullAmount * share * 1000) / 1000;
      const ownerPaid = ownerState ? ownerState.ownerPaid : row.status === 'paid' ? amount : 0;
      const ownerRemaining = ownerState ? ownerState.ownerRemaining : row.status === 'paid' ? 0 : amount;
      const partnerRemaining = ownerState ? ownerState.partnerRemaining : 0;
      const isMaintenance = row.kind === 'maintenance' || row.kind === 'maintenance-row';
      const isExtraCharge = row.kind === 'property-charge';
      const isPaid = ownerState ? ownerState.isOwnerPaid : row.status === 'paid';
      const isFullyPaid = ownerState ? ownerState.isFullyPaid : isPaid;
      const isPartial = ownerState ? ownerState.isOwnerPartial : false;
      const isOverdue = !isPaid && !isPartial && Boolean(row.date) && row.date < todayIso;
      let remainingAfter: number;
      if (isPropertyAsset && (isMaintenance || isExtraCharge)) {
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
  const isWholePropertySettled = completionState.isPropertyFullyPaid;

  const handleExportAssetPdf = () =>
    void createAndShareTablePdf({
      title: asset.title,
      subtitle:
        text(c('تقرير تفاصيل العقار والأقساط المرتبطة', 'Property details & linked installments report')) +
        (isSharedAsset ? ` · ${text(c(`نصيبك ${ownershipPct}%`, `Your share ${ownershipPct}%`))}` : '') +
        ' · ' +
        today(),
      summaryMetrics: [
        {
          label: text(
            c(
              isPropertyAsset
                ? isSharedAsset
                  ? `نصيبك من الشقة (${ownershipPct}%)`
                  : 'قيمة الشقة دون الوديعة'
                : isSharedAsset
                  ? `نصيبك (${ownershipPct}%)`
                  : 'القيمة المسجلة',
              isPropertyAsset
                ? isSharedAsset
                  ? `Your unit share (${ownershipPct}%)`
                  : 'Unit value (excl. deposit)'
                : isSharedAsset
                  ? `Your share (${ownershipPct}%)`
                  : 'Recorded value'
            )
          ),
          value: fmtCompact(isPropertyAsset ? displayUnitVal : isSharedAsset ? ownerShareValue : assetAmountNum),
          tone: 'ink',
        },
        ...(isPropertyAsset ? [{ label: text(c('المدفوع', 'Paid')), value: fmtCompact(displayPaidVal), tone: 'bronze' as const }] : []),
        { label: text(c('المتبقي', 'Remaining')), value: fmtCompact(isPropertyAsset ? displayRemainingVal : remaining), tone: 'bronze' },
        ...(displayArea ? [{ label: text(c('المساحة م²', 'Area m²')), value: `${displayArea} ${text(c('م²', 'm²'))}`, tone: 'ink' as const }] : []),
        ...(effectivePricePerMeter > 0
          ? [{ label: text(c('سعر المتر', 'Price per m²')), value: fmtCompact(effectivePricePerMeter), tone: 'bronze' as const }]
          : []),
      ],
      headers: [
        text(c('البند / القسط', 'Item / Installment')),
        text(c('التاريخ', 'Date')),
        text(c(isSharedAsset ? `نصيبك (${ownershipPct}%)` : 'المبلغ', isSharedAsset ? `Your share (${ownershipPct}%)` : 'Amount')),
        text(c('الحالة', 'Status')),
      ],
      rows: [
        { kind: 'section', cells: [text(c('بيانات الأصل', 'Asset specifications'))] },
        { cells: [text(c('القيمة السوقية المسجلة', 'Recorded market value')), asset.valuationDate || '—', currencyFormat(asset.amount, cur, language), cur] },
        ...(isSharedAsset ? [{ cells: [text(c('نسبة ملكيتك', 'Your ownership share')), '—', `${ownershipPct}% (${fmtCompact(ownerShareValue)})`, cur] }] : []),
        ...(effectivePricePerMeter > 0 ? [{ cells: [text(c('سعر المتر دون الوديعة', 'Price per m²')), '—', fmtCompact(effectivePricePerMeter), cur] }] : []),
        ...(displayMaintDepositVal > 0
          ? [
              {
                cells: [
                  text(c('وديعة الصيانة', 'Maintenance deposit')),
                  maintDateVal || '—',
                  fmtCompact(displayMaintDepositVal),
                  text(c(maintStatusVal === 'paid' ? 'مدفوع' : 'متبقي', maintStatusVal === 'paid' ? 'Paid' : 'Unpaid')),
                ],
              },
            ]
          : []),
        ...(computedRows.length
          ? [
              { kind: 'section' as const, cells: [text(c('جدول الأقساط والتحصيل', 'Installment & collection ledger'))] },
              ...computedRows.map(({ row, amount, isPaid, isOverdue }) => ({
                cells: [
                  row.title,
                  row.date || '—',
                  fmtCompact(amount),
                  text(c(isPaid ? 'مدفوع' : isOverdue ? 'متأخر' : 'مستحق', isPaid ? 'Paid' : isOverdue ? 'Overdue' : 'Due')),
                ],
              })),
            ]
          : []),
      ],
      statusColIndex: 3,
      filename: 'aamaly-asset-' + today() + '.pdf',
      shareTitle: 'Aamaly asset details PDF',
      rtl,
    }).catch(() => setNotice(text(c('تعذر إنشاء ملف PDF للأصل.', 'Could not create the asset PDF.'))));

  const handleExportAssetExcel = () => {
    const sheets: StyledExcelSheetSpec[] = [
      {
        name: rtl ? 'بيانات الأصل' : 'Asset',
        title: asset.title,
        subtitle: text(c('تقرير تفاصيل الأصل', 'Asset details report')) + (isSharedAsset ? ` · ${ownershipPct}%` : '') + ' · ' + today(),
        headers: [text(c('البيان', 'Item')), text(c('القيمة', 'Value'))],
        rows: [
          [text(c('اسم الأصل', 'Asset name')), asset.title],
          [text(c('القيمة المسجلة', 'Recorded value')), parseFlexibleNumber(asset.amount)],
          [text(c('نسبة ملكيتك', 'Your ownership %')), `${ownershipPct}%`],
          [text(c('العملة', 'Currency')), cur],
          [text(c('المساحة م²', 'Area m²')), parseFlexibleNumber(displayArea || 0)],
          [text(c('سعر المتر', 'Price per m²')), parseFlexibleNumber(displayPricePerMeter || 0)],
          ...(isPropertyAsset
            ? [
                [text(c('المقدم', 'Down payment')), displayDownPaymentVal],
                [text(c('وديعة الصيانة', 'Maintenance deposit')), displayMaintDepositVal],
                [text(c('الإجمالي شامل الوديعة', 'Total incl. deposit')), displayTotalCost],
                [text(c('المدفوع', 'Paid')), displayPaidVal],
              ]
            : []),
          [text(c('المتبقي', 'Remaining')), isPropertyAsset ? displayRemainingVal : remaining],
          [text(c('عدد الأقساط المرتبطة', 'Linked installments')), sortedLinkedRows.length],
        ],
        colWidths: [28, 26],
      },
      {
        name: rtl ? 'الأقساط المرتبطة' : 'Linked installments',
        title: asset.title + ' — ' + text(c('الأقساط المرتبطة', 'Linked installments')),
        subtitle: `${cur} · ${isSharedAsset ? `${ownershipPct}% · ` : ''}${today()}`,
        headers: [
          text(c('اسم القسط', 'Installment')),
          text(c('تاريخ الاستحقاق', 'Due date')),
          text(c(isSharedAsset ? `نصيبك (${ownershipPct}%)` : 'المبلغ', isSharedAsset ? `Your share (${ownershipPct}%)` : 'Amount')),
          text(c('العملة', 'Currency')),
          text(c('الحالة', 'Status')),
          text(c('تاريخ الدفع', 'Payment date')),
        ],
        rows: sortedLinkedRows.map(row => {
          const info = computeInstallmentOwnerAmounts(row as unknown as FinanceRecord, share);
          return [
            row.title,
            row.date,
            info.ownerAmount,
            row.currency,
            text(c(info.isOwnerPaid ? 'مدفوع' : row.status === 'overdue' ? 'متأخر' : 'مستحق', info.isOwnerPaid ? 'Paid' : row.status === 'overdue' ? 'Overdue' : 'Due')),
            row.paidDate || '',
          ];
        }),
        totalsRow: sortedLinkedRows.length
          ? [
              text(c('الإجمالي', 'Total')),
              `${sortedLinkedRows.length}`,
              sortedLinkedRows.reduce((s, r) => s + computeInstallmentOwnerAmounts(r as unknown as FinanceRecord, share).ownerAmount, 0),
              cur,
              '',
              '',
            ]
          : undefined,
        colWidths: [34, 16, 18, 10, 14, 16],
        statusColIndex: 4,
      },
    ];
    void shareStyledExcel(sheets, 'aamaly-asset-' + today() + '.xlsx', 'Aamaly asset details', rtl).catch(() =>
      setNotice(text(c('تعذر مشاركة ملف Excel. حاول مرة أخرى.', 'Could not share the Excel file. Please try again.')))
    );
  };

  return (
    <div ref={assetDetailRef} className="sch-page" dir={rtl ? 'rtl' : 'ltr'}>
      <header className="sch-hero">
        <div className="sch-hero-arch" aria-hidden="true" />
        <div className="sch-hero-top">
          <button type="button" className="sch-back-btn" onClick={() => setSelectedAssetId(null)}>
            {text(c('← رجوع للأصول', '← Back to assets'))}
          </button>
          <div className="sch-hero-edit-group">
            <button type="button" className="sch-chip-btn" onClick={() => openEdit(asset)}>
              <Pencil size={13} />
              <span>{text(c('تعديل الأصل', 'Edit asset'))}</span>
            </button>
            {linkedGroup && (
              <>
                <button type="button" className="sch-chip-btn" onClick={() => openEditSchedule(linkedGroup)}>
                  <Pencil size={13} />
                  <span>{text(c('تعديل الجدول', 'Edit schedule'))}</span>
                </button>
                <button type="button" className="sch-chip-btn" onClick={() => addInstallmentToSchedule(linkedGroup)}>
                  <Plus size={13} />
                  <span>{text(c('إضافة قسط', 'Add row'))}</span>
                </button>
              </>
            )}
          </div>
        </div>
        <h1 className="sch-hero-title">{heroTitle}</h1>
        <div className="sch-hero-exports">
          <button type="button" className="sch-export-btn" onClick={handleExportAssetExcel}>
            {text(c('تصدير Excel', 'Export Excel'))}
          </button>
          <button type="button" className="sch-export-btn" onClick={handleExportAssetPdf}>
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
          <strong>{text(c(`نصيبك في هذا الأصل: ${ownershipPct}%`, `Your ownership share: ${ownershipPct}%`))}</strong>
          <span>
            {text(
              c(
                `جميع الأقساط والمبالغ المعروضة محسوبة حسب نصيبك فقط (إجمالي قيمة الأصل ${fmtCompact(isPropertyAsset ? propUnitVal : assetAmountNum)}).`,
                `All installments and totals below reflect your share only (full asset value ${fmtCompact(isPropertyAsset ? propUnitVal : assetAmountNum)}).`
              )
            )}
          </span>
        </div>
      )}

      <section className="sch-kpi-row" aria-label={text(c('ملخص العقار', 'Property summary'))}>
        {isPropertyAsset ? (
          <>
            <article className="sch-kpi-card is-remaining">
              <span>{text(c(isSharedAsset ? 'المتبقي من نصيبك' : 'المتبقي', isSharedAsset ? 'Your remaining' : 'Remaining'))}</span>
              <strong>{fmtCompact(displayRemainingVal)}</strong>
            </article>
            <article className="sch-kpi-card is-paid">
              <span>{text(c(isSharedAsset ? 'المدفوع من نصيبك' : 'المدفوع', isSharedAsset ? 'Your paid share' : 'Paid'))}</span>
              <strong>{fmtCompact(displayPaidVal)}</strong>
            </article>
            <article className="sch-kpi-card is-total">
              <span>
                {text(
                  c(
                    isSharedAsset ? `نصيبك (${ownershipPct}%) دون الوديعة` : 'قيمة الشقة دون الوديعة',
                    isSharedAsset ? `Your share (${ownershipPct}%) excl. deposit` : 'Unit value (excl. deposit)'
                  )
                )}
              </span>
              <strong>{fmtCompact(displayUnitVal)}</strong>
            </article>
          </>
        ) : (
          <>
            <article className="sch-kpi-card is-remaining">
              <span>{text(c('الالتزامات المتبقية', 'Remaining liability'))}</span>
              <strong>{fmtCompact(remaining)}</strong>
            </article>
            <article className="sch-kpi-card is-paid">
              <span>{text(c('صافي نصيبك', 'Net equity'))}</span>
              <strong>{fmtCompact(Math.max(0, ownerShareValue - remaining))}</strong>
            </article>
            <article className="sch-kpi-card is-total">
              <span>
                {text(
                  c(
                    isSharedAsset ? `نصيبك السوقي (${ownershipPct}%)` : 'القيمة السوقية',
                    isSharedAsset ? `Your market share (${ownershipPct}%)` : 'Market value'
                  )
                )}
              </span>
              <strong>{fmtCompact(isSharedAsset ? ownerShareValue : assetAmountNum)}</strong>
            </article>
          </>
        )}
      </section>

      {isPropertyAsset ? (
        <section className="sch-section-card sch-property-box">
          <div className="sch-section-head">
            <h2>{text(c('بيانات العقار', 'Property details'))}</h2>
            <button type="button" className="sch-head-edit-link" onClick={() => (linkedGroup ? openEditSchedule(linkedGroup) : openEdit(asset))}>
              <Pencil size={12} />
              <span>{text(c('تعديل', 'Edit'))}</span>
            </button>
          </div>
          <div className="sch-property-grid">
            <div className="sch-specs-card">
              <div className="sch-specs-group">
                <div className="sch-spec-row">
                  <span>{text(c('المساحة', 'Area'))}</span>
                  <strong>{displayArea ? `${displayArea} ${text(c('م²', 'm²'))}` : '—'}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? `نصيبك (${ownershipPct}%) دون الوديعة` : 'قيمة الشقة دون الوديعة',
                        isSharedAsset ? `Your share (${ownershipPct}%) excl. deposit` : 'Unit price excl. deposit'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(displayUnitVal)}</strong>
                </div>
                {isSharedAsset && (
                  <div className="sch-spec-row">
                    <span>{text(c('قيمة الشقة بالكامل (100%)', 'Full unit value (100%)'))}</span>
                    <strong>{fmtCompact(propUnitVal)}</strong>
                  </div>
                )}
                <div className="sch-spec-row">
                  <span>{text(c('سعر المتر دون الوديعة', 'Price per m²'))}</span>
                  <strong>{effectivePricePerMeter > 0 ? fmtCompact(effectivePricePerMeter) : '—'}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? `نصيبك من وديعة الصيانة (${ownershipPct}%)` : 'وديعة الصيانة',
                        isSharedAsset ? `Your maintenance share (${ownershipPct}%)` : 'Maintenance deposit'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(displayMaintDepositVal)}</strong>
                </div>
                <div className="sch-spec-row is-bold">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? `إجمالي نصيبك شامل الوديعة` : 'الإجمالي شامل الوديعة',
                        isSharedAsset ? 'Your total incl. deposit' : 'Total incl. deposit'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(displayTotalCost)}</strong>
                </div>
                {assetAmountNum > 0 && Math.abs(assetAmountNum - propUnitVal) > 1 && (
                  <div className="sch-spec-row">
                    <span>{text(c('القيمة السوقية الحالية', 'Current market value'))}</span>
                    <strong>{fmtCompact(assetAmountNum)}</strong>
                  </div>
                )}
                {asset.purchaseAmount &&
                  parseFlexibleNumber(asset.purchaseAmount) > 0 &&
                  Math.abs(parseFlexibleNumber(asset.purchaseAmount) - propUnitVal) > 1 && (
                    <div className="sch-spec-row">
                      <span>{text(c('سعر الشراء الأصلي', 'Original purchase price'))}</span>
                      <strong>{fmtCompact(asset.purchaseAmount)}</strong>
                    </div>
                  )}
              </div>
              <div className="sch-specs-divider" />
              <div className="sch-specs-group">
                <div className="sch-spec-row">
                  <span>
                    {text(
                      c(
                        isSharedAsset ? `نصيبك من المقدم (${ownershipPct}%)` : 'المقدم',
                        isSharedAsset ? `Your down payment (${ownershipPct}%)` : 'Down payment'
                      )
                    )}
                  </span>
                  <strong>{fmtCompact(displayDownPaymentVal)}</strong>
                </div>
                <div className="sch-spec-row">
                  <span>{text(c('حالة المقدم', 'Down payment status'))}</span>
                  <strong>{downPaidVal ? text(c('مدفوع', 'Paid')) : text(c('متوقع', 'Upcoming'))}</strong>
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
                  <>
                    <div className="sch-spec-row">
                      <span>{text(c('نسبة ملكيتك', 'Your ownership'))}</span>
                      <strong>
                        {ownershipPct}% ({fmtCompact(ownerShareValue)})
                      </strong>
                    </div>
                    {asset.partnerName && (
                      <div className="sch-spec-row">
                        <span>{text(c('الشريك', 'Partner'))}</span>
                        <strong>{asset.partnerName}</strong>
                      </div>
                    )}
                  </>
                )}
                {asset.rentalIncomeMonthly && (
                  <div className="sch-spec-row">
                    <span>{text(c('الإيجار الشهري المتوقع', 'Expected monthly rent'))}</span>
                    <strong>{fmtCompact(asset.rentalIncomeMonthly)}</strong>
                  </div>
                )}
                {asset.valuationDate && (
                  <div className="sch-spec-row">
                    <span>{text(c('تاريخ آخر تقييم', 'Last valuation date'))}</span>
                    <strong dir="ltr">{asset.valuationDate}</strong>
                  </div>
                )}
                {asset.valuationSource && (
                  <div className="sch-spec-row">
                    <span>{text(c('مصدر التقييم', 'Valuation source'))}</span>
                    <strong>{asset.valuationSource}</strong>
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
                    <strong>{linkedHead?.accountName || text(c('غير مربوط', 'Unlinked'))}</strong>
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
                    {cur} {new Intl.NumberFormat('en-US', { maximumFractionDigits: cur === 'KWD' ? 3 : 0 }).format(displayDownPaymentVal)}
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
                      className={'sch-status-pill ' + (downPaidVal ? 'is-paid' : 'is-unpaid')}
                      onClick={() => (linkedGroup ? openEditSchedule(linkedGroup) : openEdit(asset))}
                    >
                      {downPaidVal ? text(c('مدفوع ✓', 'Paid ✓')) : text(c('غير مدفوع', 'Unpaid'))}
                    </button>
                  </div>
                  <div className="sch-dp-cell">
                    <span>{text(c('طريقة دفع المقدم', 'Payment method'))}</span>
                    <strong>{downMethodVal || text(c('تحويل بنكي', 'Bank transfer'))}</strong>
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
      ) : (
        <section className="sch-section-card sch-property-box">
          <div className="sch-section-head">
            <h2>{text(c('بيانات الأصل', 'Asset details'))}</h2>
            <button type="button" className="sch-head-edit-link" onClick={() => openEdit(asset)}>
              <Pencil size={12} />
              <span>{text(c('تعديل', 'Edit'))}</span>
            </button>
          </div>
          <div className="sch-specs-card">
            <div className="sch-specs-group">
              <div className="sch-spec-row">
                <span>{text(c('القيمة السوقية الحالية', 'Current market value'))}</span>
                <strong>{fmtCompact(asset.amount)}</strong>
              </div>
              <div className="sch-spec-row">
                <span>{text(c('نسبة ملكيتك', 'Your ownership'))}</span>
                <strong>
                  {ownershipPct}% ({fmtCompact(ownerShareValue)})
                </strong>
              </div>
              {asset.partnerName && (
                <div className="sch-spec-row">
                  <span>{text(c('الشريك', 'Partner'))}</span>
                  <strong>{asset.partnerName}</strong>
                </div>
              )}
              {asset.purchaseAmount && (
                <div className="sch-spec-row">
                  <span>{text(c('سعر الشراء الأصلي', 'Original purchase price'))}</span>
                  <strong>{fmtCompact(asset.purchaseAmount)}</strong>
                </div>
              )}
              {asset.purchaseDate && (
                <div className="sch-spec-row">
                  <span>{text(c('تاريخ الشراء', 'Purchase date'))}</span>
                  <strong dir="ltr">{asset.purchaseDate}</strong>
                </div>
              )}
              {asset.vehicleMake || asset.vehicleModel ? (
                <div className="sch-spec-row">
                  <span>{text(c('بيانات السيارة', 'Vehicle details'))}</span>
                  <strong>{[asset.vehicleMake, asset.vehicleModel, asset.vehicleYear].filter(Boolean).join(' · ')}</strong>
                </div>
              ) : null}
              {asset.vehicleOdometer && (
                <div className="sch-spec-row">
                  <span>{text(c('عداد الكيلومترات', 'Odometer'))}</span>
                  <strong>{asset.vehicleOdometer} km</strong>
                </div>
              )}
              {asset.goldWeightGrams && (
                <div className="sch-spec-row">
                  <span>{text(c('الوزن والعيار', 'Weight & karat'))}</span>
                  <strong>
                    {asset.goldWeightGrams} g · {asset.goldKarat || '21'}K
                  </strong>
                </div>
              )}
              {asset.investmentUnits && (
                <div className="sch-spec-row">
                  <span>{text(c('عدد الوحدات / الأسهم', 'Units / shares'))}</span>
                  <strong>{asset.investmentUnits}</strong>
                </div>
              )}
              {asset.investmentAnnualReturn && (
                <div className="sch-spec-row">
                  <span>{text(c('العائد السنوي المتوقع', 'Expected annual return'))}</span>
                  <strong>{asset.investmentAnnualReturn}%</strong>
                </div>
              )}
              {asset.valuationDate && (
                <div className="sch-spec-row">
                  <span>{text(c('تاريخ آخر تقييم', 'Last valuation date'))}</span>
                  <strong dir="ltr">{asset.valuationDate}</strong>
                </div>
              )}
              {asset.valuationSource && (
                <div className="sch-spec-row">
                  <span>{text(c('مصدر التقييم', 'Valuation source'))}</span>
                  <strong>{asset.valuationSource}</strong>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {computedRows.length > 0 && (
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
                  <th>{text(c(isSharedAsset ? `نصيبك (${ownershipPct}%)` : `المبلغ (${curUnit})`, isSharedAsset ? `Your share (${ownershipPct}%)` : `Amount (${curUnit})`))}</th>
                  <th>{text(c('الحالة وتفاصيل الدفع', 'Status & payment'))}</th>
                  <th>
                    {text(
                      c(
                        isPropertyAsset ? (isSharedAsset ? 'المتبقي من نصيبك' : 'المتبقي من الشقة') : 'المتبقي',
                        isPropertyAsset ? (isSharedAsset ? 'Your remaining' : 'Unit remaining') : 'Remaining'
                      )
                    )}
                  </th>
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
                        row.paymentMethod ? (rtl ? `مع ${row.paymentMethod}` : row.paymentMethod) : '',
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
                        if (rowKind === 'installment' || rowKind === 'maintenance-row') setEditingLinkedInstallment(row);
                        else if (linkedGroup) openEditSchedule(linkedGroup);
                        else openEdit(asset);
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
                              {rowKind === 'maintenance' || rowKind === 'down' || rowKind === 'property-charge' ? (
                                <button
                                  type="button"
                                  className={'sch-status-pill ' + (isPaid ? 'is-paid' : 'is-unpaid')}
                                  onClick={() => (linkedGroup ? openEditSchedule(linkedGroup) : openEdit(asset))}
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
                              {isOverdue && rowKind !== 'maintenance' && rowKind !== 'down' && rowKind !== 'property-charge' && (
                                <button
                                  type="button"
                                  className="sch-reschedule-link"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setEditingLinkedInstallment(row);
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
                      ) : isSharedAsset && !isWholePropertySettled ? (
                        <span className="sch-settled">{text(c('حصتك مكتملة', 'Your share settled'))}</span>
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
      )}

      {Boolean(asset.valuationHistory?.length) && (
        <section className="sch-section-card sch-property-box">
          <div className="sch-section-head">
            <h2>{text(c('سجل التقييمات', 'Valuation history'))}</h2>
          </div>
          <div className="sch-specs-card">
            <div className="sch-specs-group">
              {(asset.valuationHistory ?? [])
                .slice()
                .reverse()
                .map((val, idx) => (
                  <div className="sch-spec-row" key={`${val.date}-${val.value}-${idx}`}>
                    <span>
                      <span dir="ltr">{val.date}</span> · {val.source}
                    </span>
                    <strong>{fmtCompact(val.value)}</strong>
                  </div>
                ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
