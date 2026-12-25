import { describe, expect, it } from 'vitest';
import { isRecoveryLanding, recoveryLinkError, recoveryRedirectUrl } from './auth-redirect';

describe('password recovery redirect', () => {
  it('native app resets on the Aamaly page, not localhost', () => {
    expect(recoveryRedirectUrl(true, 'capacitor://localhost')).toBe('https://aamaly.vercel.app/?auth=recovery');
  });
  it('web resets on its own origin', () => {
    expect(recoveryRedirectUrl(false, 'https://aamaly.vercel.app')).toBe('https://aamaly.vercel.app/?auth=recovery');
  });
  it('detects recovery landing and expired links', () => {
    expect(isRecoveryLanding('?auth=recovery', '')).toBe(true);
    expect(isRecoveryLanding('', '#type=recovery')).toBe(true);
    expect(recoveryLinkError('#error=access_denied&error_code=otp_expired')).toBe('otp_expired');
  });
});
