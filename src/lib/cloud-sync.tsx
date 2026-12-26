import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { mergeAuditLogs } from './audit-log';
import { mergeUndoHistory } from './workspace-undo';
import { mergePrayerSuiteData, PRAYER_SUITE_KEY } from '../domain/prayer/prayer-suite-store';

export const STORAGE_KEYS = [
  'aamaly-language',
  'aamaly-dark-theme',
  'aamaly-dashboard-hidden-cards',
  'aamaly-dashboard-order-v1',
  'aamaly-wealth-home-hidden-v1',
  'aamaly-show-balances',
  'aamaly-fx-egp-kwd-v1',
  'aamaly-read-alerts',
  'aamaly-chat-messages',
  'aamaly-demo-entries',
  'aamaly-workspace-v1',
  'aamaly-audit-log-v1',
  'aamaly-prayer-data-v1',
  'aamaly-prayer-suite-v1',
  'aamaly-undo-history-v1',
  'aamaly-credit-cards-v1',
  'aamaly-salary-row-order-v1',
  'aamaly-manual-commitment-categories-v1',
  'aamaly-salary-day-v1',
  'aamaly-control-center-v1',
  'aamaly-control-center-history-v1',
  'aamaly-finance-last-tab',
  'aamaly-employment-decision-profile-v1',
  'aamaly-egypt-transfer-v1',
  'aamaly-household-expenses-v1',
  'aamaly-home-requests-v1',
  'aamaly-statement-classification-memory-v1',
  'aamaly-money-categories-v1',
  'aamaly-deleted-ids-v1',
] as const;

const OWNER_KEY = 'aamaly-cloud-owner-id';
const DIRTY_KEY = 'aamaly-cloud-dirty-v1';
const DELETED_IDS_KEY = 'aamaly-deleted-ids-v1';
const SYNC_DEBOUNCE_MS = 250;
const MAX_TOMBSTONES = 2000;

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

export function clearUserLocalStorage(force = false): boolean {
  try {
    // Keep unsynced local changes for the same account; a different account
    // always clears them to prevent cross-user data exposure.
    if (!force && localStorage.getItem(DIRTY_KEY) === '1') return false;
    Object.keys(localStorage)
      .filter(key => key.startsWith('aamaly-'))
      .forEach(key => localStorage.removeItem(key));
    return true;
  } catch {
    return false;
  }
}

/**
 * Safely parses a storage value, falling back to raw string for legacy unquoted string keys
 * such as `aamaly-finance-last-tab` ('money').
 */
export function parseStoredValue(key: string, raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    if (key === 'aamaly-finance-last-tab') {
      return raw.trim();
    }
    return undefined;
  }
}

export function readDeletedTombstones(rawSource?: unknown): Record<string, string> {
  let parsed: unknown = rawSource;
  if (parsed === undefined && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(DELETED_IDS_KEY);
      parsed = raw ? JSON.parse(raw) : {};
    } catch {
      parsed = {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const cleaned: Record<string, string> = {};
  for (const [id, ts] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof ts !== 'string') continue;
    const ms = Date.parse(ts);
    if (!Number.isFinite(ms)) continue;
    cleaned[id] = ts;
  }
  const entries = Object.entries(cleaned);
  if (entries.length <= MAX_TOMBSTONES) return cleaned;
  entries.sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]));
  return Object.fromEntries(entries.slice(0, MAX_TOMBSTONES));
}

export function recordDeletedIds(ids: string[]): void {
  if (!ids.length || typeof localStorage === 'undefined') return;
  try {
    const existing = readDeletedTombstones();
    const nowIso = new Date().toISOString();
    for (const id of ids) {
      if (id) existing[id] = nowIso;
    }
    const bounded = readDeletedTombstones(existing);
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(bounded));
  } catch { /* ignore storage errors */ }
}
export function restoreDeletedIds(ids: string[]) {
  if (!ids.length || typeof localStorage === 'undefined') return;
  try {
    const deleted = readDeletedTombstones();
    for (const id of ids) delete deleted[id];
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(deleted));
  } catch { /* Best effort; active records remain saved. */ }
}


export function mergeTombstones(localValue: unknown, cloudValue: unknown): Record<string, string> {
  const local = readDeletedTombstones(localValue);
  const cloud = readDeletedTombstones(cloudValue);
  const merged: Record<string, string> = { ...cloud };
  for (const [id, ts] of Object.entries(local)) {
    if (!merged[id] || ts > merged[id]) merged[id] = ts;
  }
  return readDeletedTombstones(merged);
}

function readLocalData(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const key of STORAGE_KEYS) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    const parsed = parseStoredValue(key, raw);
    if (parsed !== undefined) data[key] = parsed;
  }
  return data;
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + stableStringify(record[key])).join(',') + '}';
  }
  return JSON.stringify(value) ?? 'null';
}

export function restoreLocalData(data: Record<string, unknown>) {
  // The cloud snapshot is authoritative for synced keys: absence means deletion.
  // Keep device/session metadata outside STORAGE_KEYS untouched.
  for (const key of STORAGE_KEYS) {
    try {
      if (Object.prototype.hasOwnProperty.call(data, key)) localStorage.setItem(key, JSON.stringify(data[key]));
      else localStorage.removeItem(key);
    } catch { /* Keep the cloud copy if local storage is unavailable. */ }
  }
}

