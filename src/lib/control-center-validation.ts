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
