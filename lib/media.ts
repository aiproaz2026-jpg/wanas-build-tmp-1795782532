import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as legacyFs from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library/legacy";
import { dlStart, dlUpdate, dlDismiss } from "@/lib/download-progress";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Image, Platform } from "react-native";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { bigRefUrl, isBigRef } from "@/lib/storage-big";

export type BagKind =
  | "image" | "camera" | "video" | "file"
  | "location" | "contact" | "audio" | "poll" | "stamp"
  | "scheduled" | "temporary" | "translate";

export type PickedMedia = {
  uri: string;
  name: string;
  mime: string;
  size?: number;
  kind: BagKind;
  /** مدة الفيديو بالثواني لو المتاح (الحد في القصص 90 ثانية). */
  duration?: number;
  /** أبعاد الملف الأصلية لو رجّعها المنتقي (بتستخدم لعرض الميديا بمقاسها الصح). */
  w?: number;
  h?: number;
};

const MAX_BYTES = 50 * 1024 * 1024; // 50MB per the bucket limit
const ALLOWED = /^(image|video|audio|text|font|application)\/[\w.+-]+$/; // أي صيغة ملف (docx, xlsx, pptx, zip, ttf, otf, csv, ...)

/** امتداد الملف -> نوع MIME معياري (الموبايل أحيانًا بيرجّع أنواع غريبة زي audio/m4a أو application/octet-stream). */
const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", "3gp": "video/3gpp", mkv: "video/x-matroska",
  m4a: "audio/mp4", aac: "audio/aac", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg",
  flac: "audio/flac", amr: "audio/amr", "3ga": "audio/3gpp",
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf", csv: "text/csv", json: "application/json", xml: "application/xml", md: "text/markdown", html: "text/html",
  zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed", tar: "application/x-tar", gz: "application/gzip",
  ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2", epub: "application/epub+zip", apk: "application/vnd.android.package-archive",
};
const MIME_ALIASES: Record<string, string> = {
  "audio/m4a": "audio/mp4", "audio/x-m4a": "audio/mp4", "audio/mp3": "audio/mpeg", "audio/x-wav": "audio/wav", "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav", "audio/x-aac": "audio/aac", "audio/aacp": "audio/aac", "image/jpg": "image/jpeg", "image/pjpeg": "image/jpeg",
  "video/x-m4v": "video/mp4", "video/mov": "video/quicktime", "audio/x-flac": "audio/flac",
};

/** يصلّح نوع الملف حسب الامتداد لو النظام رجّع نوع ناقص/غريب. */
export function normalizeMime(mime: string | null | undefined, name: string): string {
  const raw = (mime ?? "").toLowerCase().split(";")[0].trim();
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const byExt = EXT_MIME[ext];
  if (!raw || raw === "application/octet-stream" || raw === "binary/octet-stream") return byExt ?? raw ?? "application/octet-stream";
  return MIME_ALIASES[raw] ?? raw;
}

export function normalizeMedia(m: PickedMedia): PickedMedia {
  const mime = normalizeMime(m.mime, m.name);
  return mime === m.mime ? m : { ...m, mime };
}

export function validateMedia(m: PickedMedia): string | null {
  const nm = normalizeMime(m.mime, m.name);
  // أي نوع ملف لحد 300 ميجا: أقل من حد التخزين الأساسي بيترفع عادي، وفوقه بيتوجّه تلقائيًا لتخزين الملفات الكبيرة (lib/upload.ts)
  if (m.size && m.size > 300 * 1024 * 1024) return "الملف أكبر من 300 ميجا";
  if (!ALLOWED.test(normalizeMime(m.mime, m.name))) return "نوع الملف مش مدعوم";
  return null;
}

async function askPermission(): Promise<boolean> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  return perm.granted;
}

export async function pickImage(fromCamera = false): Promise<PickedMedia | null> {
  if (fromCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return null;
    const res = await ImagePicker.launchCameraAsync({ quality: 1, mediaTypes: ["images"] });
    if (res.canceled || !res.assets?.[0]) return null;
    const a = res.assets[0];
    return { uri: a.uri, name: a.fileName ?? "camera.jpg", mime: normalizeMime(a.mimeType, a.fileName ?? "camera.jpg"), size: a.fileSize, kind: "camera" };
  }
  if (!(await askPermission())) return null;
  const res = await ImagePicker.launchImageLibraryAsync({ quality: 1, mediaTypes: ["images"], allowsMultipleSelection: false });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.fileName ?? "image.jpg", mime: normalizeMime(a.mimeType, a.fileName ?? "image.jpg"), size: a.fileSize, kind: "image" };
}

