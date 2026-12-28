import { api, busy, button, day, el, field } from './ui.js';

const loadParser = () => typeof postBlocks === 'function' ? null : new Promise((ok, no) => document.head.append(el('script', { src: '/js/post-text.js', on: { load: ok, error: no } })));
const linkOf = id => `${location.origin}/#post-${id}`;
const show = ([kind, a, b]) => kind === 'h' ? el('h4', {}, a) : kind === 'ul' ? el('ul', {}, ...a.map(([bold, t]) => el('li', {}, el('b', {}, bold), t)))
  : kind === 'a' ? el('p', {}, el('a', { href: b, target: '_blank', rel: 'noopener' }, a)) : el('p', {}, a);
const shareRow = p => el('div', { class: 'row' }, el('a', { class: 'btn btn-line', href: linkOf(p.id), target: '_blank', rel: 'noopener' }, 'צפייה באתר'),
  el('a', { class: 'btn btn-line', href: 'https://wa.me/?text=' + encodeURIComponent(`${p.title}\n${linkOf(p.id)}`), target: '_blank', rel: 'noopener' }, 'שיתוף בוואטסאפ'));

/** List and editor of the blog posts. `state.dirty` tells the caller about unsaved text; `state.current()` is false once she moved on. */
export async function postsView(box, state, note = '', done = null) {
  const r = await api('GET', '/api/admin/content/posts');
  if (r.ok) await loadParser();
  if (!state.current()) return;
  state.dirty = false;
  if (!r.ok) { box.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  box.replaceChildren(el('div', { class: 'row' }, button('פוסט חדש', () => edit(null), 'btn btn-solid')),
    el('p', { class: 'msg', role: 'status' }, note), done && shareRow(done),
    r.posts.length ? el('ul', { class: 'roster card' }, ...r.posts.map(p => el('li', {},
      el('div', {}, el('b', {}, p.title), el('small', {}, p.state === 'published' ? `באתר מ־${day(p.publishedAt)}` : 'טיוטה, לא מופיע באתר')),
      button('עריכה', () => edit(p), 'linkish')))) : el('p', { class: 'muted' }, 'עוד לא נכתבו פוסטים כאן.'),
    el('p', { class: 'muted' }, 'הפוסטים שהיו בבלוג מלכתחילה נשארים באתר, ואי אפשר לערוך אותם מכאן.'));

  function edit(p) {
    const id = p?.id ?? crypto.randomUUID();
    const title = el('input', { value: p?.title ?? '', maxLength: 150 }), tag = el('input', { value: p?.tag ?? 'עדכון', maxLength: 30 });
    const lede = el('textarea', { value: p?.lede ?? '', rows: 3, maxLength: 500 }), body = el('textarea', { value: p?.body ?? '', rows: 16, maxLength: 20000 });
    const preview = el('div', { class: 'post-preview' }), msg = el('p', { class: 'msg', role: 'alert' });
    const draw = () => preview.replaceChildren(el('h3', {}, title.value || 'כותרת'), el('p', { class: 'muted' }, `${tag.value} · ${postReadTime(body.value)}`), el('p', {}, el('b', {}, lede.value)), ...postBlocks(body.value).map(show));
    for (const f of [title, tag, lede, body]) f.addEventListener('input', () => { state.dirty = true; draw(); });
    const insert = text => () => {
      const at = body.selectionEnd, before = body.value.slice(0, at), gap = before && !before.endsWith('\n') ? '\n' : '';
      body.setRangeText(gap + text + '\n', at, at, 'end');
      body.focus(); state.dirty = true; draw();
    };
    const save = (label, to, cls) => {
      const b = el('button', { class: 'btn ' + cls, type: 'button' }, label);
      b.addEventListener('click', () => busy(b, async () => {
        const data = { title: title.value, tag: tag.value, lede: lede.value, body: body.value, state: to };
        const x = p ? await api('PUT', '/api/admin/content/posts/' + id, { ...data, version: p.version }) : await api('POST', '/api/admin/content/posts', { ...data, id });
        if (!x.ok) { msg.textContent = x.message; return; }
        await postsView(box, state, to === 'published' ? 'הפוסט באתר.' : 'נשמר כטיוטה. הפוסט לא מופיע באתר.', to === 'published' ? { id, title: title.value.trim() } : null);
      }));
      return b;
    };
    const live = p?.state === 'published';
    box.replaceChildren(el('section', { class: 'card' }, el('h2', {}, p ? 'עריכת פוסט' : 'פוסט חדש'),
      field('כותרת', title), field('נושא (מופיע מעל הכותרת)', tag), field('פתיח (מופיע גם ברשימת הפוסטים)', lede), field('הפוסט', body),
      el('div', { class: 'row' }, button('+ כותרת ביניים', insert('# כותרת ביניים')), button('+ רשימה', insert('- פריט ראשון\n- פריט שני')), button('+ קישור', insert('לפרטים נוספים: https://'))),
      el('p', { class: 'muted' }, 'כל שורה היא פסקה. שורה שמתחילה ב־# היא כותרת, ושורה שמתחילה במקף היא פריט ברשימה.')),
    el('section', { class: 'card' }, el('h2', {}, 'כך זה ייראה'), preview),
    el('div', { class: 'row' }, live ? save('שמירה ועדכון באתר', 'published', 'btn-solid') : save('פרסום באתר', 'published', 'btn-solid'),
      live ? save('הסרה מהאתר ושמירה כטיוטה', 'draft', 'btn-line') : save('שמירה כטיוטה', 'draft', 'btn-line'),
      button('חזרה לרשימה', () => { if (!state.dirty || confirm('יש שינויים שלא נשמרו. לחזור בלי לשמור?')) return postsView(box, state); }, 'linkish'),
      p && button('מחיקת הפוסט', async () => {
        if (!confirm(`למחוק את "${p.title}"? אי אפשר לשחזר.`)) return;
        const x = await api('DELETE', '/api/admin/content/posts/' + id);
        if (x.ok) await postsView(box, state, 'הפוסט נמחק.'); else msg.textContent = x.message;
      }, 'linkish danger')), msg);
    draw(); title.focus();
  }
}
