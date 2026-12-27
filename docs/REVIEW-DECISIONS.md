# Review decision log

Running log for the repository review. Each entry records a choice not specified in the request and the alternatives considered.

| Decision | Chosen direction and reason | Alternatives considered |
| --- | --- | --- |
| Visual scope | Preserve the warm-paper/warm-ink palette, typography, section accents and bookshelf. This is an existing personal identity, not a greenfield redesign. Prioritize usable, accessible behavior. | Full visual redesign; a new palette/font system; replacing the shelf with a generic card layout. |
| Theme preference | Preserve the shipped system-preference default and manual override; keep native controls in the active color scheme. | Force dark mode (older PRODUCT.md wording); force light mode; remove the toggle. |
| Search feedback | Use quiet inline loading, empty and failure messages with retry, not overlays. Keep previous results only while clearly marked as loading. | Skeleton cards; modal errors; silently retaining stale results; full-page reloads. |
| Search clearing | Restore the browser's native clear affordance and fully reset empty/error states when the query is cleared. | Custom clear icon/button; hide the native affordance; retain old search guidance. |
| Touch controls | Enlarge standalone controls to 44px without increasing icon sizes. Keep inline prose links natural. | Enlarging all text; invisible overlapping hit areas; retain compact desktop-only targets. |
| Progressive enhancement | Keep navigation and cover grids available without JavaScript; enhance to shelf only when its script is ready. | Hide content until scripts load; require JavaScript; delete the shelf. |
| Quote treatment | Use a quiet full outline and background tint rather than a colored side stripe. | Plain indented text; larger decorative quotation marks; existing colored left border. |
| Shelf motion | Retain the hinged book turn, but allocate its width immediately and animate only the transform. Avoid repeated layout work during a 750ms width/margin animation. | Remove all shelf motion; keep width/margin transitions; rewrite the entire shelf using absolute positioning. |
| Mobile book pages | Stack the small cover above the title on narrow screens so long titles get the full width. | Keep a cramped two-column header; hide covers; introduce a horizontal carousel. |
| Search relevance | Index titles and authors with higher weight while continuing to exclude navigation and recommendation noise. | Body-only search; a separate author filter; a hosted search service. |
| Cover failure | Show the existing title board if a cover cannot be downloaded. No visitor-side OpenLibrary fallback. | Hotlink slow third-party covers; broken image icon; remove books missing covers. |
| Fonts | Keep Inter and Space Mono, ship Latin font subsets, use system fallbacks for other scripts. | New typefaces; full multi-script font bundles on every page; system fonts only. |
| Filtering | Keep the native select and explicit clear action; serialize tags as JSON and use an empty selection for “all.” | Custom combobox; chip cloud; comma-separated values that cannot represent commas in tags. |
| Security UX | Fail the build if a CMS page is incomplete or an image URL is expiring; do not present a broken published page as success. | Silently publish an empty article; retain expiring images; fall back to stale content without telling the owner. |
| HEIC uploads | Decode existing iPhone HEIC uploads to WebP at build time using a portable WASM fallback; no decoder ships to the browser. | Ask the author to manually convert every upload; serve HEIC directly (poor browser coverage); require system-installed HEVC codecs on Cloudflare. |
| Dependency updates | Patch build tooling and image/parser dependencies with tests; retain Astro 5 for now because the CMS loader only declares Astro 4/5 support. Report remaining advisories rather than forcing incompatible major upgrades. | Force-upgrade Astro and Zod; suppress audit warnings; replace the CMS integration in the same pass. |
| Security policy | Generate hashes for the actual inline scripts and allow WebAssembly for Pagefind. Retain inline styles for the current variable-driven shelf. | Allow all inline scripts; block inline styling and rewrite every shelf style; use a nonce without a runtime server. |
| Photo descriptions | Preserve any author-supplied alternative text and visible captions. Use empty alt text for captionless image blocks rather than inventing scene descriptions; meaningful descriptions still need an author content pass. | Guess descriptions from filenames; repeat “image” for every photo; let screen readers announce signed filenames. |
| Print | Force readable light-theme tokens, keep book grids and hide shelf controls and motion when printing. | Print the dark theme unchanged; print only spines; hide the whole reading list. |

## Critical-fix follow-up

The later request to prioritize critical fixes supersedes the earlier decision to defer the framework migration.

| Decision | Chosen direction and reason | Alternatives considered |
| --- | --- | --- |
| Supported framework migration | Upgrade to patched Astro 7 and Zod 4; replace the incompatible CMS loader with a small read-only adapter using the current Notion SDK. Retain the same databases, renderer, content contract and URLs. | Force incompatible peer dependencies; suppress advisories; leave Astro 5 installed; replace Notion as the CMS. |
| CMS snapshot integrity | Validate and render a complete published snapshot before committing cache changes. Fail on ambiguous database sources or incomplete API results. | Clear the cache first; silently skip failed pages; guess which of multiple data sources to publish. |
| Checker compatibility | Pin the checker-only `@astrojs/astro2tsx` binding to 0.1.5 because 0.1.6 exposes undefined conversion exports in the tested environment. Keep the patched application framework. | Skip template checking; downgrade Astro; edit installed package code; accept a false-success checker. |
| Visual scope of critical fixes | No new visual redesign. Preserve the previously reviewed UI and rerun its browser/accessibility tests against the upgraded framework. | Bundle another design pass with the security migration; replace frontend components unnecessarily. |
| Cover redirect boundary | Permit only Internet Archive cover-image namespaces used by OpenLibrary, verified on a cold cache. Retain per-hop validation and transfer limits. | Disable redirect checks; allow arbitrary archive downloads; accept title-board-only output as a successful migration. |

## Independent-review follow-up

| Decision | Chosen direction and reason | Alternatives considered |
| --- | --- | --- |
| Selected-book continuity | When switching from shelf to grid, bring the book currently named in the URL into view, using the existing arrival behavior and respecting filtering. | Reset to the first grid row; clear the selected book; add a separate “find selected book” control. |
| Review scope | Apply reproduced behavior/security fixes and keep the established visual system. Do not redesign components in response to a reviewer preference or patch an unverified hypothesis. | Accept every reviewer suggestion; add another redesign; fix speculative codec behavior without a suitable fixture. |
| External article images | Preserve unsigned external HTTPS images, but reject unsafe rewritten sources and known temporary-credential conventions. Keep rendering and release checks on one shared policy. | Reject every external host; silently drop affected images; allow arbitrary signed URLs; maintain two independent regex policies. |
| Keyboard continuity | Return focus to the query before hiding retry, and to main content when going back to the top. URL/history failures must not interrupt search or shelf keyboard navigation. | Leave focus on a hidden/inert button; focus the first result automatically; make successful history writes mandatory for UI changes. |
| Filter-driven book selection | Automatically open an eligible book without treating that as an explicit visitor selection or adding `book` to a tag-only URL. | Smooth-scroll and rewrite the URL on initial filtering; track a separate “first filter” flag; stop automatically describing a book. |
| Equation rendering | Render KaTeX's MathML-only output and preserve a restricted MathML tag/attribute set. Modern browsers supply native math layout, without unsafe inline style/SVG exceptions or an extra font bundle. | Drop equations; expose raw TeX; allow KaTeX's full inline-style/SVG output and ship its CSS/fonts. |
| Content heading IDs | Namespace generated headings and rewrite matching in-content fragment links, avoiding application-control IDs. Page route URLs are unchanged; generated heading fragment IDs change. | Maintain an expanding reserved-ID list; remove heading anchors; allow collisions with UI controls. |
