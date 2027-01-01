import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the standalone publications portal bundle at /publications.
// The SPA keeps its own hash-free deep links under /publications/:slug.
export default defineConfig({
  // Served from the /publications mount point (see the repo's static serving layer).
  base: '/publications/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: '0.0.0.0',
  },
  build: {
    // The bundle lives at the repository root (/publications) so the same
    // static file chain that serves /cases serves the portal too.
    outDir: '../publications',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/publications.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
