import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Supabase connection on fresh install', () => {
  it('falls back to public project defaults without build variables', () => {
    const source = readFileSync(new URL('./supabase.ts', import.meta.url), 'utf8');
    expect(source).toContain("DEFAULT_SUPABASE_URL = 'https://lmsgtfyondjafvuqzuvz.supabase.co'");
    expect(source).toContain('DEFAULT_SUPABASE_PUBLISHABLE_KEY');
    expect(source).toContain('|| DEFAULT_SUPABASE_URL');
    expect(source).toContain('|| DEFAULT_SUPABASE_PUBLISHABLE_KEY');
  });

  it('Codemagic builds embed and verify the connection', () => {
    const yaml = readFileSync(new URL('../../codemagic.yaml', import.meta.url), 'utf8');
    expect(yaml).toContain('VITE_SUPABASE_URL');
    expect(yaml).toContain('VITE_SUPABASE_PUBLISHABLE_KEY');
    expect(yaml).toContain('Verify Supabase connection is embedded');
  });
});
