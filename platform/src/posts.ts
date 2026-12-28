import { Hono } from 'hono';
import { z } from 'zod';
import { fail, plain, readBody, type App } from './http';

type Post = { id: string; title: string; tag: string; lede: string; body: string; state: 'draft' | 'published'; version: number; published_at: string | null; updated_at: string };

/** Published posts for the home page, newest first. */
export const publishedPosts = async (db: D1Database) =>
  (await db.prepare("SELECT id, title, tag, lede, body FROM posts WHERE state = 'published' ORDER BY published_at DESC, id LIMIT 100").all<Pick<Post, 'id' | 'title' | 'tag' | 'lede' | 'body'>>()).results;

const Save = z.object({ title: plain(150), tag: plain(30), lede: plain(500), body: plain(20000), state: z.enum(['draft', 'published']) });
// A new wording for a post that ships with the site. It replaces that post, and deleting it brings the original back.
const BUILT_IN = /^builtin-\d{1,2}$/;
const CONFLICT = 'מישהי שמרה את הפוסט בינתיים. העתיקי את השינוי שלך, חזרי לרשימה ופתחי אותו שוב.';
const INVALID = 'צריך כותרת (עד 150 תווים), נושא (עד 30), פתיח (עד 500) וטקסט (עד 20,000), בלי קוד HTML.';
const log = (db: D1Database, actor: string, action: string, title: string) =>
  db.prepare('INSERT INTO audit_logs (actor_id, action, detail) SELECT ?, ?, ? WHERE changes() > 0').bind(actor, action, JSON.stringify({ title }));

/** Mounted under /api/admin/content/posts, behind the content.edit permission. */
export const postsAdmin = new Hono<App>();

postsAdmin.get('/', async c => {
  const { results } = await c.env.DB!.prepare('SELECT id, title, tag, lede, body, state, version, published_at, updated_at FROM posts ORDER BY coalesce(published_at, created_at) DESC, id').all<Post>();
  return c.json({ ok: true, posts: results.map(({ published_at, updated_at, ...p }) => ({ ...p, publishedAt: published_at, updatedAt: updated_at })) });
});

postsAdmin.post('/', async c => {
  // The page chooses the id, so that a repeated request does not create the post twice.
  const b = await readBody(c, Save.extend({ id: z.union([z.uuid(), z.string().regex(BUILT_IN)]) }).refine(b => b.state === 'published' || !BUILT_IN.test(b.id)));
  if (!b) return fail(c, 400, 'invalid', INVALID);
  const db = c.env.DB!, now = new Date().toISOString(), actor = c.get('user').id;
  const [res] = await db.batch([
    db.prepare(`INSERT INTO posts (id, title, tag, lede, body, state, published_at, created_by, created_at, updated_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9) ON CONFLICT (id) DO NOTHING`).bind(b.id, b.title, b.tag, b.lede, b.body, b.state, b.state === 'published' ? now : null, actor, now),
    log(db, actor, b.state === 'published' ? 'post.published' : 'post.saved', b.title)
  ]);
  if (!res!.meta.changes && BUILT_IN.test(b.id)) return fail(c, 409, 'conflict', CONFLICT);
  return c.json({ ok: true, id: b.id });
});

postsAdmin.put('/:id', async c => {
  const b = await readBody(c, Save.extend({ version: z.number().int().min(1) }));
  const id = c.req.param('id');
  if (!b || (b.state === 'draft' && BUILT_IN.test(id))) return fail(c, 400, 'invalid', INVALID);
  const db = c.env.DB!, now = new Date().toISOString();
  // Refused when someone else saved after this editor was opened.
  const [res] = await db.batch([
    db.prepare(`UPDATE posts SET title = ?1, tag = ?2, lede = ?3, body = ?4, state = ?5, version = version + 1, updated_at = ?6,
      published_at = CASE WHEN ?5 = 'published' THEN coalesce(published_at, ?6) ELSE published_at END WHERE id = ?7 AND version = ?8`)
      .bind(b.title, b.tag, b.lede, b.body, b.state, now, id, b.version),
    log(db, c.get('user').id, b.state === 'published' ? 'post.published' : 'post.saved', b.title)
  ]);
  if (res!.meta.changes) return c.json({ ok: true, id });
  return await db.prepare('SELECT 1 FROM posts WHERE id = ?').bind(id).first()
    ? fail(c, 409, 'conflict', CONFLICT)
    : fail(c, 404, 'not_found', 'הפוסט לא נמצא. אולי הוא נמחק.');
});

postsAdmin.delete('/:id', async c => {
  const db = c.env.DB!, id = c.req.param('id');
  const post = await db.prepare('SELECT title FROM posts WHERE id = ?').bind(id).first<{ title: string }>();
  if (!post) return fail(c, 404, 'not_found', 'הפוסט לא נמצא. אולי הוא נמחק.');
  await db.batch([db.prepare('DELETE FROM posts WHERE id = ?').bind(id), log(db, c.get('user').id, 'post.deleted', post.title)]);
  return c.json({ ok: true });
});
