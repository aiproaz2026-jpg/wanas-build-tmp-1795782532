import { ALL_TIMEZONES } from "./timezone-list";

/** Device timezone (IANA), fallback Africa/Cairo. */
export function deviceTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Cairo"; } catch { return "Africa/Cairo"; }
}

/** Offset in minutes of `tz` at the instant `date` (east of UTC positive). */
export function tzOffsetMinutes(tz: string, date: Date): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(date)) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** "UTC+02:00" style label. */
export function tzLabel(tz: string, at: Date = new Date()): string {
  try {
    const m = tzOffsetMinutes(tz, at); const s = m < 0 ? "-" : "+"; const a = Math.abs(m);
    return `${tz.replace(/_/g, " ")} (UTC${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")})`;
  } catch { return tz; }
}

/** Searchable list: matches zone name or city, case-insensitive; device zone first. */
export function searchTimezones(q: string, limit = 60): string[] {
  const s = q.trim().toLowerCase().replace(/\s+/g, "_");
  const dev = deviceTimezone();
  const rest = ALL_TIMEZONES.filter((z) => z !== dev && (!s || z.toLowerCase().includes(s)));
  const first = !s || dev.toLowerCase().includes(s) ? [dev] : [];
  return [...first, ...rest].slice(0, limit);
}

/** Wall-clock time in `tz` ("YYYY-MM-DD", "HH:mm") -> UTC Date. Returns null for invalid input. */
export function zonedToUtc(date: string, time: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim()); const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m || !t) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  if (Number.isNaN(guess) || +t[1] > 23 || +t[2] > 59) return null;
  let utc = guess - tzOffsetMinutes(tz, new Date(guess)) * 60000;
  utc = guess - tzOffsetMinutes(tz, new Date(utc)) * 60000; // second pass handles DST edges
  return new Date(utc);
}

/** Show a stored UTC instant in the viewer's own timezone (device by default). */
export function formatLocal(iso: string | Date, tz: string = deviceTimezone(), locale = "ar-EG"): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  try { return new Intl.DateTimeFormat(locale, { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(d); } catch { return d.toLocaleString(); }
}
