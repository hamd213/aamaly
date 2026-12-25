import { describe, expect, it } from 'vitest';
import { isRecoveryLanding, parseAuthCallbackUrl, recoveryLinkError, recoveryRedirectUrl } from './auth-redirect';

describe('password recovery redirect', () => {
  it('native app resets inside Aamaly via deep link', () => {
    expect(recoveryRedirectUrl(true, 'capacitor://localhost')).toBe('aamaly://auth-callback');
  });
  it('web keeps the web fallback page', () => {
    expect(recoveryRedirectUrl(false, 'https://aamaly.vercel.app')).toBe('https://aamaly.vercel.app/?auth=recovery');
  });
  it('detects recovery landing and expired links', () => {
    expect(isRecoveryLanding('?auth=recovery', '')).toBe(true);
    expect(isRecoveryLanding('', '#type=recovery')).toBe(true);
    expect(recoveryLinkError('#error=access_denied&error_code=otp_expired')).toBe('otp_expired');
  });
  it('parses implicit recovery callback tokens', () => {
    expect(parseAuthCallbackUrl('aamaly://auth-callback#access_token=at&refresh_token=rt&type=recovery'))
      .toEqual({ code: null, accessToken: 'at', refreshToken: 'rt', type: 'recovery', error: null });
  });
  it('parses PKCE code and expired-link callbacks', () => {
    expect(parseAuthCallbackUrl('aamaly://auth-callback?code=abc')?.code).toBe('abc');
    expect(parseAuthCallbackUrl('aamaly://auth-callback#error=access_denied&error_code=otp_expired')?.error).toBe('otp_expired');
  });
  it('ignores unrelated URLs', () => {
    expect(parseAuthCallbackUrl('https://aamaly.vercel.app/?auth=recovery')).toBeNull();
    expect(parseAuthCallbackUrl('aamaly://other')).toBeNull();
    expect(parseAuthCallbackUrl('not a url')).toBeNull();
  });
});
