# Fire Counsel Publications

The public Publications portal of Fire Counsel AI — a React single-page app
backed by the same article store as the Fire Counsel admin: **Neon** keeps the
article metadata, **R2** keeps the article bodies and featured images, and the
server-rendered pages under `/publications/` (see
`backend/src/services/publications/portalPage.js`) turn every published
article into its own Google-indexable deep link.

The admin side of the portal lives in the Fire Counsel admin studio
(`admin.html` → **Publications** panel). Articles are written there; this
portal only reads the public API (`/api/v1/publications`) — nothing is
written in the browser.

## Layout

- `index.html` — the portal shell. The SSR head injector rewrites its `<head>`
  for each article, so a crawler reading `/publications/<slug>` sees the
  title, canonical link, description and Open Graph/Twitter tags of that
  article.
- `src/` — the exact Fire Counsel Publications app code. `utils/share.ts` and
  `App.tsx` turn a published article into a clean, server-rendered URL.
- `../publications/` — the built output, served at `/publications/`.

## Commands

```sh
npm ci --legacy-peer-deps
npm run build   # type-check-free build: writes ../publications
npm run lint    # tsc --noEmit
```