export function mergeControlCenterHistory(localValue: unknown, cloudValue: unknown): unknown[] {
  const byId = new Map<string, { value: unknown; at: string; size: number }>();
  const unkeyed: unknown[] = [];
  for (const item of [...(Array.isArray(cloudValue) ? cloudValue : []), ...(Array.isArray(localValue) ? localValue : [])]) {
    if (!item || typeof item !== 'object') { unkeyed.push(item); continue; }
    const entry = item as { id?: unknown; at?: unknown; snapshot?: unknown };
    if (typeof entry.id !== 'string' || typeof entry.at !== 'string' || typeof entry.snapshot !== 'string') { unkeyed.push(item); continue; }
    byId.set(entry.id, { value: item, at: entry.at, size: entry.snapshot.length });
  }
  const sorted = [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
  let total = 0;
  const kept: unknown[] = [];
  for (let index = sorted.length - 1; index >= 0 && kept.length < 8; index--) {
    const entry = sorted[index];
    if (entry.size > 600_000 || total + entry.size > 600_000) continue;
    kept.unshift(entry.value);
    total += entry.size;
  }
  return [...kept, ...unkeyed];
}

export function mergeControlCenterData(localValue: unknown, cloudValue: unknown): Record<string, unknown> {
  const asObject = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const local = asObject(localValue);
  const cloud = asObject(cloudValue);
  const mergeRows = (cloudRows: unknown, localRows: unknown): unknown[] => {
    const byId = new Map<string, unknown>();
    const unkeyed: unknown[] = [];
    for (const row of [...(Array.isArray(cloudRows) ? cloudRows : []), ...(Array.isArray(localRows) ? localRows : [])]) {
      const id = row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : '';
      if (id) {
        const current = byId.get(id);
        byId.set(id, current ? preferWorkspaceRecord(row, current) : row);
      } else unkeyed.push(row);
    }
    return [...byId.values(), ...unkeyed];
  };
  const sections = mergeRows(cloud.sections, local.sections);
  const cloudRecords = asObject(cloud.records);
  const localRecords = asObject(local.records);
  const records: Record<string, unknown[]> = {};
  for (const sectionId of new Set([...Object.keys(cloudRecords), ...Object.keys(localRecords)])) records[sectionId] = [];
  const recordById = new Map<string, { sectionId: string; record: unknown }>();
  const unkeyedRecords: Array<{ sectionId: string; record: unknown }> = [];
  const collectRecords = (source: Record<string, unknown>) => {
    for (const [sectionId, value] of Object.entries(source)) {
      for (const record of Array.isArray(value) ? value : []) {
        const id = record && typeof record === 'object' && 'id' in record ? String((record as { id: unknown }).id) : '';
        if (id) {
          const key = sectionId + '\u0000' + id;
          const current = recordById.get(key);
          if (!current) recordById.set(key, { sectionId, record });
          else {
            const preferred = preferWorkspaceRecord(record, current.record);
            recordById.set(key, preferred === record ? { sectionId, record: preferred } : current);
          }
        } else unkeyedRecords.push({ sectionId, record });
      }
    }
  };
  collectRecords(cloudRecords);
  collectRecords(localRecords);
  for (const { sectionId, record } of [...recordById.values(), ...unkeyedRecords]) {
    (records[sectionId] ??= []).push(record);
  }
  const cloudFields = asObject(cloud.moduleFields);
  const localFields = asObject(local.moduleFields);
  const moduleFields: Record<string, unknown[]> = {};
  for (const moduleId of new Set([...Object.keys(cloudFields), ...Object.keys(localFields)])) {
    moduleFields[moduleId] = mergeRows(cloudFields[moduleId], localFields[moduleId]);
  }
  return {
    ...cloud,
    ...local,
    sections,
    records,
    moduleFields,
  };
}

/**
 * Resolves edits to the same record across devices. Records written by newer
 * builds carry updatedAt; legacy records without timestamps retain local-wins
 * behaviour so an upgrade never discards an unsynced local edit.
 */
export function preferWorkspaceRecord(localRecord: unknown, cloudRecord: unknown): unknown {
  const timestamp = (value: unknown): number => {
    if (!value || typeof value !== 'object') return Number.NaN;
    const record = value as Record<string, unknown>;
    const raw = typeof record.updatedAt === 'string' ? record.updatedAt : typeof record.updated_at === 'string' ? record.updated_at : '';
    return raw ? Date.parse(raw) : Number.NaN;
  };
  const localTime = timestamp(localRecord);
  const cloudTime = timestamp(cloudRecord);
  if (Number.isFinite(localTime) && Number.isFinite(cloudTime) && cloudTime > localTime) return cloudRecord;
  if (!Number.isFinite(localTime) && Number.isFinite(cloudTime)) return cloudRecord;
  return localRecord;
}

/**
 * Reconcile a realtime snapshot using record IDs, timestamps, and explicit deletion
 * tombstones. Local-only records are retained: without a tombstone, their absence
 * from a concurrent full-snapshot upload does not prove that they were deleted.
 */
export function mergeConcurrentWorkspaceEdits(
  localValue: unknown,
  cloudValue: unknown,
  deletedTombstones: Record<string, string> = {},
): Record<string, unknown> {
  return mergeWorkspaceData(localValue, cloudValue, deletedTombstones);
}

export function mergeWorkspaceData(
  localValue: unknown,
  cloudValue: unknown,
  deletedTombstones: Record<string, string> = {}
): Record<string, unknown> {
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
      if (!id || deletedTombstones[id]) continue;
      byId.set(id, row);
    }
    for (const row of localRows) {
      const id = row && typeof row === 'object' && 'id' in row ? String((row as { id: unknown }).id) : '';
      if (!id || deletedTombstones[id]) continue;
      const existing = byId.get(id);
      if (!existing || preferWorkspaceRecord(row, existing) === row) byId.set(id, row);
    }
    merged[section] = [...byId.values()];
  }
  return merged;
}

