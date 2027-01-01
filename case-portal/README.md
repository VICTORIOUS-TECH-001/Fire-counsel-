# Fire Counsel Case Portal

A React + Vite case library scoped to `/cases/`. It supports browsing and searching bundled and administrator-published cases, offline case authoring in the browser, automatically synchronized offline libraries, and JSON case-pack transfer between devices.

## Development

```sh
npm ci --legacy-peer-deps
npm run dev
```

The development server listens on `0.0.0.0:3000` by default. Use `npm run build:dev` for a root-scoped development build or `npm run build` for the deployable `/cases/` bundle written to `../cases`.

## Publishing and offline use

- **Admin Studio → Database cases** writes published cases through the Firebase-verified `/api/v1/admin/cases` API. Local Case Studio saves never pretend to publish to that shared database.
- Opening or reloading `/cases/`, and reconnecting after going offline, refreshes the published case snapshot. New, edited and removed published records are reconciled on the next device; the last good snapshot remains available if the request fails.
- The sync retains full judgment text, obiter dicta and available PDF/image files for offline reading. PDFs use `/cases/files/<slug>.pdf`, an alias of the existing public `/case-files/<slug>.pdf` route, so the portal worker can serve them offline.
- **Case Studio** creates or edits local cases in IndexedDB with a localStorage fallback. **Download library** explicitly refreshes the complete offline set. **Export case pack** downloads a versioned JSON file; **Import case pack** validates and imports that format in another browser context.
- The service worker caches the application shell under `/cases/`; it does not replace the site-root worker. `/cases` and `/cases.html` redirect to the canonical `/cases/` address so the worker controls entry and reloads.

## Deployment

The repository's `render.yaml` installs this app, runs its production build, and then installs the backend dependencies. The generated `cases/` directory is the static bundle served by the Express website handler and the preview server. Express retains server-rendered `/cases/<slug>` detail pages for discovery and full-text access; static hosting can use the React clean-URL fallback.
