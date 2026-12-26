// Temporary Vite config: builds ONLY the standalone profile preview harness
// into /tmp/profile-preview with relative paths, leaving the real dashboard
// bundle untouched.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  build: {
    outDir: '/tmp/profile-preview',
    emptyOutDir: true,
    assetsDir: 'bundle',
    sourcemap: false,
    rollupOptions: {
      input: {
        profile: path.resolve(rootDir, 'preview-profile.html'),
      },
    },
  },
});
