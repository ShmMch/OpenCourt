import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { accountsReady, type AccountsEnv, type Env } from './env';
import { can, type Permission } from './permissions';
import { getUser, type User } from './users';

export type App = { Bindings: Env; Variables: { user: User } };

export const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503, code: string, message: string) =>
  c.json({ ok: false, code, message }, status);

/** Changes are accepted only from our own pages. */
export const sameOrigin: MiddlewareHandler<App> = async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method) && c.req.header('origin') !== new URL(c.req.url).origin)
    return fail(c, 403, 'bad_origin', 'הבקשה נחסמה.');
  await next();
};

export const needAccounts: MiddlewareHandler<App> = async (c, next) => {
  if (!accountsReady(c.env)) return fail(c, 503, 'accounts_off', 'החשבונות עוד לא פעילים.');
  await next();
};

/** Counted per address and per kind of use, because phones on one network can share an address. */
export const limit = (name: 'AUTH_LIMITER' | 'API_LIMITER', use: string): MiddlewareHandler<App> => async (c, next) => {
  const limiter = c.env[name];
  if (limiter && !(await limiter.limit({ key: `${use}:${c.req.header('cf-connecting-ip') ?? 'unknown'}` })).success)
    return fail(c, 429, 'rate_limited', 'יותר מדי בקשות. נסי שוב בעוד דקה.');
  await next();
};

/** Loads the signed-in user fresh from the database, so role and status changes apply immediately. */
/** The member behind a public page, if any. Costs nothing for visitors without a session. */
export async function visitor(c: Context<App>): Promise<User | null> {
  if (!accountsReady(c.env) || !/session_token=/.test(c.req.header('cookie') ?? '')) return null;
  const { getAuth } = await import('./auth');
  const s = await getAuth(c.env as AccountsEnv, new URL(c.req.url).origin).api.getSession({ headers: c.req.raw.headers });
  const user = s && (await getUser(c.env.DB!, s.user.id));
  return user && user.status !== 'suspended' ? user : null;
}

export const requireUser: MiddlewareHandler<App> = async (c, next) => {
  const env = c.env as AccountsEnv;
  // Most visitors have no session: answer them without loading the auth library.
  if (!/session_token=/.test(c.req.header('cookie') ?? '')) return fail(c, 401, 'signed_out', 'צריך להתחבר.');
  const { getAuth } = await import('./auth');
  const { headers, response } = await getAuth(env, new URL(c.req.url).origin).api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
  const user = response && (await getUser(env.DB, response.user.id));
  if (!user || user.status === 'suspended') return fail(c, 401, 'signed_out', 'צריך להתחבר.');
  c.set('user', user);
  if (!user.last_active_at || Date.now() - Date.parse(user.last_active_at) > 3600e3)
    await env.DB.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(new Date().toISOString(), user.id).run();
  await next();
  for (const cookie of headers.getSetCookie()) c.header('Set-Cookie', cookie, { append: true });
};

export const allow = (p: Permission): MiddlewareHandler<App> => async (c, next) => {
  if (!can(c.get('user'), p)) return fail(c, 403, 'forbidden', 'אין לך הרשאה לפעולה הזו.');
  await next();
};

export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  const r = schema.safeParse(await c.req.json().catch(() => null));
  return r.success ? r.data : null;
}

export const nameField = z.string().trim().min(2).max(60);
/** Israeli mobile number, stored as 05XXXXXXXX. An empty value means no phone. */
export const phoneField = z.string().max(25).transform((v, ctx) => {
  let d = v.replace(/[^\d+]/g, '');
  if (!d) return null;
  d = d.replace(/^\+?972/, '0');
  if (!/^05\d{8}$/.test(d)) { ctx.addIssue({ code: 'custom', message: 'phone' }); return z.NEVER; }
  return d;
});

// Spreadsheets run cells that start with these characters as formulas.
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
export const csv = (c: Context, name: string, rows: unknown[][]) => c.body('\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n'), 200, {
  'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`
});

// The page shows everything as plain text. Tags are refused so that nobody publishes them by mistake.
export const plain = (max: number) => z.string().trim().min(2).max(max).refine(s => !/<[a-z!/?]/i.test(s));
