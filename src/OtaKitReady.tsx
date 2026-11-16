import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { OtaKit } from '@otakit/capacitor-updater';

const DIAGNOSTICS_KEY = 'aamaly-otakit-diagnostics';
const MAX_DIAGNOSTIC_ENTRIES = 100;

// StrictMode may replay effects in development. Keep readiness confirmation
// once per WebView runtime, while allowing diagnostic listeners to reattach.
let readinessConfirmationStarted = false;

type DiagnosticRecord = {
  timestamp: string;
  event: string;
  details: unknown;
};

function recordDiagnostic(event: string, details: unknown = null) {
  const record: DiagnosticRecord = {
    timestamp: new Date().toISOString(),
    event,
    details,
  };

  try {
    const stored = window.localStorage.getItem(DIAGNOSTICS_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    const previous = Array.isArray(parsed) ? parsed as DiagnosticRecord[] : [];
    window.localStorage.setItem(
      DIAGNOSTICS_KEY,
      JSON.stringify([...previous, record].slice(-MAX_DIAGNOSTIC_ENTRIES)),
    );
  } catch {
    // Diagnostics must never prevent the app from starting.
  }

  console.info('[OtaKit][diagnostics]', record);
}

function errorDetails(error: unknown) {
  return error instanceof Error
    ? { name: error.name, message: error.message }
    : { message: String(error) };
}

/**
 * Reconciles OtaKit state on startup, records lifecycle events, and confirms
 * app readiness only after AuthGate has completed its initial session check.
 */
export function useOtaKitReady(appLoaded: boolean) {
  useEffect(() => {
    if (!appLoaded || !Capacitor.isNativePlatform()) return;

    let disposed = false;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    recordDiagnostic('startup', {
      platform: Capacitor.getPlatform(),
      appLoaded,
    });

    void OtaKit.getLastFailure()
      .then((failure) => recordDiagnostic('last_failure', failure))
      .catch((error: unknown) => recordDiagnostic('last_failure_read_failed', errorDetails(error)));

    void OtaKit.getState()
      .then((state) => recordDiagnostic('state', {
        current: state.current,
        fallback: state.fallback,
        staged: state.staged,
        builtinVersion: state.builtinVersion,
        rollout: state.rollout,
        preview: state.preview,
      }))
      .catch((error: unknown) => recordDiagnostic('state_read_failed', errorDetails(error)));

    const registrations = [
      OtaKit.addListener('updateAvailable', (event) => recordDiagnostic('event.updateAvailable', event)),
      OtaKit.addListener('updateStaged', (event) => recordDiagnostic('event.updateStaged', event)),
      OtaKit.addListener('updateApplied', (event) => recordDiagnostic('event.updateApplied', event)),
      OtaKit.addListener('downloadFailed', (event) => recordDiagnostic('event.downloadFailed', event)),
      OtaKit.addListener('rollback', (event) => recordDiagnostic('event.rollback', event)),
      OtaKit.addListener('previewFailed', (event) => recordDiagnostic('event.previewFailed', event)),
    ];

    void Promise.allSettled(registrations).then((results) => {
      for (const result of results) {
        if (result.status !== 'fulfilled') {
          recordDiagnostic('listener_registration_failed', errorDetails(result.reason));
          continue;
        }

        if (disposed) {
          void result.value.remove().catch((error: unknown) => {
            recordDiagnostic('listener_cleanup_failed', errorDetails(error));
          });
        } else {
          handles.push(result.value);
        }
      }
    });

    return () => {
      disposed = true;
      for (const handle of handles) {
        void handle.remove().catch((error: unknown) => {
          recordDiagnostic('listener_cleanup_failed', errorDetails(error));
        });
      }
    };
  }, [appLoaded]);

  useEffect(() => {
    if (!appLoaded || !Capacitor.isNativePlatform() || readinessConfirmationStarted) return;

    readinessConfirmationStarted = true;
    void OtaKit.notifyAppReady()
      .then(() => recordDiagnostic('notify_app_ready_success'))
      .catch((error: unknown) => recordDiagnostic('notify_app_ready_failed', errorDetails(error)));
  }, [appLoaded]);
}
