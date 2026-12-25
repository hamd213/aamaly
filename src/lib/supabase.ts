import { createClient, type AuthChangeEvent, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

// Public project defaults so a fresh install (e.g. an IPA built without
// VITE_* build variables) connects to Supabase immediately, without waiting
// for an OTA update. The publishable key is designed for client use; data
// protection is enforced by Row Level Security. Build variables still win.
const DEFAULT_SUPABASE_URL = 'https://lmsgtfyondjafvuqzuvz.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_5E3Ogf5aeJkBFP89rNAv6g_t6WNnZyJ';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || DEFAULT_SUPABASE_URL;
const supabaseKey = ((import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined) || DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

type LocalRow = Record<string, unknown>;
type LocalError = { message: string; code?: string };
type QueryResult<T = unknown> = { data: T; error: LocalError | null };
type AuthListener = (event: AuthChangeEvent, session: Session | null) => void;

const LOCAL_AUTH_KEY = 'aamaly-local-auth-session';
const LOCAL_DB_PREFIX = 'aamaly-local-db-';

function makeLocalSession(email = 'local@aamaly.app'): Session {
  const now = new Date().toISOString();
  const user: User = {
    id: 'local-user',
    aud: 'authenticated',
    role: 'authenticated',
    email,
    email_confirmed_at: now,
    phone: '',
    confirmed_at: now,
    last_sign_in_at: now,
    app_metadata: { provider: 'local', providers: ['local'] },
    user_metadata: { local_mode: true },
    identities: [],
    created_at: now,
    updated_at: now,
    is_anonymous: false,
  };
  return {
    access_token: 'local-preview-token',
    refresh_token: 'local-preview-refresh',
    expires_in: 3600 * 24 * 365,
    expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365,
    token_type: 'bearer',
    user,
  };
}

function readStoredSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_AUTH_KEY);
    if (raw === 'signed-out') return null;
    if (raw) {
      const parsed = JSON.parse(raw) as Session;
      if (parsed?.user?.id) return parsed;
    }
  } catch {
    // Fall back to default local session below.
  }
  const initial = makeLocalSession();
  try {
    window.localStorage.setItem(LOCAL_AUTH_KEY, JSON.stringify(initial));
  } catch {
    // Ignore storage quota or access errors for the preview session.
  }
  return initial;
}

function writeStoredSession(session: Session | null): void {
  try {
    window.localStorage.setItem(LOCAL_AUTH_KEY, session ? JSON.stringify(session) : 'signed-out');
  } catch {
    // Ignore storage quota or access errors for the preview session.
  }
}

function readTable(table: string): LocalRow[] {
  const raw = window.localStorage.getItem(LOCAL_DB_PREFIX + table);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error(`Local table "${table}" contains invalid stored data.`);
  }
  return parsed as LocalRow[];
}

function writeTable(table: string, rows: LocalRow[]): void {
  window.localStorage.setItem(LOCAL_DB_PREFIX + table, JSON.stringify(rows));
}

function localQueryError(caught: unknown): LocalError {
  return {
    message: caught instanceof Error ? caught.message : 'Local storage operation failed.',
    code: caught && typeof caught === 'object' && 'code' in caught ? String((caught as { code: unknown }).code) : 'LOCAL_STORAGE_OPERATION_FAILED',
  };
}

