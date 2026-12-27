# Repository review

**Final independent-review follow-up:** see [SWARM-REVIEW.md](SWARM-REVIEW.md) for reproduced findings, final checks and commit/push scope. Statements below about no commit/deployment describe the earlier review stage.

**Critical-fix follow-up:** the four advisories left after this first pass were subsequently addressed by the Astro 7/Zod 4/CMS-adapter migration. See [CRITICAL-FIXES.md](CRITICAL-FIXES.md) for the current results. Earlier measurements below describe the initial pass.

Scope: all tracked application routes, components, browser scripts, content and image utilities, setup/migration scripts, dependencies, public assets and deployment configuration. Generated output and ignored local configuration were checked where relevant. No Notion database was modified, no deployment was triggered and no git commit was made.

## Fixed findings

### P1: Static articles could expose expiring image URLs or broken image endpoints

The CMS renderer was trying to load an image service from an already-disposed Vite content-sync runner. A subsequent issue meant runtime `/_image` requests were not emitted as static assets. Notion's fallback put signed S3 image URLs in public HTML. Those URLs grant temporary object access; this was not evidence of a leaked Notion API token.

The service and native image dependency are loaded eagerly, image requests are registered during page rendering, and the final output gate rejects expired/signed image links and missing local assets. Existing HEIC uploads also needed a portable HEVC decoder. The build now converts them to WebP and reads full-container dimensions instead of HEIC tile dimensions. All processing is build-only.

### P1: Failed CMS renders could silently become empty published pages

The upstream renderer catches failures, logs them and returns `undefined`. Concurrent page requests also hit Notion's rate limit during review. Requests now share a paced schedule across both databases; incomplete renders fail the build. Unpublished cache entries are removed after sync.

### P1: Dependencies and HTML output needed stronger defenses

- Patched compatible dependencies and explicitly tested parser, selector, image and bundler overrides.
- Sanitized rendered HTML at the final output boundary; executable tags, event handlers and unsafe URL schemes are removed. Prose, links, images and captions are retained.
- Added HTTPS input-host validation, redirect checks, time limits and byte limits to cover downloads.
- Generated script-hash CSP, anti-framing, MIME-sniffing, referrer and permissions policies for Cloudflare Pages.
- Added a build-output credential scan. No current integration token was found in tracked files or git history; a token-shaped added-line scan also returned zero matches. This is not a guarantee that no historical secret of any kind exists.
- Broadened ignored environment-file patterns while keeping `.env.example` trackable.

### P1/P2: Search state, relevance and recovery

Clearing an empty search left its guidance visible. Slow responses could race with later searches, failure had no explicit retry, and Enter could not retry a failed query. Titles and authors were excluded from full-text search, leaving some short/empty-note books effectively unfindable.

Search now uses request revisions, explicit loading/empty/error/reset states, a timeout and retry action. It supports query restoration and IME input, validates result URLs, preserves only safe highlight markup, and indexes titles/authors with higher weight. Native search clearing is restored.

### P2: Book filters and content edge cases

- JSON tag arrays replace comma-delimited strings, so a comma is part of a tag, not a separator. A literal `all` tag no longer conflicts with the all-books selection.
- Filters update counts and synchronize with the URL; clear returns focus to the select.
- Every slug collision is resolved, including collisions involving suffixed titles. Development slug maps refresh rather than remaining stale forever.
- Invalid dates no longer throw during formatting. Progress and ratings are clamped, zero progress is visible, and ISBNs are structurally validated.
- Entity-only markup is not counted as a note. Note summaries and read-time calculations are cached per entry/content version.

### P2: Accessibility, responsive behavior and progressive enhancement

- Existing colors, type, section identity and the bookshelf were preserved.
- Standalone controls have 44px targets. Mobile book headers stack, long titles wrap, and metadata can reflow.
- Navigation remains available without JavaScript. Book grids remain available if shelf setup fails. Inactive utility buttons are not keyboard stops.
- Print uses readable light tokens and the cover grid, not interactive spines.
- Shelf width/margin no longer animate on every frame; the hinged transform is retained.
- CMS images receive an explicit alternative-text attribute if omitted. Author-supplied alternatives and visible captions are preserved. **Meaningful descriptions for captionless documentary photos still require an author content pass.** An automated accessibility pass does not establish that a photograph is adequately described.

### P2: Maintenance scripts and photo privacy

- New Books databases include the `Published` property required by the loader.
- Setup refuses to create duplicate databases when IDs are already configured.
- The blanket publication migration is opt-in and does not override an existing publication checkbox.
- Markdown migration joins multi-part titles, scopes post identity by section, remembers newly created titles and archives incomplete page creations before failing. A missing legacy content directory is an error, not a false successful migration.
- Small JPEGs no longer bypass metadata removal. Two existing book images had embedded metadata and were cleaned. Other source photos were left unchanged.

