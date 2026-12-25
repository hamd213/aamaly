import { describe, it, expect, vi, beforeEach } from 'vitest';

const { openPdf } = vi.hoisted(() => ({ openPdf: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
  registerPlugin: () => ({ openPdf }),
}));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { mkdir: vi.fn(async () => undefined), writeFile: vi.fn(async () => undefined) },
  Directory: { Documents: 'DOCUMENTS' },
}));

import { groupHouseholdReportItems, shareOrDownloadBlob, type HouseholdReportItemInput } from './styled-export';

const item = (partial: Partial<HouseholdReportItemInput>): HouseholdReportItemInput => ({
  name: 'بند',
  categoryId: 'food',
  categoryLabel: 'مطاعم',
  quantity: 1,
  date: '2026-12-20',
  amountText: '1.000 KWD',
  amountValue: 1,
  paidValue: 1,
  statusLabel: 'مدفوع',
  paid: true,
  ...partial,
});

describe('household report grouping', () => {
  it('groups by category with subtotals, biggest first, items newest first', () => {
    const groups = groupHouseholdReportItems([
      item({ name: 'قهوة', categoryId: 'coffee', categoryLabel: 'حمادة', amountValue: 2, paidValue: 2, date: '2026-12-19' }),
      item({ name: 'فطار', amountValue: 5, paidValue: 3, date: '2026-12-21', paid: false, statusLabel: 'جزئي' }),
      item({ name: 'عشا', amountValue: 7, paidValue: 7, date: '2026-12-22' }),
      item({ name: 'بنزين', categoryId: 'car', categoryLabel: 'السيارة والوقود', amountValue: 10, paidValue: 0, paid: false, statusLabel: 'متوقع' }),
    ]);
    expect(groups.map(g => g.categoryId)).toEqual(['food', 'car', 'coffee']);
    expect(groups[0]).toMatchObject({ count: 2, total: 12, paid: 10, remaining: 2 });
    expect(groups[0].items.map(i => i.name)).toEqual(['عشا', 'فطار']);
    expect(groups[1]).toMatchObject({ count: 1, total: 10, paid: 0, remaining: 10 });
  });

  it('returns no groups for an empty month', () => {
    expect(groupHouseholdReportItems([])).toEqual([]);
  });
});

const appended: unknown[] = [];
const created: Array<Record<string, unknown>> = [];
const fakeElement = () => {
  const el: Record<string, unknown> = {
    id: '',
    style: {} as Record<string, string>,
    textContent: '',
    src: '',
    alt: '',
    title: '',
    type: '',
    href: '',
    download: '',
    onclick: null,
    children: [] as unknown[],
    setAttribute: vi.fn(),
    append(...kids: unknown[]) { (this.children as unknown[]).push(...kids); },
    remove: vi.fn(),
    click: vi.fn(),
  };
  created.push(el);
  return el;
};

beforeEach(() => {
  appended.length = 0;
  created.length = 0;
  openPdf.mockReset();
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement: () => fakeElement(),
    body: { appendChild: (el: unknown) => appended.push(el) },
  });
  vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) });
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => 'blob:preview');
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
  vi.stubGlobal('FileReader', class {
    onload: null | (() => void) = null;
    onerror: null | (() => void) = null;
    result = 'data:application/pdf;base64,JVBERg==';
    readAsDataURL() { this.onload?.(); }
  });
});

describe('household report preview', () => {
  it('shows full-width page images like Shoghly when native Quick Look is missing', async () => {
    openPdf.mockRejectedValue(new Error('AamalyPdf plugin is not implemented'));
    await shareOrDownloadBlob(
      new Blob(['%PDF'], { type: 'application/pdf' }),
      'household-expenses-2026-12.pdf',
      'تقرير مصاريف البيت والسيارة (PDF)',
      ['data:image/jpeg;base64,AAA', 'data:image/jpeg;base64,BBB'],
    );
    const images = created.filter(el => String(el.src).startsWith('data:image/jpeg'));
    expect(images).toHaveLength(2);
    expect(appended).toHaveLength(1);
  });
});
