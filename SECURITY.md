# Security

## Reporting a problem
Use **Security > Report a vulnerability** on GitHub if it is enabled (**Settings > Security**; the owner must switch it on). Otherwise contact the organisers privately. Do not open a public issue.

## In place (Phase 1)
- **Strict browser policy.** Only the site's own scripts run; inline scripts must match a hash computed at build time. Framing is blocked.
- **Staging is isolated from live data** three ways: the build removes the live URL and fails if any remains, the browser policy blocks Google, and the demo API answers only in listed environments.
- **API:** no caching, 16 KB body limit, generic error messages. The error handler does not log request bodies.
- **Supply chain:** exact versions with a lock file. `npm audit` reported 0 known issues on 25 December 2026.
- CI has read-only access to the repository. No secrets exist in the platform code.

## Design for later phases
- Passwordless login through better-auth; `HttpOnly`, `Secure`, `SameSite=Lax` cookies; origin check on every change.
- One server-side permission check for all routes, denying by default.
- Suspension deletes sessions immediately. Role changes are audited; nobody can change their own role.
- Turnstile and rate limits on login and sign-up. Zod on all input, parameterised queries only.
- Uploads: private storage, type and size limits, served through an authorised route as downloads.

## Known limitations
1. The live Apps Script service is outside this repository and **has not been reviewed**. Its tokens travel in the URL, and names and phones stay in the player's browser.
2. The AI update workflow commits to `main` with no review. Consider having it open a pull request.
3. That workflow accepts an API key typed into a form. It masks the key in logs, but a repository secret is safer.
4. Styles allow `unsafe-inline`, because the existing page uses style attributes.
5. The site takes minors' names and phone numbers and a health declaration. Retention periods and consent wording need the owner's decision and legal advice before accounts launch.
