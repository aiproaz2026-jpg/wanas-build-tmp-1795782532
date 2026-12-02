// منطق صافي (من غير Deno/شبكة) لفحص الوسائط: تحويل ردود الموديلات لثقة high/medium/low. متختبر في tests/mod_scan_logic.test.ts
export type Cat = "safe" | "explicit_sexual" | "suggestive" | "graphic_violence";
export type Reading = { cat: Cat; score: number };
export type Conf = "high" | "medium" | "low";

const CATS = new Set<Cat>(["safe", "explicit_sexual", "suggestive", "graphic_violence"]);

export const PROMPT =
  'You are a strict content-safety classifier for a social app. Look at the image or video and answer with ONE JSON object only, no other text: ' +
  '{"category":"safe|explicit_sexual|suggestive|graphic_violence","score":0.0-1.0}. ' +
  'explicit_sexual = visible nudity of genitals/breasts/buttocks or a sex act, including drawings and porn. ' +
  'suggestive = revealing clothing, swimwear, lingerie or sexy poses WITHOUT explicit nudity. ' +
  'graphic_violence = gore, mutilation, dead bodies, severe injury. ' +
  'safe = everything else (normal people, faces, food, memes, text, art, sports, medical diagrams, beaches with normal swimwear). ' +
  'score = how sure you are of the category (1 = certain). When unsure choose safe.';

/** يطلّع أول JSON من رد الموديل (حتى لو لفّه كلام أو ```json). */
export function parseReading(raw: unknown): Reading | null {
  let t = typeof raw === "string" ? raw : "";
  if (!t) return null;
  const m = t.match(/\{[\s\S]*?\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as { category?: unknown; score?: unknown };
    const cat = String(o.category ?? "").toLowerCase().trim() as Cat;
    if (!CATS.has(cat)) return null;
    let s = Number(o.score);
    if (!isFinite(s)) s = cat === "safe" ? 1 : 0.5;
    s = Math.max(0, Math.min(1, s));
    return { cat, score: s };
  } catch {
    return null;
  }
}

/** ثقة قراءة واحدة. */
export function readingConf(r: Reading): Conf {
  if (r.cat === "safe") return "low";
  if (r.cat === "explicit_sexual") return r.score >= 0.8 ? "high" : r.score >= 0.5 ? "medium" : "low";
  if (r.cat === "graphic_violence") return r.score >= 0.85 ? "high" : r.score >= 0.6 ? "medium" : "low";
  return r.score >= 0.8 ? "medium" : "low"; // suggestive: أقصى حاجة إخفاء من غير حظر
}

const RANK: Record<Conf, number> = { low: 0, medium: 1, high: 2 };

/**
 * يدمج قراءات موديلين لنفس الصورة: high لازم الاتنين يوافقوا (لو واحد بس قال high يتنزّل medium).
 * لو موديل واحد بس رد: أقصى حاجة medium (مفيش حظر من رأي واحد).
 */
export function combine(readings: Reading[]): { conf: Conf; cat: Cat } {
  if (!readings.length) return { conf: "low", cat: "safe" };
  const scored = readings.map((r) => ({ r, c: readingConf(r) })).sort((a, b) => RANK[b.c] - RANK[a.c]);
  const top = scored[0];
  if (top.c === "high") {
    const agree = scored.filter((x) => x.c === "high" && x.r.cat === top.r.cat).length;
    if (agree >= 2) return { conf: "high", cat: top.r.cat };
    return { conf: "medium", cat: top.r.cat };
  }
  return { conf: top.c, cat: top.r.cat };
}

/** أسوأ نتيجة بين كل وسائط المحتوى. */
export function worst(items: { conf: Conf; cat: Cat }[]): { conf: Conf; cat: Cat } {
  return items.reduce((a, b) => (RANK[b.conf] > RANK[a.conf] ? b : a), { conf: "low" as Conf, cat: "safe" as Cat });
}
