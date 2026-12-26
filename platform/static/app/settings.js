import { api, busy, el, field } from './ui.js';

const LABEL = { 6: 'חצי שנה', 12: 'שנה', 24: 'שנתיים' };
/** Super administrators only. */
export async function settingsTab(view) {
  const r = await api('GET', '/api/admin/settings');
  if (!r.ok) { view.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  const pick = el('select', {}, el('option', { value: '' }, 'לא למחוק'), ...r.choices.map(c => el('option', { value: c.months }, `אחרי ${LABEL[c.months]}`)));
  pick.value = r.retentionMonths ?? '';
  const msg = el('p', { class: 'msg', role: 'status' }), save = el('button', { class: 'btn btn-solid', type: 'button' }, 'שמירה');
  save.addEventListener('click', () => busy(save, async () => {
    const chosen = r.choices.find(c => String(c.months) === pick.value);
    if (chosen && !confirm(`בלילה הקרוב יימחקו שם וטלפון מ־${chosen.guests} הרשמות ישנות, וגם הודעות ישנות. אי אפשר לשחזר אותם מהאתר. לשמור?`)) return;
    const x = await api('PUT', '/api/admin/settings', { retentionMonths: chosen ? chosen.months : null });
    msg.textContent = x.ok ? 'נשמר.' : x.message;
  }));
  view.replaceChildren(
    el('section', { class: 'card narrow' }, el('h2', {}, 'מחיקת פרטים ישנים'),
      el('p', {}, 'אחרי הזמן שתבחרי, האתר ימחק לבד את השם והטלפון של מי שנרשמה בלי חשבון, ואת ההודעות הישנות. המשחקים, מספר השחקניות והתשלומים נשארים.'),
      field('מתי למחוק', pick), el('div', { class: 'row' }, save), msg),
    el('section', { class: 'card narrow' }, el('h2', {}, 'גיבוי'),
      el('p', {}, 'קובץ עם כל המידע שבאתר, כדי שיהיה אפשר לשחזר אותו. יש בו שמות, טלפונים ואימיילים, אז חשוב לשמור אותו במקום פרטי ולא לשלוח אותו לאף אחת.'),
      el('div', { class: 'row' }, el('a', { class: 'btn btn-line', href: '/api/admin/settings/backup.json', download: '' }, 'הורדת גיבוי'))));
}
