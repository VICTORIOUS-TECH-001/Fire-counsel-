# Fire Counsel Case Portal

A React + Vite, read-only case library scoped to `/cases/`. Students can browse and search cases published through Admin Studio, with automatically synchronized offline snapshots, images, and available judgment PDFs. Case creation, editing, publishing, and file preparation remain in Admin Studio.

## Development

```sh
npm ci --legacy-peer-deps
npm run dev
```

The development server listens on `0.0.0.0:3000` by default. Use `npm run build:dev` for a root-scoped development build or `npm run build` for the deployable `/cases/` bundle written to `../cases`.

## Publishing and offline use

- **Admin Studio → Database cases** is the only place for creating, editing, uploading judgment PDFs, and publishing cases. It writes through the Firebase-verified `/api/v1/admin/cases` API.
- The student portal has no Case Studio, case-pack import, or manual offline-update control. Opening or reloading `/cases/`, and reconnecting after going offline, automatically refreshes the published case snapshot.
- A successful sync replaces the snapshot with the current published set, including edits and removals. The last good published snapshot remains available if the request fails; bundled samples and old local/imported records are not shown as student cases.
- The sync retains full judgment text, obiter dicta and available PDF/image files for offline reading. PDFs use `/cases/files/<slug>.pdf`, an alias of the existing public `/case-files/<slug>.pdf` route, so the portal worker can serve them offline.
- The service worker caches the application shell under `/cases/`; it does not replace the site-root worker. `/cases` and `/cases.html` redirect to the canonical `/cases/` address so the worker controls entry and reloads.

## Deployment

The repository's `render.yaml` installs this app, runs its production build, and then installs the backend dependencies. The generated `cases/` directory is the static bundle served by the Express website handler and the preview server. Express retains server-rendered `/cases/<slug>` detail pages for discovery and full-text access; static hosting can use the React clean-URL fallback.
