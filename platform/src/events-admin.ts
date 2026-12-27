import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { REASONS } from './games';
import { allow, csv, fail, nameField, phoneField, readBody, type App } from './http';
import { can } from './permissions';
import {
  allowFreeCancel, cancel, cancelEvent, counts, FIXED_LIMIT, getEvent, getRegistration, notifyChanged, promote, publishDue, register, releasePlaces, reserveFixed, reserveUpcoming, settleEvent, type Event, type Registration
} from './registrations';
import { addMonths, addWeeks, hoursBefore, israelToUtc, shiftLike } from './time';
import { getUser } from './users';

/** Mounted under /api/admin, after sign-in and "users.view" were checked. */
export const eventsAdmin = new Hono<App>();
const nowIso = () => new Date().toISOString();
const log = (c: Context<App>, action: string, target: string | null, detail: object = {}) =>
  c.env.DB!.prepare('INSERT INTO audit_logs (actor_id, action, target_id, detail) VALUES (?, ?, ?, ?)').bind(c.get('user').id, action, target, JSON.stringify(detail));

// ---- games ----
const when = z.string().transform((v, ctx) => {
  const d = israelToUtc(v);
  if (!d) { ctx.addIssue({ code: 'custom', message: 'time' }); return z.NEVER; }
  return d;
});
const Fields = z.object({
  title: z.string().trim().min(2).max(80), place: z.string().trim().max(120),
  mapUrl: z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(500)]),
  startsAt: when, minutes: z.number().int().min(15).max(600),
  capacity: z.number().int().min(2).max(60), minPlayers: z.number().int().min(1).max(60), fixedQuota: z.number().int().min(0).max(60),
  price: z.number().int().min(0).max(1000), flexHours: z.number().min(1).max(720), openHours: z.number().min(1).max(720),
  freeCancelHours: z.number().min(0).max(720), closeMinutes: z.number().int().min(0).max(1440), autoPromote: z.boolean()
});
const PUBLISH_HOURS = 7 * 24; // weekly games appear a week before
const consistent = (b: z.infer<typeof Fields>) =>
  b.minPlayers <= b.capacity && b.fixedQuota <= b.capacity && b.flexHours >= b.openHours && b.openHours * 60 > b.closeMinutes;
const EventBody = Fields.refine(consistent);
const NewEvents = Fields.extend({ weeks: z.number().int().min(1).max(26).default(1), allowOverlap: z.boolean().default(false) }).refine(consistent);

function columns(b: z.infer<typeof EventBody>) {
  return {
    title: b.title, place: b.place, map_url: b.mapUrl || null, starts_at: b.startsAt, ends_at: hoursBefore(b.startsAt, -b.minutes / 60),
    capacity: b.capacity, min_players: b.minPlayers, fixed_quota: b.fixedQuota, price: b.price, flex_opens_at: hoursBefore(b.startsAt, b.flexHours),
    opens_at: hoursBefore(b.startsAt, b.openHours), free_cancel_until: hoursBefore(b.startsAt, b.freeCancelHours),
    closes_at: hoursBefore(b.startsAt, b.closeMinutes / 60), auto_promote: b.autoPromote ? 1 : 0
  };
}
const phase = (e: Event, now: string, count: number) => e.state !== 'published' ? e.state : now >= e.ends_at ? 'completed' : now >= e.closes_at ? 'closed'
  : count >= e.capacity ? 'full' : now >= e.opens_at ? 'open' : now >= e.flex_opens_at ? 'flex' : 'published';
const view = (e: Event, n: { count: number; waiting: number }, now: string) => ({
  id: e.id, title: e.title, place: e.place, mapUrl: e.map_url, startsAt: e.starts_at, endsAt: e.ends_at, capacity: e.capacity, minPlayers: e.min_players,
  fixedQuota: e.fixed_quota, price: e.price, flexOpensAt: e.flex_opens_at, opensAt: e.opens_at, freeCancelUntil: e.free_cancel_until,
  closesAt: e.closes_at, autoPromote: !!e.auto_promote, publishAt: e.state === 'draft' ? e.publish_at : null, phase: phase(e, now, n.count), ...n
});

