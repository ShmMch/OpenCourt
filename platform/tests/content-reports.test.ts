import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addUser, caller, makeEnv } from './helpers';

let t: Awaited<ReturnType<typeof makeEnv>>, call: ReturnType<typeof caller>, admin: { id: string; cookie: string };
beforeEach(async () => { t = await makeEnv(); call = caller(t.env); admin = await addUser(t.db, 'admin'); });
afterEach(() => t.dispose());
const json = async (r: Response | Promise<Response>) => (await r).json() as Promise<any>;

describe('content', () => {
  const save = (base: number, items: unknown[], section = 'faq') => call(admin.cookie, 'PUT', '/api/admin/content/' + section, { base, items });
  const item = (title: string, body = 'תשובה') => ({ title, body });
  const shown = () => json(call(null, 'GET', '/api/content'));

  it('the site shows the newest version of each section, and keeps the older ones', async () => {
    expect(await shown()).toEqual({ ok: true, faq: null, rules: null });
    expect((await save(0, [item('ראשונה'), { ...item('שנייה'), post: 2 }])).status).toBe(200);
    expect((await save(0, [item('כלל')], 'rules')).status).toBe(200);
    const v = (await json(call(admin.cookie, 'GET', '/api/admin/content/faq'))).versions;
    await save(v[0].id, [item('חדשה', 'שורה\nשנייה')]);
    expect(await shown()).toEqual({ ok: true, faq: [item('חדשה', 'שורה\nשנייה')], rules: [item('כלל')] });
    expect((await json(call(admin.cookie, 'GET', '/api/admin/content/faq'))).versions.map((x: any) => x.items.length)).toEqual([1, 2]);
  });
  it('two editors cannot overwrite each other', async () => {
    const r = await Promise.all([save(0, [item('אחת')]), save(0, [item('שתיים')])]);
    expect(r.map(x => x.status).sort()).toEqual([200, 409]);
  });
  it.each([['a script', '<script>alert(1)</script>'], ['an image', 'טקסט <img src=x onerror=alert(1)>'], ['a closing tag', '</p>'], ['nothing', ' '], ['too much', 'א'.repeat(3001)]])('refuses %s', async (_, body) => {
    expect((await save(0, [item('שאלה', body)])).status).toBe(400);
    expect((await save(0, [item(body.slice(0, 201))])).status).toBe(400);
    expect((await shown()).faq).toBeNull();
  });
  it('accepts ordinary signs and long texts, refuses an empty list and unknown sections', async () => {
    expect((await save(0, Array.from({ length: 30 }, (_, i) => item(`שאלה ${i} < 12 & "מתנ״ס"`, 'א'.repeat(2500))))).status).toBe(200);
    expect((await save(0, [])).status).toBe(400);
    expect((await save(0, [item('שאלה')], 'home')).status).toBe(404);
  });
});

describe('reports', () => {
  const event = (id: string, start: string, end: string, state = 'published', price = 15) => t.db.prepare(`INSERT INTO events (id, title, starts_at, ends_at, capacity, min_players, fixed_quota, price, state, flex_opens_at, opens_at, free_cancel_until, closes_at)
    VALUES (?1, ?1, ?2, ?3, 12, 8, 8, ?5, ?4, '2020', '2020', '2020', ?2)`).bind(id, start, end, state, price).run();
  let n = 0;
  const reg = (event: string, over: Record<string, unknown> = {}) => {
    const r = { id: `r${++n}`, event_id: event, name: `שם ${n}`, phone: '0500000000', track: 'single', status: 'confirmed', created_at: '', ...over };
    return t.db.prepare(`INSERT INTO registrations (${Object.keys(r)}) VALUES (${Object.keys(r).map(() => '?')})`).bind(...Object.values(r)).run();
  };
  const report = (from: string, to: string) => json(call(admin.cookie, 'GET', `/api/admin/reports?from=${from}&to=${to}`));

  it('totals match what is in the database', async () => {
    const m = await addUser(t.db, 'member');
    await event('a', '2026-03-01T18:00:00.000Z', '2026-03-01T20:00:00.000Z');
    await event('b', '2026-03-08T18:00:00.000Z', '2026-03-08T20:00:00.000Z', 'published', 20);
    await event('off', '2026-03-15T18:00:00.000Z', '2026-03-15T20:00:00.000Z', 'cancelled');
    await event('draft', '2026-03-16T18:00:00.000Z', '2026-03-16T20:00:00.000Z', 'draft');
    await event('future', '2099-03-01T18:00:00.000Z', '2099-03-01T20:00:00.000Z');
    await reg('a', { name: 'קבועה', paid: 1, attendance: 'present' }); await reg('a', { attendance: 'absent' }); await reg('a', { user_id: m.id, track: 'flex', attendance: 'present' });
    await reg('a', { status: 'waiting' }); await reg('a', { status: 'cancelled', paid: 1 });
    await reg('b', { name: 'קבועה', paid: 1 }); await reg('b', { user_id: m.id, name: 'שם אחר' });
    await reg('off', { paid: 1 }); await reg('future', { paid: 1 });
    await t.db.prepare("INSERT INTO passes (id, user_id, kind, entries, price, paid_at, starts_at, expires_at, created_at) VALUES ('p1', ?1, 'flex', 8, 120, '2026-03-05', '2026', '2099', ''), ('p2', ?1, 'flex', 8, 120, NULL, '2026', '2099', ''), ('p3', ?1, 'flex', 8, 120, '2025-01-01', '2025', '2025', '')").bind(m.id).run();
    const { totals, games } = await report('2026-03-01', '2026-03-31');
    expect(totals).toMatchObject({ held: 2, cancelledGames: 1, players: 5, places: 24, waiting: 1, present: 2, absent: 1, people: 3, singleIncome: 35, singleUnpaid: 35, passIncome: 120, passesPaid: 1, activePasses: 2, unpaidPasses: 1 });
    expect(games.map((g: any) => g.id)).toEqual(['off', 'b', 'a']);
    const lines = (await (await call(admin.cookie, 'GET', '/api/admin/reports/games.csv?from=2026-03-01&to=2026-03-31')).text()).split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[3]).toContain('"2026-03-01 20:00"');
  });
  it('days begin and end at midnight in Israel', async () => {
    await event('late', '2026-06-30T20:30:00.000Z', '2026-06-30T20:59:00.000Z'); // 23:30 on 30 June
    await event('next', '2026-06-30T21:30:00.000Z', '2026-06-30T22:30:00.000Z'); // 00:30 on 1 July
    expect((await report('2026-06-30', '2026-06-30')).games.map((g: any) => g.id)).toEqual(['late']);
    expect((await report('2026-07-01', '2026-07-01')).games.map((g: any) => g.id)).toEqual(['next']);
  });
  it.each([['', ''], ['2026-02-31', '2026-03-01'], ['2026-03-02', '2026-03-01'], ['2000-01-01', '2026-01-01']])('refuses the period %s to %s', async (a, b) => {
    expect((await call(admin.cookie, 'GET', `/api/admin/reports?from=${a}&to=${b}`)).status).toBe(400);
  });
});
