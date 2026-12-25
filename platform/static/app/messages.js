import { api, button, busy, el, field, gameTime, when } from './ui.js';

export const AUDIENCE = { site: 'דף הבית', all: 'כל החברות', user: 'חברה אחת', event: 'נרשמות למשחק' };
const share = body => el('a', { class: 'btn btn-line', href: 'https://wa.me/?text=' + encodeURIComponent(body), target: '_blank', rel: 'noopener' }, 'שיתוף בוואטסאפ');

/** Text box and button. The id is made once per message, so sending again after a lost connection does not send twice. */
export function composer({ audience, targetId, label, onSent }) {
  let id = crypto.randomUUID();
  const text = el('textarea', { rows: 3, maxLength: 1000 }), until = el('input', { type: 'datetime-local' });
  const result = el('div', { class: 'app-main', role: 'status' }), send = el('button', { class: 'btn btn-solid', type: 'button' }, 'שליחה');
  const pick = () => typeof audience === 'function' ? audience() : audience;
  const untilField = field('להציג עד', until);
  const box = el('div', { class: 'compose' }, field(label, text), untilField, el('div', { class: 'row' }, send), result);
  box.refresh = () => { untilField.hidden = pick() !== 'site'; send.textContent = pick() === 'site' ? 'פרסום בדף הבית' : 'שליחה'; };
  box.refresh();
  send.addEventListener('click', () => busy(send, async () => {
    const to = pick(), body = text.value.trim();
    if (to === 'all' && !confirm('לשלוח את ההודעה לכל החברות הפעילות?')) return;
    const r = await api('POST', '/api/admin/messages', { id, audience: to, body, ...(to === 'site' ? { until: until.value } : {}), ...(targetId ? { targetId } : {}) });
    if (!r.ok) { result.replaceChildren(el('p', { class: 'msg' }, r.message)); return; }
    id = crypto.randomUUID(); text.value = '';
    result.replaceChildren(el('p', {}, to === 'site' ? 'ההודעה מופיעה עכשיו בדף הבית.' : r.repeated ? 'ההודעה כבר נשלחה.' : r.sent === 1 ? 'נשלחה לחברה אחת.' : `נשלחה ל־${r.sent} חברות.`,
      r.guests ? ` ${r.guests === 1 ? 'נרשמת אחת בלי חשבון לא תקבל אותה' : `${r.guests} נרשמות בלי חשבון לא יקבלו אותה`}. כדאי לעדכן גם בוואטסאפ.` : ''),
    to === 'user' ? '' : el('div', { class: 'row' }, share(body)));
    onSent?.();
  }));
  return box;
}

/** The messages tab in the administration area. */
export function messagesTab(view) {
  const list = el('div', {}), choice = el('select', {}, el('option', { value: 'site' }, 'כולן, בדף הבית'), el('option', { value: 'all' }, 'כל החברות, בחשבון שלהן'));
  const form = composer({ audience: () => choice.value, label: 'ההודעה', onSent: load });
  choice.addEventListener('change', form.refresh);
  view.replaceChildren(el('section', { class: 'card narrow' }, el('h2', {}, 'הודעה חדשה'), field('למי', choice), form,
    el('p', { class: 'muted' }, 'לחברה אחת כותבות מהכרטיס שלה בלשונית "חברות". לנרשמות למשחק כותבות מתוך המשחק.')), list);
  async function load() {
    const r = await api('GET', '/api/admin/messages');
    if (!r.ok) { list.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
    list.replaceChildren(el('section', { class: 'card' }, el('h2', {}, 'הודעות שנשלחו'), r.messages.length ? el('ul', { class: 'log' }, ...r.messages.map(m => el('li', {},
      el('p', { class: 'pre' }, m.body),
      el('small', {}, [AUDIENCE[m.audience] + (m.target ? `: ${m.target}${m.startsAt ? ', ' + gameTime(m.startsAt) : ''}` : ''), when(m.createdAt), m.author,
        m.state === 'withdrawn' ? 'הוסרה' : m.state === 'expired' ? 'כבר לא מוצגת' : m.audience === 'site' ? `מוצגת עד ${when(m.until)}` : `קראו ${m.seen} מתוך ${m.sent}`].filter(Boolean).join(' · ')),
      m.state === 'live' && button('הסרה', async () => {
        if (!confirm('להסיר את ההודעה? היא תיעלם אצל כולן.')) return;
        const x = await api('DELETE', '/api/admin/messages/' + m.id);
        if (x.ok) await load(); else alert(x.message);
      }, 'linkish danger')))) : el('p', { class: 'muted' }, 'עוד לא נשלחו הודעות.')));
  }
  load();
}
