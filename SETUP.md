# Setup — Notion-backed Astro site

The site is a static Astro build that pulls all content from two Notion
databases (`Books`, `Posts`). Below is the one-time setup.

## 1. Create a Notion integration (get a token)

1. Go to https://www.notion.so/my-integrations → **New integration** (internal).
2. Copy the **Internal Integration Secret** (`ntn_...` / `secret_...`).

## 2. Create a parent page and share it

1. In Notion, create an empty page (e.g. "Site CMS").
2. On that page: **⋯ menu → Connections → add your integration**.
3. Copy the page URL (the databases will be created inside it).

## 3. Fill in `.env`

```
cp .env.example .env
chmod 600 .env
```

Set:

```
NOTION_TOKEN=ntn_xxx
NOTION_PARENT_PAGE=https://www.notion.so/....   # the page from step 2
```

## 4. Create the databases

```
npm run setup:notion
```

This creates `Books` and `Posts` and appends `NOTION_BOOKS_DB` /
`NOTION_POSTS_DB` to `.env`.

## 5. Migrate existing markdown into Notion (one-off)

```
npm run migrate
```

Reads `content/**/*.md` and creates a Notion page per book/post. Idempotent —
safe to re-run. Legacy images stay in `public/assets/media/` and are referenced
by absolute URL (`SITE_URL`, default `https://khamiruf.pages.dev`); override with
`SITE_URL=...` if the domain differs.

## 6. Build / develop

```
npm run dev      # local dev server
npm run build    # static output in dist/, plus the search index in dist/pagefind/
```

