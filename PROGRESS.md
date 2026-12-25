# Progress

Read this first in a new session, then ARCHITECTURE.md and DEVELOPMENT_PLAN.md.

## Now
- **Phase 1 code is complete and tested. Nothing is deployed.** Branch: `platform/phase-1`.
- The live site is unchanged. No file it serves was edited.

## Tests run (25 December 2026, cloud development environment)

| Suite | Result |
|---|---|
| Type check | pass |
| Unit and API (Vitest) | 22 of 22 |
| Browser (Playwright, Chromium, desktop and 360 px) | 14 of 14 |
| `wrangler deploy --dry-run`, staging and production | pass |

**Not tested:**
- A real Cloudflare deployment (needs the owner's account)
- The live Apps Script service (tests replace it with fake answers on purpose)
- The Rubik web font (the environment blocks Google Fonts)
- Safari and Firefox
- The new GitHub Actions workflow, and the AI workflow end to end after its file filter changed (only the file list was checked)

## Waiting for the owner
1. Install the Claude GitHub App on the repository so the branch can be pushed.
2. Connect staging: DEPLOYMENT.md, section 1.
3. The four decisions at the end of DEVELOPMENT_PLAN.md.
4. Before Phase 3: the Apps Script source, and the sheet's column names with **no personal data**.

## Next
Phase 2, starting with the D1 schema and migrations, then roles and permission tests, then better-auth.

## Things to know
- `build.mjs` stops with a clear message if the sign-up URL or its check in `js/app.js` changes, or if a page uses an inline handler such as `onclick`. Fix the cause; do not remove the check.
- New top-level public folders must be added to `PUBLIC_DIRS` in `build.mjs`.
- GitHub Pages may process Markdown with Jekyll. Avoid double curly braces in `.md` files.
- `@playwright/test` is pinned to 1.63.0 to match the browser in the development environment.
