import type { SupabaseClient } from '@supabase/supabase-js';

export const AUTO_BACKUP_PREF_KEY = 'aamaly-auto-backup-v1';
export const AUTO_BACKUP_MAX_RETAINED = 30;
export const AUTO_BACKUP_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

export const AUTO_BACKUP_LABEL_AR = 'نسخة تلقائية يومية';
export const AUTO_BACKUP_LABEL_EN = 'Daily auto backup';

export type AutoBackupPref = {
  enabled: boolean;
  lastAutoBackupDate?: string;
  lastAutoBackupAt?: string;
  lastAutoBackupStatus?: 'ok' | 'error';
  lastAutoBackupError?: string;
  lastRetryAtMs?: number;
};

export type CloudBackupSummaryRow = {
  id: string;
  created_at: string;
  label?: string | null;
  byte_size?: number;
};

export function localDateKey(date: Date = new Date()): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function buildAutoBackupLabel(dateKey: string, rtl: boolean): string {
  return rtl ? `${AUTO_BACKUP_LABEL_AR} · ${dateKey}` : `${AUTO_BACKUP_LABEL_EN} · ${dateKey}`;
}

export function isDailyAutoBackupLabel(label: string | null | undefined): boolean {
  const normalized = String(label ?? '').trim();
  return (
    normalized.startsWith(AUTO_BACKUP_LABEL_AR) ||
    normalized.startsWith(AUTO_BACKUP_LABEL_EN)
  );
}

export function readAutoBackupPref(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): AutoBackupPref {
  try {
    const raw = storage?.getItem(AUTO_BACKUP_PREF_KEY);
    if (!raw) return { enabled: true };
    const parsed = JSON.parse(raw) as Partial<AutoBackupPref> | null;
    if (!parsed || typeof parsed !== 'object') return { enabled: true };
    return {
      enabled: parsed.enabled !== false,
      ...(typeof parsed.lastAutoBackupDate === 'string' ? { lastAutoBackupDate: parsed.lastAutoBackupDate } : {}),
      ...(typeof parsed.lastAutoBackupAt === 'string' ? { lastAutoBackupAt: parsed.lastAutoBackupAt } : {}),
      ...(parsed.lastAutoBackupStatus === 'ok' || parsed.lastAutoBackupStatus === 'error'
        ? { lastAutoBackupStatus: parsed.lastAutoBackupStatus }
        : {}),
      ...(typeof parsed.lastAutoBackupError === 'string' ? { lastAutoBackupError: parsed.lastAutoBackupError } : {}),
      ...(typeof parsed.lastRetryAtMs === 'number' && Number.isFinite(parsed.lastRetryAtMs)
        ? { lastRetryAtMs: parsed.lastRetryAtMs }
        : {}),
    };
  } catch {
    return { enabled: true };
  }
}

export function writeAutoBackupPref(
  pref: AutoBackupPref,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): void {
  try {
    storage?.setItem(AUTO_BACKUP_PREF_KEY, JSON.stringify(pref));
  } catch {
    // Preference persistence is best-effort.
  }
}

export function collectBackupDataSnapshot(
  keys: readonly string[],
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined' ? window.localStorage : undefined,
): Record<string, string> {
  const data: Record<string, string> = {};
  if (!storage) return data;
  [...keys].sort().forEach((key) => {
    const value = storage.getItem(key);
    if (value !== null) data[key] = value;
  });
  return data;
}

