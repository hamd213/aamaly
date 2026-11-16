import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aamaly.app',
  appName: 'Aamaly',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  ios: { contentInset: 'automatic' },
  plugins: {
    OtaKit: {
      appId: '6a1893c8-4ab7-478f-b275-882ffb32a774',
    },
  },
};

export default config;
