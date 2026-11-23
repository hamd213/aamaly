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

describe('custom relation deletion safety', () => {
  it('finds records that still reference a target record across built-in modules', async () => {
    const { findCustomRelationDependents } = await import('./record-relations');
    const dependents = findCustomRelationDependents({
      fieldsByModule: {
        commitments: [{ id: 'linked-account', label: 'حساب السداد', type: 'relation', relationTo: 'money' }],
        money: [{ id: 'linked-person', label: 'جهة الاتصال', type: 'relation', relationTo: 'people' }],
      },
      recordsByModule: {
        commitments: [{ id: 'bill-1', title: 'Electricity', customFields: { 'linked-account': 'account-1' } }],
        money: [{ id: 'expense-1', title: 'Expense', customFields: { 'linked-person': 'person-1' } }],
      },
      targetModuleId: 'finance',
      targetRecordId: 'account-1',
    });
    expect(dependents).toEqual([{ moduleId: 'commitments', fieldLabel: 'حساب السداد', recordTitle: 'Electricity' }]);
  });

  it('returns no dependents after the referencing record is removed or unlinked', async () => {
    const { findCustomRelationDependents } = await import('./record-relations');
    expect(findCustomRelationDependents({
      fieldsByModule: { commitments: [{ id: 'account', label: 'Account', type: 'relation', relationTo: 'money' }] },
      recordsByModule: { commitments: [{ id: 'bill-1', customFields: { account: '' } }] },
      targetModuleId: 'money',
      targetRecordId: 'account-1',
    })).toEqual([]);
  });
});