export async function pickVideo(): Promise<PickedMedia | null> {
  if (!(await askPermission())) return null;
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoMaxDuration: 90 });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return {
    uri: a.uri,
    name: a.fileName ?? "clip.mp4",
    mime: normalizeMime(a.mimeType ?? "video/mp4", a.fileName ?? "clip.mp4"),
    size: a.fileSize,
    kind: "video",
    duration: a.duration ? Math.round(a.duration / 1000) : undefined,
  };
}

export async function pickFile(): Promise<PickedMedia | null> {
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.name, mime: normalizeMime(a.mimeType, a.name), size: a.size ?? undefined, kind: "file" };
}

/** اختيار ملف صوتي من الجهاز (mp3 / m4a / wav / aac / ogg ...). */
export async function pickAudio(): Promise<PickedMedia | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.name, mime: normalizeMime(a.mimeType, a.name), size: a.size ?? undefined, kind: "audio" };
}

/** أقصى بُعد للصورة بعد الضغط (بكسل) — بيحافظ على الجودة على الشاشة ويقلل الحجم كثيرًا. */
const MAX_IMAGE_DIMENSION = 1600;
const IMAGE_COMPRESS = 0.8;

/**
 * ضغط الصور قبل الرفع (مجاني بالكامل، على الجهاز):
 * - الصور الكبيرة بتتصغّر لأقصى 1600 بكسل على البُعد الأطول.
 * - كل الصور بتتحول JPEG بجودة 0.8 (أخف بكتير من HEIC/PNG والأجهزة كلها بتعرضها).
 * - لو حصل أي خطأ، الملف الأصلي بيتبعت زي ما هو (ما نمنعش النشر بسبب الضغط).
 */
export async function compressImage(m: PickedMedia): Promise<PickedMedia> {
  // قرار المستخدم: ممنوع ضغط أي ميديا. الأصل يتحفظ بجودته الكاملة دايمًا.
  return m;
}

/**
 * Uploads to the private chat-media bucket inside the user's own folder and
 * returns the storage path (never a public URL — the bucket is private).
 */
export async function uploadMedia(userId: string, media: PickedMedia, bucket?: string): Promise<string> {
  // مسار واحد موثوق للرفع (نفس المنشورات): بيستخدم رابط Supabase الصحيح وبيدعم الصور والفيديو والصوت على الموبايل.
  const { uploadWithProgress } = await import("@/lib/upload");
  const prepared = await compressImage(media);
  return uploadWithProgress(userId, prepared, undefined, bucket);
}

/** DM/ونسة media: private bucket; the stored reference is "dm-media/<path>". */
export async function uploadDmMedia(userId: string, media: PickedMedia): Promise<string> {
  return `dm-media/${await uploadMedia(userId, media, "dm-media")}`;
}

export async function uploadSquadMedia(userId: string, media: PickedMedia): Promise<string> {
  return `squad-media/${await uploadMedia(userId, media, "squad-media")}`;
}

/** Splits a stored media reference into bucket + path (legacy refs live in chat-media). */
export function parseMediaRef(raw: string): { bucket: string; path: string } {
  if (raw.startsWith("dm-media/")) return { bucket: "dm-media", path: raw.slice("dm-media/".length) };
  if (raw.startsWith("squad-media/")) return { bucket: "squad-media", path: raw.slice("squad-media/".length) };
  if (isBigRef(raw)) return { bucket: "b2", path: raw };
  if (raw.startsWith("chat-media/")) return { bucket: "chat-media", path: raw.slice("chat-media/".length) };
  return { bucket: "chat-media", path: raw };
}

