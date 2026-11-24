import { createClient, type AuthChangeEvent, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

type LocalRow = Record<string, unknown>;
type QueryResult<T = unknown> = { data: T; error: null };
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
    // Ignore storage quota or access errors.
  }
  return initial;
}

function writeStoredSession(session: Session | null): void {
  try {
    window.localStorage.setItem(LOCAL_AUTH_KEY, session ? JSON.stringify(session) : 'signed-out');
  } catch {
    // Ignore storage quota or access errors.
  }
}

function readTable(table: string): LocalRow[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_DB_PREFIX + table);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as LocalRow[]) : [];
  } catch {
    return [];
  }
}

function writeTable(table: string, rows: LocalRow[]): void {
  window.localStorage.setItem(LOCAL_DB_PREFIX + table, JSON.stringify(rows));
}

function createLocalQueryBuilder(table: string) {
  const filters: Array<{ col: string; val: unknown }> = [];
  let sortCol: string | null = null;
  let sortAsc = true;
  let maxRows: number | null = null;
  let singleMode: 'none' | 'maybeSingle' | 'single' = 'none';

  const executeSelect = (): QueryResult => {
    let rows = readTable(table).filter(row =>
      filters.every(({ col, val }) => row[col] === val),
    );
    if (sortCol) {
      const col = sortCol;
      rows = [...rows].sort((a, b) => {
        const av = String(a[col] ?? '');
        const bv = String(b[col] ?? '');
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (maxRows !== null) {
      rows = rows.slice(0, maxRows);
    }
    if (singleMode === 'maybeSingle' || singleMode === 'single') {
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  };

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
      singleMode = 'maybeSingle';
      return Promise.resolve(executeSelect());
    },
    single() {
      singleMode = 'single';
      return Promise.resolve(executeSelect());
    },
    upsert(values: LocalRow | LocalRow[], options?: { onConflict?: string }) {
      const incoming = Array.isArray(values) ? values : [values];
      const conflictCol = options?.onConflict || 'id';
      const rows = readTable(table);
      for (const item of incoming) {
        const key = item[conflictCol];
        const idx = key !== undefined ? rows.findIndex(r => r[conflictCol] === key) : -1;
        if (idx >= 0) {
          rows[idx] = { ...rows[idx], ...item };
        } else {
          rows.push({ id: item.id ?? crypto.randomUUID?.() ?? String(Date.now()), ...item });
        }
      }
      try {
        writeTable(table, rows);
        return Promise.resolve({ data: incoming, error: null });
      } catch (caught) {
        return Promise.resolve({ data: null, error: { message: caught instanceof Error ? caught.message : 'Local storage write failed.', code: 'LOCAL_STORAGE_WRITE_FAILED' } });
      }
    },
    insert(values: LocalRow | LocalRow[]) {
      const incoming = (Array.isArray(values) ? values : [values]).map(item => ({
        id: item.id ?? crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        created_at: item.created_at ?? new Date().toISOString(),
        ...item,
      }));
      const rows = readTable(table);
      rows.push(...incoming);
      try {
        writeTable(table, rows);
        return Promise.resolve({ data: incoming, error: null });
      } catch (caught) {
        return Promise.resolve({ data: null, error: { message: caught instanceof Error ? caught.message : 'Local storage write failed.', code: 'LOCAL_STORAGE_WRITE_FAILED' } });
      }
    },
    then<TResult1 = QueryResult, TResult2 = never>(
      onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) {
      return Promise.resolve(executeSelect()).then(onfulfilled, onrejected);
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

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : createLocalSupabaseClient();
