import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { CloudSyncProvider } from '../lib/cloud-sync';
import OtaKitReady from '../OtaKitReady';
import { supabase } from '../lib/supabase';
import './auth.css';
import aamalyMark from '../assets/aamaly-mark.svg';

type Mode = 'signin' | 'signup' | 'forgot' | 'update';
type Language = 'ar' | 'en';

export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [mode, setMode] = useState<Mode>(() => window.location.hash.includes('type=recovery') ? 'update' : 'signin');
  const [language, setLanguage] = useState<Language>('ar');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setChecking(false); }
    }).catch(() => { if (active) setChecking(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'signin') {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
      } else if (mode === 'signup') {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (authError) throw authError;
        if (!data.session) setNotice(t('تم إنشاء الحساب. افتح رسالة التأكيد التي أرسلناها إلى بريدك الإلكتروني، ثم سجّل الدخول.','Account created. Open the confirmation email we sent, then sign in.'));
      } else if (mode === 'forgot') {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (authError) throw authError;
        setNotice(t('أرسلنا رابط استعادة كلمة المرور إلى بريدك الإلكتروني.','A password recovery link has been sent to your email.'));
      } else {
        if (password.length < 8) throw new Error(t('كلمة المرور يجب ألا تقل عن 8 أحرف.','Password must be at least 8 characters.'));
        if (password !== confirmPassword) throw new Error(t('كلمتا المرور غير متطابقتين.','Passwords do not match.'));
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        await supabase.auth.signOut();
        setMode('signin'); setPassword(''); setConfirmPassword('');
        setNotice(t('تم تحديث كلمة المرور. سجّل الدخول بكلمتك الجديدة.','Password updated. Sign in with your new password.'));
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('حدث خطأ. حاول مرة أخرى.','Something went wrong. Please try again.'));
    } finally { setBusy(false); }
  };

  const signOut = async () => { await supabase.auth.signOut(); };

  if (checking) return <div className="auth-loading" dir="rtl"><span className="auth-spinner"/><p>جارٍ التحقق من جلسة الدخول…</p></div>;
  if (session && mode !== 'update') return <CloudSyncProvider user={session.user}>
    <OtaKitReady />
    <div className="auth-session-bar" dir={rtl ? 'rtl' : 'ltr'}>
      <span>{t('متصل بحسابك','Signed in as')} · {session.user.email}</span>
      <button onClick={() => void signOut()}>{t('تسجيل الخروج','Sign out')}</button>
    </div>
    {children}
  </CloudSyncProvider>;

  const heading = mode === 'signin' ? t('مرحباً بعودتك','Welcome back')
    : mode === 'signup' ? t('أنشئ حساب أعمالي','Create your Aamaly account')
    : mode === 'forgot' ? t('استعادة كلمة المرور','Reset your password')
    : t('اختر كلمة مرور جديدة','Choose a new password');

  return <><OtaKitReady /><main className="auth-page" dir={rtl ? 'rtl' : 'ltr'}>
    <div className="auth-card">
      <button className="auth-language" type="button" onClick={() => setLanguage(rtl ? 'en' : 'ar')}>{rtl ? 'English' : 'العربية'}</button>
      <div className="auth-brand"><img className="auth-brand-mark" src={aamalyMark} alt="شعار أعمالي" /><div><strong>أعمالي</strong><small>AAMALY · PERSONAL FINANCE</small></div></div>
      <span className="auth-eyebrow">{t('مساحتك المالية الخاصة','YOUR PRIVATE FINANCIAL SPACE')}</span>
      <h1>{heading}</h1>
      <p className="auth-subtitle">{t('بياناتك محفوظة في حسابك الخاص ومتاحة لك على أجهزتك.','Your data is securely stored in your account and available across your devices.')}</p>
      <form onSubmit={submit}>
        {mode !== 'update' && <label>{t('البريد الإلكتروني','Email address')}<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com"/></label>}
        {mode !== 'forgot' && <label>{mode === 'update' ? t('كلمة المرور الجديدة','New password') : t('كلمة المرور','Password')}<input type="password" minLength={8} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••"/></label>}
        {mode === 'update' && <label>{t('تأكيد كلمة المرور','Confirm password')}<input type="password" minLength={8} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}/></label>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p className="auth-notice" role="status">{notice}</p>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? t('جارٍ التنفيذ…','Please wait…') : mode === 'signin' ? t('تسجيل الدخول','Sign in') : mode === 'signup' ? t('إنشاء الحساب','Create account') : mode === 'forgot' ? t('إرسال رابط الاستعادة','Send recovery link') : t('حفظ كلمة المرور','Save password')}</button>
      </form>
      <div className="auth-links">
        {mode !== 'signin' && <button onClick={() => { setMode('signin'); setError(''); setNotice(''); }}>{t('العودة لتسجيل الدخول','Back to sign in')}</button>}
        {mode === 'signin' && <><button onClick={() => { setMode('signup'); setError(''); setNotice(''); }}>{t('إنشاء حساب جديد','Create a new account')}</button><button onClick={() => { setMode('forgot'); setError(''); setNotice(''); }}>{t('نسيت كلمة المرور؟','Forgot password?')}</button></>}
      </div>
      <p className="auth-privacy">{t('كل حساب يرى بياناته فقط. لا يمكن لأي مستخدم آخر الوصول إلى سجلاتك.','Each account can only access its own records. Other users cannot see your data.')}</p>
    </div>
  </main></>;
}