eventsAdmin.get('/events', allow('events.view'), async c => {
  const past = c.req.query('past') === '1', now = nowIso(), db = c.env.DB!;
  const taken = (s: string) => `(SELECT count(*) FROM registrations WHERE event_id = events.id AND status = '${s}')`;
  const { results } = await db.prepare(`SELECT *, ${taken('confirmed')} AS count, ${taken('waiting')} AS waiting,
    (state = 'draft' AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = events.id)) AS editable FROM events
    WHERE ends_at ${past ? '<=' : '>'} ? ORDER BY starts_at ${past ? 'DESC LIMIT 50' : 'LIMIT 300'}`).bind(now).all<Event & { count: number; waiting: number; editable: number }>();
  return c.json({ ok: true, events: results.map(e => ({ ...view(e, { count: e.count, waiting: e.waiting }, now), editable: !!e.editable })) });
});

eventsAdmin.post('/events', allow('events.manage'), async c => {
  const b = await readBody(c, NewEvents);
  if (!b) return fail(c, 400, 'invalid', 'כדאי לבדוק את הפרטים: תאריך, מספר מקומות, זמני ההרשמה ומספר השבועות (עד 26).');
  const db = c.env.DB!, ids: string[] = [];
  const times = Array.from({ length: b.weeks }, (_, i) => { const s = addWeeks(b.startsAt, i); return { s, e: hoursBefore(s, -b.minutes / 60) }; });
  const clash = b.allowOverlap ? null : await db.prepare(`SELECT e.title FROM events e JOIN json_each(?1) t ON e.starts_at < json_extract(t.value, '$.e') AND e.ends_at > json_extract(t.value, '$.s')
    WHERE e.state <> 'cancelled' LIMIT 1`).bind(JSON.stringify(times)).first<{ title: string }>();
  if (clash) return fail(c, 409, 'overlap', `כבר יש משחק באותו זמן: ${clash.title}.`);
  const inserts = Array.from({ length: b.weeks }, (_, i) => {
    const startsAt = addWeeks(b.startsAt, i), id = crypto.randomUUID();
    const cols = { ...columns({ ...b, startsAt }), publish_at: b.weeks > 1 ? hoursBefore(startsAt, PUBLISH_HOURS) : null }, keys = Object.keys(cols);
    ids.push(id);
    return db.prepare(`INSERT INTO events (id, ${keys.join(', ')}) VALUES (?${', ?'.repeat(keys.length)})`).bind(id, ...Object.values(cols));
  });
  await db.batch([...inserts, log(c, 'event.created', ids[0]!, b.weeks > 1 ? { weeks: b.weeks } : {})]);
  if (b.weeks > 1) await publishDue(db, nowIso());
  return c.json({ ok: true, id: ids[0], ids });
});

// A weekly game is edited or removed as a whole. Only weeks that nobody has seen yet change here: published ones have players.
const Ids = z.array(z.string().max(64)).min(1).max(60);
const drafts = async (db: D1Database, ids: string[]) => (await db.prepare(`SELECT * FROM events WHERE state = 'draft' AND id IN (SELECT value FROM json_each(?))
  AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = events.id) ORDER BY starts_at`).bind(JSON.stringify(ids)).all<Event>()).results;

eventsAdmin.post('/events/bulk-edit', allow('events.manage'), async c => {
  const b = await readBody(c, Fields.extend({ ids: Ids, from: z.object({ id: z.string().max(64), startsAt: z.string().max(30) }) }).refine(consistent));
  if (!b) return fail(c, 400, 'invalid', 'כדאי לבדוק את הפרטים: תאריך, מספר מקומות וזמני ההרשמה.');
  const db = c.env.DB!, now = nowIso(), list = await drafts(db, b.ids), first = list.find(e => e.id === b.from.id && e.starts_at === b.from.startsAt);
  // Everything must be as it was when the form was opened. Otherwise the weeks could move by a wrong distance.
  if (!first || list.length !== new Set(b.ids).size) return fail(c, 409, 'conflict', 'משהו השתנה מאז שפתחת את הטופס, למשל שבוע שכבר פורסם. חזרי לרשימת המשחקים ונסי שוב. שום דבר לא שונה.');
  await db.batch([...list.map(e => {
    const startsAt = shiftLike(e.starts_at, first.starts_at, b.startsAt), cols = { ...columns({ ...b, startsAt }), publish_at: e.publish_at && hoursBefore(startsAt, PUBLISH_HOURS), updated_at: now };
    return db.prepare(`UPDATE events SET ${Object.keys(cols).map(k => `${k} = ?`).join(', ')} WHERE id = ? AND state = 'draft'`).bind(...Object.values(cols), e.id);
  }), log(c, 'series.edited', first.id, { weeks: list.length })]);
  await publishDue(db, now);
  return c.json({ ok: true, changed: list.length });
});

