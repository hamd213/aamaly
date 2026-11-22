import { useEffect, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { OtaKit } from '@otakit/capacitor-updater';

export default function OtaReady({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let active = true;
    OtaKit.notifyAppReady().catch((error) => {
      if (active) console.warn('[OtaKit] App readiness confirmation failed:', error);
    });

    return () => {
      active = false;
    };
  }, []);

  return <>{children}</>;
}
