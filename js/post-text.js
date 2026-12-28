// הופך טקסט פשוט של פוסט לחלקים שהבלוג יודע להציג, ובחזרה. כל שורה היא פסקה.
// "# כותרת" · "- פריט ברשימה" · "*מודגש*" · "= מושג | הסבר" · "! כותרת טיפ | הטיפ" · "טקסט: https://..." בשורה נפרדת הוא קישור.
function postBlocks(text) {
  const out = [], add = (kind, item) => { if (out.at(-1)?.[0] === kind) out.at(-1)[1].push(item); else out.push([kind, [item]]); };
  for (const line of text.split(/\r?\n/).map(s => s.trim())) {
    if (!line) continue;
    let m;
    if ((m = line.match(/^#+\s*(.+)$/))) out.push(['h', m[1]]);
    else if ((m = line.match(/^[-*•]\s+(.+)$/))) add('ul', ['', m[1]]);
    else if ((m = line.match(/^=\s*(.+?)\s*\|\s*(.+)$/))) add('dl', [m[1], m[2]]);
    else if ((m = line.match(/^!\s*(.+?)\s*\|\s*(.+)$/))) out.push(['tip', m[1], m[2]]);
    else if ((m = line.match(/^(?:(.{1,150}?):?\s+)?(https:\/\/[^\s<>"]+)$/))) out.push(['a', m[1] || 'לקישור', m[2]]);
    else out.push(['p', line]);
  }
  return out;
}
/** ההפך: הטקסט של פוסט קבוע, כפי שמופיע בעורך. */
function postText(blocks) {
  return blocks.map(([kind, a, b]) => kind === 'h' ? '\n# ' + a : kind === 'ul' ? a.map(([bold, t]) => '- ' + (bold.trim() ? `*${bold.trim()}* ` : '') + t.trim()).join('\n')
    : kind === 'dl' ? a.map(([term, t]) => `= ${term} | ${t}`).join('\n') : kind === 'tip' ? `! ${a} | ${b}` : kind === 'a' ? `${a}: ${b}` : a).join('\n').trim();
}
/** מוסיף טקסט לרכיב, ומדגיש את מה שבין כוכביות. */
function boldInto(node, text) {
  text.split(/\*([^*\s](?:[^*]*[^*\s])?)\*/).forEach((s, i) => {
    if (!s) return;
    if (i % 2) { const b = document.createElement('b'); b.textContent = s; node.append(b); } else node.append(s);
  });
  return node;
}
function postReadTime(text) {
  const n = Math.max(1, Math.round(text.split(/\s+/).length / 180));
  return n === 1 ? 'דקת קריאה' : n + ' דק׳ קריאה';
}
