import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

const DB_NAME = 'aamaly-prayer-media-db';
const DB_VERSION = 1;
const STORE_AUDIO = 'downloaded_surahs';
const STORE_VOICE = 'voice_recordings';
const STORE_CACHE = 'text_cache';

export type DownloadedSurahRecord = {
  key: string; // `${reciterId}-${moshafId}-${surahNumber}`
  reciterId: number;
  reciterName: string;
  moshafId: number;
  surahNumber: number;
  surahName: string;
  sizeBytes: number;
  downloadedAt: string;
  nativePath?: string;
  blob?: Blob;
};

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_AUDIO)) db.createObjectStore(STORE_AUDIO, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORE_VOICE)) db.createObjectStore(STORE_VOICE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open media DB'));
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Blob read failed'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
}

export async function saveTextCache<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put({ key, value, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Cache is best-effort
  }
}

export async function readTextCache<T>(key: string): Promise<T | null> {
  try {
    const db = await openMediaDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).get(key);
      req.onsuccess = () => resolve(req.result ? (req.result.value as T) : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveVoiceRecordingBlob(id: string, blob: Blob, mimeType: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const b64 = await blobToBase64(blob);
    await Filesystem.writeFile({
      path: `aamaly-prayer-voice/${id}.bin`,
      data: b64,
      directory: Directory.Data,
      recursive: true,
    });
  }
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VOICE, 'readwrite');
    tx.objectStore(STORE_VOICE).put({
      id,
      mimeType,
      blob: Capacitor.isNativePlatform() ? undefined : blob,
      nativePath: Capacitor.isNativePlatform() ? `aamaly-prayer-voice/${id}.bin` : undefined,
      savedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadVoiceRecordingUrl(id: string, fallbackMime = 'audio/webm'): Promise<string | null> {
  try {
    const db = await openMediaDb();
    const record = await new Promise<{ blob?: Blob; nativePath?: string; mimeType?: string } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_VOICE, 'readonly');
      const req = tx.objectStore(STORE_VOICE).get(id);
      req.onsuccess = () => resolve(req.result as { blob?: Blob; nativePath?: string; mimeType?: string } | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    if (record.blob) return URL.createObjectURL(record.blob);
    if (record.nativePath && Capacitor.isNativePlatform()) {
      const file = await Filesystem.readFile({ path: record.nativePath, directory: Directory.Data });
      if (typeof file.data === 'string') {
        const blob = base64ToBlob(file.data, record.mimeType || fallbackMime);
        return URL.createObjectURL(blob);
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function deleteVoiceRecordingBlob(id: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.deleteFile({ path: `aamaly-prayer-voice/${id}.bin`, directory: Directory.Data });
    } catch {
      // Ignore if already removed
    }
  }
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_VOICE, 'readwrite');
      tx.objectStore(STORE_VOICE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function saveDownloadedSurah(
  meta: Omit<DownloadedSurahRecord, 'blob' | 'nativePath' | 'sizeBytes' | 'downloadedAt'>,
  blob: Blob,
): Promise<DownloadedSurahRecord> {
  let nativePath: string | undefined;
  if (Capacitor.isNativePlatform()) {
    nativePath = `aamaly-prayer-audio/${meta.key}.mp3`;
    const b64 = await blobToBase64(blob);
    await Filesystem.writeFile({
      path: nativePath,
      data: b64,
      directory: Directory.Data,
      recursive: true,
    });
  }
  const record: DownloadedSurahRecord = {
    ...meta,
    sizeBytes: blob.size,
    downloadedAt: new Date().toISOString(),
    nativePath,
    blob: Capacitor.isNativePlatform() ? undefined : blob,
  };
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readwrite');
    tx.objectStore(STORE_AUDIO).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return record;
}

export async function listDownloadedSurahs(): Promise<DownloadedSurahRecord[]> {
  try {
    const db = await openMediaDb();
    return await new Promise<DownloadedSurahRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readonly');
      const req = tx.objectStore(STORE_AUDIO).getAll();
      req.onsuccess = () => resolve((req.result as DownloadedSurahRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getDownloadedSurahUrl(key: string): Promise<string | null> {
  try {
    const db = await openMediaDb();
    const record = await new Promise<DownloadedSurahRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readonly');
      const req = tx.objectStore(STORE_AUDIO).get(key);
      req.onsuccess = () => resolve(req.result as DownloadedSurahRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    if (record.blob) return URL.createObjectURL(record.blob);
    if (record.nativePath && Capacitor.isNativePlatform()) {
      const uri = await Filesystem.getUri({ path: record.nativePath, directory: Directory.Data });
      return Capacitor.convertFileSrc(uri.uri);
    }
    return null;
  } catch {
    return null;
  }
}

export async function deleteDownloadedSurah(key: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.deleteFile({ path: `aamaly-prayer-audio/${key}.mp3`, directory: Directory.Data });
    } catch {
      // Ignore if missing
    }
  }
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_AUDIO, 'readwrite');
      tx.objectStore(STORE_AUDIO).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}
