/** رسائل خطأ ودودة لأخطاء إرسال الرسائل اللي جاية من حراس السيرفر (حظر / إعدادات من يراسلني). */
export function friendlyDmError(message: string, fallback = "الرسالة ما اتبعتتش"): string {
  if (/network request failed|failed to fetch|timeout|offline/i.test(message)) return "مفيش اتصال بالنت دلوقتي. الرسالة ما اتبعتتش، جرّب لما النت يرجع";
  if (/blocked/i.test(message)) return "مينفعش تبعت رسالة هنا: فيه حظر بينكم";
  if (/recipient_not_accepting/i.test(message)) return "الشخص ده مش بيستقبل رسائل جديدة منك دلوقتي";
  if (/account_banned/i.test(message)) return "حسابك موقوف من الإشراف";
  return `${fallback}: ${message}`;
}

/** يهرّب علامات LIKE (_ و %) عشان البحث بالمنشن يكون حرفي. */
export function escapeLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}
