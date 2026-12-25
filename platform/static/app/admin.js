import { api, busy, day, el, field, phoneText, pill, ROLE, STATUS, when } from './ui.js';

const main = document.getElementById('main');
const state = { status: '', role: '', q: '', page: 0 };
let me, latest = 0;

const TO_STATUS = { active: { pending: 'אישור', rejected: 'אישור', suspended: 'ביטול ההשעיה' }, rejected: { pending: 'דחייה' }, suspended: { active: 'השעיה' } };
const ACTION = {
  'user.edited': 'עריכת פרטים', 'user.status': 'שינוי סטטוס', 'user.role': 'שינוי תפקיד', 'user.note_added': 'הערה חדשה',
  'user.deleted': 'מחיקת חשבון עצמית', 'users.exported': 'ייצוא רשימת חברות', 'admin.bootstrapped': 'מינוי מנהלת־העל הראשונה'
};

const stats = el('div', { class: 'stats' });
const list = el('div', { 'aria-live': 'polite' });
const dialog = el('dialog', { class: 'sheet', 'aria-label': 'פרטי חברה' });
dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

async function loadStats() {
  const r = await api('GET', '/api/admin/summary');
  if (!r.ok) return;
  stats.replaceChildren(...['pending', 'active', 'suspended', 'rejected'].map(s => el('button', {
    type: 'button', 'aria-pressed': String(state.status === s),
    on: { click: () => { state.status = state.status === s ? '' : s; state.page = 0; refresh(); } }
  }, el('b', {}, String(r[s])), STATUS[s])));
}

const query = () => new URLSearchParams(Object.entries(state).filter(([, v]) => v)).toString();
const pager = (r, go) => (r.page || r.more) && el('div', { class: 'row' },
  r.page > 0 && el('button', { class: 'btn btn-line', type: 'button', on: { click: () => go(r.page - 1) } }, 'הקודמות'),
  r.more && el('button', { class: 'btn btn-line', type: 'button', on: { click: () => go(r.page + 1) } }, 'הבאות'));

async function loadList() {
  const mine = ++latest;
  const r = await api('GET', '/api/admin/users?' + query());
  if (mine !== latest) return; // a newer search is on its way
  if (!r.ok) { list.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  if (!r.users.length) { list.replaceChildren(el('p', { class: 'muted' }, 'לא נמצאו חברות.')); return; }
  list.replaceChildren(el('ul', { class: 'people' }, ...r.users.map(u => el('li', {}, el('button', { type: 'button', on: { click: () => open(u.id) } },
    el('b', {}, u.name), pill(u.status),
    el('small', {}, [ROLE[u.role], !u.complete && 'לא השלימה הרשמה', 'הצטרפה ' + day(u.createdAt)].filter(Boolean).join(' · ')))))),
  pager(r, p => { state.page = p; loadList(); }) || '');
}
const refresh = () => Promise.all([loadStats(), loadList()]);

async function open(id) {
  const r = await api('GET', '/api/admin/users/' + encodeURIComponent(id));
  if (!r.ok) { alert(r.message); return; }
  const u = r.user, url = '/api/admin/users/' + encodeURIComponent(id);
  const msg = el('p', { class: 'msg', role: 'alert' });
  const run = (button, method, path, body) => busy(button, async () => {
    const x = await api(method, url + path, body);
    if (!x.ok) { msg.textContent = x.message; return; }
    await open(id); refresh();
  });
  const box = el('div', { class: 'card' },
    el('div', { class: 'row' }, el('h2', {}, u.name), pill(u.status)), msg,
    el('dl', { class: 'facts' }, ...[['תפקיד', ROLE[u.role]], ['אימייל', u.email], ['טלפון', phoneText(u.phone)],
      ['הצטרפה', day(u.createdAt)], ['פעילות אחרונה', u.lastActiveAt && when(u.lastActiveAt)]]
      .filter(x => x[1]).flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, el('bdi', {}, v))])),
    !u.complete && el('p', { class: 'muted' }, 'היא עוד לא השלימה את ההרשמה, ולכן אי אפשר לאשר אותה.'));

  if (r.actions.statuses.length) box.append(el('div', { class: 'row' }, ...r.actions.statuses.map(s => {
    const b = el('button', { class: 'btn ' + (s === 'active' ? 'btn-solid' : 'btn-line'), type: 'button' }, TO_STATUS[s][u.status]);
    b.addEventListener('click', () => { if (s !== 'suspended' || confirm(`להשעות את ${u.name}? היא תנותק מיד.`)) run(b, 'POST', '/status', { status: s }); });
    return b;
  })));
  if (r.actions.roles.length) {
    const pick = el('select', {}, ...[u.role, ...r.actions.roles].map(x => el('option', { value: x }, ROLE[x])));
    const b = el('button', { class: 'btn btn-line', type: 'button' }, 'עדכון התפקיד');
    b.addEventListener('click', () => { if (pick.value !== u.role && confirm(`לשנות את התפקיד של ${u.name} ל${ROLE[pick.value]}?`)) run(b, 'POST', '/role', { role: pick.value }); });
    box.append(field('תפקיד', pick), el('div', { class: 'row' }, b));
  }
  if (r.actions.edit) {
    const name = el('input', { value: u.name, maxLength: 60 }), phone = el('input', { value: phoneText(u.phone), type: 'tel', dir: 'ltr', maxLength: 20 });
    const b = el('button', { class: 'btn btn-line', type: 'button' }, 'שמירת הפרטים');
    b.addEventListener('click', () => run(b, 'PATCH', '', { name: name.value, phone: phone.value }));
    box.append(field('שם מלא', name), field('טלפון נייד', phone), el('div', { class: 'row' }, b));
  }
  if (r.notes) {
    const text = el('textarea', { rows: 2, maxLength: 1000 });
    const b = el('button', { class: 'btn btn-line', type: 'button' }, 'הוספת הערה');
    b.addEventListener('click', () => run(b, 'POST', '/notes', { body: text.value }));
    box.append(el('h2', {}, 'הערות'), el('ul', { class: 'log' }, ...r.notes.map(n => el('li', {}, n.body, el('time', {}, `${when(n.createdAt)} · ${n.author ?? 'חשבון שנמחק'}`)))),
      field('הערה חדשה (רק מנהלות רואות)', text), el('div', { class: 'row' }, b));
  }
  box.append(el('div', { class: 'row' }, el('button', { class: 'btn btn-solid', type: 'button', on: { click: () => dialog.close() } }, 'סגירה')));
  dialog.replaceChildren(box);
  if (!dialog.open) dialog.showModal();
}