export function mergePrayerProgress(localValue: unknown, cloudValue: unknown): { checklists: Record<string, string[]>; tasbih: Record<string, number>; checklistUpdatedAt: Record<string, string>; tasbihUpdatedAt: Record<string, string> } {
  const asObject = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const local = asObject(localValue);
  const cloud = asObject(cloudValue);
  const localChecks = asObject(local.checklists);
  const cloudChecks = asObject(cloud.checklists);
  const localCheckTimes = asObject(local.checklistUpdatedAt);
  const cloudCheckTimes = asObject(cloud.checklistUpdatedAt);
  const localTasbih = asObject(local.tasbih);
  const cloudTasbih = asObject(cloud.tasbih);
  const localTasbihTimes = asObject(local.tasbihUpdatedAt);
  const cloudTasbihTimes = asObject(cloud.tasbihUpdatedAt);
  const checklists: Record<string, string[]> = {};
  const tasbih: Record<string, number> = {};
  const checklistUpdatedAt: Record<string, string> = {};
  const tasbihUpdatedAt: Record<string, string> = {};
  for (const day of new Set([...Object.keys(localChecks), ...Object.keys(cloudChecks)])) {
    const leftAt = typeof localCheckTimes[day] === 'string' ? Date.parse(localCheckTimes[day] as string) : NaN;
    const rightAt = typeof cloudCheckTimes[day] === 'string' ? Date.parse(cloudCheckTimes[day] as string) : NaN;
    if (Number.isFinite(leftAt) && (!Number.isFinite(rightAt) || leftAt >= rightAt)) {
      checklists[day] = Array.isArray(localChecks[day]) ? (localChecks[day] as unknown[]).filter((item): item is string => typeof item === 'string') : [];
      checklistUpdatedAt[day] = localCheckTimes[day] as string;
    } else if (Number.isFinite(rightAt)) {
      checklists[day] = Array.isArray(cloudChecks[day]) ? (cloudChecks[day] as unknown[]).filter((item): item is string => typeof item === 'string') : [];
      checklistUpdatedAt[day] = cloudCheckTimes[day] as string;
    } else {
      const values = [...(Array.isArray(localChecks[day]) ? localChecks[day] as unknown[] : []), ...(Array.isArray(cloudChecks[day]) ? cloudChecks[day] as unknown[] : [])];
      checklists[day] = [...new Set(values.filter((item): item is string => typeof item === 'string'))];
    }
  }
  for (const day of new Set([...Object.keys(localTasbih), ...Object.keys(cloudTasbih)])) {
    const leftAt = typeof localTasbihTimes[day] === 'string' ? Date.parse(localTasbihTimes[day] as string) : NaN;
    const rightAt = typeof cloudTasbihTimes[day] === 'string' ? Date.parse(cloudTasbihTimes[day] as string) : NaN;
    const left = Number(localTasbih[day] ?? 0);
    const right = Number(cloudTasbih[day] ?? 0);
    if (Number.isFinite(leftAt) && (!Number.isFinite(rightAt) || leftAt >= rightAt)) {
      tasbih[day] = Number.isFinite(left) && left >= 0 ? Math.floor(left) : 0;
      tasbihUpdatedAt[day] = localTasbihTimes[day] as string;
    } else if (Number.isFinite(rightAt)) {
      tasbih[day] = Number.isFinite(right) && right >= 0 ? Math.floor(right) : 0;
      tasbihUpdatedAt[day] = cloudTasbihTimes[day] as string;
    } else {
      tasbih[day] = Math.max(Number.isFinite(left) && left >= 0 ? Math.floor(left) : 0, Number.isFinite(right) && right >= 0 ? Math.floor(right) : 0);
    }
  }
  return { checklists, tasbih, checklistUpdatedAt, tasbihUpdatedAt };
}

export function mergeCreditCardStores(
  localValue: unknown,
  cloudValue: unknown,
  deletedTombstones: Record<string, string> = {}
): { cards: unknown[]; moves: unknown[] } {
  const local = localValue && typeof localValue === 'object' && !Array.isArray(localValue)
    ? localValue as { cards?: unknown[]; moves?: unknown[] } : {};
  const cloud = cloudValue && typeof cloudValue === 'object' && !Array.isArray(cloudValue)
    ? cloudValue as { cards?: unknown[]; moves?: unknown[] } : {};

  const mergeList = (cloudList: unknown[] = [], localList: unknown[] = []) => {
    const byId = new Map<string, unknown>();
    const add = (item: unknown, preferLocalOnLegacy: boolean) => {
      const row = item && typeof item === 'object' ? item as Record<string, unknown> : null;
      const id = row && row.id !== undefined ? String(row.id) : '';
      if (!id || deletedTombstones[id]) return;
      const existing = byId.get(id) as Record<string, unknown> | undefined;
      if (!existing) { byId.set(id, item); return; }
      const incomingAt = typeof row?.updatedAt === 'string' ? Date.parse(row.updatedAt) : NaN;
      const existingAt = typeof existing.updatedAt === 'string' ? Date.parse(existing.updatedAt) : NaN;
      if (Number.isFinite(incomingAt) && !Number.isFinite(existingAt)) {
        byId.set(id, item);
      } else if (!Number.isFinite(incomingAt) && Number.isFinite(existingAt)) {
        return;
      } else if (!Number.isFinite(incomingAt) && !Number.isFinite(existingAt)) {
        if (preferLocalOnLegacy) byId.set(id, item);
      } else if (incomingAt >= existingAt) {
        byId.set(id, item);
      }
    };
    for (const item of cloudList) add(item, false);
    for (const item of localList) add(item, true);
    return [...byId.values()];
  };

  return {
    cards: mergeList(Array.isArray(cloud.cards) ? cloud.cards : [], Array.isArray(local.cards) ? local.cards : []),
    moves: mergeList(Array.isArray(cloud.moves) ? cloud.moves : [], Array.isArray(local.moves) ? local.moves : []),
  };
}

function parseIsoMs(value: unknown): number {
  return typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
}

function mergeTimestampedRecordMap(
  localMap: Record<string, unknown>,
  cloudMap: Record<string, unknown>,
  preferCloudOnTie: boolean,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(cloudMap), ...Object.keys(localMap)])) {
    const hasLocal = Object.prototype.hasOwnProperty.call(localMap, key);
    const hasCloud = Object.prototype.hasOwnProperty.call(cloudMap, key);
    if (hasCloud && !hasLocal) {
      result[key] = cloudMap[key];
      continue;
    }
    if (hasLocal && !hasCloud) {
      result[key] = localMap[key];
      continue;
    }
    const localEntry = localMap[key];
    const cloudEntry = cloudMap[key];
    const localTs = localEntry && typeof localEntry === 'object' && !Array.isArray(localEntry)
      ? parseIsoMs((localEntry as Record<string, unknown>).updatedAt)
      : NaN;
    const cloudTs = cloudEntry && typeof cloudEntry === 'object' && !Array.isArray(cloudEntry)
      ? parseIsoMs((cloudEntry as Record<string, unknown>).updatedAt)
      : NaN;
    if (Number.isFinite(localTs) && Number.isFinite(cloudTs)) {
      if (localTs > cloudTs) result[key] = localEntry;
      else if (cloudTs > localTs) result[key] = cloudEntry;
      else result[key] = preferCloudOnTie ? cloudEntry : localEntry;
    } else if (Number.isFinite(cloudTs)) {
      result[key] = cloudEntry;
    } else if (Number.isFinite(localTs)) {
      result[key] = localEntry;
    } else {
      result[key] = preferCloudOnTie ? cloudEntry : localEntry;
    }
  }
  return result;
}

