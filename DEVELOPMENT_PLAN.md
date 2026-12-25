# Development plan

Each milestone ends with passing tests, a commit and an updated PROGRESS.md. Merging and production deployment need the owner's approval.

## Phase 1: Foundation
- [x] Analysis and architecture
- [x] Worker, three environments, security headers, health check
- [x] Existing site built for Cloudflare without changing it
- [x] Demo sign-up service for tests and staging
- [x] Unit, API and browser tests; GitHub Actions
- [ ] Staging connected in the Cloudflare dashboard (owner)

**Accepted when:** the staging address shows the full site with demo games, and GitHub Pages is unchanged.

## Phase 2: Accounts
D1 with migrations, better-auth, profile, roles, approval and suspension, audit log, first administrator, Turnstile, rate limits.

**Accepted when:** tests show that every role is refused on every route above its level, nobody can change their own role, a suspended member's sessions stop working, and the last super administrator cannot be removed.

## Phase 3: Events
Event management, registration, waiting list, attendance, CSV export, admin area, import tool.

**Accepted when:** 50 simultaneous sign-ups for 12 places give exactly 12 confirmed and 38 waiting in a fair order; sign-ups outside the window are refused; exported cells cannot run as spreadsheet formulas; the dry-run import report is approved.

## Phase 4: Management messages and notifications
One-way messages from the management to everyone or to one member, inbox, unread counts, history, status-change notices, reminders, optional email.

**Accepted when:** running any job twice sends one notification, preferences are respected, only administrators can send, and a member cannot read a message addressed to someone else.

## Phase 5: Content, reports, automations
Content editing, files in R2 if needed, statistics, configurable automations. Chat between members is out of scope.

**Accepted when:** an administrator can update the FAQ and rules without editing code, unsafe HTML is rejected, and report totals match the database.

## Phase 6: Hardening and launch
Security review, accessibility check, backup and restore rehearsal, cut-over plan.

**Accepted when:** a restore has actually been performed on staging and the owner approves the cut-over.

## Decisions needed from the owner before Phase 2

1. **Is an account required to sign up for a game?** Today a name and phone are enough. Suggested: keep that, with accounts optional.
2. **How do members log in?** Suggested: Google plus a one-time email code. Email needs the paid Workers plan and an own domain. Google alone needs neither.
3. **Are new accounts approved by hand?** Suggested: yes for accounts, no for game sign-up.
4. **Minors.** High-school girls take part. Minimum age and parental consent are the owner's decision, with legal advice.
