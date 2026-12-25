# Progress

Read this first in a new session, then ARCHITECTURE.md and DEVELOPMENT_PLAN.md.

## Now
- **Phase 1:** pull request 1, branch `platform/phase-1`. Not merged.
- **Phase 2:** branch `platform/phase-2`, built on top of phase 1. Accounts stay off until the database and secrets exist.
- **Blog post on injuries:** pull request 2, branch `content/blog-injuries`. Merging publishes it.
- Nothing is deployed to Cloudflare. The live site is unchanged.

## Tests run (25 December 2026)

| Suite | Result |
|---|---|
| Type check | pass |
| Unit, API and database (Vitest, local D1) | 99 of 99 |
| Browser (Playwright, Chromium, desktop and 360 px) | 26 of 26 |
| `wrangler deploy --dry-run`, staging and production | pass |

**Not tested:**
- A real Cloudflare deployment, including CPU time and rate limits there
- A real Google login (tests use a fake Google answer)
- The live Apps Script service, on purpose
- The Rubik web font, Safari and Firefox
- The AI update workflow end to end after its file filter changed

## Waiting for the owner
1. Merge pull request 1, then the Phase 2 pull request.
2. Connect staging: DEPLOYMENT.md, section 1. Then turn on accounts: section 3.
3. The decisions about participation tracks at the end of DEVELOPMENT_PLAN.md.
4. Before Phase 3 migration: the Apps Script source, and the sheet's column names with **no personal data**.

## Next
Phase 3: events, registration, waiting list, then participation tracks.

## Things to know
- `build.mjs` stops with a clear message if the sign-up URL or its check in `js/app.js` changes, or if a page uses an inline handler such as `onclick`. Fix the cause; do not remove the check.
- New top-level public folders must be added to `PUBLIC_DIRS` in `build.mjs`.
- GitHub Pages may process Markdown with Jekyll. Avoid double curly braces in `.md` files.
- `@playwright/test` is pinned to 1.63.0 to match the browser in the development environment.
- The public home page has no link to `/account` yet. Add it when accounts open.
- API tests use a real local D1 database. Browser tests rebuild theirs in `platform/tests/e2e/prepare.mjs`.
- New administrative routes must be added to the `ROUTES` table in `platform/tests/accounts.test.ts`.
