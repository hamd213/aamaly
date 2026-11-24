export type LinkedLedgerRecord = {
  id: string;
  sourceSalaryId?: string;
  sourceInstallmentId?: string;
  sourceDownPaymentId?: string;
  sourceInstallmentTrancheId?: string;
  sourceInstallmentPaymentId?: string;
  amount?: string;
  currency?: string;
  updatedAt?: string;
};

export function syncPrimaryInstallmentLedger<T extends LinkedLedgerRecord>(
  ledgerRows: readonly T[],
  installment: { id: string; amount: string; currency: string; updatedAt?: string },
): T[] {
  return ledgerRows.map(row =>
    row.sourceInstallmentId === installment.id &&
    !row.sourceInstallmentTrancheId &&
    !row.sourceInstallmentPaymentId
      ? { ...row, amount: installment.amount, currency: installment.currency, ...(installment.updatedAt ? { updatedAt: installment.updatedAt } : {}) }
      : row
  );
}

export function collectLinkedRecordDeletionIds(input: {
  ledgerRows: readonly LinkedLedgerRecord[];
  recordIds?: readonly string[];
  salaryIds?: readonly string[];
  installmentIds?: readonly string[];
}): string[] {
  const recordIds = new Set(input.recordIds || []);
  const salaryIds = new Set(input.salaryIds || []);
  const installmentIds = new Set(input.installmentIds || []);
  const ids = new Set<string>([...recordIds, ...salaryIds, ...installmentIds]);
  for (const row of input.ledgerRows) {
    if (recordIds.has(row.id) ||
        (row.sourceSalaryId && salaryIds.has(row.sourceSalaryId)) ||
        (row.sourceInstallmentId && installmentIds.has(row.sourceInstallmentId)) ||
        (row.sourceDownPaymentId && installmentIds.has(row.sourceDownPaymentId))) ids.add(row.id);
  }
  return [...ids];
}

export function findCustomRelationDependents(input: {
  fieldsByModule: Record<string, Array<{ id: string; label: string; type: string; relationTo?: string }>>;
  recordsByModule: Record<string, Array<{ id: string; title?: string; customFields?: Record<string, unknown> }>>;
  targetModuleId: string;
  targetRecordId: string;
}): Array<{ moduleId: string; fieldLabel: string; recordTitle: string }> {
  const normalize = (id: string) => id === 'finance' ? 'money' : id;
  const targetId = normalize(input.targetModuleId);
  const dependents: Array<{ moduleId: string; fieldLabel: string; recordTitle: string }> = [];
  for (const [moduleId, fields] of Object.entries(input.fieldsByModule)) {
    const sourceId = normalize(moduleId);
    for (const field of fields || []) {
      if (field.type !== 'relation' || normalize(field.relationTo || '') !== targetId) continue;
      for (const row of input.recordsByModule[sourceId] || []) {
        if (row.customFields?.[field.id] === input.targetRecordId) {
          dependents.push({ moduleId: sourceId, fieldLabel: field.label, recordTitle: row.title || row.id });
        }
      }
    }
  }
  return dependents;
}
