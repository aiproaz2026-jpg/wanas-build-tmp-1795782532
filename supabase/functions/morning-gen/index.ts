// ونسة الصباح: توليد سؤال اليوم أوتوماتيك من نفس مزوّد الذكاء المجاني اللي التطبيق بيستخدمه.
// بيتنادى من pg_cron كل يوم بدري (قبل ما الناس تصحى) وبيضمن إن فيه سؤال بتاريخ النهارده.
// لو التوليد فشل: مفيش أي حذف أو تعديل — التطبيق بيفضل يعرض آخر سؤال محفوظ.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GEMINI_KEYS: string[] = [Deno.env.get("GEMINI_API_KEY_PRIMARY"), Deno.env.get("GEMINI_API_KEY")]
  .filter((k): k is string => !!k && k.length > 10);
const GEMINI_MODELS: string[] = [Deno.env.get("GEMINI_MODEL"), "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3.8-flash", "gemini-flash-latest"]
  .filter((m, i, a): m is string => !!m && a.indexOf(m) === i);
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** تاريخ النهارده بتوقيت القاهرة (مش UTC) — اليوم بيتغير ١٢ بالليل عند الناس مش ٢. */
function cairoToday(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

const norm = (s: string) => (s ?? "").replace(/[\s\u200f\u200e"'.،؟?!]+/g, "").trim();

const PROMPT = `انت كاتب محتوى مصري. اكتب أسئلة قصيرة جدًا (٦ لـ ١٢ كلمة) للمصريين يردوا عليها في «ونسة الصباح».
الشروط:
- مصري عامي طبيعي جدًا، زي الكلام بين أصحاب، مش فصحى ومش خليجي.
- سؤال واحد في كل سطر، ينتهي بعلامة استفهام عربية «؟».
- كل سؤال مستقل، عن الحياة اليومية: الصبح، الشغل، الأكل، الأصحاب، العيلة، الذكريات، الحظ، المزاج.
- ممنوع: سياسة، دين جدلي، طائفية، جنس، مخدرات، تشخيص طبي، أي إساءة أو سخرية من حد.
- ممنوع إيموجي، وممنوع ترقيم في أول السطر.
- كل الأسئلة مختلفة عن بعضها في الفكرة مش بس الصياغة.
اكتب ٨ أسئلة بس، كل واحد في سطر لوحده.`;

async function generateQuestions(): Promise<{ ok: boolean; lines: string[]; trace: string[] }> {
  const trace: string[] = [];
  let withStore = true;
  for (const key of GEMINI_KEYS) {
    for (const model of GEMINI_MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        let r: Response;
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            headers: { "x-goog-api-key": key, "content-type": "application/json" },
            body: JSON.stringify(withStore
              ? { contents: [{ role: "user", parts: [{ text: PROMPT }] }], store: false, generationConfig: { temperature: 1.15, maxOutputTokens: 500 } }
              : { contents: [{ role: "user", parts: [{ text: PROMPT }] }], generationConfig: { temperature: 1.15, maxOutputTokens: 500 } }),
            signal: AbortSignal.timeout(20000),
          });
        } catch {
          trace.push(`${model}:timeout`);
          break;
        }
        if (r.ok) {
          const d = await r.json().catch(() => ({}));
          const text = ((d?.candidates?.[0]?.content?.parts ?? []) as { text?: string }[]).map((p) => p.text ?? "").join("");
          const lines = text.split("\n")
            .map((l) => l.replace(/^\s*[\d\-•.)\u0660-\u0669]+\s*/, "").trim())
            .filter((l) => l.length >= 12 && l.length <= 120 && /[؟?]$/.test(l));
          if (lines.length) return { ok: true, lines, trace };
          break;
        }
        if (r.status === 400 && withStore) { withStore = false; attempt--; continue; }
        trace.push(`${model}:${r.status}`);
        if (RETRYABLE.has(r.status) && attempt === 0) { await sleep(700); continue; }
        break;
      }
    }
  }
  return { ok: false, lines: [], trace };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ ok: false, error: "worker_environment_missing" }, 503);

  const supplied = request.headers.get("x-push-secret");
  if (!supplied) return json({ ok: false, error: "unauthorized" }, 401);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authorized, error: authError } = await admin.rpc("validate_push_drain_secret", { p_secret: supplied });
  if (authError) return json({ ok: false, error: "secret_validation_unavailable" }, 503);
  if (authorized !== true) return json({ ok: false, error: "unauthorized" }, 401);

  const body = await request.json().catch(() => ({})) as { days?: unknown; force?: unknown };
  const days = Math.min(Math.max(Number(body.days ?? 4), 1), 14);
  const force = body.force === true;

  const { data: rows, error: readError } = await admin
    .from("morning_questions")
    .select("active_on,question")
    .order("active_on", { ascending: false })
    .limit(400);
  if (readError) return json({ ok: false, error: "read_failed", detail: readError.message }, 500);

  const all = (rows ?? []) as { active_on: string | null; question: string | null }[];
  const today = cairoToday();
  const todays = all.find((r) => r.active_on === today);
  if (todays && !force) return json({ ok: true, status: "exists", day: today, question: todays.question });

  const taken = new Set(all.map((r) => norm(r.question ?? "")));
  const missing: string[] = [];
  for (let i = 0; i < days; i++) {
    const day = cairoToday(i);
    if (!all.some((r) => r.active_on === day)) missing.push(day);
  }
  if (!missing.length) return json({ ok: true, status: "filled", days: days });

  const gen = await generateQuestions();
  if (!gen.ok) return json({ ok: false, status: "generation_failed", kept_previous: true, trace: gen.trace.slice(-6) });

  const picked: string[] = [];
  for (const line of gen.lines) {
    const key = norm(line);
    if (!key || taken.has(key)) continue;
    taken.add(key);
    picked.push(line);
    if (picked.length >= missing.length) break;
  }
  if (!picked.length) return json({ ok: false, status: "all_duplicates", kept_previous: true });

  const inserts = picked.map((question, i) => ({ active_on: missing[i], question, theme: "masri" }));
  const { error: writeError } = await admin.from("morning_questions").insert(inserts);
  if (writeError) return json({ ok: false, status: "insert_failed", detail: writeError.message }, 500);

  return json({ ok: true, status: "created", days: inserts.map((r) => r.active_on), question: inserts[0].question });
});
