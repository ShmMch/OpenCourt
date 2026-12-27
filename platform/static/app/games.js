import { composer } from './messages.js';
import { api, button, busy, el, field, gameTime, phoneText, toLocal, TRACK } from './ui.js';

const PHASE = {
  draft: 'טיוטה', published: 'פורסם, הרישום עוד לא נפתח', flex: 'פתוח לבעלות מנוי', open: 'הרישום פתוח', full: 'מלא', closed: 'הרישום נסגר', completed: 'הסתיים', cancelled: 'בוטל'
};
const HOUR = 3600e3;
const DEFAULTS = {
  title: 'משחק כדורסל', place: '', mapUrl: '', startsAt: '', minutes: 90, capacity: 12, minPlayers: 8, fixedQuota: 8, price: 15,
  flexHours: 48, openHours: 24, freeCancelHours: 24, closeMinutes: 30, autoPromote: true
};
const toForm = e => {
  const start = Date.parse(e.startsAt), before = s => (start - Date.parse(s)) / HOUR;
  return {
    ...DEFAULTS, title: e.title, place: e.place, mapUrl: e.mapUrl ?? '', startsAt: toLocal(e.startsAt), minutes: Math.round(-before(e.endsAt) * 60), capacity: e.capacity,
    minPlayers: e.minPlayers, fixedQuota: e.fixedQuota, price: e.price, flexHours: before(e.flexOpensAt), openHours: before(e.opensAt),
    freeCancelHours: before(e.freeCancelUntil), closeMinutes: Math.round(before(e.closesAt) * 60), autoPromote: e.autoPromote
  };
};
const weekLater = t => new Date(Date.parse(t + ':00Z') + 7 * 24 * HOUR).toISOString().slice(0, 16);

