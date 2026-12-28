// טקסטים שנערכו בעמוד הניהול מחליפים את הטקסטים הקבועים. רק כשהאתר מחובר לשרת שלנו.
(function siteContent() {
  if (!API_URL.startsWith('/')) return;
  for (const id of ['top-account', 'own-links']) document.getElementById(id).hidden = false;
  document.querySelectorAll('.own-note').forEach(n => { n.hidden = false; });
  fetch('/api/content').then(r => r.ok ? r.json() : null).then(d => {
    if (!d) return;
    // פוסטים מעמוד הניהול מתווספים בסוף המערך, כדי שהמספרים של הפוסטים הקבועים לא ישתנו. בדף הם מופיעים אחרי הפוסט המודגש.
    const first = posts.length;
    (d.posts || []).forEach((p, i) => posts.push({ tag: p.tag, read: postReadTime(p.body), band: i % 2 ? 'o' : 'p', title: p.title, lede: p.lede, body: postBlocks(p.body) }));
    if (posts.length > first) postsBox.firstElementChild.after(...posts.slice(first).map((p, i) => postCard(p, first + i)));
    const linked = (d.posts || []).findIndex(p => location.hash === '#post-' + p.id);
    if (linked >= 0) openPost(first + linked);
    if (d.faq) renderFaq(d.faq.map(x => [x.title, x.body, x.post]));
    if (d.rules) document.querySelector('.rules').replaceChildren(...d.rules.map(x => {
      const li = el('li'), div = el('div'); div.append(el('h3', null, x.title), el('p', null, x.body)); li.append(div); return li;
    }));
  }).catch(() => {});
})();
