import { describe, it, expect, vi, beforeEach } from 'vitest';

const { openFile, writeFile, getUri } = vi.hoisted(() => ({
  openFile: vi.fn(),
  writeFile: vi.fn(async () => undefined),
  getUri: vi.fn(async () => ({ uri: 'file:///Documents/household-expenses-2026-12.pdf' })),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile, getUri },
  Directory: { Documents: 'DOCUMENTS' },
}));
vi.mock('@capawesome-team/capacitor-file-opener', () => ({
  FileOpener: { openFile },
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


beforeEach(() => {
  openFile.mockReset();
  writeFile.mockClear();
  getUri.mockClear();
  vi.stubGlobal('FileReader', class {
    onload: null | (() => void) = null;
    onerror: null | (() => void) = null;
    result = 'data:application/pdf;base64,JVBERg==';
    readAsDataURL() { this.onload?.(); }
  });
});

describe('household report opening', () => {
  it('opens the PDF file itself natively like Shoghly, no in-app preview', async () => {
    openFile.mockResolvedValue(undefined);
    await shareOrDownloadBlob(
      new Blob(['%PDF'], { type: 'application/pdf' }),
      'household-expenses-2026-12.pdf',
      'تقرير مصاريف البيت والسيارة (PDF)',
      ['data:image/jpeg;base64,AAA', 'data:image/jpeg;base64,BBB'],
    );
    expect(writeFile).toHaveBeenCalledWith(expect.objectContaining({
      path: 'household-expenses-2026-12.pdf',
      directory: 'DOCUMENTS',
    }));
    expect(openFile).toHaveBeenCalledWith({
      path: 'file:///Documents/household-expenses-2026-12.pdf',
      mimeType: 'application/pdf',
    });
  });

  it('rejects instead of an in-app preview when the native plugin is missing', async () => {
    openFile.mockRejectedValue(new Error('FileOpener plugin is not implemented'));
    await expect(shareOrDownloadBlob(
      new Blob(['%PDF'], { type: 'application/pdf' }),
      'household-expenses-2026-12.pdf',
      'تقرير مصاريف البيت والسيارة (PDF)',
    )).rejects.toThrow('not implemented');
  });
});
