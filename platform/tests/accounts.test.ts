import { getMigrations } from 'better-auth/db/migration';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authOptions } from '../src/auth';
import { cleanup } from '../src/users';
import type { Role } from '../src/permissions';
import { addUser, caller, makeEnv, ORIGIN } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>;
let call: ReturnType<typeof caller>;
beforeAll(async () => { t = await makeEnv({ BOOTSTRAP_ADMIN_EMAIL: 'Owner@example.test' }); call = caller(t.env); });
afterAll(() => t.dispose());
beforeEach(async () => { await t.db.batch(['user_notes', 'sessions', 'accounts', 'verifications', 'audit_logs', 'users'].map(x => t.db.prepare(`DELETE FROM ${x}`))); });
const row = (id: string) => t.db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<any>();
const audit = async () => (await t.db.prepare('SELECT * FROM audit_logs ORDER BY id').all<any>()).results;
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;

it('the migration has every table and column the auth library needs', async () => {
  const m = await getMigrations(authOptions(t.env, ORIGIN) as never);
  expect(m.toBeCreated).toEqual([]);
  expect(m.toBeAdded).toEqual([]);
});

describe('Google sign-in', () => {
  afterEach(() => vi.unstubAllGlobals());
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

  async function signIn(profile: { sub: string; email: string; name?: string; email_verified?: boolean }) {
    const start = await call(null, 'POST', '/api/auth/google');
    expect(start.status).toBe(200);
    const url = new URL(((await start.json()) as any).url);
    const cookies = start.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    vi.stubGlobal('fetch', async (u: RequestInfo | URL) => {
      expect(String(u instanceof Request ? u.url : u)).toBe('https://oauth2.googleapis.com/token');
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: 'https://accounts.google.com', aud: 'test-client', iat: now, exp: now + 600, name: 'שם מגוגל', picture: 'https://x.test/p.png', email_verified: true, ...profile };
      return Response.json({ access_token: 'SECRET-ACCESS', refresh_token: 'SECRET-REFRESH', expires_in: 600, token_type: 'Bearer', id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.x` });
    });
    const back = await call(cookies, 'GET', `/api/auth/callback/google?code=abc&state=${url.searchParams.get('state')}`);
    vi.unstubAllGlobals();
    return { url, start, back, session: back.headers.getSetCookie().map(c => c.split(';')[0]!).filter(c => c.includes('session_token')).join('; ') };
  }

  it('creates a pending account and keeps no Google token, photo or address', async () => {
    const { url, back, session } = await signIn({ sub: '1', email: 'new@example.test' });
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe(ORIGIN + '/api/auth/callback/google');
    expect(back.status).toBe(302);
    expect(back.headers.get('location')).toMatch(/\/account$/);
    const cookie = back.headers.getSetCookie().find(c => c.includes('session_token'))!;
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) expect(cookie).toContain(flag);
    expect((await json(call(session, 'GET', '/api/me'))).user).toMatchObject({ status: 'pending', role: 'member', complete: false, permissions: [] });
    const dump = JSON.stringify([(await t.db.prepare('SELECT * FROM users').all()).results, (await t.db.prepare('SELECT * FROM accounts').all()).results, (await t.db.prepare('SELECT * FROM sessions').all()).results]);
    expect(dump).not.toMatch(/SECRET|p\.png/);
  });

  it('returns to the same account the second time', async () => {
    await signIn({ sub: '1', email: 'new@example.test' });
    await signIn({ sub: '1', email: 'new@example.test' });
    expect((await t.db.prepare('SELECT count(*) AS n FROM users').first<any>()).n).toBe(1);
  });

  it('refuses a suspended member', async () => {
    await signIn({ sub: '1', email: 'new@example.test' });
    await t.db.batch([t.db.prepare("UPDATE users SET status = 'suspended'"), t.db.prepare('DELETE FROM sessions')]);
    const { back, session } = await signIn({ sub: '1', email: 'new@example.test' });
    expect(session).toBe('');
    expect(back.headers.get('location')).toMatch(/\/account\?error=/);
    expect((await t.db.prepare('SELECT count(*) AS n FROM sessions').first<any>()).n).toBe(0);
  });

  it('refuses a forged state', async () => {
    const r = await call(null, 'GET', '/api/auth/callback/google?code=abc&state=forged');
    expect(r.headers.getSetCookie().join()).not.toContain('session_token=');
  });

  it('signs out', async () => {
    const { session } = await signIn({ sub: '1', email: 'new@example.test' });
    expect((await call(session, 'POST', '/api/auth/sign-out')).status).toBe(200);
    expect((await call(session, 'GET', '/api/me')).status).toBe(401);
  });

  it('does not expose the other endpoints of the auth library', async () => {
    const u = await addUser(t.db, 'member');
    for (const [m, p] of [['POST', 'update-user'], ['POST', 'sign-up/email'], ['POST', 'sign-in/social'], ['GET', 'list-sessions'], ['GET', 'get-session'], ['POST', 'change-email'], ['POST', 'delete-user']] as const)
      expect((await call(u.cookie, m, `/api/auth/${p}`, m === 'POST' ? { role: 'super' } : undefined)).status, p).toBe(404);
  });
});

describe('own profile', () => {
  it('requires the age confirmation, then waits for approval', async () => {
    const u = await addUser(t.db, 'member', 'pending', { complete: false });
    expect(await json(call(u.cookie, 'POST', '/api/me', { name: 'שם חדש', phone: '' }))).toMatchObject({ code: 'adult_required' });
    expect((await json(call(u.cookie, 'POST', '/api/me', { name: 'שם חדש', phone: '+972 50-123 4567', adult: true }))).user)
      .toMatchObject({ name: 'שם חדש', phone: '0501234567', status: 'pending', complete: true });
  });
  it('ignores role and status sent by the member', async () => {
    const u = await addUser(t.db, 'member', 'pending', { complete: false });
    await call(u.cookie, 'POST', '/api/me', { name: 'שם חדש', phone: '', adult: true, role: 'super', status: 'active' });
    expect(await row(u.id)).toMatchObject({ role: 'member', status: 'pending' });
  });
  it.each([['x', ''], ['שם תקין', '12'], ['שם תקין', '+15551234567']])('refuses name "%s" with phone "%s"', async (name, phone) => {
    const u = await addUser(t.db, 'member');
    expect((await call(u.cookie, 'POST', '/api/me', { name, phone })).status).toBe(400);
  });
  it('deletes the account with everything tied to it', async () => {
    const u = await addUser(t.db, 'member', 'active', { name: 'נועה לדוגמה' });
    await t.db.prepare("INSERT INTO user_notes (id, user_id, body) VALUES ('n', ?, 'x')").bind(u.id).run();
    expect((await call(u.cookie, 'DELETE', '/api/me')).status).toBe(200);
    expect(await row(u.id)).toBeNull();
    for (const x of ['sessions', 'user_notes']) expect((await t.db.prepare(`SELECT count(*) AS n FROM ${x}`).first<any>()).n, x).toBe(0);
    expect(JSON.stringify(await audit())).not.toContain('נועה');
  });
});

describe('first administrator', () => {
  it('is the configured address, once', async () => {
    const other = await addUser(t.db, 'member', 'pending', { complete: false });
    await call(other.cookie, 'POST', '/api/me', { name: 'אחרת', phone: '', adult: true });
    expect((await row(other.id)).role).toBe('member');
    const owner = await addUser(t.db, 'member', 'pending', { complete: false, email: 'owner@example.test' });
    expect((await json(call(owner.cookie, 'POST', '/api/me', { name: 'בעלים', phone: '', adult: true }))).user).toMatchObject({ role: 'super', status: 'active' });
    expect((await audit()).map(a => a.action)).toEqual(['admin.bootstrapped']);
  });
  it('is not granted when a super administrator exists or the address is unverified', async () => {
    const owner = await addUser(t.db, 'member', 'pending', { complete: false, email: 'owner@example.test' });
    await t.db.prepare('UPDATE users SET email_verified = 0').run();
    await call(owner.cookie, 'POST', '/api/me', { name: 'בעלים', phone: '', adult: true });
    expect((await row(owner.id)).role).toBe('member');
    await t.db.prepare('UPDATE users SET email_verified = 1').run();
    await addUser(t.db, 'super');
    await call(owner.cookie, 'POST', '/api/me', { name: 'בעלים', phone: '' });
    expect((await row(owner.id)).role).toBe('member');
  });
});

describe('who may do what', () => {
  // Every administrative route, with the roles that may use it on an ordinary member.
  const ROUTES: [string, string, unknown, Role[], ('pending' | 'active')?][] = [
    ['GET', '/api/admin/summary', undefined, ['moderator', 'admin', 'super']],
    ['GET', '/api/admin/users', undefined, ['moderator', 'admin', 'super']],
    ['GET', '/api/admin/users/:id', undefined, ['moderator', 'admin', 'super']],
    ['GET', '/api/admin/users.csv', undefined, ['admin', 'super']],
    ['GET', '/api/admin/audit', undefined, ['admin', 'super']],
    ['PATCH', '/api/admin/users/:id', { name: 'שם אחר', phone: '' }, ['admin', 'super']],
    ['POST', '/api/admin/users/:id/status', { status: 'active' }, ['moderator', 'admin', 'super'], 'pending'],
    ['POST', '/api/admin/users/:id/status', { status: 'rejected' }, ['moderator', 'admin', 'super'], 'pending'],
    ['POST', '/api/admin/users/:id/status', { status: 'suspended' }, ['admin', 'super']],
    ['POST', '/api/admin/users/:id/role', { role: 'moderator' }, ['admin', 'super']],
    ['POST', '/api/admin/users/:id/role', { role: 'admin' }, ['super']],
    ['POST', '/api/admin/users/:id/notes', { body: 'הערה' }, ['admin', 'super']]
  ];
  for (const [method, url, body, allowed, status = 'active'] of ROUTES)
    for (const role of ['member', 'moderator', 'admin', 'super'] as const)
      it(`${role} ${allowed.includes(role) ? 'can' : 'cannot'} ${method} ${url} ${JSON.stringify(body) ?? ''}`, async () => {
        const actor = await addUser(t.db, role), other = await addUser(t.db, 'member', status);
        const before = await row(other.id);
        const r = await call(actor.cookie, method, url.replace(':id', other.id), body);
        expect(r.status).toBe(allowed.includes(role) ? 200 : 403);
        if (!allowed.includes(role)) { expect(await row(other.id)).toEqual(before); expect(await audit()).toEqual([]); }
      });

  it('nobody without a session, or with a pending account, reaches the admin API', async () => {
    const pending = await addUser(t.db, 'admin', 'pending'), other = await addUser(t.db, 'member');
    for (const [m, u, b] of ROUTES) {
      expect((await call(null, m, u.replace(':id', other.id), b)).status, u).toBe(401);
      expect((await call(pending.cookie, m, u.replace(':id', other.id), b)).status, u).toBe(403);
    }
  });
  it('refuses a session cookie with a wrong signature', async () => {
    const a = await addUser(t.db, 'super');
    expect((await call(a.cookie.slice(0, -8) + 'AAAAA%3D', 'GET', '/api/admin/users')).status).toBe(401);
  });
  it('refuses changes that come from another site', async () => {
    const a = await addUser(t.db, 'super'), other = await addUser(t.db, 'member');
    for (const origin of ['https://evil.example', 'null'])
      expect((await call(a.cookie, 'POST', `/api/admin/users/${other.id}/role`, { role: 'admin' }, { origin })).status).toBe(403);
    expect((await row(other.id)).role).toBe('member');
  });
  it('nobody changes her own role or status, and equals cannot act on each other', async () => {
    const s = await addUser(t.db, 'super'), a = await addUser(t.db, 'admin'), b = await addUser(t.db, 'admin');
    expect((await call(s.cookie, 'POST', `/api/admin/users/${s.id}/role`, { role: 'member' })).status).toBe(403);
    expect((await call(a.cookie, 'POST', `/api/admin/users/${a.id}/role`, { role: 'super' })).status).toBe(403);
    expect((await call(a.cookie, 'POST', `/api/admin/users/${b.id}/status`, { status: 'suspended' })).status).toBe(403);
    expect((await call(a.cookie, 'POST', `/api/admin/users/${s.id}/status`, { status: 'suspended' })).status).toBe(403);
  });
  it('a moderator sees no contact details and cannot find them by searching', async () => {
    const m = await addUser(t.db, 'moderator'), other = await addUser(t.db, 'member', 'active', { email: 'findme@example.test' });
    const text = await (await call(m.cookie, 'GET', '/api/admin/users')).text() + await (await call(m.cookie, 'GET', `/api/admin/users/${other.id}`)).text();
    expect(text).not.toMatch(/example\.test|0500000000/);
    expect((await json(call(m.cookie, 'GET', '/api/admin/users?q=findme'))).users).toEqual([]);
    expect((await json(call(m.cookie, 'GET', `/api/admin/users/${other.id}`))).notes).toBeUndefined();
  });
});

describe('managing members', () => {
  it('suspension ends every session at once, and reactivation restores access', async () => {
    const a = await addUser(t.db, 'admin'), m = await addUser(t.db, 'member');
    expect((await call(m.cookie, 'GET', '/api/me')).status).toBe(200);
    await call(a.cookie, 'POST', `/api/admin/users/${m.id}/status`, { status: 'suspended' });
    expect((await call(m.cookie, 'GET', '/api/me')).status).toBe(401);
    expect((await t.db.prepare('SELECT count(*) AS n FROM sessions WHERE user_id = ?').bind(m.id).first<any>()).n).toBe(0);
    expect((await call(a.cookie, 'POST', `/api/admin/users/${m.id}/status`, { status: 'active' })).status).toBe(200);
    expect((await audit()).map(x => JSON.parse(x.detail))).toEqual([{ from: 'active', to: 'suspended' }, { from: 'suspended', to: 'active' }]);
  });
  it('does not approve someone who has not confirmed her age', async () => {
    const a = await addUser(t.db, 'admin'), p = await addUser(t.db, 'member', 'pending', { complete: false });
    expect((await call(a.cookie, 'POST', `/api/admin/users/${p.id}/status`, { status: 'active' })).status).toBe(409);
  });
  it('one super administrator always remains, even when two act at the same moment', async () => {
    for (let i = 0; i < 5; i++) {
      await t.db.prepare('DELETE FROM users').run();
      const a = await addUser(t.db, 'super'), b = await addUser(t.db, 'super');
      await Promise.all([call(a.cookie, 'POST', `/api/admin/users/${b.id}/role`, { role: 'member' }), call(b.cookie, 'POST', `/api/admin/users/${a.id}/role`, { role: 'member' })]);
      expect((await t.db.prepare("SELECT count(*) AS n FROM users WHERE role = 'super'").first<any>()).n).toBe(1);
    }
    const last = await t.db.prepare("SELECT id FROM users WHERE role = 'super'").first<any>();
    const { sessionCookie } = await import('./helpers');
    expect((await call(await sessionCookie(t.db, last.id), 'DELETE', '/api/me')).status).toBe(409);
  });
  it('two people approving at once leave one audit record', async () => {
    const a = await addUser(t.db, 'admin'), b = await addUser(t.db, 'admin'), p = await addUser(t.db, 'member', 'pending');
    await Promise.all([a, b].map(x => call(x.cookie, 'POST', `/api/admin/users/${p.id}/status`, { status: 'active' })));
    expect(await audit()).toHaveLength(1);
  });
  it('filters, searches and pages', async () => {
    const a = await addUser(t.db, 'admin');
    for (let i = 0; i < 55; i++) await addUser(t.db, 'member', i < 3 ? 'pending' : 'active', { name: i === 7 ? '100% דנה' : `חברה ${i}` });
    const first = await json(call(a.cookie, 'GET', '/api/admin/users'));
    expect([first.users.length, first.more]).toEqual([50, true]);
    expect((await json(call(a.cookie, 'GET', '/api/admin/users?page=1'))).users).toHaveLength(6);
    expect((await json(call(a.cookie, 'GET', '/api/admin/users?status=pending'))).users).toHaveLength(3);
    expect((await json(call(a.cookie, 'GET', '/api/admin/users?q=' + encodeURIComponent('100%')))).users).toHaveLength(1);
    expect((await json(call(a.cookie, 'GET', "/api/admin/users?q=' OR 1=1 --"))).users).toEqual([]);
  });
  it('exports safely and records the export', async () => {
    const a = await addUser(t.db, 'admin');
    await addUser(t.db, 'member', 'active', { name: '=HYPERLINK("http://x")' });
    const csv = Buffer.from(await (await call(a.cookie, 'GET', '/api/admin/users.csv')).arrayBuffer()).toString('utf8');
    expect(csv.startsWith('\ufeff"שם"')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain('"050-0000000"');
    expect((await audit()).at(-1)).toMatchObject({ action: 'users.exported' });
  });
  it('the audit log cannot be edited and holds no personal details', async () => {
    const a = await addUser(t.db, 'admin'), m = await addUser(t.db, 'member');
    await call(a.cookie, 'PATCH', `/api/admin/users/${m.id}`, { name: 'רותם לדוגמה', phone: '0521111111' });
    expect(JSON.stringify(await audit())).not.toMatch(/רותם|0521111111/);
    await expect(t.db.prepare("UPDATE audit_logs SET action = 'x'").run()).rejects.toThrow(/append-only/);
  });
});

it('daily clean-up removes only expired sessions and abandoned sign-ups', async () => {
  const keep = await addUser(t.db, 'member', 'pending'), gone = await addUser(t.db, 'member', 'pending', { complete: false });
  await cleanup(t.db, Date.now() + 3600e3);
  expect(await row(gone.id)).not.toBeNull();
  await cleanup(t.db, Date.now() + 8 * 86400e3);
  expect(await row(gone.id)).toBeNull();
  expect(await row(keep.id)).not.toBeNull();
  expect((await t.db.prepare('SELECT count(*) AS n FROM sessions').first<any>()).n).toBe(0);
});

it('rate limits by address and stays off without configuration', async () => {
  const limited = caller({ ...t.env, API_LIMITER: { limit: async () => ({ success: false }) } as never });
  expect((await limited(null, 'GET', '/api/me')).status).toBe(429);
  const off = caller({ ...t.env, BETTER_AUTH_SECRET: 'short' });
  expect((await off(null, 'GET', '/api/me')).status).toBe(503);
  expect((await off(null, 'POST', '/api/auth/google')).status).toBe(503);
});
