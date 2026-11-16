import type { InstallmentSchedule } from '../domain/commitments';

export interface SavedInstallmentSchedule extends InstallmentSchedule {
  title: string;
  createdAt: string;
}

const DATABASE_NAME = 'aamaly-local';
const DATABASE_VERSION = 1;
const SCHEDULE_STORE = 'installmentSchedules';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Local database is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SCHEDULE_STORE)) {
        database.createObjectStore(SCHEDULE_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local database.'));
    request.onblocked = () => reject(new Error('Database upgrade is blocked by another open Aamaly tab.'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local database request failed.'));
  });
}

export async function listInstallmentSchedules(): Promise<SavedInstallmentSchedule[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(SCHEDULE_STORE, 'readonly');
    const rows = await requestResult(transaction.objectStore(SCHEDULE_STORE).getAll()) as SavedInstallmentSchedule[];
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } finally {
    database.close();
  }
}

export async function saveInstallmentSchedule(schedule: SavedInstallmentSchedule): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(SCHEDULE_STORE, 'readwrite');
    transaction.objectStore(SCHEDULE_STORE).put(schedule);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save the schedule.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving the schedule was cancelled.'));
    });
  } finally {
    database.close();
  }
}

export async function deleteInstallmentSchedule(id: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(SCHEDULE_STORE, 'readwrite');
    transaction.objectStore(SCHEDULE_STORE).delete(id);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not delete the schedule.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Deleting the schedule was cancelled.'));
    });
  } finally {
    database.close();
  }
}
