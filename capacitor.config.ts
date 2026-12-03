import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aamaly.app',
  appName: 'Aamaly',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  ios: { contentInset: 'never' },
  plugins: {
    OtaKit: {
      appId: '246edb9c-a9b0-4e2c-adbb-e63801f0463a',
      runtimeVersion: '1.6.3',
      // Updates are checked by Aamaly's own prompt and only applied after user consent.
      launchPolicy: 'off',
      resumePolicy: 'off',
      runtimePolicy: 'off',
    },
  },
};

export default config;