function mergeTimestampedStringMap(
  localValues: Record<string, unknown>,
  cloudValues: Record<string, unknown>,
  localTimes: Record<string, unknown>,
  cloudTimes: Record<string, unknown>,
  preferCloudOnTie: boolean,
): { values: Record<string, string>; updatedAt: Record<string, string> } {
  const values: Record<string, string> = {};
  const updatedAt: Record<string, string> = {};
  for (const key of new Set([...Object.keys(cloudValues), ...Object.keys(localValues)])) {
    const rawLocal = localValues[key];
    const rawCloud = cloudValues[key];
    const hasLocal = typeof rawLocal === 'string' && rawLocal.trim().length > 0;
    const hasCloud = typeof rawCloud === 'string' && rawCloud.trim().length > 0;
    if (hasCloud && !hasLocal) {
      values[key] = rawCloud;
      if (typeof cloudTimes[key] === 'string') updatedAt[key] = cloudTimes[key] as string;
      continue;
    }
    if (hasLocal && !hasCloud) {
      values[key] = rawLocal;
      if (typeof localTimes[key] === 'string') updatedAt[key] = localTimes[key] as string;
      continue;
    }
    if (!hasLocal || !hasCloud) continue;
    const localTs = parseIsoMs(localTimes[key]);
    const cloudTs = parseIsoMs(cloudTimes[key]);
    let pickCloud: boolean;
    if (Number.isFinite(localTs) && Number.isFinite(cloudTs)) {
      pickCloud = cloudTs > localTs || (cloudTs === localTs && preferCloudOnTie);
    } else if (Number.isFinite(cloudTs)) {
      pickCloud = true;
    } else if (Number.isFinite(localTs)) {
      pickCloud = false;
    } else {
      pickCloud = preferCloudOnTie;
    }
    values[key] = pickCloud ? rawCloud : rawLocal;
    const chosenTs = pickCloud ? cloudTimes[key] : localTimes[key];
    if (typeof chosenTs === 'string') updatedAt[key] = chosenTs;
  }
  return { values, updatedAt };
}

export interface TrackerStoreMergeOptions {
  preferCloudOnTie?: boolean;
}

export function mergeEgyptTransferStore(
  localValue: unknown,
  cloudValue: unknown,
  deletedTombstones: Record<string, string> = {},
  options: TrackerStoreMergeOptions = {},
): Record<string, unknown> {
  const preferCloudOnTie = Boolean(options.preferCloudOnTie);
  const asObj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const local = asObj(localValue);
  const cloud = asObj(cloudValue);

  const byId = new Map<string, unknown>();
  const mergeItems = (list: unknown[], allowOverrideOnTie: boolean) => {
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const row = item as Record<string, unknown>;
      const id = row.id !== undefined ? String(row.id) : '';
      if (!id || deletedTombstones[id]) continue;
      const existing = byId.get(id);
      if (!existing) {
        byId.set(id, item);
        continue;
      }
      const itemTs = parseIsoMs(row.updatedAt);
      const existingTs = parseIsoMs((existing as Record<string, unknown>).updatedAt);
      if (Number.isFinite(itemTs) && Number.isFinite(existingTs)) {
        if (itemTs > existingTs || (itemTs === existingTs && allowOverrideOnTie)) {
          byId.set(id, item);
        }
      } else if (Number.isFinite(itemTs)) {
        byId.set(id, item);
      } else if (!Number.isFinite(existingTs) && allowOverrideOnTie) {
        byId.set(id, item);
      }
    }
  };
  mergeItems(Array.isArray(cloud.items) ? (cloud.items as unknown[]) : [], false);
  mergeItems(Array.isArray(local.items) ? (local.items as unknown[]) : [], !preferCloudOnTie);

  const customCats = new Map<string, unknown>();
  const catOrder = preferCloudOnTie
    ? [
        ...(Array.isArray(local.customCategories) ? (local.customCategories as unknown[]) : []),
        ...(Array.isArray(cloud.customCategories) ? (cloud.customCategories as unknown[]) : []),
      ]
    : [
        ...(Array.isArray(cloud.customCategories) ? (cloud.customCategories as unknown[]) : []),
        ...(Array.isArray(local.customCategories) ? (local.customCategories as unknown[]) : []),
      ];
  for (const cat of catOrder) {
    if (!cat || typeof cat !== 'object' || Array.isArray(cat)) continue;
    const id = String((cat as Record<string, unknown>).id ?? '');
    if (id && !deletedTombstones[id]) customCats.set(id, cat);
  }

  const base = preferCloudOnTie ? { ...local, ...cloud } : { ...cloud, ...local };
  const months = mergeTimestampedRecordMap(asObj(local.months), asObj(cloud.months), preferCloudOnTie);

  return {
    ...base,
    months,
    items: [...byId.values()],
    ...(customCats.size > 0 ? { customCategories: [...customCats.values()] } : {}),
  };
}

export function mergeHouseholdExpensesStore(
  localValue: unknown,
  cloudValue: unknown,
  deletedTombstones: Record<string, string> = {},
  options: TrackerStoreMergeOptions = {},
): Record<string, unknown> {
  const preferCloudOnTie = Boolean(options.preferCloudOnTie);
  const asObj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const local = asObj(localValue);
  const cloud = asObj(cloudValue);

  const byId = new Map<string, unknown>();
  const mergeItems = (list: unknown[], allowOverrideOnTie: boolean) => {
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const row = item as Record<string, unknown>;
      const id = row.id !== undefined ? String(row.id) : '';
      if (!id || deletedTombstones[id]) continue;
      const existing = byId.get(id);
      if (!existing) {
        byId.set(id, item);
        continue;
      }
      const itemTs = parseIsoMs(row.updatedAt);
      const existingTs = parseIsoMs((existing as Record<string, unknown>).updatedAt);
      if (Number.isFinite(itemTs) && Number.isFinite(existingTs)) {
        if (itemTs > existingTs || (itemTs === existingTs && allowOverrideOnTie)) {
          byId.set(id, item);
        }
      } else if (Number.isFinite(itemTs)) {
        byId.set(id, item);
      } else if (!Number.isFinite(existingTs) && allowOverrideOnTie) {
        byId.set(id, item);
      }
    }
  };
  mergeItems(Array.isArray(cloud.items) ? (cloud.items as unknown[]) : [], false);
  mergeItems(Array.isArray(local.items) ? (local.items as unknown[]) : [], !preferCloudOnTie);

  const customCats = new Map<string, unknown>();
  const catOrder = preferCloudOnTie
    ? [
        ...(Array.isArray(local.customCategories) ? (local.customCategories as unknown[]) : []),
        ...(Array.isArray(cloud.customCategories) ? (cloud.customCategories as unknown[]) : []),
      ]
    : [
        ...(Array.isArray(cloud.customCategories) ? (cloud.customCategories as unknown[]) : []),
        ...(Array.isArray(local.customCategories) ? (local.customCategories as unknown[]) : []),
      ];
  for (const cat of catOrder) {
    if (!cat || typeof cat !== 'object' || Array.isArray(cat)) continue;
    const id = String((cat as Record<string, unknown>).id ?? '');
    if (id && !deletedTombstones[id]) customCats.set(id, cat);
  }

  const base = preferCloudOnTie ? { ...local, ...cloud } : { ...cloud, ...local };
  const months = mergeTimestampedRecordMap(asObj(local.months), asObj(cloud.months), preferCloudOnTie);
  const mergedGroupHeaders = mergeTimestampedStringMap(
    asObj(local.groupHeaders),
    asObj(cloud.groupHeaders),
    asObj(local.groupHeadersUpdatedAt),
    asObj(cloud.groupHeadersUpdatedAt),
    preferCloudOnTie,
  );

  return {
    ...base,
    months,
    items: [...byId.values()],
    ...(Object.keys(mergedGroupHeaders.values).length > 0 ? { groupHeaders: mergedGroupHeaders.values } : {}),
    ...(Object.keys(mergedGroupHeaders.updatedAt).length > 0 ? { groupHeadersUpdatedAt: mergedGroupHeaders.updatedAt } : {}),
    ...(customCats.size > 0 ? { customCategories: [...customCats.values()] } : {}),
  };
}

