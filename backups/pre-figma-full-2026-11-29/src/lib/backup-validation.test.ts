import { describe, expect, it } from 'vitest';
import { parseAndValidateBackupData } from './backup-validation';

const allowed = [
  'aamaly-workspace-v1',
  'aamaly-finance-last-tab',
  'aamaly-control-center-v1',
  'aamaly-control-center-history-v1',
  'aamaly-salary-day-v1',
];

describe('backup validation', () => {
  it('parses valid workspace data and preserves legacy raw finance-tab values', () => {
    const result = parseAndValidateBackupData({
      'aamaly-workspace-v1': JSON.stringify({ money: [{ id: 'bank-1', title: 'Bank' }] }),
      'aamaly-finance-last-tab': 'money',
      'aamaly-salary-day-v1': '28',
    }, allowed);

    expect(result.parsedData['aamaly-finance-last-tab']).toBe('money');
    expect(result.parsedData['aamaly-salary-day-v1']).toBe(28);
    expect(result.parsedData['aamaly-workspace-v1']).toEqual({ money: [{ id: 'bank-1', title: 'Bank' }] });
  });

  it('rejects malformed JSON before restore can mutate local or cloud data', () => {
    expect(() => parseAndValidateBackupData({
      'aamaly-workspace-v1': '{bad json',
    }, allowed)).toThrow(/malformed JSON/i);
  });

  it('rejects malformed workspace rows and invalid salary days', () => {
    expect(() => parseAndValidateBackupData({
      'aamaly-workspace-v1': JSON.stringify({ money: [{ title: 'Missing ID' }] }),
    }, allowed)).toThrow(/workspace records/i);

    expect(() => parseAndValidateBackupData({
      'aamaly-salary-day-v1': '32',
    }, allowed)).toThrow(/salary day/i);
  });

  it('rejects unknown storage keys', () => {
    expect(() => parseAndValidateBackupData({
      'aamaly-unrecognized-key': '[]',
    }, allowed)).toThrow(/unknown key/i);
  });

  it('validates control-center data and history containers', () => {
    const result = parseAndValidateBackupData({
      'aamaly-control-center-v1': JSON.stringify({ sections: [], moduleFields: {}, records: {} }),
      'aamaly-control-center-history-v1': JSON.stringify([{ id: 'h1', at: '2026-11-24', snapshot: '{}' }]),
    }, allowed);
    expect(result.parsedData['aamaly-control-center-history-v1']).toHaveLength(1);
    expect(() => parseAndValidateBackupData({
      'aamaly-control-center-history-v1': JSON.stringify({ id: 'not-an-array' }),
    }, allowed)).toThrow(/list data/i);
  });

  it('validates Egypt Transfer and Household Expenses backup stores', () => {
    const trackerKeys = [...allowed, 'aamaly-egypt-transfer-v1', 'aamaly-household-expenses-v1'];
    const valid = parseAndValidateBackupData({
      'aamaly-egypt-transfer-v1': JSON.stringify({ months: {}, items: [] }),
      'aamaly-household-expenses-v1': JSON.stringify({ months: {}, items: [] }),
    }, trackerKeys);
    expect(valid.parsedData['aamaly-egypt-transfer-v1']).toEqual({ months: {}, items: [] });
    expect(valid.parsedData['aamaly-household-expenses-v1']).toEqual({ months: {}, items: [] });

    expect(() => parseAndValidateBackupData({
      'aamaly-egypt-transfer-v1': JSON.stringify({ items: 'bad' }),
    }, trackerKeys)).toThrow(/malformed for aamaly-egypt-transfer-v1/i);

    expect(() => parseAndValidateBackupData({
      'aamaly-household-expenses-v1': JSON.stringify(['not-an-object']),
    }, trackerKeys)).toThrow(/malformed for aamaly-household-expenses-v1/i);
  });
});

