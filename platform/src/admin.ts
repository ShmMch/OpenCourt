import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { contentAdmin } from './content';
import { eventsAdmin } from './events-admin';
import { interestAdmin } from './interest';
import { messagesAdmin } from './messages';
import { allow, csv, fail, nameField, needAccounts, phoneField, readBody, requireUser, type App } from './http';
import { reports } from './reports';
import { settings } from './settings';
import { assignableRoles, can, canActOn, permissionForStatus, ROLES } from './permissions';
import { releasePlaces, reserveUpcoming } from './registrations';
import { changeUser, getUser, USER_COLUMNS, type User } from './users';

const PAGE = 50;
export const admin = new Hono<App>();
admin.use(needAccounts, requireUser, allow('users.view'));
admin.route('/', eventsAdmin);
admin.route('/interest', interestAdmin);
admin.route('/messages', messagesAdmin);
admin.route('/content', contentAdmin);
admin.route('/reports', reports);
admin.route('/settings', settings);

/** Only fields the viewer may see. */
function view(viewer: User, u: User) {
  return {
    id: u.id, name: u.name, role: u.role, status: u.status, complete: !!u.adult_confirmed_at,
    createdAt: u.created_at, lastActiveAt: u.last_active_at,
    ...(can(viewer, 'users.contact') ? { email: u.email, phone: u.phone } : {})
  };
}

