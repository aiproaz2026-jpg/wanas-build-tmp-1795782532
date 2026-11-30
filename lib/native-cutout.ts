/**
 * تفريغ الختم من غير WebView ولا نت: خوارزمية على البيكسلات بجافاسكريبت صرف.
 * بتاخد ألوان الحواف الأكتر تكرارًا كخلفية، وتمسح كل اللي متصل بالحواف وقريب منها في اللون (flood fill)، وبتنعّم الحافة.
 * دي الخطوة الأخيرة في سلسلة التفريغ، عشان المستخدم ما يشوفش فشل أبدًا.
 */
import * as ImageManipulator from "expo-image-manipulator";
import * as legacyFs from "expo-file-system/legacy";
import UPNG from "upng-js";

const T1 = 26;
const T2 = 60;
/** أقصى فرق لوني بين بيكسلين متجاورين عشان الشيل يكمّل (بيمنع التسريب جوه الموضوع). */
const STEP = 9;

/** بيعدّل قناة الشفافية في مصفوفة RGBA مكانها. بيرجّع نسبة البيكسلات اللي اتشالت (0..1). */
export function cutRgba(d: Uint8Array | Uint8ClampedArray, w: number, h: number): number {
  const q = (v: number) => v >> 4;
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const sample = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const key = (q(d[i]) << 8) | (q(d[i + 1]) << 4) | q(d[i + 2]);
    const e = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2];
    counts.set(key, e);
  };
  for (let x = 0; x < w; x++) { sample(x, 0); sample(x, h - 1); }
  for (let y = 0; y < h; y++) { sample(0, y); sample(w - 1, y); }
  const total = 2 * (w + h);
  const pal = [...counts.values()].filter((e) => e.n / total > 0.06).sort((a, b) => b.n - a.n).slice(0, 5).map((e) => [e.r / e.n, e.g / e.n, e.b / e.n]);
  if (!pal.length) { const e = [...counts.values()].sort((a, b) => b.n - a.n)[0]; if (e) pal.push([e.r / e.n, e.g / e.n, e.b / e.n]); }
  const dist = (i: number) => {
    let best = 1e9;
    for (const c of pal) { const dd = Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]); if (dd < best) best = dd; }
    return best;
  };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number, from = -1) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (seen[p] || dist(p * 4) > T2) return;
    if (from >= 0 && Math.hypot(d[p * 4] - d[from * 4], d[p * 4 + 1] - d[from * 4 + 1], d[p * 4 + 2] - d[from * 4 + 2]) > STEP) return;
    seen[p] = 1; stack.push(p);
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) { const p = stack.pop() as number; const x = p % w; const y = (p / w) | 0; push(x + 1, y, p); push(x - 1, y, p); push(x, y + 1, p); push(x, y - 1, p); }
  let removed = 0;
  for (let p = 0; p < w * h; p++) {
    if (!seen[p]) continue;
    const dd = dist(p * 4);
    const a = dd <= T1 ? 0 : Math.round((255 * (dd - T1)) / (T2 - T1));
    d[p * 4 + 3] = a;
    if (a < 128) removed++;
  }
  return removed / (w * h);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]), b = B64.indexOf(clean[i + 1]), c = B64.indexOf(clean[i + 2]), e = B64.indexOf(clean[i + 3]);
    out[o++] = (a << 2) | (b >> 4);
    if (c >= 0 && o < out.length) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (e >= 0 && o < out.length) out[o++] = ((c & 3) << 6) | e;
  }
  return out;
}
function bytesToB64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 3) {
    const a = u[i], b = u[i + 1], c = u[i + 2];
    s += B64[a >> 2] + B64[((a & 3) << 4) | ((b ?? 0) >> 4)] + (i + 1 < u.length ? B64[(((b ?? 0) & 15) << 2) | ((c ?? 0) >> 6)] : "=") + (i + 2 < u.length ? B64[(c ?? 0) & 63] : "=");
  }
  return s;
}

/** بيرجّع uri لملف PNG مفرّغ في الكاش، أو بيرمي خطأ. */
export async function nativeCutout(uri: string): Promise<string> {
  const small = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 640 } }], { format: ImageManipulator.SaveFormat.PNG, base64: true });
  if (!small.base64) throw new Error("no base64");
  const bytes = b64ToBytes(small.base64);
  const img = UPNG.decode(bytes.buffer as ArrayBuffer);
  const rgba = new Uint8Array(UPNG.toRGBA8(img)[0]);
  cutRgba(rgba, img.width, img.height);
  const png = new Uint8Array(UPNG.encode([rgba.buffer as ArrayBuffer], img.width, img.height, 0));
  const dest = `${legacyFs.cacheDirectory}wanas-cut-${Date.now()}.png`;
  await legacyFs.writeAsStringAsync(dest, bytesToB64(png), { encoding: "base64" });
  return dest;
}
