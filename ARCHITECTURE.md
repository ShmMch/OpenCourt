# Architecture

## 1. The system as found (December 2026)

A static site with no framework, no build step and no dependencies: one HTML page, one stylesheet, two scripts. GitHub Pages serves it.

| External service | Used for |
|---|---|
| Google Apps Script web app, backed by a Google Sheet | Game list, sign-up, cancellation, waiting list. **The only stored data.** |
| Google Forms | Anonymous survey (link) |
| WhatsApp group, Google Chat space | Announcements (links) |
| Google Fonts | Rubik typeface |
| Anthropic or Gemini API, through GitHub Actions | AI content edits, committed straight to `main` |

**The Apps Script source and the sheet are not in this repository.** The contract below is inferred from `js/app.js`; a direct check from the development environment did not get a response.

### Sign-up workflow

1. `GET ?action=status&tokens=a,b` returns the games (`key, title, when, place, area, mapUrl, max, min, count, waiting, openAt, closeAt, cancelBy`), `paused`, and `mineMap` (token to queue position, `null` if cancelled).
2. `POST {action:"signup", key, name, phone, consent, website, ...}` returns `{ok, key, token, mine, count, waiting}`. `website` is a hidden bot trap.
3. `POST {action:"cancel", token}` returns `{ok, count, waiting}`.
4. The browser keeps the token, name and phone in `localStorage`. The token is the only proof of ownership.
5. The page refreshes every 45 seconds while visible.

Rules shown on the site: 8 to 12 players; opens 24 hours before; sign-up and cancellation close 30 minutes before; the first person waiting moves up automatically; one device may register several people; no accounts.

### Issues found

| Issue | Effect | Plan |
|---|---|---|
| Backend source is outside version control | Cannot be reviewed, tested or restored from here | Owner exports it before Phase 3 |
| Cancellation tokens are sent in the URL | They can appear in service logs | New API sends them in headers or cookies |
| Name and phone stay in `localStorage` with no expiry | Visible to others on a shared device | Replaced by the member session |
| No visible abuse protection except the hidden field | Fake sign-ups can fill a game | Turnstile and rate limits, Phase 3 |
| AI workflow commits to `main` without review | A bad edit goes live immediately | Owner decision, see SECURITY.md |
| Times use the device's time zone | Wrong hour for a visitor abroad | Fixed when the game card moves to the new API |

## 2. Target

```
Browser ── static files ──────────────► Workers static assets (free, no code runs)
   └────── /api/* ──► Worker (Hono) ──► D1   members, events, registrations, notices
                          ├───────────► R2   private files (Phase 5, if needed)
                          ├───────────► Email Service, Queues
                          └── Cron ───► reminders, waiting-list promotion, clean-up
```

### Decisions

| # | Decision | Reason |
|---|---|---|
| 1 | Website source stays at the repository root; `platform/scripts/build.mjs` copies it | GitHub Pages and the AI workflow keep working and there is no second copy |
| 2 | Keep plain HTML, CSS and JavaScript for the public page | It works and is fast; a framework would mean a rewrite |
| 3 | Security headers come from a generated `_headers` file | Static requests never run the Worker, so they stay free |
| 4 | Staging and previews use a fake sign-up service | A test must never reach the real sheet. Enforced by the build, the browser policy and the server |
| 5 | Three Wrangler environments with separate resources | A bare `wrangler deploy` cannot reach staging or production |
| 6 | `better-auth` with Google login only | Maintained library, own database, no subscription, no passwords to protect. Three of its routes are reachable; the rest are not exposed |
| 7 | Hono and Zod; plain SQL migrations and prepared statements instead of Drizzle | better-auth works directly with D1, and the important queries are single guarded statements that an ORM would only wrap |
| 8 | Management messages are one-way; no chat between members, so no Durable Objects | Owner decision, 25 December 2026. Members already have WhatsApp and Google Chat groups |

## 3. Planned database (D1)

All times are UTC in the database and shown in `Asia/Jerusalem`. ✔ marks tables that exist (`platform/migrations/`).

