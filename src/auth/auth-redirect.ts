// Password-recovery links must land on Aamaly's own reset page, never on
// Supabase's default Site URL (localhost:3000). The exact URLs built here
// must also be allow-listed in Supabase Auth -> URL Configuration.
export const AAMALY_PUBLIC_APP_URL = 'https://aamaly.vercel.app';

export function recoveryRedirectUrl(isNative: boolean, origin: string, publicAppUrl?: string): string {
  const base = (isNative ? (publicAppUrl || AAMALY_PUBLIC_APP_URL) : origin).replace(/\/+$/, '');
  return `${base}/?auth=recovery`;
}

export function isRecoveryLanding(search: string, hash: string): boolean {
  return new URLSearchParams(search).get('auth') === 'recovery' || hash.includes('type=recovery');
}

export function recoveryLinkError(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('error_code') || params.get('error');
}
