import "jsr:@supabase/functions-js/edge-runtime.d.ts";

/**
 * صفحة رابط المشاركة (مجانية بالكامل): https://<project>.supabase.co/functions/v1/share?p=/post/<id>
 * - بتقرأ المنشور من القاعدة (service role) وتبني معاينة حقيقية (OG/Twitter) تظهر في واتساب/تليجرام/فيسبوك.
 * - زر «افتح في ونس» بينده wanas://post/<id>، ومحاولة تلقائية خفيفة على الموبايل.
 * - لو المنشور مش موجود/متحذف: صفحة لطيفة بدل 404 خام.
 */

const SB = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;

type Post = {
  id: string;
  body: string | null;
  media_url: string | null;
  media_type: string | null;
  created_at: string;
  music: Record<string, unknown> | null;
  audience?: string | null;
  deleted_at?: string | null;
  archived_at?: string | null;
  expires_at?: string | null;
  profiles?: { username?: string | null; display_name?: string | null; account_locked?: boolean | null } | null;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * الميديا بقت بتتقدّم من الدالة نفسها (`?m=<path>`) بدل رابط عام: بكت chat-media بقى خاص،
 * والمعاينات في واتساب/تليجرام محتاجة رابط يشتغل بدون تسجيل دخول — الدالة بتفحص إن الملف
 * بتاع منشور عام حيّ وبعدين تبعته.
 */
function mediaUrl(path: string | null): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const clean = path.replace(/^\/+/, "").replace(/^chat-media\//, "");
  return `${SB}/functions/v1/share?m=${encodeURIComponent(clean)}`;
}

/** مسار ميديا صالح داخل chat-media (مجلد مستخدم + ملف، أو ai-video/<uid>/<file>). */
const MEDIA_PATH = /^(ai-video\/)?[0-9a-f-]{36}\/[A-Za-z0-9._/-]{1,160}$/;

/** الميديا اللي رابط المشاركة بيقدّمها: منشور عام حيّ بس. */
async function publicPostHasMedia(path: string): Promise<boolean> {
  const h = { apikey: KEY, authorization: `Bearer ${KEY}` };
  const base = `${SB}/rest/v1/posts?select=id&audience=eq.public&deleted_at=is.null&archived_at=is.null&limit=1`;
  const [byMedia, byCover] = await Promise.all([
    fetch(`${base}&media_url=eq.${encodeURIComponent(path)}`, { headers: h }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
    fetch(`${base}&music->>vc=eq.${encodeURIComponent(path)}`, { headers: h }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  return Boolean((byMedia as unknown[])?.length || (byCover as unknown[])?.length);
}

async function getPost(id: string): Promise<Post | null> {
  const url = `${SB}/rest/v1/posts?id=eq.${encodeURIComponent(id)}&select=id,body,media_url,media_type,created_at,music,audience,deleted_at,archived_at,expires_at,profiles!posts_author_id_fkey(username,display_name,account_locked)&limit=1`;
  try {
    const r = await fetch(url, { headers: { apikey: KEY, authorization: `Bearer ${KEY}` } });
    if (!r.ok) return null;
    const rows = (await r.json()) as Post[];
    const row = rows?.[0] ?? null;
    // [sec] this function reads with the service key, so it must enforce visibility itself: public, live, unlocked author only
    if (!row) return null;
    if (row.audience && row.audience !== "public") return null;
    if (row.deleted_at || row.archived_at) return null;
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return null;
    if (row.profiles?.account_locked) return null;
    return row;
  } catch {
    return null;
  }
}

function page(opts: {
  title: string;
  desc: string;
  image?: string | null;
  deep?: string | null;
  body?: string | null;
  author?: string | null;
  media?: { url: string; type: string | null } | null;
  kind?: string;
  canonical?: string;
}): Response {
  const t = esc(opts.title);
  const d = esc(opts.desc);
  const img = opts.image ? esc(opts.image) : "";
  const deep = opts.deep ? esc(opts.deep) : "";
  const html = `<!doctype html>
<html lang="ar" dir="rtl"><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${t} — ونس</title>
<meta name="description" content="${d}"/>
<meta property="og:site_name" content="ونس"/>
<meta property="og:type" content="${opts.media?.type === "video" ? "video.other" : "article"}"/>
<meta property="og:title" content="${t}"/>
<meta property="og:description" content="${d}"/>
${img ? `<meta property="og:image" content="${img}"/><meta name="twitter:image" content="${img}"/>` : ""}
<meta property="og:url" content="${esc(opts.canonical ?? "")}"/>
<meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}"/>
<meta name="theme-color" content="#0B0B10"/>
<style>
  :root{color-scheme:dark}
  *{box-sizing:border-box}
  body{margin:0;background:#0B0B10;color:#F5F1E8;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Tahoma,"Cairo",sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
  .card{width:100%;max-width:460px;background:#15151C;border:1px solid #2A2A34;border-radius:22px;padding:18px;box-shadow:0 18px 50px rgba(0,0,0,.45)}
  .brand{display:flex;align-items:center;gap:10px;margin-bottom:14px}
  .logo{width:38px;height:38px;border-radius:11px;background:linear-gradient(135deg,#F2C14E,#B8860B);display:flex;align-items:center;justify-content:center;font-weight:800;color:#111;font-size:17px}
  .name{font-weight:800;color:#F2C14E;font-size:16px}
  .sub{color:#9A9AA5;font-size:12px}
  .author{font-weight:700;font-size:14px;margin:10px 0 4px}
  .body{font-size:15px;line-height:1.7;white-space:pre-wrap;word-break:break-word;color:#EDEAE3;margin:6px 0 12px}
  .media{width:100%;border-radius:16px;background:#000;max-height:60vh;object-fit:cover;display:block}
  .play{position:relative;margin-bottom:12px}
  .play .badge{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:44px;text-shadow:0 4px 18px rgba(0,0,0,.8)}
  .cta{display:block;width:100%;text-align:center;background:#F2C14E;color:#111;font-weight:800;border-radius:14px;padding:14px;text-decoration:none;margin-top:12px;font-size:15px}
  .ghost{display:block;width:100%;text-align:center;color:#C9C6BE;border:1px solid #2A2A34;border-radius:14px;padding:12px;text-decoration:none;margin-top:8px;font-size:13px}
  .note{color:#8B8B95;font-size:11.5px;line-height:1.6;margin-top:12px;text-align:center}
</style></head>
<body>
  <div class="card">
    <div class="brand">
      <div class="logo">و</div>
      <div>
        <div class="name">ونس</div>
        <div class="sub">${opts.kind === "post" ? "منشور على ونس" : "محتوى على ونس"}</div>
      </div>
    </div>
    ${opts.author ? `<div class="author">@${esc(opts.author)}</div>` : ""}
    ${opts.media && opts.media.type === "video" ? `<div class="play"><img class="media" src="${esc(opts.media.url)}" alt=""/><div class="badge">▶︎</div></div>` : ""}
    ${opts.media && opts.media.type !== "video" ? `<img class="media" src="${esc(opts.media.url)}" alt=""/>` : ""}
    ${opts.body ? `<div class="body">${esc(opts.body).slice(0, 900)}</div>` : ""}
    ${deep ? `<a class="cta" href="${deep}">افتح في تطبيق ونس</a>` : ""}
    <div class="note">رابط حقيقي لصفحة المحتوى على ونس — بيفتح التطبيق لو متثبّت على جهازك.<br/>التطبيق لسه مش على المتجر، اطلب رابط التحميل من صاحب المنشور.</div>
  </div>
  ${
    deep
      ? `<script>
    (function(){
      var deep=${JSON.stringify(deep)};
      if(!/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) return;
      setTimeout(function(){ try{ var f=document.createElement('iframe'); f.style.display='none'; f.src=deep; document.body.appendChild(f); setTimeout(function(){f.remove();},1200); }catch(e){} }, 700);
    })();
  </script>`
      : ""
  }
</body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60",
      "x-content-type-options": "nosniff",
    },
  });
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
};
const J = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  // ?m=<path>: تقديم ملف ميديا لمنشور عام حيّ (معاينات المشاركة) — مفيش وصول لأي حاجة تانية
  const mpath = url.searchParams.get("m");
  if (mpath) {
    const path = mpath.replace(/^\/+/, "").replace(/^chat-media\//, "");
    if (path.includes("..") || !MEDIA_PATH.test(path)) return new Response("bad", { status: 400 });
    if (!(await publicPostHasMedia(path))) return new Response("not found", { status: 404 });
    const obj = await fetch(`${SB}/storage/v1/object/authenticated/chat-media/${path}`, {
      headers: { apikey: KEY, authorization: `Bearer ${KEY}` },
    }).catch(() => null);
    if (!obj || !obj.ok) return new Response("not found", { status: 404 });
    return new Response(obj.body, {
      headers: {
        "Content-Type": obj.headers.get("content-type") ?? "application/octet-stream",
        "Cache-Control": "public, max-age=3600",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }
  const p = url.searchParams.get("p") ?? url.searchParams.get("path") ?? "/";
  const wantJson = url.searchParams.get("json") === "1";
  const m = /^\/post\/([0-9a-fA-F-]{36})/.exec(p);
  if (!m) {
    return page({
      title: "ونس",
      desc: "ونس — تطبيق الونسة والمشاركة. افتح الرابط من التطبيق.",
      kind: "generic",
      canonical: url.toString(),
    });
  }
  const post = await getPost(m[1]);
  if (!post) {
    return page({
      title: "المنشور مش متاح",
      desc: "المنشور ده اتشال أو مش متاح للمشاركة.",
      deep: "wanas://",
      kind: "post",
      canonical: url.toString(),
    });
  }
  if (wantJson) {
    // بيانات عامة بس: المنشور لازم يكون عام ومش محذوف (الصفحة الثابتة هي اللي بتعرضها)
    const { data: row } = await fetch(`${SB}/rest/v1/posts?id=eq.${encodeURIComponent(post.id)}&select=audience,deleted_at&limit=1`, {
      headers: { apikey: KEY, authorization: `Bearer ${KEY}` },
    }).then((r) => r.json()).then((rows) => ({ data: rows?.[0] ?? null })).catch(() => ({ data: null }));
    if (!row || row.deleted_at || (row.audience && row.audience !== "public")) {
      return J({ ok: false, error: "not_public" }, 403);
    }
    return J({
      ok: true,
      id: post.id,
      author: post.profiles?.username ?? null,
      name: post.profiles?.display_name ?? null,
      body: post.body ?? "",
      media_type: post.media_type,
      media: mediaUrl(post.media_url),
      cover: mediaUrl((post.music as { vc?: string } | null)?.vc ?? null),
      created_at: post.created_at,
      deep: `wanas://post/${post.id}`,
    });
  }
  const author = post.profiles?.username ?? null;
  const name = post.profiles?.display_name ?? author ?? "مستخدم ونس";
  const cover = (post.music as { vc?: string } | null)?.vc ?? null;
  const media = mediaUrl(post.media_url);
  const image = post.media_type === "video" ? mediaUrl(cover) ?? null : media;
  const body = (post.body ?? "").trim();
  return page({
    title: body ? body.slice(0, 80) : `منشور ${name} على ونس`,
    desc: body ? body.slice(0, 160) : `شوف منشور ${name} على ونس`,
    image,
    deep: `wanas://post/${post.id}`,
    body,
    author,
    media: media ? { url: media, type: post.media_type } : null,
    kind: "post",
    canonical: url.toString(),
  });
});
