import { api, busy, day, el, field, phoneText, pill, ROLE } from './ui.js';

const main = document.getElementById('main');
const show = (...nodes) => main.replaceChildren(...nodes);
const card = (title, ...c) => el('section', { class: 'card narrow' }, el('h2', {}, title), ...c);
const toGames = () => el('a', { class: 'btn btn-line', href: '/#games' }, 'למשחקים הקרובים');

const failed = new URLSearchParams(location.search).get('error');
if (failed) history.replaceState(null, '', location.pathname);

function signedOut(note) {
  const msg = el('p', { class: 'msg', role: 'alert' }, note ?? '');
  const go = el('button', { class: 'btn btn-solid', type: 'button' }, 'כניסה עם Google');
  go.addEventListener('click', () => busy(go, async () => {
    const r = await api('POST', '/api/auth/google');
    if (r.ok && r.url) location.href = r.url; else msg.textContent = r.message ?? 'הכניסה לא הצליחה.';
  }));
  show(card('כניסה לחשבון',
    el('p', {}, 'חשבון הוא לא חובה: למשחקים אפשר להירשם גם בלעדיו, עם שם וטלפון.'),
    el('p', {}, 'כרגע אפשר לפתוח חשבון רק מגיל 18, ומנהלת מאשרת כל חשבון חדש.'),
    msg, el('div', { class: 'row' }, go, toGames()),
    el('small', { class: 'muted' }, 'מ־Google נשמרים רק השם וכתובת האימייל שלך. רכזות ומנהלות רואות את השם, ורק מנהלות רואות את האימייל ואת הטלפון.')));
}

function profile(user, first) {
  const name = el('input', { value: user.name, maxLength: 60, required: true, autocomplete: 'name' });
  const phone = el('input', { value: phoneText(user.phone), type: 'tel', dir: 'ltr', maxLength: 20, autocomplete: 'tel', placeholder: '050-0000000' });
  const adult = el('input', { type: 'checkbox', id: 'adult' });
  const msg = el('p', { class: 'msg', role: 'alert' });
  const save = el('button', { class: 'btn btn-solid', type: 'submit' }, first ? 'שליחה לאישור' : 'שמירה');
  const form = el('form', { class: 'card narrow', noValidate: true }, el('h2', {}, first ? 'עוד רגע מסיימות' : 'הפרטים שלי'),
    field('שם מלא', name), field('טלפון נייד (לא חובה)', phone),
    first && el('label', { class: 'check', for: 'adult' }, adult, 'אני בת 18 או יותר'),
    msg, el('div', { class: 'row' }, save));
  form.addEventListener('submit', e => {
    e.preventDefault();
    busy(save, async () => {
      const r = await api('POST', '/api/me', { name: name.value, phone: phone.value, ...(first ? { adult: adult.checked } : {}) });
      if (!r.ok) { msg.textContent = r.message; return; }
      if (first) render(r.user); else msg.textContent = 'נשמר.';
    });
  });
  return form;
}

function accountActions(user) {
  const msg = el('p', { class: 'msg', role: 'alert' });
  const out = el('button', { class: 'btn btn-line', type: 'button' }, 'יציאה');
  out.addEventListener('click', () => busy(out, async () => {
    const r = await api('POST', '/api/auth/sign-out');
    if (r.ok) signedOut('יצאת מהחשבון.'); else msg.textContent = r.message ?? 'היציאה לא הצליחה.';
  }));
  const del = el('button', { class: 'linkish danger', type: 'button' }, 'מחיקת החשבון');
  del.addEventListener('click', () => {
    if (!confirm('למחוק את החשבון ואת כל הפרטים שלך? אי אפשר לבטל את המחיקה.')) return;
    busy(del, async () => {
      const r = await api('DELETE', '/api/me');
      if (r.ok) signedOut('החשבון נמחק.'); else msg.textContent = r.message;
    });
  });
  return card('החשבון', el('p', {}, 'מחוברת עם ', el('bdi', {}, user.email)), msg, el('div', { class: 'row' }, out, del));
}

function render(user) {
  if (!user.complete) return show(profile(user, true), accountActions(user));
  const text = {
    pending: 'קיבלנו את הבקשה. מנהלת תאשר אותה בקרוב, ובינתיים אפשר להירשם למשחקים כרגיל.',
    rejected: 'החשבון לא אושר. אם נראה לך שזו טעות, כתבי לנו בקבוצת העדכונים.',
    active: `חברה מאז ${day(user.createdAt)}` + (user.role === 'member' ? '' : ` · ${ROLE[user.role]}`)
  }[user.status];
  show(card(`שלום, ${user.name}`, el('div', {}, pill(user.status)), el('p', {}, text),
    el('div', { class: 'row' }, toGames(), user.permissions.includes('users.view') && el('a', { class: 'btn btn-solid', href: '/admin' }, 'לאזור הניהול'))),
  profile(user, false), accountActions(user));
}

const r = await api('GET', '/api/me');
if (r.ok) render(r.user);
else if (r.status === 401) signedOut(failed && 'הכניסה לא הושלמה. אם החשבון שלך הושעה, אפשר לפנות למנהלות.');
else if (r.status === 503) show(card('החשבונות עוד לא נפתחו', el('p', {}, 'בינתיים נרשמות למשחקים כרגיל, בלי חשבון.'), el('div', { class: 'row' }, toGames())));
else show(card('הדף לא נטען', el('p', { class: 'msg', role: 'alert' }, r.message)));
