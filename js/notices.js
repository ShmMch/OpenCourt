// הודעות הנהלה בראש הדף. מוצגות רק כשהאתר מחובר לשרת שלנו.
(function notices() {
  if (!API_URL.startsWith('/')) return;
  const box = document.getElementById('notices');
  fetch('/api/notices').then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !d.notices.length) return;
    box.replaceChildren(...d.notices.map(t => el('p', null, t)));
    box.hidden = false;
  }).catch(() => {});
})();
