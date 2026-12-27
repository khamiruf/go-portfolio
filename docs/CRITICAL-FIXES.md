# Critical dependency fixes

**Final independent-review follow-up:** see [SWARM-REVIEW.md](SWARM-REVIEW.md) for reproduced findings, final checks and commit/push scope. Statements below about no commit/deployment describe the earlier review stage.

Follow-up to the repository review, prioritizing the remaining critical advisory.

## Changes

- Upgraded Astro **5.18.2 → 7.5.3**, with compatible RSS, sitemap and checker updates.
- Migrated to **Zod 4.6.7** and removed the Astro 4/5-only `notion-astro-loader`, its old SDK copy and the obsolete Zod-to-TypeScript dependency chain.
- Added a small read-only adapter for the current Notion SDK/data-source API. Existing database IDs and property names are unchanged; no Notion writes or content migrations are required.
- Kept the established Notion block renderer and normalized its older HAST element structure before applying current rehype plugins.
- Preserved shared request pacing and added atomic snapshot updates: API/schema/render failures cannot partially replace a complete cache. Private/deleted/trashed pages are removed on successful synchronization. Ambiguous multi-source databases fail explicitly.
- Deferred image work entirely to static page rendering, removing the old content-sync image-service lifecycle coupling and its legacy fetch warnings.
- Updated the custom image-service calls for Astro 7's logger-aware API. HEIC conversion stays build-only.
- Fixed an earlier cold-cache cover issue: OpenLibrary's Internet Archive redirects are accepted only for cover ZIP/image paths and the corresponding image extraction endpoint. Arbitrary archive downloads, unknown hosts, HTTP downgrades, credentials, private destinations and oversized responses remain blocked.
- Added `npm run audit:security`, which fails on high/critical dependency advisories.
- Raised the Node minimum and `.nvmrc` to **22.23.4**, as required by the patched framework.

## Development-tool compatibility pin

`@astrojs/astro2tsx@0.1.6` returned undefined conversion exports in the tested environment, making template checking fail. The checker-only binding is pinned to **0.1.5**, verified by the actual template checker. Astro remains on its patched release; no application security downgrade or installed-package editing was used. Revisit this pin when a working replacement is available.

## Regression coverage

Added tests for current data-source queries and publication filtering, title/rich-text normalization, italic rendering, nested blocks and pagination, absent/private/deleted pages, malformed metadata, atomic failures, ambiguous database sources and narrowly scoped cover redirects. Browser coverage now explicitly checks that a known book cover is present and decodes successfully, not just that a title-board fallback exists.

The pre-migration baseline contained **67 books, 9 posts and 78 HTML routes**. The first migrated build matched every captured page ID, title, status, publication flag, section and route. Final validation results follow below.

## Scope

No deployment or commit was made. The Notion integration was used for reads only. No visual redesign was added; the previously reviewed interface remains in place. A clean dependency audit is a known-advisory result, not a security certification or a guarantee against unknown flaws.

## Final validation

- Clean `npm ci`: passed without incompatible peer dependencies.
- `npm run audit:security`: **0 vulnerabilities**, resolving all four advisories left after the initial review.
- Unit/security tests: **28 passed**, including the new SDK, rich-text, pagination, snapshot-integrity and cover-redirect cases.
- Browser tests on Node **22.23.4**: **14 passed**, including CSP, both-theme accessibility checks and a decoded cover image.
- Full content-synced `npm run check` on Node **22.23.4**: **0 errors, 0 warnings, 0 hints**.
- Release build on Node **22.23.4**: **78 pages, 352 image references verified**, with no missing local image references or expiring image URLs; CSP generated with four inline-script hashes.
- Baseline comparison: all **67 books, 9 posts and 78 HTML routes** match the captured IDs, titles, statuses, publication flags, sections and route paths. Pagefind still indexes **71 content pages**.
- One release attempt correctly stopped on a transient S3 download failure. Retrying with fresh source URLs succeeded; output validation was not disabled or relaxed.

Node 22.23.4 was installed and exercised locally; the existing Node 24 environment was also used during development. No commit or deployment was made.