Search (`/search/`) is powered by [Pagefind](https://pagefind.app), which indexes
the built HTML after `astro build`. The index only exists in the build output, so
search shows "unavailable" under `npm run dev`; use `npm run build && npm run
preview` to try it. Only elements marked `data-pagefind-body` (post and book
pages) are indexed.

## Checks

```
npm run check       # astro check (types + templates); needs the .env above
npm test            # offline unit + security regression tests
npx playwright install chromium  # once, for browser tests
npm run test:e2e    # run after npm run build; starts preview automatically
npm run verify:build # recheck output and regenerate CSP headers
npm run audit:security # fail on high/critical dependency advisories
```

## Images in `public/assets/media`

Files in `public/` are served as-is (no Astro optimization), so after adding
photos run:

```
npm run optimize:images
```

It resizes to 1800px on the long edge, re-encodes with mozjpeg and strips EXIF
(including GPS), keeping filenames so existing Notion references still work. Small
JPEGs with metadata are processed too; the size threshold never bypasses privacy
cleanup. Keep original photographs outside public/ if you need their metadata.

## Day-to-day

Add or edit content in Notion. New `Posts` need `Section` set and `Published`
checked; new `Books` need `Published` checked to appear. Rebuild (locally or via
the Cloudflare Pages deploy hook) to publish. Unchecking `Published` hides an item
on the next build.

## Bookshelf view

The Readings page shows in-progress and read books on one shelf and want-to-read
books on a second, with a switch to the cover grid. Books with longer notes get a
ribbon.

Covers are downloaded at build time (`src/lib/covers.ts`) from OpenLibrary by
ISBN, or from the Notion page cover, and served from `/covers/`. Spine colours
come from the cover and thickness from OpenLibrary's page count
(`src/lib/spine.ts`). Downloads are cached in `node_modules/.astro` (`covers-v1/`
and `page-counts-v2.json`). To fetch them again, delete those locally, or clear
the project's build cache on Cloudflare.

If a page count is missing or wrong, add a **Number** property called `Pages` to the
`Books` database and fill it in for that book. The property is optional.

## Deploy (Cloudflare Pages)

1. Connect the repo in Cloudflare Pages. Framework preset: **Astro**.
   Build command `npm run build`, output dir `dist`. Use this full command, not
   bare `astro build`: it also builds search, validates the output and generates CSP headers.
2. Build env vars: `NOTION_TOKEN`, `NOTION_BOOKS_DB`, `NOTION_POSTS_DB`.
   (Node is pinned to 22.23.4 via `.nvmrc`; Astro requires at least that version.)
3. Push to the connected branch → Cloudflare builds and deploys.

## Rebuild when Notion changes (event-driven)

Content edits in Notion don't touch git, so a **Deploy Hook** rebuilds the site.

1. **Create the Deploy Hook.** CF Pages → your project → **Settings → Builds &
   deployments → Deploy hooks → Add** → name it, pick the production branch →
   copy the URL. Treat this URL as a secret (anyone with it can trigger builds).
2. **Wire a Notion automation to it — in BOTH databases.** Both `Posts` and
   `Books` have a `Published` checkbox. In each: **•••  → Automations → New
   automation**:
   - **Trigger:** `Published` **is set to** checked. (Gate on this explicit
     signal — do NOT trigger on "any edit", or Notion fires on every autosave and
     you get a rebuild storm.)
   - **Action:** **Send webhook** → paste the **same** Deploy Hook URL, method
     `POST`. No body or headers needed — the hook ignores them.

   One hook, two automations (Posts + Books). Any trigger rebuilds the whole site
   (the build re-pulls both databases).
3. **For editing already-published content** (e.g. fixing a note without touching
   a property): property automations don't fire on page-body edits, so rebuild
   manually — `curl -X POST "<hook-url>"`, or CF Pages → Deployments → **Create
   deployment**, or toggle `Published` off/on.

Requires Notion **automations** (paid plans). If unavailable, fall back to a cron
(GitHub Action or CF cron trigger) that `POST`s the Deploy Hook every ~30–60 min.

`npm run build` clears the content cache with `--force`. The read-only adapter
reads current publication flags and page blocks rather than trusting only
`last_edited_time`, and refreshes expiring media source URLs. Image and cover
caches are separate from the content snapshot.


## Build safety and images

- The Books and Posts loaders share a request schedule under Notion's rate limit.
  A failed page render fails the build rather than publishing an empty page.
- The local read-only Notion adapter uses the current data-source API and reads
  only explicitly published pages. It leaves image fetching to article rendering,
  where emitted static WebP files can be registered correctly. HEIC uploads
  use a build-only WASM decoder when the native Sharp binary lacks HEVC support;
  HEIC container dimensions are read with Sharp, not a tile-header sniffer.
- Remote image inputs are restricted in `astro.config.mjs` and `src/lib/remote.ts`.
  Add a new trusted image host deliberately to both if needed. A build rejects
  missing local images, inline event handlers, credential-like strings and
  expiring image URLs.
- `scripts/verify-build.mjs` hashes the actual inline scripts and writes the
  production CSP to `dist/_headers`. Cloudflare applies it on deployment; Astro
  preview does not apply `_headers`. The browser suite tests the CSP explicitly.
- Keep `.env*` files out of git. Only `.env.example` is tracked. Deploy hooks are
  credentials too; never paste them into public content or committed scripts.
- The one-off `add-books-published.mjs` requires `--publish-existing`, and does
  nothing if the checkbox already exists. It must not republish private drafts.
- `Published` controls generated pages, not checked-in `public/` files or old
  deployments. Anything under `public/` remains directly downloadable.

See `docs/REPOSITORY-REVIEW.md` for findings, remaining advisories and validation,
and `docs/REVIEW-DECISIONS.md` for the design choices and alternatives.


## Framework and CMS compatibility

The site now uses patched Astro 7 and Zod 4. The old `notion-astro-loader`
package was removed because it only supported Astro 4/5. Its replacement is the
read-only adapter in `src/lib/notion-loader.ts`, with explicit schemas in
`src/lib/notion-schema.ts`. Database IDs, property names, titles and URL slugs
have not changed. A database must contain exactly one data source; ambiguous
sources fail the build instead of publishing the wrong content.

The `@astrojs/astro2tsx` development binding is temporarily pinned to 0.1.5:
0.1.6 returned undefined conversion exports during verification. Recheck this
pin when a working replacement is released. Do not remove template checking.

Critical-fix details and current dependency validation are in `docs/CRITICAL-FIXES.md`.

## Review verification

The independent-review results are in `docs/SWARM-REVIEW.md`. Browser checks run
Chromium and Safari/WebKit (`npx playwright install chromium webkit` on a new
machine, then `npm run test:e2e` after a build). The suite presents an HTTPS
origin for the complete production-CSP check; ordinary preview stays local HTTP.
Generated content heading IDs use a `content-` prefix; matching in-content
fragment links are rewritten. Existing page route URLs are unchanged. Equations
use restricted native MathML rather than a second visual HTML math tree.

Long legacy migrations create drafts first and publish after all body chunks
succeed. If both appending and archival fail, review/remove the remaining draft
before retrying; the title-based migration does not silently overwrite drafts.
