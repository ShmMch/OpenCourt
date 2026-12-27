// The rules of registration. Each decision is made inside one SQL statement and related changes run in one D1 batch,
// which is a transaction, so simultaneous requests cannot overbook a game or spend an entry twice.
export type Event = {
  id: string; title: string; place: string; map_url: string | null; starts_at: string; ends_at: string; capacity: number; min_players: number;
  fixed_quota: number; price: number; state: 'draft' | 'published' | 'cancelled'; flex_opens_at: string; opens_at: string; free_cancel_until: string;
  closes_at: string; auto_promote: number; publish_at: string | null;
};
export type Registration = {
  seq: number; id: string; event_id: string; user_id: string | null; name: string; phone: string | null; track: 'single' | 'flex' | 'fixed';
  pass_id: string | null; status: 'confirmed' | 'waiting' | 'cancelled'; promoted_at: string | null; cancelled_at: string | null;
  attendance: 'present' | 'absent' | null; paid: number; free_cancel: number; created_at: string;
};
type Db = D1Database;

export const FIXED_LIMIT = 8;
export const PER_PHONE = 4; // guests with one phone number in one game: a family, not a whole game
const PHONE_COUNT = "(SELECT count(*) FROM registrations WHERE event_id = ?7 AND phone = ?4 AND status <> 'cancelled')";
export const getEvent = (db: Db, id: string) => db.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<Event>();
export const getRegistration = (db: Db, id: string) => db.prepare('SELECT * FROM registrations WHERE id = ?').bind(id).first<Registration>();