/**
 * Resolve an incoming realtime snapshot without losing edits from another device.
 * Even after a successful local upload, retain local entity rows for timestamp-based
 * conflict resolution: two devices can upload snapshots before receiving each
 * other's realtime event. Cloud remains authoritative for ordinary preferences
 * and for un-timestamped / tied tracker keys when the local device is idle.
 */
export function resolveRealtimeData(
  local: Record<string, unknown>,
  cloud: Record<string, unknown>,
  hasPendingLocalChanges: boolean
): Record<string, unknown> {
  const tombstones = mergeTombstones(local[DELETED_IDS_KEY], cloud[DELETED_IDS_KEY]);
  const localSource = hasPendingLocalChanges ? local : {
    [DELETED_IDS_KEY]: local[DELETED_IDS_KEY],
    'aamaly-audit-log-v1': local['aamaly-audit-log-v1'],
    'aamaly-prayer-data-v1': local['aamaly-prayer-data-v1'],
    'aamaly-undo-history-v1': local['aamaly-undo-history-v1'],
    'aamaly-control-center-history-v1': local['aamaly-control-center-history-v1'],
    'aamaly-credit-cards-v1': local['aamaly-credit-cards-v1'],
  };
  const resolved = mergeLocalAndCloudData(localSource, cloud);
  if (!hasPendingLocalChanges && ('aamaly-workspace-v1' in local || 'aamaly-workspace-v1' in cloud)) {
    resolved['aamaly-workspace-v1'] = mergeConcurrentWorkspaceEdits(
      local['aamaly-workspace-v1'], cloud['aamaly-workspace-v1'], tombstones,
    );
  }
  if (!hasPendingLocalChanges && ('aamaly-egypt-transfer-v1' in local || 'aamaly-egypt-transfer-v1' in cloud)) {
    resolved['aamaly-egypt-transfer-v1'] = mergeEgyptTransferStore(
      local['aamaly-egypt-transfer-v1'],
      cloud['aamaly-egypt-transfer-v1'],
      tombstones,
      { preferCloudOnTie: true },
    );
  }
  if (!hasPendingLocalChanges && ('aamaly-household-expenses-v1' in local || 'aamaly-household-expenses-v1' in cloud)) {
    resolved['aamaly-household-expenses-v1'] = mergeHouseholdExpensesStore(
      local['aamaly-household-expenses-v1'],
      cloud['aamaly-household-expenses-v1'],
      tombstones,
      { preferCloudOnTie: true },
    );
  }
  return resolved;
}

export function mergeStringLists(localValue: unknown, cloudValue: unknown): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  const cloudValues = Array.isArray(cloudValue) ? cloudValue : [];
  const localValues = Array.isArray(localValue) ? localValue : [];
  for (const value of [...cloudValues, ...localValues]) {
    if (typeof value !== 'string' || !value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function mergeChatMessages(localValue: unknown, cloudValue: unknown): Array<Record<string, unknown>> {
  const messages = new Map<string, Record<string, unknown>>();
  const collect = (value: unknown) => {
    const values = Array.isArray(value) ? value : [];
    values.forEach((raw, index) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const message = raw as Record<string, unknown>;
      const role = message.role;
      const content = typeof message.content === 'string' ? message.content : '';
      if ((role !== 'user' && role !== 'assistant') || !content) return;
      const createdAt = typeof message.createdAt === 'string' && Number.isFinite(Date.parse(message.createdAt))
        ? message.createdAt
        : undefined;
      const id = typeof message.id === 'string' && message.id
        ? message.id
        : `legacy:${String(role)}:${index}:${content}`;
      const normalized = { ...message, id, role, content, ...(createdAt ? { createdAt } : {}) };
      const current = messages.get(id);
      if (!current) {
        messages.set(id, normalized);
        return;
      }
      const currentTime = typeof current.createdAt === 'string' ? Date.parse(current.createdAt) : NaN;
      const nextTime = createdAt ? Date.parse(createdAt) : NaN;
      if (!Number.isFinite(currentTime) || (Number.isFinite(nextTime) && nextTime >= currentTime)) {
        messages.set(id, normalized);
      }
    });
  };
  collect(cloudValue);
  collect(localValue);
  return [...messages.values()].sort((a, b) => {
    const aTime = typeof a.createdAt === 'string' ? Date.parse(a.createdAt) : NaN;
    const bTime = typeof b.createdAt === 'string' ? Date.parse(b.createdAt) : NaN;
    if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) return aTime - bTime;
    if (Number.isFinite(aTime) !== Number.isFinite(bTime)) return Number.isFinite(aTime) ? 1 : -1;
    return 0;
  });
}

function mergeLatestExchangeRate(localValue: unknown, cloudValue: unknown): unknown {
  const local = localValue && typeof localValue === 'object' && !Array.isArray(localValue)
    ? localValue as Record<string, unknown>
    : null;
  const cloud = cloudValue && typeof cloudValue === 'object' && !Array.isArray(cloudValue)
    ? cloudValue as Record<string, unknown>
    : null;
  const localValid = Boolean(local && typeof local.rate === 'number' && Number.isFinite(local.rate) && local.rate > 0);
  const cloudValid = Boolean(cloud && typeof cloud.rate === 'number' && Number.isFinite(cloud.rate) && cloud.rate > 0);
  if (localValid && !cloudValid) return localValue;
  if (cloudValid && !localValid) return cloudValue;
  if (!localValid && !cloudValid) return null;
  const localTime = typeof local?.updatedAt === 'string' ? Date.parse(local.updatedAt) : NaN;
  const cloudTime = typeof cloud?.updatedAt === 'string' ? Date.parse(cloud.updatedAt) : NaN;
  if (Number.isFinite(localTime) && Number.isFinite(cloudTime)) return localTime >= cloudTime ? localValue : cloudValue;
  if (Number.isFinite(localTime)) return localValue;
  if (Number.isFinite(cloudTime)) return cloudValue;
  return localValue;
}

