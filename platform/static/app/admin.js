import { contentTab } from './content.js';
import { gamesTab } from './games.js';
import { AUDIENCE, composer, messagesTab } from './messages.js';
import { reportsTab } from './reports.js';
import { settingsTab } from './settings.js';
import { api, busy, button, day, el, field, gameTime, PASS, PASS_STATE, phoneText, pill, ROLE, STATUS, when } from './ui.js';

const main = document.getElementById('main');
const state = { status: '', role: '', q: '', page: 0 };
let me, latest = 0;

const TO_STATUS = { active: { pending: 'אישור', rejected: 'אישור', suspended: 'ביטול ההשעיה' }, rejected: { pending: 'דחייה' }, suspended: { active: 'השעיה' } };
const ACTION = {
  'user.edited': 'עריכת פרטים', 'user.status': 'שינוי סטטוס', 'user.role': 'שינוי תפקיד', 'user.note_added': 'הערה חדשה',
  'user.deleted': 'מחיקת חשבון עצמית', 'users.exported': 'ייצוא רשימת חברות', 'admin.bootstrapped': 'מינוי מנהלת־העל הראשונה',
  'series.edited': 'שינוי משחק שבועי', 'series.deleted': 'מחיקת שבועות עתידיים', 'event.created': 'משחק חדש', 'event.edited': 'עריכת משחק', 'event.published': 'פרסום משחק', 'event.cancelled': 'ביטול משחק', 'event.draft': 'החזרת משחק לטיוטה', 'event.auto_published': 'פרסום אוטומטי', 'event.deleted': 'מחיקת טיוטה',
  'settings.saved': 'שינוי הגדרות', 'data.purged': 'מחיקת פרטים ישנים', 'backup.downloaded': 'הורדת גיבוי', 'content.saved': 'עדכון תוכן האתר', 'post.published': 'פרסום או עדכון פוסט', 'post.saved': 'שמירת פוסט כטיוטה', 'post.deleted': 'מחיקת פוסט', 'report.exported': 'ייצוא דוח', 'message.sent': 'הודעה נשלחה', 'message.withdrawn': 'הודעה הוסרה', 'interest.exported': 'ייצוא מתעניינות בכדורגל', 'interest.removed': 'הסרת מתעניינת בכדורגל', 'event.exported': 'ייצוא רשימת שחקניות', 'registration.added': 'הוספת שחקנית', 'registration.cancelled': 'הסרת שחקנית', 'registration.promoted': 'הכנסה מרשימת ההמתנה',
  'pass.created': 'מנוי חדש', 'pass.freeze': 'הקפאת מנוי', 'pass.unfreeze': 'ביטול הקפאה', 'pass.end': 'סיום מנוי', 'pass.paid': 'עדכון תשלום', 'pass.correct': 'תיקון כניסות'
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
    b.addEventListener('click', () => { if (s !== 'suspended' || confirm(`להשעות את ${u.name}? היא תנותק מיד, והמקומות שלה במשחקים הבאים ישתחררו.`)) run(b, 'POST', '/status', { status: s }); });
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
  if (me.permissions.includes('messages.send') && u.status !== 'suspended') box.append(el('h2', {}, 'הודעה אישית'),
    composer({ audience: 'user', targetId: u.id, label: 'היא תראה אותה בעמוד החשבון שלה' }));
  if (me.permissions.includes('passes.manage')) {
    const p = await api('GET', url + '/passes');
    if (p.ok) box.append(...passes(p, u, id, msg));
  }
  box.append(el('div', { class: 'row' }, el('button', { class: 'btn btn-solid', type: 'button', on: { click: () => dialog.close() } }, 'סגירה')));
  dialog.replaceChildren(box);
  if (!dialog.open) dialog.showModal();
}

