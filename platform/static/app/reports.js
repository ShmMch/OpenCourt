import { api, button, el, field, gameTime } from './ui.js';

const dayOf = t => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' }).format(t);
const money = n => `${n.toLocaleString('he-IL')} ש"ח`;
const percent = (a, b) => b ? `${Math.round(a / b * 100)}%` : '–';

export function reportsTab(view, me) {
  const now = Date.now(), from = el('input', { type: 'date', value: dayOf(now - 90 * 86400e3) }), to = el('input', { type: 'date', value: dayOf(now) });
  const out = el('div', { class: 'app-main', role: 'status' }), query = () => `?from=${from.value}&to=${to.value}`;
  const tile = (value, label, note) => el('div', { class: 'stat' }, el('b', {}, String(value)), el('span', {}, label), note && el('small', {}, note));
  view.replaceChildren(el('section', { class: 'card' }, el('div', { class: 'pair' }, field('מתאריך', from), field('עד תאריך', to)),
    el('div', { class: 'row' }, button('הצגת הדוח', load, 'btn btn-solid'), me.permissions.includes('users.export') && button('ייצוא לאקסל', () => { location.href = '/api/admin/reports/games.csv' + query(); }))), out);

  async function load() {
    const r = await api('GET', '/api/admin/reports' + query());
    if (!r.ok) { out.replaceChildren(el('p', { class: 'msg' }, r.message)); return; }
    const t = r.totals, marked = t.present + t.absent;
    out.replaceChildren(
      el('section', { class: 'card' }, el('h2', {}, 'משחקים ושחקניות'), el('div', { class: 'stats' },
        tile(t.held, 'משחקים שהתקיימו', t.cancelledGames ? `ועוד ${t.cancelledGames} שבוטלו` : ''),
        tile(t.people, 'שחקניות שונות'), tile(t.newMembers, 'חשבונות חדשים'),
        tile(percent(t.players, t.places), 'תפוסה', `${t.players} מתוך ${t.places} מקומות`),
        tile(percent(t.present, marked), 'הגעה', marked ? `${t.present} הגיעו, ${t.absent} לא הגיעו, ${t.players - marked} לא סומנו` : 'עוד לא סומנה נוכחות'),
        tile(t.waiting, 'נשארו בהמתנה'))),
      el('section', { class: 'card' }, el('h2', {}, 'תשלומים'), el('div', { class: 'stats' },
        tile(money(t.singleIncome + t.passIncome), 'התקבל בתקופה'), tile(money(t.singleIncome), 'כניסות חד־פעמיות', t.singleUnpaid ? `עוד ${money(t.singleUnpaid)} לא סומנו כשולמו` : ''),
        tile(money(t.passIncome), 'מנויים וכרטיסיות', `${t.passesPaid} שולמו בתקופה`), tile(t.activePasses, 'מנויים פעילים היום', t.unpaidPasses ? `${t.unpaidPasses} עוד לא שולמו` : '')),
        el('p', { class: 'muted' }, 'הסכומים לפי מה שסומן באתר כשולם. זה לא מסמך חשבונאי.')),
      el('section', { class: 'card' }, el('h2', {}, 'לפי משחק'), r.games.length ? el('div', { class: 'table-wrap', tabIndex: 0, role: 'region', 'aria-label': 'טבלת משחקים' }, el('table', {},
        el('thead', {}, el('tr', {}, ...['משחק', 'שיחקו', 'הגיעו', 'לא הגיעו', 'בהמתנה', 'ביטלו', 'שילמו חד־פעמי'].map(h => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, ...r.games.map(g => el('tr', {}, el('th', { scope: 'row' }, g.title, el('small', {}, gameTime(g.startsAt))),
          ...(g.cancelledGame ? [el('td', { colSpan: 6 }, 'בוטל')] : [`${g.players} מתוך ${g.capacity}`, g.present, g.absent, g.waiting, g.cancelled, `${g.paid} מתוך ${g.singles}`].map(v => el('td', {}, String(v))))))))) : el('p', { class: 'muted' }, 'לא היו משחקים בתקופה הזו.')));
  }
  load();
}
