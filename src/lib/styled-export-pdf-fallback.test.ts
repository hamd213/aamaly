import { describe, it, expect, vi, beforeEach } from 'vitest';

const { openFile, writeFile, getUri } = vi.hoisted(() => ({
  openFile: vi.fn(),
  writeFile: vi.fn(async () => undefined),
  getUri: vi.fn(async () => ({ uri: 'file:///Documents/report.pdf' })),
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

import { shareOrDownloadBlob } from './styled-export';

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

describe('native PDF opening, exactly like Shoghly', () => {
  it('saves the PDF in Documents and opens the file itself with FileOpener', async () => {
    openFile.mockResolvedValue(undefined);
    await shareOrDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'report.pdf', 'Report');
    expect(writeFile).toHaveBeenCalledWith(expect.objectContaining({
      path: 'report.pdf',
      directory: 'DOCUMENTS',
    }));
    expect(getUri).toHaveBeenCalledWith({ path: 'report.pdf', directory: 'DOCUMENTS' });
    expect(openFile).toHaveBeenCalledWith({
      path: 'file:///Documents/report.pdf',
      mimeType: 'application/pdf',
    });
  });

  it('rejects instead of opening an in-app preview when the native plugin is missing', async () => {
    openFile.mockRejectedValue(new Error('FileOpener plugin is not implemented'));
    await expect(
      shareOrDownloadBlob(new Blob(['%PDF'], { type: 'application/pdf' }), 'report.pdf', 'Report'),
    ).rejects.toThrow('not implemented');
  });
});
