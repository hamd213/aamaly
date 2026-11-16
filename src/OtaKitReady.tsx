import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { OtaKit } from '@otakit/capacitor-updater';

/**
 * Confirms a successfully loaded native app to OtaKit.
 * Web previews do not initialize the native updater.
 */
export default function OtaKitReady() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void OtaKit.notifyAppReady().catch((error: unknown) => {
      console.warn('[OtaKit] App-ready confirmation failed:', error);
    });
  }, []);

  return null;
}