const REASON = { bought: 'רכישה', used: 'משחק', returned: 'החזר', corrected: 'תיקון' };
function passes(r, u, id, msg) {
  const send = async (path, body) => {
    const x = await api('POST', path, body);
    if (x.ok) await open(id); else { msg.textContent = x.message; msg.scrollIntoView({ block: 'center' }); }
  };
  const one = p => {
    const path = '/api/admin/passes/' + p.id, act = action => () => send(path, { action });
    const delta = el('input', { type: 'number', min: -16, max: 16, step: 1 }), note = el('input', { maxLength: 200 });
    return el('li', {}, el('b', {}, PASS[p.kind]), ` · ${PASS_STATE[p.status]} · נותרו ${p.balance} מתוך ${p.entries}`,
      el('small', {}, `בתוקף עד ${day(p.expiresAt)} · ${p.price} ש"ח · ${p.paid ? 'שולם' : 'עוד לא שולם'}`),
      p.status !== 'ended' && el('div', { class: 'row' },
        button(p.paid ? 'ביטול סימון תשלום' : 'סימון ששולם', () => send(path, { action: 'paid', paid: !p.paid }), 'linkish'),
        p.status === 'active' ? button('הקפאה', () => { if (confirm('להקפיא את המנוי? המקומות שלה במשחקים הבאים ישתחררו, והכניסות יוחזרו. התוקף יוארך בזמן ההקפאה.')) return act('freeze')(); }, 'linkish') : button('ביטול ההקפאה', act('unfreeze'), 'linkish'),
        button('סיום המנוי', () => { if (confirm('לסיים את המנוי? לא יהיה אפשר להשתמש בכניסות שנותרו, והמקומות שלה במשחקים הבאים ישתחררו.')) return act('end')(); }, 'linkish danger')),
      p.status !== 'ended' && el('details', {}, el('summary', {}, 'תיקון מספר הכניסות'), field('כמה להוסיף (מינוס כדי להוריד)', delta), field('סיבה', note),
        button('שמירת התיקון', () => send(path, { action: 'correct', delta: Number(delta.value), note: note.value }))));
  };
  const paid = el('input', { type: 'checkbox', id: 'pass-paid' });
  const add = kind => () => { if (confirm(`לפתוח ל${u.name} ${PASS[kind]}?`)) return send(`/api/admin/users/${u.id}/passes`, { kind, paid: paid.checked }); };
  return [el('h2', {}, 'מנויים'), r.passes.length ? el('ul', { class: 'log' }, ...r.passes.map(one)) : el('p', { class: 'muted' }, 'אין לה מנוי.'),
    r.history.length && el('details', {}, el('summary', {}, 'היסטוריית כניסות'), el('ul', { class: 'log' }, ...r.history.map(h => el('li', {},
      el('bdi', { dir: 'ltr' }, h.delta > 0 ? '+' + h.delta : String(h.delta)), ` · ${REASON[h.reason]}`, h.title && ` · ${h.title}, ${gameTime(h.startsAt)}`, h.note && ` · ${h.note}`, el('time', {}, when(h.createdAt)))))),
    u.status === 'active' && el('label', { class: 'check', for: 'pass-paid' }, paid, 'התשלום התקבל'),
    u.status === 'active' && el('div', { class: 'row' }, button('פתיחת מנוי קבוע, 240 ש"ח', add('fixed')), button('פתיחת כרטיסייה, 120 ש"ח', add('flex')))].filter(Boolean);
}

