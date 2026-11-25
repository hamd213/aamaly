import { describe, expect, it } from 'vitest';
import {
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
});
