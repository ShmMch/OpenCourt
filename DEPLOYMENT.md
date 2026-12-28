# Deployment

Everything is done in the browser. Steps follow Cloudflare's documentation as of December 2026; button names may differ slightly.

| Worker | Built from | Sign-up data |
|---|---|---|
| `opencourt-staging` | `stg`, plus a preview per branch | Test games only; previews show demo games |
| `opencourt-production` | `main` only, no previews | Its own database, separate from staging |

**Branches** (owner's decision, 28 December 2026): development happens on `stg`. A release is a pull request from `stg` to `main`, merged only after the owner approves. Until the switch in section 2, merging to `main` also updates the present site on GitHub Pages.

The AI update workflow runs on the branch chosen when it is started, `main` by default. After it changes `main`, merge `main` back into `stg`.

## 1. Connect staging

1. Sign in at <https://dash.cloudflare.com>. The free plan is enough for Phase 1.
2. **Workers & Pages** > **Create** > import a Git repository. Give Cloudflare access to **OpenCourt only**.
3. Enter:

| Setting | Value |
|---|---|
| Worker name | `opencourt-staging` |
| Production branch | `stg` |
| Root directory | `platform` |
| Build command | `npm run build:staging` |
| Deploy command | `npx wrangler deploy --env staging` |
| Preview command | `npx wrangler preview --env staging` |

4. Under **Settings > Build > Branch control**, enable preview builds.
5. Database changes are **not** part of the build: its default token has no D1 permission. Claude applies each new file from `platform/migrations/` after approval, before the code that needs it is merged. With a token that has **D1: Edit**, `npm run migrate:staging` does the same.
6. Check `https://opencourt-staging.opencourt-il.workers.dev/api/health`. It should show `"env":"staging"`. The home page shows the games published in `/admin`.

Preview addresses are public, although search engines are told not to index them. They contain demo data only.

## 2. Launch (every step needs the owner's approval)

No history moves from Google Sheets. The new site starts empty, and the sheet stays as an archive.

**Prepare, with no effect on players**
1. Add `opencourt.co.il` to Cloudflare (done on 28 December 2026). The owner enters the two nameservers at LiveDNS: `kimora.ns.cloudflare.com` and `lennox.ns.cloudflare.com`.
2. Create the database `opencourt-production` and apply all files from `platform/migrations/`. Add it to `env.production` in `wrangler.jsonc`. Done on 28 December 2026.
3. Create a Turnstile widget for the domain. In Google, add a second OAuth client with the redirect address `https://opencourt.co.il/api/auth/callback/google`.
4. Create the Worker `opencourt-production`, built from `main`: as in section 1, with build command `npm run build:production`, deploy command `npx wrangler deploy --env production`, and **preview builds off**. Done on 28 December 2026, with the two robot check secrets. The four secrets for accounts (section 3) were added the same day.
5. Connect `opencourt.co.il` to the Worker now, before anyone knows the address (done on 28 December 2026). Google sign-in and the robot check work only on the address they were registered for, so nothing below works on `workers.dev`.
6. `https://opencourt.co.il/api/health` must show `"env":"production"`, `"accounts":true` and `"robotCheck":true`. Without the robot check production refuses every sign-up.
7. The owner signs in, becomes super administrator, appoints a second one, chooses when old details are deleted, creates the next games and downloads a first backup. Accounts from staging do not move.
8. Try a sign-up and a cancellation from a phone, with made-up details.
9. Settle the Cloudflare plan. The free plan allows 10 ms of CPU for a request, and signing in with Google was measured at 50 to 75 ms. It has not failed on staging, but Cloudflare may refuse such requests. The paid plan costs 5 USD a month and is the owner's decision.
10. Find out from the owner how sign-up is paused in the Google service, and check that the page then says so.

**Switch, between two games, when no registration is open**
1. Pause sign-up in the Google service. Pages that are already open keep talking to it, so changing the site is not enough.
2. Point GitHub Pages at a separate branch, `gh-pages`, that holds only a page sending visitors to the new address. **Do not put that page in `main`:** the new site is built from the files in the root of `main`, and every later build would fail.
3. Post the new address in the WhatsApp group.

**If something goes wrong:** point GitHub Pages back at `main` and un-pause the Google service. The old sign-up then works again. Names registered on the new site must be copied by hand from the player export.

Later releases: review staging, then open a pull request from `stg` to `main`. New files in `platform/migrations/` are applied to the production database first, after approval.

## 3. Turn on accounts (staging)

Until this is done the site works normally and `/account` says accounts are not open yet.

1. **Database.** Done on 25 December 2026: `opencourt-staging` exists, holds the empty tables of migration `0001`, and is configured in `platform/wrangler.jsonc`.
2. **Google login.** At <https://console.cloud.google.com> create a project, fill in the consent screen (audience **External**) and publish it. Then create an OAuth client of type **Web application** with this redirect address:

   `https://opencourt-staging.opencourt-il.workers.dev/api/auth/callback/google`
3. **Secrets.** In the `opencourt-staging` Worker > **Settings > Variables and Secrets**, add four entries of type **Secret**. Not **Text**: a text entry is visible in the dashboard, and the next deploy deletes it:

| Name | Value |
|---|---|
| `BETTER_AUTH_SECRET` | A random text of 40 characters or more, for example from a password manager. Changing it signs everyone out |
| `GOOGLE_CLIENT_ID` | From step 2 |
| `GOOGLE_CLIENT_SECRET` | From step 2 |
| `BOOTSTRAP_ADMIN_EMAIL` | The Google address of the first super administrator |

4. Check that `/api/health` shows `"accounts":true`.

### First administrator
Sign in at `/account` with the `BOOTSTRAP_ADMIN_EMAIL` address and complete the form. The account becomes super administrator. This works once: as soon as a super administrator exists the setting is ignored. Appoint a second one from `/admin`, so that one lost Google account cannot lock everyone out.

Branch previews have no accounts, because Google accepts only fixed redirect addresses. Production gets its own database, Google client and secrets, after approval.

## 4. Back up and restore

1. **Time Travel** is automatic: D1 can return to any minute of the last 7 days (30 on the paid plan). It replaces the whole database and needs approval. Not rehearsed on Cloudflare yet.
2. **Backup file:** a super administrator downloads it from `/admin` > settings. It holds everything except sign-in sessions. Once a month is reasonable. It contains personal data: never put it in this repository or in chat.

   To restore: create an empty database, apply the migrations, run `node scripts/restore-sql.mjs backup.json restore.sql`, and run that file on the database. An automatic test restores a backup into an empty database and compares every row.

A restore brings back details that were deleted after the backup was made. Repeat those deletions.

## 5. Roll back

- **Fast:** Cloudflare > the Worker > **Deployments** > choose an earlier version > roll back.
- **Permanent:** revert the pull request on GitHub.
- **Whole platform:** see the end of section 2.

Migrations only add. If a release is rolled back, the older code keeps working with the newer database.

## 6. Secrets

They are set in **Settings > Variables and Secrets**, type Secret, separately for each Worker. Never in this repository or in chat. Besides the four in section 3, the robot check needs `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`; it is off until both exist.

## 7. Troubleshooting

| Symptom | Cause |
|---|---|
| Build: worker name mismatch | Dashboard name differs from the table above |
| Build: configuration not found | Root directory is not `platform` |
| Build: "inline event handler is not allowed" | A page uses `onclick="..."`; use `addEventListener` |
| Build: "Live sign-up URL not found" | The sign-up URL in the site changed; update `scripts/build.mjs` |
| `/account` says accounts are not open | The database entry or one of the secrets is missing, or `BETTER_AUTH_SECRET` is shorter than 32 characters |
| Google shows `redirect_uri_mismatch` | The redirect address in step 2 differs from the site address |
| Demo games on production | The production Worker uses the staging build command |
