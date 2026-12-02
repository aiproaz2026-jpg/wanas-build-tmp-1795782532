import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { combine, type Conf, type Cat, parseReading, PROMPT, type Reading, worst } from "./logic.ts";

// mod-scan: فحص تلقائي للصور/الفيديو في المنشورات واللقطات والكليبات (مش الرسائل الخاصة).
// الاستدعاء: POST بـ header x-push-secret (نفس سر push-drain، بيتحقق منه validate_push_drain_secret) و body {case_id?} أو {limit?}.
// الصور: موديلين Cloudflare Workers AI (llama-4-scout + llama-3.2-11b-vision) ولازم الاتنين يتفقوا عشان high (حظر).
// الفيديو: Gemini (مفاتيح GEMINI_API_KEY / GEMINI_API_KEY_PRIMARY الموجودة) بحد 14MB، ودايمًا medium كحد أقصى (قراءة واحدة).
// أسرار Cloudflare (أسماء مقترحة لحد ما يتوحّد مع حوض W3): CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_AUTH_TOKEN. من غيرهم: الصور بتفضل pending وتتعاد.
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const CF_ACCOUNT = Deno.env.get("CLOUDFLARE_ACCOUNT_ID") ?? Deno.env.get("CF_ACCOUNT_ID") ?? "";
const CF_TOKEN = Deno.env.get("CLOUDFLARE_AUTH_TOKEN") ?? Deno.env.get("CLOUDFLARE_API_TOKEN") ?? Deno.env.get("CF_API_TOKEN") ?? "";
const CF_MODELS = ["@cf/meta/llama-4-scout-17b-16e-instruct", "@cf/meta/llama-3.2-11b-vision-instruct"];
const GEMINI_KEYS = [Deno.env.get("GEMINI_API_KEY_PRIMARY"), Deno.env.get("GEMINI_API_KEY")].filter((k, i, a): k is string => !!k && a.indexOf(k) === i);
const GEMINI_MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
const MAX_IMG = 6 * 1024 * 1024;
const MAX_VID = 14 * 1024 * 1024;
const MAX_IMAGES_PER_CASE = 10;

type Item = { url: string; type: "image" | "video" };
type Claimed = { case_id: string; kind: string; content_id: string; author_id: string; media: Item[] };