export function mergeLocalAndCloudData(
  local: Record<string, unknown>,
  cloud: Record<string, unknown>
): Record<string, unknown> {
  const tombstones = mergeTombstones(local[DELETED_IDS_KEY], cloud[DELETED_IDS_KEY]);
  const merged: Record<string, unknown> = { ...cloud, ...local };
  if (Object.keys(tombstones).length > 0) {
    merged[DELETED_IDS_KEY] = tombstones;
  }
  if ('aamaly-workspace-v1' in local || 'aamaly-workspace-v1' in cloud) {
    merged['aamaly-workspace-v1'] = mergeWorkspaceData(local['aamaly-workspace-v1'], cloud['aamaly-workspace-v1'], tombstones);
  }
  if ('aamaly-control-center-v1' in local || 'aamaly-control-center-v1' in cloud) {
    merged['aamaly-control-center-v1'] = mergeControlCenterData(local['aamaly-control-center-v1'], cloud['aamaly-control-center-v1']);
  }
  if ('aamaly-control-center-history-v1' in local || 'aamaly-control-center-history-v1' in cloud) {
    merged['aamaly-control-center-history-v1'] = mergeControlCenterHistory(local['aamaly-control-center-history-v1'], cloud['aamaly-control-center-history-v1']);
  }
  if ('aamaly-audit-log-v1' in local || 'aamaly-audit-log-v1' in cloud) {
    merged['aamaly-audit-log-v1'] = mergeAuditLogs(local['aamaly-audit-log-v1'], cloud['aamaly-audit-log-v1']);
  }
  if ('aamaly-prayer-data-v1' in local || 'aamaly-prayer-data-v1' in cloud) {
    merged['aamaly-prayer-data-v1'] = mergePrayerProgress(local['aamaly-prayer-data-v1'], cloud['aamaly-prayer-data-v1']);
  }
  if (PRAYER_SUITE_KEY in local || PRAYER_SUITE_KEY in cloud) {
    merged[PRAYER_SUITE_KEY] = mergePrayerSuiteData(local[PRAYER_SUITE_KEY], cloud[PRAYER_SUITE_KEY]);
  }
  if ('aamaly-undo-history-v1' in local || 'aamaly-undo-history-v1' in cloud) {
    merged['aamaly-undo-history-v1'] = mergeUndoHistory(local['aamaly-undo-history-v1'], cloud['aamaly-undo-history-v1']);
  }

  if ('aamaly-credit-cards-v1' in local || 'aamaly-credit-cards-v1' in cloud) {
    merged['aamaly-credit-cards-v1'] = mergeCreditCardStores(local['aamaly-credit-cards-v1'], cloud['aamaly-credit-cards-v1'], tombstones);
  }
  if ('aamaly-egypt-transfer-v1' in local || 'aamaly-egypt-transfer-v1' in cloud) {
    merged['aamaly-egypt-transfer-v1'] = mergeEgyptTransferStore(local['aamaly-egypt-transfer-v1'], cloud['aamaly-egypt-transfer-v1'], tombstones);
  }
  if ('aamaly-household-expenses-v1' in local || 'aamaly-household-expenses-v1' in cloud) {
    merged['aamaly-household-expenses-v1'] = mergeHouseholdExpensesStore(local['aamaly-household-expenses-v1'], cloud['aamaly-household-expenses-v1'], tombstones);
  }
  if ('aamaly-chat-messages' in local || 'aamaly-chat-messages' in cloud) {
    merged['aamaly-chat-messages'] = mergeChatMessages(local['aamaly-chat-messages'], cloud['aamaly-chat-messages']);
  }
  if ('aamaly-read-alerts' in local || 'aamaly-read-alerts' in cloud) {
    merged['aamaly-read-alerts'] = mergeStringLists(local['aamaly-read-alerts'], cloud['aamaly-read-alerts']);
  }
  if ('aamaly-fx-egp-kwd-v1' in local || 'aamaly-fx-egp-kwd-v1' in cloud) {
    merged['aamaly-fx-egp-kwd-v1'] = mergeLatestExchangeRate(local['aamaly-fx-egp-kwd-v1'], cloud['aamaly-fx-egp-kwd-v1']);
  }
  if ('aamaly-employment-decision-profile-v1' in local || 'aamaly-employment-decision-profile-v1' in cloud) {
    const localProfile = local['aamaly-employment-decision-profile-v1'];
    const cloudProfile = cloud['aamaly-employment-decision-profile-v1'];
    if (localProfile && cloudProfile) {
      merged['aamaly-employment-decision-profile-v1'] = preferWorkspaceRecord(localProfile, cloudProfile);
    } else {
      merged['aamaly-employment-decision-profile-v1'] = localProfile ?? cloudProfile;
    }
  }
  return merged;
}

type CloudSnapshot = { data: Record<string, unknown>; updatedAt: string };

function toCloudSnapshot(row: { data?: unknown; updated_at?: string | null } | null): CloudSnapshot | null {
  if (!row || typeof row.updated_at !== 'string') return null;
  const data = row.data && typeof row.data === 'object' && !Array.isArray(row.data)
    ? row.data as Record<string, unknown>
    : {};
  return { data, updatedAt: row.updated_at };
}

