import { api, busy, button, day, el, field, gameTime, PASS, PASS_STATE, phoneText, pill, ROLE, TRACK, when } from './ui.js';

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
    busy(del, async () => {
      const now = await api('GET', '/api/me/games');
      const left = (now.passes ?? []).filter(p => p.status !== 'ended').reduce((n, p) => n + p.balance, 0), places = (now.games ?? []).filter(g => g.mine && !g.cancelled).length;
      const lose = [left && `${left} כניסות שנשארו במנוי`, places && (places === 1 ? 'המקום שלך במשחק הקרוב' : `המקומות שלך ב־${places} משחקים`)].filter(Boolean).join(' ואת ');
      if (!confirm('למחוק את החשבון ואת כל הפרטים שלך? אי אפשר לבטל את המחיקה.' + (lose ? ` תאבדי גם את ${lose}.` : ''))) return;
      const r = await api('DELETE', '/api/me');
      if (r.ok) signedOut('החשבון נמחק.'); else msg.textContent = r.message;
    });
  });
  return card('החשבון', el('p', {}, 'מחוברת עם ', el('bdi', {}, user.email)), msg, el('div', { class: 'row' }, out, del));
}

const games = el('div', { class: 'app-main' });
const messages = el('div', { class: 'app-main' });
const NOTICE = {
  promoted: g => `התפנה מקום ונכנסת מרשימת ההמתנה: ${g.title}, ${gameTime(g.startsAt)}. לא מתאים? אפשר לבטל כאן למטה.`,
  event_cancelled: g => `המשחק בוטל: ${g.title}, ${gameTime(g.startsAt)}.`,
  event_changed: g => `פרטי המשחק השתנו: ${g.title}, ${[gameTime(g.startsAt), g.place].filter(Boolean).join(', ')}.`
};
async function loadMessages() {
  const r = await api('GET', '/api/me/messages');
  if (!r.ok || !r.messages.length) return;
  const fresh = r.messages.filter(m => m.isNew).length;
  const item = m => el('li', { class: m.isNew ? 'is-new' : '' }, m.isNew && el('span', { class: 'pill pending' }, 'חדש'),
    el('p', { class: 'pre' }, m.kind === 'message' ? m.body : m.game ? NOTICE[m.kind](m.game) : ''), el('time', {}, [when(m.createdAt), m.kind === 'message' && m.game?.title].filter(Boolean).join(' · ')));
  const older = r.messages.slice(Math.max(5, fresh));
  messages.replaceChildren(card(fresh === 1 ? 'הודעות (אחת חדשה)' : fresh ? `הודעות (${fresh} חדשות)` : 'הודעות', el('ul', { class: 'log' }, ...r.messages.slice(0, Math.max(5, fresh)).map(item)),
    older.length > 0 && el('details', {}, el('summary', {}, 'הודעות קודמות'), el('ul', { class: 'log' }, ...older.map(item)))));
  if (fresh) await api('POST', '/api/me/messages/read', { upTo: r.messages[0].id });
}

const HISTORY = { confirmed: 'השתתפת', cancelled: 'ביטלת', waiting: 'היית בהמתנה', event_cancelled: 'המשחק בוטל' };
const DECLARATION = 'אני מצהירה שמצבי הבריאותי תקין ומאפשר פעילות ספורטיבית, ושההשתתפות במשחק היא באחריותי.';

