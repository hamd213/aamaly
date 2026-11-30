import { afterEach, describe, expect, it, vi } from 'vitest';

describe('local Supabase query builder', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('supports version-checked insert and update chains used by cloud sync', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
      },
    });
    vi.resetModules();

    const { createLocalQueryBuilder } = await import('./supabase');
    const initial = await createLocalQueryBuilder('user_data')
      .insert({ user_id: 'user-1', data: { revision: 1 }, updated_at: '2026-11-24T10:00:00.000Z' })
      .select('data,updated_at')
      .maybeSingle();

    expect(initial.error).toBeNull();
    expect(initial.data).toMatchObject({ user_id: 'user-1', data: { revision: 1 } });

    const updated = await createLocalQueryBuilder('user_data')
      .update({ data: { revision: 2 }, updated_at: '2026-11-24T10:00:01.000Z' })
      .eq('user_id', 'user-1')
      .eq('updated_at', '2026-11-24T10:00:00.000Z')
      .select('data,updated_at')
      .maybeSingle();

    expect(updated.error).toBeNull();
    expect(updated.data).toMatchObject({ data: { revision: 2 }, updated_at: '2026-11-24T10:00:01.000Z' });

    const staleWrite = await createLocalQueryBuilder('user_data')
      .update({ data: { revision: 3 } })
      .eq('user_id', 'user-1')
      .eq('updated_at', '2026-11-24T09:59:59.000Z')
      .select('data')
      .maybeSingle();

    expect(staleWrite.error).toBeNull();
    expect(staleWrite.data).toBeNull();

    const duplicate = await createLocalQueryBuilder('user_data')
      .insert({ user_id: 'user-1', data: { revision: 4 } })
      .select('data')
      .maybeSingle();

    expect(duplicate.data).toBeNull();
    expect(duplicate.error?.code).toBe('23505');
  });

  it('returns local storage write failures instead of reporting a successful save', async () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => null,
        setItem: () => { throw new Error('quota exceeded'); },
        removeItem: () => undefined,
      },
    });
    vi.resetModules();

    const { createLocalQueryBuilder } = await import('./supabase');
    const result = await createLocalQueryBuilder('user_backups')
      .insert({ user_id: 'user-1', data: { snapshot: true } })
      .select('id')
      .maybeSingle();

    expect(result.data).toBeNull();
    expect(result.error?.message).toBe('quota exceeded');
  });
});

describe('extractSupabaseFunctionError', () => {
  it('handles FunctionsFetchError where context is a TypeError without .clone()', async () => {
    const { extractSupabaseFunctionError } = await import('./supabase');
    const fetchErr = {
      name: 'FunctionsFetchError',
      message: 'Failed to send a request to the Edge Function',
      context: new TypeError('Load failed'),
    };

    const details = await extractSupabaseFunctionError(fetchErr, 'fallback');
    expect(details.isFetchOrNotFound).toBe(true);
    expect(details.status).toBeUndefined();
    expect(details.message).toBe('Failed to send a request to the Edge Function');
  });

  it('extracts JSON error messages from Response contexts and flags 404 responses', async () => {
    const { extractSupabaseFunctionError } = await import('./supabase');
    const httpErr503 = {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ error: 'مفتاح GEMINI_API_KEY غير مضبوط' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    };

    const details503 = await extractSupabaseFunctionError(httpErr503, 'fallback');
    expect(details503.status).toBe(503);
    expect(details503.isFetchOrNotFound).toBe(false);
    expect(details503.message).toBe('مفتاح GEMINI_API_KEY غير مضبوط');

    const httpErr404 = {
      name: 'FunctionsHttpError',
      message: 'Edge Function returned a non-2xx status code',
      context: new Response(JSON.stringify({ message: 'Function not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    };

    const details404 = await extractSupabaseFunctionError(httpErr404, 'fallback');
    expect(details404.status).toBe(404);
    expect(details404.isFetchOrNotFound).toBe(true);
    expect(details404.message).toBe('Function not found');
  });
});
