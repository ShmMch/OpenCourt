export const ROLES = ['member', 'moderator', 'admin', 'super'] as const;
export type Role = (typeof ROLES)[number];
export type Status = 'pending' | 'active' | 'rejected' | 'suspended';

export type Permission =
  | 'users.view'     // names, status, role
  | 'users.review'   // approve or reject new accounts
  | 'users.contact'  // email and phone
  | 'users.edit' | 'users.suspend' | 'users.role' | 'users.notes' | 'users.export'
  | 'audit.view'
  | 'events.view' | 'events.attendance' | 'events.manage' | 'passes.manage' | 'messages.send' | 'content.edit' | 'reports.view'
  | 'settings.edit';  // super administrator only: deletion of old details, backup

const MODERATOR: Permission[] = ['users.view', 'users.review', 'events.view', 'events.attendance'];
const ADMIN: Permission[] = [...MODERATOR, 'users.contact', 'users.edit', 'users.suspend', 'users.role', 'users.notes', 'users.export', 'audit.view', 'events.manage', 'passes.manage', 'messages.send', 'content.edit', 'reports.view'];
const GRANTS: Record<Role, Permission[]> = { member: [], moderator: MODERATOR, admin: ADMIN, super: [...ADMIN, 'settings.edit'] };

type Actor = { id: string; role: Role; status: Status };

export const permissionsOf = (u: Actor): Permission[] => (u.status === 'active' ? GRANTS[u.role] : []);
export const can = (u: Actor, p: Permission) => permissionsOf(u).includes(p);

const rank = (r: Role) => ROLES.indexOf(r);

/** Nobody acts on herself, and only a super administrator acts on someone of equal or higher rank. */
export const canActOn = (actor: Actor, target: { id: string; role: Role }) =>
  actor.id !== target.id && (actor.role === 'super' || rank(target.role) < rank(actor.role));

/** An administrator can appoint only below her own rank. */
export const assignableRoles = (actor: Actor): Role[] =>
  !can(actor, 'users.role') ? [] : actor.role === 'super' ? [...ROLES] : ROLES.filter(r => rank(r) < rank(actor.role));

const TRANSITIONS: Record<Status, Partial<Record<Status, Permission>>> = {
  pending: { active: 'users.review', rejected: 'users.review' },
  rejected: { active: 'users.review' },
  active: { suspended: 'users.suspend' },
  suspended: { active: 'users.suspend' }
};
export const permissionForStatus = (from: Status, to: Status): Permission | null => TRANSITIONS[from][to] ?? null;