/** Creates a short-lived signed URL to display/download a private object. */
export async function signedMediaUrl(path: string, seconds = 3600): Promise<string | null> {
  // بعض الحقول بتخزّن الرابط الكامل مش المسار — نرجّعه زي ما هو بدل ما نفشل
  if (/^https?:\/\//i.test(path)) return path;
  if (isBigRef(path)) return bigRefUrl(path);
  const ref = parseMediaRef(path);
  const { data, error } = await supabase.storage.from(ref.bucket).createSignedUrl(ref.path, seconds);
  if (error) return null;
  return data.signedUrl;
}

/* ===== ميديا chat-media بقت خاصة: توقيع دفعات + كاش =====
 * البكت بقى مقفول على أي حد مش مسجّل، والقراءة بقت من دالة media-sign بعد فحص الرؤية.
 * الشاشة بتنادي publicMediaUrl زي ما هي — بترجع الرابط الموقّع من الكاش، ولو لسه مش موقّع
 * بترجّع null وتطلب التوقيع في الخلفية (كل مسارات الرسمة الواحدة في نداء واحد)،
 * وأول ما يوصل بنبلّغ الشاشات المشتركة في useMediaVersion فتعيد الرسم.
 */
type SignedEntry = { url: string; exp: number };
const signedCache = new Map<string, SignedEntry>();
/** مسارات السيرفر رفضها (مش مسموح للمستخدم) — مانفضلش نطلبها كل رسمة. */
const signedMiss = new Map<string, number>();
const MISS_TTL = 60_000;
const mediaSubs = new Set<() => void>();
let mediaVersion = 0;

export function subscribeMedia(f: () => void) {
  mediaSubs.add(f);
  return () => { mediaSubs.delete(f); };
}

/** استخدمه في أول الكومبوننت: بيعيد رسمه أول ما التوقيع يوصل. */
export function useMediaVersion(): number {
  const [, force] = useState(0);
  useEffect(() => subscribeMedia(() => force((x) => x + 1)), []);
  return mediaVersion;
}

const isRemotePath = (p: string) => /^https?:/i.test(p);
const isSignable = (p: string) => !isRemotePath(p) && !isBigRef(p);
const inMissWindow = (p: string) => Date.now() - (signedMiss.get(p) ?? 0) < MISS_TTL;

/** رابط جاهز من الكاش (أو رابط خارجي/B2 زي ما هو)، أو null لو لسه بيتوقّع. */
export function mediaUrlSync(path: string | null | undefined): string | null {
  if (!path) return null;
  if (isRemotePath(path)) return path;
  if (isBigRef(path)) return bigRefUrl(path);
  const hit = signedCache.get(path);
  return hit && hit.exp > Date.now() ? hit.url : null;
}

/** توقيع دفعة مسارات في نداء واحد وملء الكاش. ناديه بعد ما بيانات الشاشة توصل. */
export async function prefetchMedia(paths: (string | null | undefined)[], seconds = 6 * 3600): Promise<void> {
  const want = [...new Set(
    paths.filter((p): p is string => !!p && isSignable(p) && !mediaUrlSync(p) && !inMissWindow(p)),
  )].slice(0, 100);
  if (!want.length) return;
  try {
    const { data, error } = await supabase.functions.invoke("media-sign", {
      body: { action: "sign", paths: want, ttl: seconds },
    });
    const urls = (data as { urls?: Record<string, string> } | null)?.urls;
    if (error || !urls) { for (const p of want) signedMiss.set(p, Date.now()); return; }
    const exp = Date.now() + Math.max(60, seconds - 120) * 1000;
    for (const [p, u] of Object.entries(urls)) if (u) { signedCache.set(p, { url: u, exp }); signedMiss.delete(p); }
    // اللي السيرفر مارجّعوش = مش مسموح للمستخدم، بنسجّله عشان مانطلبوش في كل رسمة
    for (const p of want) if (!urls[p]) signedMiss.set(p, Date.now());
    mediaVersion += 1;
    mediaSubs.forEach((f) => f());
  } catch { for (const p of want) signedMiss.set(p, Date.now()); }
}

// طلبات الرسمة الواحدة بتتجمّع في نداء واحد بدل نداء لكل صورة
const signQueue = new Set<string>();
let signTimer: ReturnType<typeof setTimeout> | null = null;
function queueSign(path: string) {
  if (!isSignable(path) || mediaUrlSync(path) || inMissWindow(path)) return;
  signQueue.add(path);
  if (signTimer) return;
  signTimer = setTimeout(() => {
    signTimer = null;
    const batch = [...signQueue];
    signQueue.clear();
    void prefetchMedia(batch);
  }, 80);
}

/**
 * رابط الميديا للعرض (صور/فيديو/صوت/PDF). لو المسار أصلاً رابط كامل بيرجّعه زي ما هو.
 * بيرجّع null لحد ما التوقيع يوصل — الشاشة بتعيد الرسم لوحدها لو فيها useMediaVersion().
 */
export function publicMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (isRemotePath(path)) return path;
  if (isBigRef(path)) return bigRefUrl(path);
  const hit = signedCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  queueSign(path);
  return null;
}

