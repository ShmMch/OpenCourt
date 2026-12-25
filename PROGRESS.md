# Progress

Read this first in a new session, then ARCHITECTURE.md and DEVELOPMENT_PLAN.md.

## Now
- Phases 1 and 2 and the injuries post are merged. The live GitHub Pages site changed only by the new post.
- **Cloudflare:** free address `opencourt-il.workers.dev` and the database `opencourt-staging` (migration `0001` applied, no rows) exist. The staging Worker is not connected yet.
- Planned domain: `opencourt.co.il`, bought by the owner from an Israeli registrar. Not bought yet.

## Tests run (25 December 2026)

| Suite | Result |
|---|---|
| Type check | pass |
| Unit, API and database (Vitest, local D1) | 99 of 99 |
| Browser (Playwright, Chromium, desktop and 360 px) | 26 of 26 |
| `wrangler deploy --dry-run`, staging and production | pass |

**Not tested:**
- A real deployment of the Worker, including CPU time and rate limits there
- A real Google login (tests use a fake Google answer)
- The live Apps Script service, on purpose
- The Rubik web font, Safari and Firefox
- The AI update workflow end to end after its file filter changed

## Waiting for the owner
1. Connect the repository in Cloudflare: DEPLOYMENT.md, section 1.
2. Then turn on accounts: section 3, steps 2 and 3.
3. Before Phase 3 migration: the Apps Script source, and the sheet's column names with **no personal data**.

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
