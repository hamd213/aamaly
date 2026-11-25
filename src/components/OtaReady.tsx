import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { OtaKit } from '@otakit/capacitor-updater';
import {
  evaluateOtaCandidate,
  getEffectiveInstalledVersion,
  ignoreOtaRelease,
  readIgnoredOtaReleases,
  readOtaAutoCheckPref,
  shouldRunAutoOtaCheck,
  type OtaBuildOrigin,
} from '../lib/ota-guard';

type UpdateState = 'checking' | 'none' | 'up_to_date' | 'available' | 'staged' | 'error';

const EMBEDDED_VERSION = typeof __APP_PKG_VERSION__ === 'string' ? __APP_PKG_VERSION__ : '1.6.1';
const BUILD_ORIGIN: OtaBuildOrigin = typeof __OTA_BUILD_ORIGIN__ === 'string' ? __OTA_BUILD_ORIGIN__ : 'local';

export default function OtaReady({ children }: { children: ReactNode }) {
  const [updateState, setUpdateState] = useState<UpdateState>('none');
  const [version, setVersion] = useState('');
  const [releaseId, setReleaseId] = useState('');
  const [upToDateNote, setUpToDateNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState('');
  const checkingRef = useRef(false);
  const mountedRef = useRef(true);

  const checkForUpdate = useCallback(async (options?: { manual?: boolean }) => {
    const manual = Boolean(options?.manual);
    if (!Capacitor.isNativePlatform() || checkingRef.current) return;
    checkingRef.current = true;
    setUpdateState('checking');
    setBusy(false);
    setError('');
    setUpToDateNote('');
    try {
      const [result, state] = await Promise.all([OtaKit.check(), OtaKit.getState()]);
      if (!mountedRef.current) return;

      const ignoredReleaseIds = readIgnoredOtaReleases();
      const effectiveCurrent = getEffectiveInstalledVersion({
        embeddedVersion: EMBEDDED_VERSION,
        builtinVersion: state.builtinVersion,
        currentVersion: state.current?.version,
      });

      if (result.kind === 'update_available') {
        const decision = evaluateOtaCandidate({
          latestVersion: result.latest.version,
          releaseId: result.latest.releaseId,
          embeddedVersion: EMBEDDED_VERSION,
          builtinVersion: state.builtinVersion,
          currentVersion: state.current?.version,
          currentStatus: state.current?.status,
          ignoredReleaseIds,
          manual,
        });
        if (!decision.allow) {
          if (manual) {
            setUpToDateNote(
              `نسختك الحالية (v${effectiveCurrent}) أحدث من أو مطابقة لآخر تحديث على الخادم (v${result.latest.version}).`
            );
            setUpdateState('up_to_date');
          } else {
            setUpdateState('none');
          }
          return;
        }
        setVersion(result.latest.version);
        setReleaseId(result.latest.releaseId ?? '');
        setUpdateState('available');
      } else if (result.kind === 'already_staged') {
        if (state.staged) {
          const decision = evaluateOtaCandidate({
            latestVersion: state.staged.version,
            releaseId: state.staged.releaseId ?? result.latest.releaseId,
            embeddedVersion: EMBEDDED_VERSION,
            builtinVersion: state.builtinVersion,
            currentVersion: state.current?.version,
            currentStatus: state.current?.status,
            ignoredReleaseIds,
            manual,
          });
          if (!decision.allow) {
            if (manual) {
              setUpToDateNote(
                `نسختك الحالية (v${effectiveCurrent}) أحدث من أو مطابقة لآخر تحديث متاح (v${state.staged.version}).`
              );
              setUpdateState('up_to_date');
            } else {
              setUpdateState('none');
            }
            return;
          }
          setVersion(state.staged.version);
          setReleaseId(state.staged.releaseId ?? result.latest.releaseId ?? '');
          setUpdateState('staged');
        } else {
          if (manual) {
            setUpToDateNote(`تطبيقك محدث على آخر إصدار (v${effectiveCurrent}).`);
            setUpdateState('up_to_date');
          } else {
            setUpdateState('none');
          }
        }
      } else {
        if (manual) {
          setUpToDateNote(`تطبيقك محدث على آخر إصدار (v${effectiveCurrent}).`);
          setUpdateState('up_to_date');
        } else {
          setUpdateState('none');
        }
      }
    } catch (cause) {
      if (!mountedRef.current) return;
      if (manual) {
        setError(cause instanceof Error ? cause.message : 'Update check failed');
        setUpdateState('error');
      } else {
        setUpdateState('none');
      }
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!Capacitor.isNativePlatform()) return () => { mountedRef.current = false; };
    let active = true;
    const openUpdatePanel = () => { setDismissed(false); void checkForUpdate({ manual: true }); };
    window.addEventListener('aamaly-ota-open', openUpdatePanel);
    void (async () => {
      try {
        await OtaKit.notifyAppReady();
      } catch (cause) {
        if (active) console.warn('[OtaKit] App readiness confirmation failed:', cause);
      }
      if (!active) return;
      const shouldAutoCheck = shouldRunAutoOtaCheck({
        buildOrigin: BUILD_ORIGIN,
        userPreference: readOtaAutoCheckPref(),
      });
      if (shouldAutoCheck) {
        await checkForUpdate({ manual: false });
      }
    })();
    return () => { active = false; mountedRef.current = false; window.removeEventListener('aamaly-ota-open', openUpdatePanel); };
  }, [checkForUpdate]);

  const installUpdate = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const check = await OtaKit.check();
      if (check.kind === 'update_available') {
        const result = await OtaKit.download();
        if (result.kind === 'staged') {
          setVersion(result.bundle.version);
          await OtaKit.apply();
          return;
        }
        await checkForUpdate({ manual: true });
        setBusy(false);
        return;
      }
      if (check.kind === 'already_staged') {
        const state = await OtaKit.getState();
        if (state.staged) {
          setVersion(state.staged.version);
          await OtaKit.apply();
          return;
        }
        await checkForUpdate({ manual: true });
        setBusy(false);
        return;
      }
      setUpdateState('none');
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Update failed');
      setBusy(false);
    }
  };

  const skipThisRelease = () => {
    if (releaseId) {
      ignoreOtaRelease(releaseId);
    }
    setDismissed(false);
    setUpdateState('none');
  };

  if (!Capacitor.isNativePlatform() || updateState === 'checking' || updateState === 'none') return <>{children}</>;

  return <>
    {children}
    <div style={{ position: 'fixed', inset: 0, zIndex: 10000, display: dismissed ? 'none' : 'grid', placeItems: 'center', padding: 20, background: 'rgba(8,12,18,.58)', backdropFilter: 'blur(5px)' }} role="dialog" aria-modal="true" aria-label="App update">
      <section dir="rtl" style={{ width: 'min(100%, 380px)', borderRadius: 22, padding: 22, background: 'var(--surface, #fff)', color: 'var(--text, #17202a)', boxShadow: '0 24px 80px rgba(0,0,0,.28)' }}>
        <div style={{ fontSize: 12, opacity: .65, letterSpacing: '.12em', fontWeight: 800 }}>AAMALY · UPDATE</div>
        <h2 style={{ margin: '10px 0 8px', fontSize: 21 }}>
          {updateState === 'error'
            ? 'تعذر فحص التحديث'
            : updateState === 'up_to_date'
              ? 'تطبيقك محدث بالفعل'
              : updateState === 'staged'
                ? 'التحديث جاهز للتثبيت'
                : 'يتوفر تحديث جديد'}
        </h2>
        <p style={{ margin: '0 0 16px', lineHeight: 1.7, opacity: .78 }}>
          {error || upToDateNote || (version ? `الإصدار ${version} متاح. يمكنك تثبيته الآن أو تأجيله.` : 'يوجد تحديث جديد لأعمالي.')}
        </p>
        {updateState === 'up_to_date' ? (
          <div style={{ display: 'flex', gap: 9 }}>
            <button type="button" onClick={() => setUpdateState('none')} style={{ flex: 1, border: 0, borderRadius: 12, padding: '12px 10px', background: '#176b55', color: '#fff', fontWeight: 800 }}>حسناً</button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 9 }}>
              {updateState === 'error'
                ? <button type="button" disabled={busy} onClick={() => void checkForUpdate({ manual: true })} style={{ flex: 1, border: 0, borderRadius: 12, padding: '12px 10px', background: '#176b55', color: '#fff', fontWeight: 800 }}>إعادة المحاولة</button>
                : <button type="button" disabled={busy} onClick={() => void installUpdate()} style={{ flex: 1, border: 0, borderRadius: 12, padding: '12px 10px', background: '#176b55', color: '#fff', fontWeight: 800 }}>{busy ? 'جارٍ التحديث…' : 'تحديث الآن'}</button>}
              <button type="button" disabled={busy} onClick={() => setDismissed(true)} style={{ border: '1px solid rgba(120,130,140,.35)', borderRadius: 12, padding: '12px 14px', background: 'transparent', color: 'inherit', fontWeight: 700 }}>لاحقًا</button>
            </div>
            {(updateState === 'available' || updateState === 'staged') && releaseId && (
              <button type="button" disabled={busy} onClick={skipThisRelease} style={{ border: 0, borderRadius: 10, padding: '8px 10px', background: 'transparent', color: 'inherit', opacity: .68, fontSize: 13, fontWeight: 700 }}>تجاهل هذا الإصدار</button>
            )}
          </div>
        )}
      </section>
    </div>
    {dismissed && (updateState === 'available' || updateState === 'staged') && (
      <button type="button" onClick={() => setDismissed(false)} style={{ position: 'fixed', bottom: 18, insetInlineEnd: 18, zIndex: 9999, border: 0, borderRadius: 999, padding: '10px 15px', background: '#176b55', color: '#fff', boxShadow: '0 5px 22px rgba(0,0,0,.22)', fontWeight: 800 }}>تحديث متاح</button>
    )}
  </>;
}