export function createLocalQueryBuilder(table: string) {
  const filters: Array<{ col: string; val: unknown }> = [];
  let sortCol: string | null = null;
  let sortAsc = true;
  let maxRows: number | null = null;
  let operation: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  let mutationValues: LocalRow[] = [];
  let conflictCol = 'id';

  const matches = (row: LocalRow) => filters.every(({ col, val }) => row[col] === val);
  const withError = (caught: unknown): QueryResult<null> => ({ data: null, error: localQueryError(caught) });

  const execute = (): QueryResult<unknown> => {
    try {
      const rows = readTable(table);

      if (operation === 'select') {
        let selected = rows.filter(matches);
        if (sortCol) {
          const col = sortCol;
          selected = [...selected].sort((a, b) => {
            const av = String(a[col] ?? '');
            const bv = String(b[col] ?? '');
            return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        if (maxRows !== null) selected = selected.slice(0, maxRows);
        return { data: selected, error: null };
      }

      if (operation === 'insert') {
        const incoming: LocalRow[] = mutationValues.map(item => ({
          id: item.id ?? crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          created_at: item.created_at ?? new Date().toISOString(),
          ...item,
        }));
        if (table === 'user_data' && incoming.some(item => rows.some(row => row.user_id === item.user_id))) {
          return { data: null, error: { message: 'Duplicate user data row.', code: '23505' } };
        }
        rows.push(...incoming);
        writeTable(table, rows);
        return { data: incoming, error: null };
      }

      if (operation === 'upsert') {
        const incoming = mutationValues.map(item => ({ ...item }));
        for (const item of incoming) {
          const key = item[conflictCol];
          const idx = key !== undefined ? rows.findIndex(row => row[conflictCol] === key) : -1;
          if (idx >= 0) rows[idx] = { ...rows[idx], ...item };
          else rows.push({
            id: item.id ?? crypto.randomUUID?.() ?? String(Date.now()),
            created_at: item.created_at ?? new Date().toISOString(),
            ...item,
          });
        }
        writeTable(table, rows);
        return { data: incoming, error: null };
      }

      if (operation === 'update') {
        const updated: LocalRow[] = [];
        for (let index = 0; index < rows.length; index += 1) {
          if (!matches(rows[index])) continue;
          rows[index] = { ...rows[index], ...mutationValues[0] };
          updated.push(rows[index]);
        }
        if (updated.length) writeTable(table, rows);
        return { data: updated, error: null };
      }

      const removed = rows.filter(matches);
      if (removed.length) writeTable(table, rows.filter(row => !matches(row)));
      return { data: removed, error: null };
    } catch (caught) {
      return withError(caught);
    }
  };

  const singleResult = (required: boolean) => Promise.resolve(execute()).then(result => {
    if (result.error) return result;
    const values = Array.isArray(result.data) ? result.data : result.data == null ? [] : [result.data];
    if (required && values.length !== 1) {
      return { data: null, error: { message: values.length ? 'Multiple rows returned.' : 'No rows found.', code: 'PGRST116' } };
    }
    return { data: values[0] ?? null, error: null };
  });

  const builder = {
    select(_columns?: string) {
      return builder;
    },
    eq(col: string, val: unknown) {
      filters.push({ col, val });
      return builder;
    },
    order(col: string, options?: { ascending?: boolean }) {
      sortCol = col;
      sortAsc = options?.ascending ?? true;
      return builder;
    },
    limit(count: number) {
      maxRows = count;
      return builder;
    },
    maybeSingle() {
      return singleResult(false);
    },
    single() {
      return singleResult(true);
    },
    upsert(values: LocalRow | LocalRow[], options?: { onConflict?: string }) {
      operation = 'upsert';
      mutationValues = Array.isArray(values) ? values : [values];
      conflictCol = options?.onConflict || 'id';
      return builder;
    },
    insert(values: LocalRow | LocalRow[]) {
      operation = 'insert';
      mutationValues = Array.isArray(values) ? values : [values];
      return builder;
    },
    update(values: LocalRow) {
      operation = 'update';
      mutationValues = [values];
      return builder;
    },
    delete() {
      operation = 'delete';
      return builder;
    },
    then<TResult1 = QueryResult, TResult2 = never>(
      onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return Promise.resolve(execute()).then(onfulfilled, onrejected);
    },
  };

  return builder;
}

function createLocalSupabaseClient(): SupabaseClient {
  console.info('[Aamaly] Running in local storage mode (VITE_SUPABASE_URL and Supabase public key are not set).');
  let currentSession: Session | null = readStoredSession();
  const listeners = new Set<AuthListener>();

  const notify = (event: AuthChangeEvent, session: Session | null) => {
    currentSession = session;
    writeStoredSession(session);
    listeners.forEach(listener => {
      try {
        listener(event, session);
      } catch {
        // Ignore subscriber errors.
      }
    });
  };

  const localClient = {
    auth: {
      async getSession() {
        return { data: { session: currentSession }, error: null };
      },
      async getUser() {
        return { data: { user: currentSession?.user ?? null }, error: null };
      },
      onAuthStateChange(callback: AuthListener) {
        listeners.add(callback);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listeners.delete(callback);
              },
            },
          },
        };
      },
      async signInWithPassword({ email }: { email: string; password: string }) {
        const session = makeLocalSession(email || 'local@aamaly.app');
        notify('SIGNED_IN', session);
        return { data: { session, user: session.user }, error: null };
      },
      async signUp({ email }: { email: string; password: string }) {
        const session = makeLocalSession(email || 'local@aamaly.app');
        notify('SIGNED_IN', session);
        return { data: { session, user: session.user }, error: null };
      },
      async resetPasswordForEmail(_email: string) {
        return { data: {}, error: null };
      },
      async updateUser(_attributes: { password?: string }) {
        return { data: { user: currentSession?.user ?? null }, error: null };
      },
      async signOut() {
        notify('SIGNED_OUT', null);
        return { error: null };
      },
    },
    from(table: string) {
      return createLocalQueryBuilder(table);
    },
    channel(_name: string) {
      const ch = {
        on() {
          return ch;
        },
        subscribe() {
          return ch;
        },
      };
      return ch;
    },
    async removeChannel() {
      return 'ok';
    },
  };

  return localClient as unknown as SupabaseClient;
}

