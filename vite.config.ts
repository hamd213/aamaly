import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string };
const isCiBuild = Boolean(process.env.CM_BUILD_ID || process.env.CI);

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_PKG_VERSION__: JSON.stringify(pkg.version ?? '1.6.2'),
    __OTA_BUILD_ORIGIN__: JSON.stringify(isCiBuild ? 'ci' : 'local'),
  },
  server: { host: '0.0.0.0', port: 3000, strictPort: true, allowedHosts: true, hmr: false },
  build: { sourcemap: false },
});