function filters(c: Context<App>) {
  const q = (c.req.query('q') ?? '').trim().slice(0, 60);
  const where: string[] = [], bind: string[] = [];
  const status = c.req.query('status'), role = c.req.query('role');
  if (status) { where.push('status = ?'); bind.push(status); }
  if (role) { where.push('role = ?'); bind.push(role); }
  if (q) {
    // Someone who may not see emails and phones must not be able to discover them by searching.
    const cols = can(c.get('user'), 'users.contact') ? ['name', 'email', 'phone'] : ['name'];
    where.push(`(${cols.map(x => `${x} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    bind.push(...cols.map(() => `%${q.replace(/[\\%_]/g, '\\$&')}%`));
  }
  return { sql: where.length ? ` WHERE ${where.join(' AND ')}` : '', bind };
}
const pageOf = (c: Context) => Math.min(1000, Math.max(0, Math.trunc(Number(c.req.query('page'))) || 0));

admin.get('/summary', async c => {
  const { results } = await c.env.DB!.prepare('SELECT status, count(*) AS n FROM users GROUP BY status').all<{ status: string; n: number }>();
  const by = Object.fromEntries(results.map(r => [r.status, r.n]));
  return c.json({ ok: true, pending: by.pending ?? 0, active: by.active ?? 0, suspended: by.suspended ?? 0, rejected: by.rejected ?? 0 });
});

admin.get('/users', async c => {
  const f = filters(c), page = pageOf(c);
  const { results } = await c.env.DB!.prepare(`SELECT ${USER_COLUMNS} FROM users${f.sql} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
    .bind(...f.bind, PAGE + 1, page * PAGE).all<User>();
  return c.json({ ok: true, page, more: results.length > PAGE, users: results.slice(0, PAGE).map(u => view(c.get('user'), u)) });
});

const ROLE_NAME = { member: 'חברה', moderator: 'רכזת', admin: 'מנהלת', super: 'מנהלת־על' }, STATUS_NAME = { pending: 'ממתינה', active: 'פעילה', rejected: 'נדחתה', suspended: 'מושעית' };
admin.get('/users.csv', allow('users.export'), async c => {
  const f = filters(c), db = c.env.DB!;
  const { results } = await db.prepare(`SELECT ${USER_COLUMNS} FROM users${f.sql} ORDER BY created_at DESC, id LIMIT 5000`).bind(...f.bind).all<User>();
  await db.prepare("INSERT INTO audit_logs (actor_id, action, detail) VALUES (?, 'users.exported', ?)").bind(c.get('user').id, JSON.stringify({ rows: results.length })).run();
  return csv(c, 'members.csv', [['שם', 'אימייל', 'טלפון', 'תפקיד', 'סטטוס', 'תאריך הצטרפות'],
    ...results.map(u => [u.name, u.email, u.phone?.replace(/^(\d{3})/, '$1-'), ROLE_NAME[u.role], STATUS_NAME[u.status], u.created_at.slice(0, 10)])]);
});

admin.get('/users/:id', async c => {
  const db = c.env.DB!, viewer = c.get('user');
  const u = await getUser(db, c.req.param('id'));
  if (!u) return fail(c, 404, 'not_found', 'החברה לא נמצאה.');
  const act = canActOn(viewer, u);
  const notes = can(viewer, 'users.notes')
    ? (await db.prepare('SELECT n.id, n.body, n.created_at AS createdAt, a.name AS author FROM user_notes n LEFT JOIN users a ON a.id = n.author_id WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 100').bind(u.id).all()).results
    : undefined;
  return c.json({
    ok: true, user: view(viewer, u), notes,
    actions: {
      statuses: act ? (['active', 'rejected', 'suspended'] as const).filter(s => {
        const p = permissionForStatus(u.status, s);
        return p && can(viewer, p) && (s !== 'active' || u.adult_confirmed_at);
      }) : [],
      roles: act && u.status === 'active' ? assignableRoles(viewer).filter(r => r !== u.role) : [],
      edit: act && can(viewer, 'users.edit')
    }
  });
});

/** Loads the target and refuses early when the actor may not touch her. */
async function target(c: Context<App>): Promise<User | Response> {
  const u = await getUser(c.env.DB!, c.req.param('id')!);
  if (!u) return fail(c, 404, 'not_found', 'החברה לא נמצאה.');
  if (!canActOn(c.get('user'), u)) return fail(c, 403, 'forbidden', 'אין לך הרשאה לפעולה הזו.');
  return u;
}
const done = (c: Context, ok: boolean) => ok ? c.json({ ok: true })
  : fail(c, 409, 'conflict', 'הפעולה לא בוצעה: הפרטים השתנו בינתיים, או שזו מנהלת־העל האחרונה. כדאי לרענן.');

admin.patch('/users/:id', allow('users.edit'), async c => {
  const body = await readBody(c, z.object({ name: nameField, phone: phoneField }));
  if (!body) return fail(c, 400, 'invalid', 'כדאי לבדוק את השם ואת מספר הטלפון.');
  const u = await target(c);
  if (u instanceof Response) return u;
  const fields = (['name', 'phone'] as const).filter(k => body[k] !== u[k]);
  if (!fields.length) return c.json({ ok: true });
  return done(c, await changeUser(c.env.DB!, c.get('user').id, u, body, 'user.edited', { fields }));
});

admin.post('/users/:id/status', async c => {
  const body = await readBody(c, z.object({ status: z.enum(['active', 'rejected', 'suspended']) }));
  if (!body) return fail(c, 400, 'invalid', 'הסטטוס לא מוכר.');
  const u = await target(c);
  if (u instanceof Response) return u;
  const p = permissionForStatus(u.status, body.status);
  if (!p) return fail(c, 409, 'conflict', 'אי אפשר לעבור לסטטוס הזה מהמצב הנוכחי.');
  if (!can(c.get('user'), p)) return fail(c, 403, 'forbidden', 'אין לך הרשאה לפעולה הזו.');
  if (body.status === 'active' && !u.adult_confirmed_at) return fail(c, 409, 'incomplete', 'היא עוד לא השלימה את ההרשמה.');
  const changed = await changeUser(c.env.DB!, c.get('user').id, u, { status: body.status }, 'user.status', { from: u.status, to: body.status });
  if (changed && body.status === 'suspended') await releasePlaces(c.env.DB!, 'user_id', u.id, new Date().toISOString());
  if (changed && u.status === 'suspended') await reserveUpcoming(c.env.DB!, new Date().toISOString());
  return done(c, changed);
});

admin.post('/users/:id/role', allow('users.role'), async c => {
  const body = await readBody(c, z.object({ role: z.enum(ROLES) }));
  if (!body) return fail(c, 400, 'invalid', 'התפקיד לא מוכר.');
  const u = await target(c);
  if (u instanceof Response) return u;
  if (!assignableRoles(c.get('user')).includes(body.role)) return fail(c, 403, 'forbidden', 'אין לך הרשאה למנות לתפקיד הזה.');
  if (u.status !== 'active') return fail(c, 409, 'conflict', 'אפשר לשנות תפקיד רק לחשבון פעיל.');
  if (u.role === body.role) return c.json({ ok: true });
  return done(c, await changeUser(c.env.DB!, c.get('user').id, u, { role: body.role }, 'user.role', { from: u.role, to: body.role }));
});

admin.post('/users/:id/notes', allow('users.notes'), async c => {
  const body = await readBody(c, z.object({ body: z.string().trim().min(1).max(1000) }));
  if (!body) return fail(c, 400, 'invalid', 'ההערה ריקה או ארוכה מדי.');
  const db = c.env.DB!, u = await getUser(db, c.req.param('id'));
  if (!u) return fail(c, 404, 'not_found', 'החברה לא נמצאה.');
  await db.batch([
    db.prepare('INSERT INTO user_notes (id, user_id, author_id, body) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), u.id, c.get('user').id, body.body),
    db.prepare("INSERT INTO audit_logs (actor_id, action, target_id) VALUES (?, 'user.note_added', ?)").bind(c.get('user').id, u.id)
  ]);
  return c.json({ ok: true });
});

admin.get('/audit', allow('audit.view'), async c => {
  const page = pageOf(c);
  const { results } = await c.env.DB!.prepare(`SELECT l.id, l.action, l.detail, l.created_at AS createdAt, a.name AS actor, coalesce(t.name, e.title) AS target, e.starts_at AS startsAt
    FROM audit_logs l LEFT JOIN users a ON a.id = l.actor_id LEFT JOIN users t ON t.id = l.target_id LEFT JOIN events e ON e.id = l.target_id ORDER BY l.id DESC LIMIT ? OFFSET ?`)
    .bind(PAGE + 1, page * PAGE).all<{ detail: string }>();
  return c.json({ ok: true, page, more: results.length > PAGE, entries: results.slice(0, PAGE).map(r => ({ ...r, detail: JSON.parse(r.detail) })) });
});
