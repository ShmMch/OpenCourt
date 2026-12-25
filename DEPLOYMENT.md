# Deployment

Everything is done in the browser. Steps follow Cloudflare's documentation as of December 2026; button names may differ slightly.

| Worker | Built from | Sign-up data |
|---|---|---|
| `opencourt-staging` | `main`, plus a preview per branch | Fake |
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
5. The branch containing `platform/` must be merged to `main` for the first staging deployment to succeed.
6. Check `https://opencourt-staging.<your-subdomain>.workers.dev/api/health`. It should show `"env":"staging"`. The home page should show three games titled "משחק לדוגמה".

Preview addresses are public, although search engines are told not to index them. They contain demo data only.

## 2. Production (only after approval)

1. On GitHub, create a branch named `production` from `main`.
2. Repeat section 1 with name `opencourt-production`, production branch `production`, build command `npm run build:production`, deploy command `npx wrangler deploy --env production`, and **preview builds off**.
3. Check that `/api/health` shows `"env":"production"` and that the real next game appears.

To release: open a pull request from `main` to `production`, review staging, merge.

GitHub Pages stays online. Do not send players to the new address while a game's registration is open (ARCHITECTURE.md, section 4).

## 3. Roll back

- **Fast:** Cloudflare > the Worker > **Deployments** > choose an earlier version > roll back.
- **Permanent:** revert the pull request on GitHub.
- **Whole platform:** send players back to the GitHub Pages address.

Database rollback will be documented with the first migration in Phase 2.

## 4. Secrets

Phase 1 has none. Later ones go in **Settings > Variables and Secrets**, type Secret, separately for each Worker. Never in this repository or in chat.

## 5. Troubleshooting

| Symptom | Cause |
|---|---|
| Build: worker name mismatch | Dashboard name differs from the table above |
| Build: configuration not found | Root directory is not `platform` |
| Build: "inline event handler is not allowed" | A page uses `onclick="..."`; use `addEventListener` |
| Build: "Live sign-up URL not found" | The sign-up URL in the site changed; update `scripts/build.mjs` |
| Demo games on production | The production Worker uses the staging build command |

First administrator, backup and restore: documented when they exist (Phase 2).
