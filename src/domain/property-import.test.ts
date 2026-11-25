import { describe, expect, it } from 'vitest';
import { computePropertyFinancials, type FinanceRecord } from './finance-selectors';
import {
  buildImportedPropertyPayload,
  parsePropertyImportTable,
  parseSpreadsheetAmount,
  parseSpreadsheetDate,
} from './property-import';

describe('property Excel import parser', () => {
  it('recognizes all columns including status, payment date, payment method, notes, and extra columns without dropping unpaid rows', () => {
    const pasted = [
      'رقم القسط\tالبيان\tتاريخ القسط\tمبلغ القسط\tحالة القسط\tتاريخ الدفع\tطريقة الدفع\tرقم الشيك\tملاحظات',
      '1\tمقدم التعاقد\t01/01/2025\t250,000\tمدفوع\t03/01/2025\tتحويل بنكي\tCHQ-101\tدفعة أولى',
      '2\tقسط ربع سنوي\t01/04/2025\t125,000\tمدفوع\t05/04/2025\tكاش\tCHQ-102\t',
      '3\tقسط ربع سنوي\t01/07/2025\t125,000\tغير مدفوع\t\t\tCHQ-103\tمستحق قريبا',
      '4\tدفعة سنوية\t01/01/2026\t200,000\tمتبقي\t\t\tCHQ-104\t',
      '5\tوديعة صيانة\t01/06/2026\t150,000\tمتأخر\t\t\tCHQ-105\tعند الاستلام',
      'الإجمالي\t\t\t850,000\t\t\t\t\t',
    ].join('\n');

    const result = parsePropertyImportTable(pasted);

    expect(result.hasHeader).toBe(true);
    expect(result.rows).toHaveLength(5);
    expect(result.skippedRows.some(s => s.reason === 'summary')).toBe(true);

    // Row 1: paid with distinct payment date
    expect(result.rows[0]).toMatchObject({
      seq: '1',
      label: 'مقدم التعاقد',
      date: '2025-01-01',
      amount: 250000,
      status: 'paid',
      paidDate: '2025-01-03',
      paymentMethod: 'تحويل بنكي',
      notes: 'دفعة أولى',
      rowType: 'regular',
    });

    // Row 3: unpaid with blank payment date is NOT dropped!
    expect(result.rows[2]).toMatchObject({
      seq: '3',
      date: '2025-07-01',
      amount: 125000,
      status: 'upcoming',
      paidDate: '',
    });

    // Row 4: annual classification
    expect(result.rows[3].rowType).toBe('annual');

    // Row 5: maintenance + overdue status
    expect(result.rows[4]).toMatchObject({
      rowType: 'maintenance',
      status: 'overdue',
    });
  });

  it('handles US-format MM/DD/YYYY dates where day > 12 without dropping any rows', () => {
    const pasted = [
      'Installment #\tDue Date\tAmount\tStatus\tPayment Date',
      '1\t1/15/2025\t50,000\tPaid\t1/18/2025',
      '2\t4/25/2025\t50,000\tPaid\t4/24/2025',
      '3\t11/30/2025\t50,000\tUnpaid\t',
      '4\t12/20/2025\t50,000\tUpcoming\t',
    ].join('\n');

    const result = parsePropertyImportTable(pasted);
    expect(result.detectedDateOrder).toBe('mdy');
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0].date).toBe('2025-01-15');
    expect(result.rows[0].paidDate).toBe('2025-01-18');
    expect(result.rows[2].date).toBe('2025-11-30');
    expect(result.rows[3].date).toBe('2025-12-20');
  });

  it('infers paid status automatically when payment date is filled and status is blank', () => {
    const pasted = [
      'تاريخ القسط\tالمبلغ\tالحالة\tتاريخ الدفع',
      '15/02/2025\t80,000\t\t20/02/2025',
      '15/05/2025\t80,000\t\t',
    ].join('\n');

    const result = parsePropertyImportTable(pasted);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].status).toBe('paid');
    expect(result.rows[0].paidDate).toBe('2025-02-20');
    expect(result.rows[1].status).toBe('upcoming');
    expect(result.rows[1].paidDate).toBe('');
  });

  it('parses headerless Excel paste with Arabic digits, currency text, and payment dates', () => {
    const pasted = [
      '١\t١٥/٠٣/٢٠٢٥\t١٢٠٬٠٠٠ ج.م\tمدفوع\t١٨/٠٣/٢٠٢٥',
      '٢\t١٥/٠٦/٢٠٢٥\t١٢٠٬٠٠٠ ج.م\tغير مدفوع\t',
      '٣\t١٥/٠٩/٢٠٢٥\t١٢٠٬٠٠٠ ج.م\tمتبقي\t',
    ].join('\n');

    const result = parsePropertyImportTable(pasted);
    expect(result.hasHeader).toBe(false);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]).toMatchObject({
      seq: '١',
      date: '2025-03-15',
      amount: 120000,
      status: 'paid',
      paidDate: '2025-03-18',
    });
    expect(result.rows[1].status).toBe('upcoming');
    expect(result.rows[2].date).toBe('2025-09-15');
  });

  it('keeps extra unmapped columns (like remaining balance or bank ref) and preserves rows whose due date is empty when payment date exists', () => {
    const pasted = [
      'البيان\tتاريخ الاستحقاق\tالمبلغ\tالحالة\tتاريخ الدفع\tالمتبقي بعد القسط',
      'مقدم حجز\t\t100,000\tمدفوع\t10/01/2025\t900,000',
      'قسط 1\t10/04/2025\t100,000\tمدفوع\t12/04/2025\t800,000',
    ].join('\n');

    const result = parsePropertyImportTable(pasted);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].date).toBe('2025-01-10');
    expect(result.rows[0].paidDate).toBe('2025-01-10');
    expect(result.extraColumnHeaders).toContain('المتبقي بعد القسط');
    expect(result.rows[0].extra['المتبقي بعد القسط']).toBe('900,000');
  });

  it('parses Arabic month names, English month names, Excel serials, and European amounts', () => {
    expect(parseSpreadsheetDate('15 يناير 2026')).toBe('2026-01-15');
    expect(parseSpreadsheetDate('25-Mar-2026')).toBe('2026-03-25');
    expect(parseSpreadsheetDate('45658')).toBe('2025-01-01');
    expect(parseSpreadsheetDate('\u200F2026/08/14\u200E')).toBe('2026-08-14');
    expect(parseSpreadsheetAmount('150.000,50 EGP')).toBe(150000.5);
    expect(parseSpreadsheetAmount('٢٥٠٬٥٠٠ ج.م')).toBe(250500);
  });

  it('extracts a pre-header title line and always builds a valid import payload even when propertyTitle is left blank', () => {
    const pasted = [
      'شقة مدينتي B12',
      'الرقم\tتاريخ القسط\tالمبلغ\tحالة القسط\tتاريخ الدفع',
      '1\t01/01/2025\t200,000\tمدفوع\t02/01/2025',
      '2\t01/04/2025\t100,000\tغير مدفوع\t',
      '3\t01/07/2025\t100,000\tمتبقي\t',
    ].join('\n');

    const parsed = parsePropertyImportTable(pasted);
    expect(parsed.suggestedTitle).toBe('شقة مدينتي B12');

    const payload = buildImportedPropertyPayload({
      propertyTitle: '',
      suggestedTitle: parsed.suggestedTitle,
      propertyValue: '',
      currency: 'EGP',
      activeRows: parsed.rows,
      language: 'ar',
      now: new Date('2026-11-25T10:00:00Z'),
    });

    expect(payload).not.toBeNull();
    expect(payload!.resolvedTitle).toBe('شقة مدينتي B12');
    expect(payload!.usedFallbackTitle).toBe(true);
    expect(payload!.asset.title).toBe('شقة مدينتي B12');
    expect(payload!.asset.amount).toBe('400000.000');
    expect(payload!.installments).toHaveLength(3);
    expect(payload!.installments[0]).toMatchObject({
      status: 'paid',
      paidDate: '2025-01-02',
      assetId: payload!.asset.id,
    });
    expect(payload!.installments[1].status).toBe('upcoming');
    expect(payload!.installments[1].paidDate).toBeUndefined();

    // Verify full compatibility with computePropertyFinancials
    const financials = computePropertyFinancials(
      payload!.asset as unknown as FinanceRecord,
      payload!.installments as unknown as FinanceRecord[]
    );
    expect(financials.totalCost).toBe(400000);
    expect(financials.totalPaid).toBe(200000);
    expect(financials.totalRemaining).toBe(200000);
    expect(financials.ownerLiability).toBe(200000);
  });

  it('generates an automatic dated fallback title when both propertyTitle and suggestedTitle are blank', () => {
    const pasted = [
      'تاريخ القسط\tالمبلغ\tالحالة',
      '01/05/2025\t50,000\tمدفوع',
      '01/08/2025\t50,000\tغير مدفوع',
    ].join('\n');

    const parsed = parsePropertyImportTable(pasted);
    const payload = buildImportedPropertyPayload({
      propertyTitle: '',
      suggestedTitle: parsed.suggestedTitle,
      propertyValue: '',
      currency: 'EGP',
      activeRows: parsed.rows,
      language: 'ar',
      now: new Date('2026-11-25T10:00:00Z'),
    });

    expect(payload).not.toBeNull();
    expect(payload!.resolvedTitle).toBe('عقار مستورد · 2026-11-25');
    expect(payload!.installments).toHaveLength(2);
    expect(payload!.paidCount).toBe(1);
    expect(payload!.unpaidCount).toBe(1);
  });

  it('detects sparse paid rows (3 of 14) even without headers, and auto-detects down payment and maintenance deposit rows', () => {
    const rows = [
      '1\tالدفعة المقدمة\t2026-05-31\t200,000\tمدفوع\t2026-05-31',
      '2\tقسط 1\t2026-06-14\t150,000\t\t',
      '3\tقسط 2\t2026-06-14\t75,000\tمدفوع\t2026-06-14',
      '4\tقسط 3\t2026-09-14\t175,000\tمدفوع\t2026-09-14',
      '5\tقسط 4\t2026-12-14\t150,000\t\t',
      '6\tقسط 5\t2027-03-14\t150,000\t\t',
      '7\tقسط 6\t2027-06-14\t150,000\t\t',
      '8\tقسط 7\t2027-09-14\t150,000\t\t',
      '9\tقسط 8\t2027-12-14\t150,000\t\t',
      '10\tقسط 9\t2028-03-14\t150,000\t\t',
      '11\tقسط 10\t2028-06-14\t150,000\t\t',
      '12\tقسط 11\t2028-09-14\t150,000\t\t',
      '13\tقسط 12\t2028-12-14\t396,518\t\t',
      '14\tوديعة الصيانة\t2029-03-14\t150,000\t\t',
    ].join('\n');

    const parsed = parsePropertyImportTable(rows);
    expect(parsed.rows).toHaveLength(14);
    expect(parsed.rows.filter(r => r.status === 'paid')).toHaveLength(3);
    expect(parsed.detectedDownPaymentRowId).toBe(parsed.rows[0].id);
    expect(parsed.detectedMaintenanceRowId).toBe(parsed.rows[13].id);

    const payload = buildImportedPropertyPayload({
      propertyTitle: 'شقة 115 متر',
      suggestedTitle: parsed.suggestedTitle,
      propertyValue: '',
      area: '115',
      currency: 'EGP',
      activeRows: parsed.rows,
      downPaymentChoice: { mode: 'row', rowId: parsed.rows[0].id },
      maintenanceChoice: { mode: 'row', rowId: parsed.rows[13].id },
      language: 'ar',
      now: new Date('2026-11-25T10:00:00Z'),
    });

    expect(payload).not.toBeNull();
    // Row 1 moved into downPayment (so 13 installment rows remain, including 1 maintenance row)
    expect(payload!.installments).toHaveLength(13);
    expect(payload!.installments.filter(r => r.rowType === 'maintenance')).toHaveLength(1);
    expect(payload!.asset.area).toBe('115');
    expect(Number(payload!.asset.pricePerMeter)).toBeCloseTo(2196518 / 115, 4);

    // Verify ZERO double-counting in computePropertyFinancials
    const fin = computePropertyFinancials(
      payload!.asset as unknown as FinanceRecord,
      payload!.installments as unknown as FinanceRecord[]
    );
    expect(fin.propertyValue).toBe(2196518);
    expect(fin.maintenanceDeposit).toBe(150000);
    expect(fin.totalCost).toBe(2346518);
    expect(fin.downPaymentPaid).toBe(200000);
    expect(fin.totalPaid).toBe(450000);
    expect(fin.totalRemaining).toBe(1896518);
  });

  it('supports manual down payment and manual maintenance deposit alongside area auto price-per-meter', () => {
    const pasted = [
      'الرقم\tتاريخ القسط\tالمبلغ\tالحالة',
      '1\t01/01/2026\t100,000\tمدفوع',
      '2\t01/04/2026\t100,000\tغير مدفوع',
    ].join('\n');

    const parsed = parsePropertyImportTable(pasted);
    const payload = buildImportedPropertyPayload({
      propertyTitle: 'وحدة التجمع',
      suggestedTitle: '',
      propertyValue: '',
      area: '100',
      currency: 'EGP',
      activeRows: parsed.rows,
      downPaymentChoice: {
        mode: 'manual',
        amount: '300000',
        date: '2025-12-01',
        status: 'paid',
        paymentMethod: 'تحويل بنكي',
      },
      maintenanceChoice: {
        mode: 'manual',
        amount: '50000',
        date: '2027-01-01',
        status: 'upcoming',
      },
      language: 'ar',
      now: new Date('2026-11-25T10:00:00Z'),
    });

    expect(payload).not.toBeNull();
    expect(payload!.asset.pricePerMeter).toBe('5000');

    const fin = computePropertyFinancials(
      payload!.asset as unknown as FinanceRecord,
      payload!.installments as unknown as FinanceRecord[]
    );
    expect(fin.propertyValue).toBe(500000);
    expect(fin.maintenanceDeposit).toBe(50000);
    expect(fin.totalCost).toBe(550000);
    expect(fin.totalPaid).toBe(400000);
    expect(fin.totalRemaining).toBe(150000);
  });
});


