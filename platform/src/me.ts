import { Hono } from 'hono';
import { z } from 'zod';
import { fail, nameField, needAccounts, phoneField, readBody, requireUser, type App } from './http';
import { passesOf } from './events-admin';
import { myMessages } from './messages';
import { REASONS, stage } from './games';
import { permissionsOf } from './permissions';
import { cancel, counts, positions, register, type Event, type Registration } from './registrations';
import { bootstrapAdmin, deleteOwnAccount, getUser, type User } from './users';

const view = (u: User) => ({
  ok: true,
  user: {
    name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status,
    complete: !!u.adult_confirmed_at, createdAt: u.created_at, permissions: permissionsOf(u)
  }
});

export const me = new Hono<App>();
me.use(needAccounts, requireUser);

me.get('/', c => c.json(view(c.get('user'))));

me.post('/', async c => {
  const body = await readBody(c, z.object({ name: nameField, phone: phoneField, adult: z.boolean().optional() }));
  if (!body) return fail(c, 400, 'invalid', 'כדאי לבדוק את השם ואת מספר הטלפון.');
  const u = c.get('user'), db = c.env.DB!;
  if (!u.adult_confirmed_at && body.adult !== true) return fail(c, 400, 'adult_required', 'כרגע אפשר לפתוח חשבון רק מגיל 18.');
  await db.prepare("UPDATE users SET name = ?, phone = ?, adult_confirmed_at = coalesce(adult_confirmed_at, ?), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
    .bind(body.name, body.phone, new Date().toISOString(), u.id).run();
  await bootstrapAdmin(db, u, c.env.BOOTSTRAP_ADMIN_EMAIL);
  return c.json(view((await getUser(db, u.id))!));
});

me.delete('/', async c => {
  if (!(await deleteOwnAccount(c.env.DB!, c.get('user').id)))
    return fail(c, 409, 'last_super', 'את מנהלת־העל היחידה. קודם צריך למנות עוד אחת.');
  return c.json({ ok: true });
});

me.route('/messages', myMessages);

me.get('/games', async c => {
  const u = c.get('user'), db = c.env.DB!, now = new Date().toISOString();
  const [{ results: events }, { results: regs }, passes] = await Promise.all([
    db.prepare("SELECT * FROM events WHERE state <> 'draft' AND ends_at > ? ORDER BY starts_at LIMIT 12").bind(now).all<Event>(),
    db.prepare(`SELECT r.*, e.title, e.starts_at, e.ends_at, e.state FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.user_id = ? ORDER BY e.starts_at DESC, r.seq DESC LIMIT 100`)
      .bind(u.id).all<Registration & Pick<Event, 'title' | 'starts_at' | 'ends_at' | 'state'>>(),
    passesOf(db, u.id)
  ]);
  const n = await counts(db, events.map(e => e.id)), pos = await positions(db, events.map(e => e.id));
  return c.json({
    ok: true, passes,
    games: events.map(e => {
      const mine = regs.find(r => r.event_id === e.id && r.status !== 'cancelled');
      const pass = passes.find(p => p.status === 'active' && p.balance > 0 && p.startsAt <= e.starts_at && p.expiresAt >= e.starts_at);
      const place = mine && pos.get(mine.id)?.pos;
      return {
        id: e.id, title: e.title, place: e.place, startsAt: e.starts_at, capacity: e.capacity, price: e.price, ...n.get(e.id),
        opensAt: pass ? e.flex_opens_at : e.opens_at, closesAt: e.closes_at, freeCancelUntil: e.free_cancel_until, cancelled: e.state === 'cancelled',
        stage: stage(e, now), usesPass: !!pass,
        mine: mine ? { status: mine.status, track: mine.track, queue: mine.status === 'waiting' && place ? place - e.capacity : null,
          freeCancel: mine.track === 'single' || now <= e.free_cancel_until || (mine.promoted_at ?? '') > e.free_cancel_until || !!mine.free_cancel } : null
      };
    }),
    history: regs.filter(r => r.ends_at <= now || r.status === 'cancelled' || r.state === 'cancelled').slice(0, 40)
      .map(r => ({ title: r.title, startsAt: r.starts_at, status: r.state === 'cancelled' ? 'event_cancelled' : r.status, track: r.track, attendance: r.attendance }))
  });
});

me.post('/games/:id', async c => {
  const u = c.get('user');
  if (!u.adult_confirmed_at || u.status === 'rejected') return fail(c, 403, 'incomplete', 'קודם צריך להשלים את פתיחת החשבון.');
  if (!(await readBody(c, z.object({ consent: z.literal(true) })))) return fail(c, 400, 'consent', 'כדי להירשם צריך לאשר את הצהרת הבריאות והאחריות.');
  const r = await register(c.env.DB!, c.req.param('id'), { userId: u.id, name: u.name, phone: u.phone, tokenHash: null }, new Date().toISOString());
  return r.ok ? c.json({ ok: true }) : fail(c, 409, r.reason, REASONS[r.reason]);
});

me.delete('/games/:id', async c => {
  const db = c.env.DB!, id = c.req.param('id');
  const r = await db.prepare("SELECT id FROM registrations WHERE event_id = ? AND user_id = ? AND status <> 'cancelled'").bind(id, c.get('user').id).first<{ id: string }>();
  if (!r) return fail(c, 404, 'not_found', 'לא נמצאה הרשמה למשחק הזה.');
  return (await cancel(db, r.id, id, new Date().toISOString())) ? c.json({ ok: true }) : fail(c, 409, 'closed', 'זמן הביטול עבר.');
});
