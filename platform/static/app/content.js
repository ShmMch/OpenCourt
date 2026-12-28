import { postsView } from './posts.js';
import { api, busy, button, el, field, when } from './ui.js';

const SECTION = { faq: ['שאלות ותשובות', 'שאלה', 'תשובה'], rules: ['כללי הקהילה', 'כלל', 'הסבר'] };

/** The text that ships with the site, used until the first save. */
async function builtIn(section) {
  if (section === 'rules') {
    const page = new DOMParser().parseFromString(await (await fetch('/')).text(), 'text/html');
    return [...page.querySelectorAll('.rules li')].map(li => ({ title: li.querySelector('h3').textContent, body: li.querySelector('p').textContent }));
  }
  if (typeof faqs === 'undefined') await new Promise((ok, no) => document.head.append(el('script', { src: '/js/content.js', on: { load: ok, error: no } })));
  return faqs.map(([title, body, post]) => ({ title, body, ...(post == null ? {} : { post }) }));
}

export function contentTab(view) {
  const choice = el('select', {}, ...Object.entries(SECTION).map(([k, v]) => el('option', { value: k }, v[0])), el('option', { value: 'posts' }, 'בלוג')), box = el('div', { class: 'app-main' });
  let current = 'faq', dirty = false, turn = 0;
  addEventListener('beforeunload', e => { if (dirty && box.isConnected) e.preventDefault(); });
  choice.addEventListener('change', () => {
    if (dirty && !confirm('יש שינויים שלא נשמרו. לעבור בלי לשמור?')) { choice.value = current; return; }
    current = choice.value;
    if (current === 'posts') { const mine = ++turn; dirty = false; postsView(box, { get dirty() { return dirty; }, set dirty(v) { dirty = v; }, current: () => mine === turn }); } else load();
  });
  view.replaceChildren(el('section', { class: 'card narrow' }, field('מה לערוך', choice),
    el('p', { class: 'muted' }, 'השינוי מופיע בדף הבית מיד אחרי השמירה. בשאלות ובכללים כל שמירה נשארת בהיסטוריה, ואפשר לחזור אליה.')), box);

  async function load(note = '') {
    const mine = ++turn, section = current, [, one, text] = SECTION[section];
    dirty = false;
    const r = await api('GET', '/api/admin/content/' + section);
    if (!r.ok) { box.replaceChildren(el('p', { class: 'msg', role: 'alert' }, r.message)); return; }
    let items;
    try { items = structuredClone(r.versions[0]?.items ?? await builtIn(section)); }
    catch { box.replaceChildren(el('p', { class: 'msg', role: 'alert' }, 'לא הצלחנו לטעון את הטקסט הנוכחי. רענני את הדף ונסי שוב.')); return; }
    if (mine !== turn) return; // another section was chosen meanwhile
    const list = el('div', { class: 'app-main' }), msg = el('p', { class: 'msg', role: 'alert' }, note);

    function draw(focus) {
      const move = (i, to) => { [items[i], items[to]] = [items[to], items[i]]; dirty = true; draw(to); };
      list.replaceChildren(...items.map((it, i) => {
        const title = el('input', { value: it.title, maxLength: 200 }), body = el('textarea', { value: it.body, rows: 4, maxLength: 3000 });
        title.addEventListener('input', () => { it.title = title.value; dirty = true; });
        body.addEventListener('input', () => { it.body = body.value; dirty = true; });
        const small = (label, fn, off, cls = 'linkish') => { const b = button(label, fn, cls); b.disabled = off; b.setAttribute('aria-label', `${label}: ${one} ${i + 1}`); return b; };
        return el('section', { class: 'card item' }, field(`${one} ${i + 1}`, title), field(text, body),
          el('div', { class: 'row' }, small('למעלה', () => move(i, i - 1), i === 0), small('למטה', () => move(i, i + 1), i === items.length - 1),
            small('מחיקה', () => { if (confirm('למחוק את הפריט הזה? השינוי יחול רק אחרי שמירה.')) { items.splice(i, 1); dirty = true; draw(); } }, items.length === 1, 'linkish danger')));
      }));
      if (focus != null) list.children[focus]?.querySelector('input').focus();
    }
    draw();

    const save = el('button', { class: 'btn btn-solid', type: 'button' }, 'שמירה ופרסום');
    save.addEventListener('click', () => busy(save, async () => {
      const x = await api('PUT', '/api/admin/content/' + section, { base: r.versions[0]?.id ?? 0, items });
      if (x.ok) await load('נשמר. הטקסט החדש כבר בדף הבית.'); else msg.textContent = x.message;
    }));
    const history = r.versions.length > 1 && el('details', { class: 'card' }, el('summary', {}, 'גרסאות קודמות'), el('ul', { class: 'log' }, ...r.versions.slice(1).map(v => el('li', {},
      el('b', {}, when(v.createdAt)), ` · ${v.author ?? 'חשבון שנמחק'} · ${v.items.length} פריטים `,
      button('טעינה לעורך', () => {
        if (dirty && !confirm('יש שינויים שלא נשמרו. להחליף אותם בגרסה הקודמת?')) return;
        items = structuredClone(v.items); dirty = true; draw(0);
        msg.textContent = 'הגרסה הקודמת נטענה. כדי לפרסם אותה צריך לשמור.';
      }, 'linkish')))));
    box.replaceChildren(list, el('div', { class: 'row' }, button('הוספת ' + one, () => { items.push({ title: '', body: '' }); dirty = true; draw(items.length - 1); }), save), msg, history || '');
  }
  load();
}