function membersView() {
  let timer;
  const q = el('input', { type: 'search', maxLength: 60, value: state.q });
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.q = q.value.trim(); state.page = 0; loadList(); }, 300); });
  const role = el('select', {}, el('option', { value: '' }, 'כל התפקידים'), ...Object.entries(ROLE).map(([k, v]) => el('option', { value: k }, v)));
  role.value = state.role;
  role.addEventListener('change', () => { state.role = role.value; state.page = 0; loadList(); });
  const csv = el('button', { class: 'btn btn-line', type: 'button' }, 'ייצוא לאקסל');
  csv.addEventListener('click', () => { location.href = '/api/admin/users.csv?' + query(); });
  view.replaceChildren(stats, el('div', { class: 'filters' }, field(me.permissions.includes('users.contact') ? 'חיפוש לפי שם, אימייל או טלפון' : 'חיפוש לפי שם', q), field('תפקיד', role),
    me.permissions.includes('users.export') ? csv : ''), list);
  refresh();
}

function describe(e) {
  const d = e.detail;
  if (e.action === 'user.status') return `${STATUS[d.from]} ← ${STATUS[d.to]}`;
  if (e.action === 'user.role') return `${ROLE[d.from]} ← ${ROLE[d.to]}`;
  if (e.action === 'users.exported') return `${d.rows} שורות`;
  if (e.action === 'user.edited') return d.fields.map(f => ({ name: 'שם', phone: 'טלפון' })[f]).join(', ');
  return '';
}
async function auditView(page = 0) {
  const r = await api('GET', '/api/admin/audit?page=' + page);
  if (!r.ok) { view.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  view.replaceChildren(r.entries.length ? el('ul', { class: 'log card' }, ...r.entries.map(e => el('li', {},
    el('b', {}, ACTION[e.action] ?? e.action), e.target && e.target !== e.actor ? ` · ${e.target}` : '', describe(e) && ` · ${describe(e)}`,
    el('time', {}, `${when(e.createdAt)} · ${e.actor ?? 'חשבון שנמחק'}`)))) : el('p', { class: 'muted' }, 'עוד אין פעולות ביומן.'), pager(r, auditView) || '');
}

const view = el('div', { class: 'app-main', role: 'tabpanel', id: 'panel' });
const r = await api('GET', '/api/me');
if (r.ok && r.user.permissions.includes('users.view')) {
  me = r.user;
  const tabs = [['חברות', membersView], me.permissions.includes('audit.view') && ['יומן פעולות', () => auditView()]].filter(Boolean).map(([label, fn]) =>
    el('button', { class: 'tab', type: 'button', role: 'tab', 'aria-controls': 'panel', on: { click: e => pick(e.currentTarget, fn) } }, label));
  const pick = (b, fn) => { tabs.forEach(t => t.setAttribute('aria-selected', String(t === b))); fn(); };
  main.replaceChildren(el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'אזור הניהול' }, ...tabs), view, dialog);
  pick(tabs[0], membersView);
} else {
  const text = r.status === 503 ? 'החשבונות עוד לא נפתחו.' : r.ok || r.status === 401 ? 'הדף הזה פתוח למנהלות בלבד.' : r.message;
  main.replaceChildren(el('section', { class: 'card narrow' }, el('p', { role: 'alert' }, text), el('div', { class: 'row' }, el('a', { class: 'btn btn-solid', href: '/account' }, 'לחשבון שלי'))));
}
