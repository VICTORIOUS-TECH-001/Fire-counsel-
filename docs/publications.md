# Fire Counsel AI Publications

Public, no-sign-in legal articles at `/publications` and
`/publications/<slug>`, managed from the **Publications** tab in the main
admin panel (`admin.html`). Publishing, sharing, SEO, sitemap and analytics
are all server-backed; the database is the source of truth.

## Storage decisions (read first)

- **Article records live in Neon** (migration `021_publications.sql`, applied
  automatically on `main` by Render). This keeps one source of truth with the
  rest of the app, Firebase admin authorization, and transactional slug
  handling. The identical schema was also provisioned in the Supabase
  project **Fire Counsel** (`fmsrwpbvospdmkobvnsw`) as migration
  `create_publications`, with row-level security (anonymous read of
  published rows only) and the public Storage bucket
  `publication-images`.
- **Featured images** upload to **Supabase Storage** when `SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) are set in Render;
  the public bucket URL is stored on the article. Without those, uploads
  fall back to the existing Neon `/media/<id>` store. The service key is
  server-side only — never put it in browser code.

## Going live

1. Deploy this branch to `main` (Render runs `db:migrate`, including 021).
2. In Render → Environment, set `SUPABASE_SERVICE_ROLE_KEY` (Supabase
   dashboard → Project Settings → API → service_role key). `SUPABASE_URL`
   is already in `render.yaml`.
3. Sign in as admin, open **Publications**, write an article and set status
   to **Published**. The canonical URL, sitemap entry and share links are
   generated automatically.
4. Google Search Console: add the property, add the `GOOGLE_SITE_VERIFICATION`
   token in Render (shown as a meta tag), then submit
   `https://fire-counsel-2.onrender.com/sitemap.xml`. Same for Bing Webmaster
   Tools with `BING_SITE_VERIFICATION`.

## Behaviour

- The listing shows 24 articles a page, with links to older ones. The JSON API
  takes the same `page` parameter (12 a page).
- The seeded "Sample Article — Delete Me" is a draft (migration 023). It is only
  in the admin tab, never on the public site.
- Slugs are auto-generated from titles; duplicates get `-2`, `-3`, … Changing
  a slug records a permanent **301** from the old URL.
- Drafts and archived articles return **404** to the public; deleted articles
  are gone everywhere, including the sitemap.
- Article pages are **server-rendered**: title, meta description, canonical,
  Open Graph/Twitter cards, `BlogPosting` + breadcrumb JSON-LD, and the full
  article body are in the initial HTML. No sign-in is required to read or share.
- Share panel: native Web Share on mobile, plus WhatsApp, Facebook, X,
  LinkedIn, Telegram, Reddit, Pinterest, Email and Copy Link. Instagram has
  no web share link, so it copies the URL for use in posts/stories.
  Shares and views are recorded without IPs or user IDs (admin analytics
  in the Publications tab).
- SEO fields (SEO title, meta description, primary/secondary keywords,
  related search phrases, jurisdiction, legal subject, search intent,
  authorities, image alt text, indexable) are editable per article in the
  admin editor, with Google + social previews and missing-field warnings.
  SEO title/description auto-generate from the title/excerpt when blank.
