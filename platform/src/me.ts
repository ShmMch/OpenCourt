import { Hono } from 'hono';
import { z } from 'zod';
import { fail, nameField, needAccounts, phoneField, readBody, requireUser, type App } from './http';
import { permissionsOf } from './permissions';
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
