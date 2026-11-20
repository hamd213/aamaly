import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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
] as const;

type CloudContextValue = {
  ready: boolean;
  syncing: boolean;
  syncNow: () => void;
};

const CloudContext = createContext<CloudContextValue>({ ready: false, syncing: false, syncNow: () => undefined });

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

  useEffect(() => {
    let active = true;
    const initialise = async () => {
      if (localStorage.getItem('aamaly-local-clear-mode') === '1') {
        if (active) setReady(true);
        return;
      }
      const { data: row, error } = await supabase
        .from('user_data')
        .select('data')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) throw error;

      const localData = readLocalData();
      const cloudData = row?.data && typeof row.data === 'object'
        ? row.data as Record<string, unknown> : {};
      const mergedData = mergeLocalAndCloudData(localData, cloudData);
      restoreLocalData(mergedData);
      const { error: saveError } = await supabase.from('user_data').upsert({
        user_id: user.id,
        data: mergedData,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      if (saveError) throw saveError;
      if (active) setReady(true);
    };
    initialise().catch(error => {
      console.error('Aamaly cloud initialisation failed:', error);
      if (active) setReady(false);
    });
    return () => { active = false; };
  }, [user.id]);

  const syncNow = useCallback(() => {
    if (!ready || localStorage.getItem('aamaly-local-clear-mode') === '1') return;
    setSyncing(true);
    void supabase.from('user_data').upsert({
      user_id: user.id,
      data: readLocalData(),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' }).then(
      ({ error }) => {
        if (error) console.error('Aamaly cloud sync failed:', error);
        setSyncing(false);
      },
      error => {
        console.error('Aamaly cloud sync failed:', error);
        setSyncing(false);
      },
    );
  }, [ready, user.id]);

  useEffect(() => {
    if (!ready) return;
    const handleWorkspaceUpdate = () => syncNow();
    window.addEventListener('aamaly-workspace-updated', handleWorkspaceUpdate);
    return () => window.removeEventListener('aamaly-workspace-updated', handleWorkspaceUpdate);
  }, [ready, syncNow]);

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
        restoreLocalData(incoming);
        window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [ready, user.id]);

  const value = useMemo(() => ({ ready, syncing, syncNow }), [ready, syncing, syncNow]);
  if (!ready) return <div className="auth-loading" dir="rtl"><span className="auth-spinner"/><p>جارٍ تجهيز بيانات أعمالي بأمان…</p></div>;
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}

export function useCloudSync() {
  return useContext(CloudContext);
}
