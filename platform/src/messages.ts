import { Hono } from 'hono';
import { z } from 'zod';
import { allow, fail, limit, readBody, type App } from './http';
import { israelToUtc } from './time';

// ---- notices on the home page ----
export const notices = new Hono<App>();
notices.get('/', limit('API_LIMITER', 'notices'), async c => {
  if (!c.env.DB) return c.json({ ok: true, notices: [] });
  const { results } = await c.env.DB.prepare("SELECT body FROM announcements WHERE audience = 'site' AND withdrawn_at IS NULL AND expires_at > ? ORDER BY created_at DESC, id LIMIT 3")
    .bind(new Date().toISOString()).all<{ body: string }>();
  return c.json({ ok: true, notices: results.map(r => r.body) });
});

// ---- a member's own messages, mounted under /api/me/messages ----
export const myMessages = new Hono<App>();
myMessages.get('/', async c => {
  const { results } = await c.env.DB!.prepare(`SELECT n.id, n.kind, n.read_at, n.created_at, a.body, e.title, e.starts_at, e.place FROM notifications n
    LEFT JOIN announcements a ON a.id = n.announcement_id LEFT JOIN events e ON e.id = coalesce(n.event_id, CASE a.audience WHEN 'event' THEN a.target_id END)
    WHERE n.user_id = ? AND a.withdrawn_at IS NULL ORDER BY n.id DESC LIMIT 50`).bind(c.get('user').id)
    .all<{ id: number; kind: string; read_at: string | null; created_at: string; body: string | null; title: string | null; starts_at: string | null; place: string | null }>();
  return c.json({ ok: true, messages: results.map(m => ({ id: m.id, kind: m.kind, isNew: !m.read_at, createdAt: m.created_at, body: m.body, game: m.title && { title: m.title, startsAt: m.starts_at, place: m.place } })) });
});
myMessages.post('/read', async c => {
  const b = await readBody(c, z.object({ upTo: z.number().int().positive() }));
  if (!b) return fail(c, 400, 'invalid', 'הבקשה לא תקינה.');
  await c.env.DB!.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND id <= ? AND read_at IS NULL').bind(new Date().toISOString(), c.get('user').id, b.upTo).run();
  return c.json({ ok: true });
});

// ---- sending, mounted under /api/admin/messages ----
export const messagesAdmin = new Hono<App>();
messagesAdmin.use(allow('messages.send'));

const text = z.string().trim().min(2).max(1000);
const Send = z.discriminatedUnion('audience', [
  z.object({ id: z.uuid(), audience: z.literal('site'), body: text, until: z.string().max(20) }),
  z.object({ id: z.uuid(), audience: z.literal('all'), body: text }),
  z.object({ id: z.uuid(), audience: z.enum(['user', 'event']), body: text, targetId: z.string().min(1).max(64) })
]);

messagesAdmin.get('/', async c => {
  const now = new Date().toISOString();
  const { results } = await c.env.DB!.prepare(`SELECT a.id, a.audience, a.body, a.expires_at, a.created_at, a.withdrawn_at, u.name AS author, coalesce(t.name, e.title) AS target, e.starts_at,
      (SELECT count(*) FROM notifications WHERE announcement_id = a.id) AS sent, (SELECT count(read_at) FROM notifications WHERE announcement_id = a.id) AS seen
    FROM announcements a LEFT JOIN users u ON u.id = a.created_by LEFT JOIN users t ON a.audience = 'user' AND t.id = a.target_id LEFT JOIN events e ON a.audience = 'event' AND e.id = a.target_id
    ORDER BY a.created_at DESC, a.id LIMIT 50`).all<Record<string, any>>();
  return c.json({ ok: true, messages: results.map(m => ({
    id: m.id, audience: m.audience, body: m.body, until: m.expires_at, createdAt: m.created_at, author: m.author, target: m.target, startsAt: m.starts_at, sent: m.sent, seen: m.seen,
    state: m.withdrawn_at ? 'withdrawn' : m.expires_at && m.expires_at <= now ? 'expired' : 'live'
  })) });
});

messagesAdmin.post('/', async c => {
  const b = await readBody(c, Send);
  if (!b) return fail(c, 400, 'invalid', 'צריך לכתוב הודעה, עד 1,000 תווים.');
  const db = c.env.DB!, now = new Date().toISOString(), actor = c.get('user').id;
  const target = 'targetId' in b ? b.targetId : null;
  const until = b.audience === 'site' ? israelToUtc(b.until) : null;
  if (b.audience === 'site' && (!until || until <= now)) return fail(c, 400, 'until', 'צריך לבחור עד מתי להציג את ההודעה, בזמן שעוד לא עבר.');
  if (b.audience === 'user' && !(await db.prepare("SELECT 1 FROM users WHERE id = ? AND status <> 'suspended'").bind(target).first())) return fail(c, 404, 'not_found', 'החברה לא נמצאה.');
  if (b.audience === 'event' && !(await db.prepare("SELECT 1 FROM events WHERE id = ? AND state <> 'draft'").bind(target).first())) return fail(c, 404, 'not_found', 'המשחק לא נמצא.');

  // The page creates the id, so a second click or a retry cannot send twice.
  const people = { site: 'SELECT NULL AS id WHERE 0', all: "SELECT id FROM users WHERE status = 'active'", user: 'SELECT id FROM users WHERE id = ?2',
    event: "SELECT DISTINCT user_id AS id FROM registrations WHERE event_id = ?2 AND status <> 'cancelled' AND user_id IS NOT NULL" }[b.audience];
  const [ins] = await db.batch([
    db.prepare('INSERT INTO announcements (id, audience, target_id, body, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(b.id, b.audience, target, b.body, until, actor, now),
    db.prepare(`INSERT INTO notifications (user_id, kind, announcement_id, dedupe_key, created_at) SELECT p.id, 'message', a.id, 'message:' || a.id || ':' || p.id, a.created_at
      FROM announcements a JOIN (${people}) p WHERE a.id = ?1 AND a.created_at = ?3 AND a.created_by = ?4 AND ?2 IS a.target_id ON CONFLICT DO NOTHING`).bind(b.id, target, now, actor)
  ]);
  if (!ins!.meta.changes) return c.json({ ok: true, repeated: true, sent: 0, guests: 0 });
  const n = await db.prepare(`SELECT (SELECT count(*) FROM notifications WHERE announcement_id = ?1) AS sent,
    (SELECT count(*) FROM registrations WHERE event_id = ?2 AND status <> 'cancelled' AND user_id IS NULL) AS guests`).bind(b.id, target).first<{ sent: number; guests: number }>();
  await db.prepare("INSERT INTO audit_logs (actor_id, action, target_id, detail) VALUES (?, 'message.sent', ?, ?)").bind(actor, target, JSON.stringify({ audience: b.audience, sent: n!.sent })).run();
  return c.json({ ok: true, ...n });
});

messagesAdmin.delete('/:id', async c => {
  const db = c.env.DB!, id = c.req.param('id');
  const r = await db.prepare('UPDATE announcements SET withdrawn_at = ? WHERE id = ? AND withdrawn_at IS NULL RETURNING audience, target_id').bind(new Date().toISOString(), id).first<{ audience: string; target_id: string | null }>();
  if (!r) return fail(c, 404, 'not_found', 'ההודעה כבר הוסרה.');
  await db.prepare("INSERT INTO audit_logs (actor_id, action, target_id, detail) VALUES (?, 'message.withdrawn', ?, ?)").bind(c.get('user').id, r.target_id, JSON.stringify({ audience: r.audience })).run();
  return c.json({ ok: true });
});
