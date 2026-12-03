import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardPaste, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react';
import { parseFlexibleNumber } from '../domain/money';
import {
  buildImportedPropertyPayload,
  parsePropertyImportTable,
  type ImportedPropertyAssetInput,
  type ImportedPropertyInstallmentInput,
  type PropertyImportColumnRole,
  type PropertyImportDateOrder,
  type PropertyImportRow,
  type PropertyImportSpecialChoice,
  type PropertyImportStatus,
} from '../domain/property-import';

export type { ImportedPropertyAssetInput, ImportedPropertyInstallmentInput };

type Props = {
  language: 'ar' | 'en';
  onImport: (payload: {
    asset: ImportedPropertyAssetInput;
    installments: ImportedPropertyInstallmentInput[];
  }) => void;
  onOpenSchedule?: (scheduleId: string) => void;
  onViewAsset?: (assetId: string) => void;
  onClose?: () => void;
};

const CURRENCIES = ['EGP', 'KWD', 'USD', 'SAR', 'AED', 'EUR', 'GBP'] as const;

export function PropertyExcelImporter({ language, onImport, onOpenSchedule, onViewAsset, onClose }: Props) {
  const rtl = language === 'ar';
  const text = (ar: string, en: string) => (rtl ? ar : en);

  const [propertyTitle, setPropertyTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [propertyArea, setPropertyArea] = useState('');
  const [propertyValue, setPropertyValue] = useState('');
  const [valueTouched, setValueTouched] = useState(false);
  const [currency, setCurrency] = useState<string>('EGP');
  const [pasteText, setPasteText] = useState('');
  const [columnOverrides, setColumnOverrides] = useState<Record<number, PropertyImportColumnRole>>({});
  const [dateOrder, setDateOrder] = useState<PropertyImportDateOrder>('auto');
  const [hasHeaderMode, setHasHeaderMode] = useState<'auto' | boolean>('auto');
  const [mappingOpen, setMappingOpen] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);

  // Down payment & maintenance deposit configuration (pick a row from the table OR enter manually)
  const [dpChoice, setDpChoice] = useState<PropertyImportSpecialChoice>({ mode: 'none', status: 'paid' });
  const [dpTouched, setDpTouched] = useState(false);
  const [maintChoice, setMaintChoice] = useState<PropertyImportSpecialChoice>({ mode: 'none', status: 'upcoming' });
  const [maintTouched, setMaintTouched] = useState(false);

  // Per-row interactive overrides before confirm (status toggle, missing date fill, or exclusion)
  const [statusOverrides, setStatusOverrides] = useState<Record<string, PropertyImportStatus>>({});
  const [dateOverrides, setDateOverrides] = useState<Record<string, string>>({});
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});

  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error' | 'info';
    message: string;
    scheduleId?: string;
    assetId?: string;
  } | null>(null);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);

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

  // Sync auto-detected down payment & maintenance rows unless user manually chose
  useEffect(() => {
    if (!dpTouched) {
      if (parsed.detectedDownPaymentRowId && !excludedIds[parsed.detectedDownPaymentRowId]) {
        setDpChoice({ mode: 'row', rowId: parsed.detectedDownPaymentRowId, status: 'paid' });
      } else {
        setDpChoice({ mode: 'none', status: 'paid' });
      }
    }
  }, [parsed.detectedDownPaymentRowId, dpTouched, excludedIds]);

  useEffect(() => {
    if (!maintTouched) {
      if (parsed.detectedMaintenanceRowId && !excludedIds[parsed.detectedMaintenanceRowId]) {
        setMaintChoice({ mode: 'row', rowId: parsed.detectedMaintenanceRowId, status: 'upcoming' });
      } else {
        setMaintChoice({ mode: 'none', status: 'upcoming' });
      }
    }
  }, [parsed.detectedMaintenanceRowId, maintTouched, excludedIds]);

  const excludedCount = parsed.rows.length - activeRows.length;

  const selectedDpRow =
    dpChoice.mode === 'row' && dpChoice.rowId
      ? activeRows.find(row => row.id === dpChoice.rowId)
      : undefined;

  const selectedMaintRow =
    maintChoice.mode === 'row' && maintChoice.rowId && maintChoice.rowId !== selectedDpRow?.id
      ? activeRows.find(row => row.id === maintChoice.rowId)
      : undefined;

  const maintenanceTotal = useMemo(() => {
    if (selectedMaintRow) return selectedMaintRow.amount;
    if (maintChoice.mode === 'manual') return Math.max(0, parseFlexibleNumber(maintChoice.amount || 0));
    return 0;
  }, [selectedMaintRow, maintChoice]);

  const manualDpAmount =
    dpChoice.mode === 'manual' ? Math.max(0, parseFlexibleNumber(dpChoice.amount || 0)) : 0;

  const regularTotal = useMemo(() => {
    const rowsExclMaint = activeRows
      .filter(row => row.id !== selectedMaintRow?.id && (maintChoice.mode !== 'none' || row.rowType !== 'maintenance'))
      .reduce((sum, row) => sum + row.amount, 0);
    return rowsExclMaint + manualDpAmount;
  }, [activeRows, selectedMaintRow, maintChoice.mode, manualDpAmount]);

  const grandTotal = useMemo(
    () =>
      activeRows.reduce((sum, row) => sum + row.amount, 0) +
      manualDpAmount +
      (maintChoice.mode === 'manual' ? maintenanceTotal : 0),
    [activeRows, manualDpAmount, maintChoice.mode, maintenanceTotal]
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
    () =>
      paidRows.reduce((sum, row) => sum + row.amount, 0) +
      (dpChoice.mode === 'manual' && dpChoice.status === 'paid' ? manualDpAmount : 0) +
      (maintChoice.mode === 'manual' && maintChoice.status === 'paid' ? maintenanceTotal : 0),
    [paidRows, dpChoice, manualDpAmount, maintChoice, maintenanceTotal]
  );
  const unpaidSum = useMemo(
    () =>
      unpaidRows.reduce((sum, row) => sum + row.amount, 0) +
      (dpChoice.mode === 'manual' && dpChoice.status !== 'paid' ? manualDpAmount : 0) +
      (maintChoice.mode === 'manual' && maintChoice.status !== 'paid' ? maintenanceTotal : 0),
    [unpaidRows, dpChoice, manualDpAmount, maintChoice, maintenanceTotal]
  );

  const effectiveUnitValue = useMemo(() => {
    const entered = parseFlexibleNumber(propertyValue);
    return entered > 0 ? entered : regularTotal;
  }, [propertyValue, regularTotal]);

  const areaNum = parseFlexibleNumber(propertyArea);
  const computedPricePerMeter = areaNum > 0 && effectiveUnitValue > 0 ? effectiveUnitValue / areaNum : 0;

  // Auto-suggest property title from an optional title line above Excel headers
  useEffect(() => {
    if (!titleTouched && parsed.suggestedTitle) {
      setPropertyTitle(parsed.suggestedTitle);
    }
  }, [parsed.suggestedTitle, titleTouched]);

  // Auto-suggest property value (unit price excluding maintenance deposit) if user hasn't manually typed one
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
    setDpTouched(false);
    setMaintTouched(false);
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
    const payload = buildImportedPropertyPayload({
      propertyTitle,
      suggestedTitle: parsed.suggestedTitle,
      propertyValue,
      area: propertyArea,
      currency,
      activeRows,
      downPaymentChoice: dpChoice,
      maintenanceChoice: maintChoice,
      language,
    });

    if (!payload) {
      setFeedback({
        kind: 'error',
        message: text(
          'لا توجد صفوف أقساط صالحة للاستيراد.',
          'There are no valid installment rows to import.'
        ),
      });
      return;
    }

    onImport({ asset: payload.asset, installments: payload.installments });

    setFeedback({
      kind: 'success',
      message: payload.usedFallbackTitle
        ? text(
            `تم استيراد «${payload.resolvedTitle}» بنجاح وربط ${payload.installments.length} قسط (${payload.paidCount} مدفوع · ${payload.unpaidCount} متبقي). يمكنك تعديل الاسم في أي وقت.`,
            `Imported "${payload.resolvedTitle}" with ${payload.installments.length} linked installments (${payload.paidCount} paid · ${payload.unpaidCount} remaining). You can rename it anytime.`
          )
        : text(
            `تم استيراد «${payload.resolvedTitle}» بنجاح وربط ${payload.installments.length} قسط (${payload.paidCount} مدفوع · ${payload.unpaidCount} متبقي).`,
            `Imported "${payload.resolvedTitle}" with ${payload.installments.length} linked installments (${payload.paidCount} paid · ${payload.unpaidCount} remaining).`
          ),
      scheduleId: payload.installments[0]?.scheduleId,
      assetId: payload.asset.id,
    });

    setPasteText('');
    setPropertyTitle('');
    setTitleTouched(false);
    setPropertyArea('');
    setPropertyValue('');
    setValueTouched(false);
    setDpChoice({ mode: 'none', status: 'paid' });
    setDpTouched(false);
    setMaintChoice({ mode: 'none', status: 'upcoming' });
    setMaintTouched(false);
    setColumnOverrides({});
    setStatusOverrides({});
    setDateOverrides({});
    setExcludedIds({});
    setMappingOpen(false);
    setShowAllRows(false);

    requestAnimationFrame(() => {
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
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
        {onClose && (
          <button
            type="button"
            className="imp-close-btn"
            onClick={onClose}
            aria-label={text('إغلاق', 'Close')}
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Visible status / success feedback right below the header */}
      {feedback && (
        <div
          ref={feedbackRef}
          className={`imp-feedback is-${feedback.kind}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{feedback.message}</span>
          {feedback.kind === 'success' && (
            <div className="imp-feedback-actions">
              {feedback.assetId && onViewAsset && (
                <button
                  type="button"
                  className="eos-inline-link"
                  onClick={() => onViewAsset(feedback.assetId!)}
                >
                  {text('عرض تفاصيل العقار', 'View property')}
                </button>
              )}
              {feedback.scheduleId && onOpenSchedule && (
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
        </div>
      )}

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
              setTitleTouched(true);
              if (feedback?.kind === 'error') setFeedback(null);
            }}
            placeholder={text('مثال: شقة العاصمة الإدارية (اختياري)', 'e.g. New Capital apartment (optional)')}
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
          <span>{text('المساحة (م²)', 'Area (m²)')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={propertyArea}
            onChange={e => setPropertyArea(e.target.value)}
            placeholder={text('مثال: 115', 'e.g. 115')}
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

        {computedPricePerMeter > 0 && (
          <div className="eos-field">
            <span>{text('سعر المتر دون الوديعة (تلقائي)', 'Price per m² (auto)')}</span>
            <div className="imp-readonly-pill" dir="ltr">
              {fmtAmount(computedPricePerMeter)} {currency} / {text('م²', 'm²')}
            </div>
          </div>
        )}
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
              <span className="sp-kpi-label">{text('قيمة الشقة دون الوديعة', 'Unit price (excl. deposit)')}</span>
              <strong className="sp-kpi-val is-bronze">
                {fmtAmount(effectiveUnitValue)}
              </strong>
              <span className="imp-kpi-sub">
                {computedPricePerMeter > 0
                  ? `${fmtAmount(computedPricePerMeter)} ${currency}/${text('م²', 'm²')}`
                  : currency}
              </span>
            </article>

            <article className="sp-kpi-card">
              <span className="sp-kpi-label">{text('وديعة الصيانة', 'Maintenance deposit')}</span>
              <strong className="sp-kpi-val is-ink">{fmtAmount(maintenanceTotal)}</strong>
              <span className="imp-kpi-sub">
                {maintenanceTotal > 0
                  ? text(
                      `الإجمالي شامل الوديعة: ${fmtAmount(effectiveUnitValue + maintenanceTotal)}`,
                      `Total incl. deposit: ${fmtAmount(effectiveUnitValue + maintenanceTotal)}`
                    )
                  : text('اخترها من الجدول أو أدخلها أدناه', 'Pick from table or enter below')}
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

          {/* Dedicated Down Payment & Maintenance Deposit picker (from table OR manual) */}
          <div className="imp-special-panel">
            <div className="imp-special-card">
              <label className="eos-field">
                <span>{text('الدفعة المقدمة (المقدم)', 'Down payment')}</span>
                <select
                  value={dpChoice.mode === 'row' ? `row:${dpChoice.rowId || ''}` : dpChoice.mode}
                  onChange={e => {
                    const val = e.target.value;
                    setDpTouched(true);
                    if (val === 'none') {
                      setDpChoice({ mode: 'none', status: 'paid' });
                    } else if (val === 'manual') {
                      setDpChoice(prev => ({ ...prev, mode: 'manual', rowId: undefined, status: prev.status || 'paid' }));
                    } else if (val.startsWith('row:')) {
                      const rowId = val.slice(4);
                      setDpChoice({ mode: 'row', rowId, status: 'paid' });
                      if (maintChoice.mode === 'row' && maintChoice.rowId === rowId) {
                        setMaintChoice({ mode: 'none', status: 'upcoming' });
                      }
                    }
                  }}
                >
                  <option value="none">{text('غير محدد (بدون فصل مقدم)', 'Not specified')}</option>
                  <option value="manual">{text('إدخال قيمة المقدم يدوياً', 'Enter manually')}</option>
                  <optgroup label={text('اختيار صف من الجدول المستورد', 'Pick a row from table')}>
                    {activeRows.map(row => (
                      <option key={row.id} value={`row:${row.id}`}>
                        #{row.seq} · {row.label ? `${row.label} · ` : ''}{row.date || '—'} · {fmtAmount(row.amount)} {currency}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              {dpChoice.mode === 'manual' && (
                <div className="imp-special-manual-grid">
                  <label className="eos-field">
                    <span>{text('قيمة المقدم', 'Amount')}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={dpChoice.amount || ''}
                      onChange={e => setDpChoice(prev => ({ ...prev, amount: e.target.value }))}
                      placeholder="0"
                    />
                  </label>
                  <label className="eos-field">
                    <span>{text('الحالة', 'Status')}</span>
                    <select
                      value={dpChoice.status || 'paid'}
                      onChange={e => setDpChoice(prev => ({ ...prev, status: e.target.value as 'paid' | 'upcoming' }))}
                    >
                      <option value="paid">{text('مدفوع', 'Paid')}</option>
                      <option value="upcoming">{text('غير مدفوع', 'Unpaid')}</option>
                    </select>
                  </label>
                  <label className="eos-field">
                    <span>{text('تاريخ دفع المقدم', 'Payment date')}</span>
                    <input
                      type="date"
                      value={dpChoice.date || ''}
                      onChange={e => setDpChoice(prev => ({ ...prev, date: e.target.value }))}
                    />
                  </label>
                  <label className="eos-field">
                    <span>{text('طريقة الدفع', 'Method')}</span>
                    <select
                      value={dpChoice.paymentMethod || ''}
                      onChange={e => setDpChoice(prev => ({ ...prev, paymentMethod: e.target.value }))}
                    >
                      <option value="">{text('غير محدد', 'Not specified')}</option>
                      {currency === 'EGP' ? (
                        <option value="qnb_bank">{text('بنك QNB', 'QNB Bank')}</option>
                      ) : (
                        <>
                          <option value="cash">{text('كاش', 'Cash')}</option>
                          <option value="warba_bank">{text('بنك وربة', 'Warba Bank')}</option>
                          <option value="burgan_bank">{text('بنك برقان', 'Burgan Bank')}</option>
                          <option value="warba_visa">{text('فيزا وربة', 'Warba Visa')}</option>
                          <option value="kfh_visa">{text('فيزا بيت التمويل', 'KFH Visa')}</option>
                        </>
                      )}
                      {dpChoice.paymentMethod && !['cash', 'warba_bank', 'burgan_bank', 'warba_visa', 'kfh_visa', 'qnb_bank'].includes(dpChoice.paymentMethod) && (
                        <option value={dpChoice.paymentMethod}>{dpChoice.paymentMethod}</option>
                      )}
                    </select>
                  </label>
                </div>
              )}
            </div>

            <div className="imp-special-card">
              <label className="eos-field">
                <span>{text('وديعة الصيانة', 'Maintenance deposit')}</span>
                <select
                  value={maintChoice.mode === 'row' ? `row:${maintChoice.rowId || ''}` : maintChoice.mode}
                  onChange={e => {
                    const val = e.target.value;
                    setMaintTouched(true);
                    if (val === 'none') {
                      setMaintChoice({ mode: 'none', status: 'upcoming' });
                    } else if (val === 'manual') {
                      setMaintChoice(prev => ({ ...prev, mode: 'manual', rowId: undefined, status: prev.status || 'upcoming' }));
                    } else if (val.startsWith('row:')) {
                      const rowId = val.slice(4);
                      setMaintChoice({ mode: 'row', rowId, status: 'upcoming' });
                      if (dpChoice.mode === 'row' && dpChoice.rowId === rowId) {
                        setDpChoice({ mode: 'none', status: 'paid' });
                      }
                    }
                  }}
                >
                  <option value="none">{text('غير محددة', 'Not specified')}</option>
                  <option value="manual">{text('إدخال وديعة الصيانة يدوياً', 'Enter manually')}</option>
                  <optgroup label={text('اختيار صف من الجدول المستورد', 'Pick a row from table')}>
                    {activeRows.map(row => (
                      <option key={row.id} value={`row:${row.id}`}>
                        #{row.seq} · {row.label ? `${row.label} · ` : ''}{row.date || '—'} · {fmtAmount(row.amount)} {currency}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>

              {maintChoice.mode === 'manual' && (
                <div className="imp-special-manual-grid">
                  <label className="eos-field">
                    <span>{text('قيمة الوديعة', 'Amount')}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={maintChoice.amount || ''}
                      onChange={e => setMaintChoice(prev => ({ ...prev, amount: e.target.value }))}
                      placeholder="0"
                    />
                  </label>
                  <label className="eos-field">
                    <span>{text('الحالة', 'Status')}</span>
                    <select
                      value={maintChoice.status || 'upcoming'}
                      onChange={e => setMaintChoice(prev => ({ ...prev, status: e.target.value as 'paid' | 'upcoming' }))}
                    >
                      <option value="upcoming">{text('غير مدفوعة', 'Unpaid')}</option>
                      <option value="paid">{text('مدفوعة', 'Paid')}</option>
                    </select>
                  </label>
                  <label className="eos-field">
                    <span>{text('تاريخ الوديعة', 'Deposit date')}</span>
                    <input
                      type="date"
                      value={maintChoice.date || ''}
                      onChange={e => setMaintChoice(prev => ({ ...prev, date: e.target.value }))}
                    />
                  </label>
                </div>
              )}
            </div>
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
                      const isDpRow = selectedDpRow?.id === row.id;
                      const isMaintRow =
                        selectedMaintRow?.id === row.id ||
                        (maintChoice.mode === 'none' && row.rowType === 'maintenance');
                      const rowTypeBadge = isDpRow
                        ? text('مقدم', 'Down pmt')
                        : isMaintRow
                          ? text('وديعة صيانة', 'Maint.')
                          : row.rowType === 'annual'
                            ? text('سنوي', 'Annual')
                            : '';

                      return (
                        <tr key={row.id}>
                          <td className="imp-col-seq">
                            <span>{row.seq}</span>
                            {!hasLabelCol && rowTypeBadge && (
                              <small className="imp-row-type">{rowTypeBadge}</small>
                            )}
                          </td>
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
            {!propertyTitle.trim() ? (
              <label className="eos-field imp-inline-title-field">
                <span>
                  {text(
                    'اسم العقار (اختياري — يُحفظ تلقائياً باسم افتراضي إن تُرك فارغاً)',
                    'Property name (optional — auto-named if left blank)'
                  )}
                </span>
                <input
                  type="text"
                  value={propertyTitle}
                  onChange={e => {
                    setPropertyTitle(e.target.value);
                    setTitleTouched(true);
                  }}
                  placeholder={text('مثال: شقة العاصمة الإدارية', 'e.g. New Capital apartment')}
                />
              </label>
            ) : (
              <span className="imp-confirm-note">
                {text(
                  `سيتم إنشاء «${propertyTitle.trim()}» وربط جميع الصفوف الظاهرة بحالاتها وتواريخ دفعها.`,
                  `"${propertyTitle.trim()}" and all rows above will be saved with their statuses and payment dates.`
                )}
              </span>
            )}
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
    </section>
  );
}