function membersView(view) {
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

async function interestView(view) {
  const r = await api('GET', '/api/admin/interest');
  if (!r.ok) { view.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  const msg = el('p', { class: 'msg', role: 'alert' });
  view.replaceChildren(el('section', { class: 'card' }, el('h2', {}, `${r.total} מתעניינות בכדורגל`),
    el('p', { class: 'muted' }, 'השאירו פרטים בכרטיס הכדורגל בדף הבית. באתר מוצג רק המספר, בלי שמות וטלפונים.'), msg,
    r.people.length > 0 && me.permissions.includes('users.export') && el('div', { class: 'row' }, button('ייצוא לאקסל', () => { location.href = '/api/admin/interest/people.csv'; })),
    el('ul', { class: 'roster' }, ...r.people.map(p => el('li', {}, el('div', {}, el('b', {}, p.name), el('small', {}, `${phoneText(p.phone)} · ${day(p.createdAt)}`)),
      me.permissions.includes('events.manage') && button('הסרה', async () => {
        if (!confirm(`למחוק את הפרטים של ${p.name} מהרשימה?`)) return;
        const x = await api('DELETE', '/api/admin/interest/' + p.id);
        if (x.ok) await interestView(view); else msg.textContent = x.message;
      }, 'linkish danger'))))));
}

function describe(e) {
  const d = e.detail;
  if (e.action === 'user.status') return `${STATUS[d.from]} ← ${STATUS[d.to]}`;
  if (e.action === 'user.role') return `${ROLE[d.from]} ← ${ROLE[d.to]}`;
  if (e.action === 'users.exported' || e.action === 'interest.exported' || e.action === 'report.exported') return `${d.rows} שורות`;
  if (e.action.startsWith('message.') && !e.target) return AUDIENCE[d.audience];
  if (e.action === 'content.saved') return d.section === 'faq' ? 'שאלות ותשובות' : 'כללי הקהילה';
  if (e.action.startsWith('post.')) return d.title;
  const weeks = d.weeks ? ` · ${d.weeks} שבועות` : '';
  if (e.startsAt) return gameTime(e.startsAt) + weeks;
  if (e.action === 'series.deleted') return `${d.title}, החל מ${gameTime(d.startsAt)}${weeks}`;
  if (e.action === 'event.deleted') return `${d.title}, ${gameTime(d.startsAt)}`;
  if (e.action === 'pass.correct') return `${d.delta > 0 ? '+' : ''}${d.delta}`;
  if (e.action === 'user.edited') return d.fields.map(f => ({ name: 'שם', phone: 'טלפון' })[f]).join(', ');
  return '';
}
async function auditView(view, page = 0) {
  const r = await api('GET', '/api/admin/audit?page=' + page);
  if (!r.ok) { view.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  view.replaceChildren(r.entries.length ? el('ul', { class: 'log card' }, ...r.entries.map(e => el('li', {},
    el('b', {}, ACTION[e.action] ?? e.action), e.target && e.target !== e.actor ? ` · ${e.target}` : '', describe(e) && ` · ${describe(e)}`,
    el('time', {}, `${when(e.createdAt)} · ${e.actor ?? (['event.auto_published', 'data.purged'].includes(e.action) ? 'האתר' : 'חשבון שנמחק')}`)))) : el('p', { class: 'muted' }, 'עוד אין פעולות ביומן.'), pager(r, p => auditView(view, p)) || '');
}

const view = el('div', { class: 'app-main', role: 'tabpanel', id: 'panel' });
const r = await api('GET', '/api/me');
if (r.ok && r.user.permissions.includes('users.view')) {
  me = r.user;
  const tabs = [me.permissions.includes('events.view') && ['משחקים', v => gamesTab(v, me)], ['חברות', membersView], me.permissions.includes('messages.send') && ['הודעות', v => messagesTab(v)], me.permissions.includes('reports.view') && ['דוחות', v => reportsTab(v, me)], me.permissions.includes('content.edit') && ['תוכן האתר', v => contentTab(v)], me.permissions.includes('users.contact') && ['כדורגל', interestView], me.permissions.includes('settings.edit') && ['הגדרות', v => settingsTab(v)], me.permissions.includes('audit.view') && ['יומן פעולות', v => auditView(v)]].filter(Boolean).map(([label, fn]) =>
    el('button', { class: 'tab', type: 'button', role: 'tab', 'aria-controls': 'panel', on: { click: e => pick(e.currentTarget, fn) } }, label));
  const pick = (b, fn) => { tabs.forEach(t => t.setAttribute('aria-selected', String(t === b)));
    const page = el('div', { class: 'app-main' }); // a slow answer for the previous tab lands in its own, detached page
    view.replaceChildren(page);
    fn(page);
  };
  main.replaceChildren(el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'אזור הניהול' }, ...tabs), view, dialog);
  tabs[0].click();
} else {
  const text = r.status === 503 ? 'החשבונות עוד לא נפתחו.' : r.ok || r.status === 401 ? 'הדף הזה פתוח למנהלות בלבד.' : r.message;
  main.replaceChildren(el('section', { class: 'card narrow' }, el('p', { role: 'alert' }, text), el('div', { class: 'row' }, el('a', { class: 'btn btn-solid', href: '/account' }, 'לחשבון שלי'))));
}
