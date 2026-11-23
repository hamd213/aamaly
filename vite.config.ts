import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { host: '0.0.0.0', port: 3000, strictPort: true, allowedHosts: true, hmr: false },
  build: {
    sourcemap: false,
    // Optional export-only vendor chunks are lazy-loaded and capped below this 1 MB budget.
    chunkSizeWarningLimit: 1024,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return;
          if (id.includes('/node_modules/exceljs/')) return 'exceljs-vendor';
          if (id.includes('/node_modules/jspdf/')) return 'jspdf-vendor';
          if (id.includes('/node_modules/html2canvas/')) return 'html2canvas-vendor';
          if (id.includes('/node_modules/canvg/') || id.includes('/node_modules/dompurify/')) return 'pdf-support-vendor';
          if (id.includes('/node_modules/@supabase/')) return 'supabase-vendor';
          if (id.includes('/node_modules/lucide-react/')) return 'icons-vendor';
        },
      },
    },
  },
});
