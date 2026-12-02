import { describe, expect, it } from 'vitest';
import {
  AUTO_BACKUP_MAX_RETAINED,
  AUTO_BACKUP_PREF_KEY,
  buildAutoBackupLabel,
  hasMeaningfulBackupData,
  findAutoBackupForDate,
  localDateKey,
  readAutoBackupPref,
  runDailyAutoBackupIfNeeded,
  shouldRunDailyAutoBackup,
} from './auto-backup';
import { STORAGE_KEYS } from './cloud-sync';
import { createLocalQueryBuilder } from './supabase';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, val: string) => {
      store.set(key, val);
    },
    dump: () => Object.fromEntries(store.entries()),
  };
}

function createFakeClient(userId: string | null = 'user-1') {
  const rows: Array<Record<string, unknown>> = [];
  let seq = 1;
  return {
    rows,
    auth: {
      async getUser() {
        return userId
          ? { data: { user: { id: userId } }, error: null }
          : { data: { user: null }, error: null };
      },
    },
    from(table: string) {
      expect(table).toBe('user_backups');
      // Use a clean in-memory mirror matching supabase chain methods used by auto-backup.
      const filters: Array<{ col: string; val: unknown }> = [];
      let limitCount: number | null = null;
      let op: 'select' | 'insert' | 'delete' = 'select';
      let insertRows: Array<Record<string, unknown>> = [];
      const exec = async () => {
        const matches = (r: Record<string, unknown>) => filters.every((f) => r[f.col] === f.val);
        if (op === 'select') {
          let res = [...rows].filter(matches).sort((a, b) =>
            String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
          );
          if (limitCount !== null) res = res.slice(0, limitCount);
          return { data: res, error: null };
        }
        if (op === 'insert') {
          for (const item of insertRows) {
            rows.push({
              id: `bkp-${seq++}`,
              created_at: new Date().toISOString(),
              ...item,
            });
          }
          return { data: insertRows, error: null };
        }
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (matches(rows[i])) rows.splice(i, 1);
        }
        return { data: [], error: null };
      };
      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ col, val });
          return builder;
        },
        order() {
          return builder;
        },
        limit(count: number) {
          limitCount = count;
          return builder;
        },
        insert(values: Record<string, unknown> | Array<Record<string, unknown>>) {
          op = 'insert';
          insertRows = Array.isArray(values) ? values : [values];
          return builder;
        },
        delete() {
          op = 'delete';
          return builder;
        },
        then<T1 = unknown, T2 = never>(
          onFulfilled?: ((v: { data: unknown; error: null }) => T1 | PromiseLike<T1>) | null,
          onRejected?: ((r: unknown) => T2 | PromiseLike<T2>) | null,
        ) {
          return exec().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };
}

