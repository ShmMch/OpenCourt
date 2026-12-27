// טקסטים שנערכו בעמוד הניהול מחליפים את הטקסטים הקבועים. רק כשהאתר מחובר לשרת שלנו.
(function siteContent() {
  if (!API_URL.startsWith('/')) return;
  for (const id of ['top-account', 'own-links']) document.getElementById(id).hidden = false;
  document.querySelectorAll('.own-note').forEach(n => { n.hidden = false; });
  fetch('/api/content').then(r => r.ok ? r.json() : null).then(d => {
    if (!d) return;
    if (d.faq) renderFaq(d.faq.map(x => [x.title, x.body, x.post]));
    if (d.rules) document.querySelector('.rules').replaceChildren(...d.rules.map(x => {
      const li = el('li'), div = el('div'); div.append(el('h3', null, x.title), el('p', null, x.body)); li.append(div); return li;
    }));
  }).catch(() => {});
})();
