// Fresh local database with synthetic people. Used only by the browser tests.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const E2E_SECRET = 'browser-tests-only-secret-000000000000';
export const DIR = '.wrangler/e2e';
export const cookieFor = token => `${token}.${createHmac('sha256', E2E_SECRET).update(token).digest('base64')}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  const people = ['desktop', 'mobile', 'firefox', 'webkit'].flatMap(p => [
    [`${p}-super`, 'דנה מנהלת', 'super', 'active', 1], [`${p}-moderator`, 'רות רכזת', 'moderator', 'active', 1],
    [`${p}-new`, `חדשה ${p}`, 'member', 'pending', 0], [`${p}-wait`, `ממתינה ${p}`, 'member', 'pending', 1],
    [`${p}-member`, `חברה ${p}`, 'member', 'active', 1]]);
  const now = new Date().toISOString(), later = new Date(Date.now() + 86400e3).toISOString();
  writeFileSync(`${DIR}/seed.sql`, people.map(([id, name, role, status, done]) =>
    `INSERT INTO users (id, name, email, email_verified, role, status, adult_confirmed_at) VALUES ('${id}', '${name}', '${id}@example.test', 1, '${role}', '${status}', ${done ? `'${now}'` : 'NULL'});\n` +
    `INSERT INTO sessions (id, user_id, token, expires_at, created_at, updated_at) VALUES ('s-${id}', '${id}', 'token-${id}', '${later}', '${now}', '${now}');`).join('\n'));
  const at = h => new Date(Math.floor(Date.now() / 3600e3) * 3600e3 + h * 3600e3).toISOString();
  const games = [['e-open', 'משחק פתוח', 20, 7], ['e-full', 'משחק מלא', 22, 14], ['e-flex', 'משחק לבעלות מנוי', 40, 0]];
  writeFileSync(`${DIR}/games.sql`, games.map(([id, title, h, taken]) =>
    `INSERT INTO events (id, title, place, starts_at, ends_at, capacity, min_players, fixed_quota, price, state, flex_opens_at, opens_at, free_cancel_until, closes_at) VALUES ('${id}', '${title}', 'אולם לדוגמה', '${at(h)}', '${at(h + 2)}', 12, 8, 8, 15, 'published', '${at(h - 48)}', '${at(h - 24)}', '${at(h - 24)}', '${at(h - 0.5)}');\n` +
    Array.from({ length: taken }, (_, i) => `INSERT INTO registrations (id, event_id, name, phone, track, status, created_at) VALUES ('${id}-${i}', '${id}', 'שחקנית ${i}', '05300000${String(i).padStart(2, '0')}', 'single', '${i < 12 ? 'confirmed' : 'waiting'}', '${now}');`).join('\n')).join('\n'));
  const wrangler = (...a) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', DIR], { stdio: 'inherit' });
  wrangler('migrations', 'apply', 'DB');
  for (const f of ['seed', 'games']) wrangler('execute', 'DB', '--file', `${DIR}/${f}.sql`);
}