export interface SupabaseFunctionErrorDetails {
  message: string;
  status?: number;
  isFetchOrNotFound: boolean;
}

/**
 * Safely extracts an error message and HTTP status from Supabase `functions.invoke` errors.
 * Note: `FunctionsHttpError.context` is a Fetch `Response` (with `.clone()`), whereas
 * `FunctionsFetchError.context` is an `Error`/`TypeError` (with NO `.clone()` method).
 */
export async function extractSupabaseFunctionError(
  fnError: unknown,
  fallbackMessage: string,
): Promise<SupabaseFunctionErrorDetails> {
  const errObj = fnError && typeof fnError === 'object' ? (fnError as Record<string, unknown>) : null;
  const errName = typeof errObj?.name === 'string' ? errObj.name : '';
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message.trim() : '';
  const context = errObj?.context as unknown;

  let status: number | undefined;
  let message = rawMessage || fallbackMessage;

  if (context && typeof context === 'object') {
    const ctxRecord = context as Record<string, unknown>;
    if (typeof ctxRecord.status === 'number' && Number.isFinite(ctxRecord.status)) {
      status = ctxRecord.status;
    }

    const canClone = typeof ctxRecord.clone === 'function';
    const canJson = typeof ctxRecord.json === 'function';
    const canText = typeof ctxRecord.text === 'function';

    if (canClone || canJson || canText) {
      let parsedMessage = '';
      try {
        const reader = canClone ? (ctxRecord.clone as () => Record<string, unknown>)() : ctxRecord;
        if (typeof reader.json === 'function') {
          const payload = (await (reader.json as () => Promise<unknown>)().catch(() => null)) as
            | { error?: unknown; message?: unknown }
            | null;
          if (typeof payload?.error === 'string' && payload.error.trim()) {
            parsedMessage = payload.error.trim();
          } else if (typeof payload?.message === 'string' && payload.message.trim()) {
            parsedMessage = payload.message.trim();
          }
        }
      } catch {
        // Ignore JSON parsing failure and try text fallback below.
      }

      if (!parsedMessage) {
        try {
          const reader = canClone ? (ctxRecord.clone as () => Record<string, unknown>)() : ctxRecord;
          if (typeof reader.text === 'function') {
            const text = (await (reader.text as () => Promise<string>)().catch(() => '')).trim();
            if (text && !text.startsWith('<')) {
              parsedMessage = text.slice(0, 300);
            }
          }
        } catch {
          // Ignore body read failure.
        }
      }

      if (parsedMessage) {
        message = parsedMessage;
      }
    }
  }

  const isFetchError =
    errName === 'FunctionsFetchError' ||
    context instanceof Error ||
    /failed to send a request to the edge function/i.test(rawMessage) ||
    /load failed|failed to fetch|networkerror/i.test(rawMessage);

  return {
    message,
    status,
    isFetchOrNotFound: isFetchError || status === 404,
  };
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : createLocalSupabaseClient();
