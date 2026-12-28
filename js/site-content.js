// טקסטים שנערכו בעמוד הניהול מחליפים את הטקסטים הקבועים. רק כשהאתר מחובר לשרת שלנו.
(function siteContent() {
  if (!API_URL.startsWith('/')) return;
  for (const id of ['top-account', 'own-links']) document.getElementById(id).hidden = false;
  document.querySelectorAll('.own-note').forEach(n => { n.hidden = false; });
  fetch('/api/content').then(r => r.ok ? r.json() : null).then(d => {
    if (!d) return;
    // נוסח חדש לפוסט קבוע (builtin-0, builtin-1...) מחליף אותו במקומו. פוסטים חדשים מתווספים בסוף המערך,
    // כדי שהמספרים של הפוסטים הקבועים לא ישתנו. בדף הם מופיעים אחרי הפוסט המודגש.
    const own = p => p.id.startsWith('builtin-') ? +p.id.slice(8) : -1, first = posts.length;
    const all = (d.posts || []).map(p => [p, { tag: p.tag, read: postReadTime(p.body), title: p.title, lede: p.lede, body: postBlocks(p.body) }]);
    const changed = all.filter(([p]) => own(p) >= 0 && own(p) < first), added = all.filter(([p]) => own(p) < 0);
    for (const [p, view] of changed) { const n = own(p); Object.assign(posts[n], view); postsBox.children[n].replaceWith(postCard(posts[n], n)); }
    added.forEach(([, view], i) => posts.push({ ...view, id: added[i][0].id, band: i % 2 ? 'o' : 'p' }));
    if (added.length) postsBox.firstElementChild.after(...posts.slice(first).map((p, i) => postCard(p, first + i)));
    const linked = posts.findIndex((p, i) => location.hash === '#post-' + (p.id ?? 'builtin-' + i));
    if (linked >= 0) openPost(linked);
    else if (location.hash === '#beginners' && !art.hidden && changed.length) openPost(0); // כבר פתוח, בנוסח הישן
    if (changed.length && !d.faq) renderFaq(faqs); // שמות הפוסטים מופיעים גם בשאלות
    if (d.faq) renderFaq(d.faq.map(x => [x.title, x.body, x.post]));
    if (d.rules) document.querySelector('.rules').replaceChildren(...d.rules.map(x => {
      const li = el('li'), div = el('div'); div.append(el('h3', null, x.title), el('p', null, x.body)); li.append(div); return li;
    }));
  }).catch(() => {});
})();
