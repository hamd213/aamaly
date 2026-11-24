import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';

const STORAGE_KEYS = [
  'aamaly-language',
  'aamaly-dark-theme',
  'aamaly-dashboard-hidden-cards',
  'aamaly-show-balances',
  'aamaly-fx-egp-kwd-v1',
  'aamaly-read-alerts',
  'aamaly-chat-messages',
  'aamaly-demo-entries',
  'aamaly-workspace-v1',
  'aamaly-prayer-data-v1',
  'aamaly-audit-log-v1',
  'aamaly-credit-cards-v1',
  'aamaly-salary-row-order-v1',
  'aamaly-manual-commitment-categories-v1',
  'aamaly-finance-last-tab',
] as const;

const OWNER_KEY = 'aamaly-cloud-owner-id';
const DIRTY_KEY = 'aamaly-cloud-dirty-v1';

type CloudContextValue = {
  ready: boolean;
  syncing: boolean;
  offline: boolean;
  syncNow: () => void;
};

const CloudContext = createContext<CloudContextValue>({
  ready: false,
  syncing: false,
  offline: false,
  syncNow: () => undefined,
});

export function clearUserLocalStorage() {
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith('aamaly-'))
      .forEach(key => localStorage.removeItem(key));
  } catch { /* ignore storage errors */ }
}

function readLocalData(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const key of STORAGE_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    try { data[key] = JSON.parse(raw); } catch { /* Ignore malformed local preferences. */ }
  }
  return data;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + stableStringify(record[key])).join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

function restoreLocalData(data: Record<string, unknown>) {
  for (const key of STORAGE_KEYS) {
    if (!(key in data)) continue;
    try { localStorage.setItem(key, JSON.stringify(data[key])); } catch { /* Keep the cloud copy if local storage is unavailable. */ }
  }
}

function mergeWorkspaceData(localValue: unknown, cloudValue: unknown): unknown {
  const local = localValue && typeof localValue === 'object' && !Array.isArray(localValue)
    ? localValue as Record<string, unknown> : {};
  const cloud = cloudValue && typeof cloudValue === 'object' && !Array.isArray(cloudValue)
    ? cloudValue as Record<string, unknown> : {};
  const merged: Record<string, unknown> = { ...cloud, ...local };
  for (const section of new Set([...Object.keys(cloud), ...Object.keys(local)])) {
    const cloudRows = Array.isArray(cloud[section]) ? cloud[section] as unknown[] : [];
    const localRows = Array.isArray(local[section]) ? local[section] as unknown[] : [];
    if (!cloudRows.length && !localRows.length) continue;
    const byId = new Map<string, unknown>();
    for (const row of cloudRows) {
      const id = row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : '';
      if (id) byId.set(id, row);
    }
    for (const row of localRows) {
      const id = row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : '';
      if (id) byId.set(id, row);
    }
    merged[section] = [...byId.values()];
  }
  return merged;
}

function mergeLocalAndCloudData(local: Record<string, unknown>, cloud: Record<string, unknown>): Record<string, unknown> {
  const merged = { ...cloud, ...local };
  if ('aamaly-workspace-v1' in local || 'aamaly-workspace-v1' in cloud) {
    merged['aamaly-workspace-v1'] = mergeWorkspaceData(local['aamaly-workspace-v1'], cloud['aamaly-workspace-v1']);
  }
  return merged;
}

