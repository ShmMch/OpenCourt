// Turns a backup downloaded from /admin into SQL for an EMPTY database that already has the migrations.
//   node scripts/restore-sql.mjs backup.json restore.sql
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const name = s => { if (!/^[a-z_]+$/.test(s)) throw new Error(`Unexpected name in the backup: ${s}`); return s; };
const value = v => v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`;

export function restoreSql(backup) {
  if (backup.format !== 1) throw new Error('Unknown backup format');
  return Object.entries(backup.tables).flatMap(([t, rows]) =>
    rows.map(r => `INSERT INTO ${name(t)} (${Object.keys(r).map(name).join(', ')}) VALUES (${Object.values(r).map(value).join(', ')});`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , from, to] = process.argv;
  const lines = restoreSql(JSON.parse(await readFile(from, 'utf8')));
  await writeFile(to, lines.join('\n') + '\n', { mode: 0o600 });
  console.log(`${lines.length} rows written to ${to}`);
}
