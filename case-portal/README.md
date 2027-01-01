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

## Deep links, search and sharing

- Every case has one public address: `/cases/<slug>`. Opening a case pushes that address into the history, the back button closes the case instead of leaving the portal, and a shared `/cases/<slug>` link opens that case straight from the offline library (or from the published API when it is not cached yet).
- The same address is the canonical link. While a case is open the portal rewrites the document title, meta description, Open Graph and Twitter tags, the `<link rel="canonical">` and an `Article` + `BreadcrumbList` JSON-LD block, so search engines and social previews describe that case. The server writes the same head into `cases/index.html` before sending `/cases/<slug>` (`backend/src/services/cases/portalPage.js`), so crawlers read the case from the first response, and published cases join `/sitemap.xml`.
- The share button on a card and inside the case viewer hands that identical link (`navigator.share`, with a copy-link fallback) to the share sheet, so a link pasted into any social site, chat or website resolves to the same case page.
- Searching ranks results by relevance: party name and citation weigh most, then keywords, court and year, then the judgment text. The best match leads the feed, the quick-access strip steps aside while a search is active, and the results scroll into view once typing stops.
- The footer mirrors the home screen footer. Public portal surfaces never name or link the administration studio; `tests/frontend/case-portal.test.mjs` fails the build if it creeps back in.

## Deployment

The repository's `render.yaml` installs this app, runs its production build, and then installs the backend dependencies. The generated `cases/` directory is the static bundle served by the Express website handler and the preview server. Express answers `/cases/<slug>` with this same portal, headed for that case; there is no second case page.
