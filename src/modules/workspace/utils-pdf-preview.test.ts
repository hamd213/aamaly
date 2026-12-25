import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
import { shareOrDownloadFile, createAndShareTablePdf } from './utils';
describe('PDF preview like Shoghly', () => {
  beforeEach(() => { (globalThis as any).__previewCalls = []; });
  it('native PDF opens system preview via shareOrDownloadBlob, same button', async () => {
    const blob = new Blob(['%PDF'], { type: 'application/pdf' });
    await shareOrDownloadFile(blob, 'report.pdf', 'Report');
    expect((globalThis as any).__previewCalls).toHaveLength(1);
    expect((globalThis as any).__previewCalls[0][1]).toBe('report.pdf');
  });
  it('table PDF report also previews', async () => {
    await createAndShareTablePdf({ title:'t', subtitle:'s', headers:[], rows:[], filename:'schedule.pdf', shareTitle:'S', rtl:true });
    expect((globalThis as any).__previewCalls[0][1]).toBe('schedule.pdf');
  });
  it('Excel does not go to PDF preview', async () => {
    const blob = new Blob(['x'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await shareOrDownloadFile(blob, 'r.xlsx', 'R').catch(() => undefined);
    expect((globalThis as any).__previewCalls).toHaveLength(0);
  });
});