export function hasMeaningfulBackupData(data: Record<string, string>): boolean {
  const entries = Object.entries(data);
  if (!entries.length) return false;

  const tryParse = (raw: string): unknown => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  if (data['aamaly-workspace-v1']) {
    const ws = tryParse(data['aamaly-workspace-v1']);
    if (ws && typeof ws === 'object' && !Array.isArray(ws)) {
      if (Object.values(ws as Record<string, unknown>).some((rows) => Array.isArray(rows) && rows.length > 0)) {
        return true;
      }
    }
  }

  for (const trackerKey of ['aamaly-egypt-transfer-v1', 'aamaly-household-expenses-v1'] as const) {
    if (!data[trackerKey]) continue;
    const tracker = tryParse(data[trackerKey]);
    if (tracker && typeof tracker === 'object' && !Array.isArray(tracker)) {
      const rec = tracker as { items?: unknown[]; months?: Record<string, unknown> };
      if (
        (Array.isArray(rec.items) && rec.items.length > 0) ||
        (rec.months && typeof rec.months === 'object' && Object.keys(rec.months).length > 0)
      ) {
        return true;
      }
    }
  }

  if (data['aamaly-credit-cards-v1']) {
    const cc = tryParse(data['aamaly-credit-cards-v1']);
    if (cc && typeof cc === 'object' && !Array.isArray(cc)) {
      const rec = cc as { cards?: unknown[]; moves?: unknown[] };
      if ((Array.isArray(rec.cards) && rec.cards.length > 0) || (Array.isArray(rec.moves) && rec.moves.length > 0)) {
        return true;
      }
    }
  }

  for (const listKey of ['aamaly-demo-entries', 'aamaly-chat-messages', 'aamaly-audit-log-v1'] as const) {
    if (!data[listKey]) continue;
    const arr = tryParse(data[listKey]);
    if (Array.isArray(arr) && arr.length > 0) return true;
  }

  for (const prayerKey of ['aamaly-prayer-data-v1', 'aamaly-prayer-suite-v1'] as const) {
    if (!data[prayerKey]) continue;
    const obj = tryParse(data[prayerKey]);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      if (Object.values(obj as Record<string, unknown>).some((v) =>
        Array.isArray(v) ? v.length > 0 : Boolean(v && typeof v === 'object' && Object.keys(v as Record<string, unknown>).length > 0),
      )) {
        return true;
      }
    }
  }

  if (data['aamaly-control-center-v1']) {
    const cc = tryParse(data['aamaly-control-center-v1']);
    if (cc && typeof cc === 'object' && !Array.isArray(cc)) {
      const rec = cc as { sections?: unknown[]; records?: Record<string, unknown> };
      if (
        (Array.isArray(rec.sections) && rec.sections.length > 0) ||
        (rec.records && typeof rec.records === 'object' && Object.keys(rec.records).length > 0)
      ) {
        return true;
      }
    }
  }

  return false;
}

export function findAutoBackupForDate(
  rows: readonly CloudBackupSummaryRow[],
  dateKey: string,
): CloudBackupSummaryRow | null {
  for (const row of rows) {
    if (!isDailyAutoBackupLabel(row.label)) continue;

    // The date embedded in an automatic-backup label is the intended local
    // backup day. Server created_at is UTC and may fall on an adjacent local
    // date, so only use it as a fallback for legacy labels without a date.
    const labelDate = String(row.label || '').match(/(\\d{4}-\\d{2}-\\d{2})/)?.[1];
    if (labelDate) {
      if (labelDate === dateKey) return row;
      continue;
    }

    const parsed = row.created_at ? new Date(row.created_at) : null;
    if (parsed && Number.isFinite(parsed.getTime()) && localDateKey(parsed) === dateKey) {
      return row;
    }
  }
  return null;
}

export function shouldRunDailyAutoBackup(params: {
  pref: AutoBackupPref;
  cloudReady: boolean;
  cloudOffline: boolean;
  localClearMode: boolean;
  data: Record<string, string>;
  todayKey: string;
  nowMs?: number;
}): boolean {
  if (!params.pref.enabled) return false;
  if (!params.cloudReady || params.cloudOffline || params.localClearMode) return false;
  if (params.pref.lastAutoBackupDate === params.todayKey) return false;
  if (!hasMeaningfulBackupData(params.data)) return false;
  const nowMs = params.nowMs ?? Date.now();
  if (
    typeof params.pref.lastRetryAtMs === 'number' &&
    nowMs - params.pref.lastRetryAtMs < AUTO_BACKUP_RETRY_COOLDOWN_MS
  ) {
    return false;
  }
  return true;
}

