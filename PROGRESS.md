# Progress

Read this first in a new session, then ARCHITECTURE.md and DEVELOPMENT_PLAN.md.

## Now
- Phases 1 to 4 are merged and run on staging: https://opencourt-staging.opencourt-il.workers.dev
- Phase 5 is on the branch `platform/content-reports`: administrators edit the questions and the community rules, and read reports on games, attendance and payments.
- **No history will be moved from Google Sheets** (owner's decision, 26 December 2026). The new site starts clean and the sheet stays as an archive. No import tool is needed.
- The live site still uses Google Sheets. The parts of the home page that need our own server stay hidden there.
- Planned domain: `opencourt.co.il`, bought by the owner from an Israeli registrar. Not bought yet.
- Not built: reminders, email and preferences. Email needs the domain first.

- Phase 6 is on the branch `platform/hardening`: robot check, removal of old details, backup file, accessibility, more browsers, launch plan.

## Release order (each step needs approval)
1. Apply `0006_content.sql`, merge phase 5.
2. Apply `0007_settings.sql`, merge phase 6.
3. Create a Turnstile widget and set its two keys on staging.
4. Rehearse a restore on staging with Time Travel.

## Tests run (26 December 2026)

| Suite | Result |
|---|---|
| Type check | pass |
| Unit, API and database (Vitest, local D1) | 209 of 209 |
| Browser (Playwright, Chromium, desktop and 360 px) | 48 of 48 |
| `wrangler deploy --dry-run`, staging and production | pass |

Five rules were broken on purpose (13th player, queue jump, late return of an entry, pass window, a moderator promoting). Tests failed each time, as they should.

**Measured on staging before Phase 3:** most requests use 3 to 8 ms of CPU, the Google callback 74 ms, some signed-out account checks 17 to 20 ms. The free plan allows 10 ms. Signed-out checks no longer load the login library; measure again after the merge.

**Not tested:**
- Creating a game and signing up on the real staging site; the nightly publishing job on Cloudflare
- The live Apps Script service, on purpose
- The Rubik web font. Safari itself: only its engine (WebKit) and Firefox are tested, on GitHub, for the public pages and the look of the administration area
- A real Turnstile widget, and a restore on Cloudflare
- The AI update workflow end to end after its file filter changed

## Waiting for the owner
1. Approval of the release steps above.
2. How to measure football demand on the live site before the move: a Google Form, or wait for the new site.
3. Does the Google Sheet do anything automatic besides registration, such as sending mail?
4. Before launch: the domain, a choice in `/admin` > settings of when old details are deleted, and approval of each step in DEPLOYMENT.md, section 2.

## Next
Launch, following DEPLOYMENT.md section 2.

## Things to know
- Once a section was edited in `/admin`, changes to its text in `index.html` or `js/content.js` no longer show on our own server.
- `build.mjs` stops with a clear message if the sign-up URL or its check in `js/app.js` changes, or if a page uses an inline handler such as `onclick`. Fix the cause; do not remove the check.
- New top-level public folders must be added to `PUBLIC_DIRS` in `build.mjs`.
- GitHub Pages may process Markdown with Jekyll. Avoid double curly braces in `.md` files.
- `@playwright/test` is pinned to 1.63.0 to match the browser in the development environment.
- The public home page has no link to `/account` yet. Add it when accounts open.
- API tests use a real local D1 database. Browser tests rebuild theirs in `platform/tests/e2e/prepare.mjs`.
- New administrative routes must be added to the `ROUTES` table in `platform/tests/accounts.test.ts` or `games.test.ts`.
