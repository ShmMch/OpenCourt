import { Hono } from 'hono';

// Stand-in for the Google Apps Script service, with the request and response shape that js/app.js uses.
// It stores nothing: a sign-up lives only in the token that the browser keeps.
const MAX = 12, MIN = 8;
const HOUR = 3600e3;

type DemoGame = { key: string; title: string; hours: number; taken: number };
const GAMES: DemoGame[] = [
  { key: 'demo-open', title: 'משחק לדוגמה: יש מקום', hours: 20, taken: 7 },
  { key: 'demo-full', title: 'משחק לדוגמה: מלא', hours: 22, taken: 14 },
  { key: 'demo-later', title: 'משחק לדוגמה: טרם נפתח', hours: 120, taken: 0 }
];

const TOKEN = /^demo~([a-z-]+)~(\d{1,3})~[0-9a-f-]{36}$/;
const parseToken = (t: string) => {
  const m = TOKEN.exec(t);
  const game = m && GAMES.find(g => g.key === m[1]);
  return game ? { game, pos: Number(m[2]) } : null;
};
const counts = (n: number) => ({ count: Math.min(n, MAX), waiting: Math.max(0, n - MAX) });

export function demoStatus(tokens: string[], now: number) {
  const mine = tokens.map(t => [t, parseToken(t)] as const);
  const hour = Math.floor(now / HOUR) * HOUR;
  return {
    ok: true,
    min: MIN,
    games: GAMES.map(g => {
      const when = hour + g.hours * HOUR;
      const own = mine.filter(([, p]) => p?.game === g).length;
      return {
        key: g.key, title: g.title, place: 'אולם לדוגמה', max: MAX, min: MIN,
        when: new Date(when).toISOString(),
        openAt: new Date(when - 24 * HOUR).toISOString(),
        closeAt: new Date(when - HOUR / 2).toISOString(),
        cancelBy: new Date(when - HOUR / 2).toISOString(),
        ...counts(g.taken + own)
      };
    }),
    mineMap: Object.fromEntries(mine.map(([t, p]) => [t, p ? p.pos : null]))
  };
}

export const demo = new Hono();

demo.get('/exec', c => {
  const tokens = (c.req.query('tokens') ?? '').split(',').filter(Boolean).slice(0, 20);
  return c.json(demoStatus(tokens, Date.now()));
});

demo.post('/exec', async c => {
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') return c.json({ ok: false, message: 'בקשה לא תקינה.' }, 400);
  const b = body as Record<string, unknown>;

  if (b.action === 'status') return c.json(demoStatus(Array.isArray(b.tokens) ? b.tokens.map(String).slice(0, 20) : [], Date.now()));
  if (b.action === 'signup') {
    const game = GAMES.find(g => g.key === b.key);
    if (!game) return c.json({ ok: false, message: 'המשחק לא נמצא.' });
    if (game.hours > 24) return c.json({ ok: false, message: 'ההרשמה עוד לא נפתחה.' });
    if (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.length > 40) return c.json({ ok: false, message: 'נא להזין שם.' });
    if (typeof b.phone !== 'string' || !/^05\d{8}$/.test(b.phone)) return c.json({ ok: false, message: 'נא להזין מספר נייד ישראלי.' });
    if (b.consent !== true) return c.json({ ok: false, message: 'צריך לאשר את הצהרת הבריאות.' });
    if (b.website) return c.json({ ok: false, message: 'ההרשמה לא הצליחה.' });
    const pos = game.taken + 1;
    return c.json({ ok: true, key: game.key, token: `demo~${game.key}~${pos}~${crypto.randomUUID()}`, mine: pos, ...counts(pos) });
  }
  if (b.action === 'cancel') {
    const t = typeof b.token === 'string' ? parseToken(b.token) : null;
    return c.json(t ? { ok: true, ...counts(t.game.taken) } : { ok: false, message: 'ההרשמה לא נמצאה.' });
  }
  return c.json({ ok: false, message: 'פעולה לא מוכרת.' }, 400);
});
