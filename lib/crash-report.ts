import { Platform } from "react-native";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * بلاغات الأخطاء البسيطة: بنبعت نص الخطأ لجدول client_error_reports في Supabase
 * (INSERT مسموح للـanon، والقراءة للمشرفين فقط) عشان نقدر نشوف سبب أي كراش
 * على جهاز حقيقي من غير ما نحتاج adb أو لوجكات.
 */
const SUPABASE_URL =
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  ((Constants.expoConfig?.extra as { supabaseUrl?: string } | undefined)?.supabaseUrl ?? "");
const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  ((Constants.expoConfig?.extra as { supabaseAnonKey?: string } | undefined)?.supabaseAnonKey ?? "");

export type CrashReportInput = {
  message: string;
  stack?: string | null;
  phase: "js-error" | "render-error" | "unhandled" | "launch";
  extra?: Record<string, unknown>;
};

const sent = new Set<string>();

export async function reportCrash(input: CrashReportInput): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  const fingerprint = `${input.phase}:${input.message}`.slice(0, 300);
  if (sent.has(fingerprint)) return;
  sent.add(fingerprint);
  queue.push({
    phase: input.phase,
    message: String(input.message).slice(0, 4000),
    stack: input.stack ? String(input.stack).slice(0, 8000) : null,
    platform: Platform.OS,
    os_version: String(Platform.Version),
    app_version: Constants.expoConfig?.version ?? null,
    extra: { ...(input.extra ?? {}), device: Constants.deviceName ?? null },
  });
  await flushQueue();
}

type Ev = { phase: string; message: string; stack: string | null; platform: string; os_version: string; app_version: string | null; extra: Record<string, unknown> };
const queue: Ev[] = [];
let lastFlush = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** دفعة واحدة في الدقيقة (حتى 20 بلاغ) عن طريق msg-gw، ولو فشلت نرجع للإدخال المباشر القديم عشان مايضيعش بلاغ. */
async function flushQueue(): Promise<void> {
  const wait = 60_000 - (Date.now() - lastFlush);
  if (wait > 0) {
    if (!timer) timer = setTimeout(() => { timer = null; void flushQueue(); }, wait);
    return;
  }
  if (!queue.length) return;
  lastFlush = Date.now();
  const batch = queue.splice(0, 20);
  const headers = { "content-type": "application/json", apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${SUPABASE_ANON_KEY}` };
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/msg-gw`, { method: "POST", headers, body: JSON.stringify({ op: "event", kind: "client_error", events: batch }) });
    const j = (await r.json().catch(() => null)) as { ok?: boolean } | null;
    if (r.ok && j?.ok) return;
  } catch { /* نجرّب الإدخال المباشر */ }
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/client_error_reports`, { method: "POST", headers: { ...headers, prefer: "return=minimal" }, body: JSON.stringify(batch) });
  } catch { /* لو الشبكة مش متاحة، مفيش حاجة نعملها: الكراش نفسه الأهم */ }
}

const FATAL_KEY = "wanas:last-fatal";

/**
 * بيبلّغ بآخر خطأ قاتل اتسجل على الجهاز. بنستخدمه في التشغيل اللي بعد الكراش،
 * لأن التشغيل اللي بيموت مش بيلحق يبعت البلاغ للسيرفر.
 */
export async function reportPreviousFatal(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(FATAL_KEY);
    if (!raw) return;
    await AsyncStorage.removeItem(FATAL_KEY);
    let message = "unknown";
    let stack: string | null = null;
    try {
      const parsed = JSON.parse(raw) as { message?: unknown; stack?: unknown };
      message = typeof parsed.message === "string" ? parsed.message : String(parsed.message ?? "unknown");
      stack = typeof parsed.stack === "string" ? parsed.stack : null;
    } catch {
      message = raw.slice(0, 300);
    }
    await reportCrash({ phase: "launch", message: `prev-fatal: ${message}`, stack });
  } catch {
    /* اختياري */
  }
}

/**
 * بيربط معالج الأخطاء العام في React Native عشان أي خطأ JS يتسجل قبل ما التطبيق يقفل.
 *
 * ملاحظة مهمة: في بناء الـrelease معالج RN الافتراضي بيقفل التطبيق عند أي خطأ قاتل،
 * وده كان بيخلي التطبيق «يطلع لوحده» بعد شاشة البداية. فبنسجّل الخطأ على الجهاز
 * وعلى السيرفر، وما بنمررش الخطأ القاتل للمعالج الافتراضي عشان التطبيق يفضل فاتح
 * (وشاشة الخطأ تظهر) بدل ما يقفل ويعيد التشغيل.
 */
export function installGlobalCrashHandler(): void {
  const errorUtils = (globalThis as { ErrorUtils?: { setGlobalHandler?: (fn: (e: Error, isFatal?: boolean) => void) => void; getGlobalHandler?: () => (e: Error, isFatal?: boolean) => void } }).ErrorUtils;
  if (!errorUtils?.setGlobalHandler) return;
  const previous = errorUtils.getGlobalHandler?.();
  errorUtils.setGlobalHandler((error, isFatal) => {
    const message = error?.message ?? "Unknown JS error";
    const stack = error?.stack ?? null;
    void reportCrash({
      message,
      stack,
      phase: "js-error",
      extra: { isFatal: !!isFatal },
    });
    if (isFatal) {
      try {
        void AsyncStorage.setItem(FATAL_KEY, JSON.stringify({ message, stack })).catch(() => undefined);
      } catch {
        /* اختياري */
      }
      return;
    }
    if (previous) previous(error, isFatal);
  });
}
