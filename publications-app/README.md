# Fire Counsel Publications Portal

The public Publications portal: a self-contained React + Tailwind site that
renders the published legal articles from the main Fire Counsel admin.

## How it fits the main repo

- **Source** lives in `publications-app/` (this directory).
- **Build output** lives at the repository root in `publications/` (`vite build`,
  base `/publications/`). The same static serving chain that serves `/cases/`
  serves this portal.
- **Data** — the SPA reads the public JSON API (`/api/v1/publications`,
  `/api/v1/publications/<slug>`), never localStorage, never the database or
  the R2 object store directly.
- **Render** links every article at `/publications/<slug>`; the backend writes
  that article's `<head>` (title, description, canonical, OG/Twitter, article
  tag, Scholar tags and Article + Breadcrumb JSON-LD) before serving the shell
  (see `backend/src/services/publications/portalPage.js`).
- **Admin** remains the existing Fire Counsel admin (`admin.html` +
  `admin-publications.mjs`), which manages every article from the studio.

## Commands

```
npm --prefix publications-app run build   # build the bundle into ../publications
npm --prefix publications-app run lint    # type-check the portal source
```
