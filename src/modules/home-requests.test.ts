import { describe, expect, it } from 'vitest';
import { makeHomeRequests, parsePastedRequests, readHomeRequests, toggleHomeRequest } from './home-requests';

describe('home requests', () => {
  it('parses pasted lines and commas', () => {
    expect(parsePastedRequests('- ٢ كيلو طماطم\nلبن، بيض\n* منظف ارضيات')).toEqual(['٢ كيلو طماطم', 'لبن', 'بيض', 'منظف ارضيات']);
  });
  it('makes renamed items and toggles bought mark', () => {
    const items = makeHomeRequests([{ name: 'حليب', original: 'لبن', category: 'meat_dairy', quantity: 2 }], '2026-12-26T00:00:00.000Z');
    expect(items[0]).toMatchObject({ name: 'حليب', original: 'لبن', quantity: 2, bought: false });
    expect(toggleHomeRequest(items, items[0].id)[0].bought).toBe(true);
  });
  it('reads stored items safely', () => {
    expect(readHomeRequests('bad')).toEqual([]);
    expect(readHomeRequests(JSON.stringify([{ id: '1', name: 'سكر', bought: 1 }]))[0].bought).toBe(true);
  });
});
