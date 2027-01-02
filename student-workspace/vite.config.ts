import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(rootDir, '..');
const served = JSON.parse(fs.readFileSync(path.resolve(repoDir, 'public-files.json'), 'utf8')) as {
  files: string[];
};
const servedFiles = new Set(served.files);
const assetTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

/**
 * The Library tab embeds the real Fire Counsel Library (/library), which is a
 * page of the site, not part of this bundle. The site's own dev server
 * (npm run dev) serves it. This keeps `npm --prefix student-workspace run dev`
 * honest as well, by answering the library page and its shell files from the
 * repository root instead of showing a broken frame. Development only: the
 * production server serves these files itself (public-files.json).
 */
function libraryPreview(): Plugin {
  return {
    name: 'fire-counsel-library-preview',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const raw = (request.url || '/').split('?')[0];
        let requested: string;
        try {
          requested = decodeURIComponent(raw);
        } catch {
          next();
          return;
        }
        const relative = requested.replace(/^\/+/, '').replace(/\/+$/, '');
        const isLibraryPage = requested === '/library' || requested === '/library/';
        const isServed = servedFiles.has(relative);
        const isAsset = relative.startsWith('assets/') && /\.[a-z0-9]+$/i.test(relative);
        if (!isLibraryPage && !isServed && !isAsset) {
          next();
          return;
        }
        const target = path.resolve(repoDir, isLibraryPage ? 'library.html' : relative);
        if (!target.startsWith(`${repoDir}${path.sep}`) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
          next();
          return;
        }
        response.setHeader('Content-Type', assetTypes[path.extname(target).toLowerCase()] || 'application/octet-stream');
        response.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(target).pipe(response);
      });
    },
  };
}

export default defineConfig({
  base: '/student-workspace/',
  plugins: [
    react(),
    tailwindcss(),
    libraryPreview(),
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
  /**
   * The flashcards read with the Library's voice rules, which live beside
   * library.html at the repository root (library-kokoro.mjs). Development is
   * served from student-workspace, so the dev server is allowed to read the
   * files of the repository it belongs to. The build needs no allowance: a
   * relative import outside the package is bundled like any other.
   */
  server: {
    // Arena's live preview is reached through a generated preview hostname.
    allowedHosts: true,
    fs: {
      allow: [rootDir, repoDir],
    },
  },
  build: {
    outDir: path.resolve(rootDir, '../assets/student-workspace'),
    emptyOutDir: true,
    assetsDir: 'bundle',
    sourcemap: false,
  },
});
