# Security

## Reporting a problem
Use **Security > Report a vulnerability** on GitHub if it is enabled (**Settings > Security**; the owner must switch it on). Otherwise contact the organisers privately. Do not open a public issue.

## Accounts (Phase 2)
- **Login** with Google only. No passwords. Session cookies are `HttpOnly`, `Secure` and `SameSite=Lax`, and last 30 days.
- **Every request** reads role and status from the database, so suspension and role changes apply at once. Suspension also deletes all sessions.
- **Changes** are accepted only when the browser reports our own site as the origin.
- **Little is stored:** name, email, optional phone. Google tokens, profile photo, IP address and browser name are not. Members can delete their own account.
- **Moderators** do not receive emails or phones, and cannot find them through search.
- **Rate limits** per address: 20 login requests and 120 other requests a minute. Cloudflare counts them per location, so they are approximate.
- **CSV export** neutralises spreadsheet formulas and is recorded in the audit log.
- **Tests** try every administrative route with every role, and were checked by breaking the rules on purpose.

## In place (Phase 1)
- **Strict browser policy.** Only the site's own scripts run; inline scripts must match a hash computed at build time. Framing is blocked.
- **Staging is isolated from live data** three ways: the build removes the live URL and fails if any remains, the browser policy blocks Google, and staging registers only in its own database.
- **API:** no caching, 16 KB body limit, generic error messages. The error handler does not log request bodies.
- **Supply chain:** exact versions with a lock file. `npm audit` reported 0 known issues on 25 December 2026.
- CI has read-only access to the repository. No secrets exist in the platform code.

## Games and registration (Phase 3)
- The public answer holds only counts and the caller's own place, never names or phones.
- A guest cancels with a random token. Only its SHA-256 hash is stored, and it travels in the request body, not in addresses.
- Moderators see names and mark attendance. Phones, payments, passes and exports are for administrators.
- Every management action on games and passes is in the audit log, except attendance and payment marks.
- Deleting an account removes the name and phone from past games.
- Robots: a hidden field, a limit per address, and Cloudflare Turnstile once its keys are set. The server checks each token once, for the right form and the right address. Production refuses sign-ups without it.
- Names and phones of guests in old games are removed automatically once a super administrator chooses a period in `/admin`. Until then nothing is removed.

## Management messages
- Only administrators send. Members have no way to answer or to write to each other.
- A member can read only rows addressed to her. A personal message is deleted together with her account.
- Message text is shown as plain text, never as HTML, and is not copied to the audit log.
- Old messages are deleted by the same setting as old guest details.

## Edited content
- Stored and shown as plain text. Anything that looks like an HTML tag is refused.
- An editor cannot overwrite a version saved after she opened the page.

## Backup file
- Only a super administrator can download it, and each download is in the audit log.
- It has no sessions, so nobody can sign in with it, but it does hold names, phones and emails.

## After the independent review (27 December 2026)
- One phone number can hold at most four guest places in a game. Only administrators can add more.
- A signed-in member registers through her account, so she does not take a second place as a guest.
- An administrator can open a pass for herself, because the owner also plays. It is always in the audit log.
- A deleted account leaves only the amount, date and kind of what it paid, with no link to the person.

## Football interest list
- Stores name, phone and date. The public sees only the number; administrators see the details.
- Each person can remove herself with a token kept in her browser. The list should be deleted once it is no longer needed.

## Design for later phases
- Turnstile on game sign-up.
- Uploads: private storage, type and size limits, served through an authorised route as downloads.

## Known limitations
1. The live Apps Script service is outside this repository and **has not been reviewed**. Its tokens travel in the URL, and names and phones stay in the player's browser.
2. The AI update workflow commits to `main` with no review. Consider having it open a pull request.
3. That workflow accepts an API key typed into a form. It masks the key in logs, but a repository secret is safer.
4. Styles allow `unsafe-inline`, because the existing page uses style attributes.
5. Age is self-declared. The site trusts the "18 or older" box and stores when it was ticked.
6. Audit records are kept without a time limit. A retention period needs a decision.
7. The site takes minors' names and phone numbers and a health declaration. Retention periods and consent wording need the owner's decision and legal advice before accounts launch.
