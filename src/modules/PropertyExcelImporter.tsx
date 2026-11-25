import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react';
import { parseFlexibleNumber } from '../domain/money';
import {
  parsePropertyImportTable,
  type PropertyImportColumnRole,
  type PropertyImportDateOrder,
  type PropertyImportRow,
  type PropertyImportStatus,
} from '../domain/property-import';

export type ImportedPropertyAssetInput = {
  id: string;
  title: string;
  amount: string;
  purchaseAmount: string;
  purchaseDate: string;
  currency: string;
  date: string;
  status: 'owned';
  details: string;
  related: string;
  assetType: 'property';
  liabilityAmount: string;
};

export type ImportedPropertyInstallmentInput = {
  id: string;
  title: string;
  amount: string;
  currency: string;
  date: string;
  status: PropertyImportStatus;
  paidDate?: string;
  paymentMethod?: string;
  details: string;
  related: string;
  scheduleId: string;
  scheduleType: 'property';
  scheduleTotal: string;
  scheduleCount: number;
  assetId: string;
  rowType: 'regular' | 'annual' | 'maintenance';
};

type Props = {
  language: 'ar' | 'en';
  onImport: (payload: {
    asset: ImportedPropertyAssetInput;
    installments: ImportedPropertyInstallmentInput[];
  }) => void;
  onOpenSchedule?: (scheduleId: string) => void;
};

const CURRENCIES = ['EGP', 'KWD', 'USD', 'SAR', 'AED', 'EUR', 'GBP'] as const;

const todayIso = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
};

