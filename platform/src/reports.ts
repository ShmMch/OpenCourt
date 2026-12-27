import { Hono, type Context } from 'hono';
import { allow, csv, fail, type App } from './http';
import { israelToUtc } from './time';

/** Mounted under /api/admin/reports. */
export const reports = new Hono<App>();
reports.use(allow('reports.view'));

type Row = {
  id: string; title: string; starts_at: string; state: string; capacity: number; price: number;
  players: number; waiting: number; cancelled: number; present: number; absent: number; singles: number; paid: number;
};

function range(c: Context<App>) {
  const from = israelToUtc(`${c.req.query('from')}T00:00`), day = israelToUtc(`${c.req.query('to')}T00:00`);
  if (!from || !day || day < from || Date.parse(day) - Date.parse(from) > 3 * 366 * 86400e3) return null;
  const next = new Date(Date.parse(`${c.req.query('to')}T00:00Z`) + 86400e3).toISOString().slice(0, 10);
  return { from, to: israelToUtc(`${next}T00:00`)! }; // "to" is the end of that day in Israel
}

/** Games in the period that are over, or were cancelled. */
const games = async (db: D1Database, from: string, to: string) => (await db.prepare(`
  SELECT e.id, e.title, e.starts_at, e.state, e.capacity, e.price,
    count(CASE WHEN r.status = 'confirmed' THEN 1 END) AS players, count(CASE WHEN r.status = 'waiting' THEN 1 END) AS waiting,
    count(CASE WHEN r.status = 'cancelled' THEN 1 END) AS cancelled,
    count(CASE WHEN r.status = 'confirmed' AND r.attendance = 'present' THEN 1 END) AS present,
    count(CASE WHEN r.status = 'confirmed' AND r.attendance = 'absent' THEN 1 END) AS absent,
    count(CASE WHEN r.status = 'confirmed' AND r.track = 'single' THEN 1 END) AS singles,
    count(CASE WHEN r.status = 'confirmed' AND r.track = 'single' AND r.paid = 1 THEN 1 END) AS paid
  FROM events e LEFT JOIN registrations r ON r.event_id = e.id
  WHERE e.starts_at >= ?1 AND e.starts_at < ?2 AND (e.state = 'cancelled' OR (e.state = 'published' AND e.ends_at <= ?3))
  GROUP BY e.id ORDER BY e.starts_at DESC`).bind(from, to, new Date().toISOString()).all<Row>()).results;

const bad = (c: Context<App>) => fail(c, 400, 'range', 'צריך לבחור תאריך התחלה וסיום, עד שלוש שנים.');

reports.get('/', async c => {
  const p = range(c);
  if (!p) return bad(c);
  const db = c.env.DB!, now = new Date().toISOString(), rows = await games(db, p.from, p.to), held = rows.filter(r => r.state === 'published');
  const sum = (f: (r: Row) => number) => held.reduce((n, r) => n + f(r), 0);
  const more = (await db.prepare(`SELECT
      (SELECT count(DISTINCT coalesce(r.user_id, r.person_key, r.phone || '|' || r.name, r.id)) FROM registrations r JOIN events e ON e.id = r.event_id
        WHERE r.status = 'confirmed' AND e.state = 'published' AND e.ends_at <= ?3 AND e.starts_at >= ?1 AND e.starts_at < ?2) AS people,
      (SELECT coalesce(sum(price), 0) FROM passes WHERE paid_at >= ?1 AND paid_at < ?2) + (SELECT coalesce(sum(amount), 0) FROM past_payments WHERE paid_at >= ?1 AND paid_at < ?2) AS passIncome,
      (SELECT count(*) FROM passes WHERE paid_at >= ?1 AND paid_at < ?2) + (SELECT count(*) FROM past_payments WHERE paid_at >= ?1 AND paid_at < ?2) AS passesPaid,
      (SELECT count(*) FROM passes WHERE status = 'active' AND expires_at > ?3) AS activePasses,
      (SELECT count(*) FROM passes WHERE status <> 'ended' AND expires_at > ?3 AND paid_at IS NULL) AS unpaidPasses,
      (SELECT count(*) FROM users WHERE status = 'active' AND created_at >= ?1 AND created_at < ?2) AS newMembers`)
    .bind(p.from, p.to, now).first<Record<string, number>>())!;
  return c.json({
    ok: true,
    totals: {
      held: held.length, cancelledGames: rows.length - held.length, players: sum(r => r.players), places: sum(r => r.capacity), waiting: sum(r => r.waiting),
      present: sum(r => r.present), absent: sum(r => r.absent), singleIncome: sum(r => r.paid * r.price), singleUnpaid: sum(r => (r.singles - r.paid) * r.price), ...more
    },
    games: rows.map(r => ({ id: r.id, title: r.title, startsAt: r.starts_at, cancelledGame: r.state === 'cancelled', capacity: r.capacity, players: r.players, waiting: r.waiting,
      cancelled: r.cancelled, present: r.present, absent: r.absent, singles: r.singles, paid: r.paid, income: r.paid * r.price }))
  });
});

reports.get('/games.csv', allow('users.export'), async c => {
  const p = range(c);
  if (!p) return bad(c);
  const rows = await games(c.env.DB!, p.from, p.to);
  await c.env.DB!.prepare("INSERT INTO audit_logs (actor_id, action, detail) VALUES (?, 'report.exported', ?)").bind(c.get('user').id, JSON.stringify({ rows: rows.length })).run();
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
  return csv(c, 'games.csv', [['משחק', 'מועד', 'מצב', 'מקומות', 'שיחקו', 'נשארו בהמתנה', 'ביטלו', 'הגיעו', 'לא הגיעו', 'חד־פעמיות', 'שילמו', 'הכנסה'],
    ...rows.map(r => [r.title, local.format(new Date(r.starts_at)), r.state === 'cancelled' ? 'בוטל' : 'התקיים', r.capacity, r.players, r.waiting, r.cancelled, r.present, r.absent, r.singles, r.paid, r.paid * r.price])]);
});
