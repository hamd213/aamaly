// Password-recovery links requested from the native app must open Aamaly
// itself (aamaly://auth-callback) so the new password is set inside the app.
// Links requested from the web keep the web fallback page. Both URLs must be
// allow-listed in Supabase Auth -> URL Configuration, otherwise Supabase
// ignores them and falls back to the Site URL.
export const AAMALY_PUBLIC_APP_URL = 'https://aamaly.vercel.app';
export const AAMALY_AUTH_CALLBACK_URL = 'aamaly://auth-callback';

export function recoveryRedirectUrl(isNative: boolean, origin: string, publicAppUrl?: string): string {
  if (isNative) return AAMALY_AUTH_CALLBACK_URL;
  const base = (publicAppUrl || origin || AAMALY_PUBLIC_APP_URL).replace(/\/+$/, '');
  return `${base}/?auth=recovery`;
}

export function isRecoveryLanding(search: string, hash: string): boolean {
  return new URLSearchParams(search).get('auth') === 'recovery' || hash.includes('type=recovery');
}

export function recoveryLinkError(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('error_code') || params.get('error');
}

export interface AuthCallbackParams {
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  type: string | null;
  error: string | null;
}

// Supabase appends either ?code=... (PKCE) or
// #access_token=...&refresh_token=...&type=recovery (implicit) to the
// redirect URL, and #error=...&error_code=otp_expired for dead links.
export function parseAuthCallbackUrl(url: string): AuthCallbackParams | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'aamaly:' || parsed.hostname !== 'auth-callback') return null;
  const query = parsed.searchParams;
  const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const get = (key: string) => query.get(key) || hash.get(key);
  return {
    code: get('code'),
    accessToken: get('access_token'),
    refreshToken: get('refresh_token'),
    type: get('type'),
    error: get('error_code') || get('error'),
  };
}