describe('daily automatic online backup', () => {
  it('uses the explicit date in an automatic backup label before its server creation timestamp', () => {
    const previousDayBackup = {
      id: 'auto-previous-day',
      label: 'نسخة تلقائية يومية · 2026-12-01',
      // Simulate a server timestamp that falls on the following local day.
      created_at: '2026-12-02T01:00:00.000Z',
    };

    expect(findAutoBackupForDate([previousDayBackup], '2026-12-01')).toEqual(previousDayBackup);
    expect(findAutoBackupForDate([previousDayBackup], '2026-12-02')).toBeNull();
  });

  it('defaults to enabled and detects meaningful backup payloads', () => {
    const emptyStorage = createMemoryStorage();
    expect(readAutoBackupPref(emptyStorage).enabled).toBe(true);

    expect(hasMeaningfulBackupData({ 'aamaly-language': '"ar"', 'aamaly-workspace-v1': '{"money":[]}' })).toBe(false);
    expect(
      hasMeaningfulBackupData({
        'aamaly-workspace-v1': JSON.stringify({ money: [{ id: 'acc-1', title: 'Warba' }] }),
      }),
    ).toBe(true);
    expect(
      hasMeaningfulBackupData({
        'aamaly-egypt-transfer-v1': JSON.stringify({ items: [{ id: 'e1', title: 'تحويل' }] }),
      }),
    ).toBe(true);
  });

  it('creates one online backup per local day, skips duplicate runs same day, and avoids backing up when disabled', async () => {
    const day1 = new Date('2026-12-01T10:00:00');
    const storage = createMemoryStorage({
      'aamaly-workspace-v1': JSON.stringify({ money: [{ id: 'acc-1', title: 'Warba Bank', amount: '1000' }] }),
    });
    const client = createFakeClient('user-123');

    const first = await runDailyAutoBackupIfNeeded({
      client: client as never,
      storageKeys: STORAGE_KEYS,
      cloudReady: true,
      cloudOffline: false,
      rtl: true,
      now: day1,
      storage,
    });
    expect(first.status).toBe('created');
    expect(client.rows).toHaveLength(1);
    expect(client.rows[0].label).toBe(buildAutoBackupLabel(localDateKey(day1), true));

    // Running again later the same day is skipped immediately
    const secondSameDay = await runDailyAutoBackupIfNeeded({
      client: client as never,
      storageKeys: STORAGE_KEYS,
      cloudReady: true,
      cloudOffline: false,
      rtl: true,
      now: new Date('2026-12-01T21:00:00'),
      storage,
    });
    expect(secondSameDay.status).toBe('skipped');
    expect(client.rows).toHaveLength(1);

    // Simulating a second device (fresh storage with same day already on server) deduplicates without inserting
    const device2Storage = createMemoryStorage({
      'aamaly-workspace-v1': JSON.stringify({ money: [{ id: 'acc-1', title: 'Warba Bank', amount: '1000' }] }),
    });
    const device2 = await runDailyAutoBackupIfNeeded({
      client: client as never,
      storageKeys: STORAGE_KEYS,
      cloudReady: true,
      cloudOffline: false,
      rtl: true,
      now: new Date('2026-12-01T22:00:00'),
      storage: device2Storage,
    });
    expect(device2.status).toBe('already_backed_up_today');
    expect(client.rows).toHaveLength(1);

    // Next day creates a fresh backup automatically
    const day2 = new Date('2026-12-02T08:30:00');
    const nextDayRun = await runDailyAutoBackupIfNeeded({
      client: client as never,
      storageKeys: STORAGE_KEYS,
      cloudReady: true,
      cloudOffline: false,
      rtl: true,
      now: day2,
      storage,
    });
    expect(nextDayRun.status).toBe('created');
    expect(client.rows).toHaveLength(2);

    // Respects user toggle off
    expect(
      shouldRunDailyAutoBackup({
        pref: { enabled: false },
        cloudReady: true,
        cloudOffline: false,
        localClearMode: false,
        data: { 'aamaly-workspace-v1': storage.getItem('aamaly-workspace-v1')! },
        todayKey: '2026-12-03',
      }),
    ).toBe(false);
    expect(storage.getItem(AUTO_BACKUP_PREF_KEY)).toBeTruthy();
  });

  it('prunes old automatic backups beyond retention limit while keeping manual backups untouched', async () => {
    const client = createFakeClient('user-123');
    client.rows.push({
      id: 'manual-keep',
      user_id: 'user-123',
      label: 'نسخة احتياطية يدوية',
      created_at: '2026-10-01T10:00:00.000Z',
      byte_size: 200,
    });
    for (let i = 1; i <= AUTO_BACKUP_MAX_RETAINED + 2; i += 1) {
      const day = String(i).padStart(2, '0');
      client.rows.push({
        id: `auto-${i}`,
        user_id: 'user-123',
        label: `نسخة تلقائية يومية · 2026-11-${day}`,
        created_at: `2026-11-${day}T09:00:00.000Z`,
        byte_size: 200,
      });
    }

    const storage = createMemoryStorage({
      'aamaly-workspace-v1': JSON.stringify({ money: [{ id: 'acc-1', title: 'Warba Bank' }] }),
    });
    const result = await runDailyAutoBackupIfNeeded({
      client: client as never,
      storageKeys: STORAGE_KEYS,
      cloudReady: true,
      cloudOffline: false,
      rtl: true,
      now: new Date('2026-12-05T10:00:00'),
      storage,
    });

    expect(result.status).toBe('created');
    expect(client.rows.some((r) => r.id === 'manual-keep')).toBe(true);
    const autoCount = client.rows.filter((r) => String(r.label).startsWith('نسخة تلقائية يومية')).length;
    expect(autoCount).toBe(AUTO_BACKUP_MAX_RETAINED);
    expect(typeof createLocalQueryBuilder).toBe('function');
  });
});
