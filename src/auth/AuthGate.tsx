import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { AccessControl, NativeBiometric } from '@capgo/capacitor-native-biometric';
import type { Session } from '@supabase/supabase-js';
import { clearUserLocalStorage, CloudSyncProvider } from '../lib/cloud-sync';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import './auth.css';
import aamalyMark from '../assets/aamaly-mark.svg';
import { Fingerprint, ShieldCheck } from 'lucide-react';
import { isRecoveryLanding, parseAuthCallbackUrl, recoveryLinkError, recoveryRedirectUrl } from './auth-redirect';

type Mode = 'signin' | 'signup' | 'forgot' | 'update';
type Language = 'ar' | 'en';

export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<Mode>(() => recoveryLinkError(window.location.hash) ? 'forgot' : isRecoveryLanding(window.location.search, window.location.hash) ? 'update' : 'signin');
  const [language, setLanguage] = useState<Language>('ar');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [enableBiometric, setEnableBiometric] = useState(false);
  const [hasSavedBiometric, setHasSavedBiometric] = useState(false);
  const [biometricChecked, setBiometricChecked] = useState(() => !Capacitor.isNativePlatform());
  const [appLocked, setAppLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [lockError, setLockError] = useState('');
  const biometricBusy = useRef(false);
  const backgroundAtRef = useRef<number | null>(null);
  const skipNextAppLockRef = useRef(false);
  const biometricGraceMs = 2 * 60 * 1000;
  const biometricVerifiedKey = session?.user.id ? `aamaly-biometric-verified:${session.user.id}` : '';
  const appLockedRef = useRef(false);
  const setLocked = (locked: boolean) => { appLockedRef.current = locked; setAppLocked(locked); };
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  const biometricServer = window.location.hostname || 'aamaly.app';
  const authRedirectUrl = recoveryRedirectUrl(
    Capacitor.isNativePlatform(),
    window.location.origin,
    import.meta.env.VITE_PUBLIC_APP_URL as string | undefined,
  );

  useEffect(() => {
    if (!isSupabaseConfigured && import.meta.env.PROD) {
      setSession(null);
      setChecking(false);
      return;
    }
    let active = true;
    if (recoveryLinkError(window.location.hash)) {
      setMode('forgot');
      setError('رابط الاستعادة منتهي أو تم استخدامه من قبل. اطلب رابطًا جديدًا من هنا، وافتحه مرة واحدة فقط.');
      window.history.replaceState(null, '', window.location.pathname);
    }
    const authCode = new URLSearchParams(window.location.search).get('code');
    if (authCode) {
      supabase.auth.exchangeCodeForSession?.(authCode) ?? Promise.resolve({ error: new Error('expired') }).then(({ error: exchangeError }) => {
        if (!active) return;
        if (exchangeError) { setMode('forgot'); setError('رابط الاستعادة منتهي أو تم استخدامه من قبل. اطلب رابطًا جديدًا من هنا.'); }
        else setMode('update');
      }).catch(() => { if (active) { setMode('forgot'); setError('رابط الاستعادة منتهي أو تم استخدامه من قبل. اطلب رابطًا جديدًا من هنا.'); } });
    }
    supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setChecking(false); }
    }).catch(() => { if (active) setChecking(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setMode('update');
        setError('');
        setNotice('');
      }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  // Deep link: aamaly://auth-callback opens the app from the recovery email
  // so the new password is set here, not on the web fallback page.
  const handledCallbackUrl = useRef('');
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const handleCallbackUrl = async (url: string) => {
      const params = parseAuthCallbackUrl(url);
      if (!params || handledCallbackUrl.current === url) return;
      handledCallbackUrl.current = url;
      if (params.error) {
        if (!active) return;
        setMode('forgot');
        setError('رابط الاستعادة منتهي أو تم استخدامه من قبل. اطلب رابطًا جديدًا من هنا، وافتحه مرة واحدة فقط.');
        return;
      }
      try {
        if (params.code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(params.code);
          if (exchangeError) throw exchangeError;
        } else if (params.accessToken && params.refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({
            access_token: params.accessToken,
            refresh_token: params.refreshToken,
          });
          if (sessionError) throw sessionError;
        } else {
          return;
        }
        if (!active) return;
        setError('');
        setNotice('');
        // Recovery (and any unknown type) goes straight to choosing a new
        // password inside the app; signup confirmation just signs in.
        if (params.type !== 'signup') setMode('update');
      } catch {
        if (!active) return;
        setMode('forgot');
        setError('رابط الاستعادة منتهي أو تم استخدامه من قبل. اطلب رابطًا جديدًا من هنا، وافتحه مرة واحدة فقط.');
      }
    };
    const listener = CapacitorApp.addListener('appUrlOpen', ({ url }) => { void handleCallbackUrl(url); });
    void CapacitorApp.getLaunchUrl().then((launch) => {
      if (launch?.url) void handleCallbackUrl(launch.url);
    }).catch(() => undefined);
    return () => { active = false; void listener.then((handle) => handle.remove()).catch(() => undefined); };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      setBiometricChecked(true);
      return;
    }
    let active = true;
    NativeBiometric.isCredentialsSaved({ server: biometricServer })
      .then(({ isSaved }) => {
        if (!active) return;
        setHasSavedBiometric(isSaved);
        if (isSaved) setLocked(true);
        setBiometricChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setHasSavedBiometric(false);
        setBiometricChecked(true);
      });
    return () => { active = false; };
  }, [biometricServer]);


  const unlockApp = async () => {
    if (biometricBusy.current) return;
    biometricBusy.current = true;
    setUnlocking(true);
    setLockError('');
    try {
      const { isSaved } = await NativeBiometric.isCredentialsSaved({ server: biometricServer });
      if (!isSaved) {
        setHasSavedBiometric(false);
        setLocked(false);
        return;
      }
      // Let the native prompt offer the device passcode fallback even when Face ID is unavailable.
      await NativeBiometric.verifyIdentity({
        reason: t('افتح أعمالي للوصول إلى بياناتك المالية','Unlock Aamaly to access your financial data'),
        title: t('تأمين أعمالي','Secure Aamaly'),
        subtitle: t('تحقق من هويتك باستخدام Face ID','Verify your identity with Face ID'),
        useFallback: true,
        fallbackTitle: t('استخدام رمز دخول الجهاز','Use Device Passcode'),
      });
      if (biometricVerifiedKey) {
        try { window.localStorage.setItem(biometricVerifiedKey, String(Date.now())); } catch { /* ignore unavailable storage */ }
      }
      setLocked(false);
      setLockError('');
    } catch {
      setLocked(true);
      setLockError(t('لم يتم التحقق من هويتك. حاول مرة أخرى لفتح أعمالي.','Identity verification was not completed. Try again to unlock Aamaly.'));
    } finally {
      biometricBusy.current = false;
      setUnlocking(false);
    }
  };

  useEffect(() => {
    // Face ID sign-in already verified the user; do not immediately ask again for the new session.
    if (skipNextAppLockRef.current) {
      skipNextAppLockRef.current = false;
      setLocked(false);
      return;
    }
    if (!Capacitor.isNativePlatform() || !session || mode === 'update' || !hasSavedBiometric) {
      if (!session) setLocked(false);
      return;
    }
    let lastVerifiedAt = 0;
    try { lastVerifiedAt = Number(window.localStorage.getItem(biometricVerifiedKey) || 0); } catch { lastVerifiedAt = 0; }
    const needsVerification = !lastVerifiedAt || Date.now() - lastVerifiedAt >= biometricGraceMs;
    if (needsVerification) {
      setLocked(true);
      void unlockApp();
    } else {
      setLocked(false);
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        backgroundAtRef.current = Date.now();
        return;
      }
      const backgroundAt = backgroundAtRef.current;
      backgroundAtRef.current = null;
      if (backgroundAt !== null && Date.now() - backgroundAt >= biometricGraceMs) {
        setLocked(true);
        void unlockApp();
      }
    };
    const handleFocus = () => {
      if (document.visibilityState !== 'visible' || backgroundAtRef.current === null) return;
      if (Date.now() - backgroundAtRef.current >= biometricGraceMs && !appLockedRef.current) {
        setLocked(true);
        void unlockApp();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [session?.user.id, hasSavedBiometric, mode, biometricVerifiedKey]);

  const biometricSignIn = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { isSaved } = await NativeBiometric.isCredentialsSaved({ server: biometricServer });
      if (!isSaved) throw new Error(t('لم يتم تفعيل الدخول الحيوي على هذا الجهاز بعد. سجّل الدخول بكلمة المرور أولاً.','Biometric sign-in has not been enabled on this device. Sign in with your password first.'));
      const credentials = await NativeBiometric.getSecureCredentials({ server: biometricServer, reason: t('تأكيد هويتك للدخول إلى أعمالي','Confirm your identity to sign in to Aamaly'), title: t('الدخول إلى أعمالي','Sign in to Aamaly'), subtitle: t('استخدم Face ID أو البصمة','Use Face ID or fingerprint') });
      // getSecureCredentials has already completed Face ID verification for this sign-in.
      skipNextAppLockRef.current = true;
      const { data: signInData, error: authError } = await supabase.auth.signInWithPassword({ email: credentials.username, password: credentials.password });
      if (authError) {
        skipNextAppLockRef.current = false;
        if ((authError as { code?: string }).code === 'invalid_credentials' || /invalid login credentials/i.test(authError.message)) {
          await NativeBiometric.deleteCredentials({ server: biometricServer }).catch(() => undefined);
          try { if (biometricVerifiedKey) localStorage.removeItem(biometricVerifiedKey); } catch { /* ignore unavailable storage */ }
          setHasSavedBiometric(false);
        }
        throw authError;
      }
      const signedInUserId = signInData.user?.id ?? signInData.session?.user.id;
      if (signedInUserId) {
        try { window.localStorage.setItem(`aamaly-biometric-verified:${signedInUserId}`, String(Date.now())); } catch { /* ignore unavailable storage */ }
      }
      setLocked(false);
      setLockError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('تعذر تسجيل الدخول بالبصمة. استخدم كلمة المرور.','Biometric sign-in failed. Please use your password.'));
    } finally { setBusy(false); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'signin') {
        const { data: signInData, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
        if (enableBiometric && Capacitor.isNativePlatform()) {
          try {
            const available = await NativeBiometric.isAvailable();
            if (!available.isAvailable) setNotice(t('تم تسجيل الدخول، لكن المصادقة الحيوية غير متاحة على هذا الجهاز.','Signed in, but biometrics are not available on this device.'));
            else {
              await NativeBiometric.setCredentials({ username: email.trim(), password, server: biometricServer, accessControl: AccessControl.BIOMETRY_ANY });
              const signedInUserId = signInData.user?.id ?? signInData.session?.user.id;
              if (signedInUserId) {
                try { window.localStorage.setItem(`aamaly-biometric-verified:${signedInUserId}`, String(Date.now())); } catch { /* ignore unavailable storage */ }
              }
              setHasSavedBiometric(true);
              setNotice(t('تم حفظ بيانات الدخول بأمان على هذا الجهاز.','Your sign-in credentials are now protected on this device.'));
            }
          } catch { setNotice(t('تم تسجيل الدخول، لكن تعذر إعداد Face ID. يمكنك المحاولة لاحقاً من هذا الجهاز.','Signed in, but Face ID could not be configured. You can try again later on this device.')); }
        }
      } else if (mode === 'signup') {
        if (password.length < 8) throw new Error(t('كلمة المرور يجب ألا تقل عن 8 أحرف.','Password must be at least 8 characters.'));
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: authRedirectUrl },
        });
        if (authError) throw authError;
        if (!data.session) setNotice(t('تم إنشاء الحساب. افتح رسالة التأكيد التي أرسلناها إلى بريدك الإلكتروني، ثم سجّل الدخول.','Account created. Open the confirmation email we sent, then sign in.'));
      } else if (mode === 'forgot') {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirectUrl });
        if (authError) throw authError;
        setNotice(t('أرسلنا رابط استعادة كلمة المرور إلى بريدك الإلكتروني.','A password recovery link has been sent to your email.'));
      } else {
        if (password.length < 8) throw new Error(t('كلمة المرور يجب ألا تقل عن 8 أحرف.','Password must be at least 8 characters.'));
        if (password !== confirmPassword) throw new Error(t('كلمتا المرور غير متطابقتين.','Passwords do not match.'));
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        const localDataPreserved = !clearUserLocalStorage();
        if (biometricVerifiedKey) {
          try { localStorage.removeItem(biometricVerifiedKey); } catch { /* ignore unavailable storage */ }
        }
        if (Capacitor.isNativePlatform()) await NativeBiometric.deleteCredentials({ server: biometricServer }).catch(() => undefined);
        setHasSavedBiometric(false);
        await supabase.auth.signOut();
        setMode('signin'); setPassword(''); setConfirmPassword('');
        setNotice(localDataPreserved
          ? t('تم تحديث كلمة المرور. توجد تغييرات غير متزامنة محفوظة على هذا الجهاز؛ سجّل الدخول بالحساب نفسه عند توفر الإنترنت لمزامنتها.','Password updated. Unsynced changes were kept on this device; sign in with the same account when online to sync them.')
          : t('تم تحديث كلمة المرور. سجّل الدخول بكلمتك الجديدة.','Password updated. Sign in with your new password.'));
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('حدث خطأ. حاول مرة أخرى.','Something went wrong. Please try again.'));
    } finally { setBusy(false); }
  };

  useEffect(() => {
    const handleSignOut = () => {
      const localDataPreserved = !clearUserLocalStorage();
      if (biometricVerifiedKey) {
        try { localStorage.removeItem(biometricVerifiedKey); } catch { /* ignore unavailable storage */ }
      }
      if (localDataPreserved) {
        setNotice(t('توجد تغييرات غير متزامنة محفوظة على هذا الجهاز. سجّل الدخول بالحساب نفسه عند توفر الإنترنت لمزامنتها.','Unsynced changes were kept on this device. Sign in with the same account when online to sync them.'));
      }
      setHasSavedBiometric(false);
      if (Capacitor.isNativePlatform()) void NativeBiometric.deleteCredentials({ server: biometricServer }).catch(() => undefined);
      void supabase.auth.signOut();
    };
    window.addEventListener('aamaly:signout', handleSignOut);
    return () => window.removeEventListener('aamaly:signout', handleSignOut);
  }, [biometricServer, biometricVerifiedKey, language]);

  if (checking || !biometricChecked) return <div className="auth-loading" dir="rtl"><span className="auth-spinner"/><p>جارٍ التحقق من جلسة الدخول…</p></div>;

  if (!isSupabaseConfigured && import.meta.env.PROD) return <main className="auth-page" dir={rtl ? 'rtl' : 'ltr'}>
    <section className="auth-layout">
      <div className="auth-card">
        <div className="auth-brand"><img className="auth-brand-mark" src={aamalyMark} alt="شعار أعمالي"/><div><strong>أعمالي</strong><small>AAMALY · PRIVATE FINANCE</small></div></div>
        <h1>{t('التطبيق غير مهيأ للدخول الآمن','Secure sign-in is not configured')}</h1>
        <p className="auth-subtitle">{t('لم يتم ضبط اتصال Supabase ومفتاحه العام لهذه النسخة. تم إيقاف الدخول المحلي التلقائي لحماية بياناتك. تواصل مع مسؤول التطبيق لإكمال الإعداد.','Supabase URL and public key are missing from this build. Automatic local sign-in has been disabled to protect your data. Contact the app administrator to complete setup.')}</p>
      </div>
    </section>
  </main>;

  if (session && mode !== 'update') {
    if (Capacitor.isNativePlatform() && hasSavedBiometric && appLocked) return <main className='auth-lock-page' dir={rtl ? 'rtl' : 'ltr'}>
      <section className='auth-lock-card'>
        <img src={aamalyMark} alt='شعار أعمالي' />
        <span className='auth-lock-kicker'>AAMALY · PRIVATE FINANCE</span>
        <h1>{t('أعمالي مقفول لحماية بياناتك','Aamaly is locked to protect your data')}</h1>
        <p>{t('استخدم Face ID أو رمز دخول الجهاز للمتابعة إلى مساحتك المالية.','Use Face ID or your device passcode to continue to your financial space.')}</p>
        {lockError && <p className='auth-error' role='alert'>{lockError}</p>}
        <button type='button' className='auth-lock-button' onClick={() => void unlockApp()} disabled={unlocking}>
          <Fingerprint size={20}/>{unlocking ? t('جارٍ التحقق…','Verifying…') : t('فتح باستخدام Face ID أو رمز الجهاز','Unlock with Face ID or device passcode')}
        </button>
        <span className='auth-lock-note'><ShieldCheck size={15}/>{t('بياناتك تظل محمية على هذا الجهاز','Your data stays protected on this device')}</span>
      </section>
    </main>;
    return <CloudSyncProvider user={session.user}>{children}</CloudSyncProvider>;
  }

  const heading = mode === 'signin' ? t('مرحباً بعودتك','Welcome back')
    : mode === 'signup' ? t('أنشئ حساب أعمالي','Create your Aamaly account')
    : mode === 'forgot' ? t('استعادة كلمة المرور','Reset your password')
    : t('اختر كلمة مرور جديدة','Choose a new password');

  return <main className="auth-page" dir={rtl ? 'rtl' : 'ltr'}>
    <section className="auth-layout">
      <aside className="auth-story">
        <div className="auth-story-brand"><img src={aamalyMark} alt="شعار أعمالي"/><div><strong>أعمالي</strong><small>AAMALY · YOUR LIFE IN BALANCE</small></div></div>
        <div className="auth-story-copy"><span>{t('مساحتك المالية بلمسة واحدة','YOUR FINANCIAL LIFE, IN BALANCE')}</span><h2>{t('قرارات أوضح،\nوحياة أكثر توازناً.','Clearer decisions.\nA more balanced life.')}</h2><p>{t('اجمع أموالك والتزاماتك وأهدافك في مساحة واحدة خاصة وآمنة.','Bring your money, commitments and goals together in one private, secure space.')}</p></div>
        <div className="auth-story-foot"><ShieldCheck size={17}/>{t('خصوصيتك أولويتنا','Your privacy comes first')}</div>
        <div className="auth-orbit auth-orbit-one"/><div className="auth-orbit auth-orbit-two"/>
      </aside>
      <div className="auth-card">
        <button className="auth-language" type="button" onClick={() => setLanguage(rtl ? 'en' : 'ar')}>{rtl ? 'English' : 'العربية'}</button>
        <div className="auth-brand"><img className="auth-brand-mark" src={aamalyMark} alt="شعار أعمالي" /><div><strong>أهلاً بعودتك</strong><small>AAMALY · PRIVATE FINANCE</small></div></div>
        <span className="auth-eyebrow">{t('مساحتك المالية الخاصة','YOUR PRIVATE FINANCIAL SPACE')}</span><h1>{heading}</h1>
        <p className="auth-subtitle">{t('سجّل الدخول لمتابعة أموالك وخططك من مكان واحد.','Sign in to manage your money and plans in one place.')}</p>
        <form onSubmit={submit}>
          {mode !== 'update' && <label>{t('البريد الإلكتروني','Email address')}<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com"/></label>}
          {mode !== 'forgot' && <label>{mode === 'update' ? t('كلمة المرور الجديدة','New password') : t('كلمة المرور','Password')}<input type="password" minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"/></label>}
          {mode === 'update' && <label>{t('تأكيد كلمة المرور','Confirm password')}<input type="password" minLength={8} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}/></label>}
          {mode === 'signin' && Capacitor.isNativePlatform() && <label className="auth-biometric-optin"><input type="checkbox" checked={enableBiometric} onChange={e => setEnableBiometric(e.target.checked)}/><span>{t('تفعيل الدخول الآمن بالبصمة على هذا الجهاز','Enable secure biometric sign-in on this device')}</span></label>}
          {error && <p className="auth-error" role="alert">{error}</p>}{notice && <p className="auth-notice" role="status">{notice}</p>}
          <button className="auth-submit" type="submit" disabled={busy}>{busy ? t('جارٍ التنفيذ…','Please wait…') : mode === 'signin' ? t('تسجيل الدخول','Sign in') : mode === 'signup' ? t('إنشاء الحساب','Create account') : mode === 'forgot' ? t('إرسال رابط الاستعادة','Send recovery link') : t('حفظ كلمة المرور','Save password')}</button>
        </form>
        {mode === 'signin' && hasSavedBiometric && Capacitor.isNativePlatform() && <button type="button" className="auth-biometric-button" onClick={biometricSignIn} disabled={busy}><Fingerprint size={19}/>{t('الدخول بالبصمة أو Face ID','Sign in with Face ID / biometrics')}</button>}
        <div className="auth-links">
          {mode !== 'signin' && <button type="button" onClick={() => { setMode('signin'); setPassword(''); setConfirmPassword(''); setError(''); setNotice(''); }}>{t('العودة لتسجيل الدخول','Back to sign in')}</button>}
          {mode === 'signin' && <><button type="button" onClick={() => { setMode('signup'); setPassword(''); setConfirmPassword(''); setError(''); setNotice(''); }}>{t('إنشاء حساب جديد','Create a new account')}</button><button type="button" onClick={() => { setMode('forgot'); setPassword(''); setConfirmPassword(''); setError(''); setNotice(''); }}>{t('نسيت كلمة المرور؟','Forgot password?')}</button></>}
        </div>
        <p className="auth-privacy">{t('كل حساب يرى بياناته فقط. لا يمكن لأي مستخدم آخر الوصول إلى سجلاتك.','Each account can only access its own records. Other users cannot see your data.')}</p>
      </div>
    </section>
  </main>;
}
