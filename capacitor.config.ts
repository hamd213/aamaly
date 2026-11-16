import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aamaly.app',
  appName: 'Aamaly',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  ios: { contentInset: 'automatic' },
  plugins: {
    OtaKit: {
      appId: '90e0dfbc-1124-463c-b767-44a03e20a4cf',
    },
  },
};

export default config;
