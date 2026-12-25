import { describe, it, expect, vi, beforeEach } from 'vitest';

const { shareOrDownloadBlob, buildStyledTablePdfBlob } = vi.hoisted(() => ({
  shareOrDownloadBlob: vi.fn(async (_blob: Blob, _filename: string, _title?: string) => undefined),
  buildStyledTablePdfBlob: vi.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' })),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('../../domain/money', () => ({ parseFlexibleNumber: (v: string) => Number(v) }));
vi.mock('../../domain/finance-selectors', () => ({
  removeDuplicateCardPlannerRows: (rows: unknown[]) => rows,
  removeOrphanedGoalPlanRows: (rows: unknown[]) => rows,
  sumMoneyValues: (values: number[]) => values.reduce((a, b) => a + b, 0),
}));
vi.mock('../../lib/styled-export', () => ({
  shareOrDownloadBlob,
  buildStyledTablePdfBlob,
  buildStyledSheetsExcelBlob: vi.fn(async () => new Blob(['x'])),
}));

import { shareOrDownloadFile, createAndShareTablePdf } from './utils';

describe('PDF opening like Shoghly', () => {
  beforeEach(() => {
    shareOrDownloadBlob.mockClear();
    buildStyledTablePdfBlob.mockClear();
    // Excel on native with no Web Share falls back to a download anchor;
    // stub the DOM bits it touches so the test runs in Node.
    vi.stubGlobal('document', {
      createElement: () => ({ style: {}, click: vi.fn(), remove: vi.fn() }),
      body: { appendChild: vi.fn() },
    });
    vi.stubGlobal('window', { setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) });
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn(() => 'blob:x');
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
  });

  it('native PDF opens the file itself via shareOrDownloadBlob, same button', async () => {
    const blob = new Blob(['%PDF'], { type: 'application/pdf' });
    await shareOrDownloadFile(blob, 'report.pdf', 'Report');
    expect(shareOrDownloadBlob).toHaveBeenCalledTimes(1);
    expect(shareOrDownloadBlob).toHaveBeenCalledWith(blob, 'report.pdf', 'Report');
  });

  it('table PDF report also opens natively', async () => {
    await createAndShareTablePdf({ title: 't', subtitle: 's', headers: [], rows: [], filename: 'schedule.pdf', shareTitle: 'S', rtl: true });
    expect(buildStyledTablePdfBlob).toHaveBeenCalledTimes(1);
    expect(shareOrDownloadBlob).toHaveBeenCalledTimes(1);
    expect(shareOrDownloadBlob.mock.calls[0][1]).toBe('schedule.pdf');
  });

  it('Excel does not go to the PDF opener', async () => {
    const blob = new Blob(['x'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await shareOrDownloadFile(blob, 'r.xlsx', 'R');
    expect(shareOrDownloadBlob).not.toHaveBeenCalled();
  });
});
