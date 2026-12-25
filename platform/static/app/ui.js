// Shared helpers. All text goes in through textContent, never as HTML.
export function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
    else if (k === 'class') n.className = v;
    else if (k.includes('-') || k === 'role' || k === 'for') n.setAttribute(k, v);
    else n[k] = v;
  }
  n.append(...children.filter(c => c != null && c !== false));
  return n;
}

export async function api(method, url, body) {
  try {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({ message: 'התקבלה תשובה לא צפויה מהשרת.' }));
    return { ...data, ok: r.ok, status: r.status };
  } catch { return { ok: false, status: 0, message: 'אין חיבור כרגע. נסי שוב בעוד רגע.' }; }
}

export const field = (label, input) => el('label', { class: 'field' }, label, input);
export const STATUS = { pending: 'ממתינה לאישור', active: 'פעילה', rejected: 'לא אושרה', suspended: 'מושעית' };
export const ROLE = { member: 'חברה', moderator: 'רכזת', admin: 'מנהלת', super: 'מנהלת־על' };
export const pill = s => el('span', { class: 'pill ' + s }, STATUS[s]);
export const phoneText = p => p ? p.replace(/^(\d{3})/, '$1-') : '';
const dt = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'medium', timeStyle: 'short' });
const d = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'medium' });
export const when = s => s ? dt.format(new Date(s)) : '–';
export const day = s => s ? d.format(new Date(s)) : '–';

/** Runs an action once at a time, with the button disabled meanwhile. */
export async function busy(button, fn) {
  if (button.disabled) return;
  button.disabled = true;
  try { await fn(); } finally { button.disabled = false; }
}
