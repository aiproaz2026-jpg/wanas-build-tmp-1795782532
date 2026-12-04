import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase";
import type { PickedMedia } from "@/lib/media";

/**
 * تخزين الملفات الكبيرة (فوق 48 ميجا، أو لو تخزين Supabase وقع) على سيرفر تاني (Backblaze B2) بالتوقيع من edge function.
 * المستخدم مبيشوفش أي سيرفر: الاختيار والتحويل أوتوماتيك. المسار المخزّن بيبدأ بـ "b2/".
 */
export const BIG_THRESHOLD = 48 * 1024 * 1024;
const FN = `${SUPABASE_URL}/functions/v1/media-sign`;

const FN_EXTRA = `${SUPABASE_URL}/functions/v1/media-sign-extra`;
/** مزودات التخزين الإضافية (media-sign-extra): كلها شكلها <بادئة>/<uid>/<ملف>. */
const EXTRA_RE = /^(cl|ik|fb|sb|s2|up|pn|hf|tx|x[1-9])\/[0-9a-f-]{36}\//;
export const isExtraRef = (p: string | null | undefined) => !!p && EXTRA_RE.test(p);
export const isBigRef = (p: string | null | undefined) => !!p && (p.startsWith("b2/") || EXTRA_RE.test(p));
export const bigRefUrl = (ref: string) => `${ref.startsWith("b2/") ? FN : FN_EXTRA}?r=${encodeURIComponent(ref)}`;

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("الجلسة انتهت — سجّل دخولك تاني وجرّب");
  return { authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" };
}

let cache: { at: number; ok: boolean } | null = null;
/** هل السيرفر الكبير متاح وفيه مساحة؟ (بيتخزن 5 دقايق) */
export async function bigStorageAvailable(): Promise<boolean> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.ok;
  try {
    const res = await fetch(FN, { method: "POST", headers: await authHeaders(), body: JSON.stringify({ action: "status" }) });
    const j = res.ok ? ((await res.json()) as { big?: boolean }) : null;
    cache = { at: Date.now(), ok: !!j?.big };
  } catch {
    cache = { at: Date.now(), ok: false };
  }
  return cache.ok;
}

async function fileSize(m: PickedMedia): Promise<number> {
  if (m.size) return m.size;
  try {
    const info = await FileSystem.getInfoAsync(m.uri);
    return info.exists && "size" in info ? Number(info.size ?? 0) : 0;
  } catch { return 0; }
}

export async function mediaSize(m: PickedMedia): Promise<number> { return fileSize(m); }

type Prov = { provider?: string; ref: string; url: string; method?: string; headers?: Record<string, string>; fields?: Record<string, string>; fileField?: string };

async function putOne(p: Prov, media: PickedMedia, onProgress?: (n: number) => void): Promise<void> {
  const headers = p.headers ?? {};
  const prog = (pr: { totalBytesSent: number; totalBytesExpectedToSend: number }) => { if (pr.totalBytesExpectedToSend > 0) onProgress?.(Math.min(99, Math.round((pr.totalBytesSent / pr.totalBytesExpectedToSend) * 100))); };
  if (Platform.OS === "web") {
    const blob = await (await fetch(media.uri)).blob();
    if (p.fields) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(p.fields)) fd.append(k, v);
      fd.append(p.fileField ?? "file", blob, media.name);
      const r = await fetch(p.url, { method: "POST", body: fd });
      if (!r.ok) throw new Error(`الرفع فشل (${r.status})`);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(p.method ?? "PUT", p.url);
      for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`الرفع فشل (${xhr.status})`)));
      xhr.onerror = () => reject(new Error("اتصال النت قطع أثناء الرفع"));
      xhr.send(blob);
    });
    return;
  }
  const opts = p.fields
    ? { httpMethod: "POST" as const, uploadType: FileSystem.FileSystemUploadType.MULTIPART, fieldName: p.fileField ?? "file", mimeType: media.mime, parameters: p.fields, headers }
    : { httpMethod: (p.method === "POST" ? "POST" : "PUT") as "POST" | "PUT", uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT, headers };
  const task = FileSystem.createUploadTask(p.url, media.uri, opts, prog);
  const r = await task.uploadAsync();
  if (!r || r.status < 200 || r.status >= 300) throw new Error(`الرفع فشل (${r?.status ?? "?"})`);
}

async function listProviders(fn: string, body: Record<string, unknown>): Promise<{ provs: Prov[]; status: number }> {
  try {
    const res = await fetch(fn, { method: "POST", headers: await authHeaders(), body: JSON.stringify(body) });
    if (!res.ok) return { provs: [], status: res.status };
    const j = (await res.json()) as { providers?: Prov[] };
    return { provs: (j.providers ?? []).filter((x) => !!x.ref && !!x.url), status: 200 };
  } catch { return { provs: [], status: 0 }; }
}

/** بيرفع على السيرفر الكبير (B2/Tigris)، ولو وقعوا بيجرّب باقي المزودات (media-sign-extra). بيرجّع المرجع. بيرمي خطأ بالعربي لو كلهم وقعوا. */
export async function uploadBig(media: PickedMedia, onProgress?: (p: number) => void): Promise<string> {
  const size = await fileSize(media);
  if (!size) throw new Error("مقدرتش أعرف حجم الملف");
  const putBody = { action: "put", size, mime: media.mime, name: media.name };
  const main = await listProviders(FN, putBody);
  if (main.status === 507 && size > 0) { /* مساحة B2 مليانة: نجرّب الباقي */ }
  let lastErr = "الرفع فشل";
  const tryAll = async (fn: string, provs: Prov[]): Promise<string | null> => {
    for (let i = 0; i < provs.length; i++) {
      const p = provs[i];
      try {
        await putOne(p, media, onProgress);
        onProgress?.(100);
        if (i > 0 || fn === FN_EXTRA) void fetch(fn, { method: "POST", headers: await authHeaders(), body: JSON.stringify({ action: "confirm", ref: p.ref, size }) }).catch(() => {});
        return p.ref;
      } catch (e) { lastErr = e instanceof Error ? e.message : lastErr; }
    }
    return null;
  };
  const r1 = await tryAll(FN, main.provs);
  if (r1) return r1;
  const extra = await listProviders(FN_EXTRA, putBody);
  // الصور فقط على cloudinary/imagekit، والباقي أي ملف
  const usable = extra.provs.filter((x) => !x.fields || media.mime.startsWith("image/")).filter((x) => !!x.ref);
  const r2 = await tryAll(FN_EXTRA, usable);
  if (r2) return r2;
  if (main.status === 507 && extra.status === 507) throw new Error("مساحة التخزين الكبير مليانة دلوقتي، جرّب ملف أصغر من 48 ميجا");
  if (!main.provs.length && !extra.provs.length) throw new Error("الملفات الكبيرة مش متاحة دلوقتي، جرّب بعد شوية أو اختار ملف أصغر من 48 ميجا");
  throw new Error(lastErr);
}