eventsAdmin.post('/events/bulk-delete', allow('events.manage'), async c => {
  const b = await readBody(c, z.object({ ids: Ids }));
  if (!b) return fail(c, 400, 'invalid', 'הבקשה לא תקינה.');
  const db = c.env.DB!, list = await drafts(db, b.ids), first = list[0];
  if (!first) return fail(c, 409, 'conflict', 'אין שבועות שעוד לא פורסמו.');
  const [del] = await db.batch([
    db.prepare("DELETE FROM events WHERE state = 'draft' AND id IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = events.id)").bind(JSON.stringify(list.map(e => e.id))),
    log(c, 'series.deleted', first.id, { weeks: list.length, title: first.title, startsAt: first.starts_at })
  ]);
  return c.json({ ok: true, changed: del!.meta.changes });
});

async function event(c: Context<App>): Promise<Event | Response> {
  return (await getEvent(c.env.DB!, c.req.param('id')!)) ?? fail(c, 404, 'not_found', 'המשחק לא נמצא.');
}

eventsAdmin.get('/events/:id', allow('events.view'), async c => {
  const e = await event(c);
  if (e instanceof Response) return e;
  const db = c.env.DB!, u = c.get('user'), n = await counts(db, [e.id]);
  const { results } = await db.prepare("SELECT * FROM registrations WHERE event_id = ? ORDER BY CASE status WHEN 'confirmed' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, seq").bind(e.id).all<Registration>();
  return c.json({
    ok: true, event: view(e, n.get(e.id)!, nowIso()), manage: can(u, 'events.manage'),
    people: results.map(r => ({
      id: r.id, name: r.name, track: r.track, status: r.status, attendance: r.attendance, ...(can(u, 'events.manage') ? { paid: !!r.paid } : {}), member: !!r.user_id, createdAt: r.created_at,
      ...(can(u, 'users.contact') ? { phone: r.phone } : {})
    }))
  });
});

eventsAdmin.patch('/events/:id', allow('events.manage'), async c => {
  const b = await readBody(c, EventBody);
  if (!b) return fail(c, 400, 'invalid', 'כדאי לבדוק את הפרטים: תאריך, מספר מקומות וזמני ההרשמה.');
  const e = await event(c);
  if (e instanceof Response) return e;
  if (e.state === 'cancelled') return fail(c, 409, 'conflict', 'אי אפשר לערוך משחק שבוטל.');
  const cols = columns(b), db = c.env.DB!, now = nowIso();
  const res = await db.prepare(`UPDATE events SET ${Object.keys(cols).map(k => `${k} = ?`).join(', ')}, updated_at = ?, publish_at = CASE WHEN publish_at IS NULL THEN NULL ELSE ? END WHERE id = ?
    AND (SELECT count(*) FROM registrations WHERE event_id = events.id AND status = 'confirmed') <= ?`).bind(...Object.values(cols), now, hoursBefore(b.startsAt, PUBLISH_HOURS), e.id, b.capacity).run();
  if (!res.meta.changes) return fail(c, 409, 'conflict', 'כבר רשומות יותר שחקניות ממספר המקומות החדש.');
  await log(c, 'event.edited', e.id, { fields: Object.entries(cols).filter(([k, v]) => e[k as keyof Event] !== v).map(([k]) => k) }).run();
  if (cols.starts_at !== e.starts_at || cols.place !== e.place) await notifyChanged(db, e.id, now);
  if (cols.starts_at !== e.starts_at) await allowFreeCancel(db, e.id);
  await settleEvent(db, e.id, now); // more places may let someone in
  if (e.state === 'published') await reserveFixed(db, e.id, now); // or a larger quota
  return c.json({ ok: true });
});

/** Only a draft that nobody ever registered for. A published game is cancelled instead, so its history stays. */
eventsAdmin.delete('/events/:id', allow('events.manage'), async c => {
  const e = await event(c);
  if (e instanceof Response) return e;
  const res = await c.env.DB!.prepare("DELETE FROM events WHERE id = ?1 AND state = 'draft' AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = ?1)").bind(e.id).run();
  if (!res.meta.changes) return fail(c, 409, 'conflict', 'אפשר למחוק רק טיוטה שאף אחת לא נרשמה אליה.');
  await log(c, 'event.deleted', e.id, { title: e.title, startsAt: e.starts_at }).run();
  return c.json({ ok: true });
});

