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

import { shareOrDownloadBlob } from './styled-export';

const appended: unknown[] = [];
const fakeElement = () => ({
  id: '',
  style: {} as Record<string, string>,
  textContent: '',
  src: '',
  title: '',
  type: '',
  href: '',
  download: '',
  onclick: null as null | (() => void),
  children: [] as unknown[],
  setAttribute: vi.fn(),
  append(...kids: unknown[]) { this.children.push(...kids); },
  remove: vi.fn(),
  click: vi.fn(),
});

beforeEach(() => {
  appended.length = 0;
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

describe('native PDF preview fallback', () => {
  it('opens in-app preview when the native plugin rejects (missing from IPA)', async () => {
    openPdf.mockRejectedValue(new Error('AamalyPdf plugin is not implemented'));
    await shareOrDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'household-expenses-2026-11.pdf', 'Report');
    expect(openPdf).toHaveBeenCalledTimes(1);
    expect(appended).toHaveLength(1);
    expect((appended[0] as { id: string }).id).toBe('aamaly-pdf-preview');
  });

  it('uses native Quick Look and no overlay when the plugin works', async () => {
    openPdf.mockResolvedValue({ opened: true });
    await shareOrDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'report.pdf', 'Report');
    expect(openPdf).toHaveBeenCalledTimes(1);
    expect(appended).toHaveLength(0);
  });
});
