// حارس "مفيش كلام": whisper وأخواته بيألّفوا جمل لما الصوت صمت أو موسيقى أو ضوضاء.
// دوال نقية (من غير شبكة) عشان تتختبر.
export type Seg = { s: number; e: number; t: string; nsp?: number; lp?: number; cr?: number };
export type Guarded = { text: string; segments: Seg[]; none: boolean; reason?: string };

const norm = (t: string) =>
  t.normalize("NFKD").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();

// جمل هلوسة معروفة (عربي/إنجليزي/أشهر لغات). بنقارن بعد التطبيع (من غير تشكيل ولا علامات).
const HALLUC: RegExp[] = [
  /اشترك(وا)? في (ال)?قناة/, /لا تنسوا? (الاشتراك|الاعجاب)/, /ترجمة نانسي قنقر/, /ترجمه نانسي قنقر/,
  /ترجمة (الدكتور|المترجم|فريق)/, /شكرا لمشاهدتكم/, /الى اللقاء في (الحلقة|الفيديو) القادم/,
  /اضغط(وا)? على (زر )?(الجرس|الاشتراك)/, /مترجم(ة)? (بواسطة|من)/, /subtitles? by/, /thanks? for watching/,
  /please subscribe/, /like and subscribe/, /see you (in the )?next (video|time)/, /amara org/, /transcribed by/,
  /^(\W|_)*music(\W|_)*$/, /^(موسيقى|موسيقي|تصفيق|ضحك)$/, /^copyright\b/, /^www /, /^(there is |there s |the audio has )?no (speech|audio|spoken)|^(silence|inaudible)$|^(لا يوجد|مفيش) (كلام|صوت)/,
];
// جمل قصيرة ممكن تكون كلام حقيقي: بنحذفها بس لو ثقة whisper فيها ضعيفة.
const WEAK: RegExp[] = [/^(شكرا|شكرا لكم|شكرا جزيلا)$/, /^(thank you|thanks)( so much)?$/, /^(you|bye|okay|ok|yeah|so)$/, /^(مرحبا|اهلا)$/];
export function isWeakHallucination(raw: string): boolean { const n = norm(raw); return WEAK.some((r) => r.test(n)); }
export function isHallucinationLine(raw: string): boolean {
  const n = norm(raw);
  if (!n) return true;
  return HALLUC.some((r) => r.test(n));
}
/** نفس الكلمة/الجملة متكررة (حلقة هلوسة). */
export function isLooping(raw: string): boolean {
  const w = norm(raw).split(" ").filter(Boolean);
  if (w.length < 6) return false;
  const uniq = new Set(w).size;
  if (uniq / w.length < 0.25) return true;
  let run = 1;
  for (let i = 1; i < w.length; i++) { run = w[i] === w[i - 1] ? run + 1 : 1; if (run >= 5) return true; }
  for (const n of [2, 3, 4]) {
    if (w.length < n * 4) continue;
    const g = w.slice(0, n).join(" ");
    let c = 0;
    for (let i = 0; i + n <= w.length; i += n) if (w.slice(i, i + n).join(" ") === g) c++;
    if (c >= 4 && c * n >= w.length * 0.7) return true;
  }
  return false;
}
/** مقاييس whisper الرسمية: no_speech_prob عالي + avg_logprob واطي، أو compression_ratio عالي. */
export function segLooksEmpty(s: Seg): boolean {
  if (s.cr !== undefined && s.cr > 2.4) return true;
  if (s.nsp !== undefined && s.nsp > 0.6 && (s.lp === undefined || s.lp < -1)) return true;
  if (isWeakHallucination(s.t) && ((s.nsp ?? 0) > 0.3 || (s.lp ?? 0) < -0.8)) return true;
  return false;
}
export function guardTranscript(text: string, segments: Seg[] = [], opts: { durationSec?: number } = {}): Guarded {
  const segs = segments.filter((s) => s.t.trim() && !segLooksEmpty(s) && !isHallucinationLine(s.t));
  let out = segments.length ? segs.map((s) => s.t.trim()).join(" ").trim() : (text ?? "").trim();
  if (!out) return { text: "", segments: [], none: true, reason: segments.length ? "segments_filtered" : "empty" };
  // موديل من غير مقاييس ثقة (مثلًا Cloudflare) ورجّع جملة قصيرة مشبوهة لوحدها = غالبًا صمت.
  if (!segments.length && isWeakHallucination(out)) return { text: "", segments: [], none: true, reason: "weak_no_metrics" };
  if (!segments.length && isHallucinationLine(out)) return { text: "", segments: [], none: true, reason: "hallucination" };
  if (!out) return { text: "", segments: [], none: true, reason: segments.length ? "segments_filtered" : "empty" };
  if (isLooping(out)) return { text: "", segments: [], none: true, reason: "loop" };
  // جملة كاملة مكوّنة من هلوسة بس بعد تنضيف أي فاصل
  const parts = out.split(/[.!؟?\n]+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length && parts.every((p) => isHallucinationLine(p))) return { text: "", segments: [], none: true, reason: "hallucination" };
  // كلام كتير جدًا على مدة قصيرة = مش منطقي
  if (opts.durationSec && opts.durationSec > 0) {
    const words = norm(out).split(" ").filter(Boolean).length;
    if (words / opts.durationSec > 8) return { text: "", segments: [], none: true, reason: "too_dense" };
  }
  out = out.replace(/\s+/g, " ");
  return { text: out, segments: segs, none: false };
}
/** قبل الاستدعاء: ملف صغير جدًا = غالبًا صمت، مفيش داعي نضيّع كوتة. */
export function tooSmallToHoldSpeech(bytes: number, mime = ""): boolean {
  return bytes < (/wav/.test(mime) ? 8000 : 1200);
}