eventsAdmin.post('/events/:id/state', allow('events.manage'), async c => {
  const b = await readBody(c, z.object({ state: z.enum(['draft', 'published', 'cancelled']) }));
  if (!b) return fail(c, 400, 'invalid', 'המצב לא מוכר.');
  const e = await event(c);
  if (e instanceof Response) return e;
  const db = c.env.DB!, now = nowIso();
  let ok = false;
  if (b.state === 'published') {
    ok = (await db.prepare("UPDATE events SET state = 'published', updated_at = ?2 WHERE id = ?1 AND state = 'draft' AND closes_at > ?2").bind(e.id, now).run()).meta.changes === 1;
    if (ok) await reserveFixed(db, e.id, now);
  } else if (b.state === 'cancelled') ok = await cancelEvent(db, e.id, now);
  else ok = (await db.prepare("UPDATE events SET state = 'draft', publish_at = NULL, updated_at = ?2 WHERE id = ?1 AND state = 'published' AND NOT EXISTS (SELECT 1 FROM registrations WHERE event_id = ?1 AND status <> 'cancelled')").bind(e.id, now).run()).meta.changes === 1;
  if (!ok) return fail(c, 409, 'conflict', b.state === 'draft' ? 'כבר יש נרשמות, אז אי אפשר להסתיר את המשחק. אפשר לבטל אותו.' : 'אי אפשר לעשות את זה במצב הנוכחי של המשחק.');
  await log(c, 'event.' + b.state, e.id).run();
  return c.json({ ok: true });
});

eventsAdmin.get('/events/:id/people.csv', allow('events.manage'), allow('users.export'), async c => {
  const e = await event(c);
  if (e instanceof Response) return e;
  const { results } = await c.env.DB!.prepare("SELECT * FROM registrations WHERE event_id = ? AND status <> 'cancelled' ORDER BY status, seq").bind(e.id).all<Registration>();
  await log(c, 'event.exported', e.id, { rows: results.length }).run();
  return csv(c, 'players.csv', [['שם', 'טלפון', 'מסלול', 'מצב', 'נוכחות', 'שולם'],
    ...results.map(r => [r.name, r.phone?.replace(/^(\d{3})/, '$1-'), { single: 'חד־פעמי', flex: 'כרטיסייה', fixed: 'קבועה' }[r.track], r.status === 'confirmed' ? 'רשומה' : 'בהמתנה', r.attendance && { present: 'הגיעה', absent: 'לא הגיעה' }[r.attendance], r.paid ? 'כן' : ''])]);
});

// ---- registrations ----
eventsAdmin.post('/events/:id/people', allow('events.manage'), async c => {
  const b = await readBody(c, z.object({ name: nameField, phone: phoneField, userId: z.string().max(64).optional(), asGuest: z.boolean().default(false) }));
  if (!b) return fail(c, 400, 'invalid', 'כדאי לבדוק את השם ואת מספר הטלפון.');
  const id = c.req.param('id'), db = c.env.DB!;
  const member = b.asGuest ? null : await db.prepare("SELECT id, name, phone FROM users WHERE status = 'active' AND (id = ?1 OR ?1 IS NULL AND (phone = ?2 OR name = ?3)) ORDER BY name = ?3 DESC LIMIT 1")
    .bind(b.userId ?? null, b.phone, b.name).first<{ id: string; name: string; phone: string | null }>();
  if (b.userId && !member) return fail(c, 404, 'not_found', 'החברה לא נמצאה.');
  if (member && !b.userId) return c.json({ ok: false, code: 'member_match', message: `יש חברה עם הפרטים האלה: ${member.name}.`, member: { id: member.id, name: member.name } }, 409);
  const r = await register(db, id, member ? { userId: member.id, name: member.name, phone: member.phone, tokenHash: null } : { userId: null, name: b.name, phone: b.phone, tokenHash: null }, nowIso(), true);
  if (!r.ok) return fail(c, 409, r.reason, REASONS[r.reason]);
  await log(c, 'registration.added', id).run();
  return c.json({ ok: true });
});