export function CloudSyncProvider({ user, children }: { user: User; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [offline, setOffline] = useState(false);
  const applyingCloudRef = useRef(false);

  useEffect(() => {
    let active = true;

    // Prevent cross-user localStorage contamination when switching accounts on the same device.
    try {
      const previousOwner = localStorage.getItem(OWNER_KEY);
      if (previousOwner && previousOwner !== user.id) {
        clearUserLocalStorage();
      }
      localStorage.setItem(OWNER_KEY, user.id);
    } catch { /* ignore */ }

    const initialise = async () => {
      if (localStorage.getItem('aamaly-local-clear-mode') === '1') {
        if (active) { setOffline(false); setReady(true); }
        return;
      }

      const fetchPromise = supabase
        .from('user_data')
        .select('data')
        .eq('user_id', user.id)
        .maybeSingle();

      const timeoutPromise = new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('Cloud sync timed out')), 8000);
      });

      const { data: row, error } = await Promise.race([fetchPromise, timeoutPromise]);
      if (error) throw error;

      const localData = readLocalData();
      const cloudData = row?.data && typeof row.data === 'object'
        ? row.data as Record<string, unknown> : {};
      const hasCloudData = Object.keys(cloudData).length > 0;
      const hasLocalDirtyEdits = localStorage.getItem(DIRTY_KEY) === '1';

      // Authoritative cloud load when no offline local edits are pending (prevents deleted rows resurrecting).
      const resolvedData = hasCloudData && !hasLocalDirtyEdits
        ? cloudData
        : mergeLocalAndCloudData(localData, cloudData);

      applyingCloudRef.current = true;
      restoreLocalData(resolvedData);
      window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
      window.setTimeout(() => { applyingCloudRef.current = false; }, 50);

      if (!hasCloudData || hasLocalDirtyEdits || stableStringify(resolvedData) !== stableStringify(cloudData)) {
        const { error: saveError } = await supabase.from('user_data').upsert({
          user_id: user.id,
          data: resolvedData,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' });
        if (saveError) throw saveError;
      }

      try { localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
      if (active) { setOffline(false); setReady(true); }
    };

    initialise().catch(error => {
      console.error('Aamaly cloud initialisation failed, continuing in offline mode:', error);
      // Offline-first fallback: never permanently trap the user on an infinite loading spinner.
      if (active) { setOffline(true); setReady(true); }
    });

    return () => { active = false; };
  }, [user.id]);

  const syncNow = useCallback(() => {
    if (!ready || applyingCloudRef.current || localStorage.getItem('aamaly-local-clear-mode') === '1') return;
    try { localStorage.setItem(DIRTY_KEY, '1'); } catch { /* ignore */ }
    setSyncing(true);
    void supabase.from('user_data').upsert({
      user_id: user.id,
      data: readLocalData(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' }).then(
      ({ error }) => {
        if (error) {
          console.error('Aamaly cloud sync failed:', error);
          setOffline(true);
        } else {
          setOffline(false);
          try { localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
        }
        setSyncing(false);
      },
      error => {
        console.error('Aamaly cloud sync failed:', error);
        setOffline(true);
        setSyncing(false);
      },
    );
  }, [ready, user.id]);

  useEffect(() => {
    if (!ready) return;
    const handleWorkspaceUpdate = () => syncNow();
    const handleOnline = () => {
      if (offline || localStorage.getItem(DIRTY_KEY) === '1') syncNow();
    };
    window.addEventListener('aamaly-workspace-updated', handleWorkspaceUpdate);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('aamaly-workspace-updated', handleWorkspaceUpdate);
      window.removeEventListener('online', handleOnline);
    };
  }, [ready, offline, syncNow]);

  useEffect(() => {
    if (!ready) return;
    const channel = supabase.channel('aamaly-user-data-' + user.id)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'user_data',
        filter: 'user_id=eq.' + user.id,
      }, payload => {
        const incoming = (payload.new as { data?: Record<string, unknown> } | null)?.data;
        if (localStorage.getItem('aamaly-local-clear-mode') === '1') return;
        if (!incoming || typeof incoming !== 'object') return;
        if (stableStringify(incoming) === stableStringify(readLocalData())) return;
        applyingCloudRef.current = true;
        restoreLocalData(incoming);
        window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
        window.setTimeout(() => { applyingCloudRef.current = false; }, 50);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [ready, user.id]);

  const value = useMemo(() => ({ ready, syncing, offline, syncNow }), [ready, syncing, offline, syncNow]);
  if (!ready) return <div className="auth-loading" dir="rtl"><span className="auth-spinner"/><p>جارٍ تجهيز بيانات أعمالي بأمان…</p></div>;
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}

export function useCloudSync() {
  return useContext(CloudContext);
}