export function PropertyExcelImporter({ language, onImport, onOpenSchedule }: Props) {
  const rtl = language === 'ar';
  const text = (ar: string, en: string) => (rtl ? ar : en);

  const [propertyTitle, setPropertyTitle] = useState('');
  const [propertyValue, setPropertyValue] = useState('');
  const [valueTouched, setValueTouched] = useState(false);
  const [currency, setCurrency] = useState<string>('EGP');
  const [pasteText, setPasteText] = useState('');
  const [columnOverrides, setColumnOverrides] = useState<Record<number, PropertyImportColumnRole>>({});
  const [dateOrder, setDateOrder] = useState<PropertyImportDateOrder>('auto');
  const [hasHeaderMode, setHasHeaderMode] = useState<'auto' | boolean>('auto');
  const [mappingOpen, setMappingOpen] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);

  // Per-row interactive overrides before confirm (status toggle, missing date fill, or exclusion)
  const [statusOverrides, setStatusOverrides] = useState<Record<string, PropertyImportStatus>>({});
  const [dateOverrides, setDateOverrides] = useState<Record<string, string>>({});
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});

  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'info';
    message: string;
    scheduleId?: string;
  } | null>(null);

  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const parsed = useMemo(
    () =>
      parsePropertyImportTable(pasteText, {
        columnRoles: columnOverrides,
        dateOrder,
        hasHeader: hasHeaderMode,
      }),
    [pasteText, columnOverrides, dateOrder, hasHeaderMode]
  );

  // Combine parsed rows with user's inline edits
  const activeRows = useMemo(
    () =>
      parsed.rows
        .filter(row => !excludedIds[row.id])
        .map(row => ({
          ...row,
          status: statusOverrides[row.id] ?? row.status,
          date: dateOverrides[row.id] ?? row.date,
        })),
    [parsed.rows, excludedIds, statusOverrides, dateOverrides]
  );

  const excludedCount = parsed.rows.length - activeRows.length;

  const regularTotal = useMemo(
    () =>
      activeRows
        .filter(row => row.rowType !== 'maintenance')
        .reduce((sum, row) => sum + row.amount, 0),
    [activeRows]
  );

  const grandTotal = useMemo(
    () => activeRows.reduce((sum, row) => sum + row.amount, 0),
    [activeRows]
  );

  const paidRows = useMemo(
    () => activeRows.filter(row => row.status === 'paid'),
    [activeRows]
  );
  const unpaidRows = useMemo(
    () => activeRows.filter(row => row.status !== 'paid'),
    [activeRows]
  );
  const paidSum = useMemo(
    () => paidRows.reduce((sum, row) => sum + row.amount, 0),
    [paidRows]
  );
  const unpaidSum = useMemo(
    () => unpaidRows.reduce((sum, row) => sum + row.amount, 0),
    [unpaidRows]
  );

  // Auto-suggest property value from parsed regular installments if user hasn't manually typed one
  useEffect(() => {
    if (!valueTouched && regularTotal > 0) {
      const decimals = currency === 'KWD' ? 3 : 2;
      setPropertyValue(Number(regularTotal.toFixed(decimals)).toString());
    } else if (!valueTouched && activeRows.length === 0 && !pasteText.trim()) {
      setPropertyValue('');
    }
  }, [regularTotal, valueTouched, currency, activeRows.length, pasteText]);

  const roleLabels: Record<PropertyImportColumnRole, string> = {
    seq: text('رقم القسط (#)', 'Installment #'),
    label: text('البيان / النوع', 'Description / Type'),
    dueDate: text('تاريخ القسط', 'Due date'),
    amount: text('مبلغ القسط', 'Amount'),
    status: text('حالة القسط', 'Status'),
    paidDate: text('تاريخ الدفع', 'Payment date'),
    paymentMethod: text('طريقة الدفع', 'Payment method'),
    notes: text('ملاحظات', 'Notes'),
    extra: text('عمود إضافي (يُحفظ)', 'Extra column (saved)'),
    ignore: text('تجاهل', 'Ignore'),
  };

  const fmtAmount = (amount: number) => {
    const decimals = currency === 'KWD' ? 3 : 2;
    return amount.toLocaleString(rtl ? 'ar-EG' : 'en-US', {
      minimumFractionDigits: amount % 1 === 0 ? 0 : decimals,
      maximumFractionDigits: decimals,
    });
  };

  const handlePasteChange = (next: string) => {
    setPasteText(next);
    setColumnOverrides({});
    setStatusOverrides({});
    setDateOverrides({});
    setExcludedIds({});
    setShowAllRows(false);
    setFeedback(null);
  };

  const handleClipboardPaste = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        setFeedback({
          kind: 'info',
          message: text(
            'اضغط داخل مربع اللصق واستخدم «لصق» مباشرة من جهازك.',
            'Tap inside the paste box and use your device Paste command.'
          ),
        });
        return;
      }
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setFeedback({
          kind: 'info',
          message: text(
            'الحافظة فارغة. انسخ جدول الأقساط من Excel أولاً.',
            'Clipboard is empty. Copy the installment table from Excel first.'
          ),
        });
        return;
      }
      handlePasteChange(clip);
    } catch {
      setFeedback({
        kind: 'info',
        message: text(
          'تعذر القراءة التلقائية للحافظة. الصق الجدول يدوياً داخل المربع.',
          'Could not read clipboard automatically. Paste manually into the box.'
        ),
      });
    }
  };

  const handleClear = () => {
    setPasteText('');
    setColumnOverrides({});
    setStatusOverrides({});
    setDateOverrides({});
    setExcludedIds({});
    setShowAllRows(false);
    setMappingOpen(false);
    setFeedback(null);
    if (!valueTouched) setPropertyValue('');
  };

  const cycleStatus = (row: PropertyImportRow) => {
    const current = statusOverrides[row.id] ?? row.status;
    const next: PropertyImportStatus =
      current === 'paid' ? 'upcoming' : current === 'upcoming' ? 'overdue' : 'paid';
    setStatusOverrides(prev => ({ ...prev, [row.id]: next }));
  };

  const handleRoleChange = (colIndex: number, nextRole: PropertyImportColumnRole) => {
    setColumnOverrides(prev => {
      const next = { ...prev };
      // Keep single-instance roles unique by moving previous owner to 'extra'
      const uniqueRoles: PropertyImportColumnRole[] = [
        'seq',
        'label',
        'dueDate',
        'amount',
        'status',
        'paidDate',
        'paymentMethod',
        'notes',
      ];
      if (uniqueRoles.includes(nextRole)) {
        for (const col of parsed.columns) {
          if (col.index !== colIndex && col.role === nextRole) {
            next[col.index] = 'extra';
          }
        }
      }
      next[colIndex] = nextRole;
      return next;
    });
  };

  const handleConfirmImport = () => {
    const cleanTitle = propertyTitle.trim();
    if (!cleanTitle) {
      setFeedback({
        kind: 'error',
        message: text(
          'أدخل اسم العقار أولاً ثم اضغط تأكيد الاستيراد.',
          'Enter the property name first, then confirm the import.'
        ),
      });
      titleInputRef.current?.focus();
      return;
    }

    if (!activeRows.length) {
      setFeedback({
        kind: 'error',
        message: text(
          'لا توجد صفوف أقساط صالحة للاستيراد.',
          'There are no valid installment rows to import.'
        ),
      });
      return;
    }

    const enteredValue = parseFlexibleNumber(propertyValue);
    const effectiveAssetValue =
      enteredValue > 0 ? enteredValue : regularTotal > 0 ? regularTotal : grandTotal;

    const validDates = activeRows
      .map(r => r.date || r.paidDate)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    const earliestDate = validDates[0] || todayIso();

    const stamp = Date.now();
    const assetId = `asset-import-${stamp}`;
    const scheduleId = `property-import-${stamp}`;

    const asset: ImportedPropertyAssetInput = {
      id: assetId,
      title: cleanTitle,
      amount: effectiveAssetValue.toFixed(3),
      purchaseAmount: (regularTotal > 0 ? regularTotal : grandTotal).toFixed(3),
      purchaseDate: earliestDate,
      currency,
      date: earliestDate,
      status: 'owned',
      details: text(
        `تم الاستيراد من Excel (${activeRows.length} قسط · ${paidRows.length} مدفوع · ${unpaidRows.length} متبقي).`,
        `Imported from Excel (${activeRows.length} rows · ${paidRows.length} paid · ${unpaidRows.length} remaining).`
      ),
      related: '',
      assetType: 'property',
      liabilityAmount: unpaidSum.toFixed(3),
    };

    const installments: ImportedPropertyInstallmentInput[] = activeRows.map((row, index) => {
      const rowLabel = row.label
        ? `${cleanTitle} · ${row.label}`
        : `${cleanTitle} · ${text('قسط', 'Inst.')} ${row.seq}`;

      const extraPairs = Object.entries(row.extra)
        .filter(([, val]) => Boolean(val))
        .map(([key, val]) => `${key}: ${val}`);

      const detailParts = [
        row.notes,
        ...extraPairs,
        `${text('صف إكسل', 'Excel row')} #${row.seq}`,
      ].filter(Boolean);

      const resolvedDate = row.date || row.paidDate || earliestDate;
      const resolvedPaidDate =
        row.status === 'paid' ? row.paidDate || undefined : undefined;

      return {
        id: `${scheduleId}-${index}`,
        title: rowLabel,
        amount: row.amount.toFixed(3),
        currency,
        date: resolvedDate,
        status: row.status,
        paidDate: resolvedPaidDate,
        paymentMethod: row.paymentMethod || undefined,
        details: detailParts.join(' · '),
        related: cleanTitle,
        scheduleId,
        scheduleType: 'property',
        scheduleTotal: grandTotal.toFixed(3),
        scheduleCount: activeRows.length,
        assetId,
        rowType: row.rowType,
      };
    });

    onImport({ asset, installments });

    setFeedback({
      kind: 'success',
      message: text(
        `تم استيراد «${cleanTitle}» بنجاح وربط ${activeRows.length} قسط (${paidRows.length} مدفوع · ${unpaidRows.length} متبقي).`,
        `Imported "${cleanTitle}" with ${activeRows.length} linked installments (${paidRows.length} paid · ${unpaidRows.length} remaining).`
      ),
      scheduleId,
    });

    setPasteText('');
    setPropertyTitle('');
    setPropertyValue('');
    setValueTouched(false);
    setColumnOverrides({});
    setStatusOverrides({});
    setDateOverrides({});
    setExcludedIds({});
    setMappingOpen(false);
    setShowAllRows(false);
  };

  // Determine which optional columns should appear in the review table
  const hasLabelCol = activeRows.some(r => Boolean(r.label) || r.rowType !== 'regular');
  const hasPaidDateCol =
    parsed.columns.some(c => c.role === 'paidDate') ||
    activeRows.some(r => Boolean(r.paidDate));
  const hasMethodCol =
    parsed.columns.some(c => c.role === 'paymentMethod') ||
    activeRows.some(r => Boolean(r.paymentMethod));
  const hasNotesCol =
    parsed.columns.some(c => c.role === 'notes') ||
    activeRows.some(r => Boolean(r.notes));

  const visibleRows = showAllRows ? activeRows : activeRows.slice(0, 25);

  const nonHeaderSkipped = parsed.skippedRows.filter(
    s => s.reason !== 'header' && s.reason !== 'empty'
  );

  const missingDateCount = activeRows.filter(r => !r.date).length;

  const totalTableCols =
    5 +
    (hasLabelCol ? 1 : 0) +
    (hasPaidDateCol ? 1 : 0) +
    (hasMethodCol ? 1 : 0) +
    (hasNotesCol ? 1 : 0) +
    parsed.extraColumnHeaders.length;

  const detectedRoleSummary = parsed.columns
    .filter(c => c.role !== 'ignore')
    .map(c => (c.role === 'extra' ? c.header : roleLabels[c.role]))
    .join(' · ');

  return (
    <section className="eos-card imp-card" dir={rtl ? 'rtl' : 'ltr'}>
      <div className="imp-head">
        <div className="imp-head-icon" aria-hidden="true">
          <Upload size={20} strokeWidth={2.1} />
        </div>
        <div className="imp-head-copy">
          <span className="imp-eyebrow">
            {text('استيراد جدول الأقساط', 'EXCEL SCHEDULE IMPORT')}
          </span>
          <h2>{text('استيراد عقار من Excel', 'Import a property from Excel')}</h2>
          <p>
            {text(
              'انسخ جدول الأقساط من إكسل والصقه هنا لنتعرف تلقائياً على جميع الصفوف والأعمدة بما فيها حالة القسط وتاريخ الدفع.',
              'Copy your spreadsheet table and paste it here to automatically detect all rows and columns, including status and payment date.'
            )}
          </p>
        </div>
      </div>

      {/* Step 1: Property metadata */}
      <div className="eos-form-grid imp-fields-grid">
        <label className="eos-field eos-field-full">
          <span>{text('اسم العقار', 'Property name')}</span>
          <input
            ref={titleInputRef}
            type="text"
            value={propertyTitle}
            onChange={e => {
              setPropertyTitle(e.target.value);
              if (feedback?.kind === 'error') setFeedback(null);
            }}
            placeholder={text('مثال: شقة العاصمة الإدارية', 'e.g. New Capital apartment')}
          />
        </label>

        <label className="eos-field">
          <span className="eos-field-label-row">
            <span>{text('القيمة الحالية للعقار', 'Current property value')}</span>
            {regularTotal > 0 && valueTouched && (
              <button
                type="button"
                className="eos-inline-link"
                onClick={() => {
                  const decimals = currency === 'KWD' ? 3 : 2;
                  setPropertyValue(Number(regularTotal.toFixed(decimals)).toString());
                  setValueTouched(false);
                }}
              >
                {text('مطابقة الأقساط', 'Use total')}
              </button>
            )}
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={propertyValue}
            onChange={e => {
              setPropertyValue(e.target.value);
              setValueTouched(true);
            }}
            placeholder="0"
          />
        </label>

        <label className="eos-field">
          <span>{text('العملة', 'Currency')}</span>
          <select value={currency} onChange={e => setCurrency(e.target.value)}>
            {CURRENCIES.map(cur => (
              <option key={cur} value={cur}>
                {cur}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Step 2: Paste area */}
      <div className="imp-paste-block">
        <div className="imp-paste-head">
          <div className="imp-paste-label">
            <span>{text('جدول الأقساط المنسوخ', 'Pasted installment table')}</span>
            <small>
              {text(
                'يدعم النسخ المباشر من Excel أو Google Sheets أو Numbers (بعناوين أو بدون عناوين)',
                'Supports direct copy from Excel, Google Sheets, or Numbers (with or without headers)'
              )}
            </small>
          </div>
          <div className="imp-paste-actions">
            <button
              type="button"
              className="eos-btn-secondary imp-mini-btn"
              onClick={() => void handleClipboardPaste()}
            >
              <ClipboardPaste size={14} />
              <span>{text('لصق', 'Paste')}</span>
            </button>
            {pasteText.trim().length > 0 && (
              <button
                type="button"
                className="eos-btn-secondary imp-mini-btn"
                onClick={handleClear}
              >
                <X size={14} />
                <span>{text('مسح', 'Clear')}</span>
              </button>
            )}
          </div>
        </div>

        <textarea
          className="imp-textarea"
          dir="auto"
          rows={6}
          value={pasteText}
          onChange={e => handlePasteChange(e.target.value)}
          placeholder={text(
            'رقم القسط\tالبيان\tتاريخ القسط\tالمبلغ\tحالة القسط\tتاريخ الدفع\n1\tمقدم\t01/01/2025\t250,000\tمدفوع\t03/01/2025\n2\tقسط ربع سنوي\t01/04/2025\t125,000\tغير مدفوع',
            'Inst. #\tDescription\tDue date\tAmount\tStatus\tPayment date\n1\tDown payment\t01/01/2025\t250,000\tPaid\t03/01/2025\n2\tQuarterly\t01/04/2025\t125,000\tUnpaid'
          )}
        />
      </div>

      {/* Step 3: Detected columns summary & optional interactive column mapping */}
      {pasteText.trim().length > 0 && parsed.columns.length > 0 && (
        <div className="imp-detect-bar">
          <div className="imp-detect-info">
            <strong>
              {text(
                `تم تحليل ${parsed.columns.length} عمود · ${activeRows.length} صف جاهز`,
                `Detected ${parsed.columns.length} columns · ${activeRows.length} rows ready`
              )}
            </strong>
            <span className="imp-detect-meta">{detectedRoleSummary}</span>
          </div>
          <button
            type="button"
            className="eos-btn-secondary imp-mini-btn"
            onClick={() => setMappingOpen(v => !v)}
          >
            <SlidersHorizontal size={14} />
            <span>
              {mappingOpen
                ? text('إخفاء الأعمدة', 'Hide mapping')
                : text('تعديل الأعمدة', 'Map columns')}
            </span>
          </button>
        </div>
      )}

      {mappingOpen && parsed.columns.length > 0 && (
        <div className="imp-mapping-panel">
          <div className="imp-mapping-controls">
            <label className="eos-field">
              <span>{text('صيغة التاريخ في الجدول', 'Date format in table')}</span>
              <select
                value={dateOrder}
                onChange={e => setDateOrder(e.target.value as PropertyImportDateOrder)}
              >
                <option value="auto">
                  {text(
                    `تلقائي (المكتشف: ${parsed.detectedDateOrder === 'dmy' ? 'يوم/شهر/سنة' : 'شهر/يوم/سنة'})`,
                    `Auto (detected: ${parsed.detectedDateOrder === 'dmy' ? 'DD/MM/YYYY' : 'MM/DD/YYYY'})`
                  )}
                </option>
                <option value="dmy">{text('يوم / شهر / سنة (DD/MM/YYYY)', 'Day / Month / Year (DD/MM/YYYY)')}</option>
                <option value="mdy">{text('شهر / يوم / سنة (MM/DD/YYYY)', 'Month / Day / Year (MM/DD/YYYY)')}</option>
              </select>
            </label>

            <label className="eos-field">
              <span>{text('صف العناوين', 'Header row')}</span>
              <select
                value={hasHeaderMode === 'auto' ? 'auto' : hasHeaderMode ? 'yes' : 'no'}
                onChange={e => {
                  const v = e.target.value;
                  setHasHeaderMode(v === 'auto' ? 'auto' : v === 'yes');
                }}
              >
                <option value="auto">
                  {text(
                    `تلقائي (${parsed.hasHeader ? 'يوجد عناوين' : 'بدون عناوين'})`,
                    `Auto (${parsed.hasHeader ? 'Header detected' : 'No header'})`
                  )}
                </option>
                <option value="yes">{text('الصف الأول عناوين', 'First row is headers')}</option>
                <option value="no">{text('كل الصفوف بيانات', 'All rows are data')}</option>
              </select>
            </label>
          </div>

          <div className="imp-mapping-grid">
            {parsed.columns.map(col => (
              <div key={col.index} className="imp-mapping-item">
                <div className="imp-mapping-item-head">
                  <strong>{col.header}</strong>
                  {col.sample && <small>{col.sample}</small>}
                </div>
                <select
                  aria-label={col.header}
                  value={col.role}
                  onChange={e =>
                    handleRoleChange(col.index, e.target.value as PropertyImportColumnRole)
                  }
                >
                  {(Object.keys(roleLabels) as PropertyImportColumnRole[]).map(role => (
                    <option key={role} value={role}>
                      {roleLabels[role]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unrecognized paste warning */}
      {pasteText.trim().length > 0 && parsed.rows.length === 0 && (
        <div className="eos-warning-box" role="alert">
          <span>
            {text(
              'لم يتم العثور على صفوف تحتوي على مبالغ صالحة. اضغط «تعديل الأعمدة» أعلاه لتحديد عمود المبلغ والتاريخ يدوياً، أو تأكد من نسخ الجدول كاملاً من Excel.',
              'No rows with valid amounts were detected. Tap "Map columns" above to assign the Amount and Date columns manually, or make sure the table was copied completely from Excel.'
            )}
          </span>
        </div>
      )}

      {/* Step 4: Live Preview KPIs + Unified Table + Confirm CTA */}
      {parsed.rows.length > 0 && (
        <div className="imp-preview-stack">
          {/* 2x2 KPI Grid — identical to Salary Planning & End of Service */}
          <div className="sp-kpi-grid" aria-label={text('ملخص الأقساط المستوردة', 'Imported schedule summary')}>
            <article className="sp-kpi-card">
              <span className="sp-kpi-label">{text('إجمالي الأقساط', 'Total installments')}</span>
              <strong className="sp-kpi-val is-bronze">
                {fmtAmount(grandTotal)}
              </strong>
              <span className="imp-kpi-sub">{currency}</span>
            </article>

            <article className="sp-kpi-card">
              <span className="sp-kpi-label">{text('الصفوف الجاهزة', 'Rows ready')}</span>
              <strong className="sp-kpi-val is-ink">{activeRows.length}</strong>
              <span className="imp-kpi-sub">
                {text(
                  `${paidRows.length} مدفوع · ${unpaidRows.length} متبقي`,
                  `${paidRows.length} paid · ${unpaidRows.length} remaining`
                )}
              </span>
            </article>

            <article className="sp-kpi-card">
              <span className="sp-kpi-label">{text('المدفوع فعلياً', 'Paid total')}</span>
              <strong className="sp-kpi-val imp-val-paid">{fmtAmount(paidSum)}</strong>
              <span className="imp-kpi-sub">
                {text(`${paidRows.length} قسط`, `${paidRows.length} rows`)}
              </span>
            </article>

            <article className="sp-kpi-card">
              <span className="sp-kpi-label">{text('المتبقي للسداد', 'Remaining total')}</span>
              <strong className="sp-kpi-val is-ink">{fmtAmount(unpaidSum)}</strong>
              <span className="imp-kpi-sub">
                {text(`${unpaidRows.length} قسط`, `${unpaidRows.length} rows`)}
              </span>
            </article>
          </div>

          {missingDateCount > 0 && (
            <div className="eos-insight">
              <p>
                {text(
                  `يوجد ${missingDateCount} صف بدون تاريخ استحقاق. يمكنك إدخال التاريخ مباشرة في الجدول أدناه أو تركه ليُربط بأول تاريخ في العقد.`,
                  `${missingDateCount} row(s) have no due date. You can enter a date directly in the table below or leave it to default to the earliest schedule date.`
                )}
              </p>
            </div>
          )}

          {/* Review Table using the exact .sp-budget-section + .sp-table-frame + .sp-table system */}
          <section className="sp-budget-section imp-table-section">
            <div className="sp-budget-head">
              <div className="sp-budget-title-group">
                <span className="sp-budget-eyebrow">
                  {text('مراجعة قبل الحفظ', 'PRE-IMPORT REVIEW')}
                </span>
                <h2>{text('جدول الأقساط المكتشف', 'Detected installment schedule')}</h2>
                <span className="sp-budget-brand-sub">
                  {text(
                    'اضغط على الحالة لتبديلها (مدفوع / متبقي / متأخر) أو × لاستبعاد أي صف',
                    'Tap status to toggle (Paid / Remaining / Overdue) or × to exclude a row'
                  )}
                </span>
              </div>
              {excludedCount > 0 && (
                <button
                  type="button"
                  className="eos-inline-link"
                  onClick={() => setExcludedIds({})}
                >
                  {text(`استعادة المستبعد (${excludedCount})`, `Restore excluded (${excludedCount})`)}
                </button>
              )}
            </div>

            <div className="sp-table-frame">
              <div className="sp-table-wrap">
                <table className="sp-table imp-preview-table">
                  <thead>
                    <tr>
                      <th className="imp-col-seq">#</th>
                      {hasLabelCol && (
                        <th className="imp-col-label">{text('البيان', 'Description')}</th>
                      )}
                      <th>{text('تاريخ القسط', 'Due date')}</th>
                      <th>{text('المبلغ', 'Amount')}</th>
                      <th>{text('الحالة', 'Status')}</th>
                      {hasPaidDateCol && <th>{text('تاريخ الدفع', 'Payment date')}</th>}
                      {hasMethodCol && <th>{text('طريقة الدفع', 'Method')}</th>}
                      {hasNotesCol && <th>{text('ملاحظات', 'Notes')}</th>}
                      {parsed.extraColumnHeaders.map(header => (
                        <th key={header}>{header}</th>
                      ))}
                      <th className="imp-col-act" aria-label={text('استبعاد', 'Exclude')} />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map(row => {
                      const rowTypeBadge =
                        row.rowType === 'maintenance'
                          ? text('صيانة', 'Maint.')
                          : row.rowType === 'annual'
                            ? text('سنوي', 'Annual')
                            : '';

                      return (
                        <tr key={row.id}>
                          <td className="imp-col-seq">{row.seq}</td>
                          {hasLabelCol && (
                            <td className="imp-col-label">
                              <span>{row.label || '—'}</span>
                              {rowTypeBadge && (
                                <small className="imp-row-type">{rowTypeBadge}</small>
                              )}
                            </td>
                          )}
                          <td className="imp-col-date">
                            {row.date ? (
                              <span dir="ltr">{row.date}</span>
                            ) : (
                              <input
                                type="date"
                                className="imp-inline-date"
                                aria-label={text('تاريخ القسط', 'Due date')}
                                value={dateOverrides[row.id] || ''}
                                onChange={e =>
                                  setDateOverrides(prev => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </td>
                          <td className="imp-col-amt" dir="ltr">
                            {fmtAmount(row.amount)}
                          </td>
                          <td className="imp-col-status">
                            <button
                              type="button"
                              className={`imp-status-btn is-${row.status}`}
                              onClick={() => cycleStatus(row)}
                            >
                              {row.status === 'paid'
                                ? text('مدفوع', 'Paid')
                                : row.status === 'overdue'
                                  ? text('متأخر', 'Overdue')
                                  : text('متبقي', 'Remaining')}
                            </button>
                          </td>
                          {hasPaidDateCol && (
                            <td className="imp-col-date">
                              <span dir="ltr">{row.paidDate || '—'}</span>
                            </td>
                          )}
                          {hasMethodCol && (
                            <td className="imp-col-text">{row.paymentMethod || '—'}</td>
                          )}
                          {hasNotesCol && (
                            <td className="imp-col-text">{row.notes || '—'}</td>
                          )}
                          {parsed.extraColumnHeaders.map(header => (
                            <td key={header} className="imp-col-text">
                              {row.extra[header] || '—'}
                            </td>
                          ))}
                          <td className="imp-col-act">
                            <button
                              type="button"
                              className="imp-remove-row-btn"
                              aria-label={text('استبعاد الصف', 'Exclude row')}
                              onClick={() =>
                                setExcludedIds(prev => ({ ...prev, [row.id]: true }))
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="sp-row-net-total">
                      <td colSpan={hasLabelCol ? 3 : 2}>
                        {text(`الإجمالي (${activeRows.length} قسط)`, `Total (${activeRows.length} rows)`)}
                      </td>
                      <td dir="ltr">{fmtAmount(grandTotal)}</td>
                      <td colSpan={Math.max(1, totalTableCols - (hasLabelCol ? 4 : 3))}>
                        {text(
                          `${paidRows.length} مدفوع · ${unpaidRows.length} متبقي`,
                          `${paidRows.length} paid · ${unpaidRows.length} remaining`
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {activeRows.length > 25 && (
              <div className="imp-show-all-wrap">
                <button
                  type="button"
                  className="eos-btn-secondary"
                  onClick={() => setShowAllRows(v => !v)}
                >
                  {showAllRows
                    ? text('عرض أول 25 صف فقط', 'Show first 25 rows only')
                    : text(`عرض كل الصفوف (${activeRows.length})`, `Show all ${activeRows.length} rows`)}
                </button>
              </div>
            )}
          </section>

          {/* Transparent skipped rows disclosure */}
          {nonHeaderSkipped.length > 0 && (
            <details className="eos-legal-details">
              <summary>
                {text(
                  `تم تجاهل ${nonHeaderSkipped.length} سطر غير قسط (مثل صف الإجمالي أو سطور فارغة من المبلغ)`,
                  `Skipped ${nonHeaderSkipped.length} non-installment line(s) (summary/total or missing amount)`
                )}
              </summary>
              <div className="imp-skipped-list">
                {nonHeaderSkipped.slice(0, 15).map((item, idx) => (
                  <div key={`${item.lineNumber}-${idx}`} className="imp-skipped-row">
                    <strong>
                      {text(`سطر ${item.lineNumber}`, `Line ${item.lineNumber}`)} ·{' '}
                      {item.reason === 'summary'
                        ? text('صف إجمالي', 'Total row')
                        : text('بدون مبلغ صالح', 'No valid amount')}
                    </strong>
                    <span>{item.rawText}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Confirm CTA */}
          <div className="imp-confirm-bar">
            <span className="imp-confirm-note">
              {!propertyTitle.trim()
                ? text(
                    'أدخل اسم العقار في الأعلى لتفعيل الحفظ.',
                    'Enter the property name above to save.'
                  )
                : text(
                    'سيتم إنشاء العقار وربط جميع الصفوف الظاهرة بحالاتها وتواريخ دفعها.',
                    'The property and all rows above will be saved with their statuses and payment dates.'
                  )}
            </span>
            <button
              type="button"
              className="eos-btn-primary imp-confirm-btn"
              disabled={!activeRows.length}
              onClick={handleConfirmImport}
            >
              <Check size={16} />
              <span>
                {text(
                  `تأكيد استيراد العقار (${activeRows.length} قسط)`,
                  `Confirm property import (${activeRows.length} rows)`
                )}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Status / success feedback */}
      {feedback && (
        <div
          className={`imp-feedback is-${feedback.kind}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{feedback.message}</span>
          {feedback.kind === 'success' && feedback.scheduleId && onOpenSchedule && (
            <button
              type="button"
              className="eos-inline-link"
              onClick={() => onOpenSchedule(feedback.scheduleId!)}
            >
              {text('فتح جدول الأقساط', 'Open schedule')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
