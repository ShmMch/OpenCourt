# Deployment

Everything is done in the browser. Steps follow Cloudflare's documentation as of December 2026; button names may differ slightly.

| Worker | Built from | Sign-up data |
|---|---|---|
| `opencourt-staging` | `main`, plus a preview per branch | Test games only; previews show demo games |
| `opencourt-production` | `production` branch only | Live Google Sheet |

Merging to `main` also updates GitHub Pages, as it always has.

## 1. Connect staging

1. Sign in at <https://dash.cloudflare.com>. The free plan is enough for Phase 1.
2. **Workers & Pages** > **Create** > import a Git repository. Give Cloudflare access to **OpenCourt only**.
3. Enter:

| Setting | Value |
|---|---|
| Worker name | `opencourt-staging` |
| Production branch | `main` |
| Root directory | `platform` |
| Build command | `npm run build:staging` |
| Deploy command | `npx wrangler deploy --env staging` |
| Preview command | `npx wrangler preview --env staging` |

4. Under **Settings > Build > Branch control**, enable preview builds.
5. Database changes are **not** part of the build: its default token has no D1 permission. Claude applies each new file from `platform/migrations/` after approval, before the code that needs it is merged. With a token that has **D1: Edit**, `npm run migrate:staging` does the same.
6. Check `https://opencourt-staging.opencourt-il.workers.dev/api/health`. It should show `"env":"staging"`. The home page shows the games published in `/admin`.

Preview addresses are public, although search engines are told not to index them. They contain demo data only.

## 2. Production (only after approval)

1. On GitHub, create a branch named `production` from `main`.
2. Repeat section 1 with name `opencourt-production`, production branch `production`, build command `npm run build:production`, deploy command `npx wrangler deploy --env production`, and **preview builds off**.
3. Check that `/api/health` shows `"env":"production"` and that the real next game appears.

To release: open a pull request from `main` to `production`, review staging, merge.

GitHub Pages stays online. Do not send players to the new address while a game's registration is open (ARCHITECTURE.md, section 4).

## 3. Turn on accounts (staging)

Until this is done the site works normally and `/account` says accounts are not open yet.

1. **Database.** Done on 25 December 2026: `opencourt-staging` exists, holds the empty tables of migration `0001`, and is configured in `platform/wrangler.jsonc`.
2. **Google login.** At <https://console.cloud.google.com> create a project, fill in the consent screen (audience **External**) and publish it. Then create an OAuth client of type **Web application** with this redirect address:

   `https://opencourt-staging.opencourt-il.workers.dev/api/auth/callback/google`
3. **Secrets.** In the `opencourt-staging` Worker > **Settings > Variables and Secrets**, add four entries of type **Secret**:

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

D1 keeps a restorable history on its own (Time Travel): 7 days on the free plan, 30 on the paid one. Restoring uses a Wrangler command that Claude can prepare; it replaces the whole database and needs approval. A restore has not been rehearsed yet (Phase 6). The CSV export is a list for people, not a backup.

## 5. Roll back

- **Fast:** Cloudflare > the Worker > **Deployments** > choose an earlier version > roll back.
- **Permanent:** revert the pull request on GitHub.
- **Whole platform:** send players back to the GitHub Pages address.

Migrations only add. If a release is rolled back, the older code keeps working with the newer database.

## 6. Secrets

They are set in **Settings > Variables and Secrets**, type Secret, separately for each Worker. Never in this repository or in chat.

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
