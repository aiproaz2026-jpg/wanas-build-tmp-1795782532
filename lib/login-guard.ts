/**
 * حماية من تخمين كلمة المرور على الجهاز: بعد 5 محاولات غلط ورا بعض لنفس الإيميل بيتقفل الدخول
 * وقت بيتضاعف (30ث، 1د، 2د ... لحد 15د). الحالة محفوظة فمش بتتصفّر بإعادة فتح التطبيق.
 * ده حاجز إضافي؛ الحماية الأساسية على السيرفر (rate limits في Supabase Auth).
 */
import type { KV } from "./auth-storage";

const KEY = "wanas.login.guard.v1";
export const FREE_ATTEMPTS = 5;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;
const RESET_AFTER_MS = 60 * 60_000;

type Entry = { fails: number; lockedUntil: number; last: number };
type State = Record<string, Entry>;

async function load(kv: KV): Promise<State> {
  try { return JSON.parse((await kv.getItem(KEY)) || "{}") as State; } catch { return {}; }
}
async function save(kv: KV, s: State) {
  try { await kv.setItem(KEY, JSON.stringify(s)); } catch { /* اختياري */ }
}
const norm = (e: string) => e.trim().toLowerCase();

export function lockDurationMs(fails: number): number {
  if (fails < FREE_ATTEMPTS) return 0;
  return Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** (fails - FREE_ATTEMPTS));
}

/** ثواني الانتظار المتبقية (0 = مسموح). */
export async function loginLockSeconds(kv: KV, email: string, now = Date.now()): Promise<number> {
  const e = (await load(kv))[norm(email)];
  if (!e || e.lockedUntil <= now) return 0;
  return Math.ceil((e.lockedUntil - now) / 1000);
}

export async function recordLoginFailure(kv: KV, email: string, now = Date.now()): Promise<number> {
  const s = await load(kv);
  const k = norm(email);
  const prev = s[k];
  const fails = prev && now - prev.last < RESET_AFTER_MS ? prev.fails + 1 : 1;
  const lock = lockDurationMs(fails);
  s[k] = { fails, lockedUntil: lock ? now + lock : 0, last: now };
  await save(kv, s);
  return Math.ceil(lock / 1000);
}

export async function recordLoginSuccess(kv: KV, email: string) {
  const s = await load(kv);
  delete s[norm(email)];
  await save(kv, s);
}
