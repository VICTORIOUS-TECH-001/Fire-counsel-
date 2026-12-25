import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: '/student-workspace/',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'copy-workspace-assets',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const outDir = path.resolve(rootDir, '../assets/student-workspace');
        const srcAssets = path.resolve(rootDir, 'src/assets');
        const destAssets = path.resolve(outDir, 'src/assets');
        if (fs.existsSync(outDir) && fs.existsSync(srcAssets)) {
          fs.cpSync(srcAssets, destAssets, { recursive: true, force: true });
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': rootDir,
    },
  },
  build: {
    outDir: path.resolve(rootDir, '../assets/student-workspace'),
    emptyOutDir: true,
    assetsDir: 'bundle',
    sourcemap: false,
  },
});
