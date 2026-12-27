# Independent review follow-up

Date: 2026-12-27. This is the final review of the repository-wide improvements and framework/CMS migration. The earlier review documents describe their respective stages, before this commit/push.

## Method

Three read-only reviewers examined separate security/output, browser/UX and content/maintenance areas in a sanitized repository snapshot. Environment files, credentials, private CMS caches and generated output were excluded. Claude initially required renewed authentication, so an isolated, updated OpenCode runner completed the first three reviews. After the owner signed in, three additional Claude reviewers completed focused reviews of the fixed snapshot.

Reviewers could read/search files, not change the repository or execute commands. Findings were independently checked in the working repository. Tests and final release verification were run by the primary agent, not attributed to the reviewers.

## Reproduced and fixed

| Finding | Fix and regression evidence |
| --- | --- |
| Switching from shelf to grid lost the selected book | Reuse selected-card restoration on view changes, reading the current `book` URL parameter. The new Playwright test failed before the change and passed afterward. |
| Legacy image unwrapping could introduce an unsafe URL after sanitization | Validate the unwrapped source and the final rewritten image URL. Reject protocol-relative, HTTP, executable, backslash/control-character and URL-userinfo sources. Direct image-adapter and final-render tests cover the boundary. |
| Known non-S3 image credentials could reach HTML | Share detection of common AWS, Google, Azure/CloudFront-style signature and token parameter names between rendering and the output gate. Tests cover `sig`, `X-Goog-Signature`, `auth` and `access_token`. This is detection of known conventions, not a claim that arbitrary secret parameter names can be recognized. |
| Mixed-case `_BLANK` links could retain explicit `rel="opener"` | Match the browser's case-insensitive special target and set `noopener noreferrer`. A regression reproduced the old unsafe relationship. |
| Dollar sequences could corrupt rewritten image attributes | Use a replacement callback instead of a replacement string. The regression checks both the preserved URL and exactly one `src` attribute; substring matching alone was insufficient. |
| YAML Date objects became non-ISO migration dates | Serialize actual Date objects with `toISOString()`, retaining timestamps. The integration test runs the real migration with temporary markdown files, a stub Notion client and network access disabled. No live Notion writes were performed. |
| Removing the global header rule silently omitted CSP | Fail output verification when the global `/*` rule is missing; accept normalized CRLF. A temporary build fixture proves the missing-rule case fails. |
| Archived-only publication defense was missing | Check both `archived` and `in_trash`. Correct the fixture so the archived test no longer passes solely because `in_trash` is true. This is defense in depth; it is not evidence that the live API returned archived private pages. |

## Additional Claude findings reproduced and fixed

- Digest-aware cache stores were skipping freshly rendered data when Notion's page timestamp was unchanged. Digests now include normalized data and rendered HTML; the mock store now models Astro's skip-on-equal-digest behavior.
- Long migrations now create drafts, append all chunks, then publish. Append/archival failures cannot expose a truncated page. If archival fails, the operator is told to review the remaining draft before retrying.
- Nonempty blocks that render to no HTML now fail **before** snapshot mutation. The regression uses a silent-empty renderer and verifies preservation of the previous store.
- Optional history updates cannot break search or shelf navigation; search URL updates are debounced. Fault-injection browser tests reproduced the old exceptions.
- Keyboard retry and back-to-top actions now move focus to a useful stable target before their controls disappear or become inert.
- Print styles no longer override hidden, filtered-out book sections.
- Initial/programmatic filtering no longer claims that the visitor selected a book or writes an unsolicited book query parameter.
- Content headings now use a content-only ID namespace, with matching in-content fragment links rewritten. They cannot take over application controls. Existing page route paths are unchanged.
- Equation output is MathML-only, preserved by a restricted sanitizer allowlist, without a duplicate KaTeX HTML tree or a dependency on stripped inline styles. Native browser rendering is covered separately.
- HEIC dimension reads use at most a 256KiB metadata prefix, honoring Range where available and cancelling the stream even when Range is ignored. This removes the duplicate **full** download; Astro still fetches the original for conversion. The streaming regression measured the old whole-file prefetch and the new bounded read.

## Findings not blindly applied

- **Rejected:** refusing empty `NOTION_BOOKS_DB`/`NOTION_POSTS_DB` values in setup. Empty placeholders are the documented first-time setup state, not proof that duplicate databases exist. Existing configured IDs still prevent duplicate setup.
- **Not reproduced:** retrying a failed search-module download. A new Playwright test demonstrates recovery without a reload; no speculative cache-busting change was added.
- **Not reproduced in the generated release:** the proposed failure of the 1800px article-image cap. All 31 emitted article images were inspected; none exceeded 1800px on the long edge.
- **Unverified follow-up:** HEIC orientation for a non-identity orientation fixture. The synthetic HEIC conversion test does not establish orientation correctness; no speculative pixel rotation was added. Equation sanitization was subsequently reproduced and fixed during the Claude pass.
- The installed Astro image implementation validates redirects against its allowlist. Its ordinary image-generation downloads are not the same as the cover downloader; the cover transfer/time caps should not be presented as universal Astro download caps.
- Child-page bodies are not rendered by the installed block renderer. No child-page publication leak was established.
- The broader secret scanner is not a guarantee for every file extension, attribute or arbitrary credential name; current release output and known credential conventions were checked.

## Validation

- Six focused independent reviews completed: three with the fallback runner, then three with authenticated Claude. Nineteen actionable findings were reproduced and addressed across the two passes; unverified claims and the incorrect setup suggestion were not blindly applied.
- Unit/integration tests: **56 passed**. The migration fixtures prohibit network access and use a stub client; no live Notion writes were made.
- Playwright: **52 passed** (**26 Chromium + 26 Safari/WebKit**). Coverage includes all generated content routes, unknown-route 404, search/retry/races, history-write failures, shelf keyboard navigation, selection continuity, theme persistence, print, native MathML, no-JavaScript navigation, narrow layouts, accessibility checks and production CSP.
- Safari initially failed the CSP test because the HTTP-only local preview was correctly upgraded to HTTPS. The fixture now presents an HTTPS browser origin and proxies transport to preview. **The production policy was not weakened.** Search-download retry passed in both engines without speculative cache-busting.
- Full checker on Node **22.23.4**: **0 errors, 0 warnings**.
- Final release: **78 HTML pages, 352 image references verified**, three inline-script hashes generated. One preceding attempt stopped on a transient S3 download failure; the retry passed without bypassing validation.
- Dependency audit: **0 vulnerabilities**.
- Staged-file credential scan: no current integration token or unexpected credential-shaped content outside intentional test fixtures; no environment file staged. Local .env permissions remain 0600.
- Commit/push is authorized by the owner and is the final delivery step. A push may trigger the existing Cloudflare Pages pipeline; production deployment is not independently verified by these local tests.

Current mobile lab measurements are in `performance-lab.json`: fresh-cache local Chromium, 375×812, 80ms simulated latency, 1.6Mbps down and 4× CPU slowdown. LCP was 412ms (home), 1316ms (readings) and 424ms (travel article), with no third-party requests on those routes. These are single local lab runs, not production measurements or a before/after latency guarantee.

## Scope and remaining owner work

The site's visual identity and authoring workflow remain unchanged. Taste/interaction choices and alternatives are in `REVIEW-DECISIONS.md`. Meaningful descriptions for captionless photographs remain an author content task. A clean advisory audit and automated browser/accessibility checks are not a security certification or proof that every possible interaction works.