async function readCloudSnapshot(userId: string): Promise<CloudSnapshot | null> {
  const { data, error } = await supabase
    .from('user_data')
    .select('data,updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return toCloudSnapshot(data);
}

async function compareAndSwapCloudSnapshot(
  userId: string,
  data: Record<string, unknown>,
  expectedUpdatedAt: string | null,
): Promise<{ accepted: boolean; snapshot: CloudSnapshot | null }> {
  const expectedTime = expectedUpdatedAt ? Date.parse(expectedUpdatedAt) : NaN;
  const nextUpdatedAt = new Date(Math.max(Date.now(), Number.isFinite(expectedTime) ? expectedTime + 1 : 0)).toISOString();

  if (expectedUpdatedAt) {
    const { data: updated, error } = await supabase
      .from('user_data')
      .update({ data, updated_at: nextUpdatedAt })
      .eq('user_id', userId)
      .eq('updated_at', expectedUpdatedAt)
      .select('data,updated_at')
      .maybeSingle();
    if (error) throw error;
    const snapshot = toCloudSnapshot(updated);
    if (snapshot) return { accepted: true, snapshot };
  } else {
    const { data: inserted, error } = await supabase
      .from('user_data')
      .insert({ user_id: userId, data, updated_at: nextUpdatedAt })
      .select('data,updated_at')
      .maybeSingle();
    if (error && error.code !== '23505') throw error;
    const snapshot = toCloudSnapshot(inserted);
    if (snapshot) return { accepted: true, snapshot };
  }

  return { accepted: false, snapshot: await readCloudSnapshot(userId) };
}

async function pushCloudSnapshotWithRetry(
  userId: string,
  initialData: Record<string, unknown>,
  initialUpdatedAt: string | null,
): Promise<CloudSnapshot> {
  let data = initialData;
  let expectedUpdatedAt = initialUpdatedAt;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = await compareAndSwapCloudSnapshot(userId, data, expectedUpdatedAt);
    if (result.accepted && result.snapshot) return result.snapshot;
    if (!result.snapshot) {
      expectedUpdatedAt = null;
      continue;
    }
    const merged = mergeLocalAndCloudData(data, result.snapshot.data);
    if (stableStringify(merged) === stableStringify(result.snapshot.data)) return result.snapshot;
    data = merged;
    expectedUpdatedAt = result.snapshot.updatedAt;
  }
  throw new Error('Cloud data kept changing during sync. Local changes were retained for retry.');
}

/** Replace a user's cloud snapshot only if it has not changed since it was read. */
export async function replaceCloudSnapshot(
  userId: string,
  data: Record<string, unknown>,
): Promise<CloudSnapshot> {
  const current = await readCloudSnapshot(userId);
  const result = await compareAndSwapCloudSnapshot(userId, data, current?.updatedAt ?? null);
  if (!result.accepted || !result.snapshot) {
    throw new Error('Cloud data changed during restore. Reload the latest data and try again.');
  }
  return result.snapshot;
}

