// כרטיס "רוצות גם כדורגל?": מודד ביקוש לפני שיש משחקים. נשאר מוסתר כל עוד האתר לא מחובר לשרת שלנו.
(function football() {
  if (!API_URL.startsWith('/')) return;
  const KEY = 'elad-women-football';
  const section = document.getElementById('football'), box = document.getElementById('fb-box'), countLine = document.getElementById('fb-count');
  let token = null, siteKey = null;
  try { token = localStorage.getItem(KEY); } catch (e) {}
  const remember = t => { token = t; try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch (e) {} };

  async function send(body) {
    try {
      const r = await fetch('/api/interest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      return Object.assign(d, { ok: r.ok });
    } catch (e) { return { ok: false, message: 'אין חיבור כרגע. נסי שוב בעוד רגע.' }; }
  }
  const showCount = n => { countLine.textContent = n === 0 ? 'היי הראשונה!' : n === 1 ? 'אחת כבר בעניין' : n + ' כבר בעניין'; };
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const message = () => { const m = el('p', 'g-msg'); m.setAttribute('role', 'alert'); return m; };

  function joined() {
    const msg = message();
    const out = button('linkish', 'להסרה מהרשימה', async () => {
      out.disabled = true;
      const r = await send({ action: 'leave', token });
      out.disabled = false;
      if (!r.ok) { msg.textContent = r.message; return; }
      remember(null); showCount(r.count); start();
    });
    box.replaceChildren(el('p', 'fb-yes', 'נרשמת. נעדכן אותך כשיהיה מה לספר!'), msg, out);
  }

  function start() {
    box.replaceChildren(button('btn btn-solid', 'אני בעניין!', form));
  }

  function form() {
    const f = el('form', 'fb-form'); f.noValidate = true;
    const input = (id, label, props) => { const w = el('label', 'dlg-fld', label), i = el('input'); i.id = id; Object.assign(i, props); w.htmlFor = id; w.append(i); return [w, i]; };
    const [nameL, name] = input('fb-name', 'שם', { type: 'text', maxLength: 60, autocomplete: 'name' });
    const [phoneL, phone] = input('fb-phone', 'טלפון נייד', { type: 'tel', maxLength: 20, autocomplete: 'tel', dir: 'ltr', placeholder: '050-0000000' });
    const trap = el('input'); trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'fb-trap'; trap.setAttribute('aria-hidden', 'true');
    const msg = message(), go = el('button', 'btn btn-solid', 'שליחה'); go.type = 'submit';
    const robotBox = el('div'), robot = makeRobotCheck(robotBox, 'interest'); robot.start(siteKey);
    const row = el('div', 'dlg-row'), btns = el('div', 'fb-btns');
    row.append(nameL, phoneL); btns.append(go, button('btn btn-line', 'ביטול', start));
    f.append(row, trap, el('small', 'g-privacy', 'הפרטים נשמרים רק אצל המנהלות, כדי לעדכן אותך על כדורגל. זו לא הרשמה למשחק, ואפשר להסיר אותם בכל רגע.'), robotBox, msg, btns);
    f.addEventListener('submit', async e => {
      e.preventDefault(); msg.textContent = ''; go.disabled = true;
      const check = await robot.token();
      if (robot.ask()) { msg.textContent = robot.ask(); go.disabled = false; return; }
      const r = await send({ action: 'join', name: name.value, phone: phone.value, website: trap.value, ...(check ? { turnstile: check } : {}) });
      robot.reset();
      go.disabled = false;
      if (!r.ok) { msg.textContent = r.message; return; }
      remember(r.token); showCount(r.count); joined();
    });
    box.replaceChildren(f); name.focus();
  }

  send({ action: 'status', token }).then(r => {
    if (!r.ok) return; // אין שרת או מסד נתונים: הכרטיס לא מוצג
    if (token && !r.mine) remember(null);
    siteKey = r.turnstile;
    showCount(r.count);
    if (token) joined(); else start();
    section.hidden = false;
  });
})();
