import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// سياسة حذف الميديا: القصص المنتهية بتتمسح (الملف + الصف) بعد story_retention_days يوم (افتراضي 7) من انتهائها.
// لا نمسح ملفًا لو منشور ما بيستخدمه. بتتنادى يوميًا من pg_cron بنفس سر push-drain.
const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return J({ ok: false, error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return J({ ok: false, error: "env_missing" }, 503);
  const secret = req.headers.get("x-push-secret");
  if (!secret) return J({ ok: false, error: "unauthorized" }, 401);
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: ok } = await admin.rpc("validate_push_drain_secret", { p_secret: secret });
  if (ok !== true) return J({ ok: false, error: "unauthorized" }, 401);

  const { data: cfg } = await admin.from("app_config").select("value").eq("key", "story_retention_days").maybeSingle();
  const days = Math.max(1, Number(cfg?.value ?? 7) || 7);
  const cutoff = new Date(Date.now() - days * 86400_000).toISOString();

  const { data: rows, error } = await admin.from("stories").select("id, media_url").lt("expires_at", cutoff).limit(200);
  if (error) return J({ ok: false, error: error.message }, 500);
  const stories = (rows ?? []) as { id: string; media_url: string | null }[];
  if (!stories.length) return J({ ok: true, deleted: 0 });

  const paths = [...new Set(stories.map((s) => s.media_url).filter((p): p is string => !!p && !/^https?:/i.test(p)))];
  let used = new Set<string>();
  if (paths.length) {
    const { data: posts } = await admin.from("posts").select("media_url").in("media_url", paths);
    used = new Set((posts ?? []).map((p: { media_url: string }) => p.media_url));
  }
  const removable = paths.filter((p) => !used.has(p));
  if (removable.length) await admin.storage.from("chat-media").remove(removable);
  await admin.from("stories").delete().in("id", stories.map((s) => s.id));
  return J({ ok: true, deleted: stories.length, files: removable.length });
});