async function loadGames(note = '', noteFor = '') {
  const r = await api('GET', '/api/me/games');
  if (!r.ok) { games.replaceChildren(card('המשחקים שלי', el('p', { class: 'msg', role: 'alert' }, r.message))); return; }
  const now = new Date().toISOString();
  const one = g => {
    const msg = el('p', { class: 'msg', role: 'alert' }, g.id === noteFor ? note : ''), url = '/api/me/games/' + g.id;
    const send = async (method, body) => { const x = await api(method, url, body); await loadGames(x.ok ? '' : x.message, g.id); };
    const parts = [el('b', {}, g.title), el('small', {}, [gameTime(g.startsAt), g.place, `${g.count} מתוך ${g.capacity} רשומות`].filter(Boolean).join(' · '))];
    const closed = now >= g.closesAt;
    if (g.cancelled) parts.push(el('p', {}, 'המשחק בוטל.', g.mine && g.mine.track !== 'single' && g.mine.status === 'confirmed' ? ' הכניסה הוחזרה.' : ''));
    else if (g.mine) {
      const lose = g.mine.status === 'confirmed' && !g.mine.freeCancel;
      parts.push(el('p', {}, el('span', { class: 'pill ' + (g.mine.status === 'confirmed' ? 'active' : 'pending') }, g.mine.status === 'confirmed' ? 'רשומה' : `בהמתנה, מקום ${g.mine.queue} בתור`), ' ' + TRACK[g.mine.track]));
      if (!closed) parts.push(lose && el('p', { class: 'muted' }, 'עבר הזמן לביטול בלי ניצול כניסה.'),
        button('ביטול ההרשמה', () => { if (confirm(lose ? 'אם תבטלי עכשיו, הכניסה תנוצל. לבטל?' : 'לבטל את ההרשמה למשחק?')) return send('DELETE'); }, 'linkish danger'));
    } else if (closed) parts.push(el('p', { class: 'muted' }, 'ההרשמה נסגרה.'));
    else if (now < g.opensAt) parts.push(el('p', { class: 'muted' }, `ההרשמה שלך תיפתח ב${gameTime(g.opensAt)}.`));
    else {
      const ok = el('input', { type: 'checkbox', id: 'ok-' + g.id });
      parts.push(el('label', { class: 'check', for: 'ok-' + g.id }, ok, DECLARATION),
        el('p', { class: 'muted' }, g.usesPass ? 'ההרשמה תנצל כניסה אחת מהמנוי. בהמתנה לא יורדת כניסה.' + (now > g.freeCancelUntil ? ' שימי לב: הזמן לביטול בלי ניצול כניסה כבר עבר.' : '') : `מחיר: ${g.price} ש"ח, משלמות במקום.`),
        button(g.count >= g.capacity || g.waiting ? 'להרשמה לרשימת ההמתנה' : 'להרשמה', () => { if (!ok.checked) { msg.textContent = 'כדי להירשם צריך לאשר את ההצהרה.'; return; } return send('POST', { consent: true }); }, 'btn btn-solid'));
    }
    return el('li', {}, ...parts, msg);
  };
  games.replaceChildren(
    card('המשחקים הקרובים', r.games.length ? el('ul', { class: 'log' }, ...r.games.map(one)) : el('p', { class: 'muted' }, 'אין כרגע משחקים קרובים.')),
    card('המנוי שלי', r.passes.length ? el('ul', { class: 'log' }, ...r.passes.map(p => el('li', {}, el('b', {}, PASS[p.kind]), ` · ${PASS_STATE[p.status]}`,
      el('small', {}, `נותרו ${p.balance} מתוך ${p.entries} · בתוקף עד ${day(p.expiresAt)}${p.paid ? '' : ' · עוד לא שולם'}`)))) : el('p', {}, 'אין לך מנוי. אפשר לשחק בכניסה חד־פעמית.'),
    el('div', { class: 'row' }, el('a', { href: '/tracks' }, 'מה ההבדל בין המסלולים?'))),
    ...(r.history.length ? [card('משחקים קודמים', el('ul', { class: 'log' }, ...r.history.map(h => el('li', {}, h.title, el('small', {}, `${gameTime(h.startsAt)} · ${h.attendance === 'absent' ? 'לא הגעת' : HISTORY[h.status]}`)))))] : []));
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
  messages, games, profile(user, false), accountActions(user));
  loadMessages();
  if (user.status !== 'rejected') loadGames();
}

const r = await api('GET', '/api/me');
if (r.ok) render(r.user);
else if (r.status === 401) signedOut(failed && 'הכניסה לא הושלמה. אם החשבון שלך הושעה, אפשר לפנות למנהלות.');
else if (r.status === 503) show(card('החשבונות עוד לא נפתחו', el('p', {}, 'בינתיים נרשמות למשחקים כרגיל, בלי חשבון.'), el('div', { class: 'row' }, toGames())));
else show(card('הדף לא נטען', el('p', { class: 'msg', role: 'alert' }, r.message)));
