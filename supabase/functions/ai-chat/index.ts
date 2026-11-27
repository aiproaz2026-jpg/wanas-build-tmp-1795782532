import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Secrets: ANTHROPIC_API_KEY (مطلوب)، ANTHROPIC_MODEL (اختياري).
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return J({ error: "سجّل دخولك الأول" }, 401);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return J({ error: "مفتاح الذكاء الاصطناعي مش متضبط على السيرفر" }, 503);

  const body = await req.json().catch(() => ({}));
  const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-20)
    .filter((m: { role?: string; content?: string }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m: { role: string; content: string }) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return J({ error: "رسالة فاضية" }, 400);

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-4-5",
      max_tokens: 800,
      system: "أنت «ونس»، مساعد ودود داخل تطبيق WANAS الاجتماعي. رد بلهجة المستخدم وباختصار، وساعده في الكتابة والأفكار والأسئلة العامة.",
      messages: msgs,
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return J({ error: d?.error?.message ?? "فشل الاتصال بالذكاء الاصطناعي" }, 502);
  const text = (d.content ?? []).map((c: { text?: string }) => c.text ?? "").join("");
  return J({ reply: text });
});
