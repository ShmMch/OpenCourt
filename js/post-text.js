// הופך טקסט פשוט של פוסט לחלקים שהבלוג יודע להציג. כל שורה היא פסקה.
// "# כותרת" · "- פריט ברשימה" · "טקסט: https://..." בשורה נפרדת הוא קישור.
function postBlocks(text) {
  const out = [];
  for (const line of text.split(/\r?\n/).map(s => s.trim())) {
    if (!line) continue;
    const head = line.match(/^#+\s*(.+)$/), item = line.match(/^[-*•]\s+(.+)$/), link = line.match(/^(?:(.{1,80}?):?\s+)?(https:\/\/[^\s<>"]+)$/);
    if (head) out.push(['h', head[1]]);
    else if (item) {
      const [, bold = '', rest = item[1]] = item[1].match(/^([^:]{2,60}:\s)(.+)$/) ?? [];
      if (out.at(-1)?.[0] === 'ul') out.at(-1)[1].push([bold, rest]); else out.push(['ul', [[bold, rest]]]);
    }
    else if (link) out.push(['a', link[1] || 'לקישור', link[2]]);
    else out.push(['p', line]);
  }
  return out;
}
function postReadTime(text) {
  const n = Math.max(1, Math.round(text.split(/\s+/).length / 180));
  return n === 1 ? 'דקת קריאה' : n + ' דק׳ קריאה';
}
