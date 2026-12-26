import { Hono } from 'hono';
import { z } from 'zod';
import { isHuman, NOT_HUMAN, siteKey } from './human';
import { allow, csv, fail, limit, nameField, phoneField, readBody, sameOrigin, type App } from './http';
import { hashToken } from './registrations';

// Demand for football, before there are games. The public sees only the number.
export const interest = new Hono<App>();
interest.use(sameOrigin, limit('API_LIMITER', 'interest'));

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), token: z.string().max(200).nullable() }),
  z.object({ action: z.literal('join'), name: z.string().max(60), phone: z.string().max(25), website: z.string().max(200).optional(), turnstile: z.string().max(2048).optional() }),
  z.object({ action: z.literal('leave'), token: z.string().max(200) })
]);
const total = async (db: D1Database) => (await db.prepare("SELECT count(*) AS n FROM interests WHERE topic = 'football'").first<{ n: number }>())!.n;

interest.post('/', async c => {
  const db = c.env.DB;
  if (!db) return fail(c, 404, 'not_found', 'לא נמצא.');
  const b = await readBody(c, Body);
  if (!b) return fail(c, 400, 'invalid', 'הבקשה לא תקינה.');
  if (b.action === 'status') {
    const mine = b.token && await db.prepare('SELECT 1 FROM interests WHERE token_hash = ?').bind(await hashToken(b.token)).first();
    return c.json({ ok: true, count: await total(db), mine: !!mine, turnstile: siteKey(c.env) });
  }
  if (b.action === 'leave') {
    await db.prepare('DELETE FROM interests WHERE token_hash = ?').bind(await hashToken(b.token)).run();
    return c.json({ ok: true, count: await total(db) });
  }
  const limited = await limit('AUTH_LIMITER', 'interest-join')(c, async () => {});
  if (limited) return limited;
  if (b.website) return fail(c, 400, 'invalid', 'השליחה לא הצליחה.'); // hidden field: a robot filled it
  const name = nameField.safeParse(b.name), phone = phoneField.safeParse(b.phone);
  if (!name.success) return fail(c, 400, 'name', 'נא להזין שם.');
  if (!phone.success || !phone.data) return fail(c, 400, 'phone', 'נא להזין מספר נייד ישראלי, למשל 050-1234567.');
  if (!(await isHuman(c, b.turnstile, 'interest'))) return fail(c, 403, 'robot', NOT_HUMAN);
  const token = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('');
  const res = await db.prepare("INSERT INTO interests (id, topic, name, phone, token_hash, created_at) VALUES (?, 'football', ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(crypto.randomUUID(), name.data, phone.data, await hashToken(token), new Date().toISOString()).run();
  if (!res.meta.changes) return fail(c, 409, 'duplicate', 'הפרטים האלה כבר ברשימה. תודה!');
  return c.json({ ok: true, token, count: await total(db) });
});

/** Mounted under /api/admin/interest, after sign-in was checked. */
export const interestAdmin = new Hono<App>();
interestAdmin.use(allow('users.contact'));
const log = (db: D1Database, actor: string, action: string, detail = {}) =>
  db.prepare('INSERT INTO audit_logs (actor_id, action, detail) VALUES (?, ?, ?)').bind(actor, action, JSON.stringify(detail)).run();
type Row = { id: string; name: string; phone: string; created_at: string };
const list = async (db: D1Database, max: number) =>
  (await db.prepare("SELECT id, name, phone, created_at FROM interests WHERE topic = 'football' ORDER BY created_at DESC, id LIMIT ?").bind(max).all<Row>()).results;

interestAdmin.get('/', async c => c.json({
  ok: true, total: await total(c.env.DB!), people: (await list(c.env.DB!, 500)).map(r => ({ id: r.id, name: r.name, phone: r.phone, createdAt: r.created_at }))
}));
interestAdmin.get('/people.csv', allow('users.export'), async c => {
  const rows = await list(c.env.DB!, 5000);
  await log(c.env.DB!, c.get('user').id, 'interest.exported', { rows: rows.length });
  return csv(c, 'football.csv', [['שם', 'טלפון', 'תאריך'], ...rows.map(r => [r.name, r.phone.replace(/^(\d{3})/, '$1-'), r.created_at.slice(0, 10)])]);
});
interestAdmin.delete('/:id', allow('events.manage'), async c => {
  const res = await c.env.DB!.prepare('DELETE FROM interests WHERE id = ?').bind(c.req.param('id')).run();
  if (!res.meta.changes) return fail(c, 404, 'not_found', 'היא כבר לא ברשימה.');
  await log(c.env.DB!, c.get('user').id, 'interest.removed');
  return c.json({ ok: true });
});