const weekday = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long' }), dateOnly = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long', year: 'numeric' });
const rhythm = e => `כל ${weekday.format(new Date(e.startsAt))} בשעה ${toLocal(e.startsAt).slice(11)}`;
/** The same game, place, weekday and hour is one weekly game. A week that was moved stands alone. */
function bySeries(events) {
  const groups = new Map();
  for (const e of events) {
    const key = JSON.stringify([e.title, e.place, rhythm(e)]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()];
}

/** The games tab: a list, one game with its players, and a form. */
export function gamesTab(view, me) {
  const manage = me.permissions.includes('events.manage');
  const alertBox = () => el('p', { class: 'msg', role: 'alert' });

  async function list(past = false) {
    const r = await api('GET', '/api/admin/events' + (past ? '?past=1' : ''));
    if (!r.ok) { view.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
    view.replaceChildren(
      el('div', { class: 'row' }, manage && button('משחק חדש', () => form(DEFAULTS), 'btn btn-solid'), button(past ? 'למשחקים הקרובים' : 'למשחקים שהיו', () => list(!past))),
      r.events.length ? el('ul', { class: 'people' }, ...(past ? r.events.map(e => [e]) : bySeries(r.events)).map(([e, ...more]) => el('li', {}, el('button', { type: 'button', on: { click: () => open(e.id) } },
        el('b', {}, e.title), el('span', { class: 'pill ' + e.phase }, PHASE[e.phase]),
        el('small', {}, [more.length > 0 ? `${rhythm(e)} · הבא: ${dateOnly.format(new Date(e.startsAt))}` : gameTime(e.startsAt), e.place, e.publishAt && `יפורסם לבד ב${gameTime(e.publishAt)}`, `${e.count} מתוך ${e.capacity}`, e.waiting && `${e.waiting} בהמתנה`].filter(Boolean).join(' · '))),
        more.length > 0 && button(`כל ${more.length + 1} השבועות`, () => weeksOf([e, ...more]), 'linkish'))))
        : el('p', { class: 'muted' }, past ? 'עוד לא היו משחקים.' : 'אין משחקים קרובים.'));
  }

  /** One weekly game: its dates, and changes to all the weeks that are not published yet. */
  function weeksOf(events, note = '') {
    const [e] = events, later = events.filter(x => x.editable), ids = later.map(x => x.id), msg = alertBox();
    msg.textContent = note;
    view.replaceChildren(el('div', { class: 'row' }, button('לכל המשחקים', () => list())), el('section', { class: 'card' },
      el('h2', {}, e.title), el('p', {}, [rhythm(e), e.place, `עד ${dateOnly.format(new Date(events.at(-1).startsAt))}`].filter(Boolean).join(' · ')), msg,
      manage && later.length > 0 && el('p', { class: 'muted' }, `${later.length} שבועות עוד לא פורסמו. אפשר לשנות את כולם יחד. שבוע שכבר פורסם משנים בנפרד.`),
      manage && later.length > 0 && el('div', { class: 'row' }, button('שינוי כל השבועות הבאים', () => form(toForm(later[0]), null, ids, { id: later[0].id, startsAt: later[0].startsAt })),
        button('מחיקת כל השבועות הבאים', async () => {
          if (!confirm(`למחוק ${later.length} שבועות שעוד לא פורסמו? משחקים שכבר פורסמו יישארו.`)) return;
          const r = await api('POST', '/api/admin/events/bulk-delete', { ids });
          if (r.ok) await list(); else msg.textContent = r.message;
        }, 'linkish danger')),
      el('ul', { class: 'roster' }, ...events.map(x => el('li', {}, button(dateOnly.format(new Date(x.startsAt)), () => open(x.id), 'linkish'),
        el('span', {}, x.phase === 'draft' ? 'עוד לא פורסם' : `${x.count} מתוך ${x.capacity}`))))));
  }

  function form(v, id, ids, from) {
    const msg = alertBox(), inputs = {};
    const input = (key, label, props = {}) => field(label, inputs[key] = el('input', { value: v[key], ...props }));
    const num = (key, label, min, max) => input(key, label, { type: 'number', min, max, step: 'any', inputMode: 'decimal' });
    const auto = el('input', { type: 'checkbox', id: 'auto', checked: v.autoPromote });
    const save = el('button', { class: 'btn btn-solid', type: 'submit' }, id || ids ? 'שמירה' : 'שמירה כטיוטה');
    const weekly = el('input', { type: 'checkbox', id: 'weekly' }), weeks = el('input', { type: 'number', min: 2, max: 26, step: 1, value: 8 });
    const series = el('div', { hidden: true }, field('לכמה שבועות (2 עד 26)', weeks),
      el('p', { class: 'muted' }, 'כל משחק יתפרסם לבד שבוע לפני המועד שלו. משחק שנשאר לו פחות משבוע יתפרסם מיד. אפשר לשנות או למחוק כל משחק בנפרד, למשל בחג.'));
    weekly.addEventListener('change', () => { series.hidden = !weekly.checked; save.textContent = weekly.checked ? 'יצירת המשחקים' : 'שמירה כטיוטה'; });
    const f = el('form', { class: 'card narrow', noValidate: true }, el('h2', {}, ids ? 'שינוי כל השבועות הבאים' : id ? 'עריכת משחק' : 'משחק חדש'),
      ids && el('p', { class: 'muted' }, `השינוי יחול על ${ids.length} שבועות שעוד לא פורסמו. שינוי של היום או השעה יזיז את כולם באותה מידה.`),
      input('title', 'שם המשחק', { maxLength: 80 }), input('startsAt', ids ? 'תאריך ושעה של השבוע הראשון' : 'תאריך ושעה', { type: 'datetime-local' }), input('place', 'מקום', { maxLength: 120 }),
      !id && !ids && el('label', { class: 'check', for: 'weekly' }, weekly, 'חוזר כל שבוע, באותו יום ובאותה שעה'), !id && !ids && series,
      input('mapUrl', 'קישור למפה (לא חובה)', { type: 'url', dir: 'ltr', maxLength: 500, placeholder: 'https://' }),
      el('div', { class: 'pair' }, num('capacity', 'מספר מקומות', 2, 60), num('minPlayers', 'מינימום שחקניות', 1, 60), num('price', 'מחיר בש"ח', 0, 1000), num('minutes', 'משך בדקות', 15, 600)),
      el('details', {}, el('summary', {}, 'זמני הרישום והביטול'), el('div', { class: 'pair' },
        num('fixedQuota', 'מקומות שמורים למנויות קבועות', 0, 60), num('flexHours', 'פתיחה לכרטיסיות, שעות לפני', 1, 720), num('openHours', 'פתיחה לכולן, שעות לפני', 1, 720),
        num('freeCancelHours', 'ביטול בלי ניצול כניסה, שעות לפני', 0, 720), num('closeMinutes', 'סגירת הרישום, דקות לפני', 0, 1440)),
      el('label', { class: 'check', for: 'auto' }, auto, 'מי שראשונה בהמתנה נכנסת אוטומטית כשמתפנה מקום')),
      msg, el('div', { class: 'row' }, save, button('חזרה', () => id ? open(id) : list())));
    f.addEventListener('submit', e => {
      e.preventDefault();
      busy(save, async () => {
        const body = { autoPromote: auto.checked, ...(weekly.checked ? { weeks: Number(weeks.value) } : {}) };
        if (weekly.checked && !(body.weeks >= 2)) { msg.textContent = 'כדי שהמשחק יחזור, צריך לבחור לפחות שבועיים.'; return; }
        for (const [k, i] of Object.entries(inputs)) body[k] = i.type === 'number' ? (i.value === '' ? null : Number(i.value)) : i.value.trim();
        const put = extra => ids ? api('POST', '/api/admin/events/bulk-edit', { ...body, ids, from }) : api(id ? 'PATCH' : 'POST', '/api/admin/events' + (id ? '/' + id : ''), { ...body, ...extra });
        let r = await put();
        if (r.code === 'overlap') {
          if (!confirm(r.message + ' ליצור בכל זאת משחק נוסף באותו זמן?')) return;
          r = await put({ allowOverlap: true });
        }
        const moved = id && r.ok && (body.startsAt !== v.startsAt || body.place !== v.place);
        if (r.ok) await (weekly.checked || ids ? list() : open(id ?? r.id, '', moved)); else msg.textContent = r.message;
      });
    });
    view.replaceChildren(f);
    f.scrollIntoView({ block: 'nearest' });
  }

  async function open(id, note = '', moved = false) {
    const r = await api('GET', '/api/admin/events/' + encodeURIComponent(id));
    if (!r.ok) { view.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
    const e = r.event, url = '/api/admin/events/' + id, msg = alertBox();
    msg.textContent = note;
    const send = async (method, path, body) => {
      const x = await api(method, path, body);
      if (x.ok) await open(id); else msg.textContent = x.message;
    };
    const live = !['draft', 'cancelled', 'completed'].includes(e.phase), over = Date.now() > Date.parse(e.startsAt);
    const state = s => send('POST', url + '/state', { state: s });

    const person = p => {
      const path = '/api/admin/registrations/' + p.id;
      const mark = (v, label) => el('button', {
        class: 'chip-btn', type: 'button', 'aria-pressed': String(p.attendance === v), 'aria-label': `${label}: ${p.name}`,
        on: { click: ev => busy(ev.currentTarget, () => send('POST', path + '/mark', { attendance: p.attendance === v ? null : v })) }
      }, label);
      return el('li', {}, el('div', {}, el('b', {}, p.name), el('small', {}, [TRACK[p.track], phoneText(p.phone), p.track === 'single' && p.paid && 'שילמה', p.phone && r.people.some(o => o !== p && o.phone === p.phone && o.status !== 'cancelled' && p.status !== 'cancelled') && 'אותו טלפון כמו נרשמת נוספת'].filter(Boolean).join(' · '))),
        el('div', { class: 'row' },
          p.status === 'confirmed' && e.phase !== 'cancelled' && [mark('present', 'הגיעה'), mark('absent', 'לא הגיעה')],
          manage && p.status === 'confirmed' && p.track === 'single' && e.phase !== 'cancelled' && button(p.paid ? 'ביטול סימון תשלום' : 'סימון ששילמה', () => send('POST', path + '/mark', { paid: !p.paid }), 'linkish'),
          manage && live && p.status === 'waiting' && button('הכנסה למשחק', () => send('POST', path + '/promote'), 'linkish'),
          manage && live && button('הסרה', async () => {
            if (!confirm(`להסיר את ${p.name} מהמשחק?`)) return;
            const returnEntry = p.track !== 'single' && p.status === 'confirmed' && confirm('להחזיר לה את הכניסה? "ביטול" = הכניסה תוחזר רק אם עוד לא עבר זמן הביטול.');
            await send('POST', path + '/cancel', { returnEntry });
          }, 'linkish danger')));
    };
    const people = s => r.people.filter(p => p.status === s);
    const section = (title, items) => items.length && [el('h2', {}, title), el('ul', { class: 'roster' }, ...items.map(person))];

    const card = el('section', { class: 'card' },
      el('div', { class: 'row' }, el('h2', {}, e.title), el('span', { class: 'pill ' + e.phase }, PHASE[e.phase])),
      el('p', {}, [gameTime(e.startsAt), e.place, `${e.price} ש"ח`].filter(Boolean).join(' · ')),
      el('p', {}, `${e.count} מתוך ${e.capacity} רשומות` + (e.waiting ? `, ${e.waiting} בהמתנה` : '') + (e.count < e.minPlayers && live ? `. חסרות עוד ${e.minPlayers - e.count} למינימום.` : '')),
      el('p', { class: 'muted' }, `כרטיסיות מ${gameTime(e.flexOpensAt)} · כולן מ${gameTime(e.opensAt)} · סגירה ב${gameTime(e.closesAt)}`),
      e.publishAt && el('p', {}, `יפורסם לבד ב${gameTime(e.publishAt)}, או בלילה שאחרי.`),
      msg,
      manage && el('div', { class: 'row' },
        e.phase === 'draft' && button('פרסום המשחק', () => state('published'), 'btn btn-solid'),
        !['cancelled', 'completed'].includes(e.phase) && button('עריכה', () => form(toForm(e), id)),
        button('שכפול לשבוע הבא', () => { const v = toForm(e); form({ ...v, startsAt: weekLater(v.startsAt) }); }),
        r.people.length > 0 && me.permissions.includes('users.export') && button('ייצוא לאקסל', () => { location.href = url + '/people.csv'; }),
        e.phase === 'draft' && button('מחיקת הטיוטה', async () => {
          if (!confirm('למחוק את המשחק הזה? משחקים אחרים לא יושפעו.')) return;
          const x = await api('DELETE', url);
          if (x.ok) await list(); else msg.textContent = x.message;
        }, 'linkish danger'),
        live && !r.people.some(p => p.status !== 'cancelled') && button('החזרה לטיוטה', () => state('draft')),
        e.phase === 'completed' && Date.now() - Date.parse(e.endsAt) < 14 * 24 * HOUR && button('המשחק לא התקיים', () => { if (confirm('לסמן שהמשחק לא התקיים? הכניסות יוחזרו לבעלות המנויים, והמשחק לא ייספר בדוחות. אי אפשר לחזור מזה.')) return state('cancelled'); }, 'linkish danger'),
        live && button('ביטול המשחק', () => { if (confirm('לבטל את המשחק? כל הכניסות יוחזרו לבעלות המנויים. אי אפשר להחזיר משחק שבוטל.')) return state('cancelled'); }, 'linkish danger')));
    // Guests have no inbox here, so somebody has to tell them.
    const guests = r.people.filter(p => p.status !== 'cancelled' && !p.member);
    if (manage && guests.length && (moved || e.phase === 'cancelled')) {
      const text = p => `שלום ${p.name}, ` + (e.phase === 'cancelled' ? `המשחק "${e.title}" (${gameTime(e.startsAt)}) בוטל.` : `פרטי המשחק "${e.title}" השתנו: ${[gameTime(e.startsAt), e.place].filter(Boolean).join(', ')}.`);
      card.append(el('h2', {}, `לא קיבלו הודעה מהאתר: ${guests.length}`), el('p', {}, 'הן נרשמו בלי חשבון, אז צריך לעדכן אותן. לחיצה פותחת וואטסאפ עם הודעה מוכנה.'),
        el('ul', { class: 'roster' }, ...guests.map(p => el('li', {}, el('div', {}, el('b', {}, p.name), el('small', {}, phoneText(p.phone) || 'בלי טלפון')),
          p.phone && el('a', { href: `https://wa.me/972${p.phone.slice(1)}?text=${encodeURIComponent(text(p))}`, target: '_blank', rel: 'noopener' }, 'הודעה בוואטסאפ')))));
    }
    for (const part of [section(over ? 'שחקניות ונוכחות' : 'רשומות', people('confirmed')), section('רשימת המתנה', people('waiting'))]) if (part) card.append(...part);
    if (me.permissions.includes('messages.send') && e.phase !== 'draft' && r.people.some(p => p.status !== 'cancelled'))
      card.append(el('h2', {}, 'הודעה לנרשמות'), composer({ audience: 'event', targetId: id, label: 'לרשומות ולממתינות שיש להן חשבון' }));
    if (manage && live) {
      const name = el('input', { maxLength: 60 }), phone = el('input', { type: 'tel', dir: 'ltr', maxLength: 20 });
      card.append(el('h2', {}, 'הוספת שחקנית'), el('p', { class: 'muted' }, 'גם לפני פתיחת הרישום. אם אין מקום, היא תיכנס לרשימת ההמתנה.'),
        el('div', { class: 'pair' }, field('שם', name), field('טלפון (לא חובה)', phone)),
        el('div', { class: 'row' }, button('הוספה', async () => {
          const body = { name: name.value, phone: phone.value };
          let x = await api('POST', url + '/people', body);
          if (x.code === 'member_match') x = await api('POST', url + '/people', { ...body,
            ...(confirm(`${x.message} לרשום אותה דרך החשבון שלה? אם יש לה מנוי, תרד ממנו כניסה. "ביטול" = להוסיף כאורחת, בתשלום חד־פעמי.`) ? { userId: x.member.id } : { asGuest: true }) });
          if (x.ok) await open(id); else msg.textContent = x.message;
        })));
    }
    view.replaceChildren(el('div', { class: 'row' }, button('לכל המשחקים', () => list())), card);
  }
  list();
}