## Performance changes

- Remote article images become bounded, local WebP assets; HEIC is never sent to a visitor's browser.
- Cover failures use title boards rather than slow visitor-side third-party requests.
- Content-addressed images, scripts and styles receive immutable cache headers; the stable Pagefind bootstrap revalidates after deployment.
- Latin font subsets retain the site's existing font identity without emitting unused multi-script faces.
- Build-time note summaries and page-count misses are cached.
- Shelf interaction no longer runs a width/margin layout animation for 750ms.

Local measurements and final command results are recorded below after validation. They are not field Core Web Vitals or a production latency guarantee. Safe request pacing can make a cold build slower while preventing incomplete content.

## Dependency advisories remaining after the initial pass (subsequently addressed)

The audit was reduced from **29 (including 2 critical)** to **4: 1 critical, 2 high, 1 low**. Remaining package groups are Astro, Zod, zod-to-ts and notion-astro-loader. There is no compatible automatic fix within this Astro 5/CMS-loader combination; the loader only declares Astro 4/5 support and its schemas depend on Astro's Zod integration.

That separate, tested migration of the CMS integration and framework has now been implemented; see `CRITICAL-FIXES.md`. Do not use `npm audit fix --force` as a substitute. Static deployment has no live Astro image endpoint or server islands, and native Sharp was patched, but these were open issues at the end of the first pass, not a clean audit. Keep development/preview bound to localhost and do not treat this review as security certification.

## Operational limits

- Deploy with `npm run build`, not bare `astro build`, to run the search and output-security gates.
- Cloudflare `_headers` rules are tested by injecting them in the browser suite; validate their actual presence after deployment as well.
- The upstream loader can log failed fetches for legacy site-hosted images. The renderer localizes those files from `public/`; final verification must still pass. A warning is not a waiver for missing assets.
- Publication changes do not revoke checked-in public assets, browser caches, cached covers or historical deployments.
- The WASM HEIC decoder adds build work and dependency maintenance, not browser payload.

## Verified results

- `npm test`: **20 passed**, covering sanitization, dates, slug collisions, ISBNs/numeric bounds, request pacing, render failure/privacy guards, redirect/size checks, native and HEIC transforms, credential checks and CSP generation.
- `npm run test:e2e`: **13 passed** in Chromium, covering search reset/races/retry/title/author matching, native navigation without JavaScript, narrow-screen overflow, print fallback, view/filter synchronization, comma-containing and literal `all` tags, keyboard menu behavior, CSP and automated accessibility checks across representative routes in both themes.
- `astro check --noSync`: **0 errors, 0 warnings, 0 hints**. A full content-synced check was also clean during implementation.
- Static output verification: **78 pages, 352 image references**, no missing local image references or expiring image URLs; CSP generated with **4 inline-script hashes**.
- Pagefind: **71 indexed content pages**, versus **57** before titles and authors were indexed.
- Image processing log: **31 source images, approximately 232.2 MB → 11.4 MB**, about **95% smaller**. This is an aggregate asset-size comparison, not a claim that a page initially downloads all 31 images or that page latency improves by 95%.
- Source JPEG metadata check: **49 checked, 0 retaining EXIF/XMP/IPTC** after cleanup. No claim is made about unknown textual or visual personal information in photographs.
- Cold build with image work and paced CMS requests took about **102 seconds** in this environment. The earlier 45-second build was missing static remote images and tolerated render failures, so those durations do not represent equivalent output.

Screenshots were generated for desktop home/readings and a 375px mobile book page. Browser tests do not replace manual screen-reader testing, an author photo-description pass, real-device performance profiling or post-deployment header verification.

### Local mobile lab snapshot

Reproducible with `npm run measure:performance` against preview. Method and raw
results are saved in `docs/performance-lab.json`: fresh cache, 375×812 Chromium,
80ms simulated latency, 1.6Mbps download, 4× CPU slowdown and reduced motion.
These are single local runs, not production or before/after latency benchmarks.

| Route | FCP | LCP | CLS | Transferred | Third-party requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 416ms | 416ms | 0.0176 | 289KB | 0 |
| Readings | 740ms | 1320ms | 0.0018 | 326KB | 0 |
| Tbilisi travel article | 404ms | 404ms | 0.0026 | 354KB | 0 |

The local `.env` permissions were also restricted to owner read/write (0600);
setup instructions and the setup script preserve that protection going forward.
