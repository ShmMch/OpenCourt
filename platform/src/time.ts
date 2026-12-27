const HOUR = 3600e3;
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Jerusalem', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
});
function offset(ms: number) {
  const p = Object.fromEntries(fmt.formatToParts(ms).map(x => [x.type, Number(x.value)])) as Record<string, number>;
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(ms / 1000) * 1000;
}

/** "2026-12-27T20:00" on the clock in Israel, summer or winter, to UTC. Null if it is not a real time. */
export function israelToUtc(local: string): string | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(local);
  if (!m) return null;
  const wall = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  if (new Date(wall).toISOString().slice(0, 16) !== local) return null; // 31 February, 25:00
  const first = wall - offset(wall);
  return new Date(wall - offset(first)).toISOString();
}

/** The same hour on the clock in Israel, some weeks later. */
export const addWeeks = (iso: string, weeks: number) =>
  israelToUtc(new Date(Date.parse(iso) + offset(Date.parse(iso)) + weeks * 7 * 24 * HOUR).toISOString().slice(0, 16))!;

/** Move a time by the difference between two others, measured on the clock in Israel. */
export function shiftLike(iso: string, from: string, to: string) {
  const wall = (s: string) => Date.parse(s) + offset(Date.parse(s));
  return israelToUtc(new Date(wall(iso) + wall(to) - wall(from)).toISOString().slice(0, 16))!;
}

export const hoursBefore = (iso: string, h: number) => new Date(Date.parse(iso) - h * HOUR).toISOString();
export function addMonths(iso: string, months: number) {
  const d = new Date(iso), day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d.toISOString();
}
