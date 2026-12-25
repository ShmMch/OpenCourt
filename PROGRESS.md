# Progress

Read this first in a new session, then ARCHITECTURE.md and DEVELOPMENT_PLAN.md.

## Now
- Phases 1 to 3 are merged and run on staging: https://opencourt-staging.opencourt-il.workers.dev . The owner signed in with Google and is super administrator. The Google Sheets import tool is not built; it needs the Apps Script source.
- The branch `platform/weekly-games` adds weekly games (each published by the nightly job a week before) and a football card that measures demand.
- The football card is hidden on the live site, because only our own server can count. There are no football games yet.
- The live site still uses Google Sheets. Phase 3 adds code paths to `js/app.js` that run only against our own server.
- Planned domain: `opencourt.co.il`, bought by the owner from an Israeli registrar. Not bought yet.

## Release order for this branch (each step needs approval)
1. Apply `0003_weekly_games.sql` and `0004_interest.sql` to the staging database.
2. Merge. Staging updates itself; the live site gets the hidden card, with no visible change.

## Tests run (25 December 2026)

| Suite | Result |
|---|---|
| Type check | pass |
| Unit, API and database (Vitest, local D1) | 168 of 168 |
| Browser (Playwright, Chromium, desktop and 360 px) | 38 of 38 |
| `wrangler deploy --dry-run`, staging and production | pass |

Five rules were broken on purpose (13th player, queue jump, late return of an entry, pass window, a moderator promoting). Tests failed each time, as they should.

**Measured on staging before Phase 3:** most requests use 3 to 8 ms of CPU, the Google callback 74 ms, some signed-out account checks 17 to 20 ms. The free plan allows 10 ms. Signed-out checks no longer load the login library; measure again after the merge.

**Not tested:**
- Creating a game and signing up on the real staging site; the nightly publishing job on Cloudflare
- The live Apps Script service, on purpose
- The Rubik web font, Safari and Firefox
- The AI update workflow end to end after its file filter changed

## Waiting for the owner
1. Approval of the two release steps above.
2. How to measure football demand on the live site before the move: a Google Form, or wait for the new site.
2. Before moving the real data: the Apps Script source, and the sheet's column names with **no personal data**.
3. Before launch: Turnstile (needs a Cloudflare widget), and how long to keep names and phones of past games.

## Next
Import tool when the source arrives, then Phase 4: management messages and notifications.

## Things to know
- `build.mjs` stops with a clear message if the sign-up URL or its check in `js/app.js` changes, or if a page uses an inline handler such as `onclick`. Fix the cause; do not remove the check.
- New top-level public folders must be added to `PUBLIC_DIRS` in `build.mjs`.
- GitHub Pages may process Markdown with Jekyll. Avoid double curly braces in `.md` files.
- `@playwright/test` is pinned to 1.63.0 to match the browser in the development environment.
- The public home page has no link to `/account` yet. Add it when accounts open.
- API tests use a real local D1 database. Browser tests rebuild theirs in `platform/tests/e2e/prepare.mjs`.
- New administrative routes must be added to the `ROUTES` table in `platform/tests/accounts.test.ts` or `games.test.ts`.