export function CloudSyncProvider({ user, children }: { user: User; children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [offline, setOffline] = useState(false);
  const applyingCloudRef = useRef(false);
  const applyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const syncTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const lastPushedHashRef = useRef<string>('');
  const cloudUpdatedAtRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (applyTimerRef.current !== null) {
        window.clearTimeout(applyTimerRef.current);
        applyTimerRef.current = null;
      }
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;

    // Prevent cross-user localStorage contamination when switching accounts on the same device.
    try {
      const previousOwner = localStorage.getItem(OWNER_KEY);
      if (previousOwner && previousOwner !== user.id) {
        clearUserLocalStorage(true);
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
        .select('data,updated_at')
        .eq('user_id', user.id)
        .maybeSingle();

      const timeoutPromise = new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('Cloud sync timed out')), 8000);
      });

      const { data: row, error } = await Promise.race([fetchPromise, timeoutPromise]);
      if (error) throw error;

      const initialSnapshot = toCloudSnapshot(row);
      cloudUpdatedAtRef.current = initialSnapshot?.updatedAt ?? null;
      const localData = readLocalData();
      const cloudData = initialSnapshot?.data ?? {};
      const hasCloudData = Object.keys(cloudData).length > 0;
      const hasLocalDirtyEdits = localStorage.getItem(DIRTY_KEY) === '1';
      const resolvedData = hasCloudData && !hasLocalDirtyEdits
        ? cloudData
        : mergeLocalAndCloudData(localData, cloudData);

      let persistedSnapshot: CloudSnapshot = {
        data: resolvedData,
        updatedAt: initialSnapshot?.updatedAt ?? '',
      };
      if (!hasCloudData || hasLocalDirtyEdits || stableStringify(resolvedData) !== stableStringify(cloudData)) {
        persistedSnapshot = await pushCloudSnapshotWithRetry(user.id, resolvedData, cloudUpdatedAtRef.current);
        cloudUpdatedAtRef.current = persistedSnapshot.updatedAt;
      }

      const latestLocalData = readLocalData();
      const finalLocalData = mergeLocalAndCloudData(latestLocalData, persistedSnapshot.data);
      applyingCloudRef.current = true;
      restoreLocalData(finalLocalData);
      lastPushedHashRef.current = stableStringify(persistedSnapshot.data);
      window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
      window.setTimeout(() => { applyingCloudRef.current = false; }, 50);

      if (stableStringify(finalLocalData) === stableStringify(persistedSnapshot.data)) {
        try { localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
      } else {
        try { localStorage.setItem(DIRTY_KEY, '1'); } catch { /* ignore */ }
        syncQueuedRef.current = true;
      }

      if (active) { setOffline(false); setReady(true); }
    };

    initialise().catch(error => {
      console.error('Aamaly cloud initialisation failed, continuing in offline mode:', error);
      // Offline-first fallback: never permanently trap the user on an infinite loading spinner.
      if (active) { setOffline(true); setReady(true); }
    });

    return () => { active = false; };
  }, [user.id]);

  const flushSync = useCallback(() => {
    if (!ready || applyingCloudRef.current || localStorage.getItem('aamaly-local-clear-mode') === '1') return;
    if (syncInFlightRef.current) {
      syncQueuedRef.current = true;
      return;
    }

    const payload = readLocalData();
    const payloadHash = stableStringify(payload);
    if (payloadHash === lastPushedHashRef.current && localStorage.getItem(DIRTY_KEY) !== '1') return;

    syncInFlightRef.current = true;
    syncQueuedRef.current = false;
    try { localStorage.setItem(DIRTY_KEY, '1'); } catch { /* ignore */ }
    setSyncing(true);

    void (async () => {
      try {
        const saved = await pushCloudSnapshotWithRetry(user.id, payload, cloudUpdatedAtRef.current);
        const savedVersionTime = Date.parse(saved.updatedAt);
        const currentVersionTime = cloudUpdatedAtRef.current ? Date.parse(cloudUpdatedAtRef.current) : NaN;
        if (!Number.isFinite(currentVersionTime) || (Number.isFinite(savedVersionTime) && savedVersionTime >= currentVersionTime)) {
          cloudUpdatedAtRef.current = saved.updatedAt;
        }
        const latestLocal = readLocalData();
        const mergedLocal = mergeLocalAndCloudData(latestLocal, saved.data);
        const mergedHash = stableStringify(mergedLocal);
        const latestLocalHash = stableStringify(latestLocal);
        const savedHash = stableStringify(saved.data);

        if (mergedHash !== latestLocalHash) {
          applyingCloudRef.current = true;
          restoreLocalData(mergedLocal);
          window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
          if (applyTimerRef.current !== null) window.clearTimeout(applyTimerRef.current);
          applyTimerRef.current = window.setTimeout(() => {
            applyTimerRef.current = null;
            applyingCloudRef.current = false;
          }, 50);
        }

        lastPushedHashRef.current = savedHash;
        if (mountedRef.current) setOffline(false);
        if (mergedHash === savedHash) {
          try { localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
        } else {
          try { localStorage.setItem(DIRTY_KEY, '1'); } catch { /* ignore */ }
          syncQueuedRef.current = true;
        }
      } catch (error) {
        console.error('Aamaly cloud sync failed:', error);
        if (mountedRef.current) setOffline(true);
      } finally {
        syncInFlightRef.current = false;
        if (mountedRef.current) setSyncing(false);
        if (syncQueuedRef.current && mountedRef.current) {
          syncQueuedRef.current = false;
          if (syncTimerRef.current !== null) window.clearTimeout(syncTimerRef.current);
          syncTimerRef.current = window.setTimeout(() => {
            syncTimerRef.current = null;
            flushSync();
          }, SYNC_DEBOUNCE_MS);
        }
      }
    })();
  }, [ready, user.id]);

  const pullOnReconnect = useCallback(async () => {
    if (!ready || syncInFlightRef.current || localStorage.getItem('aamaly-local-clear-mode') === '1') return;
    try {
      const snapshot = await readCloudSnapshot(user.id);
      if (!mountedRef.current) return;
      if (snapshot) {
        cloudUpdatedAtRef.current = snapshot.updatedAt;
        const localData = readLocalData();
        const resolved = resolveRealtimeData(localData, snapshot.data, false);
        const resolvedHash = stableStringify(resolved);
        const localHash = stableStringify(localData);
        if (resolvedHash !== localHash) {
          applyingCloudRef.current = true;
          restoreLocalData(resolved);
          window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
          if (applyTimerRef.current !== null) window.clearTimeout(applyTimerRef.current);
          applyTimerRef.current = window.setTimeout(() => {
            applyTimerRef.current = null;
            applyingCloudRef.current = false;
          }, 50);
        }
        lastPushedHashRef.current = stableStringify(snapshot.data);
      }
      setOffline(false);
    } catch {
      if (mountedRef.current) setOffline(true);
    }
  }, [ready, user.id]);

  useEffect(() => {
    if (!ready || localStorage.getItem(DIRTY_KEY) !== '1') return;
    flushSync();
  }, [ready, flushSync]);

  const syncNow = useCallback(() => {
    if (!ready || applyingCloudRef.current || localStorage.getItem('aamaly-local-clear-mode') === '1') return;
    try { localStorage.setItem(DIRTY_KEY, '1'); } catch { /* ignore */ }
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      flushSync();
    }, SYNC_DEBOUNCE_MS);
  }, [ready, flushSync]);

  useEffect(() => {
    if (!ready) return;
    const handleWorkspaceUpdate = () => syncNow();
    const handleOnline = () => {
      if (localStorage.getItem(DIRTY_KEY) === '1') {
        flushSync();
      } else if (offline) {
        void pullOnReconnect();
      }
    };
    const handlePageHide = () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
        flushSync();
      }
    };
    window.addEventListener('aamaly-workspace-updated', handleWorkspaceUpdate);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      window.removeEventListener('aamaly-workspace-updated', handleWorkspaceUpdate);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [ready, offline, syncNow, flushSync, pullOnReconnect]);

  useEffect(() => {
    if (!ready) return;
    const channel = supabase.channel('aamaly-user-data-' + user.id)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'user_data',
        filter: 'user_id=eq.' + user.id,
      }, payload => {
        const incomingRow = payload.new as { data?: Record<string, unknown>; updated_at?: string } | null;
        const incoming = incomingRow?.data;
        if (localStorage.getItem('aamaly-local-clear-mode') === '1') return;
        if (!incoming || typeof incoming !== 'object') return;
        const incomingUpdatedAt = incomingRow?.updated_at;
        if (incomingUpdatedAt) {
          const currentTime = cloudUpdatedAtRef.current ? Date.parse(cloudUpdatedAtRef.current) : NaN;
          const incomingTime = Date.parse(incomingUpdatedAt);
          if (Number.isFinite(currentTime) && Number.isFinite(incomingTime) && incomingTime < currentTime) return;
          if (Number.isFinite(incomingTime)) cloudUpdatedAtRef.current = incomingUpdatedAt;
        }
        const incomingHash = stableStringify(incoming);
        const localData = readLocalData();
        const localHash = stableStringify(localData);
        if (incomingHash === localHash) {
          lastPushedHashRef.current = incomingHash;
          try { localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
          return;
        }

        const hasPendingLocalChanges = localStorage.getItem(DIRTY_KEY) === '1'
          || (lastPushedHashRef.current !== '' && localHash !== lastPushedHashRef.current);
        const resolvedData = resolveRealtimeData(localData, incoming, hasPendingLocalChanges);
        const resolvedHash = stableStringify(resolvedData);

        applyingCloudRef.current = true;
        restoreLocalData(resolvedData);
        window.dispatchEvent(new Event('aamaly-cloud-data-updated'));
        window.setTimeout(() => {
          applyingCloudRef.current = false;
          if (resolvedHash !== incomingHash) {
            // Preserve local-only edits and merged tombstones by pushing the resolved snapshot.
            try { localStorage.setItem(DIRTY_KEY, '1'); } catch { /* ignore */ }
            flushSync();
          } else {
            lastPushedHashRef.current = incomingHash;
            try { localStorage.removeItem(DIRTY_KEY); } catch { /* ignore */ }
          }
        }, 50);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [ready, user.id, flushSync]);

  const value = useMemo(() => ({ ready, syncing, offline, syncNow }), [ready, syncing, offline, syncNow]);
  if (!ready) return <div className="auth-loading" dir="rtl"><span className="auth-spinner"/><p>جارٍ تجهيز بيانات أعمالي بأمان…</p></div>;
  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}

export function useCloudSync() {
  return useContext(CloudContext);
}