| Table | Key points |
|---|---|
| `users` ✔ | email (unique), name, optional phone, `status` pending / active / rejected / suspended, `role`, time of age confirmation, `last_active_at`. Notification preferences come with Phase 4 |
| `sessions`, `accounts`, `verifications` ✔ | Used by better-auth. Google tokens, IP addresses and browser names are not stored |
| `user_notes` ✔ | Administrative notes, kept apart so member queries cannot return them |
| `events` | title, place, start, end, capacity, minimum, price, flexible-pass and general opening times, close and cancel deadlines, waiting-list mode, `state` draft / published / cancelled |
| `passes` | member, track (fixed 16 / flexible 8), entries bought, validity dates, `status` active / frozen / ended, payment record |
| `pass_entries` | History of entries used, returned or corrected. The balance is the sum, so it can always be explained. One use per registration |
| `registrations` | event, user, `status` confirmed / waiting / cancelled, queue sequence, attendance |
| `announcements`, `notifications` | Management messages: one `announcements` row, one `notifications` row per recipient with its read time. `notifications` has a unique `dedupe_key`, so a retried job cannot notify twice |
| `attachments` | Phase 5, only if content editing needs files |
| `content_pages`, `settings` | Editable content and rules |
| `audit_logs` ✔ | Actor, action, target, change. No personal details. A trigger blocks edits |

Differences from the brief, for simplicity:

- **Roles are one ordered column**, not three tables: every user has exactly one role, and the permission map lives in tested code.
- **The waiting list is a status in `registrations`**, not a second table. Promotion is then one update, and nobody can be in both lists.
- **"Registration open", "full", "closed" and "completed" are calculated** from times and counts, so they cannot go stale.

### Registration as built
`platform/src/registrations.ts` holds all the rules, and `0002_games.sql` the tables. Differences from the first plan:
- `registrations.seq` is the order of the queue. Confirmed or waiting is decided inside the INSERT.
- A pass balance is the sum of `pass_entries`; it is not stored. An entry is taken when a place is confirmed, never while waiting.
- Every cancellation promotes and charges the next in line in the same transaction.
- `POST /api/games/exec` answers in the shape that `js/app.js` already used with Google, so the home page did not need a rewrite. Without a database (branch previews) it returns demo games.
- Members register from `/account`, guests from the home page.

### Participation tracks

Fixed-commitment places are created when a game is published. Flexible-pass holders can register from 48 hours before, everyone from 24 hours before; the server decides, not the page. Pass holders cancel free of charge until 24 hours before; later the place is still released, but the entry is used. Payment stays outside the site and is recorded by an administrator.

### Capacity under simultaneous sign-ups

The decision is made inside one SQL statement, not read first and written later:

```sql
INSERT INTO registrations (id, event_id, user_id, status, ...)
SELECT ?1, e.id, ?2,
  CASE WHEN (SELECT count(*) FROM registrations r
             WHERE r.event_id = e.id AND r.status = 'confirmed') < e.capacity
       THEN 'confirmed' ELSE 'waiting' END, ...
FROM events e
WHERE e.id = ?3 AND e.state = 'published' AND ?4 >= e.opens_at AND ?4 < e.closes_at;
```

A partial unique index on `(event_id, user_id) WHERE status <> 'cancelled'` blocks duplicates. Cancelling and promoting the next person run in one D1 batch. Phase 3 must prove this with a concurrency test.

## 4. Roles

| | Member | Moderator | Administrator | Super administrator |
|---|---|---|---|---|
| See names and status, approve new accounts | | ✔ | ✔ | ✔ |
| See email and phone, edit, suspend, notes, export, audit log | | | ✔ | ✔ |
| Appoint moderators | | | ✔ | ✔ |
| Appoint administrators | | | | ✔ |

Rules live in `platform/src/permissions.ts` and are checked on the server for every request, against the database. Nobody acts on herself; only a super administrator acts on someone of equal rank; the last super administrator cannot be removed. Permission checks and the change itself use the same role and status, so two simultaneous actions cannot slip past each other.

## 5. Migration from Google Sheets

1. Owner exports the sheet and the Apps Script source. The export contains personal data and is **never committed**.
2. An import tool validates each row, normalises phone numbers, reports duplicates, and runs as a dry run by default.
3. Import into staging using synthetic data, then a dry run on the real export with a report for approval.
4. Switch between two games, when no registration is open. The sheet stays untouched as the fallback.

**Browser storage does not move between addresses.** A player who signed up on `github.io` cannot see or cancel that sign-up on the new address, which is why the switch must fall between games.
