import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { OtaKit } from '@otakit/capacitor-updater';

type UpdateState = 'idle' | 'checking' | 'none' | 'available' | 'staged' | 'error';

export default function OtaReady({ children }: { children: ReactNode }) {
  const [updateState, setUpdateState] = useState<UpdateState>('idle');
  const [version, setVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [error, setError] = useState('');

  const checkForUpdate = useCallback(async (isManual = false) => {
    if (!Capacitor.isNativePlatform()) return;
    setUpdateState('checking');
    setError('');
    try {
      const state = await OtaKit.getState();
      if (state.staged) {
        setVersion(state.staged.version);
        setUpdateState('staged');
        return;
      }
      const result = await OtaKit.check();
      if (result.kind === 'no_update') {
        setUpdateState('none');
      } else {
        setVersion(result.latest.version);
        setUpdateState(result.kind === 'already_staged' ? 'staged' : 'available');
      }
    } catch (cause) {
      if (isManual) {
        setError(cause instanceof Error ? cause.message : 'تعذر فحص التحديثات. تحقق من الاتصال بالإنترنت.');
        setUpdateState('error');
      } else {
        // Silent fallback on background/offline startup: never block the app with an update error modal.
        setUpdateState('none');
      }
    }
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    const openUpdatePanel = () => {
      setManualOpen(true);
      setDismissed(false);
      void checkForUpdate(true);
    };
    window.addEventListener('aamaly-ota-open', openUpdatePanel);
    void (async () => {
      try {
        await OtaKit.notifyAppReady();
      } catch (cause) {
        if (active) console.warn('[OtaKit] App readiness confirmation failed:', cause);
      }
      if (active) await checkForUpdate(false);
    })();
    return () => {
      active = false;
      window.removeEventListener('aamaly-ota-open', openUpdatePanel);
    };
  }, [checkForUpdate]);

  const installUpdate = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (updateState === 'staged') {
        await OtaKit.apply();
        return;
      }
      const result = await OtaKit.download();
      if (result.kind === 'staged') {
        setVersion(result.bundle.version);
        await OtaKit.apply();
      } else {
        setUpdateState('none');
        setManualOpen(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل التحديث.');
      setUpdateState('error');
      setBusy(false);
    }
  };

  if (!Capacitor.isNativePlatform()) return <>{children}</>;

  const hasInstallableUpdate = updateState === 'available' || updateState === 'staged';
  const showModal =
    !dismissed &&
    (hasInstallableUpdate || (manualOpen && (updateState === 'checking' || updateState === 'none' || updateState === 'error')));

  const closeModal = () => {
    setManualOpen(false);
    setDismissed(true);
  };

  return (
    <>
      {children}
      {showModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            display: 'grid',
            placeItems: 'center',
            padding: 20,
            background: 'rgba(8,12,18,.58)',
            backdropFilter: 'blur(5px)',
          }}
          role="dialog"
          aria-modal="true"
          aria-label="App update"
        >
          <section
            dir="rtl"
            style={{
              width: 'min(100%, 380px)',
              borderRadius: 22,
              padding: 22,
              background: 'var(--surface, #fff)',
              color: 'var(--text, #17202a)',
              boxShadow: '0 24px 80px rgba(0,0,0,.28)',
            }}
          >
            <div style={{ fontSize: 12, opacity: 0.65, letterSpacing: '.12em', fontWeight: 800 }}>
              AAMALY · UPDATE
            </div>
            <h2 style={{ margin: '10px 0 8px', fontSize: 20 }}>
              {updateState === 'checking'
                ? 'جارٍ فحص التحديثات…'
                : updateState === 'none'
                  ? 'التطبيق محدّث بالفعل'
                  : updateState === 'error'
                    ? 'تعذر فحص التحديث'
                    : updateState === 'staged'
                      ? 'التحديث جاهز للتثبيت'
                      : 'يتوفر تحديث جديد'}
            </h2>
            <p style={{ margin: '0 0 16px', lineHeight: 1.7, opacity: 0.8 }}>
              {updateState === 'checking'
                ? 'يتم التحقق من وجود إصدار جديد دون التأثير على بياناتك.'
                : updateState === 'none'
                  ? 'أنت تستخدم أحدث إصدار متاح من أعمالي حالياً.'
                  : error || (version ? `الإصدار ${version} متاح. يمكنك تثبيته الآن بموافقتك أو تأجيله.` : 'يوجد تحديث جديد لأعمالي.')}
            </p>
            <div style={{ display: 'flex', gap: 9 }}>
              {hasInstallableUpdate && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void installUpdate()}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    border: 0,
                    borderRadius: 12,
                    padding: '10px 12px',
                    background: '#176b55',
                    color: '#fff',
                    fontWeight: 800,
                  }}
                >
                  {busy ? 'جارٍ التحديث…' : 'تحديث الآن'}
                </button>
              )}
              {updateState === 'error' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void checkForUpdate(true)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    border: 0,
                    borderRadius: 12,
                    padding: '10px 12px',
                    background: '#176b55',
                    color: '#fff',
                    fontWeight: 800,
                  }}
                >
                  إعادة المحاولة
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={closeModal}
                style={{
                  flex: hasInstallableUpdate || updateState === 'error' ? undefined : 1,
                  minHeight: 44,
                  border: '1px solid rgba(120,130,140,.35)',
                  borderRadius: 12,
                  padding: '10px 16px',
                  background: 'transparent',
                  color: 'inherit',
                  fontWeight: 700,
                }}
              >
                {hasInstallableUpdate ? 'لاحقًا' : 'إغلاق'}
              </button>
            </div>
          </section>
        </div>
      )}
      {dismissed && hasInstallableUpdate && (
        <button
          type="button"
          onClick={() => setDismissed(false)}
          style={{
            position: 'fixed',
            bottom: 'calc(70px + env(safe-area-inset-bottom, 0px))',
            insetInlineEnd: 16,
            zIndex: 9999,
            minHeight: 44,
            border: 0,
            borderRadius: 999,
            padding: '10px 16px',
            background: '#176b55',
            color: '#fff',
            boxShadow: '0 6px 22px rgba(0,0,0,.22)',
            fontWeight: 800,
          }}
        >
          تحديث متاح
        </button>
      )}
    </>
  );
}
