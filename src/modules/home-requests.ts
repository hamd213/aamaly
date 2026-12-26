export interface HomeRequestItem {
  id: string;
  name: string;
  original?: string;
  category: string;
  quantity: number;
  bought: boolean;
  createdAt: string;
  updatedAt: string;
}

export const HOME_REQUESTS_KEY = 'aamaly-home-requests-v1';

export function parsePastedRequests(text: string): string[] {
  return text
    .split(/[\n\r,،;؛]+/)
    .map((line) => line.replace(/^[\s\-•*·\d.)(]+/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 100);
}

export function makeHomeRequests(
  entries: Array<{ name: string; original?: string; category?: string; quantity?: number }>,
  now = new Date().toISOString(),
): HomeRequestItem[] {
  return entries
    .filter((entry) => entry.name.trim().length > 0)
    .map((entry, index) => ({
      id: `hr-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      name: entry.name.trim(),
      original: entry.original?.trim() || undefined,
      category: entry.category || 'other',
      quantity: Number.isFinite(entry.quantity) && Number(entry.quantity) > 0 ? Number(entry.quantity) : 1,
      bought: false,
      createdAt: now,
      updatedAt: now,
    }));
}

export function toggleHomeRequest(items: HomeRequestItem[], id: string, now = new Date().toISOString()): HomeRequestItem[] {
  return items.map((item) => (item.id === id ? { ...item, bought: !item.bought, updatedAt: now } : item));
}

export function readHomeRequests(raw: string | null): HomeRequestItem[] {
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is HomeRequestItem =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string' && item.name.trim()),
    ).map((item) => ({ ...item, bought: Boolean(item.bought), quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1, category: item.category || 'other' }));
  } catch {
    return [];
  }
}
