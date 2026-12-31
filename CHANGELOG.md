# Changelog

## Unreleased
### Changed
- Home page: a headline that says what, when and where; games before the survey; the exact time when sign-up opens; no "0 of 12" before that; shorter texts, outdated ones removed; no illustration on phones
- A link to a blog post stays on the post while the games load

### Added
- Administrators write blog posts in the administration area: drafts, preview, a direct link to each post, taking a post down, and new wordings for the built-in posts with a way back to the original
- Link to the account at the top of the home page (own server only)
- Robot check (Cloudflare Turnstile) on sign-up and on the football list; off until its keys are set
- Settings for super administrators: automatic removal of old guest details, and a backup file with a tested restore
- Links to the account and tracks pages on the home page (own server only)
- Automatic accessibility checks, and browser tests in Firefox and Safari's engine
- Administrators edit the questions and the community rules, with a history of versions
- Reports: games, attendance, occupancy, unique players and payments for any period, with a spreadsheet export
- One-way management messages: home page notice with an end time, all members, one member, members of a game; WhatsApp share button; withdrawal and read counts
- Automatic notices in the account page: promoted from the waiting list, time or place changed, game cancelled
- Weekly games: up to 26 at once, each published automatically a week before; drafts can be deleted
- Football card on the home page that counts interested players, and a list for administrators (hidden on the live site)
- Games in the administration area: create, publish, edit, copy, cancel, attendance, payment marks, player export
- Registration and waiting list in our own database, with participation tracks and a history of every entry (staging only)
- My games and my pass in `/account`; a page that explains the tracks
- Member accounts with Google login, approval, roles, suspension and self-deletion (off until configured)
- Administration area: members, notes, CSV export, audit log
- Cloudflare Worker with development, staging and production environments
- Build script that packages the existing site without changing it
- Demo sign-up service for staging and tests
- Hebrew 404 page and security headers (Cloudflare only)
- Unit, API and browser tests, run by GitHub Actions
- Project documentation

### Fixed
- Sixteen problems found by an independent review; each has a test in `platform/tests/review.test.ts`. Among them: changing all weeks could move them by a week, a member could take two places, a pass was not used when staff added its owner, a finished fixed member could not renew

### Changed
- A fixed member placed late, or anyone registered to a game that was moved, may cancel without losing an entry
- Freezing or ending a pass, or suspending a member, frees her coming places
- A weekly game is one row in the administration area. All weeks that are not published yet can be changed or deleted together, and creating them is one line in the log
- The production build uses our own server. Only GitHub Pages still uses Google Sheets
- The orange of the waiting-list button is slightly darker, so that its white text is readable
- Staging shows games created in `/admin` instead of demo games
- Request limits are counted separately for games, accounts and administration
- Requirements: three participation tracks (fixed 16, flexible 8, single entry) planned for Phase 3
- Requirements: messaging means one-way management messages; chat between members was removed from the plan
- The AI update workflow ignores `platform/` and Markdown files, so requests stay small and it cannot edit platform code