export async function hashToken(token: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

const BALANCE = '(SELECT coalesce(sum(delta), 0) FROM pass_entries WHERE pass_id = p.id)';
const CONFIRMED = "(SELECT count(*) FROM registrations WHERE event_id = e.id AND status = 'confirmed')";
const NOBODY_WAITING = "NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = e.id AND status = 'waiting')";
const VALID_PASS = "p.status = 'active' AND p.starts_at <= e.starts_at AND p.expires_at >= e.starts_at";
const NEW_ID = 'lower(hex(randomblob(16)))';

/** Tell members what happened to their place. The key allows one notice per registration, however often this runs. */
const notify = (db: Db, eventId: string, now: string, kind: 'promoted' | 'event_cancelled' | 'event_changed') => {
  const [where, key] = {
    promoted: ["r.status = 'confirmed' AND r.promoted_at = ?2", "'promoted:' || r.id"],
    event_cancelled: ["r.status <> 'cancelled' AND e.state = 'cancelled'", "'event_cancelled:' || r.id"],
    event_changed: ["r.status <> 'cancelled' AND e.state = 'published' AND e.ends_at > ?2", "'event_changed:' || r.id || ':' || ?2"]
  }[kind];
  return db.prepare(`INSERT INTO notifications (user_id, kind, event_id, dedupe_key, created_at) SELECT r.user_id, '${kind}', e.id, ${key}, ?2
    FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.event_id = ?1 AND r.user_id IS NOT NULL AND ${where} ON CONFLICT DO NOTHING`).bind(eventId, now);
};
export const notifyChanged = (db: Db, eventId: string, now: string) => notify(db, eventId, now, 'event_changed').run();

/** Fill free places from the queue, then take one entry for every confirmed place held by a pass. */
function settle(db: Db, eventId: string, now: string) {
  return [
    db.prepare(`UPDATE registrations SET status = 'confirmed', promoted_at = ?2 WHERE seq IN (
        SELECT seq FROM registrations WHERE event_id = ?1 AND status = 'waiting' ORDER BY seq
        LIMIT max(0, (SELECT capacity FROM events WHERE id = ?1) - (SELECT count(*) FROM registrations WHERE event_id = ?1 AND status = 'confirmed')))
      AND EXISTS (SELECT 1 FROM events WHERE id = ?1 AND state = 'published' AND auto_promote = 1 AND closes_at > ?2)`).bind(eventId, now),
    ...takeEntries(db, eventId, now), notify(db, eventId, now, 'promoted')
  ];
}
function takeEntries(db: Db, eventId: string, now: string) {
  return [
    db.prepare(`INSERT INTO pass_entries (id, pass_id, registration_id, delta, reason, created_at)
      SELECT ${NEW_ID}, p.id, r.id, -1, 'used', ?2 FROM registrations r JOIN passes p ON p.id = r.pass_id
      WHERE r.event_id = ?1 AND r.status = 'confirmed' AND p.status = 'active' AND ${BALANCE} > 0
      ON CONFLICT DO NOTHING`).bind(eventId, now),
    // Her last entry was spent on another game while she waited: she keeps the place and pays for a single game.
    db.prepare(`UPDATE registrations SET track = 'single', pass_id = NULL WHERE event_id = ?1 AND status = 'confirmed' AND pass_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM pass_entries WHERE registration_id = registrations.id AND reason = 'used')`).bind(eventId)
  ];
}

export type Person = { userId: string | null; name: string; phone: string | null; tokenHash: string | null };
export type RegisterResult = { ok: true; id: string } | { ok: false; reason: 'missing' | 'cancelled' | 'early' | 'closed' | 'duplicate' | 'guest_twin' | 'too_many' };

/**
 * Members with a valid pass register from flex_opens_at, everyone else from opens_at.
 * "byStaff" skips the time window but not the capacity.
 */
export async function register(db: Db, eventId: string, who: Person, now: string, byStaff = false): Promise<RegisterResult> {
  const id = crypto.randomUUID();
  const [insert] = await db.batch([
    db.prepare(`INSERT INTO registrations (id, event_id, user_id, name, phone, track, pass_id, status, token_hash, consent_at, created_at)
      SELECT ?1, e.id, ?2, ?3, ?4, coalesce(p.kind, 'single'), p.id,
        CASE WHEN ${CONFIRMED} < e.capacity AND ${NOBODY_WAITING} THEN 'confirmed' ELSE 'waiting' END, ?5, ?6, ?6
      FROM events e LEFT JOIN passes p ON p.id = (
        SELECT p.id FROM passes p WHERE p.user_id = ?2 AND ${VALID_PASS} AND ${BALANCE} > 0 ORDER BY p.expires_at LIMIT 1)
      WHERE e.id = ?7 AND e.state = 'published' AND (?8 = 1 AND ?6 < e.ends_at
        OR ?6 >= CASE WHEN p.id IS NULL THEN e.opens_at ELSE e.flex_opens_at END AND ?6 < e.closes_at)
        AND (?8 = 1 OR ?2 IS NOT NULL OR ${PHONE_COUNT} < ${PER_PHONE})
      ON CONFLICT DO NOTHING`).bind(id, who.userId, who.name, who.phone, who.tokenHash, now, eventId, byStaff ? 1 : 0),
    ...takeEntries(db, eventId, now)
  ]);
  if (insert!.meta.changes >= 1) return { ok: true, id };
  const e = await getEvent(db, eventId);
  if (!e || e.state === 'draft') return { ok: false, reason: 'missing' };
  if (e.state === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (now >= (byStaff ? e.ends_at : e.closes_at)) return { ok: false, reason: 'closed' };
  const twin = await db.prepare("SELECT user_id FROM registrations WHERE event_id = ?1 AND status <> 'cancelled' AND (user_id = ?2 OR (phone = ?3 AND name = ?4)) ORDER BY user_id IS NULL")
    .bind(eventId, who.userId, who.phone, who.name).first<{ user_id: string | null }>();
  if (twin) return { ok: false, reason: who.userId && !twin.user_id ? 'guest_twin' : 'duplicate' };
  if (!who.userId && !byStaff && now >= e.opens_at) return { ok: false, reason: 'too_many' };
  return { ok: false, reason: 'early' };
}

/**
 * Cancel and give the place to the next in line.
 * The entry comes back until free_cancel_until, or later for someone who had no chance to cancel in time: promoted or placed
 * after it, or registered to a game that was then moved.
 */
export async function cancel(db: Db, registrationId: string, eventId: string, now: string, byStaff: false | 'keep' | 'return' = false): Promise<boolean> {
  const [update] = await db.batch([
    db.prepare(`UPDATE registrations SET status = 'cancelled', cancelled_at = ?2 WHERE id = ?1 AND status <> 'cancelled'
      AND EXISTS (SELECT 1 FROM events e WHERE e.id = registrations.event_id AND e.state = 'published' AND (?3 = 1 OR e.closes_at > ?2))`)
      .bind(registrationId, now, byStaff ? 1 : 0),
    db.prepare(`INSERT INTO pass_entries (id, pass_id, registration_id, delta, reason, created_at)
      SELECT ${NEW_ID}, u.pass_id, r.id, 1, 'returned', ?2 FROM registrations r JOIN events e ON e.id = r.event_id
        JOIN pass_entries u ON u.registration_id = r.id AND u.reason = 'used'
      WHERE r.id = ?1 AND r.status = 'cancelled' AND r.cancelled_at = ?2
        AND (?3 = 1 OR ?2 <= e.free_cancel_until OR r.promoted_at > e.free_cancel_until OR r.free_cancel = 1)
      ON CONFLICT DO NOTHING`).bind(registrationId, now, byStaff === 'return' ? 1 : 0),
    ...settle(db, eventId, now)
  ]);
  return update!.meta.changes >= 1;
}

/** Staff choose who enters. Used when automatic promotion is off, or after registration closed. */
export async function promote(db: Db, registrationId: string, eventId: string, now: string): Promise<boolean> {
  const [update] = await db.batch([
    db.prepare(`UPDATE registrations SET status = 'confirmed', promoted_at = ?2 WHERE id = ?1 AND status = 'waiting'
      AND EXISTS (SELECT 1 FROM events e WHERE e.id = registrations.event_id AND e.state = 'published' AND e.ends_at > ?2 AND ${CONFIRMED} < e.capacity)`)
      .bind(registrationId, now),
    ...takeEntries(db, eventId, now), notify(db, eventId, now, 'promoted')
  ]);
  return update!.meta.changes >= 1;
}

/**
 * Reserve places for the fixed track, oldest pass first. Someone who gave up this game is not added again.
 * Placed after the time for free cancellation, she may still cancel freely.
 */
export async function reserveFixed(db: Db, eventId: string, now: string): Promise<void> {
  await db.batch([
    db.prepare(`INSERT INTO registrations (id, event_id, user_id, name, phone, track, pass_id, status, free_cancel, created_at)
      SELECT ${NEW_ID}, e.id, u.id, u.name, u.phone, 'fixed', p.id, 'confirmed', ?2 > e.free_cancel_until, ?2
      FROM events e JOIN passes p ON p.kind = 'fixed' AND ${VALID_PASS} JOIN users u ON u.id = p.user_id AND u.status = 'active'
      WHERE e.id = ?1 AND e.state = 'published' AND e.closes_at > ?2 AND ${BALANCE} > 0 AND ${NOBODY_WAITING}
        AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = u.id AND r.released = 0)
        AND p.id = (SELECT p.id FROM passes p WHERE p.user_id = u.id AND p.kind = 'fixed' AND ${VALID_PASS} AND ${BALANCE} > 0 ORDER BY p.expires_at, p.id LIMIT 1)
      ORDER BY p.created_at, p.id
      LIMIT max(0, (SELECT min(e.fixed_quota - (SELECT count(*) FROM registrations WHERE event_id = e.id AND status = 'confirmed' AND track = 'fixed'),
        e.capacity - ${CONFIRMED}) FROM events e WHERE e.id = ?1))
      ON CONFLICT DO NOTHING`).bind(eventId, now),
    ...takeEntries(db, eventId, now)
  ]);
}

/** The management takes back future places of a member or of one pass. Entries return and the queue moves up. */
export async function releasePlaces(db: Db, by: 'user_id' | 'pass_id', id: string, now: string): Promise<number> {
  const { results } = await db.prepare(`SELECT r.id, r.event_id FROM registrations r JOIN events e ON e.id = r.event_id
    WHERE r.${by} = ? AND r.status <> 'cancelled' AND e.state = 'published' AND e.starts_at > ?`).bind(id, now).all<{ id: string; event_id: string }>();
  for (const r of results) {
    await cancel(db, r.id, r.event_id, now, 'return');
    await db.prepare('UPDATE registrations SET released = 1 WHERE id = ?').bind(r.id).run();
  }
  return results.length;
}

/** The game moved: whoever is already in may leave without losing an entry. */
export const allowFreeCancel = (db: Db, eventId: string) => db.prepare("UPDATE registrations SET free_cancel = 1 WHERE event_id = ? AND status <> 'cancelled'").bind(eventId).run();

/**
 * The management cancels the game: every entry it used comes back, late cancellations included.
 * Possible for two weeks after it, for a game that did not take place.
 */
export async function cancelEvent(db: Db, eventId: string, now: string): Promise<boolean> {
  const [update] = await db.batch([
    db.prepare("UPDATE events SET state = 'cancelled', updated_at = ?2 WHERE id = ?1 AND state = 'published' AND ends_at > ?3").bind(eventId, now, new Date(Date.parse(now) - 14 * 86400e3).toISOString()),
    db.prepare(`INSERT INTO pass_entries (id, pass_id, registration_id, delta, reason, created_at)
      SELECT ${NEW_ID}, u.pass_id, r.id, 1, 'returned', ?2 FROM registrations r JOIN events e ON e.id = r.event_id AND e.state = 'cancelled'
        JOIN pass_entries u ON u.registration_id = r.id AND u.reason = 'used'
      WHERE r.event_id = ?1 ON CONFLICT DO NOTHING`).bind(eventId, now),
    notify(db, eventId, now, 'event_cancelled')
  ]);
  return update!.meta.changes >= 1;
}

export const settleEvent = (db: Db, eventId: string, now: string) => db.batch(settle(db, eventId, now));

/** Places as the player sees them: 1..capacity confirmed, then the queue. */
export async function positions(db: Db, eventIds: string[]) {
  const out = new Map<string, { status: string; pos: number }>();
  if (!eventIds.length) return out;
  const { results } = await db.prepare(`SELECT r.id, r.status, e.capacity, row_number() OVER (PARTITION BY r.event_id, r.status ORDER BY r.seq) AS n
    FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.status <> 'cancelled' AND r.event_id IN (${eventIds.map(() => '?').join(',')})`)
    .bind(...eventIds).all<{ id: string; status: string; capacity: number; n: number }>();
  for (const r of results) out.set(r.id, { status: r.status, pos: r.status === 'waiting' ? r.capacity + r.n : r.n });
  return out;
}
export async function counts(db: Db, eventIds: string[]) {
  const out = new Map<string, { count: number; waiting: number }>(eventIds.map(id => [id, { count: 0, waiting: 0 }]));
  if (!eventIds.length) return out;
  const { results } = await db.prepare(`SELECT event_id, sum(status = 'confirmed') AS c, sum(status = 'waiting') AS w FROM registrations
    WHERE event_id IN (${eventIds.map(() => '?').join(',')}) GROUP BY event_id`).bind(...eventIds).all<{ event_id: string; c: number; w: number }>();
  for (const r of results) out.set(r.event_id, { count: r.c, waiting: r.w });
  return out;
}

/** Give the fixed track its places in games that are already published. */
export async function reserveUpcoming(db: Db, now: string) {
  const { results } = await db.prepare("SELECT id FROM events WHERE state = 'published' AND closes_at > ? ORDER BY starts_at LIMIT 50").bind(now).all<{ id: string }>();
  for (const e of results) await reserveFixed(db, e.id, now);
}

const DUE = "state = 'draft' AND publish_at <= ?1 AND closes_at > ?1";
/** Publish weekly games whose time has come. Safe to run again, or twice at once. */
export async function publishDue(db: Db, now: string) {
  const [, update] = await db.batch([
    db.prepare(`INSERT INTO audit_logs (action, target_id) SELECT 'event.auto_published', id FROM events WHERE ${DUE}`).bind(now),
    db.prepare(`UPDATE events SET state = 'published', updated_at = ?1 WHERE ${DUE}`).bind(now)
  ]);
  if (update!.meta.changes) await reserveUpcoming(db, now);
}
