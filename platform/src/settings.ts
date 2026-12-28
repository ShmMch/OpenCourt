import { Hono } from 'hono';
import { z } from 'zod';
import { allow, fail, readBody, type App } from './http';
import { addMonths } from './time';

/** Mounted under /api/admin/settings. Super administrators only. */
export const settings = new Hono<App>();
settings.use(allow('settings.edit'));

const REMOVED = 'פרטים שנמחקו';
const OLD_GUESTS = `user_id IS NULL AND (phone IS NOT NULL OR token_hash IS NOT NULL OR name NOT IN ('${REMOVED}', 'חשבון שנמחק')) AND event_id IN (SELECT id FROM events WHERE ends_at < ?1)`;
const CHOICES = [6, 12, 24];

/** Months after which details are removed. Null means that the owner has not chosen, and nothing is removed. */
async function months(db: D1Database): Promise<number | null> {
  const r = await db.prepare("SELECT value FROM settings WHERE key = 'retention_months'").first<{ value: string }>();
  return r && CHOICES.includes(Number(r.value)) ? Number(r.value) : null;
}

/** Nightly: remove names and phones of guests from old games, and old messages. The games keep their numbers. */
export async function purge(db: D1Database, now: string): Promise<void> {
  const n = await months(db);
  if (!n) return;
  const before = addMonths(now, -n);
  const [, guests, messages, notices] = await db.batch([
    // One random key for each person first, so reports still know that three games were one player.
    db.prepare(`UPDATE registrations SET person_key = coalesce(
        (SELECT o.person_key FROM registrations o WHERE o.phone = registrations.phone AND o.name = registrations.name AND o.user_id IS NULL AND o.person_key IS NOT NULL LIMIT 1),
        (SELECT min(o.id) FROM registrations o WHERE o.phone = registrations.phone AND o.name = registrations.name AND o.user_id IS NULL))
      WHERE user_id IS NULL AND phone IS NOT NULL AND person_key IS NULL`),
    db.prepare(`UPDATE registrations SET name = '${REMOVED}', phone = NULL, token_hash = NULL WHERE ${OLD_GUESTS}`).bind(before),
    db.prepare("DELETE FROM announcements WHERE created_at < ?1 AND (expires_at IS NULL OR expires_at < ?1)").bind(before),
    db.prepare('DELETE FROM notifications WHERE created_at < ?1').bind(before)
  ]);
  const detail = { guests: guests!.meta.changes, messages: messages!.meta.changes, notices: notices!.meta.changes };
  if (detail.guests + detail.messages + detail.notices) await db.prepare("INSERT INTO audit_logs (action, detail) VALUES ('data.purged', ?)").bind(JSON.stringify(detail)).run();
}

settings.get('/', async c => {
  const db = c.env.DB!, now = new Date().toISOString();
  const counts = await db.batch<{ n: number }>(CHOICES.map(m => db.prepare(`SELECT count(*) AS n FROM registrations WHERE ${OLD_GUESTS}`).bind(addMonths(now, -m))));
  return c.json({ ok: true, retentionMonths: await months(db), choices: CHOICES.map((m, i) => ({ months: m, guests: counts[i]!.results[0]!.n })) });
});
settings.put('/', async c => {
  const b = await readBody(c, z.object({ retentionMonths: z.number().refine(n => CHOICES.includes(n)).nullable() }));
  if (!b) return fail(c, 400, 'invalid', 'הבחירה לא מוכרת.');
  const db = c.env.DB!, actor = c.get('user').id;
  await db.batch([
    db.prepare(`INSERT INTO settings (key, value, updated_by, updated_at) VALUES ('retention_months', ?1, ?2, ?3)
      ON CONFLICT (key) DO UPDATE SET value = ?1, updated_by = ?2, updated_at = ?3`).bind(String(b.retentionMonths ?? ''), actor, new Date().toISOString()),
    db.prepare("INSERT INTO audit_logs (actor_id, action, detail) VALUES (?, 'settings.saved', ?)").bind(actor, JSON.stringify(b))
  ]);
  return c.json({ ok: true });
});

// Parents before children, so a restore can insert in this order. Sessions are left out: nobody can sign in with a backup.
export const BACKUP_TABLES = ['users', 'accounts', 'user_notes', 'events', 'passes', 'registrations', 'pass_entries', 'interests', 'announcements', 'notifications', 'content_versions', 'posts', 'settings', 'past_payments', 'audit_logs'];
settings.get('/backup.json', async c => {
  const db = c.env.DB!, now = new Date().toISOString();
  const res = await db.batch(BACKUP_TABLES.map(t => db.prepare(`SELECT * FROM ${t}`)));
  await db.prepare("INSERT INTO audit_logs (actor_id, action) VALUES (?, 'backup.downloaded')").bind(c.get('user').id).run();
  return c.json({ format: 1, createdAt: now, tables: Object.fromEntries(BACKUP_TABLES.map((t, i) => [t, res[i]!.results])) }, 200, {
    'Content-Disposition': `attachment; filename="opencourt-backup-${now.slice(0, 10)}.json"`
  });
});
