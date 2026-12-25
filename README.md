# OpenCourt

Community site for open women's and girls' basketball games in Elad, being extended into a member and event platform on Cloudflare.

**Status:** Phases 1 (hosting) and 2 (accounts) are written and tested, not deployed. The live site is still <https://shmmch.github.io/OpenCourt/>, served by GitHub Pages from the repository root. See [PROGRESS.md](PROGRESS.md).

| Path | What it is |
|---|---|
| `index.html`, `css/`, `js/`, `img/` | The public website. One source for GitHub Pages and Cloudflare. |
| `js/content.js` | Blog posts and FAQ text. |
| `.github/workflows/claude-update.yml` | Existing "update the site with AI" workflow. |
| `.github/workflows/platform-ci.yml` | Tests on every pull request. |
| `platform/` | Cloudflare Worker, build script, tests. |

## Commands (run in `platform/`)

| Command | Does |
|---|---|
| `npm ci` | Install exact dependency versions |
| `npm run dev` | Local site with demo sign-up data |
| `npm run check` | Type check, unit and API tests, configuration check, browser tests |
| `npm run deploy:staging` / `deploy:production` | Build and deploy (normally done by Cloudflare, see [DEPLOYMENT.md](DEPLOYMENT.md)) |

No local machine is needed: GitHub Actions runs the tests and Cloudflare Workers Builds runs the deployments.

## Documents

[ARCHITECTURE](ARCHITECTURE.md) · [DEVELOPMENT_PLAN](DEVELOPMENT_PLAN.md) · [PROGRESS](PROGRESS.md) · [DEPLOYMENT](DEPLOYMENT.md) · [SECURITY](SECURITY.md) · [COSTS](COSTS.md) · [CHANGELOG](CHANGELOG.md)
