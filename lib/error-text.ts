/** رسايل الأخطاء بالعربي: أي خطأ شبكة/سيرفر يتحوّل لكلام مفهوم بدل UnknownHostException. */
const NET =
  /unknownhost|unable to resolve host|network request failed|failed to fetch|fetch failed|network ?error|timeout|timed out|enotfound|econnrefused|econnreset|socket|offline|load failed|json parse|unexpected end of json|ssl|handshake|connection (refused|reset|closed)/i;
const AR = /[\u0600-\u06FF]/;

export const NET_ERROR_AR = "مفيش اتصال بالنت، اتأكد من الشبكة وجرّب تاني";

export function friendlyError(e: unknown, fallback = "حصلت مشكلة، جرّب تاني"): string {
  const raw =
    e instanceof Error ? e.message : typeof e === "string" ? e : e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "";
  const msg = (raw ?? "").trim();
  if (!msg) return fallback;
  if (NET.test(msg)) return NET_ERROR_AR;
  if (AR.test(msg)) return msg;
  return fallback;
}