export type AutoBackupRunResult =
  | { status: 'skipped'; reason: 'not_due_or_disabled' | 'unauthenticated'; pref: AutoBackupPref }
  | { status: 'already_backed_up_today'; pref: AutoBackupPref }
  | { status: 'created'; pref: AutoBackupPref; snapshotHash: string }
  | { status: 'error'; pref: AutoBackupPref; error: string };

export async function runDailyAutoBackupIfNeeded(params: {
  client: Pick<SupabaseClient, 'auth' | 'from'>;
  storageKeys: readonly string[];
  cloudReady: boolean;
  cloudOffline: boolean;
  rtl: boolean;
  now?: Date;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}): Promise<AutoBackupRunResult> {
  const storage =
    params.storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const now = params.now ?? new Date();
  const todayKey = localDateKey(now);
  const pref = readAutoBackupPref(storage);
  const localClearMode = storage?.getItem('aamaly-local-clear-mode') === '1';
  const data = collectBackupDataSnapshot(params.storageKeys, storage);

  if (
    !shouldRunDailyAutoBackup({
      pref,
      cloudReady: params.cloudReady,
      cloudOffline: params.cloudOffline,
      localClearMode,
      data,
      todayKey,
      nowMs: now.getTime(),
    })
  ) {
    return { status: 'skipped', reason: 'not_due_or_disabled', pref };
  }

  try {
    const { data: userData, error: userError } = await params.client.auth.getUser();
    if (userError || !userData.user) {
      return { status: 'skipped', reason: 'unauthenticated', pref };
    }
    const userId = userData.user.id;

    const { data: existingRows, error: listError } = await params.client
      .from('user_backups')
      .select('id,created_at,label,byte_size')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (listError) {
      throw new Error(listError.message || 'Could not query existing backups.');
    }

    const rows = (existingRows ?? []) as CloudBackupSummaryRow[];
    const alreadyToday = findAutoBackupForDate(rows, todayKey);
    if (alreadyToday) {
      const nextPref: AutoBackupPref = {
        enabled: true,
        lastAutoBackupDate: todayKey,
        lastAutoBackupAt: alreadyToday.created_at || now.toISOString(),
        lastAutoBackupStatus: 'ok',
      };
      writeAutoBackupPref(nextPref, storage);
      return { status: 'already_backed_up_today', pref: nextPref };
    }

    const nowIso = now.toISOString();
    const backupPayload = {
      format: 'aamaly-backup',
      version: 1,
      createdAt: nowIso,
      data,
    };
    const serialized = JSON.stringify(backupPayload);
    const label = buildAutoBackupLabel(todayKey, params.rtl);
    const { error: insertError } = await params.client.from('user_backups').insert({
      user_id: userId,
      label,
      data: backupPayload,
      byte_size: new Blob([serialized]).size,
    });

    if (insertError) {
      throw new Error(insertError.message || 'Could not save daily online backup.');
    }

    const nextPref: AutoBackupPref = {
      enabled: true,
      lastAutoBackupDate: todayKey,
      lastAutoBackupAt: nowIso,
      lastAutoBackupStatus: 'ok',
    };
    writeAutoBackupPref(nextPref, storage);

    // Retain the newest 30 daily automatic backups and prune older auto-snapshots only.
    const olderAutoRows = rows
      .filter((row) => isDailyAutoBackupLabel(row.label))
      .slice(Math.max(0, AUTO_BACKUP_MAX_RETAINED - 1));
    for (const stale of olderAutoRows) {
      try {
        await params.client
          .from('user_backups')
          .delete()
          .eq('id', stale.id)
          .eq('user_id', userId);
      } catch {
        // Non-fatal cleanup error; never fail a completed backup.
      }
    }

    return {
      status: 'created',
      pref: nextPref,
      snapshotHash: JSON.stringify(data),
    };
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Auto backup failed.';
    const errorPref: AutoBackupPref = {
      ...pref,
      lastAutoBackupStatus: 'error',
      lastAutoBackupError: message,
      lastRetryAtMs: now.getTime(),
    };
    writeAutoBackupPref(errorPref, storage);
    return { status: 'error', pref: errorPref, error: message };
  }
}
