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
- [x] D1 migrations, Google login, profile, age confirmation, account deletion
- [x] Roles, approval, suspension, notes, CSV export, audit log
- [x] First administrator, rate limits, daily clean-up
- [x] Account and administration pages in Hebrew
- [ ] Database, Google login and secrets configured on staging (owner)
- [ ] A real Google login tested on staging

Turnstile moves to Phase 3: with Google login there is no form here for bots to fill, while game sign-up needs it.

**Accepted when:** tests show that every role is refused on every route above its level, nobody can change their own role, a suspended member's sessions stop working, and the last super administrator cannot be removed.

## Phase 3: Events
Event management, registration, waiting list, participation tracks (fixed 16, flexible 8, single entry), attendance, CSV export, admin area, import tool.

**Accepted when:** 50 simultaneous sign-ups for 12 places give exactly 12 confirmed and 38 waiting in a fair order; sign-ups outside the window of each track are refused; an entry is never used twice for one game; cancelling 24 hours and one minute before returns it and one minute later does not; exported cells cannot run as spreadsheet formulas; the dry-run import report is approved.

## Phase 4: Management messages and notifications
One-way messages from the management to everyone or to one member, inbox, unread counts, history, status-change notices. Reminders, email and preferences wait for the domain.

**Accepted when:** running any job twice sends one notification, preferences are respected, only administrators can send, and a member cannot read a message addressed to someone else.

## Phase 5: Content, reports, automations
Content editing, files in R2 if needed, statistics, configurable automations. Chat between members is out of scope.

**Accepted when:** an administrator can update the FAQ and rules without editing code, unsafe HTML is rejected, and report totals match the database.

## Phase 6: Hardening and launch
Security review, accessibility check, backup and restore rehearsal, cut-over plan.

**Accepted when:** a restore has actually been performed on staging and the owner approves the cut-over.

## Decisions made for the tracks (25 December 2026)

- 15 ILS per game in every track: 240 ILS for 16 games, 120 ILS for 8 entries.
- Valid for 6 months (16) and 3 months (8) from purchase.
- At most 8 of the 12 places in a game are reserved for the fixed track.
- Players under 18 use single entry only for now.
- A pass holder promoted from the waiting list less than 24 hours before the game can cancel until 30 minutes before without losing an entry.

## Decisions made for Phase 2 (25 December 2026)

Game sign-up needs no account. Login is with Google only. New accounts are approved by hand. Accounts are for ages 18 and over for now. No chat between members. The original questions were:

1. **Is an account required to sign up for a game?** Today a name and phone are enough. Suggested: keep that, with accounts optional.
2. **How do members log in?** Suggested: Google plus a one-time email code. Email needs the paid Workers plan and an own domain. Google alone needs neither.
3. **Are new accounts approved by hand?** Suggested: yes for accounts, no for game sign-up.
4. **Minors.** High-school girls take part. Minimum age and parental consent are the owner's decision, with legal advice.
