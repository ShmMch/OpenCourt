import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { app } from '../src/index';
import type { AccountsEnv } from '../src/env';
import type { Role, Status } from '../src/permissions';

export const ORIGIN = 'https://test.example';
export const SECRET = 'test-secret-only-for-automated-tests-000';

/** A real local D1 database, in memory, with the real migrations. */
export async function makeEnv(extra: Partial<AccountsEnv> = {}) {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: false });
  const dir = path.resolve(import.meta.dirname, '../migrations');
  for (const f of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
    const sql = (await readFile(path.join(dir, f), 'utf8')).replace(/--.*$/gm, '');
    // Split on statements, keeping trigger bodies whole.
    const parts = sql.match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g) ?? [];
    await proxy.env.DB.batch(parts.map(s => s.trim()).filter(Boolean).map(s => proxy.env.DB.prepare(s)));
  }
  const env = {
    APP_ENV: 'staging', DB: proxy.env.DB, ASSETS: { fetch: async () => new Response('asset') } as never,
    BETTER_AUTH_SECRET: SECRET, GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test', ...extra
  } as AccountsEnv;
  return { env, db: proxy.env.DB, dispose: () => proxy.dispose() };
}

export async function sessionCookie(db: D1Database, userId: string, prefix = '__Secure-') {
  const token = crypto.randomUUID().replaceAll('-', '');
  const now = new Date().toISOString();
  await db.prepare('INSERT INTO sessions (id, user_id, token, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), userId, token, new Date(Date.now() + 86400e3).toISOString(), now, now).run();
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token))).toString('base64');
  return `${prefix}better-auth.session_token=${encodeURIComponent(`${token}.${sig}`)}`;
}

let n = 0;
export async function addUser(db: D1Database, role: Role, status: Status = 'active', over: { name?: string; email?: string; complete?: boolean } = {}) {
  const id = `u${++n}`;
  await db.prepare('INSERT INTO users (id, name, email, email_verified, phone, role, status, adult_confirmed_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)')
    .bind(id, over.name ?? `בדיקה ${n}`, over.email ?? `${id}@example.test`, '0500000000', role, status, over.complete === false ? null : '2026-01-01T00:00:00.000Z').run();
  return { id, cookie: await sessionCookie(db, id) };
}

export const caller = (env: AccountsEnv) => (cookie: string | null, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(ORIGIN + url, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...headers }
  }, env);
