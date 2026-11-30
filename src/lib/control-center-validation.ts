type FieldLike = { id: string; type: string; relationTo?: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function isValidControlCenterAppearance(value: unknown): boolean {
  if (!isObject(value)) return false;
  const validColor = (color: unknown) => typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
  return typeof value.fontFamily === 'string' &&
    ['system', 'Arial, sans-serif', '"Tahoma", sans-serif', '"Georgia", serif'].includes(value.fontFamily) &&
    Number.isInteger(value.fontSize) && Number(value.fontSize) >= 13 && Number(value.fontSize) <= 22 &&
    Number.isInteger(value.radius) && Number(value.radius) >= 6 && Number(value.radius) <= 28 &&
    Number.isInteger(value.fontWeight) && Number(value.fontWeight) >= 400 && Number(value.fontWeight) <= 800 &&
    validColor(value.accent) && validColor(value.background);
}

export function isValidControlCenterModulePreferences(
  value: unknown,
  navigationIds: readonly string[],
  builtInIds: readonly string[],
  sectionIds: ReadonlySet<string>,
  isValidField: (field: unknown) => boolean,
): boolean {
  if (!isObject(value) || !Array.isArray(value.hiddenNavigation) || !Array.isArray(value.order) ||
      !isObject(value.moduleFields)) return false;
  const navigation = new Set(navigationIds);
  const builtIns = new Set(builtInIds);
  if (!value.hiddenNavigation.every((id) => typeof id === 'string' && navigation.has(id) && id !== 'settings') ||
      new Set(value.hiddenNavigation).size !== value.hiddenNavigation.length ||
      !value.order.every((id) => typeof id === 'string' && navigation.has(id)) ||
      new Set(value.order).size !== value.order.length) return false;

  for (const [moduleId, fields] of Object.entries(value.moduleFields)) {
    if (!builtIns.has(moduleId) || !Array.isArray(fields) || !fields.every(isValidField)) return false;
    const ids = fields.map((field) => (field as FieldLike).id);
    if (new Set(ids).size !== ids.length) return false;
    for (const field of fields as FieldLike[]) {
      if (field.type === 'relation' && !builtIns.has(field.relationTo || '') && !sectionIds.has(field.relationTo || '')) return false;
    }
  }
  return true;
}

export function isValidControlCenterHomePreferences(value: unknown, cardIds: readonly string[]): boolean {
  if (!isObject(value) || !Array.isArray(value.hiddenCards) || !Array.isArray(value.order) ||
      typeof value.showBalances !== 'boolean') return false;
  const allowed = new Set(cardIds);
  return value.hiddenCards.every((id) => typeof id === 'string' && allowed.has(id)) &&
    new Set(value.hiddenCards).size === value.hiddenCards.length &&
    value.order.every((id) => typeof id === 'string' && allowed.has(id)) &&
    new Set(value.order).size === value.order.length;
}

export function findInvalidCustomRelationField(
  fields: readonly { id: string; label: string; type: string; relationTo?: string }[],
  values: Record<string, string | number | boolean> | undefined,
  isTargetAvailable: (targetId: string, recordId: string) => boolean,
): string | null {
  for (const field of fields) {
    if (field.type !== 'relation') continue;
    const value = values?.[field.id];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string' || !field.relationTo || !isTargetAvailable(field.relationTo, value)) {
      return field.label;
    }
  }
  return null;
}

export function findInvalidCustomFieldValue(
  fields: readonly { id: string; label: string; type: string; options?: string[]; relationTo?: string }[],
  values: Record<string, unknown> | undefined,
): string | null {
  for (const field of fields) {
    const value = values?.[field.id];
    if (value === undefined || value === null || value === '') continue;
    if (field.type === 'text' || field.type === 'textarea') {
      if (typeof value !== 'string') return field.label;
    } else if (field.type === 'number') {
      if (!(typeof value === 'number' && Number.isFinite(value)) && !(typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))) return field.label;
    } else if (field.type === 'date') {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value + 'T00:00:00'))) return field.label;
    } else if (field.type === 'checkbox') {
      if (typeof value !== 'boolean') return field.label;
    } else if (field.type === 'select') {
      if (typeof value !== 'string' || (Array.isArray(field.options) && field.options.length > 0 && !field.options.includes(value))) return field.label;
    } else if (field.type === 'relation') {
      if (typeof value !== 'string' || !field.relationTo) return field.label;
    }
  }
  return null;
}

export function isValidControlCenterModuleStyles(value: unknown, builtInIds: readonly string[]): boolean {
  if (!isObject(value)) return false;
  const allowed = new Set(builtInIds);
  const validColor = (color: unknown) => typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
  for (const [moduleId, style] of Object.entries(value)) {
    if (!allowed.has(moduleId) || !isObject(style)) return false;
    if (style.accent !== undefined && !validColor(style.accent)) return false;
    if (style.background !== undefined && !validColor(style.background)) return false;
    if (style.cardBackground !== undefined && !validColor(style.cardBackground)) return false;
    if (style.borderColor !== undefined && !validColor(style.borderColor)) return false;
    if (style.fontFamily !== undefined && !['system', 'Arial, sans-serif', '"Tahoma", sans-serif', '"Georgia", serif'].includes(String(style.fontFamily))) return false;
    if (style.fontSize !== undefined && (!Number.isInteger(style.fontSize) || Number(style.fontSize) < 13 || Number(style.fontSize) > 22)) return false;
    if (style.radius !== undefined && (!Number.isInteger(style.radius) || Number(style.radius) < 6 || Number(style.radius) > 28)) return false;
    if (style.fontWeight !== undefined && ![400, 500, 600, 700, 800].includes(Number(style.fontWeight))) return false;
  }
  return true;
}
