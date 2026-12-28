# Progress

Read this first in a new session, then ARCHITECTURE.md and DEVELOPMENT_PLAN.md.

## Now
- Phases 1 to 6 are merged and run on staging: https://opencourt-staging.opencourt-il.workers.dev
- Turnstile is on for staging (widget `opencourt-staging`, keys set as secrets on 26 December 2026). An automated browser was refused and nothing was stored. A person has not passed it yet.
- An independent review on 27 December 2026 found 24 problems. They are fixed and merged (pull request 12), with four rules approved by the owner: free cancellation when placed late or when a game was moved, at most four guests per phone, and coming places freed on freeze or suspension.
- **No history will be moved from Google Sheets** (owner's decision, 26 December 2026). The new site starts clean and the sheet stays as an archive. No import tool is needed.
- The live site still uses Google Sheets. The parts of the home page that need our own server stay hidden there.
- **Launch has started.** `opencourt.co.il` (registered at LiveDNS) is active on Cloudflare since 28 December 2026 and shows the Worker `opencourt-production`, which always redirects to https. `/api/health` there reports production, accounts and robot check on. The address has not been announced: players still sign up on the present site.
- The database `opencourt-production` exists, with the tables of migrations 0001 to 0008. On 28 December 2026 the owner had the 2 accounts (both super administrators) and all 52 games copied into it from staging; sessions, the staging log and one announcement were not copied. All copied games have no place set. The Turnstile widget `opencourt-production` exists.
- **Branches:** `stg` is for development and builds staging. `main` builds the Worker `opencourt-production`, and still feeds GitHub Pages. Moving `stg` to `main` is a release and needs the owner's approval.
- The nightly job published weekly games on staging by itself on 28 December 2026.
- The Google Sheet does nothing besides registration (owner, 28 December 2026).
- Not built: reminders, email and preferences. Email needs the domain first.

## Next steps (each needs approval)
0. Blog posts: `0009_posts.sql` is applied to staging. Apply it to production, after approval, before the release to `main`.
1. The owner signed in on the new domain (28 December 2026). She stops sign-up in the sheet herself once told that everything is ready.
2. Decide the date of the switch. Sign-up for the games of 3 January 2027 opens on the new site on 2 January at 20:00 Israel time. If the present site also takes names for them, there will be two lists.
3. Rehearse a restore on staging with Time Travel.

## Tests run (28 December 2026, branch `platform/blog-posts`)

| Suite | Result |
|---|---|
| Type check | pass |
| Unit, API and database (Vitest, local D1) | 232 of 232 |
| Browser (Playwright, Chromium, desktop and 360 px) | 58 of 58 |
| `wrangler deploy --dry-run`, staging and production | pass |

Five rules were broken on purpose (13th player, queue jump, late return of an entry, pass window, a moderator promoting). Tests failed each time, as they should.

**Measured on staging before Phase 3:** most requests use 3 to 8 ms of CPU, the Google callback 74 ms, some signed-out account checks 17 to 20 ms. The free plan allows 10 ms. Signed-out checks no longer load the login library; measure again after the merge.

**Not tested:**
- Signing up and cancelling on the real staging site: it has no registrations yet
- The live Apps Script service, on purpose
- The Rubik web font. Safari itself: only its engine (WebKit) and Firefox are tested, on GitHub, for the public pages and the look of the administration area
- A person passing the real Turnstile check, and a restore on Cloudflare
- The AI update workflow end to end after its file filter changed

## Waiting for the owner
1. Approval of the release steps above.
2. How to measure football demand on the live site before the move: a Google Form, or wait for the new site.
3. Before launch: a choice in `/admin` > settings of when old details are deleted, and approval of each step in DEPLOYMENT.md, section 2.

## Next
Launch, following DEPLOYMENT.md section 2.

## Things to know
- Posts written in `/admin` live in the table `posts` and are added after the built-in ones from `js/content.js`. A row with id `builtin-N` replaces the wording of built-in post N. Links use these numbers: never reorder or remove built-in posts.
- Once a section was edited in `/admin`, changes to its text in `index.html` or `js/content.js` no longer show on our own server.
- `build.mjs` stops with a clear message if the sign-up URL or its check in `js/app.js` changes, or if a page uses an inline handler such as `onclick`. Fix the cause; do not remove the check.
- New top-level public folders must be added to `PUBLIC_DIRS` in `build.mjs`.
- GitHub Pages may process Markdown with Jekyll. Avoid double curly braces in `.md` files.
- `@playwright/test` is pinned to 1.63.0 to match the browser in the development environment.
- API tests use a real local D1 database. Browser tests rebuild theirs in `platform/tests/e2e/prepare.mjs`.
- New administrative routes must be added to the `ROUTES` table in `platform/tests/accounts.test.ts` or `games.test.ts`.