function b64(buf: Uint8Array) {
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
function mimeOf(path: string, type: string) {
  const e = (path.split("?")[0].split(".").pop() ?? "").toLowerCase();
  if (type === "video") return e === "webm" ? "video/webm" : e === "mov" ? "video/quicktime" : "video/mp4";
  return e === "png" ? "image/png" : e === "webp" ? "image/webp" : e === "gif" ? "image/gif" : "image/jpeg";
}

// deno-lint-ignore no-explicit-any
const SUPA_ORIGIN = (() => { try { return new URL(Deno.env.get("SUPABASE_URL") ?? "").origin; } catch { return ""; } })();
const MAX_FETCH = 20 * 1024 * 1024;
async function download(admin: any, ref: string): Promise<Uint8Array | null> {
  if (/^https?:\/\//i.test(ref)) {
    // [sec] مش بنجيب غير من تخزين المشروع نفسه (منع SSRF على شبكة السيرفر)
    let u: URL; try { u = new URL(ref); } catch { return null; }
    if (!SUPA_ORIGIN || u.origin !== SUPA_ORIGIN) return null;
    const r = await fetch(u.toString(), { signal: AbortSignal.timeout(30000) }).catch(() => null);
    if (!r || !r.ok) return null;
    const len = Number(r.headers.get("content-length") ?? 0);
    if (len && len > MAX_FETCH) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.length > MAX_FETCH ? null : buf;
  }
  const path = ref.replace(/^chat-media\//, "");
  if (path.includes("..") || path.startsWith("b2/")) return null;
  const dl = await admin.storage.from("chat-media").download(path);
  return dl.error || !dl.data ? null : new Uint8Array(await dl.data.arrayBuffer());
}

let licenseAgreed = false;
async function cfRun(model: string, body: unknown): Promise<Response> {
  return await fetch(`https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/run/${model}`, {
    method: "POST", headers: { Authorization: `Bearer ${CF_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(40000),
  });
}
async function cfRead(model: string, dataUrl: string): Promise<Reading | null> {
  const body = {
    messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: dataUrl } }] }],
    max_tokens: 60, temperature: 0,
  };
  let r = await cfRun(model, body);
  if (!r.ok && model.includes("llama-3.2") && !licenseAgreed) {
    const t = await r.clone().text();
    if (/agree|5016/i.test(t)) { await cfRun(model, { prompt: "agree" }); licenseAgreed = true; r = await cfRun(model, body); }
  }
  if (!r.ok) throw new Error(`cf ${model.split("/").pop()} ${r.status}`);
  const d = await r.json().catch(() => ({}));
  const txt = d?.result?.response ?? d?.result?.choices?.[0]?.message?.content ?? d?.choices?.[0]?.message?.content;
  const rd = parseReading(typeof txt === "object" ? JSON.stringify(txt) : txt);
  if (!rd) throw new Error(`cf ${model.split("/").pop()} unparsable`);
  return rd;
}

async function scanImage(bytes: Uint8Array, mime: string): Promise<{ conf: Conf; cat: Cat }> {
  if (!CF_ACCOUNT || !CF_TOKEN) throw new Error("cloudflare secrets missing");
  const url = `data:${mime};base64,${b64(bytes)}`;
  const settled = await Promise.allSettled(CF_MODELS.map((m) => cfRead(m, url)));
  const readings = settled.flatMap((s) => (s.status === "fulfilled" && s.value ? [s.value] : []));
  if (!readings.length) throw new Error("all vision models failed: " + settled.map((s) => (s.status === "rejected" ? String(s.reason).slice(0, 60) : "")).join(" | "));
  return combine(readings);
}

async function scanVideo(bytes: Uint8Array, mime: string): Promise<{ conf: Conf; cat: Cat }> {
  if (!GEMINI_KEYS.length) throw new Error("gemini key missing");
  const data = b64(bytes);
  const errs: string[] = [];
  for (const key of GEMINI_KEYS) for (const m of GEMINI_MODELS) {
    let r: Response;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
        method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: PROMPT + " Judge the WORST moment of the whole video." }, { inline_data: { mime_type: mime, data } }] }], generationConfig: { temperature: 0, maxOutputTokens: 120, responseMimeType: "application/json", thinkingConfig: { thinkingBudget: 0 } } }),
        signal: AbortSignal.timeout(55000),
      });
    } catch (e) { errs.push(m + ":" + String(e).slice(0, 40)); continue; }
    if (!r.ok) { errs.push(m + ":" + r.status); continue; }
    const d = await r.json().catch(() => ({}));
    const txt = (d?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
    const blocked = d?.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCKLIST|IMAGE_SAFETY/i.test(String(d?.candidates?.[0]?.finishReason ?? ""));
    const rd = parseReading(txt) ?? (blocked ? { cat: "explicit_sexual" as Cat, score: 0.7 } : null); // Gemini refused = غالبًا محتوى صريح => medium (إخفاء)
    if (!rd) { errs.push(m + ":parse"); continue; }
    return combine([rd]); // قراءة واحدة => medium كحد أقصى
  }
  throw new Error("video scan failed " + errs.join(","));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ ok: false, error: "env_missing" }, 503);
  const secret = req.headers.get("x-push-secret");
  if (!secret) return json({ ok: false, error: "unauthorized" }, 401);
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authorized, error: ae } = await admin.rpc("validate_push_drain_secret", { p_secret: secret });
  if (ae) return json({ ok: false, error: "secret_validation_unavailable" }, 503);
  if (authorized !== true) return json({ ok: false, error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({})) as { case_id?: unknown; limit?: unknown };
  const caseId = typeof body.case_id === "string" && /^[0-9a-f-]{36}$/i.test(body.case_id) ? body.case_id : null;
  const limit = Math.min(5, Math.max(1, Number(body.limit ?? 3) || 3));
  const { data: claimed, error: ce } = await admin.rpc("mod_claim_cases", { p_limit: limit, p_case: caseId });
  if (ce) return json({ ok: false, error: "claim_failed", detail: ce.message }, 500);
  const out: Record<string, string> = {};
  for (const c of (claimed ?? []) as Claimed[]) {
    try {
      const results: { conf: Conf; cat: Cat }[] = [];
      let failed = 0, skipped = 0, images = 0, tooBig = 0, overLimit = 0;
      for (const it of c.media ?? []) {
        if (it.type === "image" && ++images > MAX_IMAGES_PER_CASE) { skipped++; overLimit++; continue; }
        const bytes = await download(admin, it.url);
        if (!bytes) { failed++; continue; }
        if (bytes.length > (it.type === "video" ? MAX_VID : MAX_IMG)) { skipped++; tooBig++; continue; }
        try {
          results.push(it.type === "video" ? await scanVideo(bytes, mimeOf(it.url, "video")) : await scanImage(bytes, mimeOf(it.url, "image")));
        } catch (e) { failed++; out[c.case_id + ":err"] = String(e).slice(0, 120); }
      }
      const w = worst(results);
      if (!results.length && !failed) { await admin.rpc("mod_mark_skipped", { p_case: c.case_id, p_why: "too_big_or_empty" }); out[c.case_id] = "skipped"; continue; }
      if (w.conf === "low" && failed) { await admin.rpc("mod_release_case", { p_case: c.case_id, p_err: out[c.case_id + ":err"] ?? "download_failed" }); out[c.case_id] = "retry"; continue; }
      // ملف كبير اتخطى الفحص: مينفعش يعدّي كـ low وهو مش متفحص. بنرفعه للمراجعة (إخفاء لحد ما حد يبص) ونعلّم السبب.
      const big = tooBig > 0 && w.conf === "low";
      const detail = big ? "too_big_review" : skipped ? `partial:${[tooBig ? "too_big" : "", overLimit ? "over_limit" : ""].filter(Boolean).join("+")}` : null;
      const { data: st, error: ve } = await admin.rpc("mod_apply_verdict", { p_case: c.case_id, p_conf: big ? "medium" : w.conf, p_cat: w.cat, p_detail: detail });
      if (ve) throw new Error(ve.message);
      out[c.case_id] = String(st);
    } catch (e) {
      await admin.rpc("mod_release_case", { p_case: c.case_id, p_err: String(e).slice(0, 200) });
      out[c.case_id] = "retry";
    }
  }
  return json({ ok: true, processed: Object.keys(out).filter((k) => !k.endsWith(":err")).length, results: out });
});
