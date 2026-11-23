import { describe, expect, it } from 'vitest';
import {
  isValidControlCenterAppearance,
  isValidControlCenterHomePreferences,
  isValidControlCenterModulePreferences,
  findInvalidCustomRelationField,
  isValidControlCenterModuleStyles,
} from './control-center-validation';

const fieldIsValid = (field: unknown): boolean => {
  if (!field || typeof field !== 'object') return false;
  const value = field as Record<string, unknown>;
  return typeof value.id === 'string' && typeof value.label === 'string' &&
    typeof value.type === 'string' && typeof value.required === 'boolean' &&
    Array.isArray(value.options);
};

describe('Control Center backup validation', () => {
  it('accepts every font family offered by the appearance settings', () => {
    const base = { fontSize: 16, radius: 16, fontWeight: 400, accent: '#1b8f79', background: '#FAF7F0' };
    for (const fontFamily of ['system', 'Arial, sans-serif', '"Tahoma", sans-serif', '"Georgia", serif']) {
      expect(isValidControlCenterAppearance({ ...base, fontFamily })).toBe(true);
    }
    expect(isValidControlCenterAppearance({ ...base, fontFamily: 'url(javascript:alert(1))' })).toBe(false);
  });

  it('accepts custom fields on built-in modules and valid built-in relations', () => {
    const field = { id: 'f1', label: 'Linked account', type: 'relation', required: false, options: [], relationTo: 'money' };
    expect(isValidControlCenterModulePreferences({
      hiddenNavigation: [],
      order: ['finance', 'settings'],
      moduleFields: { commitments: [field] },
    }, ['finance', 'people', 'settings'], ['money', 'commitments'], new Set(['custom-section']), fieldIsValid)).toBe(true);
  });

  it('rejects unknown modules, duplicate field ids, duplicate navigation entries and settings hidden state', () => {
    const args = [['finance', 'settings'], ['money', 'commitments'], new Set<string>(), fieldIsValid] as const;
    const base = { hiddenNavigation: [], order: ['finance'], moduleFields: {} };
    expect(isValidControlCenterModulePreferences({ ...base, moduleFields: { unknown: [] } }, ...args)).toBe(false);
    expect(isValidControlCenterModulePreferences({ ...base, moduleFields: { money: [
      { id: 'f1', label: 'A', type: 'text', required: false, options: [] },
      { id: 'f1', label: 'B', type: 'text', required: false, options: [] },
    ] } }, ...args)).toBe(false);
    expect(isValidControlCenterModulePreferences({ ...base, order: ['finance', 'finance'] }, ...args)).toBe(false);
    expect(isValidControlCenterModulePreferences({ ...base, hiddenNavigation: ['settings'] }, ...args)).toBe(false);
  });

  it('rejects duplicate or unknown Home cards', () => {
    expect(isValidControlCenterHomePreferences({ hiddenCards: ['wealth'], order: ['finance', 'people'], showBalances: true }, ['finance', 'people', 'wealth'])).toBe(true);
    expect(isValidControlCenterHomePreferences({ hiddenCards: ['wealth', 'wealth'], order: ['finance'], showBalances: true }, ['finance', 'wealth'])).toBe(false);
    expect(isValidControlCenterHomePreferences({ hiddenCards: [], order: ['unknown'], showBalances: true }, ['finance'])).toBe(false);
  });
});

describe('built-in module relation integrity', () => {
  const fields = [{ id: 'person', label: 'Linked person', type: 'relation', relationTo: 'people' }];
  const available = (target: string, id: string) => target === 'people' && id === 'person-1';

  it('accepts an existing relation and an empty optional relation', () => {
    expect(findInvalidCustomRelationField(fields, { person: 'person-1' }, available)).toBeNull();
    expect(findInvalidCustomRelationField(fields, {}, available)).toBeNull();
  });

  it('rejects references to deleted or unknown related records', () => {
    expect(findInvalidCustomRelationField(fields, { person: 'deleted-person' }, available)).toBe('Linked person');
    expect(findInvalidCustomRelationField(fields, { person: 42 }, available)).toBe('Linked person');
  });
});

describe('independent module appearance validation', () => {
  const ids = ['money', 'people', 'wealth'];
  it('accepts valid partial overrides and empty style maps', () => {
    expect(isValidControlCenterModuleStyles({}, ids)).toBe(true);
    expect(isValidControlCenterModuleStyles({ money: { accent: '#2563eb', radius: 20, fontSize: 18, cardBackground: '#FFFFFF', borderColor: '#E2E8F0' } }, ids)).toBe(true);
  });
  it('rejects unknown modules, unsafe colors and out-of-range values', () => {
    expect(isValidControlCenterModuleStyles({ unknown: { accent: '#2563eb' } }, ids)).toBe(false);
    expect(isValidControlCenterModuleStyles({ money: { accent: 'url(javascript:alert(1))' } }, ids)).toBe(false);
    expect(isValidControlCenterModuleStyles({ people: { radius: 99 } }, ids)).toBe(false);
    expect(isValidControlCenterModuleStyles({ people: { cardBackground: 'transparent' } }, ids)).toBe(false);
    expect(isValidControlCenterModuleStyles({ wealth: { fontSize: 12 } }, ids)).toBe(false);
  });
});
