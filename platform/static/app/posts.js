import { api, busy, button, day, el, field, script } from './ui.js';

const linkOf = id => `${location.origin}/#post-${id}`;
const show = ([kind, a, b]) => kind === 'h' ? el('h4', {}, a) : kind === 'ul' ? el('ul', {}, ...a.map(([bold, t]) => boldInto(el('li', {}, el('b', {}, bold)), t)))
  : kind === 'dl' ? el('dl', {}, ...a.map(([term, t]) => el('div', {}, el('dt', {}, term), el('dd', {}, t))))
  : kind === 'tip' ? el('p', { class: 'preview-tip' }, el('b', {}, a), ' ', b)
  : kind === 'a' ? el('p', {}, el('a', { href: b, target: '_blank', rel: 'noopener' }, a)) : boldInto(el('p'), a);
const shareRow = p => el('div', { class: 'row' }, el('a', { class: 'btn btn-line', href: linkOf(p.id), target: '_blank', rel: 'noopener' }, 'צפייה באתר'),
  el('a', { class: 'btn btn-line', href: 'https://wa.me/?text=' + encodeURIComponent(`${p.title}\n${linkOf(p.id)}`), target: '_blank', rel: 'noopener' }, 'שיתוף בוואטסאפ'));

/** List and editor of the blog posts. `state.dirty` tells the caller about unsaved text; `state.current()` is false once she moved on. */
export async function postsView(box, state, note = '', done = null) {
  const r = await api('GET', '/api/admin/content/posts');
  try { if (r.ok) await Promise.all([script('/js/post-text.js'), script('/js/content.js')]); } catch { r.ok = false; r.message = 'לא הצלחנו לטעון את הבלוג. רענני את הדף ונסי שוב.'; }
  if (!state.current()) return;
  state.dirty = false;
  if (!r.ok) { box.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
  const added = r.posts.filter(p => !p.id.startsWith('builtin-'));
  // The posts that ship with the site. A saved wording replaces the original, which can always be brought back.
  const own = posts.map((o, n) => r.posts.find(p => p.id === 'builtin-' + n) ?? { id: 'builtin-' + n, title: o.title, tag: o.tag, lede: o.lede, body: postText(o.body) });
  box.replaceChildren(el('div', { class: 'row' }, button('פוסט חדש', () => edit(null), 'btn btn-solid')),
    el('p', { class: 'msg', role: 'status' }, note), done ? shareRow(done) : '',
    added.length ? el('ul', { class: 'roster card' }, ...added.map(p => el('li', {},
      el('div', {}, el('b', {}, p.title), el('small', {}, p.state === 'published' ? `באתר מ־${day(p.publishedAt)}` : 'טיוטה, לא מופיע באתר')),
      button('עריכה', () => edit(p), 'linkish')))) : el('p', { class: 'muted' }, 'עוד לא נכתבו פוסטים חדשים.'),
    el('section', { class: 'card' }, el('h2', {}, 'הפוסטים הקבועים'), el('p', { class: 'muted' }, 'דפים אחרים באתר מקשרים אליהם, לכן אפשר לערוך אותם אבל לא להסיר.'),
      el('ul', { class: 'roster' }, ...own.map(p => el('li', {}, el('div', {}, el('b', {}, p.title), p.version && el('small', {}, 'נערך ב־' + day(p.updatedAt))), button('עריכה', () => edit(p), 'linkish'))))));

  function edit(p) {
    const id = p?.id ?? crypto.randomUUID(), builtIn = id.startsWith('builtin-');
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
        const x = p?.version ? await api('PUT', '/api/admin/content/posts/' + id, { ...data, version: p.version }) : await api('POST', '/api/admin/content/posts', { ...data, id });
        if (!x.ok) { msg.textContent = x.message; return; }
        await postsView(box, state, to === 'published' ? 'הפוסט באתר.' : 'נשמר כטיוטה. הפוסט לא מופיע באתר.', to === 'published' ? { id, title: title.value.trim() } : null);
      }));
      return b;
    };
    const live = builtIn || p?.state === 'published';
    box.replaceChildren(el('section', { class: 'card' }, el('h2', {}, p ? 'עריכת פוסט' : 'פוסט חדש'),
      field('כותרת', title), field('נושא (מופיע מעל הכותרת)', tag), field('פתיח (מופיע גם ברשימת הפוסטים)', lede), field('הפוסט', body),
      el('div', { class: 'row' }, button('+ כותרת ביניים', insert('# כותרת ביניים')), button('+ רשימה', insert('- פריט ראשון\n- פריט שני')), button('+ קישור', insert('לפרטים נוספים: https://'))),
      el('p', { class: 'muted' }, 'כל שורה היא פסקה. שורה שמתחילה ב־# היא כותרת, ושורה שמתחילה במקף היא פריט ברשימה. טקסט בין *כוכביות* יודגש. שורה כמו "= מושג | הסבר" היא מילון, ושורה כמו "! כותרת | טקסט" היא טיפ במסגרת.')),
    el('section', { class: 'card' }, el('h2', {}, 'כך זה ייראה'), preview),
    el('div', { class: 'row' }, live ? save('שמירה ועדכון באתר', 'published', 'btn-solid') : save('פרסום באתר', 'published', 'btn-solid'),
      !builtIn && save(live ? 'הסרה מהאתר ושמירה כטיוטה' : 'שמירה כטיוטה', 'draft', 'btn-line'),
      button('חזרה לרשימה', () => { if (!state.dirty || confirm('יש שינויים שלא נשמרו. לחזור בלי לשמור?')) return postsView(box, state); }, 'linkish'),
      p?.version && button(builtIn ? 'חזרה לנוסח המקורי' : 'מחיקת הפוסט', async () => {
        if (!confirm(builtIn ? 'להחזיר את הנוסח המקורי? השינויים שנשמרו בפוסט יימחקו.' : `למחוק את "${p.title}"? אי אפשר לשחזר.`)) return;
        const x = await api('DELETE', '/api/admin/content/posts/' + id);
        if (x.ok) await postsView(box, state, builtIn ? 'הנוסח המקורי חזר לאתר.' : 'הפוסט נמחק.'); else msg.textContent = x.message;
      }, 'linkish danger')), msg);
    draw(); title.focus();
  }
}
