import { afterEach, beforeEach, expect, it } from 'vitest';
import { addUser, caller, makeEnv } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>, call: ReturnType<typeof caller>;
beforeEach(async () => { t = await makeEnv(); call = caller(t.env); });
afterEach(() => t.dispose());
const send = async (body: unknown) => { const r = await call(null, 'POST', '/api/interest', body); return { status: r.status, ...(await r.json() as any) }; };
const join = (name: string, over = {}) => send({ action: 'join', name, phone: '050-0000000', website: '', ...over });

it('counts each person once, shows only the number, and lets her leave', async () => {
  const a = await join('אחת');
  expect(a).toMatchObject({ status: 200, count: 1 });
  expect(await join('אחת')).toMatchObject({ status: 409 });
  expect(await join('שתיים')).toMatchObject({ count: 2 }); // a sister may share the phone
  const s = await send({ action: 'status', token: a.token });
  expect(s).toEqual({ status: 200, ok: true, count: 2, mine: true, turnstile: null });
  expect(await send({ action: 'status', token: null })).toMatchObject({ count: 2, mine: false });
  expect(JSON.stringify((await t.db.prepare('SELECT * FROM interests').all()).results)).not.toContain(a.token);
  expect(await send({ action: 'leave', token: 'wrong' })).toMatchObject({ count: 2 });
  expect(await send({ action: 'leave', token: a.token })).toMatchObject({ count: 1 });
});
it.each([['robot', { website: 'x' }], ['bad phone', { phone: '12' }], ['no phone', { phone: '' }], ['no name', { name: ' ' }]])('refuses: %s', async (_, over) => {
  expect((await join('שם', over)).status).toBe(400);
  expect((await t.db.prepare('SELECT count(*) AS n FROM interests').first<any>()).n).toBe(0);
});
it('administrators see, export safely and remove; nothing without a database or from another site', async () => {
  await join('=1+1');
  const a = await addUser(t.db, 'admin');
  const r = await (await call(a.cookie, 'GET', '/api/admin/interest')).json() as any;
  expect(r).toMatchObject({ total: 1, people: [{ name: '=1+1', phone: '0500000000' }] });
  expect(await (await call(a.cookie, 'GET', '/api/admin/interest/people.csv')).text()).toContain('"\'=1+1"');
  expect((await call(a.cookie, 'DELETE', '/api/admin/interest/' + r.people[0].id)).status).toBe(200);
  expect(await send({ action: 'status', token: null })).toMatchObject({ count: 0 });
  const status = { action: 'status', token: null };
  expect((await caller({ ...t.env, DB: undefined } as never)(null, 'POST', '/api/interest', status)).status).toBe(404);
  expect((await call(null, 'POST', '/api/interest', status, { origin: 'https://evil.example' })).status).toBe(403);
});