/**
 * Saves a remote/signed file to the device and returns the local URI.
 * track=true (الافتراضي): بيظهر شريط تقدّم حقيقي بالنسبة والحجم مع زر إلغاء (DownloadBar).
 */
/** بيحفظ صورة/فيديو/صوت في معرض الموبايل مباشرة (من غير شاشة المشاركة). بيرجّع true لو اتحفظ. */
export async function saveToGallery(uri: string): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const ext = (uri.split("?")[0].split(".").pop() ?? "").toLowerCase();
  if (!["jpg", "jpeg", "png", "webp", "gif", "heic", "mp4", "mov", "m4v", "webm", "mkv", "3gp", "mp3", "m4a", "aac", "wav", "ogg", "opus"].includes(ext)) return false;
  try {
    const perm = await MediaLibrary.requestPermissionsAsync(true);
    if (perm && perm.granted === false) return false;
    try { await MediaLibrary.saveToLibraryAsync(uri); } catch { await MediaLibrary.createAssetAsync(uri); }
    return true;
  } catch {
    return false;
  }
}

export async function saveToDevice(url: string, filename: string, opts?: { track?: boolean; label?: string; gallery?: boolean }): Promise<string> {
  if (Platform.OS === "web") return url;
  const dir = new Directory(Paths.cache, "wanas-downloads");
  if (!dir.exists) dir.create({ intermediates: true });
  const target = new File(dir, filename);
  if (target.exists) target.delete();
  const track = opts?.track !== false;
  const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const resumable = legacyFs.createDownloadResumable(url, target.uri, {}, (p) => {
    if (track) dlUpdate(id, { received: p.totalBytesWritten, total: p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : -1 });
  });
  let canceled = false;
  if (track) {
    dlStart({
      id, label: opts?.label ?? filename, received: 0, total: -1, status: "running",
      cancel: () => { canceled = true; void resumable.pauseAsync().catch(() => undefined); dlUpdate(id, { status: "canceled", cancel: undefined }); setTimeout(() => dlDismiss(id), 1500); },
    });
  }
  try {
    const res = await resumable.downloadAsync();
    if (canceled) throw new Error("التنزيل اتلغى");
    if (!res?.uri) throw new Error("التنزيل مش تم");
    if (opts?.gallery !== false) await saveToGallery(res.uri);
    if (track) {
      dlUpdate(id, { status: "done", uri: res.uri, cancel: undefined });
    }
    return res.uri;
  } catch (e) {
    if (track && !canceled) { dlUpdate(id, { status: "error", cancel: undefined }); setTimeout(() => dlDismiss(id), 4000); }
    throw e;
  }
}

/**
 * اختيار عدة صور وفيديو مع بعض (حتى limit عنصر) لمنشور واحد — كاروسيل.
 * بيرجّعهم بترتيب اختياره، وكل عنصر بنفس شكل PickedMedia.
 */
export async function pickMediaMulti(limit = 20): Promise<PickedMedia[]> {
  if (!(await askPermission())) return [];
  const res = await ImagePicker.launchImageLibraryAsync({
    quality: 1,
    mediaTypes: ["images", "videos"],
    allowsMultipleSelection: true,
    selectionLimit: Math.max(2, Math.min(20, limit)),
    orderedSelection: true,
    videoMaxDuration: 90,
  });
  if (res.canceled || !res.assets?.length) return [];
  return res.assets.slice(0, 20).map((a) => {
    const name = a.fileName ?? (a.type === "video" ? "clip.mp4" : "photo.jpg");
    return {
      uri: a.uri,
      name,
      mime: normalizeMime(a.mimeType, name),
      size: a.fileSize,
      kind: a.type === "video" ? "video" : "image",
      duration: a.duration ? Math.round(a.duration / 1000) : undefined,
      ...(a.width && a.height ? { w: a.width, h: a.height } : {}),
    } as PickedMedia;
  });
}
