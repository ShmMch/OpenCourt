import type { Role, Status } from './permissions';
import { cancel } from './registrations';

export type User = {
  id: string; name: string; email: string; email_verified: number; phone: string | null; role: Role; status: Status;
  adult_confirmed_at: string | null; last_active_at: string | null; created_at: string;
};
export const USER_COLUMNS = 'id, name, email, email_verified, phone, role, status, adult_confirmed_at, last_active_at, created_at';

export const getUser = (db: D1Database, id: string) =>
  db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).bind(id).first<User>();

// True unless this row is the only active super administrator. Checked inside the same statement as the change.
const NOT_LAST_SUPER = `NOT (role = 'super' AND status = 'active'
  AND (SELECT count(*) FROM users WHERE role = 'super' AND status = 'active') <= 1)`;

/**
 * Change one user and write the audit record, or do neither.
 * The change applies only if role and status are still what the caller checked permissions against.
 */
export async function changeUser(
  db: D1Database, actorId: string, target: User, set: Partial<Pick<User, 'name' | 'phone' | 'role' | 'status'>>, action: string, detail: object
): Promise<boolean> {
  const guard = `id = ? AND role = ? AND status = ?${set.role || set.status ? ` AND ${NOT_LAST_SUPER}` : ''}`;
  const seen = [target.id, target.role, target.status];
  const cols = Object.keys(set) as (keyof typeof set)[]; // names come from the type above, never from a request
  const res = await db.batch([
    db.prepare(`INSERT INTO audit_logs (actor_id, action, target_id, detail) SELECT ?, ?, id, ? FROM users WHERE ${guard}`)
      .bind(actorId, action, JSON.stringify(detail), ...seen),
    db.prepare(`UPDATE users SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE ${guard}`)
      .bind(...cols.map(c => set[c] ?? null), ...seen),
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND (SELECT status FROM users WHERE id = ?) = 'suspended'").bind(target.id, target.id)
  ]);
  return res[1]!.meta.changes === 1;
}

/** Remove an account and everything tied to it. The audit record keeps only the internal id. */
export async function deleteOwnAccount(db: D1Database, userId: string): Promise<boolean> {
  if (await db.prepare(`SELECT 1 FROM users WHERE id = ? AND NOT (${NOT_LAST_SUPER})`).bind(userId).first()) return false;
  const now = new Date().toISOString();
  const { results } = await db.prepare("SELECT r.id, r.event_id FROM registrations r JOIN events e ON e.id = r.event_id WHERE r.user_id = ? AND r.status <> 'cancelled' AND e.state = 'published' AND e.closes_at > ?")
    .bind(userId, now).all<{ id: string; event_id: string }>();
  for (const r of results) await cancel(db, r.id, r.event_id, now); // her places go to the next in line
  const res = await db.batch([
    db.prepare(`INSERT INTO audit_logs (actor_id, action, target_id) SELECT id, 'user.deleted', id FROM users WHERE id = ? AND ${NOT_LAST_SUPER}`).bind(userId),
    // The games keep their numbers, without her details.
    db.prepare(`UPDATE registrations SET name = 'חשבון שנמחק', phone = NULL WHERE user_id = (SELECT id FROM users WHERE id = ? AND ${NOT_LAST_SUPER})`).bind(userId),
    // Before the user row goes, so the guard still sees her.
    db.prepare(`DELETE FROM announcements WHERE audience = 'user' AND target_id = (SELECT id FROM users WHERE id = ? AND ${NOT_LAST_SUPER})`).bind(userId),
    db.prepare(`INSERT INTO past_payments (kind, amount, paid_at) SELECT kind, price, paid_at FROM passes WHERE paid_at IS NOT NULL AND user_id = (SELECT id FROM users WHERE id = ? AND ${NOT_LAST_SUPER})`).bind(userId),
    db.prepare(`DELETE FROM users WHERE id = ? AND ${NOT_LAST_SUPER}`).bind(userId)
  ]);
  return res[4]!.meta.changes >= 1; // cascaded rows may be counted too
}

/** The configured owner becomes super administrator, once, and only while there is none. */
export async function bootstrapAdmin(db: D1Database, user: User, email: string | undefined): Promise<void> {
  if (!email || !user.email_verified || user.email.toLowerCase() !== email.trim().toLowerCase()) return;
  const guard = "id = ? AND adult_confirmed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'super')";
  await db.batch([
    db.prepare(`INSERT INTO audit_logs (actor_id, action, target_id) SELECT id, 'admin.bootstrapped', id FROM users WHERE ${guard}`).bind(user.id),
    db.prepare(`UPDATE users SET role = 'super', status = 'active' WHERE ${guard}`).bind(user.id)
  ]);
}

/** Daily: expired sessions, and people who signed in but never confirmed their age. */
export async function cleanup(db: D1Database, now = Date.now()): Promise<void> {
  const iso = new Date(now).toISOString();
  const weekAgo = new Date(now - 7 * 86400e3).toISOString();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(iso),
    db.prepare('DELETE FROM verifications WHERE expires_at < ?').bind(iso),
    db.prepare("DELETE FROM users WHERE adult_confirmed_at IS NULL AND status = 'pending' AND created_at < ?").bind(weekAgo)
  ]);
}
