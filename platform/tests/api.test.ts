import { describe, expect, it } from 'vitest';
import { app } from '../src/index';

const env = (APP_ENV: string) => ({ APP_ENV, ASSETS: { fetch: async () => new Response('asset') } }) as never;
const post = (body: unknown, e = 'staging') =>
  app.request('/api/demo/exec', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }, env(e));
const person = { action: 'signup', key: 'demo-open', name: 'שחקנית בדיקה', phone: '0500000000', consent: true, website: '' };

describe('api', () => {
  it('reports health with safe headers', async () => {
    const r = await app.request('/api/health', {}, env('staging'));
    expect(await r.json()).toEqual({ ok: true, env: 'staging', accounts: false, robotCheck: false });
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
  it('returns JSON for unknown API paths', async () => {
    const r = await app.request('/api/nope', {}, env('production'));
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ code: 'not_found' });
  });
  it.each(['production', '', 'typo'])('has no demo service when APP_ENV is "%s"', async e => {
    expect((await app.request('/api/demo/exec', {}, env(e))).status).toBe(404);
    expect((await post(person, e)).status).toBe(404);
  });
  it('rejects oversized bodies', async () => {
    const r = await app.request('/api/demo/exec', { method: 'POST', body: 'x'.repeat(20000), headers: { 'content-length': '20000' } }, env('staging'));
    expect(r.status).toBe(413);
  });
});

describe('demo sign-up', () => {
  it('signs up, shows the position and cancels', async () => {
    const s = await (await post(person)).json() as { token: string };
    expect(s).toMatchObject({ ok: true, mine: 8, count: 8, waiting: 0 });
    const st = await (await app.request('/api/demo/exec?tokens=' + encodeURIComponent(s.token), {}, env('staging'))).json() as any;
    expect(st.mineMap[s.token]).toBe(8);
    expect(st.games[0].count).toBe(8);
    expect(await (await post({ action: 'cancel', token: s.token })).json()).toMatchObject({ ok: true, count: 7 });
  });
  it('puts sign-ups for a full game on the waiting list', async () => {
    expect(await (await post({ ...person, key: 'demo-full' })).json()).toMatchObject({ ok: true, mine: 15, count: 12, waiting: 3 });
  });
  it.each([
    ['closed game', { key: 'demo-later' }], ['unknown game', { key: 'x' }], ['bad phone', { phone: '123' }],
    ['no name', { name: '' }], ['no consent', { consent: false }], ['bot field', { website: 'x' }]
  ])('refuses: %s', async (_n, patch) => {
    expect(await (await post({ ...person, ...patch })).json()).toMatchObject({ ok: false });
  });
  it('refuses malformed JSON', async () => { expect((await post('{')).status).toBe(400); });
});
