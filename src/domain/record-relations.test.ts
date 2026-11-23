import { describe, expect, it } from 'vitest';
import { collectLinkedRecordDeletionIds, syncPrimaryInstallmentLedger } from './record-relations';

describe('linked record automation', () => {
  it('updates the primary installment ledger entry when its source installment changes', () => {
    const rows = [
      { id: 'primary', sourceInstallmentId: 'ins-1', amount: '100', currency: 'KWD' },
      { id: 'tranche', sourceInstallmentId: 'ins-1', sourceInstallmentTrancheId: 'tr-1', amount: '40', currency: 'KWD' },
      { id: 'payment', sourceInstallmentId: 'ins-1', sourceInstallmentPaymentId: 'pay-1', amount: '20', currency: 'KWD' },
      { id: 'other', sourceInstallmentId: 'ins-2', amount: '80', currency: 'EGP' },
    ];
    const updated = syncPrimaryInstallmentLedger(rows, {
      id: 'ins-1', amount: '125', currency: 'EGP', updatedAt: '2026-11-23T12:00:00.000Z',
    });
    expect(updated[0]).toMatchObject({ amount: '125', currency: 'EGP', updatedAt: '2026-11-23T12:00:00.000Z' });
    expect(updated[1]).toEqual(rows[1]);
    expect(updated[2]).toEqual(rows[2]);
    expect(updated[3]).toEqual(rows[3]);
  });

  it('collects dependent ledger rows and source records for deletion tombstones', () => {
    const ids = collectLinkedRecordDeletionIds({
      recordIds: ['commit-1'],
      salaryIds: ['salary-1'],
      installmentIds: ['ins-1'],
      ledgerRows: [
        { id: 'direct', sourceSalaryId: 'salary-1' },
        { id: 'salary-ledger', sourceSalaryId: 'salary-1' },
        { id: 'installment-ledger', sourceInstallmentId: 'ins-1' },
        { id: 'downpayment-ledger', sourceDownPaymentId: 'ins-1' },
        { id: 'unrelated', sourceInstallmentId: 'ins-2' },
      ],
    });
    expect(ids).toEqual(expect.arrayContaining([
      'commit-1', 'salary-1', 'ins-1', 'direct', 'salary-ledger',
      'installment-ledger', 'downpayment-ledger',
    ]));
    expect(ids).not.toContain('unrelated');
  });

  it('does not resurrect deleted child ledger entries when the source is deleted', () => {
    const deleted = collectLinkedRecordDeletionIds({
      installmentIds: ['ins-9'],
      ledgerRows: [
        { id: 'child-1', sourceInstallmentId: 'ins-9' },
        { id: 'child-2', sourceDownPaymentId: 'ins-9' },
      ],
    });
    expect(deleted.sort()).toEqual(['child-1', 'child-2', 'ins-9']);
  });
});
