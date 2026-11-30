import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aamaly.app',
  appName: 'Aamaly',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  ios: { contentInset: 'never' },
  plugins: {
    OtaKit: {
      appId: '0136c4ef-c4cc-4288-ba1e-10fe315f1ca5',
      runtimeVersion: '1.6.3',
      launchPolicy: 'off',
      resumePolicy: 'off',
      runtimePolicy: 'off',
    },
  },
};

export default config;
