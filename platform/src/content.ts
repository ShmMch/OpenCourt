import { Hono } from 'hono';
import { z } from 'zod';
import { allow, fail, limit, readBody, type App } from './http';

const SECTIONS = ['faq', 'rules'] as const;
type Row = { id: number; section: string; items: string; created_at: string };
const latest = (db: D1Database) => db.prepare('SELECT * FROM content_versions WHERE id IN (SELECT max(id) FROM content_versions GROUP BY section)').all<Row>();

/** Edited texts for the home page. A section that was never edited is null, and the page keeps its built-in text. */
export const content = new Hono<App>();
content.get('/', limit('API_LIMITER', 'content'), async c => {
  const rows = c.env.DB ? (await latest(c.env.DB)).results : [];
  const get = (s: string) => { const r = rows.find(r => r.section === s); return r ? JSON.parse(r.items) : null; };
  return c.json({ ok: true, faq: get('faq'), rules: get('rules') });
});

/** Mounted under /api/admin/content. */
export const contentAdmin = new Hono<App>();
contentAdmin.use(allow('content.edit'));

// The page shows everything as plain text. Tags are refused so that nobody publishes them by mistake.
const plain = (max: number) => z.string().trim().min(2).max(max).refine(s => !/<[a-z!/?]/i.test(s));
const Save = z.object({
  base: z.number().int().min(0),
  items: z.array(z.object({ title: plain(200), body: plain(3000), post: z.number().int().min(0).max(99).optional() })).min(1).max(40)
});

contentAdmin.get('/:section', async c => {
  const section = c.req.param('section');
  if (!SECTIONS.includes(section as never)) return fail(c, 404, 'not_found', 'לא נמצא.');
  const { results } = await c.env.DB!.prepare(`SELECT v.id, v.items, v.created_at, u.name AS author FROM content_versions v LEFT JOIN users u ON u.id = v.created_by
    WHERE v.section = ? ORDER BY v.id DESC LIMIT 20`).bind(section).all<Row & { author: string | null }>();
  return c.json({ ok: true, versions: results.map(r => ({ id: r.id, items: JSON.parse(r.items), createdAt: r.created_at, author: r.author })) });
});

contentAdmin.put('/:section', async c => {
  const section = c.req.param('section');
  if (!SECTIONS.includes(section as never)) return fail(c, 404, 'not_found', 'לא נמצא.');
  const b = await readBody(c, Save);
  if (!b) return fail(c, 400, 'invalid', 'לכל פריט צריך כותרת וטקסט, בלי קוד HTML. כותרת עד 200 תווים, טקסט עד 3,000.');
  const db = c.env.DB!, now = new Date().toISOString(), actor = c.get('user').id;
  // Refused when someone else saved after this editor was opened.
  const res = await db.prepare(`INSERT INTO content_versions (section, items, created_by, created_at) SELECT ?1, ?2, ?3, ?4
    WHERE coalesce((SELECT max(id) FROM content_versions WHERE section = ?1), 0) = ?5`).bind(section, JSON.stringify(b.items), actor, now, b.base).run();
  if (!res.meta.changes) return fail(c, 409, 'conflict', 'מישהי שמרה גרסה חדשה בינתיים. העתיקי את השינוי שלך, רענני את הדף ונסי שוב.');
  await db.prepare("INSERT INTO audit_logs (actor_id, action, detail) VALUES (?, 'content.saved', ?)").bind(actor, JSON.stringify({ section, items: b.items.length })).run();
  return c.json({ ok: true });
});
