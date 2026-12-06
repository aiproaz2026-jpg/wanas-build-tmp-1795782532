import * as FileSystem from "expo-file-system/legacy";
import { beginUpload, progressUpload, endUpload } from "@/lib/upload-global";
import { Platform } from "react-native";
import { supabase, SUPABASE_URL } from "@/lib/supabase";
import { BIG_THRESHOLD, bigStorageAvailable, mediaSize, uploadBig } from "@/lib/storage-big";
import { normalizeMedia, validateMedia, type PickedMedia } from "@/lib/media";

/**
 * رفع حقيقي مع نسبة مئوية.
 * على الهاتف بنستخدم createUploadTask (تقدّم فعلي بالبايتات)، وعلى الويب XHR.
 * رسالة النجاح في الشاشات مش بتظهر قبل ما الملف يتّرفع فعلًا والصف يتحفظ في قاعدة البيانات.
 */
const BUCKET = "chat-media";

export function storagePath(userId: string, media: PickedMedia): string {
  const ext = (media.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  return `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
}

type Progress = (percent: number) => void;

function parseStorageError(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { message?: string; error?: string };
    return parsed.message ?? parsed.error ?? null;
  } catch {
    return null;
  }
}

async function uploadOnWeb(url: string, blob: Blob, mime: string, token: string, onProgress?: Progress): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("content-type", mime);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(parseStorageError(xhr.responseText) ?? "الرفع فشل"));
      }
    };
    xhr.onerror = () => reject(new Error("اتصال النت قطع أثناء الرفع"));
    xhr.send(blob);
  });
}

/** إلغاء الرفع: «تجاهل» بيزوّد الرقم، وأي رفع قديم بيلغي نفسه عند أول تحديث تقدم. */
let cancelToken = 0;
export const UPLOAD_CANCELLED = "__upload_cancelled__";
export function cancelUploads(): void {
  cancelToken += 1;
}
export function isUploadCancelled(e: unknown): boolean {
  return e instanceof Error ? e.message === UPLOAD_CANCELLED : e === UPLOAD_CANCELLED;
}

/** نقطة الدخول: ملفات chat-media الكبيرة بتروح للسيرفر الكبير أوتوماتيك، وأي فشل في Supabase بيتحوّل ليه لو متاح. */
export async function uploadWithProgress(
  userId: string,
  rawMedia: PickedMedia,
  onProgress?: Progress,
  bucket: string = BUCKET,
): Promise<string> {
  const gid = beginUpload();
  const token = cancelToken;
  try {
    return await uploadWithProgressInner(userId, rawMedia, (p) => {
      if (token !== cancelToken) throw new Error(UPLOAD_CANCELLED);
      progressUpload(gid, p);
      onProgress?.(p);
    }, bucket);
  } finally {
    endUpload(gid);
  }
}

async function uploadWithProgressInner(
  userId: string,
  rawMedia: PickedMedia,
  onProgress?: Progress,
  bucket: string = BUCKET,
): Promise<string> {
  const media = normalizeMedia(rawMedia);
  const problem = validateMedia(media);
  if (problem) throw new Error(problem);
  if (bucket !== BUCKET) return uploadSupabase(userId, media, onProgress, bucket);
  const size = await mediaSize(media);
  if (size > BIG_THRESHOLD) return uploadBig(media, onProgress);
  try {
    return await uploadSupabase(userId, media, onProgress, bucket);
  } catch (e) {
    if (media.kind === "stamp" || !(await bigStorageAvailable())) throw e;
    try { return await uploadBig(media, onProgress); } catch { throw e; }
  }
}

async function uploadSupabase(
  userId: string,
  media: PickedMedia,
  onProgress?: Progress,
  bucket: string = BUCKET,
): Promise<string> {
  const path = storagePath(userId, media);
  const { data: session } = await supabase.auth.getSession();
  let token = session.session?.access_token;
  if (!token) {
    // الجلسة ممكن تكون منتهية — نحاول نجددها قبل ما نقول للمستخدم يسجل دخول
    const refreshed = await supabase.auth.refreshSession().catch(() => null);
    token = refreshed?.data.session?.access_token;
  }
  // الرابط بيجي من .env أو من app.config.ts (process.env لوحده بيطلع فاضي في نسخة الـ APK)
  const baseUrl = SUPABASE_URL;
  if (!token) throw new Error("الجلسة انتهت — سجّل دخولك تاني وجرّب");
  if (!baseUrl) throw new Error("إعدادات الاتصال ناقصة (رابط Supabase) — راجع .env أو app.config.ts");
  const url = `${baseUrl}/storage/v1/object/${bucket}/${path}`;

  if (Platform.OS === "web") {
    const blob = await (await fetch(media.uri)).blob();
    await uploadOnWeb(url, blob, media.mime, token, onProgress);
    return path;
  }

  const task = FileSystem.createUploadTask(
    url,
    media.uri,
    {
      httpMethod: "POST",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        authorization: `Bearer ${token}`,
        "x-upsert": "false",
        "content-type": media.mime,
      },
    },
    (p) => {
      if (p.totalBytesExpectedToSend > 0) {
        onProgress?.(Math.min(99, Math.round((p.totalBytesSent / p.totalBytesExpectedToSend) * 100)));
      }
    },
  );
  // سقف زمني: createUploadTask مابيرجعش أبدًا لو الشبكة علّقت في آخر الطلب (بيبان عند
  // المستخدم كشريط واقف على ٩٩٪). بنلغي المهمة ونرمي خطأ واضح بدل التعليق.
  const UPLOAD_TIMEOUT_MS = 60000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const result = await Promise.race([
    task.uploadAsync(),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        try { void task.cancelAsync?.(); } catch { /* تجاهل */ }
        reject(new Error("الرفع واقف — النت بطيء أو مقطوع، جرّب تاني"));
      }, UPLOAD_TIMEOUT_MS);
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
  if (!result || result.status < 200 || result.status >= 300) {
    const message = parseStorageError(result?.body ?? "");
    throw new Error(message ?? `الرفع فشل (${result?.status ?? "?"})`);
  }
  onProgress?.(100);
  return path;
}
