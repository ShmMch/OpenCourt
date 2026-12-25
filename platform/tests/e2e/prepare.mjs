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
  const people = ['desktop', 'mobile'].flatMap(p => [
    [`${p}-super`, 'דנה מנהלת', 'super', 'active', 1], [`${p}-moderator`, 'רות רכזת', 'moderator', 'active', 1],
    [`${p}-new`, `חדשה ${p}`, 'member', 'pending', 0], [`${p}-wait`, `ממתינה ${p}`, 'member', 'pending', 1],
    [`${p}-member`, `חברה ${p}`, 'member', 'active', 1]]);
  const now = new Date().toISOString(), later = new Date(Date.now() + 86400e3).toISOString();
  writeFileSync(`${DIR}/seed.sql`, people.map(([id, name, role, status, done]) =>
    `INSERT INTO users (id, name, email, email_verified, role, status, adult_confirmed_at) VALUES ('${id}', '${name}', '${id}@example.test', 1, '${role}', '${status}', ${done ? `'${now}'` : 'NULL'});\n` +
    `INSERT INTO sessions (id, user_id, token, expires_at, created_at, updated_at) VALUES ('s-${id}', '${id}', 'token-${id}', '${later}', '${now}', '${now}');`).join('\n'));
  const wrangler = (...a) => execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', DIR], { stdio: 'inherit' });
  wrangler('migrations', 'apply', 'DB');
  wrangler('execute', 'DB', '--file', `${DIR}/seed.sql`);
}
