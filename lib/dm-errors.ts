/** رسائل خطأ ودودة لأخطاء إرسال الرسائل اللي جاية من حراس السيرفر (حظر / إعدادات من يراسلني). */
export function friendlyDmError(message: string, fallback = "الرسالة ما اتبعتتش"): string {
  if (/network request failed|failed to fetch|timeout|offline/i.test(message)) return "مفيش اتصال بالنت دلوقتي. الرسالة ما اتبعتتش، جرّب لما النت يرجع";
  if (/blocked/i.test(message)) return "مينفعش تبعت رسالة هنا: فيه حظر بينكم";
  if (/recipient_not_accepting/i.test(message)) return "الشخص ده مش بيستقبل رسائل جديدة منك دلوقتي";
  if (/account_banned/i.test(message)) return "حسابك موقوف من الإشراف";
  if (/storage_unavailable/i.test(message)) return "السيرفر مشغول لحظة. الرسالة ما اتبعتتش، جرّب تاني";
  return `${fallback}: ${message}`;
}

/** يهرّب علامات LIKE (_ و %) ويشيل علامات تفصل شروط PostgREST في or() عشان البحث يبقى حرفي وآمن. */
export function escapeLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/[,()"]/g, "");
}
