export type ValidatedBackupData = {
  rawData: Record<string, string>;
  parsedData: Record<string, unknown>;
};

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

const isRecordArray = (value: unknown): boolean =>
  Array.isArray(value) && value.every(row => isRecord(row) && typeof row.id === 'string' && row.id.length > 0);

/**
 * Parse and validate a local backup before any current data is replaced.
 * Legacy finance-tab values were historically stored as raw strings.
 */
export function parseAndValidateBackupData(
  input: unknown,
  allowedKeys: readonly string[],
): ValidatedBackupData {
  if (!isRecord(input)) throw new Error('Backup data must be an object.');
  const entries = Object.entries(input);
  if (!entries.length) throw new Error('Backup data is empty.');
  const allowed = new Set(allowedKeys);
  const rawData: Record<string, string> = {};
  const parsedData: Record<string, unknown> = {};

  for (const [key, raw] of entries) {
    if (!allowed.has(key) || typeof raw !== 'string') {
      throw new Error('Backup contains an unknown key or a non-string storage value.');
    }
    rawData[key] = raw;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      if (key !== 'aamaly-finance-last-tab' || !raw.trim()) {
        throw new Error('Backup contains malformed JSON for ' + key + '.');
      }
      parsed = raw.trim();
    }

    if (key === 'aamaly-workspace-v1') {
      if (!isRecord(parsed) || Object.values(parsed).some(rows => !isRecordArray(rows))) {
        throw new Error('Backup workspace records are malformed.');
      }
    } else if (key === 'aamaly-credit-cards-v1') {
      if (!isRecord(parsed) ||
          (parsed.cards !== undefined && !Array.isArray(parsed.cards)) ||
          (parsed.moves !== undefined && !Array.isArray(parsed.moves))) {
        throw new Error('Backup credit-card data is malformed.');
      }
    } else if (key === 'aamaly-control-center-v1') {
      if (!isRecord(parsed)) throw new Error('Backup control-center data is malformed.');
      if (parsed.moduleFields !== undefined && !isRecord(parsed.moduleFields)) {
        throw new Error('Backup custom-field definitions are malformed.');
      }
      if (parsed.records !== undefined && !isRecord(parsed.records)) {
        throw new Error('Backup custom records are malformed.');
      }
    } else if (key === 'aamaly-control-center-history-v1' ||
               key === 'aamaly-audit-log-v1' ||
               key === 'aamaly-undo-history-v1' ||
               key === 'aamaly-chat-messages' ||
               key === 'aamaly-read-alerts' ||
               key === 'aamaly-dashboard-order-v1' ||
               key === 'aamaly-dashboard-hidden-cards' ||
               key === 'aamaly-wealth-home-hidden-v1' ||
               key === 'aamaly-salary-row-order-v1' ||
               key === 'aamaly-manual-commitment-categories-v1' ||
               key === 'aamaly-demo-entries') {
      if (!Array.isArray(parsed)) throw new Error('Backup list data is malformed for ' + key + '.');
    } else if (key === 'aamaly-egypt-transfer-v1' || key === 'aamaly-household-expenses-v1') {
      if (!isRecord(parsed) || (parsed.items !== undefined && !Array.isArray(parsed.items))) {
        throw new Error('Backup object data is malformed for ' + key + '.');
      }
    } else if (key === 'aamaly-deleted-ids-v1' || key === 'aamaly-prayer-data-v1' || key === 'aamaly-prayer-suite-v1' || key === 'aamaly-employment-decision-profile-v1') {
      if (!isRecord(parsed)) throw new Error('Backup object data is malformed for ' + key + '.');
    } else if (key === 'aamaly-salary-day-v1') {
      if (!Number.isInteger(parsed) || Number(parsed) < 1 || Number(parsed) > 31) {
        throw new Error('Backup salary day must be between 1 and 31.');
      }
    }

    parsedData[key] = parsed;
  }

  return { rawData, parsedData };
}