async function registration(c: Context<App>): Promise<Registration | Response> {
  return (await getRegistration(c.env.DB!, c.req.param('id')!)) ?? fail(c, 404, 'not_found', 'ההרשמה לא נמצאה.');
}

eventsAdmin.post('/registrations/:id/cancel', allow('events.manage'), async c => {
  const b = await readBody(c, z.object({ returnEntry: z.boolean() }));
  if (!b) return fail(c, 400, 'invalid', 'הבקשה לא תקינה.');
  const r = await registration(c);
  if (r instanceof Response) return r;
  if (!(await cancel(c.env.DB!, r.id, r.event_id, nowIso(), b.returnEntry ? 'return' : 'keep'))) return fail(c, 409, 'conflict', 'ההרשמה כבר בוטלה.');
  await log(c, 'registration.cancelled', r.event_id, { returnEntry: b.returnEntry }).run();
  return c.json({ ok: true });
});

eventsAdmin.post('/registrations/:id/promote', allow('events.manage'), async c => {
  const r = await registration(c);
  if (r instanceof Response) return r;
  if (!(await promote(c.env.DB!, r.id, r.event_id, nowIso()))) return fail(c, 409, 'conflict', 'אין כרגע מקום פנוי במשחק.');
  await log(c, 'registration.promoted', r.event_id).run();
  return c.json({ ok: true });
});

eventsAdmin.post('/registrations/:id/mark', allow('events.attendance'), async c => {
  const b = await readBody(c, z.object({ attendance: z.enum(['present', 'absent']).nullable().optional(), paid: z.boolean().optional() }));
  if (!b || (b.attendance === undefined && b.paid === undefined)) return fail(c, 400, 'invalid', 'הבקשה לא תקינה.');
  if (b.paid !== undefined && !can(c.get('user'), 'events.manage')) return fail(c, 403, 'forbidden', 'אין לך הרשאה לפעולה הזו.');
  const r = await registration(c);
  if (r instanceof Response) return r;
  await c.env.DB!.prepare("UPDATE registrations SET attendance = ?, paid = ? WHERE id = ? AND status = 'confirmed'")
    .bind(b.attendance === undefined ? r.attendance : b.attendance, b.paid === undefined ? r.paid : b.paid ? 1 : 0, r.id).run();
  return c.json({ ok: true });
});

// ---- passes ----
export const PASS = { fixed: { entries: 16, months: 6 }, flex: { entries: 8, months: 3 } } as const;
export const PRICE = 15;
type Pass = { id: string; user_id: string; kind: 'fixed' | 'flex'; entries: number; price: number; paid_at: string | null; starts_at: string; expires_at: string; status: 'active' | 'frozen' | 'ended'; frozen_at: string | null; created_at: string };

export async function passesOf(db: D1Database, userId: string) {
  const { results } = await db.prepare('SELECT p.*, (SELECT coalesce(sum(delta), 0) FROM pass_entries WHERE pass_id = p.id) AS balance FROM passes p WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').bind(userId).all<Pass & { balance: number }>();
  return results.map(p => ({ id: p.id, kind: p.kind, entries: p.entries, price: p.price, paid: !!p.paid_at, startsAt: p.starts_at, expiresAt: p.expires_at, status: p.status, balance: p.balance }));
}

eventsAdmin.get('/users/:id/passes', allow('passes.manage'), async c => {
  const db = c.env.DB!, id = c.req.param('id');
  const { results } = await db.prepare(`SELECT x.delta, x.reason, x.note, x.created_at AS createdAt, e.title, e.starts_at AS startsAt FROM pass_entries x JOIN passes p ON p.id = x.pass_id
    LEFT JOIN registrations r ON r.id = x.registration_id LEFT JOIN events e ON e.id = r.event_id WHERE p.user_id = ? ORDER BY x.created_at DESC LIMIT 60`).bind(id).all();
  return c.json({ ok: true, passes: await passesOf(db, id), history: results });
});

