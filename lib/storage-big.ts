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

export const isBigRef = (p: string | null | undefined) => !!p && p.startsWith("b2/");
export const bigRefUrl = (ref: string) => `${FN}?r=${encodeURIComponent(ref)}`;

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

/** بيرفع على السيرفر الكبير وبيرجّع المرجع "b2/…". بيرمي خطأ بالعربي لو مفيش مساحة/السيرفر مش متاح. */
export async function uploadBig(media: PickedMedia, onProgress?: (p: number) => void): Promise<string> {
  const size = await fileSize(media);
  if (!size) throw new Error("مقدرتش أعرف حجم الملف");
  const res = await fetch(FN, { method: "POST", headers: await authHeaders(), body: JSON.stringify({ action: "put", size, mime: media.mime, name: media.name }) });
  if (res.status === 507) throw new Error("مساحة التخزين الكبير مليانة دلوقتي، جرّب ملف أصغر من 48 ميجا");
  if (!res.ok) throw new Error("الملفات الكبيرة مش متاحة دلوقتي، جرّب بعد شوية أو اختار ملف أصغر من 48 ميجا");
  const j = (await res.json()) as { providers: { provider?: string; ref: string; url: string; headers: Record<string, string> }[] };
  let lastErr = "الرفع فشل";
  for (const p of j.providers) {
    try {
      if (Platform.OS === "web") {
        const blob = await (await fetch(media.uri)).blob();
        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("PUT", p.url);
          for (const [k, v] of Object.entries(p.headers)) xhr.setRequestHeader(k, v);
          xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
          xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`الرفع فشل (${xhr.status})`)));
          xhr.onerror = () => reject(new Error("اتصال النت قطع أثناء الرفع"));
          xhr.send(blob);
        });
      } else {
        const task = FileSystem.createUploadTask(p.url, media.uri, { httpMethod: "PUT", uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT, headers: p.headers },
          (pr) => { if (pr.totalBytesExpectedToSend > 0) onProgress?.(Math.min(99, Math.round((pr.totalBytesSent / pr.totalBytesExpectedToSend) * 100))); });
        const r = await task.uploadAsync();
        if (!r || r.status < 200 || r.status >= 300) throw new Error(`الرفع فشل (${r?.status ?? "?"})`);
      }
      onProgress?.(100);
      if (p !== j.providers[0]) void fetch(FN, { method: "POST", headers: await authHeaders(), body: JSON.stringify({ action: "confirm", ref: p.ref, size }) }).catch(() => {});
      return p.ref;
    } catch (e) { lastErr = e instanceof Error ? e.message : lastErr; }
  }
  throw new Error(lastErr);
}
