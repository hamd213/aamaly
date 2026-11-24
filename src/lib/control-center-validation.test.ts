import { describe, expect, it } from 'vitest';
import { findInvalidCustomFieldValue, findInvalidCustomRelationField, isValidControlCenterModulePreferences } from './control-center-validation';

describe('custom relation validation', () => {
  it('rejects values that do not match custom field types or select choices', () => {
    expect(findInvalidCustomFieldValue([{ id: 'amount', label: 'Amount', type: 'number' }], { amount: 'not-a-number' })).toBe('Amount');
    expect(findInvalidCustomFieldValue([{ id: 'kind', label: 'Kind', type: 'select', options: ['A', 'B'] }], { kind: 'C' })).toBe('Kind');
    expect(findInvalidCustomFieldValue([{ id: 'date', label: 'Date', type: 'date' }], { date: 'yesterday' })).toBe('Date');
  });

  it('rejects relation values that point to missing records', () => {
    const field = { id: 'owner', label: 'Owner', type: 'relation', relationTo: 'people' };
    const invalid = findInvalidCustomRelationField([field], { owner: 'missing-person' }, () => false);
    expect(invalid).toBe('Owner');
  });

  it('accepts valid relation values and empty optional relations', () => {
    const field = { id: 'owner', label: 'Owner', type: 'relation', relationTo: 'people' };
    expect(findInvalidCustomRelationField([field], { owner: 'person-1' }, () => true)).toBeNull();
    expect(findInvalidCustomRelationField([field], {}, () => false)).toBeNull();
  });

  it('rejects custom relation definitions that point to unknown modules', () => {
    const valid = isValidControlCenterModulePreferences(
      { hiddenNavigation: [], order: ['money'], moduleFields: { money: [{ id: 'owner', label: 'Owner', type: 'relation', relationTo: 'people' }] } },
      ['money', 'people'], ['money', 'people'], new Set(), field => !!field && typeof field === 'object'
    );
    const invalid = isValidControlCenterModulePreferences(
      { hiddenNavigation: [], order: ['money'], moduleFields: { money: [{ id: 'owner', label: 'Owner', type: 'relation', relationTo: 'ghost' }] } },
      ['money', 'people'], ['money', 'people'], new Set(), field => !!field && typeof field === 'object'
    );
    expect(valid).toBe(true);
    expect(invalid).toBe(false);
  });
});