eventsAdmin.post('/users/:id/passes', allow('passes.manage'), async c => {
  const b = await readBody(c, z.object({ kind: z.enum(['fixed', 'flex']), paid: z.boolean() }));
  if (!b) return fail(c, 400, 'invalid', 'המסלול לא מוכר.');
  const db = c.env.DB!, u = await getUser(db, c.req.param('id'));
  if (!u) return fail(c, 404, 'not_found', 'החברה לא נמצאה.');
  if (u.status !== 'active') return fail(c, 409, 'conflict', 'אפשר לפתוח מנוי רק לחשבון פעיל.');
  const now = nowIso(), id = crypto.randomUUID(), t = PASS[b.kind];
  const [ins] = await db.batch([
    db.prepare(`INSERT INTO passes (id, user_id, kind, entries, price, paid_at, starts_at, expires_at, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7
      WHERE ?3 <> 'fixed' OR (SELECT count(DISTINCT p.user_id) FROM passes p WHERE p.kind = 'fixed' AND p.user_id <> ?2 AND (p.status = 'frozen' OR p.status = 'active' AND p.expires_at > ?7)
        AND (SELECT coalesce(sum(delta), 0) FROM pass_entries WHERE pass_id = p.id) > 0) < ?9`)
      .bind(id, u.id, b.kind, t.entries, t.entries * PRICE, b.paid ? now : null, now, addMonths(now, t.months), FIXED_LIMIT),
    db.prepare("INSERT INTO pass_entries (id, pass_id, delta, reason, created_at) SELECT lower(hex(randomblob(16))), id, entries, 'bought', ?2 FROM passes WHERE id = ?1").bind(id, now)
  ]);
  if (!ins!.meta.changes) return fail(c, 409, 'full', `כבר יש ${FIXED_LIMIT} מנויות קבועות. זה המקסימום, כדי שיישארו מקומות לאחרות.`);
  await log(c, 'pass.created', u.id, { kind: b.kind, paid: b.paid }).run();
  if (b.kind === 'fixed') await reserveUpcoming(db, now);
  return c.json({ ok: true, id });
});

const PassAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('freeze') }), z.object({ action: z.literal('unfreeze') }), z.object({ action: z.literal('end') }),
  z.object({ action: z.literal('paid'), paid: z.boolean() }),
  z.object({ action: z.literal('correct'), delta: z.number().int().min(-16).max(16).refine(n => n !== 0), note: z.string().trim().min(2).max(200) })
]);
eventsAdmin.post('/passes/:id', allow('passes.manage'), async c => {
  const b = await readBody(c, PassAction);
  if (!b) return fail(c, 400, 'invalid', 'כדאי לבדוק את הפרטים. לתיקון כניסות צריך מספר וסיבה.');
  const db = c.env.DB!, now = nowIso(), p = await db.prepare('SELECT * FROM passes WHERE id = ?').bind(c.req.param('id')).first<Pass>();
  if (!p) return fail(c, 404, 'not_found', 'המנוי לא נמצא.');
  let s: D1PreparedStatement;
  if (b.action === 'freeze') s = db.prepare("UPDATE passes SET status = 'frozen', frozen_at = ? WHERE id = ? AND status = 'active'").bind(now, p.id);
  else if (b.action === 'unfreeze') { // the frozen time is added to the validity
    const until = new Date(Date.parse(p.expires_at) + Date.parse(now) - Date.parse(p.frozen_at ?? now)).toISOString();
    s = db.prepare("UPDATE passes SET status = 'active', frozen_at = NULL, expires_at = ? WHERE id = ? AND status = 'frozen'").bind(until, p.id);
  } else if (b.action === 'end') s = db.prepare("UPDATE passes SET status = 'ended' WHERE id = ? AND status <> 'ended'").bind(p.id);
  else if (b.action === 'paid') s = db.prepare('UPDATE passes SET paid_at = ? WHERE id = ?').bind(b.paid ? now : null, p.id);
  else s = db.prepare(`INSERT INTO pass_entries (id, pass_id, delta, reason, note, created_at) SELECT lower(hex(randomblob(16))), ?1, ?2, 'corrected', ?3, ?4
    WHERE (SELECT coalesce(sum(delta), 0) FROM pass_entries WHERE pass_id = ?1) + ?2 >= 0`).bind(p.id, b.delta, b.note, now);
  if (!(await s.run()).meta.changes) return fail(c, 409, 'conflict', 'אי אפשר לעשות את זה במצב הנוכחי של המנוי.');
  await log(c, 'pass.' + b.action, p.user_id, b.action === 'correct' ? { delta: b.delta } : {}).run();
  if (b.action === 'unfreeze' && p.kind === 'fixed') await reserveUpcoming(db, now);
  const released = b.action === 'freeze' || b.action === 'end' ? await releasePlaces(db, 'pass_id', p.id, now) : 0;
  return c.json({ ok: true, released });
});
